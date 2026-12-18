import { db, withTransaction } from '../db/client.js';
import { HttpError } from '../utils/httpError.js';
import {
  generateRef,
  getIstDayOfWeek,
  getIstHour,
  istDateTimeToDate,
  roundMoney
} from '../utils/time.js';
import { findOrCreateCustomer } from './customerService.js';
import { expireStaleHolds, reserveResourcesAtomically, updateResourceBookingStatus } from './resourceEngine.js';
import { recordAuditLog } from './auditService.js';
import { queueAndSendNotification } from './notificationService.js';
import { getSetting } from './settingsService.js';

export async function getTurfSlotsForDate(turfFieldId: string, dateStr: string) {
  await expireStaleHolds();

  const fieldRes = await db.query<{
    id: string;
    resource_id: string;
    name: string;
    slot_duration_minutes: number;
    base_hourly_rate: string;
    peak_hourly_rate: string;
    peak_start_hour: number;
    peak_end_hour: number;
    open_time: string;
    close_time: string;
    in_maintenance: boolean;
    is_active: boolean;
  }>(
    `SELECT tf.*, r.open_time, r.close_time, r.in_maintenance
     FROM turf_fields tf
     JOIN resources r ON r.id = tf.resource_id
     WHERE tf.id = $1`,
    [turfFieldId]
  );

  if (fieldRes.rowCount === 0) throw new HttpError(404, 'Turf field not found', 'NOT_FOUND');
  const field = fieldRes.rows[0];

  const rulesRes = await db.query<{
    rule_type: string;
    specific_date: string | null;
    day_of_week: number | null;
    start_hour: number | null;
    end_hour: number | null;
    hourly_rate: string;
    is_closed: boolean;
    label: string | null;
  }>(
    `SELECT * FROM turf_pricing_rules
     WHERE turf_field_id = $1
       AND (specific_date = $2 OR day_of_week = $3)`,
    [turfFieldId, dateStr, getIstDayOfWeek(dateStr)]
  );

  const dayStart = istDateTimeToDate(dateStr, '00:00');
  const dayEnd = istDateTimeToDate(dateStr, '23:59');
  const bookedRes = await db.query<{ start_at: string; end_at: string; status: string; booking_kind: string }>(
    `SELECT start_at, end_at, status, booking_kind
     FROM resource_bookings
     WHERE resource_id = $1
       AND status IN ('hold', 'pending', 'confirmed', 'checked_in')
       AND (status != 'hold' OR hold_expires_at IS NULL OR hold_expires_at > NOW())
       AND start_at < $3 AND end_at > $2`,
    [field.resource_id, dayStart.toISOString(), dayEnd.toISOString()]
  );

  const openHour = Number(String(field.open_time).slice(0, 2));
  const closeHour = Number(String(field.close_time).slice(0, 2));
  const slotStep = field.slot_duration_minutes;
  const slots: Array<{
    startTime: string;
    endTime: string;
    startAt: string;
    endAt: string;
    hourlyRate: number;
    available: boolean;
    reason?: string;
  }> = [];

  for (let mins = openHour * 60; mins + slotStep <= closeHour * 60; mins += slotStep) {
    const sh = Math.floor(mins / 60);
    const sm = mins % 60;
    const eh = Math.floor((mins + slotStep) / 60);
    const em = (mins + slotStep) % 60;
    const startTime = `${String(sh).padStart(2, '0')}:${String(sm).padStart(2, '0')}`;
    const endTime = `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`;
    const startAt = istDateTimeToDate(dateStr, startTime);
    const endAt = istDateTimeToDate(dateStr, endTime);

    let hourlyRate = Number(field.base_hourly_rate);
    if (sh >= field.peak_start_hour && sh < field.peak_end_hour) {
      hourlyRate = Number(field.peak_hourly_rate);
    }
    let closedByRule = false;
    for (const rule of rulesRes.rows) {
      const hourMatches =
        rule.start_hour === null || rule.end_hour === null || (sh >= rule.start_hour && sh < rule.end_hour);
      if (hourMatches) {
        if (rule.is_closed) closedByRule = true;
        else hourlyRate = Number(rule.hourly_rate);
      }
    }

    const conflict = bookedRes.rows.find(
      (b) => new Date(b.start_at) < endAt && new Date(b.end_at) > startAt
    );

    slots.push({
      startTime,
      endTime,
      startAt: startAt.toISOString(),
      endAt: endAt.toISOString(),
      hourlyRate,
      available: !field.in_maintenance && field.is_active && !closedByRule && !conflict,
      reason: field.in_maintenance
        ? 'Maintenance'
        : closedByRule
          ? 'Holiday / Closed'
          : conflict
            ? conflict.booking_kind === 'maintenance_block' || conflict.booking_kind === 'manual_block'
              ? 'Blocked'
              : conflict.status === 'hold'
                ? 'On Hold'
                : 'Booked'
            : undefined
    });
  }

  return { field, date: dateStr, slots };
}

export async function calculateTurfBookingPrice(
  turfFieldId: string,
  dateStr: string,
  startAt: Date,
  durationMinutes: number
): Promise<{ totalAmount: number; advanceRequired: number }> {
  const fieldRes = await db.query<{
    id: string;
    base_hourly_rate: string;
    peak_hourly_rate: string;
    peak_start_hour: number;
    peak_end_hour: number;
    advance_percent: string;
  }>('SELECT * FROM turf_fields WHERE id = $1', [turfFieldId]);
  if (fieldRes.rowCount === 0) throw new HttpError(404, 'Turf field not found', 'NOT_FOUND');
  const field = fieldRes.rows[0];

  const rulesRes = await db.query(
    `SELECT * FROM turf_pricing_rules WHERE turf_field_id = $1 AND (specific_date = $2 OR day_of_week = $3)`,
    [turfFieldId, dateStr, getIstDayOfWeek(dateStr)]
  );

  // Calculate hourly segments cleanly
  const hours = durationMinutes / 60;
  const startHour = getIstHour(startAt);
  let total = 0;
  const wholeHours = Math.ceil(hours);
  for (let i = 0; i < wholeHours; i++) {
    const h = (startHour + i) % 24;
    const fraction = i === wholeHours - 1 && hours % 1 !== 0 ? hours % 1 : 1;
    let rate = h >= field.peak_start_hour && h < field.peak_end_hour
      ? Number(field.peak_hourly_rate)
      : Number(field.base_hourly_rate);
    for (const rule of rulesRes.rows) {
      if (rule.start_hour === null || rule.end_hour === null || (h >= rule.start_hour && h < rule.end_hour)) {
        if (rule.is_closed) throw new HttpError(409, 'Selected turf slot falls on a closed holiday/rule', 'SLOT_CLOSED');
        rate = Number(rule.hourly_rate);
      }
    }
    total += rate * fraction;
  }

  const totalAmount = roundMoney(total);
  const advanceRequired = roundMoney((totalAmount * Number(field.advance_percent)) / 100);
  return { totalAmount, advanceRequired };
}

export async function createTurfBooking(params: {
  turfFieldId: string;
  sportType: 'football' | 'cricket';
  bookingDate: string;
  startTime: string;
  durationMinutes: number;
  participantsCount?: number;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  notes?: string;
  mode?: 'hold' | 'confirm';
  staffUserId?: string | null;
}) {
  const startAt = istDateTimeToDate(params.bookingDate, params.startTime);
  const endAt = new Date(startAt.getTime() + params.durationMinutes * 60 * 1000);
  const { totalAmount, advanceRequired } = await calculateTurfBookingPrice(
    params.turfFieldId,
    params.bookingDate,
    startAt,
    params.durationMinutes
  );

  return withTransaction(async (tx) => {
    const fieldRes = await tx.query<{ id: string; resource_id: string; name: string }>(
      'SELECT id, resource_id, name FROM turf_fields WHERE id = $1',
      [params.turfFieldId]
    );
    if (fieldRes.rowCount === 0) throw new HttpError(404, 'Turf field not found', 'NOT_FOUND');
    const field = fieldRes.rows[0];

    const customer = await findOrCreateCustomer(
      { fullName: params.customerName, phone: params.customerPhone, email: params.customerEmail },
      tx
    );

    const rules = (await getSetting<any>('booking_rules', tx)) || {};
    const holdMins = Number(rules.turf_hold_minutes || 10);
    const rbStatus = params.mode === 'hold' ? 'hold' : 'confirmed';

    const bookingRef = generateRef('TRF');
    const [rbId] = await reserveResourcesAtomically(
      [
        {
          resourceId: field.resource_id,
          bookingKind: 'turf',
          startAt,
          endAt,
          quantity: 1,
          status: rbStatus,
          holdMinutes: holdMins,
          notes: `Turf ${bookingRef}`
        }
      ],
      tx
    );

    const ins = await tx.query(
      `INSERT INTO turf_bookings (
        booking_ref, turf_field_id, resource_booking_id, customer_id,
        sport_type, booking_date, start_at, end_at, duration_minutes, participants_count,
        total_amount, discount_amount, net_amount, advance_required, status, notes, created_by
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7, $8, $9, $10,
        $11, 0, $11, $12, $13, $14, $15
      ) RETURNING *`,
      [
        bookingRef,
        field.id,
        rbId,
        customer.id,
        params.sportType,
        params.bookingDate,
        startAt.toISOString(),
        endAt.toISOString(),
        params.durationMinutes,
        params.participantsCount || 10,
        totalAmount,
        advanceRequired,
        rbStatus,
        params.notes || null,
        params.staffUserId || null
      ]
    );

    const booking = ins.rows[0];
    await tx.query('UPDATE resource_bookings SET reference_id = $2 WHERE id = $1', [rbId, booking.id]);

    if (rbStatus === 'confirmed') {
      queueAndSendNotification({
        customerId: customer.id,
        recipientPhone: customer.phone,
        eventKey: 'booking_confirmed',
        variables: {
          name: customer.full_name,
          section: `${params.sportType.toUpperCase()} Turf`,
          booking_ref: bookingRef,
          date: params.bookingDate,
          time: params.startTime
        },
        referenceType: 'turf_booking',
        referenceId: booking.id
      }).catch(() => undefined);
    }

    return booking;
  });
}

export async function createRcBooking(params: {
  rcTrackId: string;
  carIds: string[];
  bookingDate: string;
  startTime: string;
  durationMinutes: number;
  participantsCount: number;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  notes?: string;
  staffUserId?: string | null;
}) {
  if (!params.carIds || params.carIds.length === 0) {
    throw new HttpError(400, 'Please select at least one RC car', 'NO_CARS_SELECTED');
  }
  const uniqueCars = Array.from(new Set(params.carIds));
  const startAt = istDateTimeToDate(params.bookingDate, params.startTime);
  const endAt = new Date(startAt.getTime() + params.durationMinutes * 60 * 1000);

  return withTransaction(async (tx) => {
    const trackRes = await tx.query<{
      id: string;
      resource_id: string;
      name: string;
      max_concurrent_cars: number;
      track_fee_per_session: string;
    }>('SELECT * FROM rc_tracks WHERE id = $1', [params.rcTrackId]);
    if (trackRes.rowCount === 0) throw new HttpError(404, 'RC Track not found', 'NOT_FOUND');
    const track = trackRes.rows[0];

    if (uniqueCars.length > track.max_concurrent_cars) {
      throw new HttpError(
        400,
        `Track supports up to ${track.max_concurrent_cars} cars concurrently`,
        'TRACK_CAPACITY_EXCEEDED'
      );
    }

    const carsRes = await tx.query<{
      id: string;
      resource_id: string;
      name: string;
      status: string;
      is_active: boolean;
      hourly_rate: string;
      half_hour_rate: string;
    }>('SELECT * FROM rc_cars WHERE id = ANY($1::uuid[])', [uniqueCars]);

    if (carsRes.rowCount !== uniqueCars.length) {
      throw new HttpError(404, 'One or more selected RC cars were not found', 'CAR_NOT_FOUND');
    }

    let carsTotal = 0;
    for (const car of carsRes.rows) {
      if (!car.is_active || car.status !== 'available') {
        throw new HttpError(409, `${car.name} is currently ${car.status} and cannot be booked`, 'CAR_UNAVAILABLE');
      }
      const rate =
        params.durationMinutes <= 30
          ? Number(car.half_hour_rate)
          : Number(car.hourly_rate) * (params.durationMinutes / 60);
      carsTotal = roundMoney(carsTotal + rate);
    }

    const totalAmount = roundMoney(carsTotal + Number(track.track_fee_per_session || 0));
    const customer = await findOrCreateCustomer(
      { fullName: params.customerName, phone: params.customerPhone, email: params.customerEmail },
      tx
    );
    const bookingRef = generateRef('RCR');

    const requests = [
      {
        resourceId: track.resource_id,
        bookingKind: 'rc' as const,
        startAt,
        endAt,
        quantity: uniqueCars.length,
        status: 'confirmed' as const,
        notes: `RC Track ${bookingRef}`
      },
      ...carsRes.rows.map((car) => ({
        resourceId: car.resource_id,
        bookingKind: 'rc' as const,
        startAt,
        endAt,
        quantity: 1,
        status: 'confirmed' as const,
        notes: `RC Car ${car.name} (${bookingRef})`
      }))
    ];

    const rbIds = await reserveResourcesAtomically(requests, tx);

    const ins = await tx.query(
      `INSERT INTO rc_bookings (
        booking_ref, rc_track_id, customer_id, booking_date, start_at, end_at,
        duration_minutes, participants_count, car_ids, total_amount, discount_amount,
        net_amount, status, notes, created_by
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9::uuid[], $10, 0,
        $10, 'confirmed', $11, $12
      ) RETURNING *`,
      [
        bookingRef,
        track.id,
        customer.id,
        params.bookingDate,
        startAt.toISOString(),
        endAt.toISOString(),
        params.durationMinutes,
        params.participantsCount,
        uniqueCars,
        totalAmount,
        params.notes || null,
        params.staffUserId || null
      ]
    );
    const booking = ins.rows[0];
    await tx.query('UPDATE resource_bookings SET reference_id = $2 WHERE id = ANY($1::uuid[])', [rbIds, booking.id]);

    queueAndSendNotification({
      customerId: customer.id,
      recipientPhone: customer.phone,
      eventKey: 'booking_confirmed',
      variables: {
        name: customer.full_name,
        section: 'RC Racing',
        booking_ref: bookingRef,
        date: params.bookingDate,
        time: params.startTime
      },
      referenceType: 'rc_booking',
      referenceId: booking.id
    }).catch(() => undefined);

    return booking;
  });
}

export async function createEventInquiryOrBooking(params: {
  packageId?: string | null;
  scopeType: 'turf_plus_cafe' | 'cafe_only' | 'turf_only' | 'custom';
  occasion: string;
  eventDate: string;
  startTime: string;
  endTime: string;
  guestCount: number;
  foodRequirements?: string;
  decorationRequirements?: string;
  specialRequests?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  staffUserId?: string | null;
}) {
  const startAt = istDateTimeToDate(params.eventDate, params.startTime);
  const endAt = istDateTimeToDate(params.eventDate, params.endTime);
  if (endAt <= startAt) {
    throw new HttpError(400, 'Event end time must be after start time', 'INVALID_TIME_RANGE');
  }

  return withTransaction(async (tx) => {
    let basePrice = 0;
    let depositPercent = 30;
    if (params.packageId) {
      const pkgRes = await tx.query<{ base_price: string; deposit_percent: string }>(
        'SELECT base_price, deposit_percent FROM event_packages WHERE id = $1',
        [params.packageId]
      );
      if (pkgRes.rowCount > 0) {
        basePrice = Number(pkgRes.rows[0].base_price);
        depositPercent = Number(pkgRes.rows[0].deposit_percent);
      }
    }

    const customer = await findOrCreateCustomer(
      { fullName: params.customerName, phone: params.customerPhone, email: params.customerEmail },
      tx
    );
    const bookingRef = generateRef('EVT');
    const depositReq = roundMoney((basePrice * depositPercent) / 100);

    const ins = await tx.query(
      `INSERT INTO event_bookings (
        booking_ref, customer_id, package_id, scope_type, occasion,
        event_date, start_at, end_at, guest_count,
        food_requirements, decoration_requirements, special_requests,
        quoted_amount, net_amount, deposit_required, status, created_by
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9,
        $10, $11, $12,
        $13, $13, $14, 'inquiry', $15
      ) RETURNING *`,
      [
        bookingRef,
        customer.id,
        params.packageId || null,
        params.scopeType,
        params.occasion,
        params.eventDate,
        startAt.toISOString(),
        endAt.toISOString(),
        params.guestCount,
        params.foodRequirements || null,
        params.decorationRequirements || null,
        params.specialRequests || null,
        basePrice,
        depositReq,
        params.staffUserId || null
      ]
    );

    return ins.rows[0];
  });
}

export async function confirmEventAndReserveResources(params: {
  eventBookingId: string;
  staffUserId: string;
  staffEmail: string;
  turfFieldId?: string;
  eventAreaId?: string;
}) {
  return withTransaction(async (tx) => {
    const evRes = await tx.query<{
      id: string;
      booking_ref: string;
      customer_id: string;
      scope_type: 'turf_plus_cafe' | 'cafe_only' | 'turf_only' | 'custom';
      event_date: string;
      start_at: string;
      end_at: string;
      status: string;
      resource_booking_ids: string[];
    }>('SELECT * FROM event_bookings WHERE id = $1 FOR UPDATE', [params.eventBookingId]);

    if (evRes.rowCount === 0) throw new HttpError(404, 'Event booking not found', 'NOT_FOUND');
    const ev = evRes.rows[0];
    if (ev.status === 'confirmed' || ev.status === 'checked_in' || ev.status === 'completed') {
      return ev;
    }

    const resourcesToBook: string[] = [];
    if (ev.scope_type === 'turf_plus_cafe' || ev.scope_type === 'turf_only' || ev.scope_type === 'custom') {
      const turfRes = params.turfFieldId
        ? await tx.query<{ resource_id: string }>('SELECT resource_id FROM turf_fields WHERE id = $1', [params.turfFieldId])
        : await tx.query<{ resource_id: string }>('SELECT resource_id FROM turf_fields WHERE is_active = TRUE LIMIT 1');
      if (turfRes.rowCount > 0) resourcesToBook.push(turfRes.rows[0].resource_id);
    }

    if (ev.scope_type === 'turf_plus_cafe' || ev.scope_type === 'cafe_only' || ev.scope_type === 'custom') {
      const areaRes = params.eventAreaId
        ? await tx.query<{ resource_id: string }>('SELECT resource_id FROM event_areas WHERE id = $1', [params.eventAreaId])
        : await tx.query<{ resource_id: string }>('SELECT resource_id FROM event_areas WHERE is_active = TRUE LIMIT 1');
      if (areaRes.rowCount > 0) resourcesToBook.push(areaRes.rows[0].resource_id);
    }

    const rbIds = await reserveResourcesAtomically(
      resourcesToBook.map((rId) => ({
        resourceId: rId,
        bookingKind: 'event' as const,
        referenceId: ev.id,
        startAt: new Date(ev.start_at),
        endAt: new Date(ev.end_at),
        quantity: 1,
        status: 'confirmed' as const,
        notes: `Event ${ev.booking_ref}`
      })),
      tx
    );

    const updated = await tx.query(
      `UPDATE event_bookings
       SET status = 'confirmed', resource_booking_ids = $2::uuid[], updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [ev.id, rbIds]
    );

    await recordAuditLog(
      {
        actorUserId: params.staffUserId,
        actorEmail: params.staffEmail,
        action: 'event.confirmed',
        entityType: 'event_booking',
        entityId: ev.id,
        afterData: { status: 'confirmed', resourceBookingIds: rbIds }
      },
      tx
    );

    const cust = await tx.query<{ full_name: string; phone: string }>('SELECT full_name, phone FROM customers WHERE id = $1', [
      ev.customer_id
    ]);
    if (cust.rowCount > 0) {
      queueAndSendNotification({
        customerId: ev.customer_id,
        recipientPhone: cust.rows[0].phone,
        eventKey: 'booking_confirmed',
        variables: {
          name: cust.rows[0].full_name,
          section: 'Event Celebration',
          booking_ref: ev.booking_ref,
          date: String(ev.event_date).slice(0, 10),
          time: new Date(ev.start_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })
        },
        referenceType: 'event_booking',
        referenceId: ev.id
      }).catch(() => undefined);
    }

    return updated.rows[0];
  });
}

export async function cancelEventBooking(eventBookingId: string, staffUserId: string, staffEmail: string) {
  return withTransaction(async (tx) => {
    const evRes = await tx.query<{ id: string; resource_booking_ids: string[] }>(
      'SELECT id, resource_booking_ids FROM event_bookings WHERE id = $1 FOR UPDATE',
      [eventBookingId]
    );
    if (evRes.rowCount === 0) throw new HttpError(404, 'Event booking not found', 'NOT_FOUND');
    const ev = evRes.rows[0];
    await updateResourceBookingStatus(ev.resource_booking_ids || [], 'cancelled', tx);
    const updated = await tx.query(
      `UPDATE event_bookings SET status = 'cancelled', updated_at = NOW() WHERE id = $1 RETURNING *`,
      [ev.id]
    );
    await recordAuditLog(
      {
        actorUserId: staffUserId,
        actorEmail: staffEmail,
        action: 'event.cancelled',
        entityType: 'event_booking',
        entityId: ev.id
      },
      tx
    );
    return updated.rows[0];
  });
}

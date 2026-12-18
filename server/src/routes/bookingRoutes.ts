import { Router } from 'express';
import { z } from 'zod';
import { db, withTransaction } from '../db/client.js';
import { asyncHandler, HttpError, param } from '../utils/httpError.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import {
  cancelEventBooking,
  confirmEventAndReserveResources,
  createEventInquiryOrBooking,
  createRcBooking,
  createTurfBooking,
  getTurfSlotsForDate
} from '../services/bookingService.js';
import { expireStaleHolds, reserveResourcesAtomically, updateResourceBookingStatus } from '../services/resourceEngine.js';
import { recordPayment } from '../services/financeService.js';
import { recordAuditLog } from '../services/auditService.js';
import { istDateTimeToDate } from '../utils/time.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { queueAndSendNotification } from '../services/notificationService.js';

export const bookingRouter = Router();

// ==================== TURF ====================
bookingRouter.get(
  '/turf/fields',
  asyncHandler(async (_req, res) => {
    const fields = await db.query(
      `SELECT tf.*, r.open_time, r.close_time, r.in_maintenance, r.maintenance_notes
       FROM turf_fields tf JOIN resources r ON r.id = tf.resource_id
       ORDER BY tf.name ASC`
    );
    res.json({ fields: fields.rows });
  })
);

bookingRouter.get(
  '/turf/slots',
  asyncHandler(async (req, res) => {
    const turfFieldId = String(req.query.turfFieldId || '');
    const date = String(req.query.date || '');
    if (!turfFieldId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new HttpError(400, 'turfFieldId and date (YYYY-MM-DD) are required', 'INVALID_PARAMS');
    }
    const result = await getTurfSlotsForDate(turfFieldId, date);
    res.json(result);
  })
);

bookingRouter.post(
  '/turf/bookings',
  rateLimit({ windowMs: 5 * 60 * 1000, max: 30, keyPrefix: 'turf-book' }),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        turfFieldId: z.string().uuid(),
        sportType: z.enum(['football', 'cricket']),
        bookingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startTime: z.string().regex(/^\d{2}:\d{2}$/),
        durationMinutes: z.number().int().min(30).max(480),
        participantsCount: z.number().int().min(1).max(60).optional(),
        customerName: z.string().min(2).max(120),
        customerPhone: z.string().min(8).max(20),
        customerEmail: z.string().email().optional().or(z.literal('')),
        notes: z.string().max(400).optional(),
        mode: z.enum(['hold', 'confirm']).default('confirm')
      })
      .parse(req.body);

    const booking = await createTurfBooking({
      ...body,
      customerEmail: body.customerEmail || undefined
    });
    res.status(201).json({ booking });
  })
);

bookingRouter.get(
  '/turf/admin/bookings',
  requireAuth,
  requirePermission('turf.view', 'turf.manage'),
  asyncHandler(async (req, res) => {
    await expireStaleHolds();
    const date = req.query.date ? String(req.query.date) : null;
    const rows = await db.query(
      `SELECT tb.*, tf.name AS turf_name, c.full_name AS customer_name, c.phone AS customer_phone
       FROM turf_bookings tb
       JOIN turf_fields tf ON tf.id = tb.turf_field_id
       JOIN customers c ON c.id = tb.customer_id
       WHERE ($1::date IS NULL OR tb.booking_date = $1)
       ORDER BY tb.start_at DESC LIMIT 200`,
      [date]
    );
    const rules = await db.query('SELECT * FROM turf_pricing_rules ORDER BY created_at DESC');
    res.json({ bookings: rows.rows, pricingRules: rules.rows });
  })
);

bookingRouter.post(
  '/turf/admin/fields',
  requireAuth,
  requirePermission('turf.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        name: z.string().min(2).max(120),
        sportTypes: z.array(z.enum(['football', 'cricket'])).min(1),
        surfaceType: z.string().optional(),
        dimensions: z.string().optional(),
        slotDurationMinutes: z.number().int().min(30).max(180).default(60),
        baseHourlyRate: z.number().positive(),
        peakHourlyRate: z.number().positive(),
        peakStartHour: z.number().int().min(0).max(23).default(17),
        peakEndHour: z.number().int().min(1).max(24).default(22),
        advancePercent: z.number().min(0).max(100).default(30),
        openTime: z.string().default('06:00:00'),
        closeTime: z.string().default('23:00:00')
      })
      .parse(req.body);

    const created = await withTransaction(async (tx) => {
      const rRes = await tx.query<{ id: string }>(
        `INSERT INTO resources (name, resource_type, capacity, open_time, close_time)
         VALUES ($1, 'turf_field', 1, $2, $3) RETURNING id`,
        [body.name, body.openTime, body.closeTime]
      );
      const tfRes = await tx.query(
        `INSERT INTO turf_fields (
          resource_id, name, sport_types, surface_type, dimensions, slot_duration_minutes,
          base_hourly_rate, peak_hourly_rate, peak_start_hour, peak_end_hour, advance_percent
        ) VALUES ($1, $2, $3::text[], $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
        [
          rRes.rows[0].id,
          body.name,
          body.sportTypes,
          body.surfaceType || null,
          body.dimensions || null,
          body.slotDurationMinutes,
          body.baseHourlyRate,
          body.peakHourlyRate,
          body.peakStartHour,
          body.peakEndHour,
          body.advancePercent
        ]
      );
      return tfRes.rows[0];
    });
    res.status(201).json({ field: created });
  })
);

bookingRouter.post(
  '/turf/admin/block-slot',
  requireAuth,
  requirePermission('turf.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        turfFieldId: z.string().uuid(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startTime: z.string().regex(/^\d{2}:\d{2}$/),
        endTime: z.string().regex(/^\d{2}:\d{2}$/),
        kind: z.enum(['manual_block', 'maintenance_block']).default('manual_block'),
        notes: z.string().max(300).optional()
      })
      .parse(req.body);

    const fieldRes = await db.query<{ resource_id: string }>('SELECT resource_id FROM turf_fields WHERE id = $1', [
      body.turfFieldId
    ]);
    if (fieldRes.rowCount === 0) throw new HttpError(404, 'Turf field not found', 'NOT_FOUND');

    const ids = await withTransaction(async (tx) =>
      reserveResourcesAtomically(
        [
          {
            resourceId: fieldRes.rows[0].resource_id,
            bookingKind: body.kind,
            startAt: istDateTimeToDate(body.date, body.startTime),
            endAt: istDateTimeToDate(body.date, body.endTime),
            status: 'confirmed',
            notes: body.notes || 'Blocked by admin'
          }
        ],
        tx
      )
    );
    res.status(201).json({ resourceBookingId: ids[0] });
  })
);

bookingRouter.post(
  '/turf/admin/unblock-slot',
  requireAuth,
  requirePermission('turf.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        turfFieldId: z.string().uuid(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startTime: z.string().regex(/^\d{2}:\d{2}$/)
      })
      .parse(req.body);
    const fieldRes = await db.query<{ resource_id: string }>('SELECT resource_id FROM turf_fields WHERE id = $1', [
      body.turfFieldId
    ]);
    if (fieldRes.rowCount === 0) throw new HttpError(404, 'Turf field not found', 'NOT_FOUND');
    const slotStart = istDateTimeToDate(body.date, body.startTime).toISOString();
    await db.query(
      `UPDATE resource_bookings
       SET status = 'cancelled'
       WHERE resource_id = $1 AND booking_kind IN ('manual_block', 'maintenance_block')
         AND start_at <= $2 AND end_at > $2 AND status = 'confirmed'`,
      [fieldRes.rows[0].resource_id, slotStart]
    );
    res.json({ ok: true });
  })
);

bookingRouter.post(
  '/turf/admin/pricing-rules',
  requireAuth,
  requirePermission('turf.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        turfFieldId: z.string().uuid(),
        ruleType: z.enum(['special_date', 'holiday', 'weekend', 'custom_hours']),
        specificDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        dayOfWeek: z.number().int().min(0).max(6).nullable().optional(),
        startHour: z.number().int().min(0).max(23).nullable().optional(),
        endHour: z.number().int().min(1).max(24).nullable().optional(),
        hourlyRate: z.number().min(0),
        isClosed: z.boolean().default(false),
        label: z.string().max(120).optional()
      })
      .parse(req.body);

    const ins = await db.query(
      `INSERT INTO turf_pricing_rules (
        turf_field_id, rule_type, specific_date, day_of_week, start_hour, end_hour, hourly_rate, is_closed, label
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [
        body.turfFieldId,
        body.ruleType,
        body.specificDate || null,
        body.dayOfWeek ?? null,
        body.startHour ?? null,
        body.endHour ?? null,
        body.hourlyRate,
        body.isClosed,
        body.label || null
      ]
    );
    res.status(201).json({ rule: ins.rows[0] });
  })
);

bookingRouter.patch(
  '/turf/admin/bookings/:id/status',
  requireAuth,
  requirePermission('turf.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        status: z.enum(['confirmed', 'checked_in', 'completed', 'cancelled', 'rejected']),
        reason: z.string().max(300).optional()
      })
      .parse(req.body);

    const updated = await withTransaction(async (tx) => {
      const bRes = await tx.query<{ id: string; resource_booking_id: string | null; customer_id: string; booking_ref: string }>(
        'SELECT * FROM turf_bookings WHERE id = $1 FOR UPDATE',
        [req.params.id]
      );
      if (bRes.rowCount === 0) throw new HttpError(404, 'Turf booking not found', 'NOT_FOUND');
      const b = bRes.rows[0];

      if (b.resource_booking_id) {
        await updateResourceBookingStatus([b.resource_booking_id], body.status, tx);
      }

      const upd = await tx.query(
        `UPDATE turf_bookings
         SET status = $2,
             checked_in_at = CASE WHEN $2 = 'checked_in' THEN NOW() ELSE checked_in_at END,
             checked_in_by = CASE WHEN $2 = 'checked_in' THEN $3 ELSE checked_in_by END,
             updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [b.id, body.status, req.user!.id]
      );

      await recordAuditLog(
        {
          actorUserId: req.user!.id,
          actorEmail: req.user!.email,
          action: `turf_booking.${body.status}`,
          entityType: 'turf_booking',
          entityId: b.id,
          afterData: { status: body.status, reason: body.reason }
        },
        tx
      );
      return upd.rows[0];
    });

    if (body.status === 'rejected') {
      const cust = await db.query<{ phone: string; full_name: string }>('SELECT phone, full_name FROM customers WHERE id = $1', [
        updated.customer_id
      ]);
      if (cust.rowCount > 0) {
        queueAndSendNotification({
          customerId: updated.customer_id,
          recipientPhone: cust.rows[0].phone,
          eventKey: 'booking_rejected',
          variables: { name: cust.rows[0].full_name, booking_ref: updated.booking_ref, reason: body.reason || 'Slot unavailable' },
          referenceType: 'turf_booking',
          referenceId: updated.id
        }).catch(() => undefined);
      }
    }

    res.json({ booking: updated });
  })
);

bookingRouter.post(
  '/turf/admin/bookings/:id/pay',
  requireAuth,
  requirePermission('turf.manage', 'finance.view'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        amount: z.number().positive(),
        paymentMethod: z.enum(['cash', 'upi', 'card', 'online_gateway', 'bank_transfer', 'other']),
        paymentType: z.enum(['full', 'partial', 'advance', 'balance']).default('advance'),
        referenceNumber: z.string().max(120).optional(),
        notes: z.string().max(300).optional()
      })
      .parse(req.body);

    const pay = await withTransaction(async (tx) => {
      const bRes = await tx.query<{ id: string; customer_id: string; status: string }>(
        'SELECT id, customer_id, status FROM turf_bookings WHERE id = $1 FOR UPDATE',
        [req.params.id]
      );
      if (bRes.rowCount === 0) throw new HttpError(404, 'Turf booking not found', 'NOT_FOUND');

      if (bRes.rows[0].status === 'hold') {
        await tx.query(`UPDATE turf_bookings SET status = 'confirmed' WHERE id = $1`, [req.params.id]);
      }

      return recordPayment(
        {
          businessSection: 'turf',
          turfBookingId: param(req.params.id),
          customerId: bRes.rows[0].customer_id,
          paymentType: body.paymentType,
          paymentMethod: body.paymentMethod,
          amount: body.amount,
          referenceNumber: body.referenceNumber,
          notes: body.notes,
          userId: req.user!.id
        },
        tx
      );
    });
    res.status(201).json({ payment: pay });
  })
);

// ==================== RC RACING ====================
bookingRouter.get(
  '/rc/catalog',
  asyncHandler(async (req, res) => {
    const date = req.query.date ? String(req.query.date) : null;
    const startTime = req.query.startTime ? String(req.query.startTime) : null;
    const duration = req.query.durationMinutes ? Number(req.query.durationMinutes) : 30;

    const [tracks, cars] = await Promise.all([
      db.query('SELECT * FROM rc_tracks WHERE is_active = TRUE ORDER BY name ASC'),
      db.query('SELECT * FROM rc_cars WHERE is_active = TRUE ORDER BY name ASC')
    ]);

    let busyCarResourceIds = new Set<string>();
    if (date && startTime) {
      const startAt = istDateTimeToDate(date, startTime);
      const endAt = new Date(startAt.getTime() + duration * 60 * 1000);
      const busy = await db.query<{ resource_id: string }>(
        `SELECT resource_id FROM resource_bookings
         WHERE status IN ('hold', 'pending', 'confirmed', 'checked_in')
           AND start_at < $2 AND end_at > $1`,
        [startAt.toISOString(), endAt.toISOString()]
      );
      busyCarResourceIds = new Set(busy.rows.map((r) => r.resource_id));
    }

    res.json({
      tracks: tracks.rows,
      cars: cars.rows.map((c) => ({
        ...c,
        hourly_rate: Number(c.hourly_rate),
        half_hour_rate: Number(c.half_hour_rate),
        isAvailableForSlot: c.status === 'available' && !busyCarResourceIds.has(c.resource_id)
      }))
    });
  })
);

bookingRouter.post(
  '/rc/bookings',
  rateLimit({ windowMs: 5 * 60 * 1000, max: 30, keyPrefix: 'rc-book' }),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        rcTrackId: z.string().uuid(),
        carIds: z.array(z.string().uuid()).min(1),
        bookingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startTime: z.string().regex(/^\d{2}:\d{2}$/),
        durationMinutes: z.number().int().min(15).max(240),
        participantsCount: z.number().int().min(1).max(20).default(1),
        customerName: z.string().min(2).max(120),
        customerPhone: z.string().min(8).max(20),
        customerEmail: z.string().email().optional().or(z.literal('')),
        notes: z.string().max(400).optional()
      })
      .parse(req.body);

    const booking = await createRcBooking({
      ...body,
      customerEmail: body.customerEmail || undefined
    });
    res.status(201).json({ booking });
  })
);

bookingRouter.get(
  '/rc/admin/overview',
  requireAuth,
  requirePermission('rc.view', 'rc.manage'),
  asyncHandler(async (_req, res) => {
    const [cars, tracks, bookings, logs] = await Promise.all([
      db.query('SELECT * FROM rc_cars ORDER BY name ASC'),
      db.query('SELECT * FROM rc_tracks ORDER BY name ASC'),
      db.query(
        `SELECT rb.*, rt.name AS track_name, c.full_name AS customer_name, c.phone AS customer_phone
         FROM rc_bookings rb
         JOIN rc_tracks rt ON rt.id = rb.rc_track_id
         JOIN customers c ON c.id = rb.customer_id
         ORDER BY rb.start_at DESC LIMIT 150`
      ),
      db.query(
        `SELECT l.*, rc.name AS car_name
         FROM rc_car_maintenance_logs l
         JOIN rc_cars rc ON rc.id = l.rc_car_id
         ORDER BY l.created_at DESC LIMIT 100`
      )
    ]);
    res.json({ cars: cars.rows, tracks: tracks.rows, bookings: bookings.rows, maintenanceLogs: logs.rows });
  })
);

bookingRouter.post(
  '/rc/admin/cars',
  requireAuth,
  requirePermission('rc.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        name: z.string().min(2).max(120),
        modelCode: z.string().max(80).optional(),
        scale: z.string().max(30).default('1:10'),
        category: z.string().max(60).default('Off-Road Buggy'),
        description: z.string().max(500).optional(),
        imageUrl: z.string().max(500).optional(),
        hourlyRate: z.number().positive(),
        halfHourRate: z.number().positive()
      })
      .parse(req.body);

    const car = await withTransaction(async (tx) => {
      const rRes = await tx.query<{ id: string }>(
        `INSERT INTO resources (name, resource_type, capacity, open_time, close_time)
         VALUES ($1, 'rc_car', 1, '10:00:00', '22:00:00') RETURNING id`,
        [body.name]
      );
      const cRes = await tx.query(
        `INSERT INTO rc_cars (
          resource_id, name, model_code, scale, category, description, image_url, hourly_rate, half_hour_rate, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'available') RETURNING *`,
        [
          rRes.rows[0].id,
          body.name,
          body.modelCode || null,
          body.scale,
          body.category,
          body.description || null,
          body.imageUrl || null,
          body.hourlyRate,
          body.halfHourRate
        ]
      );
      return cRes.rows[0];
    });
    res.status(201).json({ car });
  })
);

bookingRouter.patch(
  '/rc/admin/cars/:id',
  requireAuth,
  requirePermission('rc.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        name: z.string().min(2).optional(),
        hourlyRate: z.number().positive().optional(),
        halfHourRate: z.number().positive().optional(),
        status: z.enum(['available', 'maintenance', 'damaged', 'retired']).optional(),
        isActive: z.boolean().optional(),
        imageUrl: z.string().max(500).nullable().optional()
      })
      .parse(req.body);

    const upd = await withTransaction(async (tx) => {
      const cRes = await tx.query(
        `UPDATE rc_cars SET
          name = COALESCE($2, name),
          hourly_rate = COALESCE($3, hourly_rate),
          half_hour_rate = COALESCE($4, half_hour_rate),
          status = COALESCE($5, status),
          is_active = COALESCE($6, is_active),
          image_url = CASE WHEN $7::boolean THEN $8 ELSE image_url END,
          updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [
          req.params.id,
          body.name ?? null,
          body.hourlyRate ?? null,
          body.halfHourRate ?? null,
          body.status ?? null,
          body.isActive ?? null,
          body.imageUrl !== undefined,
          body.imageUrl ?? null
        ]
      );
      if (cRes.rowCount === 0) throw new HttpError(404, 'RC Car not found', 'NOT_FOUND');
      if (body.status) {
        await tx.query(`UPDATE resources SET in_maintenance = $2 WHERE id = $1`, [
          cRes.rows[0].resource_id,
          body.status !== 'available'
        ]);
      }
      return cRes.rows[0];
    });
    res.json({ car: upd });
  })
);

bookingRouter.post(
  '/rc/admin/cars/:id/maintenance',
  requireAuth,
  requirePermission('rc.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        logType: z.enum(['damage', 'repair', 'routine_service', 'inspection']),
        description: z.string().min(2).max(500),
        cost: z.number().min(0).default(0),
        setCarStatus: z.enum(['available', 'maintenance', 'damaged', 'retired']).optional()
      })
      .parse(req.body);

    const log = await withTransaction(async (tx) => {
      const ins = await tx.query(
        `INSERT INTO rc_car_maintenance_logs (rc_car_id, log_type, description, cost, logged_by)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [req.params.id, body.logType, body.description, body.cost, req.user!.id]
      );
      if (body.setCarStatus) {
        const carUpd = await tx.query<{ resource_id: string }>(
          `UPDATE rc_cars SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING resource_id`,
          [req.params.id, body.setCarStatus]
        );
        if (carUpd.rowCount > 0) {
          await tx.query(`UPDATE resources SET in_maintenance = $2 WHERE id = $1`, [
            carUpd.rows[0].resource_id,
            body.setCarStatus !== 'available'
          ]);
        }
      }
      return ins.rows[0];
    });
    res.status(201).json({ log });
  })
);

bookingRouter.patch(
  '/rc/admin/bookings/:id/status',
  requireAuth,
  requirePermission('rc.manage'),
  asyncHandler(async (req, res) => {
    const body = z.object({ status: z.enum(['confirmed', 'checked_in', 'completed', 'cancelled', 'rejected']) }).parse(req.body);
    const upd = await withTransaction(async (tx) => {
      const bRes = await tx.query('SELECT * FROM rc_bookings WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (bRes.rowCount === 0) throw new HttpError(404, 'RC booking not found', 'NOT_FOUND');

      const rbRows = await tx.query<{ id: string }>(
        `SELECT id FROM resource_bookings WHERE booking_kind = 'rc' AND reference_id = $1`,
        [req.params.id]
      );
      await updateResourceBookingStatus(
        rbRows.rows.map((r) => r.id),
        body.status,
        tx
      );
      const resUpd = await tx.query(
        `UPDATE rc_bookings SET status = $2,
           checked_in_at = CASE WHEN $2 = 'checked_in' THEN NOW() ELSE checked_in_at END,
           checked_in_by = CASE WHEN $2 = 'checked_in' THEN $3 ELSE checked_in_by END,
           updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [req.params.id, body.status, req.user!.id]
      );
      return resUpd.rows[0];
    });
    res.json({ booking: upd });
  })
);

bookingRouter.post(
  '/rc/admin/bookings/:id/pay',
  requireAuth,
  requirePermission('rc.manage', 'finance.view'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        amount: z.number().positive(),
        paymentMethod: z.enum(['cash', 'upi', 'card', 'online_gateway', 'bank_transfer', 'other']),
        paymentType: z.enum(['full', 'partial', 'advance', 'balance']).default('full'),
        referenceNumber: z.string().max(120).optional()
      })
      .parse(req.body);

    const bRes = await db.query<{ customer_id: string }>('SELECT customer_id FROM rc_bookings WHERE id = $1', [
      req.params.id
    ]);
    if (bRes.rowCount === 0) throw new HttpError(404, 'RC booking not found', 'NOT_FOUND');

    const payment = await withTransaction((tx) =>
      recordPayment(
        {
          businessSection: 'rc',
          rcBookingId: param(req.params.id),
          customerId: bRes.rows[0].customer_id,
          paymentType: body.paymentType,
          paymentMethod: body.paymentMethod,
          amount: body.amount,
          referenceNumber: body.referenceNumber,
          userId: req.user!.id
        },
        tx
      )
    );
    res.status(201).json({ payment });
  })
);

// ==================== EVENTS ====================
bookingRouter.get(
  '/events/packages',
  asyncHandler(async (_req, res) => {
    const pkgs = await db.query('SELECT * FROM event_packages WHERE is_active = TRUE ORDER BY base_price ASC');
    res.json({ packages: pkgs.rows });
  })
);

bookingRouter.post(
  '/events/inquiries',
  rateLimit({ windowMs: 10 * 60 * 1000, max: 20, keyPrefix: 'event-inquiry' }),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        packageId: z.string().uuid().nullable().optional(),
        scopeType: z.enum(['turf_plus_cafe', 'cafe_only', 'turf_only', 'custom']),
        occasion: z.string().min(2).max(100),
        eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startTime: z.string().regex(/^\d{2}:\d{2}$/),
        endTime: z.string().regex(/^\d{2}:\d{2}$/),
        guestCount: z.number().int().min(1).max(500),
        foodRequirements: z.string().max(1000).optional(),
        decorationRequirements: z.string().max(1000).optional(),
        specialRequests: z.string().max(1000).optional(),
        customerName: z.string().min(2).max(120),
        customerPhone: z.string().min(8).max(20),
        customerEmail: z.string().email().optional().or(z.literal(''))
      })
      .parse(req.body);

    const booking = await createEventInquiryOrBooking({
      ...body,
      customerEmail: body.customerEmail || undefined
    });
    res.status(201).json({ booking });
  })
);

bookingRouter.get(
  '/events/admin/overview',
  requireAuth,
  requirePermission('events.view', 'events.manage'),
  asyncHandler(async (_req, res) => {
    const [packages, bookings, areas] = await Promise.all([
      db.query('SELECT * FROM event_packages ORDER BY base_price ASC'),
      db.query(
        `SELECT eb.*, ep.name AS package_name, c.full_name AS customer_name, c.phone AS customer_phone
         FROM event_bookings eb
         LEFT JOIN event_packages ep ON ep.id = eb.package_id
         JOIN customers c ON c.id = eb.customer_id
         ORDER BY eb.event_date DESC, eb.created_at DESC LIMIT 150`
      ),
      db.query('SELECT * FROM event_areas ORDER BY name ASC')
    ]);
    res.json({ packages: packages.rows, bookings: bookings.rows, areas: areas.rows });
  })
);

bookingRouter.post(
  '/events/admin/packages',
  requireAuth,
  requirePermission('events.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        name: z.string().min(2).max(150),
        scopeType: z.enum(['turf_plus_cafe', 'cafe_only', 'turf_only', 'custom']),
        description: z.string().max(1000).optional(),
        includedFacilities: z.array(z.string()).default([]),
        includedFoodOptions: z.string().max(1000).optional(),
        decorationsIncluded: z.string().max(500).optional(),
        defaultDurationHours: z.number().positive().default(3),
        basePrice: z.number().min(0),
        depositPercent: z.number().min(0).max(100).default(30),
        maxGuests: z.number().int().min(1).default(50)
      })
      .parse(req.body);
    const slug = `${body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
    const ins = await db.query(
      `INSERT INTO event_packages (
        name, slug, scope_type, description, included_facilities, included_food_options,
        decorations_included, default_duration_hours, base_price, deposit_percent, max_guests
      ) VALUES ($1, $2, $3, $4, $5::text[], $6, $7, $8, $9, $10, $11) RETURNING *`,
      [
        body.name,
        slug,
        body.scopeType,
        body.description || null,
        body.includedFacilities,
        body.includedFoodOptions || null,
        body.decorationsIncluded || null,
        body.defaultDurationHours,
        body.basePrice,
        body.depositPercent,
        body.maxGuests
      ]
    );
    res.status(201).json({ package: ins.rows[0] });
  })
);

bookingRouter.patch(
  '/events/admin/bookings/:id/quote',
  requireAuth,
  requirePermission('events.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        quotedAmount: z.number().min(0),
        additionalCharges: z.number().min(0).default(0),
        discountAmount: z.number().min(0).default(0),
        depositRequired: z.number().min(0),
        quotationNotes: z.string().max(1000).optional()
      })
      .parse(req.body);

    const netAmount = Math.max(0, body.quotedAmount + body.additionalCharges - body.discountAmount);
    const upd = await db.query(
      `UPDATE event_bookings
       SET quoted_amount = $2, additional_charges = $3, discount_amount = $4,
           net_amount = $5, deposit_required = $6, quotation_notes = $7,
           quotation_sent_at = NOW(), status = 'quoted', updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [
        req.params.id,
        body.quotedAmount,
        body.additionalCharges,
        body.discountAmount,
        netAmount,
        body.depositRequired,
        body.quotationNotes || null
      ]
    );
    if (upd.rowCount === 0) throw new HttpError(404, 'Event booking not found', 'NOT_FOUND');

    const cust = await db.query<{ full_name: string; phone: string }>('SELECT full_name, phone FROM customers WHERE id = $1', [
      upd.rows[0].customer_id
    ]);
    if (cust.rowCount > 0) {
      queueAndSendNotification({
        customerId: upd.rows[0].customer_id,
        recipientPhone: cust.rows[0].phone,
        eventKey: 'event_quotation',
        variables: {
          name: cust.rows[0].full_name,
          booking_ref: upd.rows[0].booking_ref,
          amount: netAmount
        },
        referenceType: 'event_booking',
        referenceId: upd.rows[0].id
      }).catch(() => undefined);
    }

    res.json({ booking: upd.rows[0] });
  })
);

bookingRouter.post(
  '/events/admin/bookings/:id/confirm',
  requireAuth,
  requirePermission('events.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        turfFieldId: z.string().uuid().optional(),
        eventAreaId: z.string().uuid().optional()
      })
      .parse(req.body || {});
    const booking = await confirmEventAndReserveResources({
      eventBookingId: param(req.params.id),
      staffUserId: req.user!.id,
      staffEmail: req.user!.email,
      turfFieldId: body.turfFieldId,
      eventAreaId: body.eventAreaId
    });
    res.json({ booking });
  })
);

bookingRouter.post(
  '/events/admin/bookings/:id/cancel',
  requireAuth,
  requirePermission('events.manage'),
  asyncHandler(async (req, res) => {
    const booking = await cancelEventBooking(param(req.params.id), req.user!.id, req.user!.email);
    res.json({ booking });
  })
);

bookingRouter.post(
  '/events/admin/bookings/:id/check-in',
  requireAuth,
  requirePermission('events.manage'),
  asyncHandler(async (req, res) => {
    const upd = await db.query(
      `UPDATE event_bookings SET status = 'checked_in', checked_in_at = NOW(), checked_in_by = $2, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [req.params.id, req.user!.id]
    );
    if (upd.rowCount === 0) throw new HttpError(404, 'Event booking not found', 'NOT_FOUND');
    res.json({ booking: upd.rows[0] });
  })
);

bookingRouter.post(
  '/events/admin/bookings/:id/pay',
  requireAuth,
  requirePermission('events.manage', 'finance.view'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        amount: z.number().positive(),
        paymentMethod: z.enum(['cash', 'upi', 'card', 'online_gateway', 'bank_transfer', 'other']),
        paymentType: z.enum(['full', 'partial', 'advance', 'balance']).default('advance'),
        referenceNumber: z.string().max(120).optional()
      })
      .parse(req.body);

    const evRes = await db.query<{ customer_id: string }>('SELECT customer_id FROM event_bookings WHERE id = $1', [
      req.params.id
    ]);
    if (evRes.rowCount === 0) throw new HttpError(404, 'Event booking not found', 'NOT_FOUND');

    const payment = await withTransaction((tx) =>
      recordPayment(
        {
          businessSection: 'events',
          eventBookingId: param(req.params.id),
          customerId: evRes.rows[0].customer_id,
          paymentType: body.paymentType,
          paymentMethod: body.paymentMethod,
          amount: body.amount,
          referenceNumber: body.referenceNumber,
          userId: req.user!.id
        },
        tx
      )
    );
    res.status(201).json({ payment });
  })
);

// ==================== CENTRAL RESOURCE CALENDAR ====================
bookingRouter.get(
  '/resources/schedule',
  requireAuth,
  requirePermission('dashboard.view'),
  asyncHandler(async (req, res) => {
    await expireStaleHolds();
    const date = String(req.query.date || '');
    const resources = await db.query('SELECT * FROM resources ORDER BY resource_type, name');
    let allocations: any[] = [];
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const start = istDateTimeToDate(date, '00:00').toISOString();
      const end = istDateTimeToDate(date, '23:59').toISOString();
      const resAlloc = await db.query(
        `SELECT rb.*, r.name AS resource_name, r.resource_type
         FROM resource_bookings rb
         JOIN resources r ON r.id = rb.resource_id
         WHERE rb.start_at < $2 AND rb.end_at > $1
           AND rb.status IN ('hold', 'pending', 'confirmed', 'checked_in', 'completed')
         ORDER BY rb.start_at ASC`,
        [start, end]
      );
      allocations = resAlloc.rows;
    }
    res.json({ resources: resources.rows, allocations });
  })
);

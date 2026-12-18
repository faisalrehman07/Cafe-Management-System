import { DbExecutor, db } from '../db/client.js';
import { HttpError } from '../utils/httpError.js';

export async function expireStaleHolds(executor: DbExecutor = db): Promise<void> {
  await executor.query(
    `UPDATE resource_bookings
     SET status = 'expired'
     WHERE status = 'hold' AND hold_expires_at IS NOT NULL AND hold_expires_at <= NOW()`
  );
  await executor.query(
    `UPDATE turf_bookings tb
     SET status = 'expired', updated_at = NOW()
     FROM resource_bookings rb
     WHERE tb.resource_booking_id = rb.id AND rb.status = 'expired' AND tb.status = 'hold'`
  );
}

export interface ReserveResourceRequest {
  resourceId: string;
  bookingKind: 'turf' | 'rc' | 'event' | 'maintenance_block' | 'manual_block';
  referenceId?: string | null;
  startAt: Date;
  endAt: Date;
  quantity?: number;
  status?: 'hold' | 'pending' | 'confirmed';
  holdMinutes?: number;
  notes?: string | null;
}

/**
 * Atomically checks resource capacity, maintenance status, and overlapping reservations,
 * and reserves all requested resources inside the caller's transaction (or fails all).
 */
export async function reserveResourcesAtomically(
  requests: ReserveResourceRequest[],
  executor: DbExecutor
): Promise<string[]> {
  await expireStaleHolds(executor);

  // Lock resources in deterministic UUID order to avoid deadlocks
  const sortedIds = Array.from(new Set(requests.map((r) => r.resourceId))).sort();
  const resourceMap = new Map<
    string,
    { id: string; name: string; capacity: number; is_active: boolean; in_maintenance: boolean }
  >();

  for (const rId of sortedIds) {
    const res = await executor.query<{
      id: string;
      name: string;
      capacity: number;
      is_active: boolean;
      in_maintenance: boolean;
    }>(
      'SELECT id, name, capacity, is_active, in_maintenance FROM resources WHERE id = $1 FOR UPDATE',
      [rId]
    );
    if (res.rowCount === 0) {
      throw new HttpError(404, `Resource ${rId} not found`, 'RESOURCE_NOT_FOUND');
    }
    resourceMap.set(rId, res.rows[0]);
  }

  const createdIds: string[] = [];

  for (const req of requests) {
    if (req.endAt <= req.startAt) {
      throw new HttpError(400, 'End time must be after start time', 'INVALID_TIME_RANGE');
    }
    const resource = resourceMap.get(req.resourceId)!;
    const qty = req.quantity ?? 1;

    if (!resource.is_active) {
      throw new HttpError(409, `${resource.name} is currently inactive`, 'RESOURCE_INACTIVE');
    }
    if (resource.in_maintenance && req.bookingKind !== 'maintenance_block') {
      throw new HttpError(409, `${resource.name} is currently under maintenance`, 'RESOURCE_MAINTENANCE');
    }

    const overlapRes = await executor.query<{ used: string }>(
      `SELECT COALESCE(SUM(quantity), 0) AS used
       FROM resource_bookings
       WHERE resource_id = $1
         AND status IN ('hold', 'pending', 'confirmed', 'checked_in')
         AND (status != 'hold' OR hold_expires_at IS NULL OR hold_expires_at > NOW())
         AND start_at < $3
         AND end_at > $2`,
      [req.resourceId, req.startAt.toISOString(), req.endAt.toISOString()]
    );

    const used = Number(overlapRes.rows[0].used);
    if (used + qty > resource.capacity) {
      throw new HttpError(
        409,
        `${resource.name} is not available for the selected time slot (capacity ${resource.capacity}, booked ${used})`,
        'BOOKING_CONFLICT'
      );
    }

    const holdExpiresAt =
      (req.status || 'confirmed') === 'hold'
        ? new Date(Date.now() + (req.holdMinutes || 10) * 60 * 1000).toISOString()
        : null;

    const ins = await executor.query<{ id: string }>(
      `INSERT INTO resource_bookings (
        resource_id, booking_kind, reference_id, start_at, end_at,
        quantity, status, hold_expires_at, notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [
        req.resourceId,
        req.bookingKind,
        req.referenceId || null,
        req.startAt.toISOString(),
        req.endAt.toISOString(),
        qty,
        req.status || 'confirmed',
        holdExpiresAt,
        req.notes || null
      ]
    );
    createdIds.push(ins.rows[0].id);
  }

  return createdIds;
}

export async function updateResourceBookingStatus(
  resourceBookingIds: string[],
  status: 'confirmed' | 'checked_in' | 'completed' | 'cancelled' | 'rejected' | 'expired',
  executor: DbExecutor
): Promise<void> {
  if (resourceBookingIds.length === 0) return;
  await executor.query(
    `UPDATE resource_bookings
     SET status = $2, hold_expires_at = CASE WHEN $2 = 'confirmed' THEN NULL ELSE hold_expires_at END
     WHERE id = ANY($1::uuid[])`,
    [resourceBookingIds, status]
  );
}

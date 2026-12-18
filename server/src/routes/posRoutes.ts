import { Router } from 'express';
import { z } from 'zod';
import QRCode from 'qrcode';
import { db, withTransaction } from '../db/client.js';
import { asyncHandler, HttpError, param } from '../utils/httpError.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import {
  generateOpaqueTableToken,
  getOrCreateActiveTableSession,
  getSessionRunningBill,
  reviewCancellationRequest,
  submitOrder,
  updateOrderItemStatus
} from '../services/qrOrderingService.js';
import { finalizeCafeSessionInvoice, recordPayment } from '../services/financeService.js';
import { generateRef } from '../utils/time.js';
import { recordAuditLog } from '../services/auditService.js';
import { broadcastStaffEvent, broadcastTableEvent } from '../services/realtimeService.js';
import { env } from '../config/env.js';

export const posRouter = Router();

// Counter POS overview: active orders, tables, pending cancellation requests, KDS summary
posRouter.get(
  '/overview',
  requireAuth,
  requirePermission('pos.manage', 'dashboard.view'),
  asyncHandler(async (_req, res) => {
    const [tables, activeSessions, orders, cancelReqs] = await Promise.all([
      db.query(
        `SELECT t.*,
                q.id AS qr_id, q.token AS qr_token, q.is_active AS qr_active, q.scan_count, q.last_scanned_at,
                ds.id AS active_session_id, ds.session_code, ds.status AS session_status, ds.opened_at, ds.last_activity_at
         FROM tables t
         LEFT JOIN table_qr_codes q ON q.table_id = t.id AND q.is_active = TRUE
         LEFT JOIN LATERAL (
           SELECT * FROM dining_sessions
           WHERE table_id = t.id AND status IN ('active', 'bill_requested', 'finalized')
           ORDER BY opened_at DESC LIMIT 1
         ) ds ON TRUE
         ORDER BY t.table_number ASC`
      ),
      db.query(
        `SELECT ds.*, t.table_number, t.name AS table_name,
                (SELECT COUNT(*) FROM orders o WHERE o.dining_session_id = ds.id AND o.status != 'cancelled') AS order_count,
                (SELECT COALESCE(SUM(o.grand_total), 0) FROM orders o WHERE o.dining_session_id = ds.id AND o.status != 'cancelled') AS running_total
         FROM dining_sessions ds
         LEFT JOIN tables t ON t.id = ds.table_id
         WHERE ds.status IN ('active', 'bill_requested', 'finalized')
         ORDER BY ds.last_activity_at DESC`
      ),
      db.query(
        `SELECT o.*, ds.session_code, t.table_number, t.name AS table_name
         FROM orders o
         JOIN dining_sessions ds ON ds.id = o.dining_session_id
         LEFT JOIN tables t ON t.id = ds.table_id
         WHERE o.created_at >= NOW() - INTERVAL '48 hours'
         ORDER BY o.created_at DESC LIMIT 100`
      ),
      db.query(
        `SELECT cr.*, o.order_number, oi.item_name_snapshot, oi.quantity, t.table_number
         FROM cancellation_requests cr
         JOIN orders o ON o.id = cr.order_id
         JOIN order_items oi ON oi.id = cr.order_item_id
         JOIN dining_sessions ds ON ds.id = cr.dining_session_id
         LEFT JOIN tables t ON t.id = ds.table_id
         WHERE cr.status = 'pending'
         ORDER BY cr.created_at ASC`
      )
    ]);

    const orderIds = orders.rows.map((o) => o.id);
    let itemsByOrder = new Map<string, any[]>();
    if (orderIds.length > 0) {
      const oiRes = await db.query(
        `SELECT oi.*, ks.name AS station_name, ks.slug AS station_slug
         FROM order_items oi
         LEFT JOIN kitchen_stations ks ON ks.id = oi.station_id
         WHERE oi.order_id = ANY($1::uuid[])
         ORDER BY oi.created_at ASC`,
        [orderIds]
      );
      for (const item of oiRes.rows) {
        const list = itemsByOrder.get(item.order_id) || [];
        list.push(item);
        itemsByOrder.set(item.order_id, list);
      }
    }

    res.json({
      tables: tables.rows,
      activeSessions: activeSessions.rows,
      orders: orders.rows.map((o) => ({ ...o, items: itemsByOrder.get(o.id) || [] })),
      pendingCancellationRequests: cancelReqs.rows
    });
  })
);

// Table management & QR codes
posRouter.post(
  '/tables',
  requireAuth,
  requirePermission('tables.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        tableNumber: z.string().min(1).max(30),
        name: z.string().min(1).max(100),
        capacity: z.number().int().min(1).max(40).default(4),
        area: z.string().min(1).max(80).default('Main Lounge')
      })
      .parse(req.body);

    const created = await withTransaction(async (tx) => {
      const tRes = await tx.query(
        `INSERT INTO tables (table_number, name, capacity, area) VALUES ($1, $2, $3, $4) RETURNING *`,
        [body.tableNumber, body.name, body.capacity, body.area]
      );
      const { token, signature } = generateOpaqueTableToken();
      const qRes = await tx.query(
        `INSERT INTO table_qr_codes (table_id, token, signature, is_active, created_by)
         VALUES ($1, $2, $3, TRUE, $4) RETURNING *`,
        [tRes.rows[0].id, token, signature, req.user!.id]
      );
      return { table: tRes.rows[0], qr: qRes.rows[0] };
    });

    res.status(201).json(created);
  })
);

posRouter.patch(
  '/tables/:id',
  requireAuth,
  requirePermission('tables.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        tableNumber: z.string().min(1).max(30).optional(),
        name: z.string().min(1).max(100).optional(),
        capacity: z.number().int().min(1).max(40).optional(),
        area: z.string().min(1).max(80).optional(),
        isActive: z.boolean().optional()
      })
      .parse(req.body);

    const upd = await db.query(
      `UPDATE tables SET
        table_number = COALESCE($2, table_number),
        name = COALESCE($3, name),
        capacity = COALESCE($4, capacity),
        area = COALESCE($5, area),
        is_active = COALESCE($6, is_active),
        updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [
        req.params.id,
        body.tableNumber ?? null,
        body.name ?? null,
        body.capacity ?? null,
        body.area ?? null,
        body.isActive ?? null
      ]
    );
    if (upd.rowCount === 0) throw new HttpError(404, 'Table not found', 'NOT_FOUND');
    res.json({ table: upd.rows[0] });
  })
);

posRouter.post(
  '/tables/:id/qr/regenerate',
  requireAuth,
  requirePermission('tables.manage'),
  asyncHandler(async (req, res) => {
    const { token, signature } = generateOpaqueTableToken();
    const newQr = await withTransaction(async (tx) => {
      await tx.query(
        `UPDATE table_qr_codes SET is_active = FALSE, deactivated_at = NOW() WHERE table_id = $1 AND is_active = TRUE`,
        [req.params.id]
      );
      const ins = await tx.query(
        `INSERT INTO table_qr_codes (table_id, token, signature, is_active, created_by)
         VALUES ($1, $2, $3, TRUE, $4) RETURNING *`,
        [req.params.id, token, signature, req.user!.id]
      );
      return ins.rows[0];
    });
    await recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'table_qr.regenerated',
      entityType: 'table',
      entityId: param(req.params.id),
      afterData: { qrId: newQr.id }
    });
    res.json({ qr: newQr });
  })
);

posRouter.post(
  '/tables/:id/qr/deactivate',
  requireAuth,
  requirePermission('tables.manage'),
  asyncHandler(async (req, res) => {
    await db.query(
      `UPDATE table_qr_codes SET is_active = FALSE, deactivated_at = NOW() WHERE table_id = $1 AND is_active = TRUE`,
      [req.params.id]
    );
    await recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'table_qr.deactivated',
      entityType: 'table',
      entityId: param(req.params.id)
    });
    res.json({ ok: true });
  })
);

posRouter.get(
  '/tables/:id/qr/image',
  requireAuth,
  requirePermission('tables.manage', 'pos.manage'),
  asyncHandler(async (req, res) => {
    const qrRes = await db.query<{ token: string; table_number: string }>(
      `SELECT q.token, t.table_number FROM table_qr_codes q
       JOIN tables t ON t.id = q.table_id
       WHERE q.table_id = $1 AND q.is_active = TRUE LIMIT 1`,
      [req.params.id]
    );
    if (qrRes.rowCount === 0) throw new HttpError(404, 'No active QR code for this table', 'NOT_FOUND');

    const baseUrl = String(req.query.baseUrl || env.CLIENT_URL).replace(/\/$/, '');
    const targetUrl = `${baseUrl}/t/${qrRes.rows[0].token}`;
    const pngBuffer = await QRCode.toBuffer(targetUrl, {
      width: 512,
      margin: 2,
      color: { dark: '#0A0A0C', light: '#FFFFFF' }
    });

    res.setHeader('Content-Type', 'image/png');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="TOR-${qrRes.rows[0].table_number}-QR.png"`
    );
    res.send(pngBuffer);
  })
);

posRouter.post(
  '/tables/:id/open-session',
  requireAuth,
  requirePermission('pos.manage'),
  asyncHandler(async (req, res) => {
    const session = await getOrCreateActiveTableSession(param(req.params.id), { openedBy: req.user!.id });
    res.json({ session });
  })
);

posRouter.post(
  '/tables/transfer',
  requireAuth,
  requirePermission('pos.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        fromTableId: z.string().uuid(),
        toTableId: z.string().uuid()
      })
      .parse(req.body);
    if (body.fromTableId === body.toTableId) {
      throw new HttpError(400, 'Source and target tables must be different', 'INVALID_TRANSFER');
    }

    await withTransaction(async (tx) => {
      const fromSess = await tx.query<{ id: string }>(
        `SELECT id FROM dining_sessions WHERE table_id = $1 AND status IN ('active', 'bill_requested', 'finalized') ORDER BY opened_at DESC LIMIT 1 FOR UPDATE`,
        [body.fromTableId]
      );
      if (fromSess.rowCount === 0) {
        throw new HttpError(404, 'No active session on source table', 'NO_SESSION');
      }
      const toSess = await tx.query<{ id: string }>(
        `SELECT id FROM dining_sessions WHERE table_id = $1 AND status IN ('active', 'bill_requested', 'finalized') ORDER BY opened_at DESC LIMIT 1 FOR UPDATE`,
        [body.toTableId]
      );

      if (toSess.rowCount > 0) {
        // Merge orders into target active session without losing order history
        await tx.query(`UPDATE orders SET dining_session_id = $2 WHERE dining_session_id = $1`, [
          fromSess.rows[0].id,
          toSess.rows[0].id
        ]);
        await tx.query(`UPDATE payments SET dining_session_id = $2 WHERE dining_session_id = $1`, [
          fromSess.rows[0].id,
          toSess.rows[0].id
        ]);
        await tx.query(
          `UPDATE dining_sessions SET status = 'closed', closed_at = NOW(), closed_by = $2, notes = COALESCE(notes, '') || ' [Merged]' WHERE id = $1`,
          [fromSess.rows[0].id, req.user!.id]
        );
      } else {
        await tx.query(`UPDATE dining_sessions SET table_id = $2, last_activity_at = NOW() WHERE id = $1`, [
          fromSess.rows[0].id,
          body.toTableId
        ]);
      }

      await tx.query(`UPDATE tables SET status = 'available', updated_at = NOW() WHERE id = $1`, [body.fromTableId]);
      await tx.query(`UPDATE tables SET status = 'occupied', updated_at = NOW() WHERE id = $1`, [body.toTableId]);

      await recordAuditLog(
        {
          actorUserId: req.user!.id,
          actorEmail: req.user!.email,
          action: 'table.transferred_or_merged',
          entityType: 'dining_session',
          entityId: fromSess.rows[0].id,
          afterData: body
        },
        tx
      );
    });

    broadcastStaffEvent('pos.refresh', {});
    res.json({ ok: true });
  })
);

posRouter.post(
  '/sessions/:id/close',
  requireAuth,
  requirePermission('pos.finalize_bill', 'pos.manage'),
  asyncHandler(async (req, res) => {
    const sess = await withTransaction(async (tx) => {
      const sRes = await tx.query<{ id: string; table_id: string | null }>(
        'SELECT id, table_id FROM dining_sessions WHERE id = $1 FOR UPDATE',
        [req.params.id]
      );
      if (sRes.rowCount === 0) throw new HttpError(404, 'Session not found', 'NOT_FOUND');

      await tx.query(
        `UPDATE dining_sessions SET status = 'closed', closed_by = $2, closed_at = NOW() WHERE id = $1`,
        [req.params.id, req.user!.id]
      );
      if (sRes.rows[0].table_id) {
        await tx.query(`UPDATE tables SET status = 'available', updated_at = NOW() WHERE id = $1`, [
          sRes.rows[0].table_id
        ]);
        broadcastTableEvent(sRes.rows[0].table_id, 'session.closed', { diningSessionId: req.params.id });
      }
      return sRes.rows[0];
    });
    broadcastStaffEvent('pos.refresh', { diningSessionId: sess.id });
    res.json({ ok: true });
  })
);

// Manual counter / takeaway order
posRouter.post(
  '/orders',
  requireAuth,
  requirePermission('pos.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        orderType: z.enum(['dine_in', 'takeaway']),
        tableId: z.string().uuid().nullable().optional(),
        diningSessionId: z.string().uuid().nullable().optional(),
        customerName: z.string().max(120).optional(),
        customerPhone: z.string().max(20).optional(),
        discountAmount: z.number().min(0).default(0),
        discountReason: z.string().max(250).optional(),
        notes: z.string().max(400).optional(),
        items: z
          .array(
            z.object({
              menuItemId: z.string().uuid(),
              variantId: z.string().uuid().nullable().optional(),
              addonIds: z.array(z.string().uuid()).optional(),
              quantity: z.number().int().min(1).max(100),
              prepNotes: z.string().max(250).nullable().optional()
            })
          )
          .min(1)
      })
      .parse(req.body);

    if (body.discountAmount > 0 && !req.user!.roles.includes('owner') && !req.user!.permissions.includes('pos.discount')) {
      throw new HttpError(403, 'You do not have permission to apply discounts', 'FORBIDDEN');
    }

    let sessionId = body.diningSessionId || null;
    if (!sessionId) {
      if (body.orderType === 'dine_in') {
        if (!body.tableId) throw new HttpError(400, 'Select a table for dine-in order', 'TABLE_REQUIRED');
        const sess = await getOrCreateActiveTableSession(body.tableId, { openedBy: req.user!.id });
        sessionId = sess.id;
      } else {
        const takeSess = await db.query<{ id: string }>(
          `INSERT INTO dining_sessions (session_code, session_type, status, allow_shared_ordering, opened_by)
           VALUES ($1, 'takeaway', 'active', FALSE, $2) RETURNING id`,
          [generateRef('TKW'), req.user!.id]
        );
        sessionId = takeSess.rows[0].id;
      }
    }

    const result = await submitOrder({
      diningSessionId: sessionId!,
      orderSource: 'pos',
      orderType: body.orderType,
      customerName: body.customerName,
      customerPhone: body.customerPhone,
      items: body.items,
      discountAmount: body.discountAmount,
      discountReason: body.discountReason,
      notes: body.notes,
      staffUserId: req.user!.id
    });

    const bill = await getSessionRunningBill(sessionId!);
    res.status(201).json({ order: result.order, bill });
  })
);

posRouter.get(
  '/sessions/:id/bill',
  requireAuth,
  requirePermission('pos.manage', 'finance.view'),
  asyncHandler(async (req, res) => {
    const bill = await getSessionRunningBill(param(req.params.id));
    res.json(bill);
  })
);

posRouter.post(
  '/sessions/:id/finalize',
  requireAuth,
  requirePermission('pos.finalize_bill', 'pos.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        discountAmount: z.number().min(0).optional(),
        notes: z.string().max(400).optional()
      })
      .parse(req.body || {});
    const invoice = await finalizeCafeSessionInvoice({
      diningSessionId: param(req.params.id),
      discountAmount: body.discountAmount,
      notes: body.notes,
      userId: req.user!.id,
      actorEmail: req.user!.email
    });
    res.json({ invoice });
  })
);

posRouter.post(
  '/sessions/:id/pay',
  requireAuth,
  requirePermission('pos.finalize_bill', 'pos.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        paymentMethod: z.enum(['cash', 'upi', 'card', 'online_gateway', 'bank_transfer', 'other']),
        amount: z.number().positive(),
        paymentType: z.enum(['full', 'partial', 'advance', 'balance']).default('full'),
        referenceNumber: z.string().max(120).optional(),
        notes: z.string().max(300).optional(),
        closeSessionAfterFullPay: z.boolean().default(true)
      })
      .parse(req.body);

    const out = await withTransaction(async (tx) => {
      const invRes = await tx.query<{ id: string; customer_id: string | null }>(
        `SELECT id, customer_id FROM invoices WHERE dining_session_id = $1 AND status != 'void' LIMIT 1`,
        [req.params.id]
      );
      let invoiceId = invRes.rows[0]?.id || null;
      const sessRes = await tx.query<{ id: string; table_id: string | null; primary_customer_id: string | null }>(
        'SELECT id, table_id, primary_customer_id FROM dining_sessions WHERE id = $1',
        [req.params.id]
      );
      if (sessRes.rowCount === 0) throw new HttpError(404, 'Session not found', 'NOT_FOUND');

      const payment = await recordPayment(
        {
          businessSection: 'cafe',
          invoiceId,
          diningSessionId: param(req.params.id),
          customerId: invRes.rows[0]?.customer_id || sessRes.rows[0].primary_customer_id,
          paymentType: body.paymentType,
          paymentMethod: body.paymentMethod,
          amount: body.amount,
          referenceNumber: body.referenceNumber,
          notes: body.notes,
          userId: req.user!.id
        },
        tx
      );

      if (invoiceId && body.closeSessionAfterFullPay) {
        const refreshedInv = await tx.query<{ payment_status: string }>('SELECT payment_status FROM invoices WHERE id = $1', [
          invoiceId
        ]);
        if (refreshedInv.rows[0]?.payment_status === 'paid') {
          await tx.query(`UPDATE dining_sessions SET status = 'closed', closed_by = $2, closed_at = NOW() WHERE id = $1`, [
            req.params.id,
            req.user!.id
          ]);
          if (sessRes.rows[0].table_id) {
            await tx.query(`UPDATE tables SET status = 'available', updated_at = NOW() WHERE id = $1`, [
              sessRes.rows[0].table_id
            ]);
          }
        }
      }

      return payment;
    });

    broadcastStaffEvent('pos.refresh', { diningSessionId: param(req.params.id) });
    res.status(201).json({ payment: out });
  })
);

posRouter.post(
  '/cancellations/:id/review',
  requireAuth,
  requirePermission('pos.cancel_approve', 'pos.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        decision: z.enum(['approved', 'rejected']),
        reviewNote: z.string().min(2).max(300)
      })
      .parse(req.body);
    const result = await reviewCancellationRequest({
      requestId: param(req.params.id),
      decision: body.decision,
      reviewNote: body.reviewNote,
      staffUserId: req.user!.id,
      staffEmail: req.user!.email
    });
    res.json(result);
  })
);

// Kitchen Display System (KDS)
posRouter.get(
  '/kds/tickets',
  requireAuth,
  requirePermission('kds.update', 'pos.manage'),
  asyncHandler(async (req, res) => {
    const stationSlug = req.query.station ? String(req.query.station) : null;
    const tickets = await db.query(
      `SELECT kt.*, o.order_number, o.order_type, o.order_source, o.notes AS order_notes,
              o.created_at AS order_created_at, t.table_number, t.name AS table_name,
              ks.name AS station_name, ks.slug AS station_slug
       FROM kitchen_tickets kt
       JOIN orders o ON o.id = kt.order_id
       JOIN dining_sessions ds ON ds.id = o.dining_session_id
       LEFT JOIN tables t ON t.id = ds.table_id
       LEFT JOIN kitchen_stations ks ON ks.id = kt.station_id
       WHERE kt.status IN ('submitted', 'accepted', 'preparing', 'ready')
         AND ($1::text IS NULL OR ks.slug = $1)
       ORDER BY kt.created_at ASC`,
      [stationSlug]
    );

    const orderIds = Array.from(new Set(tickets.rows.map((t) => t.order_id)));
    let items: any[] = [];
    if (orderIds.length > 0) {
      const oi = await db.query(
        `SELECT oi.*, oia_agg.addons
         FROM order_items oi
         LEFT JOIN LATERAL (
           SELECT json_agg(json_build_object('name', addon_name_snapshot, 'price', price)) AS addons
           FROM order_item_addons WHERE order_item_id = oi.id
         ) oia_agg ON TRUE
         WHERE oi.order_id = ANY($1::uuid[]) AND oi.status != 'cancelled'
         ORDER BY oi.created_at ASC`,
        [orderIds]
      );
      items = oi.rows;
    }

    const enriched = tickets.rows.map((t) => ({
      ...t,
      items: items.filter((i) => i.order_id === t.order_id && (t.station_id ? i.station_id === t.station_id : true))
    }));

    res.json({ tickets: enriched });
  })
);

posRouter.patch(
  '/kds/items/:id/status',
  requireAuth,
  requirePermission('kds.update', 'pos.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        status: z.enum(['accepted', 'preparing', 'ready', 'served', 'cancelled']),
        reason: z.string().max(250).optional()
      })
      .parse(req.body);
    const result = await updateOrderItemStatus({
      orderItemId: param(req.params.id),
      newStatus: body.status,
      staffUserId: req.user!.id,
      reason: body.reason
    });
    res.json(result);
  })
);

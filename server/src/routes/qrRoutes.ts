import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/client.js';
import { asyncHandler, HttpError, param } from '../utils/httpError.js';
import {
  createCustomerCancellationRequest,
  customerCancelOrRequestItem,
  getOrCreateActiveTableSession,
  getSessionRunningBill,
  priceCartItems,
  resolveVerifiedQrTable,
  submitOrder
} from '../services/qrOrderingService.js';
import { getSetting } from '../services/settingsService.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { broadcastStaffEvent, broadcastTableEvent } from '../services/realtimeService.js';
import { roundMoney } from '../utils/time.js';

export const qrRouter = Router();

const cartLineSchema = z.object({
  menuItemId: z.string().uuid(),
  variantId: z.string().uuid().nullable().optional(),
  addonIds: z.array(z.string().uuid()).optional(),
  quantity: z.number().int().min(1).max(100),
  prepNotes: z.string().max(250).nullable().optional(),
  expectedUnitPrice: z.number().optional()
});

qrRouter.get(
  '/table/:token',
  asyncHandler(async (req, res) => {
    const tableRow = await resolveVerifiedQrTable(param(req.params.token), req.query.scan === '1');
    const session = await getOrCreateActiveTableSession(tableRow.table_id);
    const runningBill = await getSessionRunningBill(session.id);
    const orderingRules = (await getSetting<any>('ordering_rules')) || {};

    res.json({
      table: {
        id: tableRow.table_id,
        tableNumber: tableRow.table_number,
        name: tableRow.table_name,
        area: tableRow.area,
        capacity: tableRow.capacity,
        status: tableRow.table_status
      },
      session: runningBill.session,
      orders: runningBill.orders,
      items: runningBill.items,
      cancellationRequests: runningBill.cancellationRequests,
      invoice: runningBill.invoice,
      summary: runningBill.summary,
      orderingRules
    });
  })
);

qrRouter.post(
  '/table/:token/estimate',
  asyncHandler(async (req, res) => {
    await resolveVerifiedQrTable(param(req.params.token), false);
    const body = z.object({ items: z.array(cartLineSchema).min(1) }).parse(req.body);
    const estimate = await priceCartItems(body.items, 0);
    res.json(estimate);
  })
);

qrRouter.post(
  '/table/:token/orders',
  rateLimit({ windowMs: 60 * 1000, max: 20, keyPrefix: 'qr-order' }),
  asyncHandler(async (req, res) => {
    const tableRow = await resolveVerifiedQrTable(param(req.params.token), false);
    const body = z
      .object({
        diningSessionId: z.string().uuid().optional(),
        customerName: z.string().min(2).max(120),
        customerPhone: z.string().min(8).max(20),
        customerEmail: z.string().email().optional().or(z.literal('')),
        items: z.array(cartLineSchema).min(1),
        notes: z.string().max(400).optional(),
        idempotencyKey: z.string().min(8).max(120).optional()
      })
      .parse(req.body);

    let sessionId: string;
    if (body.diningSessionId) {
      const sCheck = await db.query<{ id: string; table_id: string | null }>(
        'SELECT id, table_id FROM dining_sessions WHERE id = $1',
        [body.diningSessionId]
      );
      if (sCheck.rowCount === 0 || sCheck.rows[0].table_id !== tableRow.table_id) {
        throw new HttpError(403, 'Session does not belong to this table', 'TABLE_ISOLATION_DENIED');
      }
      sessionId = body.diningSessionId;
    } else {
      const session = await getOrCreateActiveTableSession(tableRow.table_id);
      sessionId = session.id;
    }

    const result = await submitOrder({
      diningSessionId: sessionId,
      orderSource: 'qr',
      orderType: 'dine_in',
      customerName: body.customerName,
      customerPhone: body.customerPhone,
      customerEmail: body.customerEmail || undefined,
      items: body.items,
      notes: body.notes,
      idempotencyKey: body.idempotencyKey
    });

    const bill = await getSessionRunningBill(sessionId);
    res.status(result.deduplicated ? 200 : 201).json({
      order: result.order,
      deduplicated: result.deduplicated,
      bill
    });
  })
);

qrRouter.get(
  '/table/:token/bill',
  asyncHandler(async (req, res) => {
    const tableRow = await resolveVerifiedQrTable(param(req.params.token), false);
    const sessRes = await db.query(
      `SELECT id FROM dining_sessions WHERE table_id = $1 ORDER BY opened_at DESC LIMIT 1`,
      [tableRow.table_id]
    );
    if (sessRes.rowCount === 0) {
      throw new HttpError(404, 'No dining session found for this table', 'NO_SESSION');
    }
    const bill = await getSessionRunningBill(sessRes.rows[0].id);
    res.json(bill);
  })
);

qrRouter.post(
  '/table/:token/request-bill',
  asyncHandler(async (req, res) => {
    const tableRow = await resolveVerifiedQrTable(param(req.params.token), false);
    const sessRes = await db.query<{ id: string }>(
      `SELECT id FROM dining_sessions WHERE table_id = $1 AND status = 'active' ORDER BY opened_at DESC LIMIT 1`,
      [tableRow.table_id]
    );
    if (sessRes.rowCount === 0) {
      throw new HttpError(404, 'No active dining session to request bill for', 'NO_ACTIVE_SESSION');
    }
    const sessionId = sessRes.rows[0].id;
    await db.query(`UPDATE dining_sessions SET status = 'bill_requested', last_activity_at = NOW() WHERE id = $1`, [
      sessionId
    ]);
    await db.query(`UPDATE tables SET status = 'bill_requested', updated_at = NOW() WHERE id = $1`, [
      tableRow.table_id
    ]);
    broadcastStaffEvent('bill.requested', {
      tableId: tableRow.table_id,
      tableNumber: tableRow.table_number,
      diningSessionId: sessionId
    });
    broadcastTableEvent(tableRow.table_id, 'session.updated', { diningSessionId: sessionId });
    res.json({ ok: true, message: 'Final bill request sent to counter staff.' });
  })
);

qrRouter.post(
  '/table/:token/items/:itemId/cancel',
  asyncHandler(async (req, res) => {
    const tableRow = await resolveVerifiedQrTable(param(req.params.token), false);
    const body = z.object({ reason: z.string().max(250).optional(), customerName: z.string().optional() }).parse(req.body || {});
    const result = await customerCancelOrRequestItem({
      tableId: tableRow.table_id,
      orderItemId: param(req.params.itemId),
      reason: body.reason,
      customerName: body.customerName
    });
    res.json(result);
  })
);

qrRouter.post(
  '/table/:token/items/:itemId/cancel-request',
  asyncHandler(async (req, res) => {
    const tableRow = await resolveVerifiedQrTable(param(req.params.token), false);
    const body = z
      .object({
        reason: z.string().min(2).max(300),
        customerName: z.string().max(120).optional()
      })
      .parse(req.body);
    const reqRecord = await createCustomerCancellationRequest({
      tableId: tableRow.table_id,
      orderItemId: param(req.params.itemId),
      reason: body.reason,
      customerName: body.customerName
    });
    res.status(201).json({ request: reqRecord });
  })
);

qrRouter.post(
  '/table/:token/split-bill',
  asyncHandler(async (req, res) => {
    const tableRow = await resolveVerifiedQrTable(param(req.params.token), false);
    const body = z
      .object({
        mode: z.enum(['equal', 'selected_items', 'by_customer']),
        peopleCount: z.number().int().min(2).max(30).optional(),
        selectedItemIds: z.array(z.string().uuid()).optional()
      })
      .parse(req.body);

    const sessRes = await db.query<{ id: string }>(
      `SELECT id FROM dining_sessions WHERE table_id = $1 AND status IN ('active', 'bill_requested', 'finalized') ORDER BY opened_at DESC LIMIT 1`,
      [tableRow.table_id]
    );
    if (sessRes.rowCount === 0) throw new HttpError(404, 'No active session', 'NO_SESSION');
    const bill = await getSessionRunningBill(sessRes.rows[0].id);

    const activeItems = bill.items.filter((i: any) => i.status !== 'cancelled');
    const taxMultiplier =
      bill.summary.subtotal > 0 ? bill.summary.grandTotal / bill.summary.subtotal : 1;

    if (body.mode === 'equal') {
      const n = body.peopleCount || 2;
      const perPerson = roundMoney(bill.summary.grandTotal / n);
      return res.json({ mode: 'equal', peopleCount: n, perPersonAmount: perPerson, total: bill.summary.grandTotal });
    }

    if (body.mode === 'selected_items') {
      const ids = new Set(body.selectedItemIds || []);
      const sub = roundMoney(
        activeItems.filter((i: any) => ids.has(i.id)).reduce((s: number, i: any) => s + Number(i.line_total), 0)
      );
      return res.json({
        mode: 'selected_items',
        selectedSubtotal: sub,
        estimatedShareWithTaxAndDiscounts: roundMoney(sub * taxMultiplier)
      });
    }

    const byCustomer: Record<string, { customerName: string; subtotal: number; estimatedTotal: number }> = {};
    for (const item of activeItems) {
      const key = item.customer_name || 'Table Guest';
      if (!byCustomer[key]) byCustomer[key] = { customerName: key, subtotal: 0, estimatedTotal: 0 };
      byCustomer[key].subtotal = roundMoney(byCustomer[key].subtotal + Number(item.line_total));
      byCustomer[key].estimatedTotal = roundMoney(byCustomer[key].subtotal * taxMultiplier);
    }
    return res.json({ mode: 'by_customer', shares: Object.values(byCustomer) });
  })
);

qrRouter.post(
  '/table/:token/feedback',
  asyncHandler(async (req, res) => {
    const tableRow = await resolveVerifiedQrTable(param(req.params.token), false);
    const body = z
      .object({
        customerName: z.string().min(1).max(120),
        rating: z.number().int().min(1).max(5),
        comment: z.string().max(1000).optional()
      })
      .parse(req.body);
    const ins = await db.query(
      `INSERT INTO customer_feedback (customer_name, business_section, reference_id, rating, comment)
       VALUES ($1, 'cafe', $2, $3, $4) RETURNING *`,
      [body.customerName, tableRow.table_id, body.rating, body.comment || null]
    );
    res.status(201).json({ feedback: ins.rows[0] });
  })
);

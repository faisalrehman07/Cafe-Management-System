import crypto from 'crypto';
import { db, withTransaction, DbExecutor } from '../db/client.js';
import { env } from '../config/env.js';
import { HttpError } from '../utils/httpError.js';
import { generateRef, roundMoney } from '../utils/time.js';
import { findOrCreateCustomer } from './customerService.js';
import { getSetting } from './settingsService.js';
import { recordAuditLog } from './auditService.js';
import { broadcastStaffEvent, broadcastTableEvent } from './realtimeService.js';
import { deductRecipeForOrderItem } from './inventoryService.js';
import { queueAndSendNotification } from './notificationService.js';

export function computeTokenSignature(token: string): string {
  return crypto.createHmac('sha256', env.QR_TOKEN_SECRET).update(token).digest('hex');
}

export function generateOpaqueTableToken(): { token: string; signature: string } {
  const token = `tor_${crypto.randomBytes(16).toString('hex')}`;
  return { token, signature: computeTokenSignature(token) };
}

export async function resolveVerifiedQrTable(token: string, recordScan = false) {
  if (!token || typeof token !== 'string' || token.length < 16) {
    throw new HttpError(404, 'Invalid or unrecognized table QR code', 'INVALID_QR_TOKEN');
  }

  const qrRes = await db.query<{
    qr_id: string;
    table_id: string;
    token: string;
    signature: string;
    qr_active: boolean;
    table_number: string;
    table_name: string;
    capacity: number;
    area: string;
    table_status: string;
    table_active: boolean;
  }>(
    `SELECT q.id AS qr_id, q.table_id, q.token, q.signature, q.is_active AS qr_active,
            t.table_number, t.name AS table_name, t.capacity, t.area, t.status AS table_status, t.is_active AS table_active
     FROM table_qr_codes q
     JOIN tables t ON t.id = q.table_id
     WHERE q.token = $1`,
    [token]
  );

  if (qrRes.rowCount === 0) {
    throw new HttpError(404, 'This QR code is not recognized or has expired', 'INVALID_QR_TOKEN');
  }

  const row = qrRes.rows[0];
  const expectedSig = computeTokenSignature(row.token);
  const sigMatches =
    expectedSig.length === row.signature.length &&
    crypto.timingSafeEqual(Buffer.from(expectedSig), Buffer.from(row.signature));

  if (!sigMatches || !row.qr_active || !row.table_active) {
    throw new HttpError(403, 'This table QR code has been deactivated. Please ask staff for assistance.', 'QR_DEACTIVATED');
  }

  if (recordScan) {
    await db.query(
      `UPDATE table_qr_codes SET scan_count = scan_count + 1, last_scanned_at = NOW() WHERE id = $1`,
      [row.qr_id]
    );
  }

  return row;
}

export interface CartLineInput {
  menuItemId: string;
  variantId?: string | null;
  addonIds?: string[];
  quantity: number;
  prepNotes?: string | null;
  expectedUnitPrice?: number;
}

export async function priceCartItems(
  items: CartLineInput[],
  discountAmount = 0,
  executor: DbExecutor = db
) {
  if (!items || items.length === 0) {
    throw new HttpError(400, 'Cart cannot be empty', 'EMPTY_CART');
  }

  const taxCfg = (await getSetting<any>('tax_and_billing', executor)) || {};
  const taxRate = taxCfg.tax_enabled ? Number(taxCfg.tax_rate_percent || 0) : 0;
  const scRate = taxCfg.service_charge_enabled ? Number(taxCfg.service_charge_percent || 0) : 0;

  const pricedLines: Array<{
    menuItemId: string;
    variantId: string | null;
    stationId: string | null;
    itemName: string;
    variantName: string | null;
    unitPrice: number;
    addonsUnitPrice: number;
    addons: Array<{ id: string; name: string; price: number }>;
    quantity: number;
    lineTotal: number;
    prepNotes: string | null;
    priceChanged: boolean;
  }> = [];

  for (const line of items) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0 || line.quantity > 100) {
      throw new HttpError(400, 'Item quantity must be between 1 and 100', 'INVALID_QUANTITY');
    }
    const itemRes = await executor.query<{
      id: string;
      name: string;
      base_price: string;
      station_id: string | null;
      is_available: boolean;
      is_enabled: boolean;
      is_archived: boolean;
      verification_status: string;
    }>('SELECT * FROM menu_items WHERE id = $1', [line.menuItemId]);

    if (itemRes.rowCount === 0) {
      throw new HttpError(404, 'One or more menu items no longer exist', 'ITEM_NOT_FOUND');
    }
    const item = itemRes.rows[0];
    if (
      item.is_archived ||
      !item.is_enabled ||
      !item.is_available ||
      item.verification_status !== 'verified'
    ) {
      throw new HttpError(409, `${item.name} is currently unavailable`, 'ITEM_UNAVAILABLE');
    }

    let unitPrice = Number(item.base_price);
    let variantName: string | null = null;
    if (line.variantId) {
      const vRes = await executor.query<{ id: string; name: string; price_delta: string; is_available: boolean }>(
        'SELECT * FROM menu_variants WHERE id = $1 AND menu_item_id = $2',
        [line.variantId, item.id]
      );
      if (vRes.rowCount === 0 || !vRes.rows[0].is_available) {
        throw new HttpError(409, `Selected option for ${item.name} is unavailable`, 'VARIANT_UNAVAILABLE');
      }
      variantName = vRes.rows[0].name;
      unitPrice = roundMoney(unitPrice + Number(vRes.rows[0].price_delta));
    }

    const addons: Array<{ id: string; name: string; price: number }> = [];
    let addonsUnitPrice = 0;
    if (line.addonIds && line.addonIds.length > 0) {
      const aRes = await executor.query<{ id: string; name: string; price: string; is_available: boolean }>(
        'SELECT * FROM menu_addons WHERE id = ANY($1::uuid[]) AND menu_item_id = $2',
        [line.addonIds, item.id]
      );
      for (const a of aRes.rows) {
        if (!a.is_available) {
          throw new HttpError(409, `Add-on ${a.name} for ${item.name} is unavailable`, 'ADDON_UNAVAILABLE');
        }
        const p = Number(a.price);
        addonsUnitPrice = roundMoney(addonsUnitPrice + p);
        addons.push({ id: a.id, name: a.name, price: p });
      }
    }

    const combinedUnit = roundMoney(unitPrice + addonsUnitPrice);
    const priceChanged =
      typeof line.expectedUnitPrice === 'number' && Math.abs(line.expectedUnitPrice - combinedUnit) > 0.01;
    const lineTotal = roundMoney(combinedUnit * line.quantity);

    pricedLines.push({
      menuItemId: item.id,
      variantId: line.variantId || null,
      stationId: item.station_id,
      itemName: item.name,
      variantName,
      unitPrice,
      addonsUnitPrice,
      addons,
      quantity: line.quantity,
      lineTotal,
      prepNotes: line.prepNotes || null,
      priceChanged
    });
  }

  const subtotal = roundMoney(pricedLines.reduce((sum, l) => sum + l.lineTotal, 0));
  const safeDiscount = Math.min(subtotal, Math.max(0, roundMoney(discountAmount)));
  const taxable = Math.max(0, roundMoney(subtotal - safeDiscount));
  const taxAmount = roundMoney((taxable * taxRate) / 100);
  const serviceChargeAmount = roundMoney((taxable * scRate) / 100);
  const grandTotal = roundMoney(taxable + taxAmount + serviceChargeAmount);

  return {
    isEstimate: true,
    currency: 'INR',
    lines: pricedLines,
    subtotal,
    discountAmount: safeDiscount,
    taxRatePercent: taxRate,
    taxLabel: taxCfg.tax_label || 'Tax',
    taxAmount,
    serviceChargePercent: scRate,
    serviceChargeAmount,
    grandTotal,
    hasPriceChanges: pricedLines.some((l) => l.priceChanged)
  };
}

export async function getOrCreateActiveTableSession(
  tableId: string,
  options: { customerId?: string | null; openedBy?: string | null } = {},
  executor: DbExecutor = db
) {
  const existing = await executor.query(
    `SELECT * FROM dining_sessions
     WHERE table_id = $1 AND status IN ('active', 'bill_requested', 'finalized')
     ORDER BY opened_at DESC LIMIT 1`,
    [tableId]
  );
  if (existing.rowCount > 0) {
    return existing.rows[0];
  }

  // Ensure no finalized-but-unclosed session blocks unless closed, or open fresh active session
  const sessionCode = generateRef('SES');
  const orderingRules = (await getSetting<any>('ordering_rules', executor)) || {};
  const ins = await executor.query(
    `INSERT INTO dining_sessions (
      session_code, table_id, session_type, status, allow_shared_ordering, primary_customer_id, opened_by
    ) VALUES ($1, $2, 'dine_in', 'active', $3, $4, $5) RETURNING *`,
    [
      sessionCode,
      tableId,
      orderingRules.allow_shared_ordering ?? true,
      options.customerId || null,
      options.openedBy || null
    ]
  );

  await executor.query(`UPDATE tables SET status = 'occupied', updated_at = NOW() WHERE id = $1`, [tableId]);
  return ins.rows[0];
}

export async function submitOrder(params: {
  diningSessionId: string;
  orderSource: 'qr' | 'pos';
  orderType: 'dine_in' | 'takeaway';
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  items: CartLineInput[];
  discountAmount?: number;
  discountReason?: string;
  notes?: string;
  idempotencyKey?: string;
  staffUserId?: string | null;
}) {
  return withTransaction(async (tx) => {
    if (params.idempotencyKey) {
      const existingOrder = await tx.query('SELECT * FROM orders WHERE idempotency_key = $1', [params.idempotencyKey]);
      if (existingOrder.rowCount > 0) {
        return { order: existingOrder.rows[0], deduplicated: true };
      }
    }

    const sessRes = await tx.query<{
      id: string;
      table_id: string | null;
      status: string;
      primary_customer_id: string | null;
    }>('SELECT * FROM dining_sessions WHERE id = $1 FOR UPDATE', [params.diningSessionId]);

    if (sessRes.rowCount === 0) {
      throw new HttpError(404, 'Dining session not found', 'SESSION_NOT_FOUND');
    }
    const session = sessRes.rows[0];
    if (session.status === 'finalized' || session.status === 'closed') {
      throw new HttpError(
        409,
        'This table bill has already been finalized/closed. Please ask staff to open a new dining session.',
        'SESSION_CLOSED'
      );
    }

    let customerId: string | null = session.primary_customer_id;
    if (params.customerPhone && params.customerName) {
      const cust = await findOrCreateCustomer(
        {
          fullName: params.customerName,
          phone: params.customerPhone,
          email: params.customerEmail
        },
        tx
      );
      customerId = cust.id;
      if (!session.primary_customer_id) {
        await tx.query('UPDATE dining_sessions SET primary_customer_id = $2 WHERE id = $1', [session.id, customerId]);
      }
    }

    const priced = await priceCartItems(params.items, params.discountAmount || 0, tx);

    const roundRes = await tx.query<{ max_round: number }>(
      'SELECT COALESCE(MAX(round_number), 0) AS max_round FROM orders WHERE dining_session_id = $1',
      [session.id]
    );
    const nextRound = Number(roundRes.rows[0].max_round) + 1;
    const orderNumber = generateRef('ORD');

    const orderingRules = (await getSetting<any>('ordering_rules', tx)) || {};
    const cancelWindowSec = Number(orderingRules.qr_cancellation_window_seconds ?? 120);
    const cancellableUntil = new Date(Date.now() + cancelWindowSec * 1000).toISOString();

    const ordRes = await tx.query(
      `INSERT INTO orders (
        order_number, dining_session_id, round_number, order_source, order_type,
        customer_id, customer_name, customer_phone, idempotency_key, status,
        subtotal, discount_amount, discount_reason, tax_amount, service_charge_amount, grand_total,
        notes, created_by
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, 'submitted',
        $10, $11, $12, $13, $14, $15,
        $16, $17
      ) RETURNING *`,
      [
        orderNumber,
        session.id,
        nextRound,
        params.orderSource,
        params.orderType,
        customerId,
        params.customerName || null,
        params.customerPhone || null,
        params.idempotencyKey || null,
        priced.subtotal,
        priced.discountAmount,
        params.discountReason || null,
        priced.taxAmount,
        priced.serviceChargeAmount,
        priced.grandTotal,
        params.notes || null,
        params.staffUserId || null
      ]
    );
    const order = ordRes.rows[0];

    const stationSet = new Set<string | null>();
    for (const line of priced.lines) {
      stationSet.add(line.stationId);
      const oiRes = await tx.query<{ id: string }>(
        `INSERT INTO order_items (
          order_id, menu_item_id, variant_id, station_id,
          item_name_snapshot, variant_name_snapshot,
          unit_price, addons_unit_price, quantity, line_total,
          status, prep_notes, cancellable_until
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'submitted', $11, $12)
        RETURNING id`,
        [
          order.id,
          line.menuItemId,
          line.variantId,
          line.stationId,
          line.itemName,
          line.variantName,
          line.unitPrice,
          line.addonsUnitPrice,
          line.quantity,
          line.lineTotal,
          line.prepNotes,
          cancellableUntil
        ]
      );
      const oiId = oiRes.rows[0].id;
      for (const a of line.addons) {
        await tx.query(
          `INSERT INTO order_item_addons (order_item_id, addon_id, addon_name_snapshot, price)
           VALUES ($1, $2, $3, $4)`,
          [oiId, a.id, a.name, a.price]
        );
      }
    }

    // Create kitchen tickets per station
    for (const stationId of stationSet) {
      await tx.query(
        `INSERT INTO kitchen_tickets (ticket_number, order_id, station_id, status)
         VALUES ($1, $2, $3, 'submitted')`,
        [generateRef('KOT'), order.id, stationId]
      );
    }

    await tx.query(
      `INSERT INTO order_status_history (order_id, previous_status, new_status, changed_by, actor_type, reason)
       VALUES ($1, NULL, 'submitted', $2, $3, $4)`,
      [order.id, params.staffUserId || null, params.orderSource === 'qr' ? 'customer' : 'staff', `Round ${nextRound} submitted`]
    );

    await tx.query(`UPDATE dining_sessions SET last_activity_at = NOW() WHERE id = $1`, [session.id]);
    if (session.table_id) {
      await tx.query(`UPDATE tables SET status = 'order_received', updated_at = NOW() WHERE id = $1`, [session.table_id]);
    }

    // Notify realtime listeners
    broadcastStaffEvent('order.created', {
      orderId: order.id,
      orderNumber: order.order_number,
      diningSessionId: session.id,
      tableId: session.table_id,
      orderSource: params.orderSource,
      roundNumber: nextRound,
      grandTotal: priced.grandTotal
    });
    if (session.table_id) {
      broadcastTableEvent(session.table_id, 'session.updated', { diningSessionId: session.id });
    }

    if (params.customerPhone) {
      queueAndSendNotification({
        customerId,
        recipientPhone: params.customerPhone,
        eventKey: 'order_confirmed',
        variables: {
          name: params.customerName || 'Guest',
          order_number: order.order_number
        },
        referenceType: 'order',
        referenceId: order.id
      }).catch(() => undefined);
    }

    return { order, deduplicated: false };
  });
}

export async function getSessionRunningBill(diningSessionId: string) {
  const sessRes = await db.query(
    `SELECT ds.*, t.table_number, t.name AS table_name, t.area
     FROM dining_sessions ds
     LEFT JOIN tables t ON t.id = ds.table_id
     WHERE ds.id = $1`,
    [diningSessionId]
  );
  if (sessRes.rowCount === 0) {
    throw new HttpError(404, 'Dining session not found', 'NOT_FOUND');
  }
  const session = sessRes.rows[0];

  const ordersRes = await db.query(
    `SELECT * FROM orders WHERE dining_session_id = $1 ORDER BY round_number ASC, created_at ASC`,
    [diningSessionId]
  );
  const itemsRes = await db.query(
    `SELECT oi.*, o.round_number, o.order_number, o.customer_name, ks.name AS station_name, ks.slug AS station_slug
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     LEFT JOIN kitchen_stations ks ON ks.id = oi.station_id
     WHERE o.dining_session_id = $1
     ORDER BY o.round_number ASC, oi.created_at ASC`,
    [diningSessionId]
  );
  const addonsRes = await db.query(
    `SELECT oia.* FROM order_item_addons oia
     JOIN order_items oi ON oi.id = oia.order_item_id
     JOIN orders o ON o.id = oi.order_id
     WHERE o.dining_session_id = $1`,
    [diningSessionId]
  );
  const addonsByItem = new Map<string, any[]>();
  for (const a of addonsRes.rows) {
    const arr = addonsByItem.get(a.order_item_id) || [];
    arr.push(a);
    addonsByItem.set(a.order_item_id, arr);
  }

  const activeItems = itemsRes.rows.filter((i) => i.status !== 'cancelled');
  const subtotal = roundMoney(activeItems.reduce((s, i) => s + Number(i.line_total), 0));
  const discounts = roundMoney(
    ordersRes.rows
      .filter((o) => o.status !== 'cancelled')
      .reduce((s, o) => s + Number(o.discount_amount), 0)
  );

  const taxCfg = (await getSetting<any>('tax_and_billing')) || {};
  const taxRate = taxCfg.tax_enabled ? Number(taxCfg.tax_rate_percent || 0) : 0;
  const scRate = taxCfg.service_charge_enabled ? Number(taxCfg.service_charge_percent || 0) : 0;
  const taxable = Math.max(0, roundMoney(subtotal - discounts));
  const taxAmount = roundMoney((taxable * taxRate) / 100);
  const serviceChargeAmount = roundMoney((taxable * scRate) / 100);
  const grandTotal = roundMoney(taxable + taxAmount + serviceChargeAmount);

  const payRes = await db.query<{ paid: string }>(
    `SELECT COALESCE(SUM(amount), 0) AS paid FROM payments WHERE dining_session_id = $1 AND status = 'captured'`,
    [diningSessionId]
  );
  const paidAmount = roundMoney(Number(payRes.rows[0].paid));
  const outstandingAmount = roundMoney(Math.max(0, grandTotal - paidAmount));

  const invoiceRes = await db.query(
    `SELECT * FROM invoices WHERE dining_session_id = $1 AND status != 'void' LIMIT 1`,
    [diningSessionId]
  );

  const cancelReqsRes = await db.query(
    `SELECT * FROM cancellation_requests WHERE dining_session_id = $1 ORDER BY created_at DESC`,
    [diningSessionId]
  );

  return {
    session,
    orders: ordersRes.rows,
    items: itemsRes.rows.map((it) => ({
      ...it,
      addons: addonsByItem.get(it.id) || []
    })),
    cancellationRequests: cancelReqsRes.rows,
    invoice: invoiceRes.rows[0] || null,
    summary: {
      isFinalizedInvoice: Boolean(invoiceRes.rows[0]),
      subtotal,
      discounts,
      taxRatePercent: taxRate,
      taxLabel: taxCfg.tax_label || 'Tax',
      taxAmount,
      serviceChargePercent: scRate,
      serviceChargeAmount,
      grandTotal,
      paidAmount,
      outstandingAmount
    }
  };
}

export async function customerCancelOrRequestItem(params: {
  tableId: string;
  orderItemId: string;
  reason?: string;
  customerName?: string;
}) {
  return withTransaction(async (tx) => {
    const res = await tx.query<{
      id: string;
      order_id: string;
      status: string;
      cancellable_until: string | null;
      dining_session_id: string;
      table_id: string | null;
      item_name_snapshot: string;
    }>(
      `SELECT oi.id, oi.order_id, oi.status, oi.cancellable_until, o.dining_session_id, ds.table_id, oi.item_name_snapshot
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       JOIN dining_sessions ds ON ds.id = o.dining_session_id
       WHERE oi.id = $1 FOR UPDATE`,
      [params.orderItemId]
    );

    if (res.rowCount === 0) {
      throw new HttpError(404, 'Order item not found', 'NOT_FOUND');
    }
    const item = res.rows[0];

    // Enforce table isolation!
    if (item.table_id !== params.tableId) {
      throw new HttpError(403, 'Access denied for this table item', 'TABLE_ISOLATION_DENIED');
    }

    if (item.status === 'cancelled') {
      throw new HttpError(400, 'This item is already cancelled', 'ALREADY_CANCELLED');
    }
    if (item.status === 'ready' || item.status === 'served') {
      throw new HttpError(
        409,
        'Ready or served items cannot be directly cancelled by customers. Please contact our staff for assistance.',
        'CANNOT_CANCEL_READY_OR_SERVED'
      );
    }

    const withinWindow = item.cancellable_until ? new Date(item.cancellable_until) > new Date() : false;

    if (item.status === 'submitted' && withinWindow) {
      await tx.query(`UPDATE order_items SET status = 'cancelled', updated_at = NOW() WHERE id = $1`, [item.id]);
      await tx.query(
        `INSERT INTO order_status_history (order_id, order_item_id, previous_status, new_status, actor_type, reason)
         VALUES ($1, $2, $3, 'cancelled', 'customer', $4)`,
        [item.order_id, item.id, item.status, params.reason || 'Cancelled by customer within cancellation window']
      );
      await syncOrderTotalsAndStatus(item.order_id, tx);
      if (item.table_id) broadcastTableEvent(item.table_id, 'session.updated', { diningSessionId: item.dining_session_id });
      broadcastStaffEvent('order.updated', { orderId: item.order_id });
      return { action: 'cancelled_directly', message: 'Item cancelled successfully.' };
    }

    // If preparing, accepted, or window expired -> cannot delete directly
    if (item.status === 'preparing') {
      throw new HttpError(
        409,
        'This item is already being prepared and cannot be cancelled directly. Please contact our staff for assistance.',
        'PREPARING_CANNOT_CANCEL'
      );
    }

    throw new HttpError(
      409,
      'Direct cancellation window has expired or the item was already accepted. Please submit a Cancellation Request for staff review.',
      'REQUIRES_STAFF_APPROVAL'
    );
  });
}

export async function createCustomerCancellationRequest(params: {
  tableId: string;
  orderItemId: string;
  reason: string;
  customerName?: string;
}) {
  return withTransaction(async (tx) => {
    const res = await tx.query<{
      id: string;
      order_id: string;
      status: string;
      dining_session_id: string;
      table_id: string | null;
      item_name_snapshot: string;
    }>(
      `SELECT oi.id, oi.order_id, oi.status, o.dining_session_id, ds.table_id, oi.item_name_snapshot
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       JOIN dining_sessions ds ON ds.id = o.dining_session_id
       WHERE oi.id = $1 FOR UPDATE`,
      [params.orderItemId]
    );

    if (res.rowCount === 0) throw new HttpError(404, 'Order item not found', 'NOT_FOUND');
    const item = res.rows[0];
    if (item.table_id !== params.tableId) {
      throw new HttpError(403, 'Access denied for this table item', 'TABLE_ISOLATION_DENIED');
    }
    if (item.status === 'cancelled' || item.status === 'served' || item.status === 'ready') {
      throw new HttpError(409, `Cannot request cancellation for item in '${item.status}' state`, 'INVALID_STATE');
    }
    if (item.status === 'cancellation_requested') {
      throw new HttpError(409, 'A cancellation request is already pending for this item', 'DUPLICATE_REQUEST');
    }

    const reqRes = await tx.query(
      `INSERT INTO cancellation_requests (
        order_id, order_item_id, dining_session_id, requested_by_customer, reason, status
      ) VALUES ($1, $2, $3, $4, $5, 'pending') RETURNING *`,
      [item.order_id, item.id, item.dining_session_id, params.customerName || 'Table Guest', params.reason]
    );

    await tx.query(`UPDATE order_items SET status = 'cancellation_requested', updated_at = NOW() WHERE id = $1`, [
      item.id
    ]);
    await tx.query(
      `INSERT INTO order_status_history (order_id, order_item_id, previous_status, new_status, actor_type, reason)
       VALUES ($1, $2, $3, 'cancellation_requested', 'customer', $4)`,
      [item.order_id, item.id, item.status, params.reason]
    );

    broadcastStaffEvent('cancellation.requested', {
      requestId: reqRes.rows[0].id,
      orderId: item.order_id,
      orderItemId: item.id,
      itemName: item.item_name_snapshot,
      tableId: item.table_id
    });
    if (item.table_id) broadcastTableEvent(item.table_id, 'session.updated', { diningSessionId: item.dining_session_id });

    return reqRes.rows[0];
  });
}

export async function reviewCancellationRequest(params: {
  requestId: string;
  decision: 'approved' | 'rejected';
  reviewNote: string;
  staffUserId: string;
  staffEmail: string;
}) {
  return withTransaction(async (tx) => {
    const reqRes = await tx.query<{
      id: string;
      order_id: string;
      order_item_id: string;
      dining_session_id: string;
      status: string;
    }>('SELECT * FROM cancellation_requests WHERE id = $1 FOR UPDATE', [params.requestId]);

    if (reqRes.rowCount === 0) throw new HttpError(404, 'Cancellation request not found', 'NOT_FOUND');
    const cr = reqRes.rows[0];
    if (cr.status !== 'pending') {
      throw new HttpError(409, 'Cancellation request has already been reviewed', 'ALREADY_REVIEWED');
    }

    await tx.query(
      `UPDATE cancellation_requests
       SET status = $2, reviewed_by = $3, review_note = $4, reviewed_at = NOW()
       WHERE id = $1`,
      [cr.id, params.decision, params.staffUserId, params.reviewNote]
    );

    const nextItemStatus = params.decision === 'approved' ? 'cancelled' : 'accepted';
    await tx.query(`UPDATE order_items SET status = $2, updated_at = NOW() WHERE id = $1`, [
      cr.order_item_id,
      nextItemStatus
    ]);
    await tx.query(
      `INSERT INTO order_status_history (order_id, order_item_id, previous_status, new_status, changed_by, actor_type, reason)
       VALUES ($1, $2, 'cancellation_requested', $3, $4, 'staff', $5)`,
      [cr.order_id, cr.order_item_id, nextItemStatus, params.staffUserId, params.reviewNote]
    );

    await syncOrderTotalsAndStatus(cr.order_id, tx);

    await recordAuditLog(
      {
        actorUserId: params.staffUserId,
        actorEmail: params.staffEmail,
        action: `cancellation_request.${params.decision}`,
        entityType: 'cancellation_request',
        entityId: cr.id,
        afterData: { decision: params.decision, reviewNote: params.reviewNote }
      },
      tx
    );

    const sessRes = await tx.query<{ table_id: string | null }>('SELECT table_id FROM dining_sessions WHERE id = $1', [
      cr.dining_session_id
    ]);
    const tableId = sessRes.rows[0]?.table_id;
    if (tableId) broadcastTableEvent(tableId, 'session.updated', { diningSessionId: cr.dining_session_id });
    broadcastStaffEvent('order.updated', { orderId: cr.order_id });

    return { id: cr.id, status: params.decision };
  });
}

export async function updateOrderItemStatus(params: {
  orderItemId: string;
  newStatus: 'accepted' | 'preparing' | 'ready' | 'served' | 'cancelled';
  staffUserId: string;
  reason?: string;
}) {
  return withTransaction(async (tx) => {
    const oiRes = await tx.query<{
      id: string;
      order_id: string;
      status: string;
      dining_session_id: string;
      table_id: string | null;
      order_number: string;
      customer_id: string | null;
      customer_name: string | null;
      customer_phone: string | null;
    }>(
      `SELECT oi.id, oi.order_id, oi.status, o.dining_session_id, ds.table_id,
              o.order_number, o.customer_id, o.customer_name, o.customer_phone
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       JOIN dining_sessions ds ON ds.id = o.dining_session_id
       WHERE oi.id = $1 FOR UPDATE`,
      [params.orderItemId]
    );
    if (oiRes.rowCount === 0) throw new HttpError(404, 'Order item not found', 'NOT_FOUND');
    const oi = oiRes.rows[0];

    await tx.query(`UPDATE order_items SET status = $2, updated_at = NOW() WHERE id = $1`, [oi.id, params.newStatus]);
    await tx.query(
      `INSERT INTO order_status_history (order_id, order_item_id, previous_status, new_status, changed_by, actor_type, reason)
       VALUES ($1, $2, $3, $4, $5, 'staff', $6)`,
      [oi.order_id, oi.id, oi.status, params.newStatus, params.staffUserId, params.reason || null]
    );

    const orderingRules = (await getSetting<any>('ordering_rules', tx)) || {};
    const deductAt = orderingRules.deduct_inventory_on_status || 'served';
    if (params.newStatus === deductAt) {
      await deductRecipeForOrderItem(oi.id, params.staffUserId, tx);
    }

    await syncOrderTotalsAndStatus(oi.order_id, tx);

    if (oi.table_id) broadcastTableEvent(oi.table_id, 'session.updated', { diningSessionId: oi.dining_session_id });
    broadcastStaffEvent('order.updated', { orderId: oi.order_id, orderItemId: oi.id, status: params.newStatus });

    if (params.newStatus === 'ready' && oi.customer_phone) {
      queueAndSendNotification({
        customerId: oi.customer_id,
        recipientPhone: oi.customer_phone,
        eventKey: 'order_ready',
        variables: { name: oi.customer_name || 'Guest', order_number: oi.order_number },
        referenceType: 'order',
        referenceId: oi.order_id
      }).catch(() => undefined);
    }

    return { id: oi.id, status: params.newStatus };
  });
}

export async function syncOrderTotalsAndStatus(orderId: string, executor: DbExecutor): Promise<void> {
  const itemsRes = await executor.query<{ status: string; line_total: string }>(
    'SELECT status, line_total FROM order_items WHERE order_id = $1',
    [orderId]
  );
  const ordRes = await executor.query<{
    id: string;
    discount_amount: string;
    dining_session_id: string;
  }>('SELECT id, discount_amount, dining_session_id FROM orders WHERE id = $1', [orderId]);
  if (ordRes.rowCount === 0) return;

  const activeItems = itemsRes.rows.filter((i) => i.status !== 'cancelled');
  const subtotal = roundMoney(activeItems.reduce((s, i) => s + Number(i.line_total), 0));
  const discount = Math.min(subtotal, Number(ordRes.rows[0].discount_amount));
  const taxCfg = (await getSetting<any>('tax_and_billing', executor)) || {};
  const taxRate = taxCfg.tax_enabled ? Number(taxCfg.tax_rate_percent || 0) : 0;
  const scRate = taxCfg.service_charge_enabled ? Number(taxCfg.service_charge_percent || 0) : 0;
  const taxable = Math.max(0, roundMoney(subtotal - discount));
  const taxAmount = roundMoney((taxable * taxRate) / 100);
  const scAmount = roundMoney((taxable * scRate) / 100);
  const grandTotal = roundMoney(taxable + taxAmount + scAmount);

  let orderStatus = 'submitted';
  if (activeItems.length === 0) orderStatus = 'cancelled';
  else if (activeItems.every((i) => i.status === 'served')) orderStatus = 'served';
  else if (activeItems.every((i) => i.status === 'ready' || i.status === 'served')) orderStatus = 'ready';
  else if (activeItems.some((i) => i.status === 'preparing')) orderStatus = 'preparing';
  else if (activeItems.some((i) => i.status === 'accepted')) orderStatus = 'accepted';

  await executor.query(
    `UPDATE orders SET subtotal = $2, discount_amount = $3, tax_amount = $4, service_charge_amount = $5, grand_total = $6, status = $7, updated_at = NOW()
     WHERE id = $1`,
    [orderId, subtotal, discount, taxAmount, scAmount, grandTotal, orderStatus]
  );

  // Also sync kitchen tickets status based on order items at that station
  const kots = await executor.query<{ id: string; station_id: string | null }>(
    'SELECT id, station_id FROM kitchen_tickets WHERE order_id = $1',
    [orderId]
  );
  for (const kot of kots.rows) {
    const stItems = await executor.query<{ status: string }>(
      `SELECT status FROM order_items WHERE order_id = $1 AND ($2::uuid IS NULL AND station_id IS NULL OR station_id = $2)`,
      [orderId, kot.station_id]
    );
    const activeSt = stItems.rows.filter((i) => i.status !== 'cancelled');
    let stStatus = 'submitted';
    if (activeSt.length === 0) stStatus = 'cancelled';
    else if (activeSt.every((i) => i.status === 'served')) stStatus = 'served';
    else if (activeSt.every((i) => i.status === 'ready' || i.status === 'served')) stStatus = 'ready';
    else if (activeSt.some((i) => i.status === 'preparing')) stStatus = 'preparing';
    else if (activeSt.some((i) => i.status === 'accepted')) stStatus = 'accepted';
    await executor.query('UPDATE kitchen_tickets SET status = $2, updated_at = NOW() WHERE id = $1', [
      kot.id,
      stStatus
    ]);
  }
}

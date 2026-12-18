import { DbExecutor, db, withTransaction } from '../db/client.js';
import { HttpError } from '../utils/httpError.js';
import { generateRef, getIstDateString, roundMoney } from '../utils/time.js';
import { recordAuditLog } from './auditService.js';
import { getSetting } from './settingsService.js';

export type BusinessSection = 'cafe' | 'turf' | 'rc' | 'events' | 'other';
export type PaymentMethod = 'cash' | 'upi' | 'card' | 'online_gateway' | 'bank_transfer' | 'other';

export async function recordPayment(
  input: {
    businessSection: BusinessSection;
    invoiceId?: string | null;
    diningSessionId?: string | null;
    turfBookingId?: string | null;
    rcBookingId?: string | null;
    eventBookingId?: string | null;
    customerId?: string | null;
    paymentType: 'full' | 'partial' | 'advance' | 'balance';
    paymentMethod: PaymentMethod;
    amount: number;
    paymentDate?: string;
    referenceNumber?: string | null;
    gatewayOrderId?: string | null;
    gatewayPaymentId?: string | null;
    gatewaySignature?: string | null;
    notes?: string | null;
    userId?: string | null;
  },
  executor: DbExecutor = db
) {
  if (input.amount <= 0) {
    throw new HttpError(400, 'Payment amount must be greater than zero', 'INVALID_AMOUNT');
  }

  // Idempotency check if gatewayPaymentId is supplied
  if (input.gatewayPaymentId) {
    const dup = await executor.query('SELECT * FROM payments WHERE gateway_payment_id = $1', [input.gatewayPaymentId]);
    if (dup.rowCount > 0) {
      return dup.rows[0];
    }
  }

  const paymentDate = input.paymentDate || getIstDateString();
  const paymentRef = generateRef('PAY');
  const amount = roundMoney(input.amount);

  const payRes = await executor.query(
    `INSERT INTO payments (
      payment_ref, business_section, invoice_id, dining_session_id,
      turf_booking_id, rc_booking_id, event_booking_id, customer_id,
      payment_type, payment_method, amount, status,
      gateway_order_id, gateway_payment_id, gateway_signature,
      reference_number, payment_date, recorded_by, notes
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8,
      $9, $10, $11, 'captured',
      $12, $13, $14,
      $15, $16, $17, $18
    ) RETURNING *`,
    [
      paymentRef,
      input.businessSection,
      input.invoiceId || null,
      input.diningSessionId || null,
      input.turfBookingId || null,
      input.rcBookingId || null,
      input.eventBookingId || null,
      input.customerId || null,
      input.paymentType,
      input.paymentMethod,
      amount,
      input.gatewayOrderId || null,
      input.gatewayPaymentId || null,
      input.gatewaySignature || null,
      input.referenceNumber || null,
      paymentDate,
      input.userId || null,
      input.notes || null
    ]
  );

  const payment = payRes.rows[0];
  const entryType = input.paymentType === 'advance' ? 'advance' : 'revenue';

  // Record in central financial ledger
  await executor.query(
    `INSERT INTO financial_transactions (
      transaction_ref, transaction_date, entry_type, business_section, payment_method,
      amount, reference_type, reference_id, payment_id, description, staff_id
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      generateRef('TXN'),
      paymentDate,
      entryType,
      input.businessSection,
      input.paymentMethod,
      amount,
      input.turfBookingId
        ? 'turf_booking'
        : input.rcBookingId
          ? 'rc_booking'
          : input.eventBookingId
            ? 'event_booking'
            : input.invoiceId
              ? 'invoice'
              : 'dining_session',
      input.turfBookingId || input.rcBookingId || input.eventBookingId || input.invoiceId || input.diningSessionId || null,
      payment.id,
      `${input.businessSection.toUpperCase()} ${input.paymentType} payment (${paymentRef})`,
      input.userId || null
    ]
  );

  // Sync linked entity payment totals
  if (input.invoiceId) {
    await syncInvoicePaymentTotals(input.invoiceId, executor);
  }
  if (input.turfBookingId) {
    await syncBookingPaymentTotals('turf_bookings', input.turfBookingId, executor);
  }
  if (input.rcBookingId) {
    await syncBookingPaymentTotals('rc_bookings', input.rcBookingId, executor);
  }
  if (input.eventBookingId) {
    await syncBookingPaymentTotals('event_bookings', input.eventBookingId, executor);
  }

  return payment;
}

export async function syncInvoicePaymentTotals(invoiceId: string, executor: DbExecutor = db): Promise<void> {
  const invRes = await executor.query<{ id: string; net_total: string }>('SELECT id, net_total FROM invoices WHERE id = $1 FOR UPDATE', [
    invoiceId
  ]);
  if (invRes.rowCount === 0) return;

  const paidRes = await executor.query<{ paid: string }>(
    `SELECT COALESCE(SUM(amount), 0) AS paid FROM payments WHERE invoice_id = $1 AND status = 'captured'`,
    [invoiceId]
  );
  const refundedRes = await executor.query<{ refunded: string }>(
    `SELECT COALESCE(SUM(amount), 0) AS refunded FROM refunds WHERE invoice_id = $1`,
    [invoiceId]
  );

  const netTotal = Number(invRes.rows[0].net_total);
  const grossPaid = Number(paidRes.rows[0].paid);
  const refunded = Number(refundedRes.rows[0].refunded);
  const netPaid = roundMoney(Math.max(0, grossPaid - refunded));
  const outstanding = roundMoney(Math.max(0, netTotal - netPaid));

  let paymentStatus: 'unpaid' | 'partial' | 'paid' | 'refunded' = 'unpaid';
  if (refunded > 0 && netPaid === 0) paymentStatus = 'refunded';
  else if (outstanding <= 0.01 && netTotal > 0) paymentStatus = 'paid';
  else if (netPaid > 0) paymentStatus = 'partial';

  await executor.query(
    `UPDATE invoices SET paid_amount = $2, outstanding_amount = $3, payment_status = $4 WHERE id = $1`,
    [invoiceId, netPaid, outstanding, paymentStatus]
  );
}

async function syncBookingPaymentTotals(
  table: 'turf_bookings' | 'rc_bookings' | 'event_bookings',
  bookingId: string,
  executor: DbExecutor
): Promise<void> {
  const fkCol =
    table === 'turf_bookings' ? 'turf_booking_id' : table === 'rc_bookings' ? 'rc_booking_id' : 'event_booking_id';

  const rowRes = await executor.query<{ net_amount: string }>(`SELECT net_amount FROM ${table} WHERE id = $1 FOR UPDATE`, [
    bookingId
  ]);
  if (rowRes.rowCount === 0) return;

  const paidRes = await executor.query<{ paid: string }>(
    `SELECT COALESCE(SUM(amount), 0) AS paid FROM payments WHERE ${fkCol} = $1 AND status = 'captured'`,
    [bookingId]
  );
  const refRes = await executor.query<{ refunded: string }>(
    `SELECT COALESCE(SUM(r.amount), 0) AS refunded
     FROM refunds r JOIN payments p ON p.id = r.payment_id
     WHERE p.${fkCol} = $1`,
    [bookingId]
  );

  const netAmount = Number(rowRes.rows[0].net_amount);
  const netPaid = roundMoney(Math.max(0, Number(paidRes.rows[0].paid) - Number(refRes.rows[0].refunded)));
  let paymentStatus: 'unpaid' | 'partial' | 'paid' | 'refunded' = 'unpaid';
  if (Number(refRes.rows[0].refunded) > 0 && netPaid === 0) paymentStatus = 'refunded';
  else if (netAmount > 0 && netPaid >= netAmount - 0.01) paymentStatus = 'paid';
  else if (netPaid > 0) paymentStatus = 'partial';

  await executor.query(
    `UPDATE ${table} SET paid_amount = $2, payment_status = $3, updated_at = NOW() WHERE id = $1`,
    [bookingId, netPaid, paymentStatus]
  );
}

export async function processRefund(
  input: {
    paymentId: string;
    amount: number;
    refundMethod: PaymentMethod;
    reason: string;
    refundDate?: string;
    userId: string;
    actorEmail?: string;
  },
  executor: DbExecutor = db
) {
  const payRes = await executor.query<{
    id: string;
    amount: string;
    business_section: BusinessSection;
    invoice_id: string | null;
    turf_booking_id: string | null;
    rc_booking_id: string | null;
    event_booking_id: string | null;
  }>('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [input.paymentId]);

  if (payRes.rowCount === 0) {
    throw new HttpError(404, 'Original payment not found', 'NOT_FOUND');
  }
  const payment = payRes.rows[0];

  const prevRefRes = await executor.query<{ total: string }>(
    'SELECT COALESCE(SUM(amount), 0) AS total FROM refunds WHERE payment_id = $1',
    [payment.id]
  );
  const alreadyRefunded = Number(prevRefRes.rows[0].total);
  const remaining = roundMoney(Number(payment.amount) - alreadyRefunded);

  if (input.amount <= 0 || input.amount > remaining + 0.001) {
    throw new HttpError(400, `Refund amount exceeds refundable balance (₹${remaining})`, 'INVALID_REFUND');
  }

  const refundDate = input.refundDate || getIstDateString();
  const refundRef = generateRef('RFD');
  const refundRes = await executor.query(
    `INSERT INTO refunds (
      refund_ref, payment_id, invoice_id, business_section, amount, refund_method, reason, refund_date, processed_by
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
    [
      refundRef,
      payment.id,
      payment.invoice_id,
      payment.business_section,
      roundMoney(input.amount),
      input.refundMethod,
      input.reason,
      refundDate,
      input.userId
    ]
  );

  const refund = refundRes.rows[0];

  await executor.query(
    `INSERT INTO financial_transactions (
      transaction_ref, transaction_date, entry_type, business_section, payment_method,
      amount, reference_type, reference_id, payment_id, refund_id, description, staff_id
    ) VALUES ($1, $2, 'refund', $3, $4, $5, 'refund', $6, $7, $8, $9, $10)`,
    [
      generateRef('TXN'),
      refundDate,
      payment.business_section,
      input.refundMethod,
      roundMoney(input.amount),
      refund.id,
      payment.id,
      refund.id,
      `Refund ${refundRef}: ${input.reason}`,
      input.userId
    ]
  );

  if (payment.invoice_id) await syncInvoicePaymentTotals(payment.invoice_id, executor);
  if (payment.turf_booking_id) await syncBookingPaymentTotals('turf_bookings', payment.turf_booking_id, executor);
  if (payment.rc_booking_id) await syncBookingPaymentTotals('rc_bookings', payment.rc_booking_id, executor);
  if (payment.event_booking_id) await syncBookingPaymentTotals('event_bookings', payment.event_booking_id, executor);

  await recordAuditLog(
    {
      actorUserId: input.userId,
      actorEmail: input.actorEmail,
      action: 'refund.processed',
      entityType: 'refund',
      entityId: refund.id,
      afterData: refund
    },
    executor
  );

  return refund;
}

export async function finalizeCafeSessionInvoice(params: {
  diningSessionId: string;
  discountAmount?: number;
  notes?: string;
  userId: string;
  actorEmail?: string;
}) {
  return withTransaction(async (tx) => {
    const sessRes = await tx.query<{
      id: string;
      status: string;
      table_id: string | null;
      primary_customer_id: string | null;
    }>('SELECT * FROM dining_sessions WHERE id = $1 FOR UPDATE', [params.diningSessionId]);

    if (sessRes.rowCount === 0) {
      throw new HttpError(404, 'Dining session not found', 'NOT_FOUND');
    }
    const session = sessRes.rows[0];

    // Prevent duplicate invoices
    const existingInv = await tx.query(
      `SELECT * FROM invoices WHERE dining_session_id = $1 AND status != 'void'`,
      [session.id]
    );
    if (existingInv.rowCount > 0) {
      return existingInv.rows[0];
    }

    const itemsRes = await tx.query<{
      id: string;
      order_id: string;
      order_number: string;
      item_name_snapshot: string;
      variant_name_snapshot: string | null;
      unit_price: string;
      addons_unit_price: string;
      quantity: number;
      line_total: string;
      status: string;
      customer_id: string | null;
      customer_name: string | null;
      customer_phone: string | null;
    }>(
      `SELECT oi.*, o.order_number, o.customer_id, o.customer_name, o.customer_phone
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.dining_session_id = $1 AND oi.status != 'cancelled' AND o.status != 'cancelled'
       ORDER BY oi.created_at ASC`,
      [session.id]
    );

    if (itemsRes.rowCount === 0) {
      throw new HttpError(400, 'Cannot finalize an empty session with no active items', 'EMPTY_SESSION');
    }

    const grossAmount = roundMoney(itemsRes.rows.reduce((sum, r) => sum + Number(r.line_total), 0));

    // Order-level discounts already saved + optional additional session discount
    const ordDiscRes = await tx.query<{ d: string }>(
      `SELECT COALESCE(SUM(discount_amount), 0) AS d FROM orders WHERE dining_session_id = $1 AND status != 'cancelled'`,
      [session.id]
    );
    const discountAmount = roundMoney(Number(ordDiscRes.rows[0].d) + (params.discountAmount || 0));
    const taxableBase = Math.max(0, roundMoney(grossAmount - discountAmount));

    const taxCfg = (await getSetting<any>('tax_and_billing', tx)) || {};
    const businessProfile = (await getSetting<any>('business_profile', tx)) || { name: 'Taste of Rebellions' };
    const taxRate = taxCfg.tax_enabled ? Number(taxCfg.tax_rate_percent || 0) : 0;
    const scRate = taxCfg.service_charge_enabled ? Number(taxCfg.service_charge_percent || 0) : 0;
    const taxAmount = roundMoney((taxableBase * taxRate) / 100);
    const serviceChargeAmount = roundMoney((taxableBase * scRate) / 100);
    const netTotal = roundMoney(taxableBase + taxAmount + serviceChargeAmount);

    const customerId = session.primary_customer_id || itemsRes.rows.find((r) => r.customer_id)?.customer_id || null;
    const customerName = itemsRes.rows.find((r) => r.customer_name)?.customer_name || 'Walk-in Guest';
    const customerPhone = itemsRes.rows.find((r) => r.customer_phone)?.customer_phone || null;

    const lineItemsSnapshot = itemsRes.rows.map((r) => ({
      orderNumber: r.order_number,
      name: r.item_name_snapshot,
      variant: r.variant_name_snapshot,
      unitPrice: Number(r.unit_price),
      addonsPrice: Number(r.addons_unit_price),
      quantity: r.quantity,
      lineTotal: Number(r.line_total)
    }));

    const prefix = taxCfg.invoice_prefix || 'TOR-INV';
    const invoiceNumber = generateRef(prefix);
    const issuedDate = getIstDateString();

    const invRes = await tx.query(
      `INSERT INTO invoices (
        invoice_number, business_section, dining_session_id, customer_id,
        customer_name_snapshot, customer_phone_snapshot, business_snapshot, line_items_snapshot,
        gross_amount, discount_amount, tax_amount, service_charge_amount, net_total,
        paid_amount, outstanding_amount, payment_status, status, issued_date, issued_by, notes
      ) VALUES (
        $1, 'cafe', $2, $3,
        $4, $5, $6::jsonb, $7::jsonb,
        $8, $9, $10, $11, $12,
        0, $12, 'unpaid', 'finalized', $13, $14, $15
      ) RETURNING *`,
      [
        invoiceNumber,
        session.id,
        customerId,
        customerName,
        customerPhone,
        JSON.stringify(businessProfile),
        JSON.stringify(lineItemsSnapshot),
        grossAmount,
        discountAmount,
        taxAmount,
        serviceChargeAmount,
        netTotal,
        issuedDate,
        params.userId,
        params.notes || null
      ]
    );

    const invoice = invRes.rows[0];

    // Attach any session pre-payments to this invoice
    await tx.query(
      `UPDATE payments SET invoice_id = $1 WHERE dining_session_id = $2 AND invoice_id IS NULL`,
      [invoice.id, session.id]
    );
    await syncInvoicePaymentTotals(invoice.id, tx);

    await tx.query(`UPDATE dining_sessions SET status = 'finalized', last_activity_at = NOW() WHERE id = $1`, [
      session.id
    ]);
    if (session.table_id) {
      await tx.query(`UPDATE tables SET status = 'payment_pending', updated_at = NOW() WHERE id = $1`, [
        session.table_id
      ]);
    }

    await recordAuditLog(
      {
        actorUserId: params.userId,
        actorEmail: params.actorEmail,
        action: 'invoice.finalized',
        entityType: 'invoice',
        entityId: invoice.id,
        afterData: { invoiceNumber, netTotal }
      },
      tx
    );

    const refreshed = await tx.query('SELECT * FROM invoices WHERE id = $1', [invoice.id]);
    return refreshed.rows[0];
  });
}

export async function getDailyFinancialReport(dateStr: string) {
  const txRes = await db.query<{
    id: string;
    transaction_ref: string;
    transaction_date: string;
    entry_timestamp: string;
    entry_type: string;
    business_section: BusinessSection;
    payment_method: PaymentMethod;
    amount: string;
    tax_amount: string;
    discount_amount: string;
    description: string;
  }>(
    `SELECT * FROM financial_transactions
     WHERE transaction_date = $1 AND is_voided = FALSE
     ORDER BY entry_timestamp DESC`,
    [dateStr]
  );

  const expRes = await db.query<{
    id: string;
    expense_ref: string;
    title: string;
    description: string | null;
    amount: string;
    category_id: string;
    category_name: string;
    business_section: BusinessSection;
    expense_date: string;
    payment_method: PaymentMethod;
    vendor_name: string | null;
    receipt_url: string | null;
    entered_by_name: string;
    created_at: string;
  }>(
    `SELECT e.*, ec.name AS category_name, u.full_name AS entered_by_name
     FROM expenses e
     JOIN expense_categories ec ON ec.id = e.category_id
     JOIN users u ON u.id = e.entered_by
     WHERE e.expense_date = $1 AND e.is_archived = FALSE
     ORDER BY e.created_at DESC`,
    [dateStr]
  );

  const sectionRevenue: Record<BusinessSection, number> = { cafe: 0, turf: 0, rc: 0, events: 0, other: 0 };
  const methodCollections: Record<string, number> = { cash: 0, upi: 0, card: 0, online_gateway: 0, bank_transfer: 0, other: 0 };
  let totalRevenue = 0;
  let advancesCollected = 0;
  let refundsTotal = 0;
  let otherIncome = 0;

  for (const tx of txRes.rows) {
    const amt = Number(tx.amount);
    if (tx.entry_type === 'revenue' || tx.entry_type === 'advance' || tx.entry_type === 'other_income') {
      sectionRevenue[tx.business_section] = roundMoney(sectionRevenue[tx.business_section] + amt);
      totalRevenue = roundMoney(totalRevenue + amt);
      methodCollections[tx.payment_method] = roundMoney((methodCollections[tx.payment_method] || 0) + amt);
      if (tx.entry_type === 'advance') advancesCollected = roundMoney(advancesCollected + amt);
      if (tx.entry_type === 'other_income') otherIncome = roundMoney(otherIncome + amt);
    } else if (tx.entry_type === 'refund') {
      refundsTotal = roundMoney(refundsTotal + amt);
    }
  }

  let totalExpenses = 0;
  const expensesByCategory: Record<string, number> = {};
  const expensesBySection: Record<BusinessSection, number> = { cafe: 0, turf: 0, rc: 0, events: 0, other: 0 };
  let cashExpenses = 0;

  for (const exp of expRes.rows) {
    const amt = Number(exp.amount);
    totalExpenses = roundMoney(totalExpenses + amt);
    expensesByCategory[exp.category_name] = roundMoney((expensesByCategory[exp.category_name] || 0) + amt);
    expensesBySection[exp.business_section] = roundMoney(expensesBySection[exp.business_section] + amt);
    if (exp.payment_method === 'cash') cashExpenses = roundMoney(cashExpenses + amt);
  }

  // Pending / outstanding balances across invoices and bookings created for or active around today
  const [invOut, turfOut, rcOut, eventOut, discRes] = await Promise.all([
    db.query<{ total: string }>(
      `SELECT COALESCE(SUM(outstanding_amount), 0) AS total FROM invoices WHERE issued_date = $1 AND status = 'finalized'`,
      [dateStr]
    ),
    db.query<{ total: string }>(
      `SELECT COALESCE(SUM(GREATEST(0, net_amount - paid_amount)), 0) AS total FROM turf_bookings WHERE booking_date = $1 AND status IN ('confirmed', 'checked_in', 'completed')`,
      [dateStr]
    ),
    db.query<{ total: string }>(
      `SELECT COALESCE(SUM(GREATEST(0, net_amount - paid_amount)), 0) AS total FROM rc_bookings WHERE booking_date = $1 AND status IN ('confirmed', 'checked_in', 'completed')`,
      [dateStr]
    ),
    db.query<{ total: string }>(
      `SELECT COALESCE(SUM(GREATEST(0, net_amount - paid_amount)), 0) AS total FROM event_bookings WHERE event_date = $1 AND status IN ('confirmed', 'checked_in', 'completed')`,
      [dateStr]
    ),
    db.query<{ total: string }>(
      `SELECT COALESCE(SUM(discount_amount), 0) AS total FROM invoices WHERE issued_date = $1 AND status = 'finalized'`,
      [dateStr]
    )
  ]);

  const pendingPayments = roundMoney(
    Number(invOut.rows[0].total) +
      Number(turfOut.rows[0].total) +
      Number(rcOut.rows[0].total) +
      Number(eventOut.rows[0].total)
  );

  const closingRes = await db.query('SELECT * FROM daily_closings WHERE closing_date = $1', [dateStr]);

  return {
    date: dateStr,
    totalRevenue,
    netCollectionsAfterRefunds: roundMoney(totalRevenue - refundsTotal),
    sectionRevenue,
    otherIncome,
    totalExpenses,
    expensesByCategory,
    expensesBySection,
    paymentMethodCollections: methodCollections,
    cashExpenses,
    pendingPayments,
    advancesCollected,
    refundsTotal,
    discountsTotal: roundMoney(Number(discRes.rows[0].total)),
    operatingBalance: roundMoney(totalRevenue - refundsTotal - totalExpenses),
    transactions: txRes.rows,
    expenses: expRes.rows,
    dailyClosing: closingRes.rows[0] || null
  };
}

export async function calculateExpectedDailyCash(dateStr: string, openingCash: number) {
  const report = await getDailyFinancialReport(dateStr);
  let cashSales = 0;
  let cashBookingCollections = 0;
  let cashRefunds = 0;

  for (const tx of report.transactions) {
    const amt = Number(tx.amount);
    if (tx.payment_method !== 'cash') continue;
    if (tx.entry_type === 'refund') {
      cashRefunds = roundMoney(cashRefunds + amt);
    } else if (tx.entry_type === 'revenue' || tx.entry_type === 'advance' || tx.entry_type === 'other_income') {
      if (tx.business_section === 'cafe') {
        cashSales = roundMoney(cashSales + amt);
      } else {
        cashBookingCollections = roundMoney(cashBookingCollections + amt);
      }
    }
  }

  const expectedClosingCash = roundMoney(
    openingCash + cashSales + cashBookingCollections - cashRefunds - report.cashExpenses
  );

  return {
    openingCash: roundMoney(openingCash),
    cashSales,
    cashBookingCollections,
    cashRefunds,
    cashExpenses: report.cashExpenses,
    expectedClosingCash,
    upiCollections: report.paymentMethodCollections.upi || 0,
    cardCollections: report.paymentMethodCollections.card || 0,
    onlineCollections: report.paymentMethodCollections.online_gateway || 0,
    outstandingAmount: report.pendingPayments
  };
}

export async function getMonthlyFinancialReport(year: number, month: number) {
  const mm = String(month).padStart(2, '0');
  const startDate = `${year}-${mm}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const endDate = `${year}-${mm}-${String(lastDay).padStart(2, '0')}`;

  const prevMonthDate = new Date(year, month - 2, 1);
  const prevYear = prevMonthDate.getFullYear();
  const prevMonth = prevMonthDate.getMonth() + 1;
  const prevMm = String(prevMonth).padStart(2, '0');
  const prevStart = `${prevYear}-${prevMm}-01`;
  const prevLastDay = new Date(prevYear, prevMonth, 0).getDate();
  const prevEnd = `${prevYear}-${prevMm}-${String(prevLastDay).padStart(2, '0')}`;

  const [txRes, expRes, prevTxRes, prevExpRes, countsRes] = await Promise.all([
    db.query<{
      transaction_date: string;
      entry_type: string;
      business_section: BusinessSection;
      payment_method: PaymentMethod;
      amount: string;
    }>(
      `SELECT TO_CHAR(transaction_date, 'YYYY-MM-DD') AS transaction_date, entry_type, business_section, payment_method, amount
       FROM financial_transactions
       WHERE transaction_date >= $1 AND transaction_date <= $2 AND is_voided = FALSE`,
      [startDate, endDate]
    ),
    db.query<{
      expense_date: string;
      amount: string;
      business_section: BusinessSection;
      category_name: string;
    }>(
      `SELECT TO_CHAR(e.expense_date, 'YYYY-MM-DD') AS expense_date, e.amount, e.business_section, ec.name AS category_name
       FROM expenses e
       JOIN expense_categories ec ON ec.id = e.category_id
       WHERE e.expense_date >= $1 AND e.expense_date <= $2 AND e.is_archived = FALSE`,
      [startDate, endDate]
    ),
    db.query<{ total: string }>(
      `SELECT COALESCE(SUM(CASE WHEN entry_type IN ('revenue','advance','other_income') THEN amount ELSE 0 END), 0) AS total
       FROM financial_transactions WHERE transaction_date >= $1 AND transaction_date <= $2 AND is_voided = FALSE`,
      [prevStart, prevEnd]
    ),
    db.query<{ total: string }>(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE expense_date >= $1 AND expense_date <= $2 AND is_archived = FALSE`,
      [prevStart, prevEnd]
    ),
    db.query<{ cafe_orders: string; turf_bookings: string; rc_bookings: string; event_bookings: string }>(
      `SELECT
        (SELECT COUNT(*) FROM orders WHERE created_at >= ($1::text || ' 00:00:00+05:30')::timestamptz AND created_at <= ($2::text || ' 23:59:59+05:30')::timestamptz AND status != 'cancelled') AS cafe_orders,
        (SELECT COUNT(*) FROM turf_bookings WHERE booking_date >= $1::date AND booking_date <= $2::date AND status IN ('confirmed','checked_in','completed')) AS turf_bookings,
        (SELECT COUNT(*) FROM rc_bookings WHERE booking_date >= $1::date AND booking_date <= $2::date AND status IN ('confirmed','checked_in','completed')) AS rc_bookings,
        (SELECT COUNT(*) FROM event_bookings WHERE event_date >= $1::date AND event_date <= $2::date AND status IN ('confirmed','checked_in','completed')) AS event_bookings`,
      [startDate, endDate]
    )
  ]);

  const sectionRevenue: Record<BusinessSection, number> = { cafe: 0, turf: 0, rc: 0, events: 0, other: 0 };
  const methodBreakdown: Record<string, number> = {};
  const dailyMap = new Map<string, { date: string; revenue: number; expenses: number; refunds: number }>();
  for (let d = 1; d <= lastDay; d++) {
    const key = `${year}-${mm}-${String(d).padStart(2, '0')}`;
    dailyMap.set(key, { date: key, revenue: 0, expenses: 0, refunds: 0 });
  }

  let totalRevenue = 0;
  let advances = 0;
  let refunds = 0;
  let otherIncome = 0;
  const dowRevenue = [0, 0, 0, 0, 0, 0, 0];

  for (const row of txRes.rows) {
    const amt = Number(row.amount);
    const dayObj = dailyMap.get(row.transaction_date);
    if (row.entry_type === 'refund') {
      refunds = roundMoney(refunds + amt);
      if (dayObj) dayObj.refunds = roundMoney(dayObj.refunds + amt);
    } else if (row.entry_type === 'revenue' || row.entry_type === 'advance' || row.entry_type === 'other_income') {
      totalRevenue = roundMoney(totalRevenue + amt);
      sectionRevenue[row.business_section] = roundMoney(sectionRevenue[row.business_section] + amt);
      methodBreakdown[row.payment_method] = roundMoney((methodBreakdown[row.payment_method] || 0) + amt);
      if (row.entry_type === 'advance') advances = roundMoney(advances + amt);
      if (row.entry_type === 'other_income') otherIncome = roundMoney(otherIncome + amt);
      if (dayObj) dayObj.revenue = roundMoney(dayObj.revenue + amt);
      const dow = new Date(`${row.transaction_date}T12:00:00+05:30`).getUTCDay();
      dowRevenue[dow] = roundMoney(dowRevenue[dow] + amt);
    }
  }

  let totalExpenses = 0;
  const expenseCategoryBreakdown: Record<string, number> = {};
  const sectionExpenses: Record<BusinessSection, number> = { cafe: 0, turf: 0, rc: 0, events: 0, other: 0 };

  for (const exp of expRes.rows) {
    const amt = Number(exp.amount);
    totalExpenses = roundMoney(totalExpenses + amt);
    expenseCategoryBreakdown[exp.category_name] = roundMoney((expenseCategoryBreakdown[exp.category_name] || 0) + amt);
    sectionExpenses[exp.business_section] = roundMoney(sectionExpenses[exp.business_section] + amt);
    const dayObj = dailyMap.get(exp.expense_date);
    if (dayObj) dayObj.expenses = roundMoney(dayObj.expenses + amt);
  }

  const dailyTrends = Array.from(dailyMap.values());
  const highestRevenueDay = dailyTrends.reduce((best, cur) => (cur.revenue > best.revenue ? cur : best), {
    date: startDate,
    revenue: 0,
    expenses: 0,
    refunds: 0
  });
  const highestExpenseDay = dailyTrends.reduce((best, cur) => (cur.expenses > best.expenses ? cur : best), {
    date: startDate,
    revenue: 0,
    expenses: 0,
    refunds: 0
  });

  const bestSection = (Object.entries(sectionRevenue) as Array<[BusinessSection, number]>).sort(
    (a, b) => b[1] - a[1]
  )[0];

  const [invStats, outTurf, outRc, outEvent] = await Promise.all([
    db.query<{ discounts: string; outstanding: string }>(
      `SELECT COALESCE(SUM(discount_amount), 0) AS discounts, COALESCE(SUM(outstanding_amount), 0) AS outstanding
       FROM invoices WHERE issued_date >= $1 AND issued_date <= $2 AND status = 'finalized'`,
      [startDate, endDate]
    ),
    db.query<{ total: string }>(
      `SELECT COALESCE(SUM(GREATEST(0, net_amount - paid_amount)), 0) AS total FROM turf_bookings WHERE booking_date >= $1 AND booking_date <= $2 AND status IN ('confirmed','checked_in','completed')`,
      [startDate, endDate]
    ),
    db.query<{ total: string }>(
      `SELECT COALESCE(SUM(GREATEST(0, net_amount - paid_amount)), 0) AS total FROM rc_bookings WHERE booking_date >= $1 AND booking_date <= $2 AND status IN ('confirmed','checked_in','completed')`,
      [startDate, endDate]
    ),
    db.query<{ total: string }>(
      `SELECT COALESCE(SUM(GREATEST(0, net_amount - paid_amount)), 0) AS total FROM event_bookings WHERE event_date >= $1 AND event_date <= $2 AND status IN ('confirmed','checked_in','completed')`,
      [startDate, endDate]
    )
  ]);

  const outstandingPayments = roundMoney(
    Number(invStats.rows[0].outstanding) +
      Number(outTurf.rows[0].total) +
      Number(outRc.rows[0].total) +
      Number(outEvent.rows[0].total)
  );

  const prevMonthRevenue = roundMoney(Number(prevTxRes.rows[0].total));
  const prevMonthExpenses = roundMoney(Number(prevExpRes.rows[0].total));

  const dowLabels = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  return {
    year,
    month,
    startDate,
    endDate,
    totalRevenue,
    sectionRevenue,
    otherIncome,
    totalExpenses,
    expenseCategoryBreakdown,
    sectionExpenses,
    paymentMethodBreakdown: methodBreakdown,
    outstandingPayments,
    advances,
    refunds,
    discounts: roundMoney(Number(invStats.rows[0].discounts)),
    operatingBalance: roundMoney(totalRevenue - refunds - totalExpenses),
    previousMonthComparison: {
      prevYear,
      prevMonth,
      prevMonthRevenue,
      prevMonthExpenses,
      revenueDelta: roundMoney(totalRevenue - prevMonthRevenue),
      expenseDelta: roundMoney(totalExpenses - prevMonthExpenses)
    },
    bestPerformingSection: bestSection ? { section: bestSection[0], revenue: bestSection[1] } : null,
    highestRevenueDay,
    highestExpenseDay,
    revenueByDayOfWeek: dowLabels.map((day, idx) => ({ day, revenue: dowRevenue[idx] })),
    counts: {
      cafeOrders: Number(countsRes.rows[0].cafe_orders),
      turfBookings: Number(countsRes.rows[0].turf_bookings),
      rcBookings: Number(countsRes.rows[0].rc_bookings),
      eventBookings: Number(countsRes.rows[0].event_bookings)
    },
    dailyTrends
  };
}

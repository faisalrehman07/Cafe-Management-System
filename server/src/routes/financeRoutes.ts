import { Router } from 'express';
import { z } from 'zod';
import { db, withTransaction } from '../db/client.js';
import { asyncHandler, HttpError, param } from '../utils/httpError.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import {
  calculateExpectedDailyCash,
  getDailyFinancialReport,
  getMonthlyFinancialReport,
  processRefund,
  recordPayment
} from '../services/financeService.js';
import {
  generateDailyFinancialPdf,
  generateInvoicePdf,
  generateMonthlyFinancialExcel,
  generateMonthlyFinancialPdf
} from '../services/exportService.js';
import { generateRef, getIstDateString, roundMoney } from '../utils/time.js';
import { recordAuditLog } from '../services/auditService.js';

export const financeRouter = Router();

// Daily Financial Dashboard
financeRouter.get(
  '/daily',
  requireAuth,
  requirePermission('finance.view', 'finance.closing', 'dashboard.view'),
  asyncHandler(async (req, res) => {
    const dateStr = req.query.date ? String(req.query.date) : getIstDateString();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      throw new HttpError(400, 'Invalid date format (YYYY-MM-DD)', 'INVALID_DATE');
    }
    const report = await getDailyFinancialReport(dateStr);
    res.json(report);
  })
);

// Monthly Financial Report
financeRouter.get(
  '/monthly',
  requireAuth,
  requirePermission('finance.view', 'analytics.view'),
  asyncHandler(async (req, res) => {
    const nowIst = getIstDateString();
    const year = req.query.year ? Number(req.query.year) : Number(nowIst.slice(0, 4));
    const month = req.query.month ? Number(req.query.month) : Number(nowIst.slice(5, 7));
    if (month < 1 || month > 12 || year < 2020 || year > 2100) {
      throw new HttpError(400, 'Invalid year/month', 'INVALID_PERIOD');
    }
    const report = await getMonthlyFinancialReport(year, month);
    res.json(report);
  })
);

// Expense Categories
financeRouter.get(
  '/expense-categories',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const cats = await db.query('SELECT * FROM expense_categories WHERE is_active = TRUE ORDER BY name ASC');
    res.json({ categories: cats.rows });
  })
);

financeRouter.post(
  '/expense-categories',
  requireAuth,
  requirePermission('settings.manage', 'finance.expense_edit'),
  asyncHandler(async (req, res) => {
    const body = z.object({ name: z.string().min(2).max(100) }).parse(req.body);
    const slug = body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const ins = await db.query(
      `INSERT INTO expense_categories (name, slug) VALUES ($1, $2) RETURNING *`,
      [body.name, slug]
    );
    res.status(201).json({ category: ins.rows[0] });
  })
);

// Expenses CRUD (never hard delete; archived with audit trail)
financeRouter.get(
  '/expenses',
  requireAuth,
  requirePermission('finance.view', 'finance.expense_add'),
  asyncHandler(async (req, res) => {
    const from = req.query.from ? String(req.query.from) : null;
    const to = req.query.to ? String(req.query.to) : null;
    const section = req.query.section ? String(req.query.section) : null;

    const rows = await db.query(
      `SELECT e.*, ec.name AS category_name, u.full_name AS entered_by_name
       FROM expenses e
       JOIN expense_categories ec ON ec.id = e.category_id
       JOIN users u ON u.id = e.entered_by
       WHERE e.is_archived = FALSE
         AND ($1::date IS NULL OR e.expense_date >= $1)
         AND ($2::date IS NULL OR e.expense_date <= $2)
         AND ($3::text IS NULL OR e.business_section = $3)
       ORDER BY e.expense_date DESC, e.created_at DESC LIMIT 300`,
      [from, to, section]
    );
    res.json({ expenses: rows.rows });
  })
);

financeRouter.post(
  '/expenses',
  requireAuth,
  requirePermission('finance.expense_add', 'finance.expense_edit'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        title: z.string().min(2).max(180),
        description: z.string().max(1000).optional(),
        amount: z.number().positive(),
        categoryId: z.string().uuid(),
        businessSection: z.enum(['cafe', 'turf', 'rc', 'events', 'other']),
        expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        paymentMethod: z.enum(['cash', 'upi', 'card', 'online_gateway', 'bank_transfer', 'other']),
        vendorName: z.string().max(150).optional(),
        receiptUrl: z.string().max(500).optional()
      })
      .parse(req.body);

    const created = await withTransaction(async (tx) => {
      const ref = generateRef('EXP');
      const ins = await tx.query(
        `INSERT INTO expenses (
          expense_ref, title, description, amount, category_id, business_section,
          expense_date, payment_method, vendor_name, receipt_url, entered_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
        [
          ref,
          body.title,
          body.description || null,
          roundMoney(body.amount),
          body.categoryId,
          body.businessSection,
          body.expenseDate,
          body.paymentMethod,
          body.vendorName || null,
          body.receiptUrl || null,
          req.user!.id
        ]
      );
      const expense = ins.rows[0];

      await tx.query(
        `INSERT INTO financial_transactions (
          transaction_ref, transaction_date, entry_type, business_section, payment_method,
          amount, reference_type, reference_id, description, staff_id
        ) VALUES ($1, $2, 'expense', $3, $4, $5, 'expense', $6, $7, $8)`,
        [
          generateRef('TXN'),
          body.expenseDate,
          body.businessSection,
          body.paymentMethod,
          roundMoney(body.amount),
          expense.id,
          `Expense ${ref}: ${body.title}`,
          req.user!.id
        ]
      );

      await recordAuditLog(
        {
          actorUserId: req.user!.id,
          actorEmail: req.user!.email,
          action: 'expense.created',
          entityType: 'expense',
          entityId: expense.id,
          afterData: expense
        },
        tx
      );
      return expense;
    });

    res.status(201).json({ expense: created });
  })
);

financeRouter.patch(
  '/expenses/:id',
  requireAuth,
  requirePermission('finance.expense_edit'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        title: z.string().min(2).max(180).optional(),
        description: z.string().max(1000).nullable().optional(),
        amount: z.number().positive().optional(),
        categoryId: z.string().uuid().optional(),
        businessSection: z.enum(['cafe', 'turf', 'rc', 'events', 'other']).optional(),
        expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        paymentMethod: z.enum(['cash', 'upi', 'card', 'online_gateway', 'bank_transfer', 'other']).optional(),
        vendorName: z.string().max(150).nullable().optional(),
        reason: z.string().min(2).max(300)
      })
      .parse(req.body);

    const updated = await withTransaction(async (tx) => {
      const prevRes = await tx.query('SELECT * FROM expenses WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (prevRes.rowCount === 0) throw new HttpError(404, 'Expense not found', 'NOT_FOUND');
      const prev = prevRes.rows[0];

      const upd = await tx.query(
        `UPDATE expenses SET
          title = COALESCE($2, title),
          description = CASE WHEN $3::boolean THEN $4 ELSE description END,
          amount = COALESCE($5, amount),
          category_id = COALESCE($6, category_id),
          business_section = COALESCE($7, business_section),
          expense_date = COALESCE($8, expense_date),
          payment_method = COALESCE($9, payment_method),
          vendor_name = CASE WHEN $10::boolean THEN $11 ELSE vendor_name END,
          updated_by = $12,
          updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [
          req.params.id,
          body.title ?? null,
          body.description !== undefined,
          body.description ?? null,
          body.amount ? roundMoney(body.amount) : null,
          body.categoryId ?? null,
          body.businessSection ?? null,
          body.expenseDate ?? null,
          body.paymentMethod ?? null,
          body.vendorName !== undefined,
          body.vendorName ?? null,
          req.user!.id
        ]
      );
      const next = upd.rows[0];

      // Sync ledger record
      await tx.query(
        `UPDATE financial_transactions
         SET transaction_date = $2, business_section = $3, payment_method = $4, amount = $5,
             description = $6
         WHERE reference_type = 'expense' AND reference_id = $1`,
        [
          next.id,
          next.expense_date,
          next.business_section,
          next.payment_method,
          next.amount,
          `Expense ${next.expense_ref}: ${next.title}`
        ]
      );

      await recordAuditLog(
        {
          actorUserId: req.user!.id,
          actorEmail: req.user!.email,
          action: 'expense.updated',
          entityType: 'expense',
          entityId: next.id,
          beforeData: prev,
          afterData: next,
          metadata: { reason: body.reason }
        },
        tx
      );
      return next;
    });

    res.json({ expense: updated });
  })
);

financeRouter.post(
  '/expenses/:id/archive',
  requireAuth,
  requirePermission('finance.expense_edit'),
  asyncHandler(async (req, res) => {
    const body = z.object({ reason: z.string().min(3).max(300) }).parse(req.body);
    await withTransaction(async (tx) => {
      const prev = await tx.query('SELECT * FROM expenses WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (prev.rowCount === 0) throw new HttpError(404, 'Expense not found', 'NOT_FOUND');

      await tx.query(
        `UPDATE expenses SET is_archived = TRUE, archive_reason = $2, updated_by = $3, updated_at = NOW() WHERE id = $1`,
        [req.params.id, body.reason, req.user!.id]
      );
      await tx.query(
        `UPDATE financial_transactions SET is_voided = TRUE WHERE reference_type = 'expense' AND reference_id = $1`,
        [req.params.id]
      );
      await recordAuditLog(
        {
          actorUserId: req.user!.id,
          actorEmail: req.user!.email,
          action: 'expense.archived',
          entityType: 'expense',
          entityId: param(req.params.id),
          beforeData: prev.rows[0],
          metadata: { reason: body.reason }
        },
        tx
      );
    });
    res.json({ ok: true });
  })
);

// Other authorized income entries
financeRouter.post(
  '/other-income',
  requireAuth,
  requirePermission('finance.expense_edit', 'finance.closing'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        title: z.string().min(2).max(180),
        amount: z.number().positive(),
        paymentMethod: z.enum(['cash', 'upi', 'card', 'online_gateway', 'bank_transfer', 'other']),
        transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
      })
      .parse(req.body);

    const ref = generateRef('INC');
    const ins = await db.query(
      `INSERT INTO financial_transactions (
        transaction_ref, transaction_date, entry_type, business_section, payment_method,
        amount, reference_type, description, staff_id
      ) VALUES ($1, $2, 'other_income', 'other', $3, $4, 'manual_income', $5, $6) RETURNING *`,
      [ref, body.transactionDate, body.paymentMethod, roundMoney(body.amount), body.title, req.user!.id]
    );
    await recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'other_income.recorded',
      entityType: 'financial_transaction',
      entityId: ins.rows[0].id,
      afterData: ins.rows[0]
    });
    res.status(201).json({ transaction: ins.rows[0] });
  })
);

// Daily Cash Closing
financeRouter.get(
  '/closing/preview',
  requireAuth,
  requirePermission('finance.closing', 'finance.view'),
  asyncHandler(async (req, res) => {
    const dateStr = req.query.date ? String(req.query.date) : getIstDateString();
    const openingCash = req.query.openingCash ? Number(req.query.openingCash) : 0;
    const expected = await calculateExpectedDailyCash(dateStr, openingCash);
    const existing = await db.query('SELECT * FROM daily_closings WHERE closing_date = $1', [dateStr]);
    res.json({ date: dateStr, preview: expected, existingClosing: existing.rows[0] || null });
  })
);

financeRouter.post(
  '/closing',
  requireAuth,
  requirePermission('finance.closing'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        closingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        openingCash: z.number().min(0),
        actualCountedCash: z.number().min(0),
        notes: z.string().max(1000).optional()
      })
      .parse(req.body);

    const existing = await db.query<{ status: string }>('SELECT status FROM daily_closings WHERE closing_date = $1', [
      body.closingDate
    ]);
    if (
      existing.rowCount > 0 &&
      existing.rows[0].status === 'finalized' &&
      !req.user!.roles.includes('owner') &&
      !req.user!.permissions.includes('finance.closing_reopen')
    ) {
      throw new HttpError(
        403,
        'Daily closing is already finalized. Reopening or modifying requires manager/owner permission.',
        'CLOSING_LOCKED'
      );
    }

    const expected = await calculateExpectedDailyCash(body.closingDate, body.openingCash);
    const variance = roundMoney(body.actualCountedCash - expected.expectedClosingCash);

    const resRow = await db.query(
      `INSERT INTO daily_closings (
        closing_date, opening_cash, cash_sales, cash_booking_collections, cash_refunds,
        cash_expenses, expected_closing_cash, actual_counted_cash, cash_variance,
        upi_collections, card_collections, online_collections, outstanding_amount,
        notes, status, closed_by
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9,
        $10, $11, $12, $13,
        $14, 'finalized', $15
      )
      ON CONFLICT (closing_date) DO UPDATE SET
        opening_cash = EXCLUDED.opening_cash,
        cash_sales = EXCLUDED.cash_sales,
        cash_booking_collections = EXCLUDED.cash_booking_collections,
        cash_refunds = EXCLUDED.cash_refunds,
        cash_expenses = EXCLUDED.cash_expenses,
        expected_closing_cash = EXCLUDED.expected_closing_cash,
        actual_counted_cash = EXCLUDED.actual_counted_cash,
        cash_variance = EXCLUDED.cash_variance,
        upi_collections = EXCLUDED.upi_collections,
        card_collections = EXCLUDED.card_collections,
        online_collections = EXCLUDED.online_collections,
        outstanding_amount = EXCLUDED.outstanding_amount,
        notes = EXCLUDED.notes,
        status = 'finalized',
        closed_by = EXCLUDED.closed_by,
        updated_at = NOW()
      RETURNING *`,
      [
        body.closingDate,
        expected.openingCash,
        expected.cashSales,
        expected.cashBookingCollections,
        expected.cashRefunds,
        expected.cashExpenses,
        expected.expectedClosingCash,
        roundMoney(body.actualCountedCash),
        variance,
        expected.upiCollections,
        expected.cardCollections,
        expected.onlineCollections,
        expected.outstandingAmount,
        body.notes || null,
        req.user!.id
      ]
    );

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'daily_closing.finalized',
      entityType: 'daily_closing',
      entityId: resRow.rows[0].id,
      afterData: resRow.rows[0]
    });

    res.status(201).json({ closing: resRow.rows[0] });
  })
);

// Payments & Refunds
financeRouter.get(
  '/payments',
  requireAuth,
  requirePermission('finance.view'),
  asyncHandler(async (_req, res) => {
    const rows = await db.query(
      `SELECT p.*, c.full_name AS customer_name, c.phone AS customer_phone
       FROM payments p
       LEFT JOIN customers c ON c.id = p.customer_id
       ORDER BY p.created_at DESC LIMIT 200`
    );
    res.json({ payments: rows.rows });
  })
);

financeRouter.post(
  '/refunds',
  requireAuth,
  requirePermission('finance.refund'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        paymentId: z.string().uuid(),
        amount: z.number().positive(),
        refundMethod: z.enum(['cash', 'upi', 'card', 'online_gateway', 'bank_transfer', 'other']),
        reason: z.string().min(3).max(300),
        refundDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
      })
      .parse(req.body);

    const refund = await withTransaction((tx) =>
      processRefund(
        {
          ...body,
          userId: req.user!.id,
          actorEmail: req.user!.email
        },
        tx
      )
    );
    res.status(201).json({ refund });
  })
);

// Invoices & PDF/Excel Exports
financeRouter.get(
  '/invoices',
  requireAuth,
  requirePermission('finance.view', 'pos.manage'),
  asyncHandler(async (_req, res) => {
    const rows = await db.query(
      `SELECT id, invoice_number, business_section, customer_name_snapshot, customer_phone_snapshot,
              gross_amount, discount_amount, tax_amount, net_total, paid_amount, outstanding_amount,
              payment_status, status, issued_date, created_at
       FROM invoices ORDER BY created_at DESC LIMIT 200`
    );
    res.json({ invoices: rows.rows });
  })
);

financeRouter.get(
  '/invoices/:id/pdf',
  requireAuth,
  requirePermission('finance.view', 'pos.manage'),
  asyncHandler(async (req, res) => {
    const pdf = await generateInvoicePdf(param(req.params.id));
    if (!pdf) throw new HttpError(404, 'Invoice not found', 'NOT_FOUND');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="invoice-${req.params.id.slice(0, 8)}.pdf"`);
    res.send(pdf);
  })
);

financeRouter.get(
  '/export/daily-pdf',
  requireAuth,
  requirePermission('finance.export', 'finance.view'),
  asyncHandler(async (req, res) => {
    const dateStr = req.query.date ? String(req.query.date) : getIstDateString();
    const pdf = await generateDailyFinancialPdf(dateStr);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="TOR-Daily-Report-${dateStr}.pdf"`);
    res.send(pdf);
  })
);

financeRouter.get(
  '/export/monthly-pdf',
  requireAuth,
  requirePermission('finance.export', 'finance.view'),
  asyncHandler(async (req, res) => {
    const nowIst = getIstDateString();
    const year = req.query.year ? Number(req.query.year) : Number(nowIst.slice(0, 4));
    const month = req.query.month ? Number(req.query.month) : Number(nowIst.slice(5, 7));
    const pdf = await generateMonthlyFinancialPdf(year, month);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="TOR-Monthly-Report-${year}-${String(month).padStart(2, '0')}.pdf"`);
    res.send(pdf);
  })
);

financeRouter.get(
  '/export/monthly-excel',
  requireAuth,
  requirePermission('finance.export', 'finance.view'),
  asyncHandler(async (req, res) => {
    const nowIst = getIstDateString();
    const year = req.query.year ? Number(req.query.year) : Number(nowIst.slice(0, 4));
    const month = req.query.month ? Number(req.query.month) : Number(nowIst.slice(5, 7));
    const xlsx = await generateMonthlyFinancialExcel(year, month);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="TOR-Financial-Report-${year}-${String(month).padStart(2, '0')}.xlsx"`);
    res.send(xlsx);
  })
);

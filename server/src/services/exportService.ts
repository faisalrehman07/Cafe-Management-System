import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { getDailyFinancialReport, getMonthlyFinancialReport } from './financeService.js';
import { db } from '../db/client.js';

function streamPdfToBuffer(build: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    build(doc);
    doc.end();
  });
}

function inr(amount: number): string {
  return `Rs. ${Number(amount || 0).toFixed(2)}`;
}

export async function generateInvoicePdf(invoiceId: string): Promise<Buffer | null> {
  const invRes = await db.query('SELECT * FROM invoices WHERE id = $1', [invoiceId]);
  if (invRes.rowCount === 0) return null;
  const inv = invRes.rows[0];
  const biz = inv.business_snapshot || {};
  const items: Array<any> = Array.isArray(inv.line_items_snapshot) ? inv.line_items_snapshot : [];

  return streamPdfToBuffer((doc) => {
    doc.fontSize(20).font('Helvetica-Bold').text(biz.name || 'TASTE OF REBELLIONS', { align: 'left' });
    doc.fontSize(9).font('Helvetica').text(biz.tagline || 'Premium Cafe | Turf | RC Racing | Events');
    if (biz.address) doc.text(biz.address);
    if (biz.phone || biz.email) doc.text(`${biz.phone || ''}  ${biz.email || ''}`.trim());
    if (biz.gstin) doc.text(`GSTIN: ${biz.gstin}`);

    doc.moveDown(1);
    doc.fontSize(14).font('Helvetica-Bold').text('TAX INVOICE / BILL', { align: 'right' });
    doc.fontSize(10).font('Helvetica').text(`Invoice #: ${inv.invoice_number}`, { align: 'right' });
    doc.text(`Date: ${String(inv.issued_date).slice(0, 10)}`, { align: 'right' });
    doc.text(`Section: ${String(inv.business_section).toUpperCase()}`, { align: 'right' });
    doc.text(`Status: ${String(inv.payment_status).toUpperCase()}`, { align: 'right' });

    doc.moveDown(0.5);
    doc.font('Helvetica-Bold').text('Billed To:');
    doc.font('Helvetica').text(inv.customer_name_snapshot || 'Guest');
    if (inv.customer_phone_snapshot) doc.text(`Mobile: ${inv.customer_phone_snapshot}`);

    doc.moveDown(1);
    doc.moveTo(40, doc.y).lineTo(555, doc.y).stroke();
    doc.moveDown(0.4);
    const headerY = doc.y;
    doc.font('Helvetica-Bold').fontSize(9);
    doc.text('Item / Service', 40, headerY, { width: 260 });
    doc.text('Qty', 310, headerY, { width: 45, align: 'right' });
    doc.text('Rate', 365, headerY, { width: 85, align: 'right' });
    doc.text('Amount', 460, headerY, { width: 95, align: 'right' });
    doc.moveDown(0.5);
    doc.moveTo(40, doc.y).lineTo(555, doc.y).stroke();

    doc.font('Helvetica').fontSize(9);
    for (const item of items) {
      doc.moveDown(0.4);
      const y = doc.y;
      const label = item.variant ? `${item.name} (${item.variant})` : item.name;
      doc.text(label, 40, y, { width: 260 });
      doc.text(String(item.quantity), 310, y, { width: 45, align: 'right' });
      doc.text(inr(Number(item.unitPrice || 0) + Number(item.addonsPrice || 0)), 365, y, { width: 85, align: 'right' });
      doc.text(inr(Number(item.lineTotal || 0)), 460, y, { width: 95, align: 'right' });
    }

    doc.moveDown(1);
    doc.moveTo(320, doc.y).lineTo(555, doc.y).stroke();
    doc.moveDown(0.5);
    const summaryRows: Array<[string, number]> = [
      ['Gross Subtotal', Number(inv.gross_amount)],
      ['Discounts', -Number(inv.discount_amount)],
      ['Taxes', Number(inv.tax_amount)],
      ['Service Charge', Number(inv.service_charge_amount)],
      ['Grand Total', Number(inv.net_total)],
      ['Amount Paid', Number(inv.paid_amount)],
      ['Outstanding Balance', Number(inv.outstanding_amount)]
    ];
    for (const [label, val] of summaryRows) {
      const y = doc.y;
      doc.font(label === 'Grand Total' || label === 'Outstanding Balance' ? 'Helvetica-Bold' : 'Helvetica').fontSize(10);
      doc.text(label, 330, y, { width: 120 });
      doc.text(inr(val), 455, y, { width: 100, align: 'right' });
      doc.moveDown(0.4);
    }

    doc.moveDown(1.5);
    doc.fontSize(9).font('Helvetica').text('Thank you for choosing Taste of Rebellions.', { align: 'center' });
  });
}

export async function generateDailyFinancialPdf(dateStr: string): Promise<Buffer> {
  const report = await getDailyFinancialReport(dateStr);
  return streamPdfToBuffer((doc) => {
    doc.fontSize(18).font('Helvetica-Bold').text('TASTE OF REBELLIONS — DAILY FINANCIAL REPORT');
    doc.fontSize(11).font('Helvetica').text(`Business Date: ${report.date} (Asia/Kolkata)`);
    doc.moveDown(1);

    doc.fontSize(12).font('Helvetica-Bold').text('Summary');
    doc.fontSize(10).font('Helvetica');
    doc.text(`Total Collections (Gross): ${inr(report.totalRevenue)}`);
    doc.text(`Refunds Issued: ${inr(report.refundsTotal)}`);
    doc.text(`Net Collections After Refunds: ${inr(report.netCollectionsAfterRefunds)}`);
    doc.text(`Total Expenses Recorded: ${inr(report.totalExpenses)}`);
    doc.text(`Operating Balance (Collections - Refunds - Expenses): ${inr(report.operatingBalance)}`);
    doc.text(`Pending / Outstanding Receivables: ${inr(report.pendingPayments)}`);
    doc.text(`Advances Received: ${inr(report.advancesCollected)}`);
    doc.moveDown(0.8);

    doc.fontSize(12).font('Helvetica-Bold').text('Revenue by Business Section');
    doc.fontSize(10).font('Helvetica');
    for (const [sec, amt] of Object.entries(report.sectionRevenue)) {
      doc.text(`- ${sec.toUpperCase()}: ${inr(amt)}`);
    }
    doc.moveDown(0.8);

    doc.fontSize(12).font('Helvetica-Bold').text('Collections by Payment Method');
    doc.fontSize(10).font('Helvetica');
    for (const [m, amt] of Object.entries(report.paymentMethodCollections)) {
      doc.text(`- ${m.toUpperCase()}: ${inr(amt)}`);
    }
    doc.moveDown(0.8);

    doc.fontSize(12).font('Helvetica-Bold').text(`Expenses (${report.expenses.length} entries)`);
    doc.fontSize(9).font('Helvetica');
    for (const e of report.expenses) {
      doc.text(`${e.expense_ref} | ${e.title} | ${e.category_name} | ${e.business_section.toUpperCase()} | ${e.payment_method.toUpperCase()} | ${inr(Number(e.amount))}`);
    }

    if (report.dailyClosing) {
      const c = report.dailyClosing;
      doc.moveDown(0.8);
      doc.fontSize(12).font('Helvetica-Bold').text('Daily Cash Closing');
      doc.fontSize(10).font('Helvetica');
      doc.text(`Opening Cash: ${inr(Number(c.opening_cash))}`);
      doc.text(`Expected Closing Cash: ${inr(Number(c.expected_closing_cash))}`);
      doc.text(`Actual Counted Cash: ${inr(Number(c.actual_counted_cash))}`);
      doc.text(`Variance: ${inr(Number(c.cash_variance))}`);
    }
  });
}

export async function generateMonthlyFinancialPdf(year: number, month: number): Promise<Buffer> {
  const report = await getMonthlyFinancialReport(year, month);
  return streamPdfToBuffer((doc) => {
    doc.fontSize(18).font('Helvetica-Bold').text('TASTE OF REBELLIONS — MONTHLY FINANCIAL REPORT');
    doc.fontSize(11).font('Helvetica').text(`Period: ${report.startDate} to ${report.endDate}`);
    doc.moveDown(1);

    doc.fontSize(12).font('Helvetica-Bold').text('Executive Totals');
    doc.fontSize(10).font('Helvetica');
    doc.text(`Total Collections: ${inr(report.totalRevenue)}`);
    doc.text(`Refunds: ${inr(report.refunds)}`);
    doc.text(`Total Expenses: ${inr(report.totalExpenses)}`);
    doc.text(`Operating Balance: ${inr(report.operatingBalance)}`);
    doc.text(`Outstanding Payments: ${inr(report.outstandingPayments)}`);
    doc.text(`Advances: ${inr(report.advances)}`);
    doc.text(`Discounts: ${inr(report.discounts)}`);
    doc.moveDown(0.8);

    doc.fontSize(12).font('Helvetica-Bold').text('Business Section Revenue');
    doc.fontSize(10).font('Helvetica');
    for (const [sec, amt] of Object.entries(report.sectionRevenue)) {
      doc.text(`- ${sec.toUpperCase()}: ${inr(amt)} (Expenses: ${inr(report.sectionExpenses[sec as keyof typeof report.sectionExpenses] || 0)})`);
    }
    doc.moveDown(0.8);

    doc.fontSize(12).font('Helvetica-Bold').text('Expense Breakdown by Category');
    doc.fontSize(10).font('Helvetica');
    for (const [cat, amt] of Object.entries(report.expenseCategoryBreakdown)) {
      doc.text(`- ${cat}: ${inr(amt)}`);
    }
    doc.moveDown(0.8);

    doc.fontSize(12).font('Helvetica-Bold').text('Operational Counts & Highlights');
    doc.fontSize(10).font('Helvetica');
    doc.text(`Cafe Orders: ${report.counts.cafeOrders} | Turf Bookings: ${report.counts.turfBookings} | RC Bookings: ${report.counts.rcBookings} | Events: ${report.counts.eventBookings}`);
    doc.text(`Highest Revenue Day: ${report.highestRevenueDay.date} (${inr(report.highestRevenueDay.revenue)})`);
    doc.text(`Highest Expense Day: ${report.highestExpenseDay.date} (${inr(report.highestExpenseDay.expenses)})`);
    if (report.bestPerformingSection) {
      doc.text(`Best Performing Section: ${report.bestPerformingSection.section.toUpperCase()} (${inr(report.bestPerformingSection.revenue)})`);
    }
  });
}

export async function generateMonthlyFinancialExcel(year: number, month: number): Promise<Buffer> {
  const report = await getMonthlyFinancialReport(year, month);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Taste of Rebellions Platform';

  // Summary Sheet
  const sumSheet = workbook.addWorksheet('Monthly Summary');
  sumSheet.columns = [
    { header: 'Metric', key: 'metric', width: 35 },
    { header: 'Amount / Value (INR)', key: 'value', width: 25 }
  ];
  sumSheet.addRows([
    { metric: 'Period', value: `${report.startDate} to ${report.endDate}` },
    { metric: 'Total Revenue Collected', value: report.totalRevenue },
    { metric: 'Cafe Revenue', value: report.sectionRevenue.cafe },
    { metric: 'Turf Revenue', value: report.sectionRevenue.turf },
    { metric: 'RC Racing Revenue', value: report.sectionRevenue.rc },
    { metric: 'Events Revenue', value: report.sectionRevenue.events },
    { metric: 'Other Income', value: report.sectionRevenue.other },
    { metric: 'Refunds', value: report.refunds },
    { metric: 'Total Expenses', value: report.totalExpenses },
    { metric: 'Operating Balance', value: report.operatingBalance },
    { metric: 'Outstanding Payments', value: report.outstandingPayments },
    { metric: 'Advances Collected', value: report.advances },
    { metric: 'Discounts', value: report.discounts }
  ]);

  // Daily Trends Sheet
  const dailySheet = workbook.addWorksheet('Daily Trends');
  dailySheet.columns = [
    { header: 'Date', key: 'date', width: 15 },
    { header: 'Revenue (INR)', key: 'revenue', width: 18 },
    { header: 'Expenses (INR)', key: 'expenses', width: 18 },
    { header: 'Refunds (INR)', key: 'refunds', width: 18 }
  ];
  dailySheet.addRows(report.dailyTrends);

  // Transactions Ledger Sheet
  const txRes = await db.query(
    `SELECT transaction_ref, TO_CHAR(transaction_date, 'YYYY-MM-DD') AS transaction_date,
            entry_type, business_section, payment_method, amount, description
     FROM financial_transactions
     WHERE transaction_date >= $1 AND transaction_date <= $2 AND is_voided = FALSE
     ORDER BY transaction_date ASC, entry_timestamp ASC`,
    [report.startDate, report.endDate]
  );
  const txSheet = workbook.addWorksheet('Transactions');
  txSheet.columns = [
    { header: 'Ref', key: 'transaction_ref', width: 20 },
    { header: 'Date', key: 'transaction_date', width: 14 },
    { header: 'Type', key: 'entry_type', width: 15 },
    { header: 'Section', key: 'business_section', width: 12 },
    { header: 'Method', key: 'payment_method', width: 15 },
    { header: 'Amount (INR)', key: 'amount', width: 16 },
    { header: 'Description', key: 'description', width: 45 }
  ];
  txSheet.addRows(txRes.rows.map((r) => ({ ...r, amount: Number(r.amount) })));

  // Expense Register Sheet
  const expRes = await db.query(
    `SELECT e.expense_ref, TO_CHAR(e.expense_date, 'YYYY-MM-DD') AS expense_date,
            e.title, ec.name AS category, e.business_section, e.payment_method, e.amount, e.vendor_name
     FROM expenses e
     JOIN expense_categories ec ON ec.id = e.category_id
     WHERE e.expense_date >= $1 AND e.expense_date <= $2 AND e.is_archived = FALSE
     ORDER BY e.expense_date ASC`,
    [report.startDate, report.endDate]
  );
  const expSheet = workbook.addWorksheet('Expense Register');
  expSheet.columns = [
    { header: 'Ref', key: 'expense_ref', width: 18 },
    { header: 'Date', key: 'expense_date', width: 14 },
    { header: 'Title', key: 'title', width: 30 },
    { header: 'Category', key: 'category', width: 20 },
    { header: 'Section', key: 'business_section', width: 12 },
    { header: 'Method', key: 'payment_method', width: 14 },
    { header: 'Amount (INR)', key: 'amount', width: 16 },
    { header: 'Vendor', key: 'vendor_name', width: 22 }
  ];
  expSheet.addRows(expRes.rows.map((r) => ({ ...r, amount: Number(r.amount) })));

  const arrBuf = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

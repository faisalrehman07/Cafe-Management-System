import React, { useEffect, useState } from 'react';
import { CreditCard, Download, Edit3, Plus, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { api, formatInr, getTodayIst } from '../../lib/api';

export default function FinanceAdminPage() {
  const [tab, setTab] = useState<'daily' | 'monthly' | 'closing'>('daily');
  const [date, setDate] = useState(getTodayIst());
  const [daily, setDaily] = useState<any>(null);
  const [categories, setCategories] = useState<any[]>([]);

  // Monthly
  const nowIst = getTodayIst();
  const [year, setYear] = useState(Number(nowIst.slice(0, 4)));
  const [month, setMonth] = useState(Number(nowIst.slice(5, 7)));
  const [monthly, setMonthly] = useState<any>(null);

  // Add Expense Modal
  const [expOpen, setExpOpen] = useState(false);
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expCatId, setExpCatId] = useState('');
  const [expSection, setExpSection] = useState('cafe');
  const [expDate, setExpDate] = useState(getTodayIst());
  const [expMethod, setExpMethod] = useState('cash');
  const [expVendor, setExpVendor] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expReceiptUrl, setExpReceiptUrl] = useState('');

  // Drilldown
  const [drillFilter, setDrillFilter] = useState<string | null>(null);

  // Daily Closing
  const [openingCash, setOpeningCash] = useState('0');
  const [actualCash, setActualCash] = useState('0');
  const [closingNotes, setClosingNotes] = useState('');
  const [closingPreview, setClosingPreview] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadDaily = async () => {
    const [d, cats] = await Promise.all([
      api.get<any>(`/api/finance/daily?date=${date}`),
      api.get<{ categories: any[] }>('/api/finance/expense-categories')
    ]);
    setDaily(d);
    setCategories(cats.categories);
    if (!expCatId && cats.categories.length > 0) setExpCatId(cats.categories[0].id);
  };

  const loadMonthly = async () => {
    const m = await api.get<any>(`/api/finance/monthly?year=${year}&month=${month}`);
    setMonthly(m);
  };

  const loadClosingPreview = async () => {
    const p = await api.get<any>(`/api/finance/closing/preview?date=${date}&openingCash=${openingCash}`);
    setClosingPreview(p);
    if (p.existingClosing) {
      setOpeningCash(String(p.existingClosing.opening_cash));
      setActualCash(String(p.existingClosing.actual_counted_cash));
      setClosingNotes(p.existingClosing.notes || '');
    } else {
      setActualCash(String(p.preview.expectedClosingCash));
    }
  };

  useEffect(() => {
    loadDaily();
  }, [date]);

  useEffect(() => {
    if (tab === 'monthly') loadMonthly();
    if (tab === 'closing') loadClosingPreview();
  }, [tab, year, month, date]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/api/finance/expenses', {
      title: expTitle,
      description: expDesc || undefined,
      amount: Number(expAmount),
      categoryId: expCatId,
      businessSection: expSection,
      expenseDate: expDate,
      paymentMethod: expMethod,
      vendorName: expVendor || undefined,
      receiptUrl: expReceiptUrl || undefined
    });
    setExpOpen(false);
    setExpTitle('');
    setExpAmount('');
    setExpDesc('');
    setExpVendor('');
    setExpReceiptUrl('');
    setMsg('Expense recorded and synced to daily & monthly accounts.');
    loadDaily();
    if (tab === 'monthly') loadMonthly();
  };

  const handleEditExpense = async (exp: any) => {
    const newAmt = Number(window.prompt(`Edit amount for "${exp.title}" (INR):`, String(exp.amount)));
    if (isNaN(newAmt) || newAmt <= 0) return;
    const reason = window.prompt('Audit reason for editing this expense:');
    if (!reason) return;
    await api.patch(`/api/finance/expenses/${exp.id}`, { amount: newAmt, reason });
    loadDaily();
  };

  const handleClosingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/api/finance/closing', {
      closingDate: date,
      openingCash: Number(openingCash),
      actualCountedCash: Number(actualCash),
      notes: closingNotes || undefined
    });
    setMsg(`Daily cash closing finalized for ${date}.`);
    loadClosingPreview();
    loadDaily();
  };

  const filteredTx = (daily?.transactions || []).filter((t: any) =>
    !drillFilter ? true : t.business_section === drillFilter || t.payment_method === drillFilter
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-cream-50 flex items-center gap-2">
            <CreditCard className="h-7 w-7 text-gold-400" /> Business Finance & Daily Accounts
          </h1>
          <p className="text-xs text-cream-300/70">
            Real ledger tracking across Cafe, Turf, RC Racing & Events — cash collected kept separate from pending receivables
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setExpOpen(true)} className="btn-gold !py-2 text-xs">
            <Plus className="h-4 w-4" /> Add Expense
          </button>
          <button
            onClick={() => api.downloadFile(`/api/finance/export/daily-pdf?date=${date}`, `TOR-Daily-${date}.pdf`)}
            className="btn-dark !py-2 text-xs"
          >
            <Download className="h-4 w-4" /> Daily PDF
          </button>
          <button
            onClick={() =>
              api.downloadFile(`/api/finance/export/monthly-pdf?year=${year}&month=${month}`, `TOR-Monthly-${year}-${month}.pdf`)
            }
            className="btn-dark !py-2 text-xs"
          >
            <Download className="h-4 w-4" /> Monthly PDF
          </button>
          <button
            onClick={() =>
              api.downloadFile(`/api/finance/export/monthly-excel?year=${year}&month=${month}`, `TOR-Report-${year}-${month}.xlsx`)
            }
            className="btn-outline-gold !py-2 text-xs"
          >
            <Download className="h-4 w-4" /> Excel (.xlsx)
          </button>
        </div>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200 flex justify-between">
          <span>{msg}</span>
          <button onClick={() => setMsg(null)}><X className="h-4 w-4" /></button>
        </div>
      )}

      {/* Tabs + Date Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {[
            { id: 'daily', label: 'Daily Accounts & Expenses' },
            { id: 'closing', label: 'Daily Cash Closing' },
            { id: 'monthly', label: 'Monthly Report & Trends' }
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as any)}
              className={`rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === t.id ? 'bg-gold-500 text-obsidian' : 'bg-charcoal border border-white/10 text-cream-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab !== 'monthly' ? (
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input-dark !w-auto" />
        ) : (
          <div className="flex gap-2">
            <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className="input-dark !w-auto">
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>Month {m}</option>
              ))}
            </select>
            <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className="input-dark !w-24" />
          </div>
        )}
      </div>

      {/* DAILY TAB */}
      {tab === 'daily' && daily && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="surface-card p-4">
              <div className="text-[11px] uppercase text-cream-300/70">Collections Received</div>
              <div className="text-2xl font-bold text-gold-400 mt-1">{formatInr(daily.totalRevenue)}</div>
              <div className="text-[11px] text-cream-300/60 mt-1">Advances: {formatInr(daily.advancesCollected)}</div>
            </div>
            <div className="surface-card p-4">
              <div className="text-[11px] uppercase text-cream-300/70">Recorded Expenses</div>
              <div className="text-2xl font-bold text-red-400 mt-1">{formatInr(daily.totalExpenses)}</div>
              <div className="text-[11px] text-cream-300/60 mt-1">Cash Expenses: {formatInr(daily.cashExpenses)}</div>
            </div>
            <div className="surface-card p-4">
              <div className="text-[11px] uppercase text-cream-300/70">Operating Balance</div>
              <div className="text-2xl font-bold text-emerald-400 mt-1">{formatInr(daily.operatingBalance)}</div>
              <div className="text-[11px] text-cream-300/60 mt-1">Refunds: {formatInr(daily.refundsTotal)}</div>
            </div>
            <div className="surface-card p-4">
              <div className="text-[11px] uppercase text-cream-300/70">Pending / Unpaid Dues</div>
              <div className="text-2xl font-bold text-amber-300 mt-1">{formatInr(daily.pendingPayments)}</div>
              <div className="text-[11px] text-cream-300/60 mt-1">Discounts: {formatInr(daily.discountsTotal)}</div>
            </div>
          </div>

          {/* Clickable Section & Payment Method Filters */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="surface-card p-4 space-y-2">
              <div className="text-xs font-semibold text-cream-50">Revenue by Business Section (Click to Drill Down)</div>
              <div className="grid grid-cols-5 gap-2 text-xs">
                {Object.entries(daily.sectionRevenue).map(([sec, amt]) => (
                  <button
                    key={sec}
                    onClick={() => setDrillFilter(drillFilter === sec ? null : sec)}
                    className={`rounded-xl p-2.5 border text-left ${
                      drillFilter === sec ? 'border-gold-500 bg-gold-500/15' : 'border-white/10 bg-obsidian/70'
                    }`}
                  >
                    <div className="uppercase text-[10px] text-cream-300/70">{sec}</div>
                    <div className="font-bold text-gold-400 mt-0.5">{formatInr(amt as number)}</div>
                  </button>
                ))}
              </div>
            </div>
            <div className="surface-card p-4 space-y-2">
              <div className="text-xs font-semibold text-cream-50">Collections by Payment Method</div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-xs">
                {Object.entries(daily.paymentMethodCollections).map(([m, amt]) => (
                  <button
                    key={m}
                    onClick={() => setDrillFilter(drillFilter === m ? null : m)}
                    className={`rounded-xl p-2.5 border text-left ${
                      drillFilter === m ? 'border-gold-500 bg-gold-500/15' : 'border-white/10 bg-obsidian/70'
                    }`}
                  >
                    <div className="uppercase text-[10px] text-cream-300/70">{m.replace('_', ' ')}</div>
                    <div className="font-bold text-cream-100 mt-0.5">{formatInr(amt as number)}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Expenses & Ledger Tables */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="surface-card p-5 space-y-3">
              <div className="flex justify-between items-center">
                <h2 className="font-semibold text-cream-50">Expenses on {date}</h2>
                <button onClick={() => setExpOpen(true)} className="text-xs text-gold-400 hover:underline">+ Add Expense</button>
              </div>
              {daily.expenses.length === 0 ? (
                <div className="text-xs text-cream-300/60">No expenses recorded for {date}.</div>
              ) : (
                <div className="space-y-2 text-xs">
                  {daily.expenses.map((e: any) => (
                    <div key={e.id} className="flex justify-between items-center border-b border-white/10 pb-2">
                      <div>
                        <div className="font-semibold text-cream-100">{e.title}</div>
                        <div className="text-[11px] text-cream-300/70">
                          {e.category_name} • {e.business_section.toUpperCase()} • {e.payment_method.toUpperCase()} • by {e.entered_by_name}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-red-400">{formatInr(e.amount)}</span>
                        <button onClick={() => handleEditExpense(e)} className="text-cream-300 hover:text-gold-400" title="Edit with audit reason">
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="surface-card p-5 space-y-3">
              <div className="flex justify-between items-center">
                <h2 className="font-semibold text-cream-50">
                  Underlying Ledger Transactions {drillFilter ? `(Filtered: ${drillFilter})` : ''}
                </h2>
                {drillFilter && (
                  <button onClick={() => setDrillFilter(null)} className="text-xs text-gold-400 hover:underline">Clear Filter</button>
                )}
              </div>
              <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
                {filteredTx.length === 0 ? (
                  <div className="text-cream-300/60">No transactions recorded for {date}.</div>
                ) : (
                  filteredTx.map((t: any) => (
                    <div key={t.id} className="flex justify-between items-center border-b border-white/10 pb-2">
                      <div>
                        <div className="font-semibold text-gold-400">{t.transaction_ref} • {t.entry_type.toUpperCase()}</div>
                        <div className="text-cream-300/75">{t.description}</div>
                      </div>
                      <div className="text-right">
                        <div className={`font-bold ${t.entry_type === 'expense' || t.entry_type === 'refund' ? 'text-red-400' : 'text-emerald-300'}`}>
                          {t.entry_type === 'expense' || t.entry_type === 'refund' ? '-' : '+'}
                          {formatInr(t.amount)}
                        </div>
                        <div className="text-[10px] uppercase text-cream-300/60">{t.business_section} • {t.payment_method}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CASH CLOSING TAB */}
      {tab === 'closing' && closingPreview && (
        <form onSubmit={handleClosingSubmit} className="surface-card-gold p-6 max-w-2xl space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-bold text-cream-50 flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-gold-400" /> Daily Cash Closing — {date}
            </h2>
            <button type="button" onClick={loadClosingPreview} className="btn-dark !py-1.5 !px-2.5 text-[11px]">
              <RefreshCw className="h-3.5 w-3.5" /> Recalculate
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="text-cream-300">Opening Cash Balance (₹)</label>
              <input
                type="number"
                step="0.01"
                value={openingCash}
                onChange={(e) => setOpeningCash(e.target.value)}
                onBlur={loadClosingPreview}
                className="input-dark mt-1"
              />
            </div>
            <div>
              <label className="text-cream-300">Actual Counted Cash (₹)</label>
              <input
                type="number"
                step="0.01"
                value={actualCash}
                onChange={(e) => setActualCash(e.target.value)}
                className="input-dark mt-1"
              />
            </div>
          </div>

          <div className="rounded-xl bg-obsidian/70 p-4 space-y-1.5 border border-white/10">
            <div className="flex justify-between"><span>Cash Cafe Sales</span><span>{formatInr(closingPreview.preview.cashSales)}</span></div>
            <div className="flex justify-between"><span>Cash Turf/RC/Event Collections</span><span>{formatInr(closingPreview.preview.cashBookingCollections)}</span></div>
            <div className="flex justify-between text-red-300"><span>Cash Refunds</span><span>-{formatInr(closingPreview.preview.cashRefunds)}</span></div>
            <div className="flex justify-between text-red-300"><span>Cash Expenses</span><span>-{formatInr(closingPreview.preview.cashExpenses)}</span></div>
            <div className="flex justify-between font-bold text-sm text-gold-400 pt-1 border-t border-white/10">
              <span>Expected Closing Cash</span>
              <span>{formatInr(closingPreview.preview.expectedClosingCash)}</span>
            </div>
            <div className="flex justify-between font-bold">
              <span>Cash Variance (Counted - Expected)</span>
              <span className={Number(actualCash) - closingPreview.preview.expectedClosingCash === 0 ? 'text-emerald-400' : 'text-amber-300'}>
                {formatInr(Number(actualCash) - closingPreview.preview.expectedClosingCash)}
              </span>
            </div>
            <div className="pt-2 border-t border-white/10 grid grid-cols-3 gap-2 text-[11px] text-cream-300">
              <div>UPI: {formatInr(closingPreview.preview.upiCollections)}</div>
              <div>Card: {formatInr(closingPreview.preview.cardCollections)}</div>
              <div>Online: {formatInr(closingPreview.preview.onlineCollections)}</div>
            </div>
          </div>

          <textarea
            value={closingNotes}
            onChange={(e) => setClosingNotes(e.target.value)}
            placeholder="Closing notes, variance explanation, handover remarks..."
            className="input-dark"
            rows={2}
          />
          <button type="submit" className="btn-gold w-full">
            Finalize Daily Cash Closing
          </button>
        </form>
      )}

      {/* MONTHLY TAB */}
      {tab === 'monthly' && monthly && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="surface-card p-4">
              <div className="text-[11px] uppercase text-cream-300/70">Monthly Revenue</div>
              <div className="text-2xl font-bold text-gold-400 mt-1">{formatInr(monthly.totalRevenue)}</div>
              <div className="text-[11px] text-cream-300/60 mt-1">
                vs Last Month: {monthly.previousMonthComparison.revenueDelta >= 0 ? '+' : ''}
                {formatInr(monthly.previousMonthComparison.revenueDelta)}
              </div>
            </div>
            <div className="surface-card p-4">
              <div className="text-[11px] uppercase text-cream-300/70">Monthly Expenses</div>
              <div className="text-2xl font-bold text-red-400 mt-1">{formatInr(monthly.totalExpenses)}</div>
              <div className="text-[11px] text-cream-300/60 mt-1">
                vs Last Month: {monthly.previousMonthComparison.expenseDelta >= 0 ? '+' : ''}
                {formatInr(monthly.previousMonthComparison.expenseDelta)}
              </div>
            </div>
            <div className="surface-card p-4">
              <div className="text-[11px] uppercase text-cream-300/70">Operating Balance</div>
              <div className="text-2xl font-bold text-emerald-400 mt-1">{formatInr(monthly.operatingBalance)}</div>
              <div className="text-[11px] text-cream-300/60 mt-1">Outstanding: {formatInr(monthly.outstandingPayments)}</div>
            </div>
            <div className="surface-card p-4">
              <div className="text-[11px] uppercase text-cream-300/70">Best Section & Peak Day</div>
              <div className="text-base font-bold text-cream-50 mt-1 uppercase">
                {monthly.bestPerformingSection?.section || '—'} ({formatInr(monthly.bestPerformingSection?.revenue || 0)})
              </div>
              <div className="text-[11px] text-cream-300/60 mt-1">
                Peak Day: {monthly.highestRevenueDay.date} ({formatInr(monthly.highestRevenueDay.revenue)})
              </div>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="surface-card p-5 space-y-3 text-xs">
              <h3 className="font-semibold text-sm text-cream-50">Business-Wise Breakdown</h3>
              {Object.entries(monthly.sectionRevenue).map(([sec, amt]) => (
                <div key={sec} className="flex justify-between border-b border-white/10 pb-2">
                  <span className="uppercase font-semibold">{sec}</span>
                  <span>
                    Revenue: <strong className="text-gold-400">{formatInr(amt as number)}</strong> • Expense:{' '}
                    <strong className="text-red-300">{formatInr(monthly.sectionExpenses[sec] || 0)}</strong>
                  </span>
                </div>
              ))}
            </div>

            <div className="surface-card p-5 space-y-3 text-xs">
              <h3 className="font-semibold text-sm text-cream-50">Expense Categories</h3>
              {Object.keys(monthly.expenseCategoryBreakdown).length === 0 ? (
                <div className="text-cream-300/60">No expenses recorded this month.</div>
              ) : (
                Object.entries(monthly.expenseCategoryBreakdown).map(([cat, amt]) => (
                  <div key={cat} className="flex justify-between border-b border-white/10 pb-2">
                    <span>{cat}</span>
                    <strong className="text-red-400">{formatInr(amt as number)}</strong>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="surface-card p-5 space-y-3 text-xs">
            <h3 className="font-semibold text-sm text-cream-50">Daily Trends (Click any date to inspect Daily Accounts)</h3>
            <div className="grid gap-2 grid-cols-2 sm:grid-cols-4 md:grid-cols-7">
              {monthly.dailyTrends.map((d: any) => (
                <button
                  key={d.date}
                  onClick={() => {
                    setDate(d.date);
                    setTab('daily');
                  }}
                  className="rounded-xl border border-white/10 bg-obsidian/70 p-2 text-left hover:border-gold-500/50"
                >
                  <div className="font-semibold text-cream-200">{d.date.slice(5)}</div>
                  <div className="text-emerald-300">+{formatInr(d.revenue)}</div>
                  <div className="text-red-400">-{formatInr(d.expenses)}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ADD EXPENSE MODAL */}
      {expOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <form onSubmit={handleAddExpense} className="w-full max-w-lg surface-card-gold p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="font-display text-2xl font-bold text-cream-50">Record Business Expense</h3>
              <button type="button" onClick={() => setExpOpen(false)}><X className="h-5 w-5" /></button>
            </div>
            <input required value={expTitle} onChange={(e) => setExpTitle(e.target.value)} placeholder="Expense Title (e.g. Milk & Vegetables) *" className="input-dark" />
            <div className="grid grid-cols-2 gap-3">
              <input required type="number" step="0.01" min="1" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} placeholder="Amount (INR) *" className="input-dark" />
              <input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} className="input-dark" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <select value={expCatId} onChange={(e) => setExpCatId(e.target.value)} className="input-dark">
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <select value={expSection} onChange={(e) => setExpSection(e.target.value)} className="input-dark">
                <option value="cafe">Cafe</option>
                <option value="turf">Turf</option>
                <option value="rc">RC Racing</option>
                <option value="events">Events</option>
                <option value="other">Other</option>
              </select>
              <select value={expMethod} onChange={(e) => setExpMethod(e.target.value)} className="input-dark">
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="bank_transfer">Bank Transfer</option>
              </select>
            </div>
            <input value={expVendor} onChange={(e) => setExpVendor(e.target.value)} placeholder="Vendor / Recipient (optional)" className="input-dark" />
            <textarea value={expDesc} onChange={(e) => setExpDesc(e.target.value)} placeholder="Description / notes" className="input-dark" rows={2} />
            <div>
              <label className="text-cream-300">Receipt Image / PDF (optional)</label>
              <input
                type="file"
                accept="image/*,application/pdf"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const up = await api.upload(f, 'receipt');
                  setExpReceiptUrl(up.file.public_url);
                }}
                className="mt-1 block text-xs"
              />
              {expReceiptUrl && <div className="text-emerald-300 mt-1">Uploaded: {expReceiptUrl}</div>}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setExpOpen(false)} className="btn-dark">Cancel</button>
              <button type="submit" className="btn-gold">Save Expense</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Bell,
  Check,
  CreditCard,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  ShoppingBag,
  X
} from 'lucide-react';
import { api, formatInr, formatIstTime } from '../../lib/api';

function playAlertBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {
    // ignore audio autoplay restriction
  }
}

export default function PosPage() {
  const [overview, setOverview] = useState<any>(null);
  const [menu, setMenu] = useState<any>(null);
  const [orderFilter, setOrderFilter] = useState<'all' | 'qr' | 'pos' | 'takeaway' | 'submitted'>('all');
  const [newAlert, setNewAlert] = useState<string | null>(null);

  // Selected session for billing / payments
  const [activeBill, setActiveBill] = useState<any>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'upi' | 'card' | 'online_gateway' | 'bank_transfer'>('upi');
  const [payRef, setPayRef] = useState('');
  const [sessionDiscount, setSessionDiscount] = useState('0');

  // Manual Order Modal
  const [manualOpen, setManualOpen] = useState(false);
  const [manualType, setManualType] = useState<'dine_in' | 'takeaway'>('dine_in');
  const [manualTableId, setManualTableId] = useState('');
  const [manualCustomerName, setManualCustomerName] = useState('');
  const [manualCustomerPhone, setManualCustomerPhone] = useState('');
  const [manualCart, setManualCart] = useState<Array<{ item: any; quantity: number }>>([]);

  // Table transfer modal
  const [transferFrom, setTransferFrom] = useState('');
  const [transferTo, setTransferTo] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [ov, mn] = await Promise.all([api.get<any>('/api/pos/overview'), api.get<any>('/api/public/menu')]);
    setOverview(ov);
    setMenu(mn);
    if (!manualTableId && ov.tables?.length > 0) setManualTableId(ov.tables[0].id);
  }, [manualTableId]);

  useEffect(() => {
    loadData();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws?channel=staff`);
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.type === 'order.created' || data.type === 'cancellation.requested' || data.type === 'bill.requested') {
          playAlertBeep();
          setNewAlert(
            data.type === 'order.created'
              ? `New ${data.payload.orderSource.toUpperCase()} order ${data.payload.orderNumber}`
              : data.type === 'cancellation.requested'
                ? `Cancellation requested for ${data.payload.itemName}`
                : `Bill requested for Table ${data.payload.tableNumber}`
          );
        }
        loadData();
      } catch {
        // ignore
      }
    };
    const timer = setInterval(loadData, 15000);
    return () => {
      ws.close();
      clearInterval(timer);
    };
  }, [loadData]);

  const openSessionBill = async (sessionId: string) => {
    const bill = await api.get<any>(`/api/pos/sessions/${sessionId}/bill`);
    setActiveBill(bill);
    setPayAmount(String(bill.summary.outstandingAmount || 0));
  };

  const handleFinalizeBill = async () => {
    if (!activeBill) return;
    await api.post(`/api/pos/sessions/${activeBill.session.id}/finalize`, {
      discountAmount: Number(sessionDiscount) || 0
    });
    await openSessionBill(activeBill.session.id);
    await loadData();
    setMsg('Tax invoice finalized.');
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBill) return;
    await api.post(`/api/pos/sessions/${activeBill.session.id}/pay`, {
      amount: Number(payAmount),
      paymentMethod: payMethod,
      referenceNumber: payRef || undefined,
      closeSessionAfterFullPay: true
    });
    setPayRef('');
    await openSessionBill(activeBill.session.id);
    await loadData();
    setMsg('Payment recorded and synced to financial ledger.');
  };

  const handleReviewCancel = async (reqId: string, decision: 'approved' | 'rejected') => {
    const note = window.prompt(`Enter ${decision} reason:`, decision === 'approved' ? 'Approved by counter' : 'Already prepared');
    if (!note) return;
    await api.post(`/api/pos/cancellations/${reqId}/review`, { decision, reviewNote: note });
    await loadData();
  };

  const handleSubmitManualOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (manualCart.length === 0) return;
    const res = await api.post<any>('/api/pos/orders', {
      orderType: manualType,
      tableId: manualType === 'dine_in' ? manualTableId : null,
      customerName: manualCustomerName || undefined,
      customerPhone: manualCustomerPhone || undefined,
      items: manualCart.map((c) => ({ menuItemId: c.item.id, quantity: c.quantity }))
    });
    setManualCart([]);
    setManualOpen(false);
    await loadData();
    await openSessionBill(res.order.dining_session_id);
  };

  const filteredOrders = (overview?.orders || []).filter((o: any) => {
    if (orderFilter === 'qr') return o.order_source === 'qr';
    if (orderFilter === 'pos') return o.order_source === 'pos';
    if (orderFilter === 'takeaway') return o.order_type === 'takeaway';
    if (orderFilter === 'submitted') return o.status === 'submitted';
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold text-cream-50">Counter POS & Live Tables</h1>
          <p className="text-xs text-cream-300/70">Manage QR orders, manual dine-in/takeaway orders, table transfers, and billing</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button onClick={() => setManualOpen(true)} className="btn-gold !py-2 text-xs">
            <Plus className="h-4 w-4" /> New Counter / Takeaway Order
          </button>
          <button onClick={loadData} className="btn-dark !py-2 text-xs">
            <RefreshCw className="h-4 w-4" /> Refresh
          </button>
        </div>
      </div>

      {newAlert && (
        <div className="rounded-xl border border-gold-500/50 bg-gold-500/15 p-3 text-xs text-gold-200 flex items-center justify-between">
          <span className="flex items-center gap-2 font-semibold">
            <Bell className="h-4 w-4 text-gold-400" /> {newAlert}
          </span>
          <button onClick={() => setNewAlert(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {msg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200 flex justify-between">
          <span>{msg}</span>
          <button onClick={() => setMsg(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Pending Cancellation Requests */}
      {overview?.pendingCancellationRequests?.length > 0 && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2.5">
          <div className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-2">
            <AlertCircle className="h-4 w-4" /> Pending Item Cancellation Requests
          </div>
          {overview.pendingCancellationRequests.map((cr: any) => (
            <div key={cr.id} className="flex flex-wrap items-center justify-between gap-2 bg-obsidian/70 rounded-xl p-3 text-xs">
              <div>
                <strong>Table {cr.table_number}</strong> • {cr.order_number} — {cr.quantity}× {cr.item_name_snapshot}
                <div className="text-cream-300/75">Reason: "{cr.reason}" ({cr.requested_by_customer})</div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => handleReviewCancel(cr.id, 'approved')}
                  className="rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 text-emerald-200"
                >
                  Approve Cancel
                </button>
                <button
                  onClick={() => handleReviewCancel(cr.id, 'rejected')}
                  className="rounded-lg bg-red-500/20 border border-red-500/40 px-3 py-1.5 text-red-200"
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Visual Table Grid */}
      <div className="surface-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold text-cream-50">Cafe Tables Overview</h2>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <ArrowLeftRight className="h-3.5 w-3.5 text-gold-400" />
            <select
              value={transferFrom}
              onChange={(e) => setTransferFrom(e.target.value)}
              className="input-dark !w-auto !py-1.5 !text-xs"
            >
              <option value="">Transfer From...</option>
              {(overview?.tables || [])
                .filter((t: any) => t.active_session_id)
                .map((t: any) => (
                  <option key={t.id} value={t.id}>
                    {t.table_number}
                  </option>
                ))}
            </select>
            <span>→</span>
            <select
              value={transferTo}
              onChange={(e) => setTransferTo(e.target.value)}
              className="input-dark !w-auto !py-1.5 !text-xs"
            >
              <option value="">To Table...</option>
              {(overview?.tables || []).map((t: any) => (
                <option key={t.id} value={t.id}>
                  {t.table_number} ({t.status})
                </option>
              ))}
            </select>
            <button
              disabled={!transferFrom || !transferTo}
              onClick={async () => {
                await api.post('/api/pos/tables/transfer', { fromTableId: transferFrom, toTableId: transferTo });
                setTransferFrom('');
                setTransferTo('');
                await loadData();
                setMsg('Table session transferred/merged without losing order history.');
              }}
              className="btn-outline-gold !py-1.5 !px-3 text-xs"
            >
              Transfer / Merge
            </button>
          </div>
        </div>

        <div className="grid gap-3 grid-cols-2 sm:grid-cols-4 lg:grid-cols-8">
          {(overview?.tables || []).map((t: any) => {
            const occupied = Boolean(t.active_session_id);
            return (
              <div
                key={t.id}
                onClick={() => (occupied ? openSessionBill(t.active_session_id) : undefined)}
                className={`rounded-xl border p-3 text-xs transition ${
                  occupied
                    ? 'border-gold-500/50 bg-gold-500/10 cursor-pointer hover:bg-gold-500/20'
                    : 'border-white/10 bg-obsidian/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-cream-50">{t.table_number}</span>
                  <span className="text-[10px] uppercase text-gold-400">{t.status.replace('_', ' ')}</span>
                </div>
                <div className="text-[11px] text-cream-300/60 mt-0.5">{t.area}</div>
                {occupied ? (
                  <div className="mt-2 text-[11px] font-semibold text-emerald-300">Open Bill →</div>
                ) : (
                  <button
                    onClick={async (e) => {
                      e.stopPropagation();
                      const r = await api.post<any>(`/api/pos/tables/${t.id}/open-session`);
                      await loadData();
                      await openSessionBill(r.session.id);
                    }}
                    className="mt-2 text-[11px] text-gold-400 hover:underline"
                  >
                    + Open Session
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Orders Inbox + Selected Bill Panel */}
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3 surface-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-cream-50">Recent Orders</h2>
            <div className="flex gap-1.5 text-xs">
              {(['all', 'submitted', 'qr', 'pos', 'takeaway'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setOrderFilter(f)}
                  className={`rounded-lg px-2.5 py-1 capitalize ${
                    orderFilter === f ? 'bg-gold-500 text-obsidian font-semibold' : 'bg-obsidian text-cream-300'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
            {filteredOrders.map((ord: any) => (
              <div key={ord.id} className="rounded-xl border border-white/10 bg-obsidian/70 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-bold text-gold-400">{ord.order_number}</span>{' '}
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase">{ord.order_source}</span>{' '}
                    <span className="text-cream-300">
                      {ord.table_number ? `Table ${ord.table_number}` : 'Takeaway'} • Round {ord.round_number}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-cream-300/70">{formatIstTime(ord.created_at)}</span>
                    <button
                      onClick={() => openSessionBill(ord.dining_session_id)}
                      className="text-gold-400 hover:underline font-semibold"
                    >
                      Bill / Pay
                    </button>
                  </div>
                </div>
                <div className="space-y-1">
                  {ord.items?.map((it: any) => (
                    <div key={it.id} className="flex items-center justify-between text-cream-200">
                      <span>
                        {it.quantity}× {it.item_name_snapshot}{' '}
                        <span className="text-[10px] text-cream-300/60">({it.station_name || 'Kitchen'})</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="uppercase text-[10px] rounded bg-white/10 px-2 py-0.5">{it.status}</span>
                        {it.status === 'submitted' && (
                          <button
                            onClick={async () => {
                              await api.patch(`/api/pos/kds/items/${it.id}/status`, { status: 'accepted' });
                              await loadData();
                            }}
                            className="text-[10px] text-emerald-400 hover:underline"
                          >
                            Accept
                          </button>
                        )}
                        {it.status === 'ready' && (
                          <button
                            onClick={async () => {
                              await api.patch(`/api/pos/kds/items/${it.id}/status`, { status: 'served' });
                              await loadData();
                            }}
                            className="text-[10px] text-gold-400 hover:underline"
                          >
                            Mark Served
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Active Session Bill & Payment Panel */}
        <div className="lg:col-span-2 surface-card-gold p-5 space-y-4 h-fit">
          <h2 className="font-display text-2xl font-bold text-cream-50 flex items-center gap-2">
            <Receipt className="h-5 w-5 text-gold-400" /> Session Billing & Checkout
          </h2>
          {!activeBill ? (
            <div className="text-xs text-cream-300/70">
              Select an occupied table or click "Bill / Pay" on any order to view the running bill, finalize the tax invoice, and collect payment.
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="flex justify-between items-center border-b border-white/10 pb-2">
                <div>
                  <div className="font-bold text-gold-400">
                    {activeBill.session.table_number
                      ? `Table ${activeBill.session.table_number}`
                      : 'Takeaway Session'}{' '}
                    • {activeBill.session.session_code}
                  </div>
                  <div className="text-cream-300/70 uppercase text-[10px]">Status: {activeBill.session.status}</div>
                </div>
                {activeBill.invoice && (
                  <button
                    onClick={() =>
                      api.downloadFile(
                        `/api/finance/invoices/${activeBill.invoice.id}/pdf`,
                        `${activeBill.invoice.invoice_number}.pdf`
                      )
                    }
                    className="btn-dark !py-1.5 !px-2.5 text-[11px]"
                  >
                    <Printer className="h-3.5 w-3.5" /> Invoice PDF
                  </button>
                )}
              </div>

              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {activeBill.items
                  .filter((i: any) => i.status !== 'cancelled')
                  .map((i: any) => (
                    <div key={i.id} className="flex justify-between">
                      <span>
                        {i.quantity}× {i.item_name_snapshot}
                      </span>
                      <span>{formatInr(i.line_total)}</span>
                    </div>
                  ))}
              </div>

              <div className="rounded-xl bg-obsidian/70 p-3 space-y-1 border border-white/10">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{formatInr(activeBill.summary.subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Tax ({activeBill.summary.taxRatePercent}%)</span>
                  <span>{formatInr(activeBill.summary.taxAmount)}</span>
                </div>
                <div className="flex justify-between font-bold text-sm text-gold-400 pt-1 border-t border-white/10">
                  <span>Grand Total</span>
                  <span>{formatInr(activeBill.summary.grandTotal)}</span>
                </div>
                <div className="flex justify-between text-emerald-300">
                  <span>Paid</span>
                  <span>{formatInr(activeBill.summary.paidAmount)}</span>
                </div>
                <div className="flex justify-between font-bold text-cream-50">
                  <span>Outstanding</span>
                  <span>{formatInr(activeBill.summary.outstandingAmount)}</span>
                </div>
              </div>

              {!activeBill.invoice && activeBill.items?.length > 0 && (
                <div className="space-y-2 border-t border-white/10 pt-3">
                  <div className="flex items-center gap-2">
                    <span className="text-cream-300">Extra Discount (₹):</span>
                    <input
                      type="number"
                      min={0}
                      value={sessionDiscount}
                      onChange={(e) => setSessionDiscount(e.target.value)}
                      className="input-dark !w-24 !py-1"
                    />
                  </div>
                  <button onClick={handleFinalizeBill} className="btn-outline-gold w-full">
                    <Check className="h-4 w-4" /> Finalize Official Tax Invoice
                  </button>
                </div>
              )}

              {activeBill.summary.outstandingAmount > 0 && (
                <form onSubmit={handleRecordPayment} className="space-y-2.5 border-t border-white/10 pt-3">
                  <div className="font-semibold text-cream-50 flex items-center gap-1.5">
                    <CreditCard className="h-4 w-4 text-gold-400" /> Record Payment
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={payMethod}
                      onChange={(e) => setPayMethod(e.target.value as any)}
                      className="input-dark !py-2"
                    >
                      <option value="upi">UPI</option>
                      <option value="cash">Cash</option>
                      <option value="card">Card</option>
                      <option value="bank_transfer">Bank Transfer</option>
                    </select>
                    <input
                      required
                      type="number"
                      step="0.01"
                      min="1"
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="input-dark !py-2"
                    />
                  </div>
                  <input
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="UPI / Card ref # (optional)"
                    className="input-dark !py-2"
                  />
                  <button type="submit" className="btn-gold w-full">
                    Capture Payment
                  </button>
                </form>
              )}

              {activeBill.session.status !== 'closed' && (
                <button
                  onClick={async () => {
                    await api.post(`/api/pos/sessions/${activeBill.session.id}/close`);
                    setActiveBill(null);
                    await loadData();
                  }}
                  className="btn-dark w-full text-xs"
                >
                  Close Table Session
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Manual Order Modal */}
      {manualOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitManualOrder}
            className="w-full max-w-3xl surface-card p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="font-display text-2xl font-bold text-cream-50 flex items-center gap-2">
                <ShoppingBag className="h-5 w-5 text-gold-400" /> Create Counter / Takeaway Order
              </h3>
              <button type="button" onClick={() => setManualOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-4 text-xs">
              <select
                value={manualType}
                onChange={(e) => setManualType(e.target.value as any)}
                className="input-dark"
              >
                <option value="dine_in">Dine-In</option>
                <option value="takeaway">Takeaway</option>
              </select>
              {manualType === 'dine_in' && (
                <select value={manualTableId} onChange={(e) => setManualTableId(e.target.value)} className="input-dark">
                  {(overview?.tables || []).map((t: any) => (
                    <option key={t.id} value={t.id}>
                      {t.table_number} ({t.name})
                    </option>
                  ))}
                </select>
              )}
              <input
                value={manualCustomerName}
                onChange={(e) => setManualCustomerName(e.target.value)}
                placeholder="Customer Name (opt)"
                className="input-dark"
              />
              <input
                value={manualCustomerPhone}
                onChange={(e) => setManualCustomerPhone(e.target.value)}
                placeholder="Mobile (opt)"
                className="input-dark"
              />
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 max-h-64 overflow-y-auto border border-white/10 rounded-xl p-3">
                <div className="text-xs font-semibold text-gold-400">Verified Menu Items</div>
                {(menu?.items || []).map((it: any) => (
                  <div key={it.id} className="flex items-center justify-between text-xs border-b border-white/5 pb-1.5">
                    <span>
                      {it.name} ({formatInr(it.base_price)})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setManualCart((prev) => {
                          const found = prev.find((p) => p.item.id === it.id);
                          if (found) return prev.map((p) => (p.item.id === it.id ? { ...p, quantity: p.quantity + 1 } : p));
                          return [...prev, { item: it, quantity: 1 }];
                        })
                      }
                      className="rounded bg-gold-500/20 text-gold-300 px-2 py-0.5"
                    >
                      + Add
                    </button>
                  </div>
                ))}
              </div>
              <div className="space-y-2 border border-white/10 rounded-xl p-3">
                <div className="text-xs font-semibold text-gold-400">Selected Items</div>
                {manualCart.length === 0 ? (
                  <div className="text-xs text-cream-300/60">No items added yet.</div>
                ) : (
                  manualCart.map((c) => (
                    <div key={c.item.id} className="flex justify-between text-xs">
                      <span>
                        {c.quantity}× {c.item.name}
                      </span>
                      <span>{formatInr(c.item.base_price * c.quantity)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setManualOpen(false)} className="btn-dark text-xs">
                Cancel
              </button>
              <button type="submit" disabled={manualCart.length === 0} className="btn-gold text-xs">
                Submit Order to Kitchen & Counter
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Coffee,
  Minus,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  Users,
  X
} from 'lucide-react';
import { api, formatInr, formatIstTime } from '../../lib/api';
import { INSTAGRAM_HANDLE, INSTAGRAM_URL } from '../../components/BrandUI';

interface CartEntry {
  cartId: string;
  menuItem: any;
  variant: any | null;
  addons: any[];
  quantity: number;
  prepNotes: string;
}

const STATUS_BADGE: Record<string, string> = {
  submitted: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  accepted: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
  preparing: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  ready: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  served: 'bg-teal-500/20 text-teal-300 border-teal-500/30',
  cancellation_requested: 'bg-orange-500/20 text-orange-300 border-orange-500/30',
  cancelled: 'bg-red-500/20 text-red-300 border-red-500/30'
};

const STATUS_LABEL: Record<string, string> = {
  submitted: 'Order Received',
  accepted: 'Accepted',
  preparing: 'Preparing',
  ready: 'Ready',
  served: 'Served',
  cancellation_requested: 'Cancellation Requested',
  cancelled: 'Cancelled'
};

export default function QrOrderPage() {
  const { token = '' } = useParams();
  const [tableData, setTableData] = useState<any>(null);
  const [menuData, setMenuData] = useState<{ categories: any[]; items: any[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [tab, setTab] = useState<'menu' | 'orders' | 'bill'>('menu');
  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState('all');

  const [cart, setCart] = useState<CartEntry[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [customizingItem, setCustomizingItem] = useState<any>(null);
  const [selVariant, setSelVariant] = useState<any>(null);
  const [selAddons, setSelAddons] = useState<any[]>([]);
  const [prepNotes, setPrepNotes] = useState('');

  const [estimate, setEstimate] = useState<any>(null);
  const [customerName, setCustomerName] = useState(() => sessionStorage.getItem('tor_qr_name') || '');
  const [customerPhone, setCustomerPhone] = useState(() => sessionStorage.getItem('tor_qr_phone') || '');
  const [customerEmail, setCustomerEmail] = useState(() => sessionStorage.getItem('tor_qr_email') || '');
  const [orderNotes, setOrderNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Cancellation request modal
  const [cancelModalItem, setCancelModalItem] = useState<any>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Split bill calculator
  const [splitMode, setSplitMode] = useState<'equal' | 'selected_items' | 'by_customer'>('equal');
  const [splitPeople, setSplitPeople] = useState(2);
  const [splitSelectedIds, setSplitSelectedIds] = useState<string[]>([]);
  const [splitResult, setSplitResult] = useState<any>(null);

  // Feedback
  const [fbRating, setFbRating] = useState(5);
  const [fbComment, setFbComment] = useState('');
  const [fbSubmitted, setFbSubmitted] = useState(false);

  const idempotencyRef = useRef<string>('');

  const loadAll = useCallback(
    async (recordScan = false) => {
      try {
        const [tbl, menu] = await Promise.all([
          api.get<any>(`/api/qr/table/${encodeURIComponent(token)}${recordScan ? '?scan=1' : ''}`),
          api.get<any>('/api/public/menu')
        ]);
        setTableData(tbl);
        setMenuData(menu);
        setError(null);
      } catch (e: any) {
        setError(e.message || 'Unable to load table QR session.');
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    loadAll(true);
  }, [loadAll]);

  // Realtime WebSocket + fallback polling every 12s
  useEffect(() => {
    if (!tableData?.table?.id) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws?channel=table&tableId=${tableData.table.id}`);
    ws.onmessage = () => {
      loadAll(false);
    };
    const timer = setInterval(() => loadAll(false), 12000);
    return () => {
      ws.close();
      clearInterval(timer);
    };
  }, [tableData?.table?.id, loadAll]);

  // Recalculate pre-submission estimate from backend whenever cart changes
  useEffect(() => {
    if (cart.length === 0) {
      setEstimate(null);
      return;
    }
    const payload = {
      items: cart.map((c) => ({
        menuItemId: c.menuItem.id,
        variantId: c.variant?.id || null,
        addonIds: c.addons.map((a) => a.id),
        quantity: c.quantity,
        prepNotes: c.prepNotes || null,
        expectedUnitPrice:
          Number(c.menuItem.base_price) +
          Number(c.variant?.price_delta || 0) +
          c.addons.reduce((s, a) => s + Number(a.price), 0)
      }))
    };
    api.post(`/api/qr/table/${encodeURIComponent(token)}/estimate`, payload).then(setEstimate).catch(() => undefined);
  }, [cart, token]);

  const filteredItems = useMemo(() => {
    if (!menuData) return [];
    return menuData.items.filter((it) => {
      if (selectedCat !== 'all' && it.category_id !== selectedCat) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return it.name.toLowerCase().includes(q) || (it.description || '').toLowerCase().includes(q);
      }
      return true;
    });
  }, [menuData, selectedCat, search]);

  const getCartQuantityForItem = (menuItemId: string) =>
    cart.filter((c) => c.menuItem.id === menuItemId).reduce((s, c) => s + c.quantity, 0);

  const openAddItem = (item: any) => {
    if (item.variants?.length > 0 || item.addons?.length > 0) {
      setCustomizingItem(item);
      setSelVariant(item.variants?.[0] || null);
      setSelAddons([]);
      setPrepNotes('');
    } else {
      addToCart(item, null, [], '');
    }
  };

  const quickDecrementItem = (menuItemId: string) => {
    const entry = cart.find((c) => c.menuItem.id === menuItemId && !c.variant && c.addons.length === 0);
    if (entry) updateCartQty(entry.cartId, -1);
  };

  const addToCart = (item: any, variant: any | null, addons: any[], notes: string) => {
    idempotencyRef.current = `qr_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    setCart((prev) => {
      const key = `${item.id}_${variant?.id || ''}_${addons.map((a) => a.id).sort().join(',')}_${notes}`;
      const existing = prev.find((c) => c.cartId === key);
      if (existing) {
        return prev.map((c) => (c.cartId === key ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [...prev, { cartId: key, menuItem: item, variant, addons, quantity: 1, prepNotes: notes }];
    });
    setCustomizingItem(null);
  };

  const updateCartQty = (cartId: string, delta: number) => {
    idempotencyRef.current = `qr_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    setCart((prev) =>
      prev
        .map((c) => (c.cartId === cartId ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    if (!customerName.trim() || customerPhone.trim().length < 8) {
      setActionMsg({ type: 'err', text: 'Please enter your name and valid mobile number.' });
      return;
    }
    sessionStorage.setItem('tor_qr_name', customerName.trim());
    sessionStorage.setItem('tor_qr_phone', customerPhone.trim());
    if (customerEmail.trim()) sessionStorage.setItem('tor_qr_email', customerEmail.trim());

    setSubmitting(true);
    setActionMsg(null);
    try {
      const key = idempotencyRef.current || `qr_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      idempotencyRef.current = key;
      const res = await api.post<any>(`/api/qr/table/${encodeURIComponent(token)}/orders`, {
        diningSessionId: tableData?.session?.id,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerEmail: customerEmail.trim() || undefined,
        notes: orderNotes.trim() || undefined,
        idempotencyKey: key,
        items: cart.map((c) => ({
          menuItemId: c.menuItem.id,
          variantId: c.variant?.id || null,
          addonIds: c.addons.map((a) => a.id),
          quantity: c.quantity,
          prepNotes: c.prepNotes || null
        }))
      });
      setCart([]);
      setOrderNotes('');
      setCartOpen(false);
      setTab('orders');
      setActionMsg({
        type: 'ok',
        text: `Order ${res.order.order_number} (Round ${res.order.round_number}) sent to the counter & kitchen!`
      });
      await loadAll(false);
    } catch (e: any) {
      setActionMsg({ type: 'err', text: e.message || 'Could not submit order.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDirectCancel = async (item: any) => {
    setActionMsg(null);
    try {
      const res = await api.post<any>(`/api/qr/table/${encodeURIComponent(token)}/items/${item.id}/cancel`, {
        customerName: customerName || 'Guest'
      });
      setActionMsg({ type: 'ok', text: res.message });
      await loadAll(false);
    } catch (e: any) {
      if (e.code === 'REQUIRES_STAFF_APPROVAL' || e.code === 'PREPARING_CANNOT_CANCEL') {
        setActionMsg({ type: 'err', text: e.message });
        setCancelModalItem(item);
        setCancelReason('');
      } else {
        setActionMsg({ type: 'err', text: e.message });
      }
    }
  };

  const submitCancellationRequest = async () => {
    if (!cancelModalItem || !cancelReason.trim()) return;
    try {
      await api.post(`/api/qr/table/${encodeURIComponent(token)}/items/${cancelModalItem.id}/cancel-request`, {
        reason: cancelReason.trim(),
        customerName: customerName || 'Table Guest'
      });
      setCancelModalItem(null);
      setActionMsg({ type: 'ok', text: 'Cancellation request sent to counter staff for review.' });
      await loadAll(false);
    } catch (e: any) {
      setActionMsg({ type: 'err', text: e.message });
    }
  };

  const handleRequestBill = async () => {
    try {
      const res = await api.post<any>(`/api/qr/table/${encodeURIComponent(token)}/request-bill`);
      setActionMsg({ type: 'ok', text: res.message });
      await loadAll(false);
    } catch (e: any) {
      setActionMsg({ type: 'err', text: e.message });
    }
  };

  const runSplitBill = async () => {
    try {
      const res = await api.post(`/api/qr/table/${encodeURIComponent(token)}/split-bill`, {
        mode: splitMode,
        peopleCount: splitPeople,
        selectedItemIds: splitSelectedIds
      });
      setSplitResult(res);
    } catch (e: any) {
      setActionMsg({ type: 'err', text: e.message });
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-obsidian flex items-center justify-center p-6 text-cream-200">
        Loading Taste of Rebellions table menu...
      </div>
    );
  }

  if (error || !tableData) {
    return (
      <div className="min-h-screen bg-obsidian flex items-center justify-center p-6">
        <div className="surface-card p-6 max-w-md text-center">
          <AlertCircle className="h-10 w-10 text-red-400 mx-auto mb-3" />
          <h1 className="font-display text-2xl font-bold text-cream-50">Table QR Unavailable</h1>
          <p className="mt-2 text-sm text-cream-300/80">{error || 'Invalid table QR code.'}</p>
        </div>
      </div>
    );
  }

  const totalCartItems = cart.reduce((s, c) => s + c.quantity, 0);
  const sessionFinalized = tableData.session?.status === 'finalized' || tableData.session?.status === 'closed';

  return (
    <div className="min-h-screen bg-obsidian text-cream-100 pb-28">
      {/* Premium Brand & Table Identity Header */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-obsidian/95 backdrop-blur-md">
        <div className="mx-auto max-w-3xl px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <div className="font-display text-lg sm:text-xl font-bold text-cream-50 tracking-wide">
              TASTE OF REBELLION&apos;S <span className="font-script text-lg text-copper-400 lowercase font-normal">premium!</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-cream-200 mt-0.5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-turf-500/15 border border-turf-400/40 px-2.5 py-0.5 font-semibold text-turf-400">
                <span className="h-1.5 w-1.5 rounded-full bg-turf-400" />
                Table {tableData.table.tableNumber}
              </span>
              <span className="text-cream-300">{tableData.table.area}</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => loadAll(false)}
              className="rounded-xl border border-white/15 bg-charcoal p-2 text-cream-200 hover:bg-white/5"
              aria-label="Refresh status"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Locked Table Verification Strip */}
        <div className="mx-auto max-w-3xl px-4 pb-2">
          <div className="rounded-xl bg-charcoal/90 border border-white/10 px-3 py-1.5 text-[11px] text-cream-200 flex items-center justify-between">
            <span>Ordering for <strong className="text-cream-50">Table {tableData.table.tableNumber}</strong> (Verified via QR)</span>
            <span className="text-copper-400 font-medium">No app needed</span>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto max-w-3xl px-4 pb-2 grid grid-cols-3 gap-2">
          {[
            { id: 'menu', label: 'Menu', icon: Coffee },
            { id: 'orders', label: `Orders (${tableData.orders?.length || 0})`, icon: Clock },
            { id: 'bill', label: `Bill (${formatInr(tableData.summary?.grandTotal || 0)})`, icon: Receipt }
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id as any)}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
                  tab === t.id
                    ? 'bg-gold-500 text-obsidian'
                    : 'bg-charcoal text-cream-200 border border-white/10'
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            );
          })}
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-4 pt-4">
        {actionMsg && (
          <div
            className={`mb-4 rounded-xl border p-3.5 text-xs flex items-start justify-between gap-2 ${
              actionMsg.type === 'ok'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                : 'border-red-500/40 bg-red-500/10 text-red-200'
            }`}
          >
            <span>{actionMsg.text}</span>
            <button onClick={() => setActionMsg(null)}>
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {sessionFinalized && (
          <div className="mb-4 rounded-xl border border-gold-500/40 bg-gold-500/10 p-3.5 text-xs text-gold-200">
            This dining session bill has been finalized by staff. Further ordering requires staff to open a new session.
          </div>
        )}

        {/* MENU TAB */}
        {tab === 'menu' && (
          <div>
            <div className="sticky top-[106px] z-30 bg-obsidian/95 py-2.5 space-y-2.5 border-b border-white/10">
              <div className="relative">
                <Search className="h-4 w-4 text-cream-300/50 absolute left-3.5 top-3" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search burgers, fries, shakes, ice cream..."
                  className="input-dark pl-10"
                />
              </div>
              <div className="flex gap-2 overflow-x-auto no-scrollbar">
                <button
                  onClick={() => setSelectedCat('all')}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium ${
                    selectedCat === 'all' ? 'bg-gold-500 text-obsidian' : 'bg-charcoal border border-white/10 text-cream-200'
                  }`}
                >
                  All
                </button>
                {(menuData?.categories || []).map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setSelectedCat(c.id)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium ${
                      selectedCat === c.id
                        ? 'bg-gold-500 text-obsidian'
                        : 'bg-charcoal border border-white/10 text-cream-200'
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            </div>

            {filteredItems.length === 0 ? (
              <div className="mt-8 surface-card p-6 text-center text-sm text-cream-300/70">
                No verified menu items available right now.
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {filteredItems.map((item) => (
                  <div key={item.id} className="surface-card p-3.5 flex items-center gap-3.5">
                    <div className="h-20 w-20 shrink-0 rounded-xl bg-graphite overflow-hidden flex items-center justify-center">
                      {item.image_url ? (
                        <img src={item.image_url} alt={item.name} className="h-full w-full object-cover" />
                      ) : (
                        <Coffee className="h-6 w-6 text-gold-500/40" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[10px] uppercase tracking-wider text-gold-400">{item.category_name}</div>
                      <h3 className="font-semibold text-sm text-cream-50 truncate">{item.name}</h3>
                      {item.description && (
                        <p className="text-xs text-cream-300/70 line-clamp-2 mt-0.5">{item.description}</p>
                      )}
                      <div className="mt-2 flex items-center justify-between">
                        <span className="text-sm font-bold text-gold-300">{formatInr(item.base_price)}</span>
                        {getCartQuantityForItem(item.id) > 0 && !item.variants?.length && !item.addons?.length ? (
                          <div className="inline-flex items-center gap-2 rounded-xl border border-gold-400/40 bg-gold-500/15 px-2 py-1">
                            <button
                              type="button"
                              onClick={() => quickDecrementItem(item.id)}
                              className="p-0.5 text-cream-50 hover:text-gold-300"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="text-xs font-bold text-gold-300 min-w-[16px] text-center">
                              {getCartQuantityForItem(item.id)}
                            </span>
                            <button
                              type="button"
                              disabled={!item.is_available || sessionFinalized}
                              onClick={() => openAddItem(item)}
                              className="p-0.5 text-cream-50 hover:text-gold-300"
                              aria-label="Increase quantity"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            disabled={!item.is_available || sessionFinalized}
                            onClick={() => openAddItem(item)}
                            className="btn-gold !py-1.5 !px-3.5 text-xs"
                          >
                            {item.is_available ? (
                              <>
                                <Plus className="h-3.5 w-3.5" /> Add
                              </>
                            ) : (
                              'Unavailable'
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ORDERS TRACKING TAB */}
        {tab === 'orders' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold text-cream-50">Your Table Orders</h2>
              {!sessionFinalized && (
                <button onClick={() => setTab('menu')} className="btn-gold !py-2 !px-3.5 text-xs">
                  <Plus className="h-3.5 w-3.5" /> + ADD MORE ITEMS
                </button>
              )}
            </div>

            {tableData.orders?.length === 0 ? (
              <div className="surface-card p-6 text-center text-sm text-cream-300/70">
                No orders placed yet for Table {tableData.table.tableNumber}.
              </div>
            ) : (
              tableData.orders.map((ord: any) => {
                const roundItems = (tableData.items || []).filter((i: any) => i.order_id === ord.id);
                return (
                  <div key={ord.id} className="surface-card p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                      <div>
                        <div className="text-xs font-bold text-gold-400">
                          Round {ord.round_number} • {ord.order_number}
                        </div>
                        <div className="text-[11px] text-cream-300/70">
                          {ord.customer_name || 'Guest'} • {formatIstTime(ord.created_at)}
                        </div>
                      </div>
                      <span className="text-sm font-bold text-cream-50">{formatInr(ord.grand_total)}</span>
                    </div>

                    <div className="space-y-2.5">
                      {roundItems.map((it: any) => (
                        <div key={it.id} className="flex items-start justify-between gap-3 text-xs">
                          <div>
                            <div className="font-medium text-cream-100">
                              {it.quantity}× {it.item_name_snapshot}
                              {it.variant_name_snapshot ? ` (${it.variant_name_snapshot})` : ''}
                            </div>
                            {it.addons?.length > 0 && (
                              <div className="text-[11px] text-cream-300/60">
                                + {it.addons.map((a: any) => a.addon_name_snapshot).join(', ')}
                              </div>
                            )}
                            <span
                              className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                STATUS_BADGE[it.status] || 'bg-white/10 text-cream-200'
                              }`}
                            >
                              {STATUS_LABEL[it.status] || it.status}
                            </span>
                          </div>
                          <div className="text-right shrink-0 space-y-1">
                            <div className="font-semibold text-cream-100">{formatInr(it.line_total)}</div>
                            {it.status !== 'cancelled' &&
                              it.status !== 'ready' &&
                              it.status !== 'served' &&
                              it.status !== 'cancellation_requested' && (
                                <div className="flex gap-1.5 justify-end">
                                  {it.status === 'submitted' && (
                                    <button
                                      onClick={() => handleDirectCancel(it)}
                                      className="text-[10px] text-red-400 hover:underline"
                                    >
                                      Cancel
                                    </button>
                                  )}
                                  {it.status !== 'submitted' && (
                                    <button
                                      onClick={() => handleDirectCancel(it)}
                                      className="text-[10px] text-amber-300 hover:underline"
                                    >
                                      Request Cancel
                                    </button>
                                  )}
                                </div>
                              )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* RUNNING BILL TAB */}
        {tab === 'bill' && (
          <div className="space-y-5">
            <div className="surface-card-gold p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs uppercase tracking-wider text-gold-400">
                    {tableData.summary.isFinalizedInvoice ? 'Finalized Invoice' : 'Live Running Bill'}
                  </div>
                  <h2 className="font-display text-2xl font-bold text-cream-50">
                    Table {tableData.table.tableNumber} • {tableData.session.session_code}
                  </h2>
                </div>
                {!sessionFinalized && (
                  <button onClick={() => setTab('menu')} className="btn-outline-gold !py-1.5 !px-3 text-xs">
                    + ADD MORE ITEMS
                  </button>
                )}
              </div>

              <div className="space-y-2 border-y border-white/10 py-3 text-xs">
                {(tableData.items || [])
                  .filter((i: any) => i.status !== 'cancelled')
                  .map((it: any) => (
                    <div key={it.id} className="flex justify-between gap-2">
                      <span className="text-cream-200">
                        {it.quantity}× {it.item_name_snapshot}
                        {it.variant_name_snapshot ? ` (${it.variant_name_snapshot})` : ''}
                      </span>
                      <span className="font-medium text-cream-100">{formatInr(it.line_total)}</span>
                    </div>
                  ))}
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-cream-300">
                  <span>Subtotal</span>
                  <span>{formatInr(tableData.summary.subtotal)}</span>
                </div>
                {tableData.summary.discounts > 0 && (
                  <div className="flex justify-between text-emerald-400">
                    <span>Discounts</span>
                    <span>-{formatInr(tableData.summary.discounts)}</span>
                  </div>
                )}
                {tableData.summary.taxAmount > 0 && (
                  <div className="flex justify-between text-cream-300">
                    <span>
                      {tableData.summary.taxLabel} ({tableData.summary.taxRatePercent}%)
                    </span>
                    <span>{formatInr(tableData.summary.taxAmount)}</span>
                  </div>
                )}
                {tableData.summary.serviceChargeAmount > 0 && (
                  <div className="flex justify-between text-cream-300">
                    <span>Service Charge ({tableData.summary.serviceChargePercent}%)</span>
                    <span>{formatInr(tableData.summary.serviceChargeAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-base font-bold text-gold-400 pt-2 border-t border-white/10">
                  <span>{tableData.summary.isFinalizedInvoice ? 'Invoice Total' : 'Estimated Running Total'}</span>
                  <span>{formatInr(tableData.summary.grandTotal)}</span>
                </div>
                <div className="flex justify-between text-emerald-300">
                  <span>Paid</span>
                  <span>{formatInr(tableData.summary.paidAmount)}</span>
                </div>
                <div className="flex justify-between text-sm font-semibold text-cream-50">
                  <span>Amount Due</span>
                  <span>{formatInr(tableData.summary.outstandingAmount)}</span>
                </div>
              </div>

              {!sessionFinalized && tableData.items?.length > 0 && (
                <button onClick={handleRequestBill} className="btn-gold w-full">
                  <Receipt className="h-4 w-4" /> Request Final Bill from Counter
                </button>
              )}
            </div>

            {/* Bill Split Helper */}
            {tableData.items?.length > 0 && (
              <div className="surface-card p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-cream-50">
                  <Users className="h-4 w-4 text-gold-400" /> Split Bill Calculator
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'equal', label: 'Equal Share' },
                    { id: 'by_customer', label: 'By Guest' },
                    { id: 'selected_items', label: 'By Items' }
                  ].map((m) => (
                    <button
                      key={m.id}
                      onClick={() => {
                        setSplitMode(m.id as any);
                        setSplitResult(null);
                      }}
                      className={`rounded-lg py-1.5 text-xs font-medium ${
                        splitMode === m.id ? 'bg-gold-500 text-obsidian' : 'bg-graphite text-cream-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                {splitMode === 'equal' && (
                  <div className="flex items-center gap-3 text-xs">
                    <span>People:</span>
                    <input
                      type="number"
                      min={2}
                      max={20}
                      value={splitPeople}
                      onChange={(e) => setSplitPeople(Number(e.target.value) || 2)}
                      className="input-dark !w-20 !py-1.5"
                    />
                  </div>
                )}
                {splitMode === 'selected_items' && (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto text-xs">
                    {tableData.items
                      .filter((i: any) => i.status !== 'cancelled')
                      .map((it: any) => (
                        <label key={it.id} className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={splitSelectedIds.includes(it.id)}
                            onChange={(e) =>
                              setSplitSelectedIds((prev) =>
                                e.target.checked ? [...prev, it.id] : prev.filter((x) => x !== it.id)
                              )
                            }
                          />
                          <span>
                            {it.quantity}× {it.item_name_snapshot} ({formatInr(it.line_total)})
                          </span>
                        </label>
                      ))}
                  </div>
                )}
                <button onClick={runSplitBill} className="btn-outline-gold w-full text-xs">
                  Calculate Split
                </button>
                {splitResult && (
                  <div className="rounded-xl bg-obsidian/70 p-3 text-xs space-y-1">
                    {splitResult.mode === 'equal' && (
                      <div>
                        Per Person ({splitResult.peopleCount} guests):{' '}
                        <strong className="text-gold-400">{formatInr(splitResult.perPersonAmount)}</strong>
                      </div>
                    )}
                    {splitResult.mode === 'selected_items' && (
                      <div>
                        Selected Share (incl. tax/discounts):{' '}
                        <strong className="text-gold-400">{formatInr(splitResult.estimatedShareWithTaxAndDiscounts)}</strong>
                      </div>
                    )}
                    {splitResult.mode === 'by_customer' &&
                      splitResult.shares?.map((s: any) => (
                        <div key={s.customerName} className="flex justify-between">
                          <span>{s.customerName}</span>
                          <strong className="text-gold-400">{formatInr(s.estimatedTotal)}</strong>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}

            {/* Quick Feedback */}
            <div className="surface-card p-4 space-y-3">
              <div className="text-sm font-semibold text-cream-50 flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-gold-400" /> Share Your Cafe Feedback
              </div>
              {fbSubmitted ? (
                <div className="text-xs text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" /> Thank you for your feedback!
                </div>
              ) : (
                <div className="space-y-2.5 text-xs">
                  <div className="flex gap-2">
                    {[1, 2, 3, 4, 5].map((r) => (
                      <button
                        key={r}
                        onClick={() => setFbRating(r)}
                        className={`rounded-lg px-3 py-1.5 border ${
                          fbRating >= r
                            ? 'bg-gold-500/20 border-gold-500 text-gold-300'
                            : 'border-white/15 text-cream-300'
                        }`}
                      >
                        {r}★
                      </button>
                    ))}
                  </div>
                  <textarea
                    value={fbComment}
                    onChange={(e) => setFbComment(e.target.value)}
                    placeholder="Tell us about your food and service..."
                    className="input-dark"
                    rows={2}
                  />
                  <button
                    onClick={async () => {
                      await api.post(`/api/qr/table/${encodeURIComponent(token)}/feedback`, {
                        customerName: customerName || 'Table Guest',
                        rating: fbRating,
                        comment: fbComment
                      });
                      setFbSubmitted(true);
                    }}
                    className="btn-dark text-xs"
                  >
                    Submit Feedback
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Menu Card Signature Footer */}
      <div className="mx-auto max-w-3xl px-4 py-6 text-center space-y-1">
        <div className="font-script text-2xl text-gold-400">Thank You! Visit Again</div>
        <div className="text-[11px] text-cream-300">
          Follow us on Instagram:{' '}
          <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer" className="text-gold-400 font-semibold hover:underline">
            {INSTAGRAM_HANDLE}
          </a>
        </div>
      </div>

      {/* Floating Cart Bar */}
      {totalCartItems > 0 && !cartOpen && (
        <div className="fixed bottom-4 inset-x-4 z-40 mx-auto max-w-3xl">
          <button
            onClick={() => setCartOpen(true)}
            className="w-full rounded-2xl bg-gold-500 px-5 py-3.5 text-obsidian shadow-2xl flex items-center justify-between font-semibold"
          >
            <span className="flex items-center gap-2 text-sm">
              <ShoppingBag className="h-4 w-4" />
              {totalCartItems} {totalCartItems === 1 ? 'item' : 'items'} in cart
            </span>
            <span className="flex items-center gap-1.5 text-sm">
              Est. {formatInr(estimate?.grandTotal || 0)} <ChevronRight className="h-4 w-4" />
            </span>
          </button>
        </div>
      )}

      {/* Item Customization Modal */}
      {customizingItem && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-charcoal border border-white/15 p-5 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-2xl font-bold text-cream-50">{customizingItem.name}</h3>
                <div className="text-sm text-gold-400 font-semibold">{formatInr(customizingItem.base_price)}</div>
              </div>
              <button onClick={() => setCustomizingItem(null)}>
                <X className="h-5 w-5" />
              </button>
            </div>

            {customizingItem.variants?.length > 0 && (
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-cream-300 mb-2">Choose Option</div>
                <div className="space-y-2">
                  {customizingItem.variants.map((v: any) => (
                    <label
                      key={v.id}
                      className="flex items-center justify-between rounded-xl border border-white/10 p-2.5 text-xs cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="radio"
                          checked={selVariant?.id === v.id}
                          onChange={() => setSelVariant(v)}
                        />
                        {v.name}
                      </span>
                      <span className="text-gold-400">
                        {Number(v.price_delta) >= 0 ? `+${formatInr(v.price_delta)}` : formatInr(v.price_delta)}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {customizingItem.addons?.length > 0 && (
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-cream-300 mb-2">Add-ons</div>
                <div className="space-y-2">
                  {customizingItem.addons.map((a: any) => (
                    <label
                      key={a.id}
                      className="flex items-center justify-between rounded-xl border border-white/10 p-2.5 text-xs cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selAddons.some((x) => x.id === a.id)}
                          onChange={(e) =>
                            setSelAddons((prev) =>
                              e.target.checked ? [...prev, a] : prev.filter((x) => x.id !== a.id)
                            )
                          }
                        />
                        {a.name}
                      </span>
                      <span className="text-gold-400">+{formatInr(a.price)}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="text-xs text-cream-300">Preparation Notes (optional)</label>
              <input
                value={prepNotes}
                onChange={(e) => setPrepNotes(e.target.value)}
                placeholder="e.g., Less spicy, no onion..."
                className="input-dark mt-1"
              />
            </div>

            <button
              onClick={() => addToCart(customizingItem, selVariant, selAddons, prepNotes)}
              className="btn-gold w-full"
            >
              Add to Cart
            </button>
          </div>
        </div>
      )}

      {/* Cart & Estimated Bill Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSubmitOrder}
            className="w-full max-w-lg rounded-t-2xl sm:rounded-2xl bg-charcoal border border-white/15 p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="font-display text-2xl font-bold text-cream-50">Your Cart & Estimated Bill</h3>
                <div className="text-xs text-gold-400">Table {tableData.table.tableNumber}</div>
              </div>
              <button type="button" onClick={() => setCartOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>

            {estimate?.hasPriceChanges && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                Some menu prices updated since you added items. Your estimated bill reflects current prices.
              </div>
            )}

            <div className="space-y-3">
              {cart.map((c) => {
                const unit =
                  Number(c.menuItem.base_price) +
                  Number(c.variant?.price_delta || 0) +
                  c.addons.reduce((s, a) => s + Number(a.price), 0);
                return (
                  <div key={c.cartId} className="flex items-center justify-between gap-2 text-xs border-b border-white/10 pb-2.5">
                    <div className="min-w-0">
                      <div className="font-semibold text-cream-100 truncate">{c.menuItem.name}</div>
                      {c.variant && <div className="text-cream-300/70">Option: {c.variant.name}</div>}
                      {c.addons.length > 0 && (
                        <div className="text-cream-300/70">+ {c.addons.map((a) => a.name).join(', ')}</div>
                      )}
                      {c.prepNotes && <div className="text-gold-300/80 italic">Note: {c.prepNotes}</div>}
                      <div className="text-gold-400 mt-0.5">{formatInr(unit * c.quantity)}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateCartQty(c.cartId, -1)}
                        className="rounded-lg border border-white/15 p-1.5"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-5 text-center font-semibold">{c.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(c.cartId, 1)}
                        className="rounded-lg border border-white/15 p-1.5"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {estimate && (
              <div className="rounded-xl bg-obsidian/80 border border-gold-500/30 p-3.5 text-xs space-y-1.5">
                <div className="text-[10px] uppercase tracking-wider text-gold-400 font-semibold">
                  Estimated Bill (Pre-Submission)
                </div>
                <div className="flex justify-between text-cream-300">
                  <span>Subtotal</span>
                  <span>{formatInr(estimate.subtotal)}</span>
                </div>
                {estimate.taxAmount > 0 && (
                  <div className="flex justify-between text-cream-300">
                    <span>
                      {estimate.taxLabel} ({estimate.taxRatePercent}%)
                    </span>
                    <span>{formatInr(estimate.taxAmount)}</span>
                  </div>
                )}
                {estimate.serviceChargeAmount > 0 && (
                  <div className="flex justify-between text-cream-300">
                    <span>Service Charge ({estimate.serviceChargePercent}%)</span>
                    <span>{formatInr(estimate.serviceChargeAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-bold text-gold-400 pt-1.5 border-t border-white/10">
                  <span>Estimated Grand Total</span>
                  <span>{formatInr(estimate.grandTotal)}</span>
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-cream-200">Your Details (Table {tableData.table.tableNumber})</div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Your Name *"
                  className="input-dark"
                />
                <input
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Mobile Number *"
                  className="input-dark"
                />
              </div>
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="Email (optional)"
                className="input-dark"
              />
              <input
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                placeholder="Order notes for kitchen (optional)"
                className="input-dark"
              />
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setCart([])}
                className="btn-dark text-xs"
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear
              </button>
              <button type="submit" disabled={submitting} className="btn-gold flex-1">
                {submitting ? 'Sending Order...' : 'Confirm & Place Order'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cancellation Request Modal */}
      {cancelModalItem && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md surface-card p-5 space-y-4">
            <h3 className="font-display text-xl font-bold text-cream-50">Request Item Cancellation</h3>
            <p className="text-xs text-cream-300/80">
              Item: <strong>{cancelModalItem.item_name_snapshot}</strong>. Staff at the counter will review your request.
            </p>
            <textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Reason for cancellation request..."
              className="input-dark"
              rows={3}
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setCancelModalItem(null)} className="btn-dark text-xs">
                Close
              </button>
              <button onClick={submitCancellationRequest} className="btn-gold text-xs">
                Send Request to Counter
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Car,
  Coffee,
  CreditCard,
  PlusCircle,
  Sparkles,
  Trophy,
  Utensils
} from 'lucide-react';
import { api, formatInr, formatIstTime, getTodayIst } from '../../lib/api';

export default function AdminOverviewPage() {
  const [date, setDate] = useState(getTodayIst());
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    api
      .get(`/api/dashboard/overview?date=${date}`)
      .then(setData)
      .catch(() => undefined)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [date]);

  const fin = data?.financeSummary;
  const ops = data?.operations;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-cream-50">Business & Operations Overview</h1>
          <p className="text-xs text-cream-300/70">Live data calculated directly from PostgreSQL transactions and bookings</p>
        </div>
        <div className="flex items-center gap-3">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="input-dark !w-auto"
          />
          <Link to="/admin/finance" className="btn-gold !py-2 text-xs">
            <PlusCircle className="h-4 w-4" /> Add Expense / Closing
          </Link>
        </div>
      </div>

      {loading && !data ? (
        <div className="text-sm text-cream-300/60">Loading live dashboard...</div>
      ) : (
        <>
          {/* Financial KPI Row */}
          {fin && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {[
                { label: "Day's Revenue Collected", val: formatInr(fin.totalRevenue), accent: 'text-gold-400' },
                { label: "Day's Expenses", val: formatInr(fin.totalExpenses), accent: 'text-red-400' },
                { label: 'Operating Balance', val: formatInr(fin.operatingBalance), accent: 'text-emerald-400' },
                { label: 'Pending Payments', val: formatInr(fin.pendingPayments), accent: 'text-amber-300' },
                { label: 'Cafe / Turf / RC / Evt', val: `${formatInr(fin.sectionRevenue.cafe)} / ${formatInr(fin.sectionRevenue.turf)} / ${formatInr(fin.sectionRevenue.rc)} / ${formatInr(fin.sectionRevenue.events)}`, accent: 'text-cream-50 text-sm' }
              ].map((kpi) => (
                <Link key={kpi.label} to={`/admin/finance?date=${date}`} className="surface-card p-4 hover:border-gold-500/40 transition">
                  <div className="text-[11px] uppercase tracking-wider text-cream-300/70">{kpi.label}</div>
                  <div className={`mt-2 text-2xl font-bold ${kpi.accent}`}>{kpi.val}</div>
                </Link>
              ))}
            </div>
          )}

          {/* Operational KPI Row */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Link to="/admin/pos" className="surface-card p-4 flex items-center gap-3 hover:border-gold-500/40">
              <Utensils className="h-8 w-8 text-gold-400 shrink-0" />
              <div>
                <div className="text-xs text-cream-300/70">Active Cafe Orders</div>
                <div className="text-xl font-bold">{ops?.activeCafeOrders?.length || 0}</div>
              </div>
            </Link>
            <Link to="/admin/pos" className="surface-card p-4 flex items-center gap-3 hover:border-gold-500/40">
              <Coffee className="h-8 w-8 text-gold-400 shrink-0" />
              <div>
                <div className="text-xs text-cream-300/70">Occupied Tables</div>
                <div className="text-xl font-bold">{ops?.occupiedTablesCount || 0}</div>
              </div>
            </Link>
            <Link to="/admin/turf" className="surface-card p-4 flex items-center gap-3 hover:border-gold-500/40">
              <Trophy className="h-8 w-8 text-gold-400 shrink-0" />
              <div>
                <div className="text-xs text-cream-300/70">Turf Bookings ({date})</div>
                <div className="text-xl font-bold">{ops?.todayTurfBookings?.length || 0}</div>
              </div>
            </Link>
            <Link to="/admin/rc" className="surface-card p-4 flex items-center gap-3 hover:border-gold-500/40">
              <Car className="h-8 w-8 text-gold-400 shrink-0" />
              <div>
                <div className="text-xs text-cream-300/70">RC Bookings / Avail Cars</div>
                <div className="text-xl font-bold">
                  {ops?.todayRcBookings?.length || 0} / {ops?.availableRcCarsCount || 0}
                </div>
              </div>
            </Link>
            <Link to="/admin/events" className="surface-card p-4 flex items-center gap-3 hover:border-gold-500/40">
              <Sparkles className="h-8 w-8 text-gold-400 shrink-0" />
              <div>
                <div className="text-xs text-cream-300/70">Upcoming Events</div>
                <div className="text-xl font-bold">{ops?.upcomingEvents?.length || 0}</div>
              </div>
            </Link>
          </div>

          {/* Alerts Row */}
          {(ops?.pendingCancellationsCount > 0 || ops?.lowStockItems?.length > 0) && (
            <div className="grid gap-4 md:grid-cols-2">
              {ops.pendingCancellationsCount > 0 && (
                <Link to="/admin/pos" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-center gap-3">
                  <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0" />
                  <div className="text-xs">
                    <strong className="text-amber-300">{ops.pendingCancellationsCount} Pending Cancellation Request(s)</strong>
                    <div className="text-cream-200/80">Review in Counter POS immediately.</div>
                  </div>
                </Link>
              )}
              {ops.lowStockItems?.length > 0 && (
                <Link to="/admin/inventory" className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 flex items-center gap-3">
                  <AlertTriangle className="h-5 w-5 text-red-400 shrink-0" />
                  <div className="text-xs">
                    <strong className="text-red-300">{ops.lowStockItems.length} Low-Stock Ingredient(s)</strong>
                    <div className="text-cream-200/80">
                      {ops.lowStockItems.map((i: any) => `${i.name} (${i.current_quantity} ${i.unit})`).join(', ')}
                    </div>
                  </div>
                </Link>
              )}
            </div>
          )}

          {/* Split Lists */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="surface-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-cream-50">Active Cafe Orders</h2>
                <Link to="/admin/pos" className="text-xs text-gold-400 hover:underline">Open POS →</Link>
              </div>
              {ops?.activeCafeOrders?.length === 0 ? (
                <div className="text-xs text-cream-300/60">No active orders right now.</div>
              ) : (
                <div className="space-y-2">
                  {ops.activeCafeOrders.slice(0, 8).map((o: any) => (
                    <div key={o.id} className="flex items-center justify-between text-xs border-b border-white/10 pb-2">
                      <div>
                        <span className="font-semibold text-gold-400">{o.order_number}</span>{' '}
                        <span className="text-cream-300">({o.table_number ? `Table ${o.table_number}` : 'Takeaway'})</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="uppercase text-[10px] rounded bg-white/10 px-2 py-0.5">{o.status}</span>
                        <span className="font-semibold">{formatInr(o.grand_total)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="surface-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-cream-50">Today's Bookings (Turf & RC)</h2>
                <Link to="/admin/turf" className="text-xs text-gold-400 hover:underline">Manage →</Link>
              </div>
              {[...(ops?.todayTurfBookings || []), ...(ops?.todayRcBookings || [])].length === 0 ? (
                <div className="text-xs text-cream-300/60">No turf or RC bookings for {date}.</div>
              ) : (
                <div className="space-y-2">
                  {ops.todayTurfBookings.map((b: any) => (
                    <div key={b.id} className="flex items-center justify-between text-xs border-b border-white/10 pb-2">
                      <div>
                        <span className="font-semibold text-gold-400">{b.booking_ref}</span> • {b.turf_name} ({b.sport_type})
                        <div className="text-cream-300/70">{b.customer_name} • {formatIstTime(b.start_at)}</div>
                      </div>
                      <span className="uppercase text-[10px] rounded bg-white/10 px-2 py-0.5">{b.status}</span>
                    </div>
                  ))}
                  {ops.todayRcBookings.map((b: any) => (
                    <div key={b.id} className="flex items-center justify-between text-xs border-b border-white/10 pb-2">
                      <div>
                        <span className="font-semibold text-gold-400">{b.booking_ref}</span> • {b.track_name}
                        <div className="text-cream-300/70">{b.customer_name} • {formatIstTime(b.start_at)}</div>
                      </div>
                      <span className="uppercase text-[10px] rounded bg-white/10 px-2 py-0.5">{b.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Payment Method Breakdown */}
          {fin && (
            <div className="surface-card p-5">
              <h2 className="font-semibold text-cream-50 mb-3 flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-gold-400" /> Payment Collections Breakdown ({date})
              </h2>
              <div className="grid gap-3 grid-cols-2 sm:grid-cols-6 text-xs">
                {Object.entries(fin.paymentMethodCollections).map(([method, amt]) => (
                  <div key={method} className="rounded-xl bg-obsidian/70 border border-white/10 p-3">
                    <div className="uppercase text-cream-300/60 text-[10px]">{method.replace('_', ' ')}</div>
                    <div className="mt-1 text-base font-bold text-cream-50">{formatInr(amt as number)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

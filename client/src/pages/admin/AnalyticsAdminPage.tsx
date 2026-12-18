import React, { useEffect, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { api, formatInr } from '../../lib/api';

export default function AnalyticsAdminPage() {
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    api.get('/api/analytics').then(setData);
  }, []);

  if (!data) return <div className="text-sm text-cream-300/60">Loading analytics...</div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-cream-50 flex items-center gap-2">
          <BarChart3 className="h-7 w-7 text-gold-400" /> Business Intelligence & Analytics
        </h1>
        <p className="text-xs text-cream-300/70">
          Computed solely from verified database records — distinguishing sales volume, transaction count, and collections
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="surface-card p-5 space-y-3 text-xs">
          <h2 className="font-semibold text-sm text-cream-50">Top Cafe Items (By Quantity Sold)</h2>
          {data.topItemsByQty.length === 0 ? (
            <div className="text-cream-300/60">No cafe item sales yet.</div>
          ) : (
            data.topItemsByQty.map((r: any) => (
              <div key={r.name} className="flex justify-between border-b border-white/10 pb-1.5">
                <span>{r.name}</span>
                <span><strong className="text-gold-400">{r.total_qty} units</strong> ({formatInr(r.total_sales)})</span>
              </div>
            ))
          )}
        </div>

        <div className="surface-card p-5 space-y-3 text-xs">
          <h2 className="font-semibold text-sm text-cream-50">Top Cafe Items (By Sales Revenue)</h2>
          {data.topItemsBySales.length === 0 ? (
            <div className="text-cream-300/60">No cafe item sales yet.</div>
          ) : (
            data.topItemsBySales.map((r: any) => (
              <div key={r.name} className="flex justify-between border-b border-white/10 pb-1.5">
                <span>{r.name}</span>
                <span><strong className="text-emerald-300">{formatInr(r.total_sales)}</strong> ({r.total_qty} qty)</span>
              </div>
            ))
          )}
        </div>

        <div className="surface-card p-5 space-y-3 text-xs">
          <h2 className="font-semibold text-sm text-cream-50">Collections & Transaction Count by Section</h2>
          {data.sectionTotals.map((s: any) => (
            <div key={s.business_section} className="flex justify-between border-b border-white/10 pb-1.5">
              <span className="uppercase font-semibold">{s.business_section}</span>
              <span>{s.transaction_count} transactions • <strong className="text-gold-400">{formatInr(s.total_collected)}</strong></span>
            </div>
          ))}
        </div>

        <div className="surface-card p-5 space-y-3 text-xs">
          <h2 className="font-semibold text-sm text-cream-50">Top Expense Categories</h2>
          {data.topExpenses.map((e: any) => (
            <div key={e.category} className="flex justify-between border-b border-white/10 pb-1.5">
              <span>{e.category} ({e.entry_count} entries)</span>
              <strong className="text-red-400">{formatInr(e.total_spent)}</strong>
            </div>
          ))}
        </div>

        <div className="surface-card p-5 space-y-3 text-xs">
          <h2 className="font-semibold text-sm text-cream-50">Peak Turf Booking Hours (IST)</h2>
          {data.peakTurfHours.length === 0 ? (
            <div className="text-cream-300/60">No turf bookings recorded yet.</div>
          ) : (
            data.peakTurfHours.map((h: any) => (
              <div key={h.hour_ist} className="flex justify-between border-b border-white/10 pb-1.5">
                <span>{String(h.hour_ist).padStart(2, '0')}:00 IST</span>
                <strong className="text-gold-400">{h.booking_count} bookings</strong>
              </div>
            ))
          )}
        </div>

        <div className="surface-card p-5 space-y-3 text-xs">
          <h2 className="font-semibold text-sm text-cream-50">RC Car Utilization</h2>
          {data.rcCarUsage.map((c: any) => (
            <div key={c.name} className="flex justify-between border-b border-white/10 pb-1.5">
              <span>{c.name}</span>
              <strong className="text-gold-400">{c.booking_count} sessions</strong>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

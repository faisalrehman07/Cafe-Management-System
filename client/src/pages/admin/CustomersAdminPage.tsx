import React, { useEffect, useState } from 'react';
import { Search, Users } from 'lucide-react';
import { api, formatInr, formatIstDateTime } from '../../lib/api';

export default function CustomersAdminPage() {
  const [query, setQuery] = useState('');
  const [customers, setCustomers] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [feedback, setFeedback] = useState<any[]>([]);

  const load = (q = '') => {
    api.get<{ customers: any[] }>(`/api/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`).then((d) => setCustomers(d.customers));
    api.get<{ feedback: any[] }>('/api/feedback').then((d) => setFeedback(d.feedback));
  };

  useEffect(() => {
    load();
  }, []);

  const openProfile = async (id: string) => {
    const res = await api.get(`/api/customers/${id}`);
    setSelected(res);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-cream-50 flex items-center gap-2">
            <Users className="h-7 w-7 text-gold-400" /> Unified Customer CRM & Feedback
          </h1>
          <p className="text-xs text-cream-300/70">Search by mobile or name to inspect unified orders, bookings, and actual spending</p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            load(query);
          }}
          className="flex gap-2"
        >
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or mobile..." className="input-dark !w-56" />
          <button type="submit" className="btn-gold !py-2 text-xs"><Search className="h-4 w-4" /></button>
        </form>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3 surface-card p-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-cream-300/70">
              <tr>
                <th className="py-2 pr-3">Name</th>
                <th className="py-2 pr-3">Mobile</th>
                <th className="py-2 pr-3">Actual Spend</th>
                <th className="py-2">Profile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {customers.map((c) => (
                <tr key={c.id}>
                  <td className="py-2 pr-3 font-semibold text-cream-50">{c.full_name}</td>
                  <td className="py-2 pr-3">{c.phone}</td>
                  <td className="py-2 pr-3 text-gold-400 font-semibold">{formatInr(c.total_spent)}</td>
                  <td className="py-2">
                    <button onClick={() => openProfile(c.id)} className="text-gold-400 hover:underline">View History</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-2 surface-card-gold p-5 space-y-3 text-xs h-fit">
          <h2 className="font-semibold text-sm text-cream-50">Customer History</h2>
          {!selected ? (
            <div className="text-cream-300/60">Select a customer to view their cafe orders, turf, RC, and event history.</div>
          ) : (
            <div className="space-y-3">
              <div>
                <div className="font-bold text-base text-gold-400">{selected.customer.full_name}</div>
                <div>{selected.customer.phone} {selected.customer.email ? `• ${selected.customer.email}` : ''}</div>
                <div className="mt-1">Total Verified Spend: <strong className="text-emerald-300">{formatInr(selected.totalSpent)}</strong></div>
              </div>
              <div className="border-t border-white/10 pt-2">
                <div className="font-semibold">Orders ({selected.orders.length}) • Turf ({selected.turfBookings.length}) • RC ({selected.rcBookings.length}) • Events ({selected.eventBookings.length})</div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="surface-card p-5 space-y-2 text-xs">
        <h2 className="font-semibold text-sm text-cream-50">Recent Customer Feedback</h2>
        {feedback.map((f) => (
          <div key={f.id} className="flex justify-between items-center border-b border-white/10 pb-2">
            <div>
              <strong>{f.customer_name || 'Guest'}</strong> ({f.business_section.toUpperCase()}) — {f.rating}★ — "{f.comment}"
              <div className="text-[10px] text-cream-300/50">{formatIstDateTime(f.created_at)}</div>
            </div>
            <button
              onClick={async () => {
                await api.patch(`/api/feedback/${f.id}`, { isFeatured: !f.is_featured });
                load(query);
              }}
              className="btn-dark !py-1 !px-2 text-[11px]"
            >
              {f.is_featured ? 'Unfeature' : 'Feature on Home'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

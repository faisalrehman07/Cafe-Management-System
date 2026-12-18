import React, { useEffect, useState } from 'react';
import { Check, Lock, Trophy, Unlock } from 'lucide-react';
import { api, formatInr, formatIstTime, getTodayIst } from '../../lib/api';

export default function TurfAdminPage() {
  const [fields, setFields] = useState<any[]>([]);
  const [selectedFieldId, setSelectedFieldId] = useState('');
  const [date, setDate] = useState(getTodayIst());
  const [slotsData, setSlotsData] = useState<any>(null);
  const [bookings, setBookings] = useState<any[]>([]);
  const [rules, setRules] = useState<any[]>([]);

  // Special rule form
  const [ruleDate, setRuleDate] = useState(getTodayIst());
  const [ruleRate, setRuleRate] = useState('1800');
  const [ruleLabel, setRuleLabel] = useState('Weekend / Holiday Rate');
  const [ruleClosed, setRuleClosed] = useState(false);

  const load = async () => {
    const [fRes, bRes] = await Promise.all([
      api.get<{ fields: any[] }>('/api/turf/fields'),
      api.get<{ bookings: any[]; pricingRules: any[] }>(`/api/turf/admin/bookings?date=${date}`)
    ]);
    setFields(fRes.fields);
    setBookings(bRes.bookings);
    setRules(bRes.pricingRules);
    const fid = selectedFieldId || fRes.fields[0]?.id;
    if (fid) {
      setSelectedFieldId(fid);
      const sl = await api.get<any>(`/api/turf/slots?turfFieldId=${fid}&date=${date}`);
      setSlotsData(sl);
    }
  };

  useEffect(() => {
    load();
  }, [date, selectedFieldId]);

  const recordPay = async (booking: any) => {
    const outstanding = Math.max(0, Number(booking.net_amount) - Number(booking.paid_amount));
    const amtStr = window.prompt('Enter payment amount (INR):', String(outstanding || booking.advance_required));
    if (!amtStr) return;
    const method = (window.prompt('Payment method (cash / upi / card):', 'upi') || 'upi') as any;
    await api.post(`/api/turf/admin/bookings/${booking.id}/pay`, {
      amount: Number(amtStr),
      paymentMethod: method,
      paymentType: Number(amtStr) >= outstanding ? 'balance' : 'advance'
    });
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-cream-50 flex items-center gap-2">
            <Trophy className="h-7 w-7 text-gold-400" /> Turf Schedule & Bookings
          </h1>
          <p className="text-xs text-cream-300/70">Block/reopen slots, check in teams, manage pricing rules, and record payments</p>
        </div>
        <div className="flex gap-2">
          <select value={selectedFieldId} onChange={(e) => setSelectedFieldId(e.target.value)} className="input-dark !w-auto">
            {fields.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input-dark !w-auto" />
        </div>
      </div>

      {/* Slot Grid */}
      <div className="surface-card p-5 space-y-3">
        <h2 className="font-semibold text-cream-50 text-sm">Slot Control ({date}) — Click Available to Block / Blocked to Reopen</h2>
        <div className="grid gap-2.5 grid-cols-2 sm:grid-cols-4 lg:grid-cols-6">
          {(slotsData?.slots || []).map((s: any) => (
            <div key={s.startTime} className="rounded-xl border border-white/10 bg-obsidian/70 p-2.5 text-xs space-y-1.5">
              <div className="font-bold text-cream-100">{s.startTime} – {s.endTime}</div>
              <div className="text-gold-400">{formatInr(s.hourlyRate)}/hr</div>
              {s.available ? (
                <button
                  onClick={async () => {
                    await api.post('/api/turf/admin/block-slot', {
                      turfFieldId: selectedFieldId,
                      date,
                      startTime: s.startTime,
                      endTime: s.endTime,
                      kind: 'manual_block',
                      notes: 'Admin blocked slot'
                    });
                    load();
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-amber-300 hover:underline"
                >
                  <Lock className="h-3 w-3" /> Block Slot
                </button>
              ) : s.reason === 'Blocked' ? (
                <button
                  onClick={async () => {
                    await api.post('/api/turf/admin/unblock-slot', {
                      turfFieldId: selectedFieldId,
                      date,
                      startTime: s.startTime
                    });
                    load();
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-emerald-300 hover:underline"
                >
                  <Unlock className="h-3 w-3" /> Reopen Slot
                </button>
              ) : (
                <span className="text-[11px] text-cream-300/60">{s.reason}</span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Bookings Table */}
      <div className="surface-card p-5 space-y-3">
        <h2 className="font-semibold text-cream-50">Turf Bookings ({date})</h2>
        {bookings.length === 0 ? (
          <div className="text-xs text-cream-300/60">No turf bookings on {date}.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-cream-300/70">
                <tr>
                  <th className="py-2 pr-3">Ref</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Sport & Time</th>
                  <th className="py-2 pr-3">Paid / Total</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {bookings.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2.5 pr-3 font-semibold text-gold-400">{b.booking_ref}</td>
                    <td className="py-2.5 pr-3">
                      <div>{b.customer_name}</div>
                      <div className="text-cream-300/60">{b.customer_phone}</div>
                    </td>
                    <td className="py-2.5 pr-3 capitalize">
                      {b.sport_type} • {formatIstTime(b.start_at)} ({b.duration_minutes}m)
                    </td>
                    <td className="py-2.5 pr-3">
                      {formatInr(b.paid_amount)} / {formatInr(b.net_amount)} ({b.payment_status})
                    </td>
                    <td className="py-2.5 pr-3 uppercase">{b.status}</td>
                    <td className="py-2.5 flex flex-wrap gap-1.5">
                      {b.status === 'confirmed' && (
                        <button
                          onClick={async () => {
                            await api.patch(`/api/turf/admin/bookings/${b.id}/status`, { status: 'checked_in' });
                            load();
                          }}
                          className="btn-outline-gold !py-1 !px-2 text-[11px]"
                        >
                          <Check className="h-3 w-3" /> Check In
                        </button>
                      )}
                      {b.status === 'checked_in' && (
                        <button
                          onClick={async () => {
                            await api.patch(`/api/turf/admin/bookings/${b.id}/status`, { status: 'completed' });
                            load();
                          }}
                          className="btn-dark !py-1 !px-2 text-[11px]"
                        >
                          Complete
                        </button>
                      )}
                      {b.payment_status !== 'paid' && b.status !== 'cancelled' && (
                        <button onClick={() => recordPay(b)} className="btn-gold !py-1 !px-2 text-[11px]">
                          Record Pay
                        </button>
                      )}
                      {b.status !== 'cancelled' && b.status !== 'completed' && (
                        <button
                          onClick={async () => {
                            await api.patch(`/api/turf/admin/bookings/${b.id}/status`, { status: 'cancelled' });
                            load();
                          }}
                          className="text-red-400 hover:underline px-1"
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Special Day / Holiday Pricing Rules */}
      <div className="surface-card p-5 space-y-3">
        <h2 className="font-semibold text-cream-50">Special-Day & Holiday Pricing Rules</h2>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/api/turf/admin/pricing-rules', {
              turfFieldId: selectedFieldId,
              ruleType: 'special_date',
              specificDate: ruleDate,
              hourlyRate: Number(ruleRate),
              isClosed: ruleClosed,
              label: ruleLabel
            });
            load();
          }}
          className="grid gap-3 sm:grid-cols-5 text-xs"
        >
          <input type="date" value={ruleDate} onChange={(e) => setRuleDate(e.target.value)} className="input-dark" />
          <input value={ruleLabel} onChange={(e) => setRuleLabel(e.target.value)} placeholder="Label" className="input-dark" />
          <input type="number" value={ruleRate} onChange={(e) => setRuleRate(e.target.value)} placeholder="Hourly Rate" className="input-dark" />
          <label className="flex items-center gap-2 text-cream-200">
            <input type="checkbox" checked={ruleClosed} onChange={(e) => setRuleClosed(e.target.checked)} />
            Closed / Holiday
          </label>
          <button type="submit" className="btn-outline-gold text-xs">Add Pricing Rule</button>
        </form>
        {rules.length > 0 && (
          <div className="text-xs space-y-1 pt-2">
            {rules.map((r) => (
              <div key={r.id} className="text-cream-300">
                • {r.label || r.rule_type} ({r.specific_date ? String(r.specific_date).slice(0, 10) : `Day ${r.day_of_week}`}) —{' '}
                {r.is_closed ? 'CLOSED' : `${formatInr(r.hourly_rate)}/hr`}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

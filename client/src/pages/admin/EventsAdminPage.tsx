import React, { useEffect, useState } from 'react';
import { CheckCircle2, Sparkles } from 'lucide-react';
import { api, formatInr, formatIstDateTime } from '../../lib/api';

export default function EventsAdminPage() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    api.get('/api/events/admin/overview').then(setData);
  };

  useEffect(() => {
    load();
  }, []);

  const sendQuote = async (ev: any) => {
    const quoted = Number(window.prompt('Quoted Package Amount (INR):', String(ev.quoted_amount || 5000)));
    if (isNaN(quoted)) return;
    const extra = Number(window.prompt('Additional Charges (decor/food, INR):', String(ev.additional_charges || 0)) || 0);
    const deposit = Number(window.prompt('Deposit Required (INR):', String(Math.round((quoted + extra) * 0.3))) || 0);
    const notes = window.prompt('Quotation notes:', ev.quotation_notes || 'Includes reserved area and staff support') || '';
    await api.patch(`/api/events/admin/bookings/${ev.id}/quote`, {
      quotedAmount: quoted,
      additionalCharges: extra,
      discountAmount: 0,
      depositRequired: deposit,
      quotationNotes: notes
    });
    load();
  };

  const confirmEvent = async (ev: any) => {
    setError(null);
    try {
      await api.post(`/api/events/admin/bookings/${ev.id}/confirm`, {});
      load();
    } catch (e: any) {
      setError(e.message || 'Resource conflict prevented confirming this event.');
    }
  };

  const payEvent = async (ev: any) => {
    const rem = Math.max(0, Number(ev.net_amount) - Number(ev.paid_amount));
    const amt = Number(window.prompt('Payment Amount (INR):', String(ev.paid_amount === '0.00' ? ev.deposit_required : rem)) || 0);
    if (!amt) return;
    const method = (window.prompt('Method (cash / upi / card / bank_transfer):', 'upi') || 'upi') as any;
    await api.post(`/api/events/admin/bookings/${ev.id}/pay`, {
      amount: amt,
      paymentMethod: method,
      paymentType: amt >= rem ? 'balance' : 'advance'
    });
    load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-cream-50 flex items-center gap-2">
          <Sparkles className="h-7 w-7 text-gold-400" /> Events, Quotations & Packages
        </h1>
        <p className="text-xs text-cream-300/70">Confirming an event atomically reserves only the facilities in its selected scope</p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">{error}</div>
      )}

      <div className="surface-card p-5 space-y-3">
        <h2 className="font-semibold text-cream-50">Event Inquiries & Bookings</h2>
        <div className="space-y-3">
          {(data?.bookings || []).map((ev: any) => (
            <div key={ev.id} className="rounded-xl border border-white/10 bg-obsidian/70 p-4 text-xs flex flex-wrap justify-between gap-4">
              <div className="space-y-1">
                <div className="font-bold text-gold-400">
                  {ev.booking_ref} • {ev.occasion} ({ev.scope_type.replace(/_/g, ' ')})
                </div>
                <div className="text-cream-200">
                  {ev.customer_name} ({ev.customer_phone}) • {ev.guest_count} guests
                </div>
                <div className="text-cream-300/75">
                  {formatIstDateTime(ev.start_at)} → {formatIstDateTime(ev.end_at)}
                </div>
                {ev.food_requirements && <div className="text-cream-300/80">Food: {ev.food_requirements}</div>}
              </div>

              <div className="text-right space-y-2">
                <div>
                  <span className="rounded bg-white/10 px-2 py-0.5 uppercase font-semibold">{ev.status}</span>
                </div>
                <div>
                  Net: <strong className="text-gold-400">{formatInr(ev.net_amount)}</strong> • Paid:{' '}
                  <strong>{formatInr(ev.paid_amount)}</strong> ({ev.payment_status})
                </div>
                <div className="flex flex-wrap gap-1.5 justify-end">
                  <button onClick={() => sendQuote(ev)} className="btn-dark !py-1 !px-2.5 text-[11px]">
                    Create / Edit Quote
                  </button>
                  {(ev.status === 'inquiry' || ev.status === 'quoted') && (
                    <button onClick={() => confirmEvent(ev)} className="btn-outline-gold !py-1 !px-2.5 text-[11px]">
                      <CheckCircle2 className="h-3 w-3" /> Confirm & Reserve Resources
                    </button>
                  )}
                  {ev.status === 'confirmed' && (
                    <button
                      onClick={async () => {
                        await api.post(`/api/events/admin/bookings/${ev.id}/check-in`);
                        load();
                      }}
                      className="btn-outline-gold !py-1 !px-2.5 text-[11px]"
                    >
                      Check In
                    </button>
                  )}
                  {ev.status !== 'cancelled' && (
                    <button onClick={() => payEvent(ev)} className="btn-gold !py-1 !px-2.5 text-[11px]">
                      Record Payment
                    </button>
                  )}
                  {ev.status !== 'cancelled' && ev.status !== 'completed' && (
                    <button
                      onClick={async () => {
                        await api.post(`/api/events/admin/bookings/${ev.id}/cancel`);
                        load();
                      }}
                      className="text-red-400 hover:underline px-1"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

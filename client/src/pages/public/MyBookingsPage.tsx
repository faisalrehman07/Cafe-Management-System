import React, { useState } from 'react';
import { Calendar, Search } from 'lucide-react';
import { api, formatInr, formatIstDateTime } from '../../lib/api';

export default function MyBookingsPage() {
  const [phone, setPhone] = useState('');
  const [bookingRef, setBookingRef] = useState('');
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await api.post('/api/public/my-bookings/lookup', {
        phone,
        bookingRef: bookingRef.trim() || undefined
      });
      setResult(res);
    } catch (err: any) {
      setError(err.message || 'Lookup failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <h1 className="font-display text-4xl font-bold text-cream-50">My Bookings & Order History</h1>
      <p className="mt-2 text-sm text-cream-300/75">
        Enter your registered mobile number (and optional booking reference) to track your Turf, RC Racing, Event, and Cafe records.
      </p>

      <form onSubmit={handleLookup} className="mt-6 surface-card p-5 grid gap-3 sm:grid-cols-3">
        <input
          required
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="Mobile Number *"
          className="input-dark"
        />
        <input
          value={bookingRef}
          onChange={(e) => setBookingRef(e.target.value)}
          placeholder="Booking Ref (optional, e.g. TRF-...)"
          className="input-dark"
        />
        <button type="submit" disabled={loading} className="btn-gold">
          <Search className="h-4 w-4" /> {loading ? 'Searching...' : 'Find My Records'}
        </button>
      </form>

      {error && (
        <div className="mt-4 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">{error}</div>
      )}

      {result && !result.found && (
        <div className="mt-6 surface-card p-6 text-center text-sm text-cream-300/75">
          No bookings or orders found for that mobile number.
        </div>
      )}

      {result?.found && (
        <div className="mt-8 space-y-6">
          <div className="text-sm text-gold-400 font-semibold">Showing records for {result.customerName}</div>

          {result.turfBookings?.length > 0 && (
            <div className="surface-card p-5 space-y-3">
              <h2 className="font-display text-2xl font-bold text-cream-50 flex items-center gap-2">
                <Calendar className="h-5 w-5 text-gold-400" /> Turf Bookings
              </h2>
              {result.turfBookings.map((b: any) => (
                <div key={b.id} className="flex flex-wrap justify-between gap-2 border-b border-white/10 pb-2 text-xs">
                  <div>
                    <div className="font-semibold text-gold-400">{b.booking_ref} • {b.turf_name} ({b.sport_type})</div>
                    <div className="text-cream-300/75">{formatIstDateTime(b.start_at)}</div>
                  </div>
                  <div className="text-right">
                    <div className="uppercase font-semibold">{b.status}</div>
                    <div className="text-cream-300">{formatInr(b.paid_amount)} / {formatInr(b.net_amount)} ({b.payment_status})</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {result.rcBookings?.length > 0 && (
            <div className="surface-card p-5 space-y-3">
              <h2 className="font-display text-2xl font-bold text-cream-50">RC Racing Bookings</h2>
              {result.rcBookings.map((b: any) => (
                <div key={b.id} className="flex flex-wrap justify-between gap-2 border-b border-white/10 pb-2 text-xs">
                  <div>
                    <div className="font-semibold text-gold-400">{b.booking_ref} • {b.track_name}</div>
                    <div className="text-cream-300/75">{formatIstDateTime(b.start_at)}</div>
                  </div>
                  <div className="text-right">
                    <div className="uppercase font-semibold">{b.status}</div>
                    <div>{formatInr(b.paid_amount)} / {formatInr(b.net_amount)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {result.eventBookings?.length > 0 && (
            <div className="surface-card p-5 space-y-3">
              <h2 className="font-display text-2xl font-bold text-cream-50">Event Inquiries & Bookings</h2>
              {result.eventBookings.map((b: any) => (
                <div key={b.id} className="flex flex-wrap justify-between gap-2 border-b border-white/10 pb-2 text-xs">
                  <div>
                    <div className="font-semibold text-gold-400">{b.booking_ref} • {b.occasion}</div>
                    <div className="text-cream-300/75">{formatIstDateTime(b.start_at)} • {b.guest_count} guests</div>
                  </div>
                  <div className="text-right">
                    <div className="uppercase font-semibold">{b.status}</div>
                    <div>Quoted: {formatInr(b.net_amount)} • Paid: {formatInr(b.paid_amount)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {result.orders?.length > 0 && (
            <div className="surface-card p-5 space-y-3">
              <h2 className="font-display text-2xl font-bold text-cream-50">Cafe Orders</h2>
              {result.orders.map((o: any) => (
                <div key={o.id} className="flex justify-between gap-2 border-b border-white/10 pb-2 text-xs">
                  <div>
                    <div className="font-semibold text-gold-400">{o.order_number} {o.table_number ? `(Table ${o.table_number})` : ''}</div>
                    <div className="text-cream-300/75">{formatIstDateTime(o.created_at)}</div>
                  </div>
                  <div className="text-right">
                    <div className="uppercase">{o.status}</div>
                    <div className="font-semibold">{formatInr(o.grand_total)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

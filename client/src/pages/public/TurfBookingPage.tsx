import React, { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Clock, Trophy, Users } from 'lucide-react';
import { api, formatInr, getTodayIst } from '../../lib/api';

export default function TurfBookingPage() {
  const [fields, setFields] = useState<any[]>([]);
  const [selectedFieldId, setSelectedFieldId] = useState('');
  const [sportType, setSportType] = useState<'football' | 'cricket'>('football');
  const [date, setDate] = useState(getTodayIst());
  const [slotsData, setSlotsData] = useState<any>(null);
  const [selectedStart, setSelectedStart] = useState<string>('');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [participantsCount, setParticipantsCount] = useState(10);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<any>(null);

  useEffect(() => {
    api.get<{ fields: any[] }>('/api/turf/fields').then((d) => {
      setFields(d.fields);
      if (d.fields.length > 0) setSelectedFieldId(d.fields[0].id);
    });
  }, []);

  const loadSlots = () => {
    if (!selectedFieldId || !date) return;
    api
      .get<any>(`/api/turf/slots?turfFieldId=${selectedFieldId}&date=${date}`)
      .then((d) => {
        setSlotsData(d);
        setSelectedStart('');
      })
      .catch((e) => setError(e.message));
  };

  useEffect(() => {
    loadSlots();
  }, [selectedFieldId, date]);

  const selectedSlot = slotsData?.slots?.find((s: any) => s.startTime === selectedStart);
  const estimatedPrice = selectedSlot ? selectedSlot.hourlyRate * (durationMinutes / 60) : 0;

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStart) {
      setError('Please select an available time slot.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.post<{ booking: any }>('/api/turf/bookings', {
        turfFieldId: selectedFieldId,
        sportType,
        bookingDate: date,
        startTime: selectedStart,
        durationMinutes,
        participantsCount,
        customerName,
        customerPhone,
        customerEmail,
        notes,
        mode: 'confirm'
      });
      setConfirmed(res.booking);
      loadSlots();
    } catch (err: any) {
      setError(err.message || 'Booking failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="mb-8 surface-card-gold overflow-hidden grid lg:grid-cols-12">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center">
          <div className="text-xs uppercase tracking-[0.2em] text-gold-400 font-semibold">Rebellions Sports Arena</div>
          <h1 className="mt-1 font-display text-4xl font-bold text-cream-50">Football & Cricket Turf Booking</h1>
          <p className="mt-2 text-sm text-cream-200">
            Real-time slot availability with conflict prevention. Peak & off-peak rates apply automatically.
          </p>
        </div>
        <div className="lg:col-span-5 h-44 lg:h-auto">
          <img src="/images/turf-arena.jpg" alt="Floodlit Turf Arena" className="h-full w-full object-cover" />
        </div>
      </div>

      {confirmed ? (
        <div className="surface-card-gold p-8 max-w-xl mx-auto text-center space-y-4">
          <CheckCircle2 className="h-12 w-12 text-emerald-400 mx-auto" />
          <h2 className="font-display text-3xl font-bold text-cream-50">Turf Slot Reserved!</h2>
          <div className="text-sm text-gold-300 font-semibold">Booking Reference: {confirmed.booking_ref}</div>
          <div className="rounded-xl bg-obsidian/70 p-4 text-xs text-left space-y-1.5 text-cream-200">
            <div>Sport: <strong className="uppercase">{confirmed.sport_type}</strong></div>
            <div>Date: <strong>{String(confirmed.booking_date).slice(0, 10)}</strong></div>
            <div>Duration: <strong>{confirmed.duration_minutes} mins</strong></div>
            <div>Total Amount: <strong className="text-gold-400">{formatInr(confirmed.net_amount)}</strong></div>
            <div>Advance Due: <strong>{formatInr(confirmed.advance_required)}</strong> (Payable at counter / UPI on arrival)</div>
          </div>
          <button onClick={() => setConfirmed(null)} className="btn-gold">
            Book Another Slot
          </button>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-5">
          {/* Slot Selection */}
          <div className="lg:col-span-3 surface-card p-6 space-y-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="text-xs text-cream-300">Turf Field</label>
                <select
                  value={selectedFieldId}
                  onChange={(e) => setSelectedFieldId(e.target.value)}
                  className="input-dark mt-1"
                >
                  {fields.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-cream-300">Sport</label>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  {(['football', 'cricket'] as const).map((sp) => (
                    <button
                      type="button"
                      key={sp}
                      onClick={() => setSportType(sp)}
                      className={`rounded-xl py-2.5 text-xs font-semibold capitalize border ${
                        sportType === sp
                          ? 'bg-gold-500 text-obsidian border-gold-500'
                          : 'bg-obsidian border-white/15 text-cream-200'
                      }`}
                    >
                      {sp}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs text-cream-300">Date</label>
                <input
                  type="date"
                  min={getTodayIst()}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="input-dark mt-1"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm font-semibold text-cream-50 flex items-center gap-2">
                  <Clock className="h-4 w-4 text-gold-400" /> Available Time Slots
                </span>
                <span className="text-xs text-cream-300/70">IST (Asia/Kolkata)</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {(slotsData?.slots || []).map((slot: any) => {
                  const active = selectedStart === slot.startTime;
                  return (
                    <button
                      key={slot.startTime}
                      type="button"
                      disabled={!slot.available}
                      onClick={() => setSelectedStart(slot.startTime)}
                      className={`rounded-xl border p-2.5 text-left transition ${
                        !slot.available
                          ? 'border-white/5 bg-white/5 opacity-40 cursor-not-allowed'
                          : active
                            ? 'border-gold-500 bg-gold-500/20 text-gold-300'
                            : 'border-white/15 bg-obsidian/70 hover:border-gold-500/50'
                      }`}
                    >
                      <div className="text-xs font-bold">{slot.startTime} – {slot.endTime}</div>
                      <div className="text-[11px] text-gold-400 mt-0.5">
                        {slot.available ? `${formatInr(slot.hourlyRate)}/hr` : slot.reason}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Booking Details Form */}
          <form onSubmit={handleBook} className="lg:col-span-2 surface-card-gold p-6 space-y-4">
            <h3 className="font-display text-2xl font-bold text-cream-50 flex items-center gap-2">
              <Trophy className="h-5 w-5 text-gold-400" /> Complete Booking
            </h3>

            {error && (
              <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">{error}</div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-cream-300">Duration</label>
                <select
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="input-dark mt-1"
                >
                  <option value={60}>1 Hour (60 min)</option>
                  <option value={90}>1.5 Hours (90 min)</option>
                  <option value={120}>2 Hours (120 min)</option>
                  <option value={180}>3 Hours (180 min)</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-cream-300">Players</label>
                <input
                  type="number"
                  min={2}
                  max={40}
                  value={participantsCount}
                  onChange={(e) => setParticipantsCount(Number(e.target.value))}
                  className="input-dark mt-1"
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-cream-300">Your Full Name *</label>
              <input
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Enter name"
                className="input-dark mt-1"
              />
            </div>
            <div>
              <label className="text-xs text-cream-300">Mobile Number *</label>
              <input
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="10-digit Indian mobile"
                className="input-dark mt-1"
              />
            </div>
            <div>
              <label className="text-xs text-cream-300">Email (optional)</label>
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="you@example.com"
                className="input-dark mt-1"
              />
            </div>
            <div>
              <label className="text-xs text-cream-300">Notes (optional)</label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Equipment or match notes..."
                className="input-dark mt-1"
              />
            </div>

            <div className="rounded-xl bg-obsidian/80 p-3.5 text-xs space-y-1 border border-white/10">
              <div className="flex justify-between text-cream-300">
                <span>Selected Slot</span>
                <span>{selectedStart ? `${date} at ${selectedStart}` : 'Choose a slot'}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-gold-400">
                <span>Estimated Total</span>
                <span>{formatInr(estimatedPrice)}</span>
              </div>
            </div>

            <button type="submit" disabled={submitting || !selectedStart} className="btn-gold w-full">
              <Calendar className="h-4 w-4" /> {submitting ? 'Confirming...' : 'Confirm Turf Booking'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

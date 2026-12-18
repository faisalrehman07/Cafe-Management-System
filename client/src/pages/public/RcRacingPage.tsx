import React, { useEffect, useState } from 'react';
import { Car, CheckCircle2, Gauge } from 'lucide-react';
import { api, formatInr, getTodayIst } from '../../lib/api';

export default function RcRacingPage() {
  const [tracks, setTracks] = useState<any[]>([]);
  const [cars, setCars] = useState<any[]>([]);
  const [selectedTrackId, setSelectedTrackId] = useState('');
  const [date, setDate] = useState(getTodayIst());
  const [startTime, setStartTime] = useState('17:00');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [selectedCarIds, setSelectedCarIds] = useState<string[]>([]);
  const [participantsCount, setParticipantsCount] = useState(1);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadCatalog = () => {
    api
      .get<{ tracks: any[]; cars: any[] }>(
        `/api/rc/catalog?date=${date}&startTime=${startTime}&durationMinutes=${durationMinutes}`
      )
      .then((d) => {
        setTracks(d.tracks);
        setCars(d.cars);
        if (!selectedTrackId && d.tracks.length > 0) setSelectedTrackId(d.tracks[0].id);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    loadCatalog();
  }, [date, startTime, durationMinutes]);

  const toggleCar = (car: any) => {
    if (!car.isAvailableForSlot) return;
    setSelectedCarIds((prev) =>
      prev.includes(car.id) ? prev.filter((id) => id !== car.id) : [...prev, car.id]
    );
  };

  const estimatedTotal = cars
    .filter((c) => selectedCarIds.includes(c.id))
    .reduce((sum, c) => sum + (durationMinutes <= 30 ? c.half_hour_rate : c.hourly_rate * (durationMinutes / 60)), 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedCarIds.length === 0) {
      setError('Please select at least one available RC car.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.post<{ booking: any }>('/api/rc/bookings', {
        rcTrackId: selectedTrackId,
        carIds: selectedCarIds,
        bookingDate: date,
        startTime,
        durationMinutes,
        participantsCount,
        customerName,
        customerPhone,
        customerEmail
      });
      setConfirmed(res.booking);
      setSelectedCarIds([]);
      loadCatalog();
    } catch (err: any) {
      setError(err.message || 'RC booking failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="mb-8 surface-card-gold overflow-hidden grid lg:grid-cols-12">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center">
          <div className="text-xs uppercase tracking-[0.2em] text-gold-400 font-semibold">Rebellion Drift & Off-Road Circuit</div>
          <h1 className="mt-1 font-display text-4xl font-bold text-cream-50">RC Car Racing & Rentals</h1>
          <p className="mt-2 text-sm text-cream-200">
            Pick your session time, check live car & track capacity, and reserve your RC machines.
          </p>
        </div>
        <div className="lg:col-span-5 h-44 lg:h-auto">
          <img src="/images/rc-circuit.jpg" alt="RC Racing Circuit" className="h-full w-full object-cover" />
        </div>
      </div>

      {confirmed ? (
        <div className="surface-card-gold p-8 max-w-xl mx-auto text-center space-y-4">
          <CheckCircle2 className="h-12 w-12 text-emerald-400 mx-auto" />
          <h2 className="font-display text-3xl font-bold text-cream-50">RC Session Confirmed!</h2>
          <div className="text-sm text-gold-300 font-semibold">Booking Ref: {confirmed.booking_ref}</div>
          <div className="text-xs text-cream-200 space-y-1">
            <div>Date: {String(confirmed.booking_date).slice(0, 10)} • {confirmed.duration_minutes} mins</div>
            <div>Cars Reserved: {confirmed.car_ids?.length} • Total: <strong className="text-gold-400">{formatInr(confirmed.net_amount)}</strong></div>
          </div>
          <button onClick={() => setConfirmed(null)} className="btn-gold">
            Book Another Session
          </button>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-6">
            <div className="surface-card p-5 grid gap-4 sm:grid-cols-4">
              <div>
                <label className="text-xs text-cream-300">Circuit</label>
                <select
                  value={selectedTrackId}
                  onChange={(e) => setSelectedTrackId(e.target.value)}
                  className="input-dark mt-1"
                >
                  {tracks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} (Max {t.max_concurrent_cars} cars)
                    </option>
                  ))}
                </select>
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
              <div>
                <label className="text-xs text-cream-300">Start Time</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="input-dark mt-1"
                />
              </div>
              <div>
                <label className="text-xs text-cream-300">Duration</label>
                <select
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="input-dark mt-1"
                >
                  <option value={30}>30 Minutes</option>
                  <option value={60}>60 Minutes</option>
                  <option value={90}>90 Minutes</option>
                </select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {cars.map((car) => {
                const selected = selectedCarIds.includes(car.id);
                return (
                  <div
                    key={car.id}
                    onClick={() => toggleCar(car)}
                    className={`surface-card p-4 transition cursor-pointer ${
                      !car.isAvailableForSlot
                        ? 'opacity-45 cursor-not-allowed'
                        : selected
                          ? 'border-gold-500 bg-gold-500/10'
                          : 'hover:border-gold-500/40'
                    }`}
                  >
                    <div className="h-32 rounded-xl bg-graphite mb-3 overflow-hidden flex items-center justify-center">
                      {car.image_url ? (
                        <img src={car.image_url} alt={car.name} className="h-full w-full object-cover" />
                      ) : (
                        <Car className="h-10 w-10 text-gold-400/50" />
                      )}
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[11px] uppercase tracking-wider text-gold-400">
                          {car.category} • {car.scale}
                        </div>
                        <h3 className="font-semibold text-cream-50">{car.name}</h3>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          car.isAvailableForSlot
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-red-500/20 text-red-300'
                        }`}
                      >
                        {car.isAvailableForSlot ? 'Available' : car.status !== 'available' ? car.status : 'Booked'}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-xs text-cream-200">
                      <span>30 min: <strong className="text-gold-400">{formatInr(car.half_hour_rate)}</strong></span>
                      <span>60 min: <strong className="text-gold-400">{formatInr(car.hourly_rate)}</strong></span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="surface-card-gold p-6 space-y-4 h-fit">
            <h3 className="font-display text-2xl font-bold text-cream-50 flex items-center gap-2">
              <Gauge className="h-5 w-5 text-gold-400" /> Race Booking
            </h3>
            {error && (
              <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">{error}</div>
            )}
            <div>
              <label className="text-xs text-cream-300">Participants</label>
              <input
                type="number"
                min={1}
                max={12}
                value={participantsCount}
                onChange={(e) => setParticipantsCount(Number(e.target.value))}
                className="input-dark mt-1"
              />
            </div>
            <div>
              <label className="text-xs text-cream-300">Your Name *</label>
              <input
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="input-dark mt-1"
              />
            </div>
            <div>
              <label className="text-xs text-cream-300">Mobile Number *</label>
              <input
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                className="input-dark mt-1"
              />
            </div>
            <div>
              <label className="text-xs text-cream-300">Email (optional)</label>
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                className="input-dark mt-1"
              />
            </div>
            <div className="rounded-xl bg-obsidian/80 p-3.5 text-xs space-y-1 border border-white/10">
              <div className="flex justify-between">
                <span>Selected Cars</span>
                <span>{selectedCarIds.length}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-gold-400">
                <span>Session Total</span>
                <span>{formatInr(estimatedTotal)}</span>
              </div>
            </div>
            <button type="submit" disabled={submitting} className="btn-gold w-full">
              {submitting ? 'Booking...' : 'Confirm RC Session'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

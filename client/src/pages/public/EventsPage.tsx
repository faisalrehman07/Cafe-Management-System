import React, { useEffect, useState } from 'react';
import { CheckCircle2, Sparkles } from 'lucide-react';
import { api, formatInr, getTodayIst } from '../../lib/api';

export default function EventsPage() {
  const [packages, setPackages] = useState<any[]>([]);
  const [selectedPkg, setSelectedPkg] = useState<any>(null);
  const [scopeType, setScopeType] = useState<'turf_plus_cafe' | 'cafe_only' | 'turf_only' | 'custom'>('turf_plus_cafe');
  const [occasion, setOccasion] = useState('Birthday Party');
  const [eventDate, setEventDate] = useState(getTodayIst());
  const [startTime, setStartTime] = useState('18:00');
  const [endTime, setEndTime] = useState('21:00');
  const [guestCount, setGuestCount] = useState(25);
  const [foodRequirements, setFoodRequirements] = useState('');
  const [decorationRequirements, setDecorationRequirements] = useState('');
  const [specialRequests, setSpecialRequests] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [submitted, setSubmitted] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get<{ packages: any[] }>('/api/events/packages').then((d) => {
      setPackages(d.packages);
      if (d.packages.length > 0) {
        setSelectedPkg(d.packages[0]);
        setScopeType(d.packages[0].scope_type);
      }
    });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.post<{ booking: any }>('/api/events/inquiries', {
        packageId: selectedPkg?.id || null,
        scopeType,
        occasion,
        eventDate,
        startTime,
        endTime,
        guestCount,
        foodRequirements,
        decorationRequirements,
        specialRequests,
        customerName,
        customerPhone,
        customerEmail
      });
      setSubmitted(res.booking);
    } catch (err: any) {
      setError(err.message || 'Could not submit event request');
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="mb-8">
        <div className="text-xs uppercase tracking-[0.2em] text-gold-400 font-semibold">Celebrations & Private Hosting</div>
        <h1 className="mt-1 font-display text-4xl font-bold text-cream-50">Events & Party Packages</h1>
        <p className="mt-2 text-sm text-cream-300/80">
          Host birthdays, family gatherings, and private matches. Only the facilities in your package are reserved.
        </p>
      </div>

      {submitted ? (
        <div className="surface-card-gold p-8 max-w-xl mx-auto text-center space-y-4">
          <CheckCircle2 className="h-12 w-12 text-emerald-400 mx-auto" />
          <h2 className="font-display text-3xl font-bold text-cream-50">Event Request Received!</h2>
          <div className="text-sm text-gold-300 font-semibold">Reference: {submitted.booking_ref}</div>
          <p className="text-xs text-cream-200/80">
            Our event coordinator will review your requirements, issue a custom quotation, and reserve your selected areas once confirmed.
          </p>
          <button onClick={() => setSubmitted(null)} className="btn-gold">
            Submit Another Event Inquiry
          </button>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-5">
          <div className="lg:col-span-2 space-y-4">
            <h2 className="font-display text-2xl font-bold text-cream-50">Available Packages</h2>
            {packages.map((pkg) => (
              <div
                key={pkg.id}
                onClick={() => {
                  setSelectedPkg(pkg);
                  setScopeType(pkg.scope_type);
                }}
                className={`surface-card p-5 cursor-pointer transition ${
                  selectedPkg?.id === pkg.id ? 'border-gold-500 bg-gold-500/10' : 'hover:border-white/25'
                }`}
              >
                <div className="flex justify-between items-start gap-2">
                  <h3 className="font-semibold text-cream-50">{pkg.name}</h3>
                  <span className="text-sm font-bold text-gold-400 shrink-0">
                    {Number(pkg.base_price) > 0 ? formatInr(pkg.base_price) : 'Custom'}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-cream-300/75">{pkg.description}</p>
                <div className="mt-2 text-[11px] text-gold-300">
                  Max {pkg.max_guests} guests • {pkg.default_duration_hours} hrs
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="lg:col-span-3 surface-card-gold p-6 space-y-4">
            <h3 className="font-display text-2xl font-bold text-cream-50 flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-gold-400" /> Request Event Quotation
            </h3>
            {error && (
              <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">{error}</div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs text-cream-300">Facility Scope</label>
                <select
                  value={scopeType}
                  onChange={(e) => setScopeType(e.target.value as any)}
                  className="input-dark mt-1"
                >
                  <option value="turf_plus_cafe">Complete Turf + Personalized Cafe Area</option>
                  <option value="cafe_only">Cafe Event Area Only</option>
                  <option value="turf_only">Turf Only</option>
                  <option value="custom">Custom Event Package</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-cream-300">Occasion</label>
                <input
                  required
                  value={occasion}
                  onChange={(e) => setOccasion(e.target.value)}
                  className="input-dark mt-1"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div>
                <label className="text-xs text-cream-300">Date</label>
                <input
                  type="date"
                  min={getTodayIst()}
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="input-dark mt-1"
                />
              </div>
              <div>
                <label className="text-xs text-cream-300">Start</label>
                <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="input-dark mt-1" />
              </div>
              <div>
                <label className="text-xs text-cream-300">End</label>
                <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="input-dark mt-1" />
              </div>
              <div>
                <label className="text-xs text-cream-300">Guests</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={guestCount}
                  onChange={(e) => setGuestCount(Number(e.target.value))}
                  className="input-dark mt-1"
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-cream-300">Food & Beverage Requirements</label>
              <textarea
                value={foodRequirements}
                onChange={(e) => setFoodRequirements(e.target.value)}
                placeholder="Snacks, burgers, shakes, buffet or custom platter preferences..."
                className="input-dark mt-1"
                rows={2}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs text-cream-300">Decorations</label>
                <input
                  value={decorationRequirements}
                  onChange={(e) => setDecorationRequirements(e.target.value)}
                  placeholder="Theme, balloons, banner..."
                  className="input-dark mt-1"
                />
              </div>
              <div>
                <label className="text-xs text-cream-300">Special Requests</label>
                <input
                  value={specialRequests}
                  onChange={(e) => setSpecialRequests(e.target.value)}
                  placeholder="Music, cake table, RC add-on..."
                  className="input-dark mt-1"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3 pt-2 border-t border-white/10">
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
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="Email (optional)"
                className="input-dark"
              />
            </div>

            <button type="submit" className="btn-gold w-full">
              Submit Event Inquiry & Request Quotation
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

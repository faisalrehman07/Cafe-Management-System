import React, { useEffect, useState } from 'react';
import { Car, Plus, Wrench } from 'lucide-react';
import { api, formatInr, formatIstDateTime } from '../../lib/api';

export default function RcAdminPage() {
  const [data, setData] = useState<any>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Off-Road Buggy');
  const [halfRate, setHalfRate] = useState('350');
  const [hourRate, setHourRate] = useState('600');

  const load = () => {
    api.get('/api/rc/admin/overview').then(setData);
  };

  useEffect(() => {
    load();
  }, []);

  const addCar = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/api/rc/admin/cars', {
      name,
      category,
      halfHourRate: Number(halfRate),
      hourlyRate: Number(hourRate)
    });
    setName('');
    load();
  };

  const logMaintenance = async (carId: string) => {
    const desc = window.prompt('Describe maintenance, repair, or damage:');
    if (!desc) return;
    const cost = Number(window.prompt('Cost (INR, 0 if none):', '0') || 0);
    const status = window.prompt('Set car status (available / maintenance / damaged):', 'maintenance') as any;
    await api.post(`/api/rc/admin/cars/${carId}/maintenance`, {
      logType: status === 'damaged' ? 'damage' : 'routine_service',
      description: desc,
      cost,
      setCarStatus: status
    });
    load();
  };

  const payBooking = async (b: any) => {
    const rem = Math.max(0, Number(b.net_amount) - Number(b.paid_amount));
    const amt = Number(window.prompt('Payment amount (INR):', String(rem)) || 0);
    if (!amt) return;
    const method = (window.prompt('Method (cash / upi / card):', 'upi') || 'upi') as any;
    await api.post(`/api/rc/admin/bookings/${b.id}/pay`, { amount: amt, paymentMethod: method, paymentType: 'full' });
    load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-cream-50 flex items-center gap-2">
          <Car className="h-7 w-7 text-gold-400" /> RC Racing Fleet & Bookings
        </h1>
        <p className="text-xs text-cream-300/70">Manage RC cars, track maintenance/damage logs, and check in racing sessions</p>
      </div>

      {/* Add RC Car */}
      <form onSubmit={addCar} className="surface-card p-4 grid gap-3 sm:grid-cols-5 text-xs">
        <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="RC Car Name" className="input-dark" />
        <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category" className="input-dark" />
        <input required type="number" value={halfRate} onChange={(e) => setHalfRate(e.target.value)} placeholder="30m Rate" className="input-dark" />
        <input required type="number" value={hourRate} onChange={(e) => setHourRate(e.target.value)} placeholder="60m Rate" className="input-dark" />
        <button type="submit" className="btn-gold text-xs"><Plus className="h-4 w-4" /> Add RC Car</button>
      </form>

      {/* Cars Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {(data?.cars || []).map((car: any) => (
          <div key={car.id} className="surface-card p-4 space-y-2.5 text-xs">
            <div className="flex justify-between items-start">
              <div>
                <div className="font-semibold text-sm text-cream-50">{car.name}</div>
                <div className="text-cream-300/70">{car.category} • {car.scale}</div>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] uppercase ${
                  car.status === 'available' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'
                }`}
              >
                {car.status}
              </span>
            </div>
            <div>30m: {formatInr(car.half_hour_rate)} • 60m: {formatInr(car.hourly_rate)}</div>
            <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/10">
              <button
                onClick={async () => {
                  const next = car.status === 'available' ? 'maintenance' : 'available';
                  await api.patch(`/api/rc/admin/cars/${car.id}`, { status: next });
                  load();
                }}
                className="btn-dark !py-1 !px-2 text-[11px]"
              >
                {car.status === 'available' ? 'Mark Maintenance' : 'Set Available'}
              </button>
              <button onClick={() => logMaintenance(car.id)} className="btn-outline-gold !py-1 !px-2 text-[11px]">
                <Wrench className="h-3 w-3" /> Log Service
              </button>
              <label className="btn-dark !py-1 !px-2 text-[11px] cursor-pointer">
                Photo
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const up = await api.upload(f, 'rc_car');
                    await api.patch(`/api/rc/admin/cars/${car.id}`, { imageUrl: up.file.public_url });
                    load();
                  }}
                />
              </label>
            </div>
          </div>
        ))}
      </div>

      {/* RC Bookings */}
      <div className="surface-card p-5 space-y-3">
        <h2 className="font-semibold text-cream-50">RC Racing Bookings</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-cream-300/70">
              <tr>
                <th className="py-2 pr-3">Ref</th>
                <th className="py-2 pr-3">Customer</th>
                <th className="py-2 pr-3">Start Time</th>
                <th className="py-2 pr-3">Paid / Total</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {(data?.bookings || []).map((b: any) => (
                <tr key={b.id}>
                  <td className="py-2 pr-3 font-semibold text-gold-400">{b.booking_ref}</td>
                  <td className="py-2 pr-3">{b.customer_name} ({b.customer_phone})</td>
                  <td className="py-2 pr-3">{formatIstDateTime(b.start_at)} ({b.duration_minutes}m)</td>
                  <td className="py-2 pr-3">{formatInr(b.paid_amount)} / {formatInr(b.net_amount)} ({b.payment_status})</td>
                  <td className="py-2 pr-3 uppercase">{b.status}</td>
                  <td className="py-2 flex gap-2">
                    {b.status === 'confirmed' && (
                      <button
                        onClick={async () => {
                          await api.patch(`/api/rc/admin/bookings/${b.id}/status`, { status: 'checked_in' });
                          load();
                        }}
                        className="btn-outline-gold !py-1 !px-2 text-[11px]"
                      >
                        Check In
                      </button>
                    )}
                    {b.payment_status !== 'paid' && b.status !== 'cancelled' && (
                      <button onClick={() => payBooking(b)} className="btn-gold !py-1 !px-2 text-[11px]">
                        Record Pay
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

import React, { useCallback, useEffect, useState } from 'react';
import { ChefHat, RefreshCw } from 'lucide-react';
import { api, formatIstTime } from '../../lib/api';

export default function KdsPage() {
  const [stations, setStations] = useState<any[]>([]);
  const [stationSlug, setStationSlug] = useState<string>('');
  const [tickets, setTickets] = useState<any[]>([]);

  const load = useCallback(async () => {
    const [stRes, tkRes] = await Promise.all([
      api.get<{ stations: any[] }>('/api/menu/stations'),
      api.get<{ tickets: any[] }>(`/api/pos/kds/tickets${stationSlug ? `?station=${stationSlug}` : ''}`)
    ]);
    setStations(stRes.stations);
    setTickets(tkRes.tickets);
  }, [stationSlug]);

  useEffect(() => {
    load();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws?channel=staff`);
    ws.onmessage = () => load();
    const timer = setInterval(load, 10000);
    return () => {
      ws.close();
      clearInterval(timer);
    };
  }, [load]);

  const updateItem = async (itemId: string, status: string) => {
    await api.patch(`/api/pos/kds/items/${itemId}/status`, { status });
    await load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-cream-50 flex items-center gap-2">
            <ChefHat className="h-7 w-7 text-gold-400" /> Kitchen Display System (KDS)
          </h1>
          <p className="text-xs text-cream-300/70">Live tickets routed by preparation station</p>
        </div>
        <button onClick={load} className="btn-dark !py-2 text-xs">
          <RefreshCw className="h-4 w-4" /> Refresh
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setStationSlug('')}
          className={`rounded-xl px-4 py-2 text-xs font-semibold ${
            stationSlug === '' ? 'bg-gold-500 text-obsidian' : 'bg-charcoal border border-white/10 text-cream-200'
          }`}
        >
          All Stations
        </button>
        {stations.map((s) => (
          <button
            key={s.id}
            onClick={() => setStationSlug(s.slug)}
            className={`rounded-xl px-4 py-2 text-xs font-semibold ${
              stationSlug === s.slug ? 'bg-gold-500 text-obsidian' : 'bg-charcoal border border-white/10 text-cream-200'
            }`}
          >
            {s.name}
          </button>
        ))}
      </div>

      {tickets.length === 0 ? (
        <div className="surface-card p-8 text-center text-sm text-cream-300/70">
          All kitchen tickets are clear!
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {tickets.map((tk) => (
            <div key={tk.id} className="surface-card-gold p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                <div>
                  <div className="text-xs font-bold text-gold-400">
                    {tk.ticket_number} • {tk.table_number ? `Table ${tk.table_number}` : 'Takeaway'}
                  </div>
                  <div className="text-[11px] text-cream-300/75">
                    {tk.order_number} • {tk.station_name || 'Kitchen'} • {formatIstTime(tk.order_created_at)}
                  </div>
                </div>
                <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] uppercase">{tk.status}</span>
              </div>

              {tk.order_notes && (
                <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-2 text-[11px] text-amber-200">
                  Order Note: {tk.order_notes}
                </div>
              )}

              <div className="space-y-2.5">
                {tk.items?.map((it: any) => (
                  <div key={it.id} className="rounded-xl bg-obsidian/70 border border-white/10 p-3 space-y-2 text-xs">
                    <div className="flex justify-between gap-2">
                      <div>
                        <div className="font-semibold text-cream-50">
                          {it.quantity}× {it.item_name_snapshot}
                          {it.variant_name_snapshot ? ` (${it.variant_name_snapshot})` : ''}
                        </div>
                        {it.addons?.length > 0 && (
                          <div className="text-[11px] text-cream-300/70">
                            + {it.addons.map((a: any) => a.name).join(', ')}
                          </div>
                        )}
                        {it.prep_notes && <div className="text-[11px] text-gold-300 italic">{it.prep_notes}</div>}
                      </div>
                      <span className="uppercase text-[10px] text-gold-400">{it.status}</span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {it.status === 'submitted' && (
                        <button
                          onClick={() => updateItem(it.id, 'accepted')}
                          className="rounded-lg bg-indigo-500/20 border border-indigo-500/40 px-2.5 py-1 text-[11px] text-indigo-200"
                        >
                          Accept
                        </button>
                      )}
                      {(it.status === 'submitted' || it.status === 'accepted') && (
                        <button
                          onClick={() => updateItem(it.id, 'preparing')}
                          className="rounded-lg bg-amber-500/20 border border-amber-500/40 px-2.5 py-1 text-[11px] text-amber-200"
                        >
                          Start Preparing
                        </button>
                      )}
                      {(it.status === 'accepted' || it.status === 'preparing') && (
                        <button
                          onClick={() => updateItem(it.id, 'ready')}
                          className="rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-2.5 py-1 text-[11px] text-emerald-200"
                        >
                          Mark Ready
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { ExternalLink, Plus, Printer, QrCode, RefreshCw, ShieldOff } from 'lucide-react';
import { api, formatIstDateTime } from '../../lib/api';

export default function TablesQrPage() {
  const [tables, setTables] = useState<any[]>([]);
  const [tableNumber, setTableNumber] = useState('');
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState(4);
  const [area, setArea] = useState('Main Lounge');

  const load = () => {
    api.get<{ tables: any[] }>('/api/pos/overview').then((d) => setTables(d.tables));
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/api/pos/tables', { tableNumber, name, capacity, area });
    setTableNumber('');
    setName('');
    load();
  };

  const baseUrl = window.location.origin;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-cream-50">Cafe Tables & Signed QR Codes</h1>
          <p className="text-xs text-cream-300/70">
            Each QR uses an HMAC-signed opaque token to strictly isolate table sessions and running bills.
          </p>
        </div>
        <button onClick={() => window.print()} className="btn-outline-gold !py-2 text-xs no-print">
          <Printer className="h-4 w-4" /> Print All Table QR Cards
        </button>
      </div>

      {/* Add Table */}
      <form onSubmit={handleCreate} className="surface-card p-4 grid gap-3 sm:grid-cols-5 no-print">
        <input
          required
          value={tableNumber}
          onChange={(e) => setTableNumber(e.target.value)}
          placeholder="Table # (e.g. T9)"
          className="input-dark"
        />
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Display Name (e.g. Table 9)"
          className="input-dark"
        />
        <input
          type="number"
          min={1}
          value={capacity}
          onChange={(e) => setCapacity(Number(e.target.value))}
          placeholder="Seats"
          className="input-dark"
        />
        <input
          value={area}
          onChange={(e) => setArea(e.target.value)}
          placeholder="Area"
          className="input-dark"
        />
        <button type="submit" className="btn-gold text-xs">
          <Plus className="h-4 w-4" /> Add Table & QR
        </button>
      </form>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {tables.map((t) => {
          const qrUrl = t.qr_token ? `${baseUrl}/t/${t.qr_token}` : null;
          const imgUrl = `/api/pos/tables/${t.id}/qr/image?baseUrl=${encodeURIComponent(baseUrl)}&v=${t.qr_id || '0'}`;
          return (
            <div key={t.id} className="surface-card p-4 space-y-3 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-display text-2xl font-bold text-gold-400">{t.table_number}</span>
                  <span className="text-[11px] text-cream-300/70">{t.area} • {t.capacity} seats</span>
                </div>
                <div className="text-xs text-cream-200">{t.name}</div>

                {t.qr_active && t.qr_token ? (
                  <div className="mt-3 rounded-xl bg-white p-3 flex flex-col items-center">
                    <img src={imgUrl} alt={`QR for ${t.table_number}`} className="w-40 h-40 object-contain" />
                    <div className="mt-1 text-[10px] font-bold text-black tracking-wider">
                      TASTE OF REBELLIONS • {t.table_number}
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-center text-xs text-red-200">
                    <QrCode className="h-6 w-6 mx-auto mb-1" /> QR Deactivated
                  </div>
                )}

                <div className="mt-2 text-[11px] text-cream-300/70 space-y-0.5">
                  <div>Scans: {t.scan_count || 0}</div>
                  {t.last_scanned_at && <div>Last scan: {formatIstDateTime(t.last_scanned_at)}</div>}
                  {t.session_code && (
                    <div className="text-emerald-300 font-semibold">Active session: {t.session_code}</div>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-white/10 flex flex-wrap gap-1.5 no-print">
                {qrUrl && (
                  <a
                    href={qrUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-dark !py-1.5 !px-2.5 text-[11px]"
                  >
                    <ExternalLink className="h-3 w-3" /> Open Menu
                  </a>
                )}
                {t.qr_active && (
                  <button
                    onClick={() => api.downloadFile(imgUrl, `TOR-${t.table_number}-QR.png`)}
                    className="btn-dark !py-1.5 !px-2.5 text-[11px]"
                  >
                    Download PNG
                  </button>
                )}
                <button
                  onClick={async () => {
                    await api.post(`/api/pos/tables/${t.id}/qr/regenerate`);
                    load();
                  }}
                  className="btn-outline-gold !py-1.5 !px-2.5 text-[11px]"
                >
                  <RefreshCw className="h-3 w-3" /> Regenerate
                </button>
                {t.qr_active && (
                  <button
                    onClick={async () => {
                      await api.post(`/api/pos/tables/${t.id}/qr/deactivate`);
                      load();
                    }}
                    className="rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-300 inline-flex items-center gap-1"
                  >
                    <ShieldOff className="h-3 w-3" /> Deactivate
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

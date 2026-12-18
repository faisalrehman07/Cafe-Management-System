import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, MessageSquare, RefreshCw } from 'lucide-react';
import { api, formatIstDateTime } from '../../lib/api';

export default function NotificationsAdminPage() {
  const [data, setData] = useState<any>(null);

  const load = () => {
    api.get('/api/notifications').then(setData);
  };

  useEffect(() => {
    load();
  }, []);

  if (!data) return <div className="text-sm text-cream-300/60">Loading notifications...</div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-cream-50 flex items-center gap-2">
          <MessageSquare className="h-7 w-7 text-gold-400" /> SMS & Notifications (Indian DLT / MSG91)
        </h1>
        <p className="text-xs text-cream-300/70">Configure DLT Template IDs and monitor honest provider delivery status</p>
      </div>

      <div
        className={`rounded-2xl border p-4 text-xs flex items-start gap-3 ${
          data.smsConfig.configured
            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
            : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
        }`}
      >
        {data.smsConfig.configured ? (
          <CheckCircle2 className="h-5 w-5 shrink-0" />
        ) : (
          <AlertCircle className="h-5 w-5 shrink-0" />
        )}
        <div>
          <strong>
            MSG91 SMS Gateway Status: {data.smsConfig.configured ? 'Configured' : 'Unconfigured / Disabled'}
          </strong>
          <div className="mt-1 opacity-90">
            {data.smsConfig.configured
              ? 'MSG91_AUTH_KEY and MSG91_SENDER_ID are set on the backend. Ensure each SMS template below has its approved Indian DLT Template ID.'
              : 'Set MSG91_AUTH_KEY and MSG91_SENDER_ID in your server .env file to enable live Indian SMS dispatch. Until then, notifications are logged honestly as unconfigured without claiming delivery.'}
          </div>
        </div>
      </div>

      {/* Templates */}
      <div className="surface-card p-5 space-y-3 text-xs">
        <h2 className="font-semibold text-sm text-cream-50">SMS Templates & DLT IDs</h2>
        {data.templates.map((t: any) => (
          <div key={t.id} className="rounded-xl border border-white/10 bg-obsidian/70 p-3 flex flex-wrap justify-between gap-3">
            <div className="space-y-1 max-w-xl">
              <div className="font-semibold text-gold-400">{t.name} ({t.event_key})</div>
              <div className="text-cream-200">{t.content}</div>
              <div className="text-[11px] text-cream-300/60">
                DLT Template ID: {t.dlt_template_id || 'Not set'} • Enabled: {t.is_enabled ? 'Yes' : 'No'}
              </div>
            </div>
            <div className="flex gap-2 items-start">
              <button
                onClick={async () => {
                  const dlt = window.prompt(`Enter DLT Template ID for ${t.name}:`, t.dlt_template_id || '');
                  if (dlt === null) return;
                  await api.patch(`/api/notifications/templates/${t.id}`, { dltTemplateId: dlt });
                  load();
                }}
                className="btn-outline-gold !py-1 !px-2.5 text-[11px]"
              >
                Set DLT ID
              </button>
              <button
                onClick={async () => {
                  await api.patch(`/api/notifications/templates/${t.id}`, { isEnabled: !t.is_enabled });
                  load();
                }}
                className="btn-dark !py-1 !px-2.5 text-[11px]"
              >
                {t.is_enabled ? 'Disable' : 'Enable'}
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Logs */}
      <div className="surface-card p-5 space-y-2 text-xs">
        <h2 className="font-semibold text-sm text-cream-50">Dispatch & Failure Logs</h2>
        <div className="max-h-72 overflow-y-auto space-y-2">
          {data.notifications.map((n: any) => (
            <div key={n.id} className="flex justify-between items-center border-b border-white/10 pb-2">
              <div>
                <div className="font-semibold">{n.event_key} → {n.recipient_phone || 'No phone'}</div>
                <div className="text-cream-300/75">{n.message_body}</div>
                {n.last_error && <div className="text-[11px] text-red-400">{n.last_error}</div>}
              </div>
              <div className="text-right shrink-0 space-y-1">
                <span className="rounded bg-white/10 px-2 py-0.5 uppercase text-[10px]">{n.status}</span>
                <div className="text-[10px] text-cream-300/50">{formatIstDateTime(n.created_at)}</div>
                {n.status === 'failed' && (
                  <button
                    onClick={async () => {
                      await api.post(`/api/notifications/${n.id}/retry`);
                      load();
                    }}
                    className="text-[10px] text-gold-400 hover:underline inline-flex items-center gap-1"
                  >
                    <RefreshCw className="h-3 w-3" /> Retry
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

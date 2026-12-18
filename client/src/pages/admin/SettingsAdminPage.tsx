import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Megaphone, Save, Settings } from 'lucide-react';
import { api } from '../../lib/api';

export default function SettingsAdminPage() {
  const [data, setData] = useState<any>(null);
  const [profile, setProfile] = useState<any>({});
  const [tax, setTax] = useState<any>({});
  const [ordering, setOrdering] = useState<any>({});
  const [cms, setCms] = useState<any>({});
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const load = () => {
    api.get<any>('/api/settings').then((d) => {
      setData(d);
      setProfile(d.settings.business_profile || {});
      setTax(d.settings.tax_and_billing || {});
      setOrdering(d.settings.ordering_rules || {});
      setCms(d.settings.public_cms || {});
    });
  };

  useEffect(() => {
    load();
  }, []);

  const saveSection = async (key: string, payload: unknown) => {
    await api.put(`/api/settings/${key}`, payload);
    setSavedMsg(`Saved ${key.replace('_', ' ')} successfully.`);
    load();
  };

  if (!data) return <div className="text-sm text-cream-300/60">Loading settings...</div>;

  const pg = data.integrations?.paymentGateway;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-cream-50 flex items-center gap-2">
          <Settings className="h-7 w-7 text-gold-400" /> Business Configuration, CMS & Integrations
        </h1>
        <p className="text-xs text-cream-300/70">Configure venue details, GST/taxes, QR ordering rules, public website banners, and payment gateway status</p>
      </div>

      {savedMsg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          {savedMsg}
        </div>
      )}

      {/* Payment Gateway Honest Status */}
      <div
        className={`rounded-2xl border p-4 text-xs flex items-start gap-3 ${
          pg?.configured
            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
            : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
        }`}
      >
        {pg?.configured ? <CheckCircle2 className="h-5 w-5 shrink-0" /> : <AlertCircle className="h-5 w-5 shrink-0" />}
        <div>
          <strong>Online Payment Gateway (Razorpay): {pg?.configured ? 'Connected' : 'Unconfigured'}</strong>
          <div className="mt-1 opacity-90">
            {pg?.configured
              ? `Key ID ${pg.keyIdPreview} active. Webhook secret configured: ${pg.webhookSecretConfigured ? 'Yes' : 'No'}.`
              : 'Online Razorpay checkout is disabled until RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET are configured in server .env. Cash, UPI, Card, and Bank Transfer work out of the box.'}
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Business Profile */}
        <div className="surface-card p-5 space-y-3 text-xs">
          <h2 className="font-semibold text-sm text-cream-50">Business Profile & Contact Info</h2>
          <input value={profile.name || ''} onChange={(e) => setProfile({ ...profile, name: e.target.value })} placeholder="Business Name" className="input-dark" />
          <input value={profile.tagline || ''} onChange={(e) => setProfile({ ...profile, tagline: e.target.value })} placeholder="Tagline" className="input-dark" />
          <textarea value={profile.introduction || ''} onChange={(e) => setProfile({ ...profile, introduction: e.target.value })} placeholder="Introduction" className="input-dark" rows={2} />
          <input value={profile.address || ''} onChange={(e) => setProfile({ ...profile, address: e.target.value })} placeholder="Full Venue Address" className="input-dark" />
          <div className="grid grid-cols-2 gap-2">
            <input value={profile.phone || ''} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} placeholder="Phone" className="input-dark" />
            <input value={profile.email || ''} onChange={(e) => setProfile({ ...profile, email: e.target.value })} placeholder="Email" className="input-dark" />
          </div>
          <input value={profile.gstin || ''} onChange={(e) => setProfile({ ...profile, gstin: e.target.value })} placeholder="GSTIN (leave blank if unregistered)" className="input-dark" />
          <input
            value={profile.socials?.instagram || ''}
            onChange={(e) => setProfile({ ...profile, socials: { ...(profile.socials || {}), instagram: e.target.value } })}
            placeholder="Instagram URL (e.g. https://www.instagram.com/rebellionssports/)"
            className="input-dark"
          />
          <button onClick={() => saveSection('business_profile', profile)} className="btn-gold text-xs">
            <Save className="h-3.5 w-3.5" /> Save Profile
          </button>
        </div>

        {/* Tax & Ordering Rules */}
        <div className="surface-card p-5 space-y-4 text-xs">
          <h2 className="font-semibold text-sm text-cream-50">Tax, Billing & QR Ordering Rules</h2>
          <div className="space-y-2 border-b border-white/10 pb-3">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={Boolean(tax.tax_enabled)} onChange={(e) => setTax({ ...tax, tax_enabled: e.target.checked })} />
              Enable Tax (e.g. GST) on Cafe Orders & Invoices
            </label>
            <div className="grid grid-cols-3 gap-2">
              <input value={tax.tax_label || 'GST'} onChange={(e) => setTax({ ...tax, tax_label: e.target.value })} placeholder="Tax Label" className="input-dark" />
              <input type="number" step="0.1" value={tax.tax_rate_percent ?? 5} onChange={(e) => setTax({ ...tax, tax_rate_percent: Number(e.target.value) })} placeholder="Rate %" className="input-dark" />
              <input value={tax.invoice_prefix || 'TOR-INV'} onChange={(e) => setTax({ ...tax, invoice_prefix: e.target.value })} placeholder="Prefix" className="input-dark" />
            </div>
            <button onClick={() => saveSection('tax_and_billing', tax)} className="btn-outline-gold text-xs">
              Save Tax & Billing
            </button>
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-cream-300">QR Cancel Window (seconds)</label>
                <input
                  type="number"
                  value={ordering.qr_cancellation_window_seconds ?? 120}
                  onChange={(e) => setOrdering({ ...ordering, qr_cancellation_window_seconds: Number(e.target.value) })}
                  className="input-dark mt-1"
                />
              </div>
              <div>
                <label className="text-cream-300">Inventory Deduct Status</label>
                <select
                  value={ordering.deduct_inventory_on_status || 'served'}
                  onChange={(e) => setOrdering({ ...ordering, deduct_inventory_on_status: e.target.value })}
                  className="input-dark mt-1"
                >
                  <option value="accepted">On Accepted</option>
                  <option value="preparing">On Preparing</option>
                  <option value="ready">On Ready</option>
                  <option value="served">On Served</option>
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={ordering.allow_shared_ordering ?? true}
                onChange={(e) => setOrdering({ ...ordering, allow_shared_ordering: e.target.checked })}
              />
              Allow Shared Table QR Ordering (multiple guests on one table)
            </label>
            <button onClick={() => saveSection('ordering_rules', ordering)} className="btn-outline-gold text-xs">
              Save Ordering Rules
            </button>
          </div>
        </div>
      </div>

      {/* Public Website CMS & Announcements */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="surface-card p-5 space-y-3 text-xs">
          <h2 className="font-semibold text-sm text-cream-50">Homepage Hero & Gallery</h2>
          <input value={cms.hero_headline || ''} onChange={(e) => setCms({ ...cms, hero_headline: e.target.value })} placeholder="Hero Headline" className="input-dark" />
          <textarea value={cms.hero_subheadline || ''} onChange={(e) => setCms({ ...cms, hero_subheadline: e.target.value })} placeholder="Hero Subheadline" className="input-dark" rows={2} />
          <div>
            <label className="text-cream-300 block mb-1">Upload Gallery Photo</label>
            <input
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const up = await api.upload(f, 'gallery');
                const caption = window.prompt('Photo caption (optional):') || '';
                const next = { ...cms, gallery: [...(cms.gallery || []), { url: up.file.public_url, caption }] };
                setCms(next);
                await saveSection('public_cms', next);
              }}
            />
          </div>
          <button onClick={() => saveSection('public_cms', cms)} className="btn-gold text-xs">Save Homepage CMS</button>
        </div>

        <div className="surface-card p-5 space-y-3 text-xs">
          <h2 className="font-semibold text-sm text-cream-50 flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-gold-400" /> Public Business Announcements
          </h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await api.post('/api/announcements', { title: annTitle, body: annBody, isActive: true });
              setAnnTitle('');
              setAnnBody('');
              load();
            }}
            className="space-y-2"
          >
            <input required value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} placeholder="Announcement Title (e.g. Weekend Turf Tournament)" className="input-dark" />
            <textarea required value={annBody} onChange={(e) => setAnnBody(e.target.value)} placeholder="Details..." className="input-dark" rows={2} />
            <button type="submit" className="btn-outline-gold text-xs">Publish Announcement</button>
          </form>
          <div className="space-y-2 pt-2">
            {(data.announcements || []).map((a: any) => (
              <div key={a.id} className="flex justify-between items-center border-b border-white/10 pb-1.5">
                <div><strong>{a.title}:</strong> {a.body}</div>
                <button
                  onClick={async () => {
                    await api.patch(`/api/announcements/${a.id}`, { isActive: !a.is_active });
                    load();
                  }}
                  className="text-gold-400 hover:underline shrink-0 ml-2"
                >
                  {a.is_active ? 'Hide' : 'Show'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Backup & Recovery Guidance */}
      <div className="surface-card p-5 text-xs space-y-2">
        <h2 className="font-semibold text-sm text-cream-50">Database Backup & Recovery Procedures</h2>
        <p className="text-cream-300/80">
          When running with external PostgreSQL / Supabase (`DATABASE_URL` configured), schedule daily automated `pg_dump` backups or Supabase Point-in-Time Recovery (PITR). When running in local embedded PostgreSQL mode (`./data/pgdata`), stop the server cleanly and archive the `./data/pgdata` and `./uploads` directories daily to external encrypted storage.
        </p>
      </div>
    </div>
  );
}

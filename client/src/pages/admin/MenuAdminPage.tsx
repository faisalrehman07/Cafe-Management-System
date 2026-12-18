import React, { useEffect, useState } from 'react';
import { CheckCircle2, Coffee, Plus, Star } from 'lucide-react';
import { api, formatInr } from '../../lib/api';

export default function MenuAdminPage() {
  const [data, setData] = useState<any>(null);
  const [filterCat, setFilterCat] = useState('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'draft_imported' | 'verified'>('all');

  // New Category
  const [catName, setCatName] = useState('');

  // New Item
  const [newName, setNewName] = useState('');
  const [newCatId, setNewCatId] = useState('');
  const [newStationId, setNewStationId] = useState('');
  const [newPrice, setNewPrice] = useState('');

  const load = () => {
    api.get<any>('/api/menu/full').then((d) => {
      setData(d);
      if (!newCatId && d.categories?.length > 0) setNewCatId(d.categories[0].id);
      if (!newStationId && d.stations?.length > 0) setNewStationId(d.stations[0].id);
    });
  };

  useEffect(() => {
    load();
  }, []);

  const draftCount = (data?.items || []).filter((i: any) => i.verification_status === 'draft_imported').length;
  const visibleItems = (data?.items || []).filter((i: any) => {
    if (filterCat !== 'all' && i.category_id !== filterCat) return false;
    if (filterStatus !== 'all' && i.verification_status !== filterStatus) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-cream-50 flex items-center gap-2">
            <Coffee className="h-7 w-7 text-gold-400" /> Menu & Verification Queue
          </h1>
          <p className="text-xs text-cream-300/70">
            Verify imported menu drafts before making them live to customers, upload photos, edit prices, and add variants/add-ons.
          </p>
        </div>
        {draftCount > 0 && (
          <button
            onClick={async () => {
              await api.post('/api/menu/verify-bulk', { verifyAllDrafts: true });
              load();
            }}
            className="btn-gold text-xs"
          >
            <CheckCircle2 className="h-4 w-4" /> Verify & Publish All {draftCount} Imported Drafts
          </button>
        )}
      </div>

      {/* Add Category & Add Item */}
      <div className="grid gap-4 lg:grid-cols-2">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/api/menu/categories', { name: catName });
            setCatName('');
            load();
          }}
          className="surface-card p-4 flex gap-2 text-xs"
        >
          <input
            required
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            placeholder="New Category Name"
            className="input-dark"
          />
          <button type="submit" className="btn-outline-gold shrink-0">
            <Plus className="h-4 w-4" /> Add Category
          </button>
        </form>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/api/menu/items', {
              categoryId: newCatId,
              stationId: newStationId || null,
              name: newName,
              basePrice: Number(newPrice),
              verificationStatus: 'verified'
            });
            setNewName('');
            setNewPrice('');
            load();
          }}
          className="surface-card p-4 grid gap-2 sm:grid-cols-4 text-xs"
        >
          <input required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Item Name" className="input-dark" />
          <select value={newCatId} onChange={(e) => setNewCatId(e.target.value)} className="input-dark">
            {(data?.categories || []).map((c: any) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <input required type="number" min={0} value={newPrice} onChange={(e) => setNewPrice(e.target.value)} placeholder="Price (₹)" className="input-dark" />
          <button type="submit" className="btn-gold text-xs"><Plus className="h-4 w-4" /> Add Item</button>
        </form>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 text-xs">
        <select value={filterCat} onChange={(e) => setFilterCat(e.target.value)} className="input-dark !w-auto">
          <option value="all">All Categories</option>
          {(data?.categories || []).map((c: any) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value as any)} className="input-dark !w-auto">
          <option value="all">All Statuses</option>
          <option value="draft_imported">Draft (Pending Verification)</option>
          <option value="verified">Verified & Live</option>
        </select>
      </div>

      {/* Menu Table */}
      <div className="surface-card p-4 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 text-cream-300/70">
            <tr>
              <th className="py-2 pr-3">Item</th>
              <th className="py-2 pr-3">Category / Station</th>
              <th className="py-2 pr-3">Price (INR)</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {visibleItems.map((it: any) => (
              <tr key={it.id}>
                <td className="py-2.5 pr-3">
                  <div className="flex items-center gap-2.5">
                    {it.image_url && <img src={it.image_url} alt={it.name} className="h-8 w-8 rounded object-cover" />}
                    <div>
                      <div className="font-semibold text-cream-50">{it.name}</div>
                      {it.description && <div className="text-[11px] text-cream-300/60">{it.description}</div>}
                    </div>
                  </div>
                </td>
                <td className="py-2.5 pr-3">
                  <div>{it.category_name}</div>
                  <div className="text-[11px] text-cream-300/60">{it.station_name || 'Default'}</div>
                </td>
                <td className="py-2.5 pr-3 font-bold text-gold-400">{formatInr(it.base_price)}</td>
                <td className="py-2.5 pr-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] ${
                      it.verification_status === 'verified'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {it.verification_status === 'verified' ? 'Verified' : 'Draft'}
                  </span>
                  {!it.is_available && <span className="ml-1 text-[10px] text-red-400">(Out of Stock)</span>}
                </td>
                <td className="py-2.5 flex flex-wrap gap-1.5">
                  {it.verification_status === 'draft_imported' && (
                    <button
                      onClick={async () => {
                        await api.patch(`/api/menu/items/${it.id}`, { verificationStatus: 'verified' });
                        load();
                      }}
                      className="btn-gold !py-1 !px-2 text-[11px]"
                    >
                      Verify
                    </button>
                  )}
                  <button
                    onClick={async () => {
                      const p = window.prompt(`New price for ${it.name} (INR):`, String(it.base_price));
                      if (p !== null && !isNaN(Number(p))) {
                        await api.patch(`/api/menu/items/${it.id}`, { basePrice: Number(p) });
                        load();
                      }
                    }}
                    className="btn-dark !py-1 !px-2 text-[11px]"
                  >
                    Edit Price
                  </button>
                  <button
                    onClick={async () => {
                      await api.patch(`/api/menu/items/${it.id}`, { isAvailable: !it.is_available });
                      load();
                    }}
                    className="btn-dark !py-1 !px-2 text-[11px]"
                  >
                    {it.is_available ? 'Mark Out of Stock' : 'Restore Stock'}
                  </button>
                  <button
                    onClick={async () => {
                      await api.patch(`/api/menu/items/${it.id}`, { isFeatured: !it.is_featured });
                      load();
                    }}
                    className={`!py-1 !px-2 text-[11px] rounded-lg border ${
                      it.is_featured ? 'border-gold-500 text-gold-400' : 'border-white/15 text-cream-300'
                    }`}
                  >
                    <Star className="h-3 w-3 inline" />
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
                        const up = await api.upload(f, 'menu_item');
                        await api.patch(`/api/menu/items/${it.id}`, { imageUrl: up.file.public_url });
                        load();
                      }}
                    />
                  </label>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import { Coffee, Instagram, QrCode, Search, Sparkles } from 'lucide-react';
import { api, formatInr } from '../../lib/api';
import { INSTAGRAM_HANDLE, INSTAGRAM_URL } from '../../components/BrandUI';

export default function PublicMenuPage() {
  const [data, setData] = useState<{ categories: any[]; items: any[]; pendingDraftCount: number } | null>(null);
  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState<string>('all');

  useEffect(() => {
    api.get<any>('/api/public/menu').then(setData).catch(() => undefined);
  }, []);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    return data.items.filter((it) => {
      if (selectedCat !== 'all' && it.category_id !== selectedCat) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return it.name.toLowerCase().includes(q) || (it.description || '').toLowerCase().includes(q);
      }
      return true;
    });
  }, [data, search, selectedCat]);

  const groupedByCategory = useMemo(() => {
    const map = new Map<string, { categoryName: string; items: any[] }>();
    for (const item of filteredItems) {
      const existing = map.get(item.category_id);
      if (existing) existing.items.push(item);
      else map.set(item.category_id, { categoryName: item.category_name, items: [item] });
    }
    return Array.from(map.values());
  }, [filteredItems]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 space-y-8">
      {/* Multi-Tonal Editorial Menu Banner */}
      <div className="surface-card overflow-hidden grid lg:grid-cols-12 border-white/15">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.22em] text-copper-400 font-semibold">
              <Sparkles className="h-3.5 w-3.5" /> Taste of Rebellion&apos;s • <span className="font-script text-xl normal-case text-gold-300">premium!</span>
            </div>
            <h1 className="mt-2 font-display text-4xl sm:text-5xl font-bold text-cream-50">
              Artisan Cafe Menu
            </h1>
            <p className="mt-2 text-xs uppercase tracking-[0.2em] text-cream-300">
              Sip It • Bite It • Love It • Rebel With Taste
            </p>
            <p className="mt-3 text-sm text-cream-200 max-w-xl">
              Explore all 12 cafe categories. Seated at a table? Scan your table&apos;s QR code — your table number is detected automatically and your order goes straight to our kitchen.
            </p>
          </div>
          <div className="mt-5 flex flex-wrap gap-3 items-center">
            <div className="rounded-xl border border-turf-400/35 bg-turf-500/10 px-3.5 py-2 text-xs text-turf-400 flex items-center gap-2 font-medium">
              <QrCode className="h-4 w-4 shrink-0" />
              <span>Scan Table QR to Order Directly to Your Seat</span>
            </div>
            <a
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-copper-400 hover:underline"
            >
              <Instagram className="h-4 w-4" /> {INSTAGRAM_HANDLE}
            </a>
          </div>
        </div>
        <div className="lg:col-span-5 relative min-h-[220px]">
          <img
            src="/images/cafe-spread.jpg"
            alt="Taste of Rebellions Menu"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#12141A]/80 via-transparent to-transparent lg:block hidden" />
        </div>
      </div>

      {/* Search & Sticky Categories */}
      <div className="sticky top-[68px] z-30 bg-obsidian/95 backdrop-blur-md py-3 border-b border-white/10 space-y-3">
        <div className="relative max-w-md">
          <Search className="h-4 w-4 text-cream-300 absolute left-3.5 top-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search fries, momos, burgers, shakes, falooda..."
            className="input-dark pl-10"
          />
        </div>
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
          <button
            onClick={() => setSelectedCat('all')}
            className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
              selectedCat === 'all' ? 'bg-gold-500 text-[#120F0A]' : 'bg-charcoal text-cream-200 border border-white/10'
            }`}
          >
            All Categories
          </button>
          {(data?.categories || []).map((c) => (
            <button
              key={c.id}
              onClick={() => setSelectedCat(c.id)}
              className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                selectedCat === c.id ? 'bg-gold-500 text-[#120F0A]' : 'bg-charcoal text-cream-200 border border-white/10'
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>

      {/* Items */}
      {!data ? (
        <div className="text-sm text-cream-300">Loading menu...</div>
      ) : data.items.length === 0 ? (
        <div className="surface-card p-8 text-center">
          <Coffee className="h-10 w-10 text-gold-400 mx-auto mb-3" />
          <h3 className="font-display text-2xl font-bold text-cream-50">Menu Pending Owner Verification</h3>
          <p className="mt-2 text-sm text-cream-200 max-w-lg mx-auto">
            {data.pendingDraftCount > 0
              ? `${data.pendingDraftCount} menu items from Taste of Rebellion's menu are awaiting review & activation in Admin → Menu & Verification.`
              : 'No menu items are currently published.'}
          </p>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="surface-card p-8 text-center text-sm text-cream-200">
          No menu items match your search.
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          {groupedByCategory.map((group) => (
            <div key={group.categoryName} className="surface-card-gold p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-gold-500/30 pb-2.5">
                <h2 className="font-display text-2xl font-bold uppercase tracking-wider text-gold-400">
                  {group.categoryName}
                </h2>
                <span className="text-[11px] text-cream-300">{group.items.length} selections</span>
              </div>

              <div className="space-y-3">
                {group.items.map((item, idx) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl p-2 hover:bg-white/5 transition">
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <img
                        src={item.image_url || '/images/cafe-spread.jpg'}
                        alt={item.name}
                        className="h-14 w-14 rounded-xl object-cover shrink-0 border border-white/10 shadow-sm"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <span className="text-xs font-semibold text-copper-400">{idx + 1}.</span>
                          <span className="font-semibold text-sm text-cream-50 truncate">{item.name}</span>
                          {!item.is_available && (
                            <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-300 shrink-0">
                              Out of stock
                            </span>
                          )}
                          <span className="hidden sm:block flex-1 border-b border-dotted border-white/15 mx-1" />
                        </div>
                        {item.description && (
                          <p className="text-[11px] text-cream-300 ml-5 line-clamp-1">{item.description}</p>
                        )}
                      </div>
                    </div>
                    <div className="text-sm font-bold text-gold-300 shrink-0">
                      {formatInr(item.base_price)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Signature Menu Footer */}
      <div className="text-center pt-4 space-y-1">
        <div className="font-script text-3xl text-gold-400">Thank You! Visit Again</div>
        <div className="text-xs text-cream-300">
          Follow us on Instagram:{' '}
          <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer" className="text-gold-400 font-semibold hover:underline">
            {INSTAGRAM_HANDLE}
          </a>
        </div>
      </div>
    </div>
  );
}

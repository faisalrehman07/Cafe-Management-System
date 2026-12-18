import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Calendar,
  Car,
  Clock,
  Coffee,
  Instagram,
  MapPin,
  Megaphone,
  Phone,
  QrCode,
  Sparkles,
  Star,
  Trophy
} from 'lucide-react';
import { api, formatInr } from '../../lib/api';
import { INSTAGRAM_HANDLE, INSTAGRAM_URL } from '../../components/BrandUI';

export default function HomePage() {
  const [site, setSite] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/api/public/site')
      .then(setSite)
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  const profile = site?.businessProfile || {};
  const cms = site?.publicCms || {};
  const announcements: any[] = site?.announcements || [];
  const featuredItems: any[] = site?.featuredItems || [];
  const reviews: any[] = site?.reviews || [];
  const packages: any[] = site?.eventPackages || [];
  const gallery: Array<{ url: string; caption?: string }> = cms.gallery || [];
  const instagramUrl = profile.socials?.instagram || INSTAGRAM_URL;

  return (
    <div>
      {/* Announcements Ticker */}
      {announcements.length > 0 && (
        <div className="bg-copper-500/15 border-b border-copper-400/30 px-4 py-2.5">
          <div className="mx-auto max-w-7xl flex items-center gap-3 text-xs sm:text-sm text-cream-100">
            <Megaphone className="h-4 w-4 shrink-0 text-copper-400" />
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              {announcements.map((a) => (
                <span key={a.id}>
                  <strong className="text-gold-300">{a.title}:</strong> {a.body}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Multi-Tonal Luxury Split Hero Section */}
      <section className="relative overflow-hidden border-b border-white/10">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,_rgba(212,123,66,0.14),_transparent_50%),radial-gradient(ellipse_at_bottom_right,_rgba(16,185,129,0.10),_transparent_45%)]" />
        <div className="relative mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-20 grid gap-10 lg:grid-cols-12 items-center">
          <div className="lg:col-span-7">
            <div className="inline-flex items-center gap-2.5 rounded-full border border-white/15 bg-charcoal/80 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-cream-100">
              <span className="h-2 w-2 rounded-full bg-turf-400" />
              Taste of Rebellion&apos;s • Cafe &amp; Sports Arena
            </div>

            <h1 className="mt-5 font-display text-4xl font-bold tracking-tight text-cream-50 sm:text-6xl leading-[1.05]">
              {cms.hero_headline || 'Crafted Flavors. Floodlit Turf. Pure Adrenaline.'}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <span className="font-script text-3xl sm:text-4xl text-copper-400">premium!</span>
              <span className="text-xs uppercase tracking-[0.24em] text-cream-200">
                Sip It • Bite It • Love It • Rebel With Taste
              </span>
            </div>

            <p className="mt-5 text-base sm:text-lg text-cream-200 leading-relaxed max-w-2xl">
              {cms.hero_subheadline ||
                profile.introduction ||
                'Experience artisan cafe dining, championship-grade football & cricket turf, competitive RC car racing, and bespoke celebrations — all under one roof.'}
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/menu" className="btn-gold">
                <Coffee className="h-4 w-4" /> Explore Cafe Menu
              </Link>
              <Link
                to="/turf"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-turf-500/40 bg-turf-500/10 px-4 py-2.5 text-sm font-medium text-turf-400 transition hover:bg-turf-500/20"
              >
                <Trophy className="h-4 w-4" /> Book Turf
              </Link>
              <Link
                to="/rc-racing"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-copper-400/40 bg-copper-500/10 px-4 py-2.5 text-sm font-medium text-copper-400 transition hover:bg-copper-500/20"
              >
                <Car className="h-4 w-4" /> Explore RC Racing
              </Link>
              <Link to="/events" className="btn-dark">
                <Calendar className="h-4 w-4" /> Book an Event
              </Link>
            </div>

            {/* Table QR Quick Info + Instagram */}
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <div className="inline-flex items-center gap-2.5 rounded-xl border border-white/10 bg-charcoal/80 px-4 py-2.5 text-xs text-cream-200">
                <QrCode className="h-4 w-4 text-gold-400 shrink-0" />
                <span>Seated at the cafe? <strong className="text-cream-50">Scan your table QR</strong> to order directly.</span>
              </div>
              <a
                href={instagramUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-copper-400/35 bg-copper-500/10 px-4 py-2.5 text-xs font-semibold text-copper-400 hover:bg-copper-500/20 transition"
              >
                <Instagram className="h-4 w-4" /> {INSTAGRAM_HANDLE}
              </a>
            </div>
          </div>

          {/* Right Showcase Stack */}
          <div className="lg:col-span-5 grid gap-4">
            <div className="surface-card overflow-hidden p-2 border-white/15">
              <div className="relative rounded-xl overflow-hidden aspect-[16/10]">
                <img
                  src="/images/hero-arena.jpg"
                  alt="Taste of Rebellions Lounge & Floodlit Turf"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10]/90 via-black/25 to-transparent" />
                <div className="absolute bottom-3 left-3.5 right-3.5 flex items-end justify-between text-white">
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.2em] text-copper-400 font-semibold">Signature Kitchen &amp; Lounge</div>
                    <div className="font-display text-xl font-bold text-cream-50">Burgers, Sandwiches, Shakes &amp; Sundaes</div>
                  </div>
                  <Link to="/menu" className="rounded-lg bg-cream-50 px-3 py-1.5 text-[11px] font-bold text-obsidian hover:bg-gold-300 transition">
                    Menu →
                  </Link>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <Link to="/turf" className="surface-card overflow-hidden p-1.5 group hover:border-turf-400/40">
                <div className="relative rounded-xl overflow-hidden aspect-[4/3]">
                  <img
                    src="/images/turf-arena.jpg"
                    alt="Rebellions Sports Arena Floodlit Turf"
                    className="h-full w-full object-cover group-hover:scale-105 transition duration-500"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10]/90 to-transparent" />
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 text-white">
                    <div className="text-[10px] uppercase tracking-wider text-turf-400 font-semibold">Football &amp; Cricket</div>
                    <div className="font-display text-base font-bold text-cream-50">Floodlit Turf</div>
                  </div>
                </div>
              </Link>
              <Link to="/rc-racing" className="surface-card overflow-hidden p-1.5 group hover:border-copper-400/40">
                <div className="relative rounded-xl overflow-hidden aspect-[4/3]">
                  <img
                    src="/images/rc-circuit.jpg"
                    alt="Rebellions Off-Road RC Racing Circuit"
                    className="h-full w-full object-cover group-hover:scale-105 transition duration-500"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10]/90 to-transparent" />
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 text-white">
                    <div className="text-[10px] uppercase tracking-wider text-copper-400 font-semibold">1:10 &amp; 1:8 Scale</div>
                    <div className="font-display text-base font-bold text-cream-50">RC Racing</div>
                  </div>
                </div>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Four Core Experiences */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-10">
          <div>
            <div className="text-xs uppercase tracking-[0.22em] text-copper-400 font-semibold">Four Worlds, One Destination</div>
            <h2 className="mt-2 font-display text-3xl sm:text-4xl font-bold text-cream-50">Popular Experiences</h2>
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          {[
            {
              title: 'The Cafe Lounge',
              desc: 'Handcrafted burgers, grilled sandwiches, loaded fries, faloodas, shakes, and hot brews. Scan your table QR to order straight to your seat.',
              to: '/menu',
              cta: 'Browse Menu',
              icon: Coffee,
              accent: 'text-gold-400 border-gold-400/30 bg-gold-500/10',
              img: '/images/cafe-spread.jpg'
            },
            {
              title: 'Football & Cricket Turf',
              desc: 'FIFA-grade artificial grass arena with night floodlights, hourly & peak slots, and instant online booking confirmation.',
              to: '/turf',
              cta: 'Check Turf Slots',
              icon: Trophy,
              accent: 'text-turf-400 border-turf-400/30 bg-turf-500/10',
              img: '/images/turf-arena.jpg'
            },
            {
              title: 'RC Car Racing',
              desc: 'High-torque 1:10 & 1:8 scale buggies, drift cars, and monster trucks on our floodlit off-road circuit.',
              to: '/rc-racing',
              cta: 'Reserve Cars',
              icon: Car,
              accent: 'text-copper-400 border-copper-400/30 bg-copper-500/10',
              img: '/images/rc-circuit.jpg'
            },
            {
              title: 'Events & Celebrations',
              desc: 'Host unforgettable birthdays, team tournaments, and private gatherings combining turf, cafe lounge, and custom decor.',
              to: '/events',
              cta: 'Plan Your Event',
              icon: Sparkles,
              accent: 'text-cream-100 border-white/20 bg-white/10',
              img: null
            }
          ].map((exp) => {
            const Icon = exp.icon;
            return (
              <div key={exp.title} className="surface-card overflow-hidden flex flex-col justify-between hover:border-white/20 transition group">
                <div>
                  {exp.img ? (
                    <div className="h-40 overflow-hidden bg-graphite">
                      <img src={exp.img} alt={exp.title} className="h-full w-full object-cover group-hover:scale-105 transition duration-500" />
                    </div>
                  ) : (
                    <div className="h-40 bg-gradient-to-br from-copper-500/20 via-graphite to-charcoal flex items-center justify-center">
                      <Sparkles className="h-12 w-12 text-gold-300" />
                    </div>
                  )}
                  <div className="p-5">
                    <div className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border ${exp.accent}`}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <h3 className="mt-3 font-display text-2xl font-bold text-cream-50">{exp.title}</h3>
                    <p className="mt-2 text-sm text-cream-200 leading-relaxed">{exp.desc}</p>
                  </div>
                </div>
                <div className="px-5 pb-5">
                  <Link to={exp.to} className="inline-flex items-center gap-2 text-sm font-semibold text-cream-50 hover:text-gold-300 transition">
                    {exp.cta} <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Featured Food Items & Menu Card Showcase */}
      <section className="border-y border-white/10 bg-charcoal/50 py-16 px-4 sm:px-6">
        <div className="mx-auto max-w-7xl">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div>
              <div className="text-xs uppercase tracking-[0.22em] text-copper-400 font-semibold">From Our Kitchen &amp; Bar</div>
              <h2 className="mt-2 font-display text-3xl sm:text-4xl font-bold text-cream-50">Cafe Menu Showcase</h2>
            </div>
            <Link to="/menu" className="btn-outline-gold text-xs">
              View Full Menu <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="surface-card h-56 animate-pulse" />
              ))}
            </div>
          ) : featuredItems.length > 0 ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {featuredItems.map((item) => (
                <div key={item.id} className="surface-card overflow-hidden flex flex-col">
                  <div className="h-40 bg-graphite flex items-center justify-center overflow-hidden">
                    {item.image_url ? (
                      <img src={item.image_url} alt={item.name} className="h-full w-full object-cover" />
                    ) : (
                      <Coffee className="h-10 w-10 text-copper-400/50" />
                    )}
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="text-[11px] uppercase tracking-wider text-copper-400 font-semibold">{item.category_name}</div>
                      <h3 className="mt-1 font-semibold text-cream-50">{item.name}</h3>
                      {item.description && <p className="mt-1 text-xs text-cream-300 line-clamp-2">{item.description}</p>}
                    </div>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="text-base font-bold text-gold-300">{formatInr(item.base_price)}</span>
                      <Link to="/menu" className="text-xs text-cream-200 hover:text-gold-300">
                        View →
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="surface-card p-6 sm:p-8 space-y-6">
              <div className="grid gap-6 lg:grid-cols-12 items-center">
                <div className="lg:col-span-7 space-y-3">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-copper-400">
                    <QrCode className="h-4 w-4" /> Artisan Cafe Kitchen &amp; Table QR Ordering
                  </div>
                  <h3 className="font-display text-3xl font-bold text-cream-50">
                    12 Cafe Categories — Freshly Prepared to Order
                  </h3>
                  <p className="text-sm text-cream-200 leading-relaxed">
                    From crispy Peri Peri Fries &amp; Steamed Momos to Grilled Club Sandwiches, Smash Burgers, Spiced Cheese Maggie, Hot Masala Chai &amp; Espresso, Fresh Pressed Juices, Creamy Lassi, and Royal Faloodas.
                  </p>
                  <div className="pt-2 flex flex-wrap gap-3">
                    <Link to="/menu" className="btn-gold">
                      Browse Full Cafe Menu
                    </Link>
                    <a href={instagramUrl} target="_blank" rel="noreferrer" className="btn-dark">
                      <Instagram className="h-4 w-4 text-copper-400" /> {INSTAGRAM_HANDLE}
                    </a>
                  </div>
                </div>
                <div className="lg:col-span-5">
                  <img
                    src="/images/cafe-spread.jpg"
                    alt="Taste of Rebellions Cafe Menu Showcase"
                    className="rounded-xl border border-white/10 w-full h-56 object-cover shadow-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-white/10">
                {[
                  { title: 'Snacks & Momos', price: 'From ₹80', img: '/images/menu/snacks.jpg' },
                  { title: 'Classic Burgers', price: 'From ₹100', img: '/images/menu/burger.jpg' },
                  { title: 'Grilled Sandwiches', price: 'From ₹90', img: '/images/menu/sandwich.jpg' },
                  { title: 'Hot Drinks & Chai', price: 'From ₹20', img: '/images/menu/hot-drinks.jpg' },
                  { title: 'Masala Maggie', price: 'From ₹70', img: '/images/menu/maggie.jpg' },
                  { title: 'Falooda & Sundaes', price: 'From ₹130', img: '/images/menu/ice-creams.jpg' },
                  { title: 'Artisan Scoops', price: 'From ₹80', img: '/images/menu/scoops.jpg' },
                  { title: 'Lassi & Fresh Juices', price: 'From ₹50', img: '/images/menu/lassi.jpg' }
                ].map((dish) => (
                  <Link
                    key={dish.title}
                    to="/menu"
                    className="group rounded-xl border border-white/10 bg-obsidian/70 overflow-hidden hover:border-copper-400/50 transition"
                  >
                    <div className="h-28 overflow-hidden">
                      <img src={dish.img} alt={dish.title} className="h-full w-full object-cover group-hover:scale-105 transition duration-500" />
                    </div>
                    <div className="p-2.5 flex items-center justify-between gap-1 text-xs">
                      <span className="font-semibold text-cream-50 truncate">{dish.title}</span>
                      <span className="text-gold-300 font-bold shrink-0">{dish.price}</span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Event Packages Preview */}
      {packages.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div>
              <div className="text-xs uppercase tracking-[0.22em] text-turf-400 font-semibold">Private Celebrations</div>
              <h2 className="mt-2 font-display text-3xl sm:text-4xl font-bold text-cream-50">Curated Event Packages</h2>
            </div>
            <Link to="/events" className="btn-outline-gold text-xs">
              Request Custom Quote <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {packages.map((pkg) => (
              <div key={pkg.id} className="surface-card p-5 flex flex-col justify-between hover:border-gold-400/35">
                <div>
                  <h3 className="font-display text-xl font-bold text-cream-50">{pkg.name}</h3>
                  <p className="mt-2 text-xs text-cream-200 leading-relaxed">{pkg.description}</p>
                  <div className="mt-3 text-xs text-cream-300">
                    Up to {pkg.max_guests} guests • {pkg.default_duration_hours} hrs
                  </div>
                </div>
                <div className="mt-5 pt-4 border-t border-white/10 flex items-center justify-between">
                  <span className="text-lg font-bold text-gold-300">
                    {Number(pkg.base_price) > 0 ? formatInr(pkg.base_price) : 'Custom Quote'}
                  </span>
                  <Link to="/events" className="text-xs font-semibold text-copper-400 hover:underline">
                    Inquire →
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Gallery */}
      {gallery.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
          <h2 className="font-display text-3xl font-bold text-cream-50 mb-6">Venue Gallery</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {gallery.map((g, idx) => (
              <div key={idx} className="surface-card overflow-hidden">
                <img src={g.url} alt={g.caption || 'Taste of Rebellions'} className="h-56 w-full object-cover" />
                {g.caption && <div className="p-3 text-xs text-cream-200">{g.caption}</div>}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Reviews & Contact Info */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 grid gap-8 lg:grid-cols-2">
        <div className="surface-card p-6 sm:p-8">
          <div className="text-xs uppercase tracking-[0.2em] text-copper-400 font-semibold">Guest Voices</div>
          <h2 className="mt-2 font-display text-3xl font-bold text-cream-50">Customer Reviews</h2>
          {reviews.length === 0 ? (
            <p className="mt-4 text-sm text-cream-200">
              Verified guest reviews from cafe diners, turf players, and RC racers appear here after visits.
            </p>
          ) : (
            <div className="mt-5 space-y-4">
              {reviews.slice(0, 4).map((rev) => (
                <div key={rev.id} className="rounded-xl border border-white/10 bg-graphite/40 p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-cream-50">{rev.customer_name || 'Guest'}</span>
                    <span className="inline-flex items-center gap-1 text-xs text-gold-300 font-semibold">
                      <Star className="h-3.5 w-3.5 fill-gold-400 text-gold-400" /> {rev.rating}/5
                    </span>
                  </div>
                  {rev.comment && <p className="mt-2 text-xs text-cream-200">{rev.comment}</p>}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="surface-card p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="text-xs uppercase tracking-[0.2em] text-turf-400 font-semibold">Find Us &amp; Connect</div>
            <h2 className="mt-2 font-display text-3xl font-bold text-cream-50">Visit Taste of Rebellion&apos;s</h2>
            <div className="mt-5 space-y-3 text-sm text-cream-200">
              <div className="flex items-start gap-3">
                <MapPin className="h-4 w-4 text-copper-400 shrink-0 mt-0.5" />
                <span>{profile.address || 'Configure venue address in Admin → Settings'}</span>
              </div>
              <div className="flex items-center gap-3">
                <Phone className="h-4 w-4 text-turf-400 shrink-0" />
                <span>{profile.phone || 'Configure venue phone in Admin → Settings'}</span>
              </div>
              <div className="flex items-start gap-3">
                <Clock className="h-4 w-4 text-gold-400 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <div>Mon–Thu: {profile.opening_hours?.monday || '07:00 AM – 11:00 PM'}</div>
                  <div>Fri–Sun: {profile.opening_hours?.saturday || '06:00 AM – 11:30 PM'}</div>
                </div>
              </div>
              <div className="pt-2">
                <a
                  href={instagramUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-copper-400 hover:underline"
                >
                  <Instagram className="h-4 w-4" /> Rebellions Sports Arena ({INSTAGRAM_HANDLE})
                </a>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-white/10 flex flex-wrap gap-3">
            <Link to="/contact" className="btn-outline-gold text-xs">
              Hours &amp; Map Details
            </Link>
            <Link to="/my-bookings" className="btn-dark text-xs">
              Check My Bookings
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

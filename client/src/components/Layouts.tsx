import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Calendar,
  Car,
  ChefHat,
  Coffee,
  CreditCard,
  FileText,
  Home,
  Instagram,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  QrCode,
  Receipt,
  Settings,
  Shield,
  ShoppingBag,
  Sparkles,
  Trophy,
  Users,
  X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { BrandCrest, INSTAGRAM_HANDLE, INSTAGRAM_URL } from './BrandUI';

export function CustomerLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profile, setProfile] = useState<any>({});

  useEffect(() => {
    api
      .get<any>('/api/public/site')
      .then((d) => setProfile(d.businessProfile || {}))
      .catch(() => undefined);
  }, []);

  const instagramUrl = profile.socials?.instagram || INSTAGRAM_URL;

  const navItems = [
    { to: '/', label: 'Home' },
    { to: '/menu', label: 'Cafe Menu' },
    { to: '/turf', label: 'Turf Booking' },
    { to: '/rc-racing', label: 'RC Racing' },
    { to: '/events', label: 'Events' },
    { to: '/my-bookings', label: 'My Bookings' },
    { to: '/contact', label: 'Contact' }
  ];

  return (
    <div className="min-h-screen flex flex-col bg-obsidian text-cream-100 pb-16 md:pb-0 transition-colors duration-200">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-obsidian/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <Link to="/">
            <BrandCrest />
          </Link>

          <nav className="hidden lg:flex items-center gap-6">
            {navItems.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.to === '/'}
                className={({ isActive }) =>
                  `text-sm font-medium transition ${
                    isActive ? 'text-gold-400 font-semibold' : 'text-cream-200 hover:text-gold-400'
                  }`
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <a
              href={instagramUrl}
              target="_blank"
              rel="noreferrer"
              title="Follow @rebellionssports on Instagram"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-charcoal px-3 py-2 text-xs font-medium text-cream-100 hover:border-copper-400/50 hover:text-gold-300 transition"
            >
              <Instagram className="h-3.5 w-3.5 text-copper-400" />
              <span className="hidden xl:inline">{INSTAGRAM_HANDLE}</span>
            </a>
            <Link to="/menu" className="hidden sm:inline-flex btn-gold !py-2 !px-4 text-xs">
              Order Food
            </Link>
            <Link to="/admin" className="hidden md:inline-flex btn-dark !py-2 !px-3.5 text-xs">
              Staff
            </Link>
            <button
              onClick={() => setMobileOpen(!mobileOpen)}
              className="lg:hidden rounded-xl border border-white/15 bg-charcoal p-2 text-cream-100"
              aria-label="Toggle Menu"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="lg:hidden border-t border-white/10 bg-charcoal px-4 py-4 space-y-2">
            {navItems.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.to === '/'}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `block rounded-xl px-3.5 py-2.5 text-sm font-medium ${
                    isActive ? 'bg-gold-500/15 text-gold-400' : 'text-cream-200 hover:bg-white/5'
                  }`
                }
              >
                {n.label}
              </NavLink>
            ))}
            <a
              href={instagramUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2 rounded-xl border border-gold-500/30 px-3.5 py-2.5 text-sm font-medium text-gold-400"
            >
              <Instagram className="h-4 w-4" /> Follow {INSTAGRAM_HANDLE} on Instagram
            </a>
            <Link
              to="/admin"
              onClick={() => setMobileOpen(false)}
              className="block rounded-xl border border-white/15 px-3.5 py-2.5 text-sm font-medium text-cream-100"
            >
              Staff & Owner Portal
            </Link>
          </div>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="border-t border-white/10 bg-charcoal py-12 px-4 sm:px-6 mt-16">
        <div className="mx-auto max-w-7xl grid gap-8 md:grid-cols-4">
          <div>
            <BrandCrest compact />
            <p className="mt-3 text-sm text-cream-200">
              {profile.introduction ||
                'Premium Cafe, Floodlit Football & Cricket Turf, RC Racing Circuit, and Private Celebration Destination.'}
            </p>
            <a
              href={instagramUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex items-center gap-2 rounded-xl border border-gold-500/40 bg-gold-500/10 px-3.5 py-2 text-xs font-semibold text-gold-400 hover:bg-gold-500/20 transition"
            >
              <Instagram className="h-4 w-4" /> {INSTAGRAM_HANDLE}
            </a>
          </div>
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-widest text-gold-400">Experiences</h4>
            <ul className="mt-3 space-y-2 text-sm text-cream-200">
              <li><Link to="/menu" className="hover:text-gold-400">Artisan Cafe & QR Ordering</Link></li>
              <li><Link to="/turf" className="hover:text-gold-400">Football & Cricket Turf</Link></li>
              <li><Link to="/rc-racing" className="hover:text-gold-400">RC Car Racing Circuit</Link></li>
              <li><Link to="/events" className="hover:text-gold-400">Birthdays & Private Events</Link></li>
            </ul>
          </div>
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-widest text-gold-400">Visit & Hours</h4>
            <p className="mt-3 text-sm text-cream-200">{profile.address || 'Venue address configurable in Admin'}</p>
            <p className="mt-2 text-sm text-cream-200">{profile.phone || ''}</p>
            <p className="mt-1 text-xs text-cream-300">
              Mon–Fri: {profile.opening_hours?.monday || '07:00 AM – 11:00 PM'}
            </p>
          </div>
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-widest text-gold-400">Quick Access</h4>
            <ul className="mt-3 space-y-2 text-sm text-cream-200">
              <li><Link to="/my-bookings" className="hover:text-gold-400">Track My Bookings</Link></li>
              <li><Link to="/contact" className="hover:text-gold-400">Contact & Map</Link></li>
              <li><Link to="/login" className="hover:text-gold-400">Staff Login</Link></li>
            </ul>
          </div>
        </div>
        <div className="mx-auto max-w-7xl mt-8 pt-6 border-t border-white/10 text-xs text-cream-300 flex flex-wrap justify-between gap-2">
          <span>© {new Date().getFullYear()} Taste of Rebellion&apos;s — Thank You! Visit Again.</span>
          <span>Currency: INR (₹) • Timezone: Asia/Kolkata</span>
        </div>
      </footer>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-white/10 bg-obsidian/95 backdrop-blur-md grid grid-cols-5 py-1.5">
        {[
          { to: '/', label: 'Home', icon: Home },
          { to: '/menu', label: 'Menu', icon: Coffee },
          { to: '/turf', label: 'Turf', icon: Trophy },
          { to: '/rc-racing', label: 'RC', icon: Car },
          { to: '/my-bookings', label: 'Bookings', icon: Calendar }
        ].map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center py-1 text-[10px] font-medium ${
                  isActive ? 'text-gold-400' : 'text-cream-300'
                }`
              }
            >
              <Icon className="h-4 w-4 mb-0.5" />
              {item.label}
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}

export function AdminLayout() {
  const { user, logout, hasPermission } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const sections = [
    {
      title: 'Operations',
      items: [
        { to: '/admin', label: 'Overview', icon: LayoutDashboard, perm: 'dashboard.view', end: true },
        { to: '/admin/pos', label: 'Counter POS', icon: ShoppingBag, perm: 'pos.manage' },
        { to: '/admin/kds', label: 'Kitchen Display', icon: ChefHat, perm: 'kds.update' },
        { to: '/admin/tables', label: 'Tables & QR Codes', icon: QrCode, perm: 'tables.manage' }
      ]
    },
    {
      title: 'Bookings & Arenas',
      items: [
        { to: '/admin/turf', label: 'Turf Bookings', icon: Trophy, perm: 'turf.view' },
        { to: '/admin/rc', label: 'RC Racing & Fleet', icon: Car, perm: 'rc.view' },
        { to: '/admin/events', label: 'Events & Packages', icon: Sparkles, perm: 'events.view' }
      ]
    },
    {
      title: 'Catalog & Stock',
      items: [
        { to: '/admin/menu', label: 'Menu & Verification', icon: Coffee, perm: 'menu.view' },
        { to: '/admin/inventory', label: 'Inventory & Recipes', icon: Package, perm: 'inventory.manage' }
      ]
    },
    {
      title: 'Finance & Accounts',
      items: [
        { to: '/admin/finance', label: 'Finance & Closing', icon: CreditCard, perm: 'finance.view' },
        { to: '/admin/invoices', label: 'Invoices & Bills', icon: Receipt, perm: 'finance.view' },
        { to: '/admin/analytics', label: 'BI Analytics', icon: BarChart3, perm: 'analytics.view' }
      ]
    },
    {
      title: 'Administration',
      items: [
        { to: '/admin/customers', label: 'Customers & CRM', icon: Users, perm: 'customers.view' },
        { to: '/admin/staff', label: 'Staff, Roles & Audit', icon: Shield, perm: 'staff.manage' },
        { to: '/admin/notifications', label: 'SMS & Notifications', icon: MessageSquare, perm: 'notifications.manage' },
        { to: '/admin/settings', label: 'Settings & CMS', icon: Settings, perm: 'settings.manage' }
      ]
    }
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex bg-obsidian text-cream-100 transition-colors duration-200">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 border-r border-white/10 bg-charcoal flex flex-col transition-transform lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
          <Link to="/admin" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-full border border-gold-500/60 bg-gradient-to-br from-[#1B1712] to-[#0B0A08] text-gold-400 font-display font-bold text-base">
              R
            </div>
            <div>
              <div className="text-sm font-bold tracking-wide text-cream-50">TOR Operations</div>
              <div className="text-[10px] text-gold-400 uppercase tracking-wider">Management Console</div>
            </div>
          </Link>
          <button onClick={() => setSidebarOpen(false)} className="lg:hidden text-cream-300">
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {sections.map((sec) => {
            const visibleItems = sec.items.filter((it) => hasPermission(it.perm));
            if (visibleItems.length === 0) return null;
            return (
              <div key={sec.title}>
                <div className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-cream-300">
                  {sec.title}
                </div>
                <div className="space-y-1">
                  {visibleItems.map((it) => {
                    const Icon = it.icon;
                    return (
                      <NavLink
                        key={it.to}
                        to={it.to}
                        end={it.end}
                        onClick={() => setSidebarOpen(false)}
                        className={({ isActive }) =>
                          `flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition ${
                            isActive
                              ? 'bg-gold-500/15 text-gold-400 border border-gold-500/35 font-semibold'
                              : 'text-cream-200 hover:bg-white/5 hover:text-cream-50'
                          }`
                        }
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{it.label}</span>
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Link to="/" className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-cream-200 hover:bg-white/5">
              <FileText className="h-3.5 w-3.5" /> Public Site
            </Link>
          </div>
          <div className="rounded-xl bg-obsidian/70 px-3 py-2.5 border border-white/10">
            <div className="text-xs font-semibold text-cream-50 truncate">{user?.fullName}</div>
            <div className="text-[11px] text-gold-400 truncate">{user?.roles.join(', ')}</div>
            <button
              onClick={handleLogout}
              className="mt-2 inline-flex items-center gap-1.5 text-xs text-red-400 hover:underline"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="lg:hidden flex items-center justify-between border-b border-white/10 bg-charcoal px-4 py-3">
          <button onClick={() => setSidebarOpen(true)} className="rounded-lg border border-white/15 p-2">
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-semibold text-gold-400">Taste of Rebellion&apos;s Admin</span>
          <div className="w-8" />
        </header>

        <main className="flex-1 p-4 sm:p-6 overflow-x-hidden">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

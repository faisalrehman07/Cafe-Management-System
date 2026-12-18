import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AdminLayout, CustomerLayout } from './components/Layouts';

import HomePage from './pages/public/HomePage';
import PublicMenuPage from './pages/public/PublicMenuPage';
import QrOrderPage from './pages/public/QrOrderPage';
import TurfBookingPage from './pages/public/TurfBookingPage';
import RcRacingPage from './pages/public/RcRacingPage';
import EventsPage from './pages/public/EventsPage';
import MyBookingsPage from './pages/public/MyBookingsPage';
import ContactPage from './pages/public/ContactPage';

import LoginPage from './pages/admin/LoginPage';
import AdminOverviewPage from './pages/admin/AdminOverviewPage';
import PosPage from './pages/admin/PosPage';
import KdsPage from './pages/admin/KdsPage';
import TablesQrPage from './pages/admin/TablesQrPage';
import TurfAdminPage from './pages/admin/TurfAdminPage';
import RcAdminPage from './pages/admin/RcAdminPage';
import EventsAdminPage from './pages/admin/EventsAdminPage';
import MenuAdminPage from './pages/admin/MenuAdminPage';
import InventoryAdminPage from './pages/admin/InventoryAdminPage';
import FinanceAdminPage from './pages/admin/FinanceAdminPage';
import InvoicesAdminPage from './pages/admin/InvoicesAdminPage';
import CustomersAdminPage from './pages/admin/CustomersAdminPage';
import AnalyticsAdminPage from './pages/admin/AnalyticsAdminPage';
import StaffAdminPage from './pages/admin/StaffAdminPage';
import NotificationsAdminPage from './pages/admin/NotificationsAdminPage';
import SettingsAdminPage from './pages/admin/SettingsAdminPage';

function ProtectedAdmin({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="min-h-screen bg-obsidian flex items-center justify-center text-cream-200">Loading workspace...</div>;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Standalone Mobile-First QR Ordering */}
          <Route path="/t/:token" element={<QrOrderPage />} />

          {/* Public Customer Website */}
          <Route element={<CustomerLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/menu" element={<PublicMenuPage />} />
            <Route path="/turf" element={<TurfBookingPage />} />
            <Route path="/rc-racing" element={<RcRacingPage />} />
            <Route path="/events" element={<EventsPage />} />
            <Route path="/my-bookings" element={<MyBookingsPage />} />
            <Route path="/contact" element={<ContactPage />} />
          </Route>

          {/* Staff Auth */}
          <Route path="/login" element={<LoginPage />} />

          {/* Internal Business Management & POS */}
          <Route
            path="/admin"
            element={
              <ProtectedAdmin>
                <AdminLayout />
              </ProtectedAdmin>
            }
          >
            <Route index element={<AdminOverviewPage />} />
            <Route path="pos" element={<PosPage />} />
            <Route path="kds" element={<KdsPage />} />
            <Route path="tables" element={<TablesQrPage />} />
            <Route path="turf" element={<TurfAdminPage />} />
            <Route path="rc" element={<RcAdminPage />} />
            <Route path="events" element={<EventsAdminPage />} />
            <Route path="menu" element={<MenuAdminPage />} />
            <Route path="inventory" element={<InventoryAdminPage />} />
            <Route path="finance" element={<FinanceAdminPage />} />
            <Route path="invoices" element={<InvoicesAdminPage />} />
            <Route path="customers" element={<CustomersAdminPage />} />
            <Route path="analytics" element={<AnalyticsAdminPage />} />
            <Route path="staff" element={<StaffAdminPage />} />
            <Route path="notifications" element={<NotificationsAdminPage />} />
            <Route path="settings" element={<SettingsAdminPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

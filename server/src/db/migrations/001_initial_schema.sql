-- Taste of Rebellions — Complete Relational PostgreSQL Schema
-- Uses built-in gen_random_uuid() (PostgreSQL 13+)

-- 1. MIGRATION TRACKING
CREATE TABLE IF NOT EXISTS schema_migrations (
  id SERIAL PRIMARY KEY,
  filename VARCHAR(255) UNIQUE NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. AUTH, STAFF, ROLES & PERMISSIONS
CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(80) UNIQUE NOT NULL,
  slug VARCHAR(80) UNIQUE NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(100) UNIQUE NOT NULL,
  module VARCHAR(60) NOT NULL,
  description TEXT
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(180) UNIQUE NOT NULL,
  phone VARCHAR(20),
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, role_id)
);

-- 3. CUSTOMERS
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(150) NOT NULL,
  phone VARCHAR(20) UNIQUE NOT NULL,
  email VARCHAR(180),
  preferences TEXT,
  loyalty_points INTEGER NOT NULL DEFAULT 0,
  sms_consent BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(LOWER(full_name));

-- 4. BUSINESS SETTINGS & PUBLIC CMS
CREATE TABLE IF NOT EXISTS business_settings (
  key VARCHAR(120) PRIMARY KEY,
  value JSONB NOT NULL,
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  category VARCHAR(50) NOT NULL DEFAULT 'general',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS uploaded_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  size_bytes INTEGER NOT NULL,
  category VARCHAR(60) NOT NULL DEFAULT 'general',
  public_url TEXT NOT NULL,
  uploaded_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. KITCHEN STATIONS & MENU
CREATE TABLE IF NOT EXISTS kitchen_stations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) UNIQUE NOT NULL,
  slug VARCHAR(80) UNIQUE NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS menu_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) UNIQUE NOT NULL,
  slug VARCHAR(120) UNIQUE NOT NULL,
  description TEXT,
  image_url TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS menu_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES menu_categories(id) ON DELETE RESTRICT,
  station_id UUID REFERENCES kitchen_stations(id) ON DELETE SET NULL,
  name VARCHAR(160) NOT NULL,
  description TEXT,
  image_url TEXT,
  base_price NUMERIC(10, 2) NOT NULL CHECK (base_price >= 0),
  dietary_type VARCHAR(20) NOT NULL DEFAULT 'unspecified' CHECK (dietary_type IN ('veg', 'non_veg', 'egg', 'unspecified')),
  prep_time_minutes INTEGER CHECK (prep_time_minutes IS NULL OR prep_time_minutes >= 0),
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  verification_status VARCHAR(30) NOT NULL DEFAULT 'draft_imported' CHECK (verification_status IN ('draft_imported', 'verified')),
  verified_by UUID REFERENCES users(id),
  verified_at TIMESTAMPTZ,
  display_order INTEGER NOT NULL DEFAULT 0,
  temp_unavailable_until TIMESTAMPTZ,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_menu_items_category ON menu_items(category_id);

CREATE TABLE IF NOT EXISTS menu_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  price_delta NUMERIC(10, 2) NOT NULL DEFAULT 0,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS menu_addons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0
);

-- 6. TABLES, QR CODES & DINING SESSIONS
CREATE TABLE IF NOT EXISTS tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_number VARCHAR(30) UNIQUE NOT NULL,
  name VARCHAR(100) NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 4 CHECK (capacity > 0),
  area VARCHAR(80) NOT NULL DEFAULT 'Main Cafe',
  status VARCHAR(30) NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'occupied', 'order_received', 'preparing', 'bill_requested', 'payment_pending', 'closed')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS table_qr_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id UUID NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
  token VARCHAR(128) UNIQUE NOT NULL,
  signature VARCHAR(128) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  scan_count INTEGER NOT NULL DEFAULT 0,
  last_scanned_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deactivated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_table_qr_token ON table_qr_codes(token) WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS dining_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_code VARCHAR(30) UNIQUE NOT NULL,
  table_id UUID REFERENCES tables(id) ON DELETE RESTRICT,
  session_type VARCHAR(20) NOT NULL DEFAULT 'dine_in' CHECK (session_type IN ('dine_in', 'takeaway')),
  status VARCHAR(30) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'bill_requested', 'finalized', 'closed')),
  allow_shared_ordering BOOLEAN NOT NULL DEFAULT TRUE,
  primary_customer_id UUID REFERENCES customers(id),
  guest_count INTEGER DEFAULT 1,
  opened_by UUID REFERENCES users(id),
  closed_by UUID REFERENCES users(id),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ,
  notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_dining_sessions_table_active ON dining_sessions(table_id) WHERE status IN ('active', 'bill_requested');

-- 7. ORDERS, ITEMS, KITCHEN TICKETS & CANCELLATION REQUESTS
CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number VARCHAR(30) UNIQUE NOT NULL,
  dining_session_id UUID NOT NULL REFERENCES dining_sessions(id) ON DELETE RESTRICT,
  round_number INTEGER NOT NULL DEFAULT 1,
  order_source VARCHAR(20) NOT NULL CHECK (order_source IN ('qr', 'pos')),
  order_type VARCHAR(20) NOT NULL CHECK (order_type IN ('dine_in', 'takeaway')),
  customer_id UUID REFERENCES customers(id),
  customer_name VARCHAR(150),
  customer_phone VARCHAR(20),
  idempotency_key VARCHAR(120) UNIQUE,
  status VARCHAR(30) NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'accepted', 'preparing', 'ready', 'served', 'cancelled', 'completed')),
  subtotal NUMERIC(10, 2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  discount_reason TEXT,
  tax_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  service_charge_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  grand_total NUMERIC(10, 2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_orders_session ON orders(dining_session_id);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id UUID REFERENCES menu_items(id) ON DELETE SET NULL,
  variant_id UUID REFERENCES menu_variants(id) ON DELETE SET NULL,
  station_id UUID REFERENCES kitchen_stations(id) ON DELETE SET NULL,
  item_name_snapshot VARCHAR(160) NOT NULL,
  variant_name_snapshot VARCHAR(100),
  unit_price NUMERIC(10, 2) NOT NULL,
  addons_unit_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  line_total NUMERIC(10, 2) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'accepted', 'preparing', 'ready', 'served', 'cancellation_requested', 'cancelled')),
  prep_notes TEXT,
  cancellable_until TIMESTAMPTZ,
  inventory_deducted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_status ON order_items(status);

CREATE TABLE IF NOT EXISTS order_item_addons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  addon_id UUID REFERENCES menu_addons(id) ON DELETE SET NULL,
  addon_name_snapshot VARCHAR(100) NOT NULL,
  price NUMERIC(10, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  order_item_id UUID REFERENCES order_items(id) ON DELETE CASCADE,
  previous_status VARCHAR(30),
  new_status VARCHAR(30) NOT NULL,
  changed_by UUID REFERENCES users(id),
  actor_type VARCHAR(20) NOT NULL DEFAULT 'staff' CHECK (actor_type IN ('customer', 'staff', 'system')),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cancellation_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  dining_session_id UUID NOT NULL REFERENCES dining_sessions(id) ON DELETE CASCADE,
  requested_by_customer VARCHAR(150),
  reason TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by UUID REFERENCES users(id),
  review_note TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS kitchen_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number VARCHAR(30) UNIQUE NOT NULL,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  station_id UUID REFERENCES kitchen_stations(id) ON DELETE SET NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'accepted', 'preparing', 'ready', 'served', 'cancelled')),
  priority VARCHAR(20) NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'high', 'rush')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. CENTRAL RESOURCE SCHEDULING ENGINE
CREATE TABLE IF NOT EXISTS resources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(150) NOT NULL,
  resource_type VARCHAR(40) NOT NULL CHECK (resource_type IN ('turf_field', 'rc_track', 'rc_car', 'event_area', 'other')),
  capacity INTEGER NOT NULL DEFAULT 1 CHECK (capacity > 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  in_maintenance BOOLEAN NOT NULL DEFAULT FALSE,
  maintenance_notes TEXT,
  open_time TIME NOT NULL DEFAULT '06:00:00',
  close_time TIME NOT NULL DEFAULT '23:00:00',
  booking_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  pricing_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS resource_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id UUID NOT NULL REFERENCES resources(id) ON DELETE RESTRICT,
  booking_kind VARCHAR(30) NOT NULL CHECK (booking_kind IN ('turf', 'rc', 'event', 'maintenance_block', 'manual_block')),
  reference_id UUID,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  status VARCHAR(30) NOT NULL DEFAULT 'hold' CHECK (status IN ('hold', 'pending', 'confirmed', 'checked_in', 'completed', 'cancelled', 'rejected', 'expired')),
  hold_expires_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_resource_time_valid CHECK (end_at > start_at)
);
CREATE INDEX IF NOT EXISTS idx_resource_bookings_lookup ON resource_bookings(resource_id, start_at, end_at, status);

-- 9. TURF BOOKING MODULE
CREATE TABLE IF NOT EXISTS turf_fields (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id UUID UNIQUE NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  sport_types TEXT[] NOT NULL DEFAULT ARRAY['football', 'cricket'],
  surface_type VARCHAR(80),
  dimensions VARCHAR(80),
  slot_duration_minutes INTEGER NOT NULL DEFAULT 60 CHECK (slot_duration_minutes >= 30),
  base_hourly_rate NUMERIC(10, 2) NOT NULL DEFAULT 1200,
  peak_hourly_rate NUMERIC(10, 2) NOT NULL DEFAULT 1500,
  peak_start_hour INTEGER NOT NULL DEFAULT 17,
  peak_end_hour INTEGER NOT NULL DEFAULT 22,
  advance_percent NUMERIC(5, 2) NOT NULL DEFAULT 30,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS turf_pricing_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  turf_field_id UUID NOT NULL REFERENCES turf_fields(id) ON DELETE CASCADE,
  rule_type VARCHAR(30) NOT NULL CHECK (rule_type IN ('special_date', 'holiday', 'weekend', 'custom_hours')),
  specific_date DATE,
  day_of_week INTEGER CHECK (day_of_week IS NULL OR (day_of_week >= 0 AND day_of_week <= 6)),
  start_hour INTEGER,
  end_hour INTEGER,
  hourly_rate NUMERIC(10, 2) NOT NULL,
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  label VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS turf_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_ref VARCHAR(30) UNIQUE NOT NULL,
  turf_field_id UUID NOT NULL REFERENCES turf_fields(id) ON DELETE RESTRICT,
  resource_booking_id UUID REFERENCES resource_bookings(id) ON DELETE SET NULL,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  sport_type VARCHAR(30) NOT NULL CHECK (sport_type IN ('football', 'cricket')),
  booking_date DATE NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER NOT NULL,
  participants_count INTEGER DEFAULT 10,
  total_amount NUMERIC(10, 2) NOT NULL,
  discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  net_amount NUMERIC(10, 2) NOT NULL,
  advance_required NUMERIC(10, 2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('hold', 'pending', 'confirmed', 'checked_in', 'completed', 'cancelled', 'rejected', 'expired')),
  payment_status VARCHAR(20) NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partial', 'paid', 'refunded')),
  notes TEXT,
  checked_in_at TIMESTAMPTZ,
  checked_in_by UUID REFERENCES users(id),
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_turf_bookings_date ON turf_bookings(booking_date, turf_field_id);

-- 10. RC CAR RACING & RENTAL MODULE
CREATE TABLE IF NOT EXISTS rc_tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id UUID UNIQUE NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  max_concurrent_cars INTEGER NOT NULL DEFAULT 4 CHECK (max_concurrent_cars > 0),
  session_duration_minutes INTEGER NOT NULL DEFAULT 30,
  track_fee_per_session NUMERIC(10, 2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rc_cars (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id UUID UNIQUE NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  model_code VARCHAR(80),
  scale VARCHAR(30) DEFAULT '1:10',
  category VARCHAR(60) DEFAULT 'Off-Road Buggy',
  description TEXT,
  image_url TEXT,
  hourly_rate NUMERIC(10, 2) NOT NULL,
  half_hour_rate NUMERIC(10, 2) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'maintenance', 'damaged', 'retired')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rc_car_maintenance_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rc_car_id UUID NOT NULL REFERENCES rc_cars(id) ON DELETE CASCADE,
  log_type VARCHAR(30) NOT NULL CHECK (log_type IN ('damage', 'repair', 'routine_service', 'inspection')),
  description TEXT NOT NULL,
  cost NUMERIC(10, 2) NOT NULL DEFAULT 0,
  logged_by UUID REFERENCES users(id),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rc_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_ref VARCHAR(30) UNIQUE NOT NULL,
  rc_track_id UUID NOT NULL REFERENCES rc_tracks(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  booking_date DATE NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER NOT NULL,
  participants_count INTEGER NOT NULL DEFAULT 1,
  car_ids UUID[] NOT NULL,
  total_amount NUMERIC(10, 2) NOT NULL,
  discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  net_amount NUMERIC(10, 2) NOT NULL,
  paid_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'confirmed' CHECK (status IN ('hold', 'pending', 'confirmed', 'checked_in', 'completed', 'cancelled', 'rejected')),
  payment_status VARCHAR(20) NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partial', 'paid', 'refunded')),
  notes TEXT,
  checked_in_at TIMESTAMPTZ,
  checked_in_by UUID REFERENCES users(id),
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. EVENTS & CELEBRATION BOOKINGS
CREATE TABLE IF NOT EXISTS event_areas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id UUID UNIQUE NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  max_guests INTEGER NOT NULL DEFAULT 60,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS event_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(150) NOT NULL,
  slug VARCHAR(120) UNIQUE NOT NULL,
  scope_type VARCHAR(30) NOT NULL CHECK (scope_type IN ('turf_plus_cafe', 'cafe_only', 'turf_only', 'custom')),
  description TEXT,
  included_facilities TEXT[],
  included_food_options TEXT,
  decorations_included TEXT,
  default_duration_hours NUMERIC(4, 1) NOT NULL DEFAULT 3,
  base_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  deposit_percent NUMERIC(5, 2) NOT NULL DEFAULT 30,
  max_guests INTEGER NOT NULL DEFAULT 50,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS event_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_ref VARCHAR(30) UNIQUE NOT NULL,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  package_id UUID REFERENCES event_packages(id) ON DELETE SET NULL,
  scope_type VARCHAR(30) NOT NULL CHECK (scope_type IN ('turf_plus_cafe', 'cafe_only', 'turf_only', 'custom')),
  occasion VARCHAR(100) NOT NULL,
  event_date DATE NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  guest_count INTEGER NOT NULL CHECK (guest_count > 0),
  food_requirements TEXT,
  decoration_requirements TEXT,
  special_requests TEXT,
  quoted_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  additional_charges NUMERIC(10, 2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  net_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  deposit_required NUMERIC(10, 2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  quotation_notes TEXT,
  quotation_sent_at TIMESTAMPTZ,
  status VARCHAR(30) NOT NULL DEFAULT 'inquiry' CHECK (status IN ('inquiry', 'quoted', 'confirmed', 'checked_in', 'completed', 'cancelled', 'rejected')),
  payment_status VARCHAR(20) NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partial', 'paid', 'refunded')),
  resource_booking_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  checked_in_at TIMESTAMPTZ,
  checked_in_by UUID REFERENCES users(id),
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. INVOICES, PAYMENTS, REFUNDS & LEDGER
CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number VARCHAR(40) UNIQUE NOT NULL,
  business_section VARCHAR(20) NOT NULL CHECK (business_section IN ('cafe', 'turf', 'rc', 'events', 'other')),
  dining_session_id UUID REFERENCES dining_sessions(id) ON DELETE RESTRICT,
  turf_booking_id UUID REFERENCES turf_bookings(id) ON DELETE RESTRICT,
  rc_booking_id UUID REFERENCES rc_bookings(id) ON DELETE RESTRICT,
  event_booking_id UUID REFERENCES event_bookings(id) ON DELETE RESTRICT,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_name_snapshot VARCHAR(150),
  customer_phone_snapshot VARCHAR(20),
  business_snapshot JSONB NOT NULL,
  line_items_snapshot JSONB NOT NULL,
  gross_amount NUMERIC(12, 2) NOT NULL,
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  service_charge_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  net_total NUMERIC(12, 2) NOT NULL,
  paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  outstanding_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  payment_status VARCHAR(20) NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partial', 'paid', 'refunded', 'void')),
  status VARCHAR(20) NOT NULL DEFAULT 'finalized' CHECK (status IN ('draft', 'finalized', 'void', 'credited')),
  issued_date DATE NOT NULL,
  issued_by UUID REFERENCES users(id),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_invoice_dining_session ON invoices(dining_session_id) WHERE dining_session_id IS NOT NULL AND status != 'void';

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_ref VARCHAR(50) UNIQUE NOT NULL,
  business_section VARCHAR(20) NOT NULL CHECK (business_section IN ('cafe', 'turf', 'rc', 'events', 'other')),
  invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL,
  dining_session_id UUID REFERENCES dining_sessions(id) ON DELETE SET NULL,
  turf_booking_id UUID REFERENCES turf_bookings(id) ON DELETE SET NULL,
  rc_booking_id UUID REFERENCES rc_bookings(id) ON DELETE SET NULL,
  event_booking_id UUID REFERENCES event_bookings(id) ON DELETE SET NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  payment_type VARCHAR(20) NOT NULL DEFAULT 'full' CHECK (payment_type IN ('full', 'partial', 'advance', 'balance')),
  payment_method VARCHAR(30) NOT NULL CHECK (payment_method IN ('cash', 'upi', 'card', 'online_gateway', 'bank_transfer', 'other')),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  status VARCHAR(20) NOT NULL DEFAULT 'captured' CHECK (status IN ('pending', 'captured', 'failed', 'refunded')),
  gateway_order_id VARCHAR(120),
  gateway_payment_id VARCHAR(120) UNIQUE,
  gateway_signature VARCHAR(255),
  reference_number VARCHAR(120),
  payment_date DATE NOT NULL,
  recorded_by UUID REFERENCES users(id),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date, business_section);

CREATE TABLE IF NOT EXISTS refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  refund_ref VARCHAR(50) UNIQUE NOT NULL,
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL,
  business_section VARCHAR(20) NOT NULL CHECK (business_section IN ('cafe', 'turf', 'rc', 'events', 'other')),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  refund_method VARCHAR(30) NOT NULL CHECK (refund_method IN ('cash', 'upi', 'card', 'online_gateway', 'bank_transfer', 'other')),
  reason TEXT NOT NULL,
  refund_date DATE NOT NULL,
  processed_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS financial_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_ref VARCHAR(50) UNIQUE NOT NULL,
  transaction_date DATE NOT NULL,
  entry_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  entry_type VARCHAR(20) NOT NULL CHECK (entry_type IN ('revenue', 'advance', 'refund', 'expense', 'other_income')),
  business_section VARCHAR(20) NOT NULL CHECK (business_section IN ('cafe', 'turf', 'rc', 'events', 'other')),
  payment_method VARCHAR(30) NOT NULL CHECK (payment_method IN ('cash', 'upi', 'card', 'online_gateway', 'bank_transfer', 'other')),
  amount NUMERIC(12, 2) NOT NULL,
  tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  reference_type VARCHAR(40) NOT NULL,
  reference_id UUID,
  payment_id UUID REFERENCES payments(id) ON DELETE SET NULL,
  refund_id UUID REFERENCES refunds(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  staff_id UUID REFERENCES users(id),
  is_voided BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_fin_tx_date_section ON financial_transactions(transaction_date, business_section) WHERE is_voided = FALSE;

-- 13. EXPENSE MANAGEMENT & DAILY CASH CLOSING
CREATE TABLE IF NOT EXISTS expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) UNIQUE NOT NULL,
  slug VARCHAR(100) UNIQUE NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_ref VARCHAR(40) UNIQUE NOT NULL,
  title VARCHAR(180) NOT NULL,
  description TEXT,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  category_id UUID NOT NULL REFERENCES expense_categories(id) ON DELETE RESTRICT,
  business_section VARCHAR(20) NOT NULL CHECK (business_section IN ('cafe', 'turf', 'rc', 'events', 'other')),
  expense_date DATE NOT NULL,
  payment_method VARCHAR(30) NOT NULL CHECK (payment_method IN ('cash', 'upi', 'card', 'online_gateway', 'bank_transfer', 'other')),
  vendor_name VARCHAR(150),
  receipt_url TEXT,
  entered_by UUID NOT NULL REFERENCES users(id),
  updated_by UUID REFERENCES users(id),
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  archive_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date, business_section) WHERE is_archived = FALSE;

CREATE TABLE IF NOT EXISTS daily_closings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  closing_date DATE UNIQUE NOT NULL,
  opening_cash NUMERIC(12, 2) NOT NULL DEFAULT 0,
  cash_sales NUMERIC(12, 2) NOT NULL DEFAULT 0,
  cash_booking_collections NUMERIC(12, 2) NOT NULL DEFAULT 0,
  cash_refunds NUMERIC(12, 2) NOT NULL DEFAULT 0,
  cash_expenses NUMERIC(12, 2) NOT NULL DEFAULT 0,
  expected_closing_cash NUMERIC(12, 2) NOT NULL DEFAULT 0,
  actual_counted_cash NUMERIC(12, 2) NOT NULL,
  cash_variance NUMERIC(12, 2) NOT NULL DEFAULT 0,
  upi_collections NUMERIC(12, 2) NOT NULL DEFAULT 0,
  card_collections NUMERIC(12, 2) NOT NULL DEFAULT 0,
  online_collections NUMERIC(12, 2) NOT NULL DEFAULT 0,
  outstanding_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  notes TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'finalized' CHECK (status IN ('finalized', 'reopened')),
  closed_by UUID NOT NULL REFERENCES users(id),
  closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. INVENTORY & SUPPLIERS
CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(150) NOT NULL,
  contact_person VARCHAR(120),
  phone VARCHAR(20),
  email VARCHAR(150),
  address TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(150) UNIQUE NOT NULL,
  unit VARCHAR(30) NOT NULL,
  current_quantity NUMERIC(12, 3) NOT NULL DEFAULT 0,
  min_stock NUMERIC(12, 3) NOT NULL DEFAULT 0,
  purchase_cost NUMERIC(10, 2) NOT NULL DEFAULT 0,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  expiry_date DATE,
  allow_negative BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS recipes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  quantity_required NUMERIC(12, 3) NOT NULL CHECK (quantity_required > 0),
  UNIQUE (menu_item_id, inventory_item_id)
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  po_number VARCHAR(40) UNIQUE NOT NULL,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  quantity NUMERIC(12, 3) NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(10, 2) NOT NULL CHECK (unit_cost >= 0),
  total_cost NUMERIC(12, 2) NOT NULL,
  purchase_date DATE NOT NULL,
  notes TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  movement_type VARCHAR(30) NOT NULL CHECK (movement_type IN ('purchase', 'order_deduction', 'adjustment', 'wastage', 'return')),
  quantity_delta NUMERIC(12, 3) NOT NULL,
  balance_after NUMERIC(12, 3) NOT NULL,
  reference_type VARCHAR(40),
  reference_id UUID,
  notes TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. NOTIFICATIONS, SMS TEMPLATES, FEEDBACK & AUDIT LOGS
CREATE TABLE IF NOT EXISTS sms_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key VARCHAR(80) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  dlt_template_id VARCHAR(100),
  content TEXT NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  recipient_phone VARCHAR(20),
  channel VARCHAR(20) NOT NULL CHECK (channel IN ('sms', 'in_app')),
  event_key VARCHAR(80) NOT NULL,
  message_body TEXT NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'unconfigured', 'submitted', 'delivered', 'failed', 'skipped_no_consent')),
  provider VARCHAR(40),
  provider_message_id VARCHAR(120),
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  reference_type VARCHAR(40),
  reference_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id UUID NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL,
  status VARCHAR(30) NOT NULL,
  provider_response JSONB,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customer_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_name VARCHAR(150),
  business_section VARCHAR(20) NOT NULL CHECK (business_section IN ('cafe', 'turf', 'rc', 'events', 'general')),
  reference_id UUID,
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment TEXT,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  is_approved BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_email VARCHAR(180),
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id VARCHAR(100),
  before_data JSONB,
  after_data JSONB,
  metadata JSONB,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

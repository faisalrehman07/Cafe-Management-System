import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { db, closeDb } from './client.js';
import { runMigrations } from './migrate.js';
import { env } from '../config/env.js';

const PERMISSIONS: Array<{ code: string; module: string; description: string }> = [
  { code: 'dashboard.view', module: 'dashboard', description: 'View operational & overview dashboard' },
  { code: 'pos.manage', module: 'cafe', description: 'Create counter orders, manage tables, accept QR orders' },
  { code: 'pos.discount', module: 'cafe', description: 'Apply discounts to cafe orders' },
  { code: 'pos.cancel_approve', module: 'cafe', description: 'Approve or reject customer item cancellation requests' },
  { code: 'pos.finalize_bill', module: 'cafe', description: 'Finalize bills and close dining sessions' },
  { code: 'kds.update', module: 'cafe', description: 'View kitchen display and update item preparation status' },
  { code: 'tables.manage', module: 'cafe', description: 'Create/edit tables and manage table QR codes' },
  { code: 'menu.view', module: 'menu', description: 'View menu management and draft items' },
  { code: 'menu.manage', module: 'menu', description: 'Edit menu items, prices, verify drafts, manage categories' },
  { code: 'inventory.manage', module: 'inventory', description: 'Manage ingredients, stock movements, recipes, suppliers' },
  { code: 'turf.view', module: 'turf', description: 'View turf schedule and bookings' },
  { code: 'turf.manage', module: 'turf', description: 'Manage turf slots, check-in, confirm/reschedule/cancel bookings' },
  { code: 'rc.view', module: 'rc', description: 'View RC racing schedule and fleet' },
  { code: 'rc.manage', module: 'rc', description: 'Manage RC cars, tracks, maintenance, and bookings' },
  { code: 'events.view', module: 'events', description: 'View event inquiries and packages' },
  { code: 'events.manage', module: 'events', description: 'Create quotations, manage packages, confirm events' },
  { code: 'finance.view', module: 'finance', description: 'View daily/monthly financial reports and ledger' },
  { code: 'finance.expense_add', module: 'finance', description: 'Record daily business expenses' },
  { code: 'finance.expense_edit', module: 'finance', description: 'Edit or archive expenses with audit log' },
  { code: 'finance.closing', module: 'finance', description: 'Perform daily cash closing reconciliation' },
  { code: 'finance.closing_reopen', module: 'finance', description: 'Reopen or adjust finalized daily closings' },
  { code: 'finance.refund', module: 'finance', description: 'Process payment refunds and credit adjustments' },
  { code: 'finance.export', module: 'finance', description: 'Export PDF and Excel financial reports' },
  { code: 'customers.view', module: 'customers', description: 'View customer profiles and history' },
  { code: 'customers.manage', module: 'customers', description: 'Edit customer profiles and review feedback' },
  { code: 'analytics.view', module: 'analytics', description: 'View business intelligence and performance analytics' },
  { code: 'staff.manage', module: 'staff', description: 'Manage staff accounts, roles, permissions, and audit logs' },
  { code: 'notifications.manage', module: 'notifications', description: 'Manage SMS templates, logs, and notifications' },
  { code: 'settings.manage', module: 'settings', description: 'Configure business profile, tax, payment gateway, CMS' }
];

const ROLES: Array<{ name: string; slug: string; description: string; perms: string[] }> = [
  {
    name: 'Super Admin / Owner',
    slug: 'owner',
    description: 'Full unrestricted access to all modules, finances, staff, and configuration.',
    perms: PERMISSIONS.map((p) => p.code)
  },
  {
    name: 'Manager',
    slug: 'manager',
    description: 'Day-to-day operations, approvals, inventory, expenses, and financial reporting.',
    perms: PERMISSIONS.filter((p) => p.code !== 'staff.manage').map((p) => p.code)
  },
  {
    name: 'Receptionist',
    slug: 'receptionist',
    description: 'Front desk bookings, customer check-ins, and customer lookup.',
    perms: ['dashboard.view', 'turf.view', 'turf.manage', 'rc.view', 'rc.manage', 'events.view', 'customers.view']
  },
  {
    name: 'Counter Staff',
    slug: 'counter_staff',
    description: 'Manage QR and manual orders, active tables, bills, payments, and daily expenses.',
    perms: ['dashboard.view', 'pos.manage', 'pos.cancel_approve', 'pos.finalize_bill', 'tables.manage', 'finance.expense_add', 'customers.view']
  },
  {
    name: 'Waiter',
    slug: 'waiter',
    description: 'Take table orders, check order readiness, and serve items.',
    perms: ['dashboard.view', 'pos.manage', 'kds.update']
  },
  {
    name: 'Kitchen Staff',
    slug: 'kitchen_staff',
    description: 'View kitchen display tickets and update preparation status.',
    perms: ['kds.update']
  },
  {
    name: 'Cashier',
    slug: 'cashier',
    description: 'Finalize bills, record payments, add expenses, and perform daily cash closing.',
    perms: ['dashboard.view', 'pos.manage', 'pos.finalize_bill', 'finance.view', 'finance.expense_add', 'finance.closing', 'finance.export', 'customers.view']
  },
  {
    name: 'Turf Operator',
    slug: 'turf_operator',
    description: 'Manage turf schedule, check-in players, and block/reopen maintenance slots.',
    perms: ['dashboard.view', 'turf.view', 'turf.manage', 'customers.view']
  },
  {
    name: 'RC Operator',
    slug: 'rc_operator',
    description: 'Manage RC racing sessions, check-in drivers, and log car maintenance/damage.',
    perms: ['dashboard.view', 'rc.view', 'rc.manage', 'customers.view']
  },
  {
    name: 'Event Coordinator',
    slug: 'event_coordinator',
    description: 'Handle event inquiries, create quotations, manage packages and check-ins.',
    perms: ['dashboard.view', 'events.view', 'events.manage', 'turf.view', 'customers.view']
  }
];

// Exact menu transcription from Part 25 — saved as verified records matching the uploaded menu
const INITIAL_MENU: Array<{ category: string; stationSlug: string; imageUrl: string; items: Array<[string, number]> }> = [
  {
    category: 'Snacks',
    stationSlug: 'kitchen',
    imageUrl: '/images/menu/snacks.jpg',
    items: [
      ['French Fries', 90],
      ['Pepper Fries', 90],
      ['Peri Peri Fries', 120],
      ['Chicken Momos', 110],
      ['Veg Momos', 90],
      ['Paneer Momos', 110],
      ['Corn Cheese Nuggets', 110],
      ['Chicken Nuggets', 110],
      ['Bread Omelette Normal', 80],
      ['Bread Omelette with Cheese', 90]
    ]
  },
  {
    category: 'Classic Sandwich',
    stationSlug: 'kitchen',
    imageUrl: '/images/menu/sandwich.jpg',
    items: [
      ['Veg Grilled Sandwich', 90],
      ['Veg Cheese Sandwich', 110],
      ['Corn Cheese Sandwich', 120],
      ['Paneer Cheese Sandwich', 130],
      ['Egg Cheese Sandwich', 120],
      ['Chicken Cheese Sandwich', 140]
    ]
  },
  {
    category: 'Classic Burger',
    stationSlug: 'kitchen',
    imageUrl: '/images/menu/burger.jpg',
    items: [
      ['Veg Burger', 100],
      ['Veg Cheese Burger', 120],
      ['Egg Cheese Burger', 120],
      ['Paneer Cheese Burger', 140],
      ['Chicken Cheese Burger', 150]
    ]
  },
  {
    category: 'Hot Drinks',
    stationSlug: 'beverage',
    imageUrl: '/images/menu/hot-drinks.jpg',
    items: [
      ['Tea', 20],
      ['Lime Tea', 20],
      ['Coffee', 20],
      ['Hot Badam', 30],
      ['Horlicks', 30],
      ['Boost', 30]
    ]
  },
  {
    category: 'Taste of Ice Creams',
    stationSlug: 'dessert',
    imageUrl: '/images/menu/ice-creams.jpg',
    items: [
      ['Fruit Salad with Ice Cream', 150],
      ['Dilkhush', 160],
      ['Tropical Sunday', 160],
      ['Royal Falooda', 130],
      ['Kesar Falooda', 130],
      ['Death by Chocolate', 180],
      ['Gudbud', 150]
    ]
  },
  {
    category: 'Premium Ice Cream Scoops',
    stationSlug: 'dessert',
    imageUrl: '/images/menu/scoops.jpg',
    items: [
      ['Butterscotch', 90],
      ['Vanilla', 80],
      ['Black Current', 90],
      ['Pista', 90],
      ['Anjeer', 90],
      ['Chocolate', 90],
      ['Mango', 80]
    ]
  },
  {
    category: 'Maggie',
    stationSlug: 'kitchen',
    imageUrl: '/images/menu/maggie.jpg',
    items: [
      ['Plain Maggie', 70],
      ['Veg Maggie', 80],
      ['Ghee Maggie', 80],
      ['Cheese Maggie', 90],
      ['Egg Maggie', 90],
      ['Peri Peri Maggie', 90]
    ]
  },
  {
    category: 'Lassi',
    stationSlug: 'beverage',
    imageUrl: '/images/menu/lassi.jpg',
    items: [
      ['Sweet Lassi', 80],
      ['Salt Lassi', 70],
      ['Mango Lassi', 90]
    ]
  },
  {
    category: 'Fresh Juices',
    stationSlug: 'beverage',
    imageUrl: '/images/menu/juices.jpg',
    items: [
      ['Lemon', 50],
      ['Mint Lime', 50],
      ['Beetroot Lime', 60],
      ['Watermelon', 60],
      ['Muskmelon', 80],
      ['Pineapple', 80],
      ['Chikku', 80],
      ['Apple', 80]
    ]
  },
  {
    category: 'Fruit Shakes',
    stationSlug: 'beverage',
    imageUrl: '/images/menu/juices.jpg',
    items: [
      ['Mango', 90],
      ['Strawberry', 90],
      ['Apple', 90],
      ['Banana', 90],
      ['Chikku', 90],
      ['Muskmelon', 90],
      ['Anjeer', 110]
    ]
  },
  {
    category: 'Special Milk Shakes',
    stationSlug: 'beverage',
    imageUrl: '/images/menu/ice-creams.jpg',
    items: [
      ['Vanilla', 80],
      ['Butterscotch', 110],
      ['Chocolate', 90],
      ['Oreo', 90],
      ['Kit Kat', 90],
      ['Cold Coffee', 90],
      ['Cold Badam', 90]
    ]
  },
  {
    category: 'Seasonal',
    stationSlug: 'beverage',
    imageUrl: '/images/menu/lassi.jpg',
    items: [
      ['Mango Mastani', 140]
    ]
  }
];

function slugify(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function signTableToken(token: string): string {
  return crypto.createHmac('sha256', env.QR_TOKEN_SECRET).update(token).digest('hex');
}

export async function runSeed(): Promise<void> {
  await runMigrations();

  // 1. Permissions
  for (const perm of PERMISSIONS) {
    await db.query(
      `INSERT INTO permissions (code, module, description)
       VALUES ($1, $2, $3)
       ON CONFLICT (code) DO UPDATE SET module = EXCLUDED.module, description = EXCLUDED.description`,
      [perm.code, perm.module, perm.description]
    );
  }
  const permRows = await db.query<{ id: string; code: string }>('SELECT id, code FROM permissions');
  const permMap = new Map(permRows.rows.map((p) => [p.code, p.id]));

  // 2. Roles
  for (const role of ROLES) {
    const res = await db.query<{ id: string }>(
      `INSERT INTO roles (name, slug, description, is_system)
       VALUES ($1, $2, $3, TRUE)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description
       RETURNING id`,
      [role.name, role.slug, role.description]
    );
    const roleId = res.rows[0].id;
    for (const code of role.perms) {
      const permId = permMap.get(code);
      if (permId) {
        await db.query(
          `INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [roleId, permId]
        );
      }
    }
  }

  // 3. Initial Owner Account (if not present)
  const existingOwner = await db.query('SELECT id FROM users WHERE email = $1', [env.SEED_OWNER_EMAIL]);
  if (existingOwner.rowCount === 0) {
    const hash = await bcrypt.hash(env.SEED_OWNER_PASSWORD, 10);
    const userRes = await db.query<{ id: string }>(
      `INSERT INTO users (full_name, email, phone, password_hash, is_active)
       VALUES ($1, $2, $3, $4, TRUE) RETURNING id`,
      ['Taste of Rebellions Owner', env.SEED_OWNER_EMAIL, '+919000000000', hash]
    );
    const ownerRole = await db.query<{ id: string }>(`SELECT id FROM roles WHERE slug = 'owner'`);
    if (ownerRole.rowCount > 0) {
      await db.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [
        userRes.rows[0].id,
        ownerRole.rows[0].id
      ]);
    }
  }

  // 4. Kitchen Stations
  const stations = [
    { name: 'Main Kitchen', slug: 'kitchen', desc: 'Hot snacks, burgers, sandwiches, and maggie', order: 1 },
    { name: 'Beverage Counter', slug: 'beverage', desc: 'Hot drinks, fresh juices, lassi, and shakes', order: 2 },
    { name: 'Dessert Station', slug: 'dessert', desc: 'Ice creams, faloodas, and sundaes', order: 3 }
  ];
  const stationMap = new Map<string, string>();
  for (const st of stations) {
    const res = await db.query<{ id: string }>(
      `INSERT INTO kitchen_stations (name, slug, description, display_order)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [st.name, st.slug, st.desc, st.order]
    );
    stationMap.set(st.slug, res.rows[0].id);
  }

  // 5. Menu Categories & Draft Menu Items (Part 25)
  const existingCatCount = await db.query<{ count: string }>('SELECT COUNT(*) AS count FROM menu_categories');
  if (Number(existingCatCount.rows[0].count) === 0) {
    for (let cIdx = 0; cIdx < INITIAL_MENU.length; cIdx++) {
      const cat = INITIAL_MENU[cIdx];
      const catRes = await db.query<{ id: string }>(
        `INSERT INTO menu_categories (name, slug, image_url, display_order, is_visible)
         VALUES ($1, $2, $3, $4, TRUE) RETURNING id`,
        [cat.category, slugify(cat.category), cat.imageUrl, cIdx + 1]
      );
      const catId = catRes.rows[0].id;
      const stationId = stationMap.get(cat.stationSlug) || null;
      for (let iIdx = 0; iIdx < cat.items.length; iIdx++) {
        const [itemName, price] = cat.items[iIdx];
        const itemImageUrl = `/images/items/${slugify(cat.category)}--${slugify(itemName)}.jpg`;
        await db.query(
          `INSERT INTO menu_items (
            category_id, station_id, name, image_url, base_price, dietary_type,
            is_available, is_enabled, verification_status, verified_at, display_order
          ) VALUES ($1, $2, $3, $4, $5, 'unspecified', TRUE, TRUE, 'verified', NOW(), $6)`,
          [catId, stationId, itemName, itemImageUrl, price, iIdx + 1]
        );
      }
    }
  } else {
    // Backfill individual item photos for seeded categories/items
    for (const cat of INITIAL_MENU) {
      await db.query(
        `UPDATE menu_categories SET image_url = $2 WHERE slug = $1 AND COALESCE(image_url, '') = ''`,
        [slugify(cat.category), cat.imageUrl]
      );
      for (const [itemName] of cat.items) {
        const itemImageUrl = `/images/items/${slugify(cat.category)}--${slugify(itemName)}.jpg`;
        await db.query(
          `UPDATE menu_items mi SET image_url = $3
           FROM menu_categories mc
           WHERE mi.category_id = mc.id AND mc.slug = $1 AND mi.name = $2
             AND (COALESCE(mi.image_url, '') = '' OR mi.image_url LIKE '/images/menu/%')`,
          [slugify(cat.category), itemName, itemImageUrl]
        );
      }
    }
  }

  // 6. Default Cafe Tables & Signed QR Codes (T1..T8)
  const existingTables = await db.query<{ count: string }>('SELECT COUNT(*) AS count FROM tables');
  if (Number(existingTables.rows[0].count) === 0) {
    for (let i = 1; i <= 8; i++) {
      const tNum = `T${i}`;
      const tRes = await db.query<{ id: string }>(
        `INSERT INTO tables (table_number, name, capacity, area) VALUES ($1, $2, $3, $4) RETURNING id`,
        [tNum, `Table ${i}`, i <= 4 ? 4 : 6, i <= 6 ? 'Main Lounge' : 'Turfside Patio']
      );
      const token = `tor_${crypto.randomBytes(16).toString('hex')}`;
      const signature = signTableToken(token);
      await db.query(
        `INSERT INTO table_qr_codes (table_id, token, signature, is_active) VALUES ($1, $2, $3, TRUE)`,
        [tRes.rows[0].id, token, signature]
      );
    }
  }

  // 7. Central Resources: Turf Fields, RC Track, RC Cars, Event Area & Packages
  const existingResources = await db.query<{ count: string }>('SELECT COUNT(*) AS count FROM resources');
  if (Number(existingResources.rows[0].count) === 0) {
    // Turf Arena 1
    const turfRes = await db.query<{ id: string }>(
      `INSERT INTO resources (name, resource_type, capacity, open_time, close_time)
       VALUES ('Rebellion Arena Turf 1', 'turf_field', 1, '06:00:00', '23:00:00') RETURNING id`
    );
    await db.query(
      `INSERT INTO turf_fields (resource_id, name, sport_types, surface_type, dimensions, slot_duration_minutes, base_hourly_rate, peak_hourly_rate, peak_start_hour, peak_end_hour, advance_percent)
       VALUES ($1, 'Rebellion Arena Turf 1', ARRAY['football', 'cricket'], 'FIFA-grade Artificial Grass', '100ft x 60ft', 60, 1200, 1600, 17, 22, 30)`,
      [turfRes.rows[0].id]
    );

    // RC Track
    const rcTrackRes = await db.query<{ id: string }>(
      `INSERT INTO resources (name, resource_type, capacity, open_time, close_time)
       VALUES ('Rebellion Off-Road & Drift Circuit', 'rc_track', 4, '10:00:00', '22:00:00') RETURNING id`
    );
    await db.query(
      `INSERT INTO rc_tracks (resource_id, name, description, max_concurrent_cars, session_duration_minutes, track_fee_per_session)
       VALUES ($1, 'Rebellion Off-Road & Drift Circuit', 'Multi-terrain floodlit RC racing circuit with lap timing markers and banked turns.', 4, 30, 0)`,
      [rcTrackRes.rows[0].id]
    );

    // RC Cars
    const rcCarsSeed = [
      { name: 'Apex Baja 4x4 Buggy', code: 'RC-01', scale: '1:10', cat: 'Off-Road Buggy', half: 350, hour: 600 },
      { name: 'Shadow Drift GT', code: 'RC-02', scale: '1:10', cat: 'Street Drift', half: 350, hour: 600 },
      { name: 'Titan Monster Truck', code: 'RC-03', scale: '1:8', cat: 'Monster Truck', half: 450, hour: 800 },
      { name: 'Nitrous Rally Spec', code: 'RC-04', scale: '1:10', cat: 'Rally Car', half: 400, hour: 700 }
    ];
    for (const car of rcCarsSeed) {
      const carRes = await db.query<{ id: string }>(
        `INSERT INTO resources (name, resource_type, capacity, open_time, close_time)
         VALUES ($1, 'rc_car', 1, '10:00:00', '22:00:00') RETURNING id`,
        [car.name]
      );
      await db.query(
        `INSERT INTO rc_cars (resource_id, name, model_code, scale, category, half_hour_rate, hourly_rate, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'available')`,
        [carRes.rows[0].id, car.name, car.code, car.scale, car.cat, car.half, car.hour]
      );
    }

    // Event Area
    const evAreaRes = await db.query<{ id: string }>(
      `INSERT INTO resources (name, resource_type, capacity, open_time, close_time)
       VALUES ('Personalized Cafe Celebration Zone', 'event_area', 1, '09:00:00', '23:30:00') RETURNING id`
    );
    await db.query(
      `INSERT INTO event_areas (resource_id, name, description, max_guests)
       VALUES ($1, 'Personalized Cafe Celebration Zone', 'Private charcoal-and-gold lounge zone with dedicated audio, lighting, and catering service.', 60)`,
      [evAreaRes.rows[0].id]
    );

    // Event Packages
    const packages = [
      {
        name: 'Grand Rebellion Celebration (Turf + Cafe)',
        slug: 'turf-plus-cafe',
        scope: 'turf_plus_cafe',
        desc: 'Exclusive access to Rebellion Arena Turf plus personalized Cafe Celebration Zone for birthdays, tournaments, and private parties.',
        facilities: ['Rebellion Arena Turf 1', 'Personalized Cafe Celebration Zone', 'Dedicated Sound & Lighting'],
        food: 'Custom cafe menu platter & refreshment packages configurable per guest count.',
        decor: 'Standard celebration setup included; custom themes quoted separately.',
        hours: 3,
        price: 8500,
        guests: 50
      },
      {
        name: 'Cafe Lounge Private Celebration',
        slug: 'cafe-only',
        scope: 'cafe_only',
        desc: 'Private reservation of the Personalized Cafe Celebration Zone ideal for birthdays, family gatherings, and team mixers.',
        facilities: ['Personalized Cafe Celebration Zone', 'Dedicated Service Staff'],
        food: 'Curated snacks, burgers, shakes, and ice creams billed as per selection.',
        decor: 'Table centerpiece & ambient celebration lighting.',
        hours: 3,
        price: 4000,
        guests: 40
      },
      {
        name: 'Turf Exclusive Tournament / Party',
        slug: 'turf-only',
        scope: 'turf_only',
        desc: 'Private multi-hour turf reservation for corporate matches, birthday football/cricket events, and group championships.',
        facilities: ['Rebellion Arena Turf 1', 'Match Equipment & Scoreboard'],
        food: 'Optional sideline hydration & snacks on request.',
        decor: 'Event banner setup permitted.',
        hours: 3,
        price: 4500,
        guests: 30
      },
      {
        name: 'Custom Bespoke Event',
        slug: 'custom',
        scope: 'custom',
        desc: 'Tailored multi-zone event combining cafe, turf, and RC racing circuit according to your exact guest plan.',
        facilities: ['Configurable Facilities'],
        food: 'Bespoke menu quotation.',
        decor: 'Bespoke decoration setup.',
        hours: 4,
        price: 0,
        guests: 60
      }
    ];
    for (const pkg of packages) {
      await db.query(
        `INSERT INTO event_packages (name, slug, scope_type, description, included_facilities, included_food_options, decorations_included, default_duration_hours, base_price, deposit_percent, max_guests)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 30, $10)`,
        [pkg.name, pkg.slug, pkg.scope, pkg.desc, pkg.facilities, pkg.food, pkg.decor, pkg.hours, pkg.price, pkg.guests]
      );
    }
  }

  // 8. Expense Categories
  const expCats = [
    'Food ingredients', 'Beverages', 'Electricity', 'Water', 'Internet',
    'Staff salary', 'Maintenance', 'Equipment', 'Cleaning', 'Supplies',
    'Decorations', 'Marketing', 'Repairs', 'Other'
  ];
  for (const name of expCats) {
    await db.query(
      `INSERT INTO expense_categories (name, slug) VALUES ($1, $2) ON CONFLICT (slug) DO NOTHING`,
      [name, slugify(name)]
    );
  }

  // 9. Business Settings (all configurable by owner — no fake GSTIN)
  const defaultSettings: Record<string, unknown> = {
    business_profile: {
      name: "Taste of Rebellion's",
      tagline: 'SIP IT. BITE IT. LOVE IT. REBEL WITH TASTE.',
      introduction: 'Where specialty cafe craft meets floodlit football & cricket turf, high-speed RC racing, and unforgettable private celebrations.',
      address: 'Configure your venue address in Admin → Settings',
      phone: 'Configure business phone in Admin → Settings',
      email: 'contact@tasteofrebellions.in',
      website: '',
      gstin: '',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      opening_hours: {
        monday: '07:00 AM – 11:00 PM',
        tuesday: '07:00 AM – 11:00 PM',
        wednesday: '07:00 AM – 11:00 PM',
        thursday: '07:00 AM – 11:00 PM',
        friday: '07:00 AM – 11:30 PM',
        saturday: '06:00 AM – 11:30 PM',
        sunday: '06:00 AM – 11:30 PM'
      },
      socials: {
        instagram: 'https://www.instagram.com/rebellionssports/',
        instagram_handle: '@rebellionssports',
        facebook: '',
        youtube: '',
        google_maps_url: ''
      }
    },
    tax_and_billing: {
      tax_enabled: false,
      tax_label: 'GST',
      tax_rate_percent: 5,
      service_charge_enabled: false,
      service_charge_percent: 0,
      invoice_prefix: 'TOR-INV',
      invoice_footer_note: 'Thank you for visiting Taste of Rebellions!'
    },
    ordering_rules: {
      qr_cancellation_window_seconds: 120,
      allow_shared_table_ordering: true,
      require_otp_for_qr_orders: false,
      deduct_inventory_on_status: 'served'
    },
    booking_rules: {
      turf_hold_minutes: 10,
      rc_hold_minutes: 10,
      cancellation_policy: 'Cancellations made at least 24 hours prior to the slot are eligible for rescheduling or refund review.'
    },
    public_cms: {
      hero_headline: 'Crafted Flavors. Floodlit Turf. Pure Adrenaline.',
      hero_subheadline: 'Experience artisan cafe dining, championship-grade football & cricket turf, competitive RC car racing, and bespoke celebrations — all under one roof.',
      banners: [],
      gallery: []
    }
  };

  for (const [key, value] of Object.entries(defaultSettings)) {
    await db.query(
      `INSERT INTO business_settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO NOTHING`,
      [key, JSON.stringify(value)]
    );
  }

  // Ensure Instagram URL from brand profile is populated if currently blank
  await db.query(
    `UPDATE business_settings
     SET value = jsonb_set(
       jsonb_set(value, '{socials,instagram}', '"https://www.instagram.com/rebellionssports/"'::jsonb, true),
       '{socials,instagram_handle}', '"@rebellionssports"'::jsonb, true
     )
     WHERE key = 'business_profile' AND COALESCE(value->'socials'->>'instagram', '') = ''`
  );

  // 10. SMS Templates (with DLT template ID placeholders)
  const smsTemplates = [
    ['order_confirmed', 'Order Confirmation', 'Hi {{name}}, your order {{order_number}} at Taste of Rebellions has been received. Track live status via your table link.'],
    ['order_ready', 'Order Ready', 'Hi {{name}}, your order {{order_number}} is ready to be served at Taste of Rebellions!'],
    ['booking_confirmed', 'Booking Confirmed', 'Hi {{name}}, your {{section}} booking {{booking_ref}} on {{date}} ({{time}}) is confirmed.'],
    ['booking_rejected', 'Booking Rejected', 'Hi {{name}}, we could not confirm booking {{booking_ref}}. Reason: {{reason}}.'],
    ['booking_rescheduled', 'Booking Rescheduled', 'Hi {{name}}, your booking {{booking_ref}} has been rescheduled to {{date}} ({{time}}).'],
    ['event_quotation', 'Event Quotation Sent', 'Hi {{name}}, your event quotation for {{booking_ref}} (₹{{amount}}) is ready.'],
    ['payment_received', 'Payment Received', 'Hi {{name}}, we received ₹{{amount}} via {{method}} for {{ref}}. Thank you!'],
    ['payment_reminder', 'Payment Reminder', 'Hi {{name}}, reminder for pending balance of ₹{{amount}} on {{ref}} at Taste of Rebellions.'],
    ['invoice_ready', 'Invoice Available', 'Hi {{name}}, invoice {{invoice_number}} (₹{{amount}}) is now ready at Taste of Rebellions.']
  ];
  for (const [key, name, content] of smsTemplates) {
    await db.query(
      `INSERT INTO sms_templates (event_key, name, content) VALUES ($1, $2, $3) ON CONFLICT (event_key) DO NOTHING`,
      [key, name, content]
    );
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  runSeed()
    .then(async () => {
      console.log('Seed completed successfully.');
      await closeDb();
    })
    .catch(async (err) => {
      console.error('Seed failed:', err);
      await closeDb();
      process.exit(1);
    });
}

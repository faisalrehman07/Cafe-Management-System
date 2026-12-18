import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/client.js';
import { asyncHandler, HttpError } from '../utils/httpError.js';
import { getAllSettings } from '../services/settingsService.js';
import { normalizeIndianPhone } from '../services/customerService.js';
import { rateLimit } from '../middleware/rateLimit.js';
import {
  createRazorpayOrder,
  getPaymentGatewayStatus,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature
} from '../services/paymentGatewayService.js';
import { recordPayment } from '../services/financeService.js';

export const publicRouter = Router();

publicRouter.get(
  '/site',
  asyncHandler(async (_req, res) => {
    const [settings, announcements, featuredItems, reviews, turfFields, rcCars, eventPackages] = await Promise.all([
      getAllSettings(),
      db.query(
        `SELECT * FROM announcements
         WHERE is_active = TRUE
           AND (starts_at IS NULL OR starts_at <= NOW())
           AND (ends_at IS NULL OR ends_at >= NOW())
         ORDER BY created_at DESC LIMIT 10`
      ),
      db.query(
        `SELECT mi.*, mc.name AS category_name
         FROM menu_items mi
         JOIN menu_categories mc ON mc.id = mi.category_id
         WHERE mi.is_featured = TRUE AND mi.is_enabled = TRUE AND mi.is_available = TRUE
           AND mi.is_archived = FALSE AND mi.verification_status = 'verified'
         ORDER BY mi.display_order ASC LIMIT 8`
      ),
      db.query(
        `SELECT id, customer_name, business_section, rating, comment, created_at
         FROM customer_feedback
         WHERE is_approved = TRUE
         ORDER BY is_featured DESC, created_at DESC LIMIT 12`
      ),
      db.query('SELECT * FROM turf_fields WHERE is_active = TRUE ORDER BY name ASC'),
      db.query(`SELECT * FROM rc_cars WHERE is_active = TRUE ORDER BY name ASC`),
      db.query(`SELECT * FROM event_packages WHERE is_active = TRUE ORDER BY base_price ASC`)
    ]);

    res.json({
      businessProfile: settings.business_profile || {},
      publicCms: settings.public_cms || {},
      bookingRules: settings.booking_rules || {},
      taxAndBilling: settings.tax_and_billing || {},
      announcements: announcements.rows,
      featuredItems: featuredItems.rows,
      reviews: reviews.rows,
      turfFields: turfFields.rows,
      rcCars: rcCars.rows,
      eventPackages: eventPackages.rows,
      paymentGateway: getPaymentGatewayStatus()
    });
  })
);

publicRouter.get(
  '/menu',
  asyncHandler(async (req, res) => {
    const includeDrafts = false; // Customer-facing menu NEVER exposes unverified drafts
    const [categories, items, variants, addons, draftCountRes] = await Promise.all([
      db.query(
        `SELECT * FROM menu_categories
         WHERE is_visible = TRUE AND is_archived = FALSE
         ORDER BY display_order ASC, name ASC`
      ),
      db.query(
        `SELECT mi.*, mc.name AS category_name, ks.name AS station_name, ks.slug AS station_slug
         FROM menu_items mi
         JOIN menu_categories mc ON mc.id = mi.category_id
         LEFT JOIN kitchen_stations ks ON ks.id = mi.station_id
         WHERE mi.is_enabled = TRUE AND mi.is_archived = FALSE
           AND mc.is_visible = TRUE AND mc.is_archived = FALSE
           AND ($1::boolean OR mi.verification_status = 'verified')
         ORDER BY mc.display_order ASC, mi.display_order ASC, mi.name ASC`,
        [includeDrafts]
      ),
      db.query('SELECT * FROM menu_variants WHERE is_available = TRUE ORDER BY display_order ASC, name ASC'),
      db.query('SELECT * FROM menu_addons WHERE is_available = TRUE ORDER BY display_order ASC, name ASC'),
      db.query<{ count: string }>(
        `SELECT COUNT(*) AS count FROM menu_items WHERE verification_status = 'draft_imported' AND is_archived = FALSE`
      )
    ]);

    const varMap = new Map<string, any[]>();
    for (const v of variants.rows) {
      const list = varMap.get(v.menu_item_id) || [];
      list.push(v);
      varMap.set(v.menu_item_id, list);
    }
    const addMap = new Map<string, any[]>();
    for (const a of addons.rows) {
      const list = addMap.get(a.menu_item_id) || [];
      list.push(a);
      addMap.set(a.menu_item_id, list);
    }

    res.json({
      categories: categories.rows,
      items: items.rows.map((item) => ({
        ...item,
        base_price: Number(item.base_price),
        variants: varMap.get(item.id) || [],
        addons: addMap.get(item.id) || []
      })),
      pendingDraftCount: Number(draftCountRes.rows[0].count)
    });
  })
);

publicRouter.post(
  '/my-bookings/lookup',
  rateLimit({ windowMs: 5 * 60 * 1000, max: 30, keyPrefix: 'my-bookings' }),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      phone: z.string().min(8),
      bookingRef: z.string().optional()
    });
    const body = schema.parse(req.body);
    const phone = normalizeIndianPhone(body.phone);

    const custRes = await db.query<{ id: string; full_name: string; phone: string }>(
      'SELECT id, full_name, phone FROM customers WHERE phone = $1',
      [phone]
    );
    if (custRes.rowCount === 0) {
      return res.json({ found: false, turfBookings: [], rcBookings: [], eventBookings: [], orders: [] });
    }
    const customer = custRes.rows[0];

    // Require either matching bookingRef or return masked non-sensitive booking status summaries
    const [turf, rc, events, orders] = await Promise.all([
      db.query(
        `SELECT tb.id, tb.booking_ref, tb.sport_type, tb.booking_date, tb.start_at, tb.end_at,
                tb.net_amount, tb.paid_amount, tb.status, tb.payment_status, tf.name AS turf_name
         FROM turf_bookings tb
         JOIN turf_fields tf ON tf.id = tb.turf_field_id
         WHERE tb.customer_id = $1 AND ($2::text IS NULL OR UPPER(tb.booking_ref) = UPPER($2))
         ORDER BY tb.start_at DESC LIMIT 20`,
        [customer.id, body.bookingRef || null]
      ),
      db.query(
        `SELECT rb.id, rb.booking_ref, rb.booking_date, rb.start_at, rb.end_at,
                rb.net_amount, rb.paid_amount, rb.status, rb.payment_status, rt.name AS track_name
         FROM rc_bookings rb
         JOIN rc_tracks rt ON rt.id = rb.rc_track_id
         WHERE rb.customer_id = $1 AND ($2::text IS NULL OR UPPER(rb.booking_ref) = UPPER($2))
         ORDER BY rb.start_at DESC LIMIT 20`,
        [customer.id, body.bookingRef || null]
      ),
      db.query(
        `SELECT eb.id, eb.booking_ref, eb.occasion, eb.scope_type, eb.event_date, eb.start_at, eb.end_at,
                eb.guest_count, eb.net_amount, eb.paid_amount, eb.deposit_required, eb.status, eb.payment_status,
                ep.name AS package_name
         FROM event_bookings eb
         LEFT JOIN event_packages ep ON ep.id = eb.package_id
         WHERE eb.customer_id = $1 AND ($2::text IS NULL OR UPPER(eb.booking_ref) = UPPER($2))
         ORDER BY eb.start_at DESC LIMIT 20`,
        [customer.id, body.bookingRef || null]
      ),
      db.query(
        `SELECT o.id, o.order_number, o.order_type, o.status, o.grand_total, o.created_at, t.table_number
         FROM orders o
         JOIN dining_sessions ds ON ds.id = o.dining_session_id
         LEFT JOIN tables t ON t.id = ds.table_id
         WHERE o.customer_id = $1
         ORDER BY o.created_at DESC LIMIT 20`,
        [customer.id]
      )
    ]);

    res.json({
      found: true,
      customerName: customer.full_name,
      turfBookings: turf.rows,
      rcBookings: rc.rows,
      eventBookings: events.rows,
      orders: orders.rows
    });
  })
);

publicRouter.post(
  '/feedback',
  rateLimit({ windowMs: 10 * 60 * 1000, max: 20, keyPrefix: 'feedback' }),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      customerName: z.string().min(2).max(120),
      businessSection: z.enum(['cafe', 'turf', 'rc', 'events', 'general']).default('general'),
      rating: z.number().int().min(1).max(5),
      comment: z.string().max(1000).optional()
    });
    const body = schema.parse(req.body);
    const ins = await db.query(
      `INSERT INTO customer_feedback (customer_name, business_section, rating, comment)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [body.customerName, body.businessSection, body.rating, body.comment || null]
    );
    res.status(201).json({ feedback: ins.rows[0] });
  })
);

publicRouter.post(
  '/razorpay/create-order',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        amountInr: z.number().positive(),
        receipt: z.string().min(2).max(40),
        notes: z.record(z.string()).optional()
      })
      .parse(req.body);

    const out = await createRazorpayOrder(body);
    if (!out.configured) {
      return res.status(503).json(out);
    }
    res.json(out);
  })
);

publicRouter.post(
  '/razorpay/verify',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        razorpayOrderId: z.string(),
        razorpayPaymentId: z.string(),
        razorpaySignature: z.string(),
        businessSection: z.enum(['cafe', 'turf', 'rc', 'events', 'other']),
        turfBookingId: z.string().uuid().optional(),
        rcBookingId: z.string().uuid().optional(),
        eventBookingId: z.string().uuid().optional(),
        invoiceId: z.string().uuid().optional(),
        amountInr: z.number().positive(),
        paymentType: z.enum(['full', 'partial', 'advance', 'balance']).default('advance')
      })
      .parse(req.body);

    const valid = verifyRazorpayPaymentSignature({
      razorpayOrderId: body.razorpayOrderId,
      razorpayPaymentId: body.razorpayPaymentId,
      razorpaySignature: body.razorpaySignature
    });
    if (!valid) {
      throw new HttpError(400, 'Payment signature verification failed', 'INVALID_PAYMENT_SIGNATURE');
    }

    const payment = await recordPayment({
      businessSection: body.businessSection,
      turfBookingId: body.turfBookingId,
      rcBookingId: body.rcBookingId,
      eventBookingId: body.eventBookingId,
      invoiceId: body.invoiceId,
      paymentType: body.paymentType,
      paymentMethod: 'online_gateway',
      amount: body.amountInr,
      gatewayOrderId: body.razorpayOrderId,
      gatewayPaymentId: body.razorpayPaymentId,
      gatewaySignature: body.razorpaySignature,
      notes: 'Verified Razorpay checkout capture'
    });
    res.json({ verified: true, payment });
  })
);

publicRouter.post(
  '/razorpay/webhook',
  asyncHandler(async (req, res) => {
    const sig = String(req.headers['x-razorpay-signature'] || '');
    const rawBody = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (!verifyRazorpayWebhookSignature(rawBody, sig)) {
      throw new HttpError(401, 'Invalid Razorpay webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
    }
    const event = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (event.event === 'payment.captured') {
      const entity = event.payload?.payment?.entity;
      if (entity) {
        const notes = entity.notes || {};
        await recordPayment({
          businessSection: notes.businessSection || 'other',
          turfBookingId: notes.turfBookingId || null,
          rcBookingId: notes.rcBookingId || null,
          eventBookingId: notes.eventBookingId || null,
          invoiceId: notes.invoiceId || null,
          paymentType: notes.paymentType || 'full',
          paymentMethod: 'online_gateway',
          amount: Number(entity.amount) / 100,
          gatewayOrderId: entity.order_id,
          gatewayPaymentId: entity.id,
          gatewaySignature: sig,
          notes: 'Verified Razorpay webhook capture'
        });
      }
    }
    res.json({ received: true });
  })
);

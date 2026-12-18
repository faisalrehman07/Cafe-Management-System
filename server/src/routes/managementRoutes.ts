import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { db, withTransaction } from '../db/client.js';
import { asyncHandler, HttpError, param } from '../utils/httpError.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { uploadMiddleware } from '../middleware/upload.js';
import { adjustInventoryStock, recordPurchaseOrder } from '../services/inventoryService.js';
import { getCustomerSummary } from '../services/customerService.js';
import { getAllSettings, upsertSetting } from '../services/settingsService.js';
import { recordAuditLog } from '../services/auditService.js';
import { attemptMsg91Dispatch, getSmsConfigStatus } from '../services/notificationService.js';
import { getPaymentGatewayStatus } from '../services/paymentGatewayService.js';
import { getDailyFinancialReport } from '../services/financeService.js';
import { getIstDateString } from '../utils/time.js';

export const managementRouter = Router();

// ==================== DASHBOARD & ANALYTICS ====================
managementRouter.get(
  '/dashboard/overview',
  requireAuth,
  requirePermission('dashboard.view'),
  asyncHandler(async (req, res) => {
    const dateStr = req.query.date ? String(req.query.date) : getIstDateString();
    const canViewFinance =
      req.user!.roles.includes('owner') || req.user!.permissions.includes('finance.view');

    const [
      dailyFin,
      activeOrdersRes,
      occupiedTablesRes,
      todayTurfRes,
      todayRcRes,
      upcomingEventsRes,
      pendingCancelsRes,
      availableCarsRes,
      lowStockRes
    ] = await Promise.all([
      canViewFinance ? getDailyFinancialReport(dateStr) : Promise.resolve(null),
      db.query(
        `SELECT o.*, t.table_number FROM orders o
         JOIN dining_sessions ds ON ds.id = o.dining_session_id
         LEFT JOIN tables t ON t.id = ds.table_id
         WHERE o.status IN ('submitted', 'accepted', 'preparing', 'ready')
         ORDER BY o.created_at DESC LIMIT 30`
      ),
      db.query(`SELECT COUNT(*) AS count FROM tables WHERE status != 'available' AND is_active = TRUE`),
      db.query(
        `SELECT tb.*, tf.name AS turf_name, c.full_name AS customer_name
         FROM turf_bookings tb
         JOIN turf_fields tf ON tf.id = tb.turf_field_id
         JOIN customers c ON c.id = tb.customer_id
         WHERE tb.booking_date = $1 AND tb.status IN ('hold','pending','confirmed','checked_in','completed')
         ORDER BY tb.start_at ASC`,
        [dateStr]
      ),
      db.query(
        `SELECT rb.*, rt.name AS track_name, c.full_name AS customer_name
         FROM rc_bookings rb
         JOIN rc_tracks rt ON rt.id = rb.rc_track_id
         JOIN customers c ON c.id = rb.customer_id
         WHERE rb.booking_date = $1 AND rb.status IN ('confirmed','checked_in','completed')
         ORDER BY rb.start_at ASC`,
        [dateStr]
      ),
      db.query(
        `SELECT eb.*, c.full_name AS customer_name
         FROM event_bookings eb
         JOIN customers c ON c.id = eb.customer_id
         WHERE eb.event_date >= $1 AND eb.status IN ('inquiry','quoted','confirmed','checked_in')
         ORDER BY eb.event_date ASC LIMIT 20`,
        [dateStr]
      ),
      db.query(`SELECT COUNT(*) AS count FROM cancellation_requests WHERE status = 'pending'`),
      db.query(`SELECT COUNT(*) AS count FROM rc_cars WHERE is_active = TRUE AND status = 'available'`),
      db.query(`SELECT id, name, current_quantity, min_stock, unit FROM inventory_items WHERE is_active = TRUE AND current_quantity <= min_stock`)
    ]);

    res.json({
      date: dateStr,
      financeSummary: dailyFin
        ? {
            totalRevenue: dailyFin.totalRevenue,
            sectionRevenue: dailyFin.sectionRevenue,
            totalExpenses: dailyFin.totalExpenses,
            operatingBalance: dailyFin.operatingBalance,
            pendingPayments: dailyFin.pendingPayments,
            paymentMethodCollections: dailyFin.paymentMethodCollections,
            recentExpenses: dailyFin.expenses.slice(0, 8)
          }
        : null,
      operations: {
        activeCafeOrders: activeOrdersRes.rows,
        occupiedTablesCount: Number(occupiedTablesRes.rows[0].count),
        todayTurfBookings: todayTurfRes.rows,
        todayRcBookings: todayRcRes.rows,
        upcomingEvents: upcomingEventsRes.rows,
        pendingCancellationsCount: Number(pendingCancelsRes.rows[0].count),
        availableRcCarsCount: Number(availableCarsRes.rows[0].count),
        lowStockItems: lowStockRes.rows
      }
    });
  })
);

managementRouter.get(
  '/analytics',
  requireAuth,
  requirePermission('analytics.view'),
  asyncHandler(async (_req, res) => {
    const [topItemsByQty, topItemsBySales, sectionTotals, peakTurfHours, rcCarUsage, topExpenses] = await Promise.all([
      db.query(
        `SELECT oi.item_name_snapshot AS name, SUM(oi.quantity) AS total_qty, SUM(oi.line_total) AS total_sales
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE oi.status != 'cancelled' AND o.status != 'cancelled'
         GROUP BY oi.item_name_snapshot
         ORDER BY total_qty DESC LIMIT 10`
      ),
      db.query(
        `SELECT oi.item_name_snapshot AS name, SUM(oi.quantity) AS total_qty, SUM(oi.line_total) AS total_sales
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE oi.status != 'cancelled' AND o.status != 'cancelled'
         GROUP BY oi.item_name_snapshot
         ORDER BY total_sales DESC LIMIT 10`
      ),
      db.query(
        `SELECT business_section,
                COUNT(*) AS transaction_count,
                COALESCE(SUM(amount), 0) AS total_collected
         FROM financial_transactions
         WHERE is_voided = FALSE AND entry_type IN ('revenue', 'advance', 'other_income')
         GROUP BY business_section
         ORDER BY total_collected DESC`
      ),
      db.query(
        `SELECT EXTRACT(HOUR FROM start_at AT TIME ZONE 'Asia/Kolkata')::int AS hour_ist,
                COUNT(*) AS booking_count
         FROM turf_bookings
         WHERE status IN ('confirmed', 'checked_in', 'completed')
         GROUP BY hour_ist
         ORDER BY booking_count DESC`
      ),
      db.query(
        `SELECT rc.name, COUNT(rb.id) AS booking_count
         FROM rc_cars rc
         LEFT JOIN rc_bookings rb ON rc.id = ANY(rb.car_ids) AND rb.status IN ('confirmed','checked_in','completed')
         GROUP BY rc.id, rc.name
         ORDER BY booking_count DESC`
      ),
      db.query(
        `SELECT ec.name AS category, COUNT(e.id) AS entry_count, COALESCE(SUM(e.amount), 0) AS total_spent
         FROM expenses e
         JOIN expense_categories ec ON ec.id = e.category_id
         WHERE e.is_archived = FALSE
         GROUP BY ec.name
         ORDER BY total_spent DESC`
      )
    ]);

    res.json({
      topItemsByQty: topItemsByQty.rows,
      topItemsBySales: topItemsBySales.rows,
      sectionTotals: sectionTotals.rows,
      peakTurfHours: peakTurfHours.rows,
      rcCarUsage: rcCarUsage.rows,
      topExpenses: topExpenses.rows
    });
  })
);

// ==================== INVENTORY & SUPPLIERS ====================
managementRouter.get(
  '/inventory',
  requireAuth,
  requirePermission('inventory.manage', 'menu.view'),
  asyncHandler(async (_req, res) => {
    const [items, suppliers, movements, purchases] = await Promise.all([
      db.query(
        `SELECT ii.*, s.name AS supplier_name
         FROM inventory_items ii
         LEFT JOIN suppliers s ON s.id = ii.supplier_id
         WHERE ii.is_active = TRUE
         ORDER BY ii.name ASC`
      ),
      db.query('SELECT * FROM suppliers WHERE is_active = TRUE ORDER BY name ASC'),
      db.query(
        `SELECT im.*, ii.name AS item_name, ii.unit
         FROM inventory_movements im
         JOIN inventory_items ii ON ii.id = im.inventory_item_id
         ORDER BY im.created_at DESC LIMIT 100`
      ),
      db.query(
        `SELECT po.*, ii.name AS item_name, s.name AS supplier_name
         FROM purchase_orders po
         JOIN inventory_items ii ON ii.id = po.inventory_item_id
         LEFT JOIN suppliers s ON s.id = po.supplier_id
         ORDER BY po.created_at DESC LIMIT 100`
      )
    ]);
    res.json({
      items: items.rows,
      suppliers: suppliers.rows,
      movements: movements.rows,
      purchases: purchases.rows
    });
  })
);

managementRouter.post(
  '/inventory/suppliers',
  requireAuth,
  requirePermission('inventory.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        name: z.string().min(2).max(150),
        contactPerson: z.string().max(120).optional(),
        phone: z.string().max(20).optional(),
        email: z.string().email().optional().or(z.literal('')),
        address: z.string().max(500).optional()
      })
      .parse(req.body);

    const ins = await db.query(
      `INSERT INTO suppliers (name, contact_person, phone, email, address) VALUES ($1, $2, $3, NULLIF($4,''), $5) RETURNING *`,
      [body.name, body.contactPerson || null, body.phone || null, body.email || '', body.address || null]
    );
    res.status(201).json({ supplier: ins.rows[0] });
  })
);

managementRouter.post(
  '/inventory/items',
  requireAuth,
  requirePermission('inventory.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        name: z.string().min(2).max(150),
        unit: z.string().min(1).max(30),
        currentQuantity: z.number().min(0).default(0),
        minStock: z.number().min(0).default(0),
        purchaseCost: z.number().min(0).default(0),
        supplierId: z.string().uuid().nullable().optional(),
        expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        allowNegative: z.boolean().default(false)
      })
      .parse(req.body);

    const ins = await db.query(
      `INSERT INTO inventory_items (name, unit, current_quantity, min_stock, purchase_cost, supplier_id, expiry_date, allow_negative)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [
        body.name,
        body.unit,
        body.currentQuantity,
        body.minStock,
        body.purchaseCost,
        body.supplierId || null,
        body.expiryDate || null,
        body.allowNegative
      ]
    );
    res.status(201).json({ item: ins.rows[0] });
  })
);

managementRouter.post(
  '/inventory/adjust',
  requireAuth,
  requirePermission('inventory.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        inventoryItemId: z.string().uuid(),
        quantityDelta: z.number(),
        movementType: z.enum(['adjustment', 'wastage', 'return']),
        notes: z.string().min(2).max(300)
      })
      .parse(req.body);

    const balance = await withTransaction((tx) =>
      adjustInventoryStock(
        {
          ...body,
          userId: req.user!.id
        },
        tx
      )
    );
    res.json({ balance });
  })
);

managementRouter.post(
  '/inventory/purchases',
  requireAuth,
  requirePermission('inventory.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        supplierId: z.string().uuid().nullable().optional(),
        inventoryItemId: z.string().uuid(),
        quantity: z.number().positive(),
        unitCost: z.number().min(0),
        purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        notes: z.string().max(400).optional()
      })
      .parse(req.body);

    const po = await withTransaction((tx) =>
      recordPurchaseOrder({ ...body, userId: req.user!.id }, tx)
    );
    res.status(201).json({ purchaseOrder: po });
  })
);

// ==================== CUSTOMERS & FEEDBACK ====================
managementRouter.get(
  '/customers',
  requireAuth,
  requirePermission('customers.view', 'customers.manage'),
  asyncHandler(async (req, res) => {
    const q = req.query.q ? `%${String(req.query.q).trim()}%` : null;
    const rows = await db.query(
      `SELECT c.*,
              COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.customer_id = c.id AND p.status = 'captured'), 0) AS total_spent
       FROM customers c
       WHERE ($1::text IS NULL OR c.full_name ILIKE $1 OR c.phone ILIKE $1)
       ORDER BY c.updated_at DESC LIMIT 200`,
      [q]
    );
    res.json({ customers: rows.rows });
  })
);

managementRouter.get(
  '/customers/:id',
  requireAuth,
  requirePermission('customers.view', 'customers.manage'),
  asyncHandler(async (req, res) => {
    const summary = await getCustomerSummary(param(req.params.id));
    if (!summary) throw new HttpError(404, 'Customer not found', 'NOT_FOUND');
    res.json(summary);
  })
);

managementRouter.get(
  '/feedback',
  requireAuth,
  requirePermission('customers.view', 'customers.manage', 'dashboard.view'),
  asyncHandler(async (_req, res) => {
    const rows = await db.query('SELECT * FROM customer_feedback ORDER BY created_at DESC LIMIT 150');
    res.json({ feedback: rows.rows });
  })
);

managementRouter.patch(
  '/feedback/:id',
  requireAuth,
  requirePermission('customers.manage'),
  asyncHandler(async (req, res) => {
    const body = z.object({ isFeatured: z.boolean().optional(), isApproved: z.boolean().optional() }).parse(req.body);
    const upd = await db.query(
      `UPDATE customer_feedback SET
        is_featured = COALESCE($2, is_featured),
        is_approved = COALESCE($3, is_approved)
       WHERE id = $1 RETURNING *`,
      [req.params.id, body.isFeatured ?? null, body.isApproved ?? null]
    );
    res.json({ feedback: upd.rows[0] });
  })
);

// ==================== STAFF, ROLES & AUDIT LOGS ====================
managementRouter.get(
  '/staff/overview',
  requireAuth,
  requirePermission('staff.manage'),
  asyncHandler(async (_req, res) => {
    const [users, roles, permissions, rolePerms, auditLogs] = await Promise.all([
      db.query(
        `SELECT u.id, u.full_name, u.email, u.phone, u.is_active, u.last_login_at, u.created_at,
                COALESCE(json_agg(json_build_object('id', r.id, 'name', r.name, 'slug', r.slug)) FILTER (WHERE r.id IS NOT NULL), '[]') AS roles
         FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN roles r ON r.id = ur.role_id
         GROUP BY u.id
         ORDER BY u.created_at ASC`
      ),
      db.query('SELECT * FROM roles ORDER BY is_system DESC, name ASC'),
      db.query('SELECT * FROM permissions ORDER BY module, code'),
      db.query('SELECT * FROM role_permissions'),
      db.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 150')
    ]);
    res.json({
      users: users.rows,
      roles: roles.rows,
      permissions: permissions.rows,
      rolePermissions: rolePerms.rows,
      auditLogs: auditLogs.rows
    });
  })
);

managementRouter.post(
  '/staff/users',
  requireAuth,
  requirePermission('staff.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        fullName: z.string().min(2).max(150),
        email: z.string().email(),
        phone: z.string().max(20).optional(),
        password: z.string().min(8),
        roleIds: z.array(z.string().uuid()).min(1)
      })
      .parse(req.body);

    const created = await withTransaction(async (tx) => {
      const hash = await bcrypt.hash(body.password, 10);
      const uRes = await tx.query(
        `INSERT INTO users (full_name, email, phone, password_hash) VALUES ($1, $2, $3, $4)
         RETURNING id, full_name, email, phone, is_active, created_at`,
        [body.fullName, body.email.toLowerCase(), body.phone || null, hash]
      );
      for (const rId of body.roleIds) {
        await tx.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [
          uRes.rows[0].id,
          rId
        ]);
      }
      await recordAuditLog(
        {
          actorUserId: req.user!.id,
          actorEmail: req.user!.email,
          action: 'staff.created',
          entityType: 'user',
          entityId: uRes.rows[0].id,
          afterData: { email: body.email, roleIds: body.roleIds }
        },
        tx
      );
      return uRes.rows[0];
    });
    res.status(201).json({ user: created });
  })
);

managementRouter.patch(
  '/staff/users/:id',
  requireAuth,
  requirePermission('staff.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        fullName: z.string().min(2).optional(),
        phone: z.string().max(20).nullable().optional(),
        isActive: z.boolean().optional(),
        roleIds: z.array(z.string().uuid()).optional()
      })
      .parse(req.body);

    await withTransaction(async (tx) => {
      await tx.query(
        `UPDATE users SET
          full_name = COALESCE($2, full_name),
          phone = CASE WHEN $3::boolean THEN $4 ELSE phone END,
          is_active = COALESCE($5, is_active),
          updated_at = NOW()
         WHERE id = $1`,
        [req.params.id, body.fullName ?? null, body.phone !== undefined, body.phone ?? null, body.isActive ?? null]
      );
      if (body.roleIds) {
        await tx.query('DELETE FROM user_roles WHERE user_id = $1', [req.params.id]);
        for (const rId of body.roleIds) {
          await tx.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [req.params.id, rId]);
        }
      }
      await recordAuditLog(
        {
          actorUserId: req.user!.id,
          actorEmail: req.user!.email,
          action: 'staff.updated',
          entityType: 'user',
          entityId: param(req.params.id),
          afterData: body
        },
        tx
      );
    });
    res.json({ ok: true });
  })
);

managementRouter.post(
  '/staff/roles',
  requireAuth,
  requirePermission('staff.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        name: z.string().min(2).max(80),
        description: z.string().max(300).optional(),
        permissionIds: z.array(z.string().uuid()).default([])
      })
      .parse(req.body);

    const slug = `${body.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36)}`;
    const role = await withTransaction(async (tx) => {
      const rRes = await tx.query(
        `INSERT INTO roles (name, slug, description, is_system) VALUES ($1, $2, $3, FALSE) RETURNING *`,
        [body.name, slug, body.description || null]
      );
      for (const pId of body.permissionIds) {
        await tx.query(`INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [
          rRes.rows[0].id,
          pId
        ]);
      }
      await recordAuditLog(
        {
          actorUserId: req.user!.id,
          actorEmail: req.user!.email,
          action: 'role.created',
          entityType: 'role',
          entityId: rRes.rows[0].id,
          afterData: body
        },
        tx
      );
      return rRes.rows[0];
    });
    res.status(201).json({ role });
  })
);

managementRouter.put(
  '/staff/roles/:id/permissions',
  requireAuth,
  requirePermission('staff.manage'),
  asyncHandler(async (req, res) => {
    const body = z.object({ permissionIds: z.array(z.string().uuid()) }).parse(req.body);
    await withTransaction(async (tx) => {
      await tx.query('DELETE FROM role_permissions WHERE role_id = $1', [req.params.id]);
      for (const pId of body.permissionIds) {
        await tx.query('INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2)', [req.params.id, pId]);
      }
      await recordAuditLog(
        {
          actorUserId: req.user!.id,
          actorEmail: req.user!.email,
          action: 'role.permissions_updated',
          entityType: 'role',
          entityId: param(req.params.id),
          afterData: body
        },
        tx
      );
    });
    res.json({ ok: true });
  })
);

// ==================== NOTIFICATIONS & SMS ====================
managementRouter.get(
  '/notifications',
  requireAuth,
  requirePermission('notifications.manage', 'settings.manage'),
  asyncHandler(async (_req, res) => {
    const [templates, notifications, logs] = await Promise.all([
      db.query('SELECT * FROM sms_templates ORDER BY event_key ASC'),
      db.query('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 100'),
      db.query('SELECT * FROM notification_logs ORDER BY created_at DESC LIMIT 150')
    ]);
    res.json({
      smsConfig: getSmsConfigStatus(),
      templates: templates.rows,
      notifications: notifications.rows,
      logs: logs.rows
    });
  })
);

managementRouter.patch(
  '/notifications/templates/:id',
  requireAuth,
  requirePermission('notifications.manage', 'settings.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        dltTemplateId: z.string().max(100).nullable().optional(),
        content: z.string().min(5).max(500).optional(),
        isEnabled: z.boolean().optional()
      })
      .parse(req.body);

    const upd = await db.query(
      `UPDATE sms_templates SET
        dlt_template_id = CASE WHEN $2::boolean THEN $3 ELSE dlt_template_id END,
        content = COALESCE($4, content),
        is_enabled = COALESCE($5, is_enabled),
        updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [req.params.id, body.dltTemplateId !== undefined, body.dltTemplateId ?? null, body.content ?? null, body.isEnabled ?? null]
    );
    res.json({ template: upd.rows[0] });
  })
);

managementRouter.post(
  '/notifications/:id/retry',
  requireAuth,
  requirePermission('notifications.manage'),
  asyncHandler(async (req, res) => {
    const nRes = await db.query<{
      id: string;
      recipient_phone: string | null;
      message_body: string;
      event_key: string;
      retry_count: number;
    }>('SELECT * FROM notifications WHERE id = $1', [req.params.id]);
    if (nRes.rowCount === 0) throw new HttpError(404, 'Notification not found', 'NOT_FOUND');
    const n = nRes.rows[0];
    const tRes = await db.query<{ dlt_template_id: string | null }>(
      'SELECT dlt_template_id FROM sms_templates WHERE event_key = $1',
      [n.event_key]
    );
    const dltId = tRes.rows[0]?.dlt_template_id || '';
    if (!n.recipient_phone || !dltId) {
      throw new HttpError(400, 'Recipient phone or DLT template ID missing', 'CANNOT_RETRY');
    }
    const result = await attemptMsg91Dispatch(n.id, n.recipient_phone, n.message_body, dltId, n.retry_count + 2);
    res.json(result);
  })
);

// ==================== SETTINGS, CMS, ANNOUNCEMENTS & UPLOADS ====================
managementRouter.get(
  '/settings',
  requireAuth,
  requirePermission('settings.manage', 'dashboard.view'),
  asyncHandler(async (_req, res) => {
    const [settings, announcements] = await Promise.all([
      getAllSettings(),
      db.query('SELECT * FROM announcements ORDER BY created_at DESC')
    ]);
    res.json({
      settings,
      announcements: announcements.rows,
      integrations: {
        sms: getSmsConfigStatus(),
        paymentGateway: getPaymentGatewayStatus()
      }
    });
  })
);

managementRouter.put(
  '/settings/:key',
  requireAuth,
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const allowedKeys = new Set([
      'business_profile',
      'tax_and_billing',
      'ordering_rules',
      'booking_rules',
      'public_cms'
    ]);
    if (!allowedKeys.has(param(req.params.key))) {
      throw new HttpError(400, 'Invalid settings key', 'INVALID_KEY');
    }
    await upsertSetting(param(req.params.key), req.body, req.user!.id);
    await recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: `settings.updated.${param(req.params.key)}`,
      entityType: 'business_settings',
      entityId: param(req.params.key),
      afterData: req.body
    });
    res.json({ ok: true });
  })
);

managementRouter.post(
  '/announcements',
  requireAuth,
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        title: z.string().min(2).max(200),
        body: z.string().min(2).max(1500),
        category: z.string().default('general'),
        isActive: z.boolean().default(true)
      })
      .parse(req.body);
    const ins = await db.query(
      `INSERT INTO announcements (title, body, category, is_active, created_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [body.title, body.body, body.category, body.isActive, req.user!.id]
    );
    res.status(201).json({ announcement: ins.rows[0] });
  })
);

managementRouter.patch(
  '/announcements/:id',
  requireAuth,
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const body = z.object({ isActive: z.boolean().optional(), title: z.string().optional(), body: z.string().optional() }).parse(req.body);
    const upd = await db.query(
      `UPDATE announcements SET
        is_active = COALESCE($2, is_active),
        title = COALESCE($3, title),
        body = COALESCE($4, body),
        updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [req.params.id, body.isActive ?? null, body.title ?? null, body.body ?? null]
    );
    res.json({ announcement: upd.rows[0] });
  })
);

managementRouter.post(
  '/uploads',
  requireAuth,
  uploadMiddleware.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new HttpError(400, 'No file uploaded', 'NO_FILE');
    }
    const category = String(req.body.category || 'general');
    const publicUrl = `/uploads/${req.file.filename}`;
    const ins = await db.query(
      `INSERT INTO uploaded_files (original_name, stored_name, mime_type, size_bytes, category, public_url, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        req.file.originalname,
        req.file.filename,
        req.file.mimetype,
        req.file.size,
        category,
        publicUrl,
        req.user!.id
      ]
    );
    res.status(201).json({ file: ins.rows[0] });
  })
);

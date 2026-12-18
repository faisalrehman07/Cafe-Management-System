import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/client.js';
import { asyncHandler, HttpError, param } from '../utils/httpError.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { recordAuditLog } from '../services/auditService.js';

export const menuRouter = Router();

function slugify(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

menuRouter.get(
  '/stations',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const st = await db.query('SELECT * FROM kitchen_stations ORDER BY display_order ASC, name ASC');
    res.json({ stations: st.rows });
  })
);

menuRouter.get(
  '/full',
  requireAuth,
  requirePermission('menu.view', 'pos.manage'),
  asyncHandler(async (_req, res) => {
    const [categories, items, variants, addons, stations, recipes] = await Promise.all([
      db.query('SELECT * FROM menu_categories WHERE is_archived = FALSE ORDER BY display_order ASC, name ASC'),
      db.query(
        `SELECT mi.*, mc.name AS category_name, ks.name AS station_name
         FROM menu_items mi
         JOIN menu_categories mc ON mc.id = mi.category_id
         LEFT JOIN kitchen_stations ks ON ks.id = mi.station_id
         WHERE mi.is_archived = FALSE
         ORDER BY mc.display_order ASC, mi.display_order ASC, mi.name ASC`
      ),
      db.query('SELECT * FROM menu_variants ORDER BY display_order ASC, name ASC'),
      db.query('SELECT * FROM menu_addons ORDER BY display_order ASC, name ASC'),
      db.query('SELECT * FROM kitchen_stations ORDER BY display_order ASC'),
      db.query(
        `SELECT r.*, ii.name AS ingredient_name, ii.unit
         FROM recipes r JOIN inventory_items ii ON ii.id = r.inventory_item_id`
      )
    ]);

    res.json({
      categories: categories.rows,
      items: items.rows.map((i) => ({ ...i, base_price: Number(i.base_price) })),
      variants: variants.rows,
      addons: addons.rows,
      stations: stations.rows,
      recipes: recipes.rows
    });
  })
);

menuRouter.post(
  '/categories',
  requireAuth,
  requirePermission('menu.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        name: z.string().min(2).max(120),
        description: z.string().max(500).optional(),
        displayOrder: z.number().int().optional(),
        isVisible: z.boolean().optional()
      })
      .parse(req.body);

    const ins = await db.query(
      `INSERT INTO menu_categories (name, slug, description, display_order, is_visible)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [body.name, slugify(body.name), body.description || null, body.displayOrder ?? 0, body.isVisible ?? true]
    );
    await recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'menu_category.created',
      entityType: 'menu_category',
      entityId: ins.rows[0].id,
      afterData: ins.rows[0]
    });
    res.status(201).json({ category: ins.rows[0] });
  })
);

menuRouter.patch(
  '/categories/:id',
  requireAuth,
  requirePermission('menu.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        name: z.string().min(2).max(120).optional(),
        description: z.string().max(500).nullable().optional(),
        displayOrder: z.number().int().optional(),
        isVisible: z.boolean().optional(),
        isArchived: z.boolean().optional()
      })
      .parse(req.body);

    if (body.isArchived) {
      const activeItems = await db.query<{ count: string }>(
        'SELECT COUNT(*) AS count FROM menu_items WHERE category_id = $1 AND is_archived = FALSE',
        [req.params.id]
      );
      if (Number(activeItems.rows[0].count) > 0) {
        throw new HttpError(
          409,
          'Cannot delete/archive a category that still has active menu items. Move or archive items first.',
          'CATEGORY_NOT_EMPTY'
        );
      }
    }

    const upd = await db.query(
      `UPDATE menu_categories
       SET name = COALESCE($2, name),
           slug = CASE WHEN $2 IS NOT NULL THEN $3 ELSE slug END,
           description = COALESCE($4, description),
           display_order = COALESCE($5, display_order),
           is_visible = COALESCE($6, is_visible),
           is_archived = COALESCE($7, is_archived),
           updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [
        req.params.id,
        body.name ?? null,
        body.name ? slugify(body.name) : null,
        body.description,
        body.displayOrder ?? null,
        body.isVisible ?? null,
        body.isArchived ?? null
      ]
    );
    if (upd.rowCount === 0) throw new HttpError(404, 'Category not found', 'NOT_FOUND');
    res.json({ category: upd.rows[0] });
  })
);

menuRouter.post(
  '/items',
  requireAuth,
  requirePermission('menu.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        categoryId: z.string().uuid(),
        stationId: z.string().uuid().nullable().optional(),
        name: z.string().min(2).max(160),
        description: z.string().max(1000).nullable().optional(),
        imageUrl: z.string().max(500).nullable().optional(),
        basePrice: z.number().min(0),
        dietaryType: z.enum(['veg', 'non_veg', 'egg', 'unspecified']).default('unspecified'),
        prepTimeMinutes: z.number().int().min(0).nullable().optional(),
        isAvailable: z.boolean().default(true),
        isEnabled: z.boolean().default(true),
        isFeatured: z.boolean().default(false),
        verificationStatus: z.enum(['draft_imported', 'verified']).default('verified'),
        displayOrder: z.number().int().default(0)
      })
      .parse(req.body);

    const isVerified = body.verificationStatus === 'verified';
    const ins = await db.query(
      `INSERT INTO menu_items (
        category_id, station_id, name, description, image_url, base_price,
        dietary_type, prep_time_minutes, is_available, is_enabled, is_featured,
        verification_status, verified_by, verified_at, display_order
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11,
        $12, $13, $14, $15
      ) RETURNING *`,
      [
        body.categoryId,
        body.stationId || null,
        body.name,
        body.description || null,
        body.imageUrl || null,
        body.basePrice,
        body.dietaryType,
        body.prepTimeMinutes ?? null,
        body.isAvailable,
        body.isEnabled,
        body.isFeatured,
        body.verificationStatus,
        isVerified ? req.user!.id : null,
        isVerified ? new Date().toISOString() : null,
        body.displayOrder
      ]
    );
    await recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'menu_item.created',
      entityType: 'menu_item',
      entityId: ins.rows[0].id,
      afterData: ins.rows[0]
    });
    res.status(201).json({ item: ins.rows[0] });
  })
);

menuRouter.patch(
  '/items/:id',
  requireAuth,
  requirePermission('menu.manage'),
  asyncHandler(async (req, res) => {
    const prev = await db.query('SELECT * FROM menu_items WHERE id = $1', [param(req.params.id)]);
    if (prev.rowCount === 0) throw new HttpError(404, 'Menu item not found', 'NOT_FOUND');

    const body = z
      .object({
        categoryId: z.string().uuid().optional(),
        stationId: z.string().uuid().nullable().optional(),
        name: z.string().min(2).max(160).optional(),
        description: z.string().max(1000).nullable().optional(),
        imageUrl: z.string().max(500).nullable().optional(),
        basePrice: z.number().min(0).optional(),
        dietaryType: z.enum(['veg', 'non_veg', 'egg', 'unspecified']).optional(),
        prepTimeMinutes: z.number().int().min(0).nullable().optional(),
        isAvailable: z.boolean().optional(),
        isEnabled: z.boolean().optional(),
        isFeatured: z.boolean().optional(),
        verificationStatus: z.enum(['draft_imported', 'verified']).optional(),
        displayOrder: z.number().int().optional(),
        isArchived: z.boolean().optional()
      })
      .parse(req.body);

    const upd = await db.query(
      `UPDATE menu_items SET
        category_id = COALESCE($2, category_id),
        station_id = CASE WHEN $3::boolean THEN $4 ELSE station_id END,
        name = COALESCE($5, name),
        description = CASE WHEN $6::boolean THEN $7 ELSE description END,
        image_url = CASE WHEN $8::boolean THEN $9 ELSE image_url END,
        base_price = COALESCE($10, base_price),
        dietary_type = COALESCE($11, dietary_type),
        prep_time_minutes = CASE WHEN $12::boolean THEN $13 ELSE prep_time_minutes END,
        is_available = COALESCE($14, is_available),
        is_enabled = COALESCE($15, is_enabled),
        is_featured = COALESCE($16, is_featured),
        verification_status = COALESCE($17::varchar, verification_status),
        verified_by = CASE WHEN $17::varchar = 'verified'::varchar THEN $18 ELSE verified_by END,
        verified_at = CASE WHEN $17::varchar = 'verified'::varchar THEN NOW() ELSE verified_at END,
        display_order = COALESCE($19, display_order),
        is_archived = COALESCE($20, is_archived),
        updated_at = NOW()
      WHERE id = $1 RETURNING *`,
      [
        req.params.id,
        body.categoryId ?? null,
        body.stationId !== undefined,
        body.stationId ?? null,
        body.name ?? null,
        body.description !== undefined,
        body.description ?? null,
        body.imageUrl !== undefined,
        body.imageUrl ?? null,
        body.basePrice ?? null,
        body.dietaryType ?? null,
        body.prepTimeMinutes !== undefined,
        body.prepTimeMinutes ?? null,
        body.isAvailable ?? null,
        body.isEnabled ?? null,
        body.isFeatured ?? null,
        body.verificationStatus ?? null,
        req.user!.id,
        body.displayOrder ?? null,
        body.isArchived ?? null
      ]
    );

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'menu_item.updated',
      entityType: 'menu_item',
      entityId: param(req.params.id),
      beforeData: prev.rows[0],
      afterData: upd.rows[0]
    });

    res.json({ item: upd.rows[0] });
  })
);

menuRouter.post(
  '/verify-bulk',
  requireAuth,
  requirePermission('menu.manage'),
  asyncHandler(async (req, res) => {
    const body = z.object({ itemIds: z.array(z.string().uuid()).optional(), verifyAllDrafts: z.boolean().optional() }).parse(req.body);
    let result;
    if (body.verifyAllDrafts) {
      result = await db.query(
        `UPDATE menu_items
         SET verification_status = 'verified', verified_by = $1, verified_at = NOW(), updated_at = NOW()
         WHERE verification_status = 'draft_imported' AND is_archived = FALSE
         RETURNING id`,
        [req.user!.id]
      );
    } else if (body.itemIds && body.itemIds.length > 0) {
      result = await db.query(
        `UPDATE menu_items
         SET verification_status = 'verified', verified_by = $1, verified_at = NOW(), updated_at = NOW()
         WHERE id = ANY($2::uuid[]) AND is_archived = FALSE
         RETURNING id`,
        [req.user!.id, body.itemIds]
      );
    } else {
      throw new HttpError(400, 'Specify itemIds or verifyAllDrafts: true', 'INVALID_REQUEST');
    }

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'menu_items.verified_bulk',
      entityType: 'menu_item',
      afterData: { count: result.rowCount }
    });

    res.json({ verifiedCount: result.rowCount });
  })
);

menuRouter.post(
  '/items/:id/variants',
  requireAuth,
  requirePermission('menu.manage'),
  asyncHandler(async (req, res) => {
    const body = z.object({ name: z.string().min(1), priceDelta: z.number() }).parse(req.body);
    const ins = await db.query(
      `INSERT INTO menu_variants (menu_item_id, name, price_delta) VALUES ($1, $2, $3) RETURNING *`,
      [req.params.id, body.name, body.priceDelta]
    );
    res.status(201).json({ variant: ins.rows[0] });
  })
);

menuRouter.delete(
  '/variants/:variantId',
  requireAuth,
  requirePermission('menu.manage'),
  asyncHandler(async (req, res) => {
    await db.query('DELETE FROM menu_variants WHERE id = $1', [req.params.variantId]);
    res.json({ ok: true });
  })
);

menuRouter.post(
  '/items/:id/addons',
  requireAuth,
  requirePermission('menu.manage'),
  asyncHandler(async (req, res) => {
    const body = z.object({ name: z.string().min(1), price: z.number().min(0) }).parse(req.body);
    const ins = await db.query(
      `INSERT INTO menu_addons (menu_item_id, name, price) VALUES ($1, $2, $3) RETURNING *`,
      [req.params.id, body.name, body.price]
    );
    res.status(201).json({ addon: ins.rows[0] });
  })
);

menuRouter.delete(
  '/addons/:addonId',
  requireAuth,
  requirePermission('menu.manage'),
  asyncHandler(async (req, res) => {
    await db.query('DELETE FROM menu_addons WHERE id = $1', [req.params.addonId]);
    res.json({ ok: true });
  })
);

menuRouter.post(
  '/items/:id/recipes',
  requireAuth,
  requirePermission('menu.manage', 'inventory.manage'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        ingredients: z.array(
          z.object({
            inventoryItemId: z.string().uuid(),
            quantityRequired: z.number().positive()
          })
        )
      })
      .parse(req.body);

    await db.query('DELETE FROM recipes WHERE menu_item_id = $1', [req.params.id]);
    for (const ing of body.ingredients) {
      await db.query(
        `INSERT INTO recipes (menu_item_id, inventory_item_id, quantity_required) VALUES ($1, $2, $3)`,
        [req.params.id, ing.inventoryItemId, ing.quantityRequired]
      );
    }
    res.json({ ok: true });
  })
);

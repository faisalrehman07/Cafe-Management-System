import { DbExecutor, db } from '../db/client.js';
import { HttpError } from '../utils/httpError.js';
import { generateRef } from '../utils/time.js';

export async function adjustInventoryStock(
  params: {
    inventoryItemId: string;
    quantityDelta: number;
    movementType: 'purchase' | 'order_deduction' | 'adjustment' | 'wastage' | 'return';
    referenceType?: string;
    referenceId?: string;
    notes?: string;
    userId?: string | null;
  },
  executor: DbExecutor = db
) {
  const itemRes = await executor.query<{
    id: string;
    name: string;
    current_quantity: string;
    allow_negative: boolean;
  }>('SELECT id, name, current_quantity, allow_negative FROM inventory_items WHERE id = $1 FOR UPDATE', [
    params.inventoryItemId
  ]);

  if (itemRes.rowCount === 0) {
    throw new HttpError(404, 'Inventory item not found', 'NOT_FOUND');
  }
  const item = itemRes.rows[0];
  const nextQty = Number(item.current_quantity) + params.quantityDelta;
  if (nextQty < 0 && !item.allow_negative) {
    throw new HttpError(
      400,
      `Insufficient stock for ${item.name} (available: ${item.current_quantity}, change: ${params.quantityDelta})`,
      'INSUFFICIENT_STOCK'
    );
  }

  await executor.query('UPDATE inventory_items SET current_quantity = $2, updated_at = NOW() WHERE id = $1', [
    item.id,
    nextQty
  ]);

  await executor.query(
    `INSERT INTO inventory_movements (
      inventory_item_id, movement_type, quantity_delta, balance_after,
      reference_type, reference_id, notes, created_by
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      item.id,
      params.movementType,
      params.quantityDelta,
      nextQty,
      params.referenceType || null,
      params.referenceId || null,
      params.notes || null,
      params.userId || null
    ]
  );

  return nextQty;
}

export async function deductRecipeForOrderItem(
  orderItemId: string,
  userId?: string | null,
  executor: DbExecutor = db
): Promise<void> {
  const oiRes = await executor.query<{
    id: string;
    menu_item_id: string | null;
    quantity: number;
    inventory_deducted: boolean;
  }>('SELECT id, menu_item_id, quantity, inventory_deducted FROM order_items WHERE id = $1 FOR UPDATE', [orderItemId]);

  if (oiRes.rowCount === 0) return;
  const oi = oiRes.rows[0];
  if (oi.inventory_deducted || !oi.menu_item_id) return;

  const recipes = await executor.query<{ inventory_item_id: string; quantity_required: string }>(
    'SELECT inventory_item_id, quantity_required FROM recipes WHERE menu_item_id = $1',
    [oi.menu_item_id]
  );

  for (const r of recipes.rows) {
    const needed = Number(r.quantity_required) * oi.quantity;
    await adjustInventoryStock(
      {
        inventoryItemId: r.inventory_item_id,
        quantityDelta: -needed,
        movementType: 'order_deduction',
        referenceType: 'order_item',
        referenceId: oi.id,
        notes: `Auto-deducted for order item (${oi.quantity}x)`,
        userId
      },
      executor
    );
  }

  await executor.query('UPDATE order_items SET inventory_deducted = TRUE WHERE id = $1', [oi.id]);
}

export async function recordPurchaseOrder(
  input: {
    supplierId?: string | null;
    inventoryItemId: string;
    quantity: number;
    unitCost: number;
    purchaseDate: string;
    notes?: string;
    userId: string;
  },
  executor: DbExecutor = db
) {
  const poNumber = generateRef('PO');
  const totalCost = Math.round(input.quantity * input.unitCost * 100) / 100;
  const poRes = await executor.query(
    `INSERT INTO purchase_orders (
      po_number, supplier_id, inventory_item_id, quantity, unit_cost, total_cost, purchase_date, notes, created_by
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
    [
      poNumber,
      input.supplierId || null,
      input.inventoryItemId,
      input.quantity,
      input.unitCost,
      totalCost,
      input.purchaseDate,
      input.notes || null,
      input.userId
    ]
  );

  await executor.query('UPDATE inventory_items SET purchase_cost = $2 WHERE id = $1', [
    input.inventoryItemId,
    input.unitCost
  ]);

  await adjustInventoryStock(
    {
      inventoryItemId: input.inventoryItemId,
      quantityDelta: input.quantity,
      movementType: 'purchase',
      referenceType: 'purchase_order',
      referenceId: poRes.rows[0].id,
      notes: `Purchase ${poNumber}`,
      userId: input.userId
    },
    executor
  );

  return poRes.rows[0];
}

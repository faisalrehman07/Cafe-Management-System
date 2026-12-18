import React, { useEffect, useState } from 'react';
import { Package, Plus } from 'lucide-react';
import { api, formatInr, getTodayIst } from '../../lib/api';

export default function InventoryAdminPage() {
  const [data, setData] = useState<any>(null);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('kg');
  const [minStock, setMinStock] = useState('5');
  const [supName, setSupName] = useState('');

  const load = () => {
    api.get('/api/inventory').then(setData);
  };

  useEffect(() => {
    load();
  }, []);

  const recordPurchase = async (item: any) => {
    const qty = Number(window.prompt(`Purchase quantity (${item.unit}) for ${item.name}:`, '10'));
    if (!qty || qty <= 0) return;
    const cost = Number(window.prompt(`Unit cost (INR/${item.unit}):`, String(item.purchase_cost || 0)));
    await api.post('/api/inventory/purchases', {
      inventoryItemId: item.id,
      supplierId: item.supplier_id || null,
      quantity: qty,
      unitCost: isNaN(cost) ? 0 : cost,
      purchaseDate: getTodayIst(),
      notes: 'Stock replenishment'
    });
    load();
  };

  const adjustStock = async (item: any, type: 'adjustment' | 'wastage') => {
    const delta = Number(
      window.prompt(
        type === 'wastage' ? `Enter wasted quantity (${item.unit}) to deduct:` : `Adjustment delta (+/- ${item.unit}):`,
        type === 'wastage' ? '1' : '0'
      )
    );
    if (!delta) return;
    const notes = window.prompt('Reason / notes:') || type;
    await api.post('/api/inventory/adjust', {
      inventoryItemId: item.id,
      quantityDelta: type === 'wastage' ? -Math.abs(delta) : delta,
      movementType: type,
      notes
    });
    load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-cream-50 flex items-center gap-2">
          <Package className="h-7 w-7 text-gold-400" /> Inventory, Suppliers & Stock Movements
        </h1>
        <p className="text-xs text-cream-300/70">Track ingredients, low-stock warnings, purchases, wastage, and recipe deductions</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/api/inventory/items', { name, unit, minStock: Number(minStock), currentQuantity: 0 });
            setName('');
            load();
          }}
          className="surface-card p-4 grid gap-2 sm:grid-cols-4 text-xs"
        >
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Ingredient Name" className="input-dark" />
          <input required value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="Unit (kg/L/pcs)" className="input-dark" />
          <input required type="number" value={minStock} onChange={(e) => setMinStock(e.target.value)} placeholder="Min Stock" className="input-dark" />
          <button type="submit" className="btn-gold text-xs"><Plus className="h-4 w-4" /> Add Ingredient</button>
        </form>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/api/inventory/suppliers', { name: supName });
            setSupName('');
            load();
          }}
          className="surface-card p-4 flex gap-2 text-xs"
        >
          <input required value={supName} onChange={(e) => setSupName(e.target.value)} placeholder="New Supplier Name" className="input-dark" />
          <button type="submit" className="btn-outline-gold shrink-0"><Plus className="h-4 w-4" /> Add Supplier</button>
        </form>
      </div>

      <div className="surface-card p-5 overflow-x-auto">
        <h2 className="font-semibold text-cream-50 mb-3">Ingredients Stock</h2>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 text-cream-300/70">
            <tr>
              <th className="py-2 pr-3">Ingredient</th>
              <th className="py-2 pr-3">Current Stock</th>
              <th className="py-2 pr-3">Min Stock</th>
              <th className="py-2 pr-3">Last Cost</th>
              <th className="py-2">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {(data?.items || []).map((it: any) => {
              const low = Number(it.current_quantity) <= Number(it.min_stock);
              return (
                <tr key={it.id}>
                  <td className="py-2 pr-3 font-semibold text-cream-50">
                    {it.name} {low && <span className="ml-1 text-[10px] text-red-400">(LOW)</span>}
                  </td>
                  <td className="py-2 pr-3">{it.current_quantity} {it.unit}</td>
                  <td className="py-2 pr-3">{it.min_stock} {it.unit}</td>
                  <td className="py-2 pr-3">{formatInr(it.purchase_cost)}</td>
                  <td className="py-2 flex gap-1.5">
                    <button onClick={() => recordPurchase(it)} className="btn-gold !py-1 !px-2 text-[11px]">+ Purchase</button>
                    <button onClick={() => adjustStock(it, 'adjustment')} className="btn-dark !py-1 !px-2 text-[11px]">Adjust</button>
                    <button onClick={() => adjustStock(it, 'wastage')} className="btn-dark !py-1 !px-2 text-[11px] text-red-300">Wastage</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="surface-card p-5 space-y-2 text-xs">
        <h2 className="font-semibold text-sm text-cream-50">Recent Stock Movements</h2>
        {(data?.movements || []).slice(0, 20).map((m: any) => (
          <div key={m.id} className="flex justify-between border-b border-white/10 pb-1.5">
            <span>
              <strong>{m.item_name}</strong> ({m.movement_type}) — {m.notes}
            </span>
            <span>
              {Number(m.quantity_delta) >= 0 ? '+' : ''}
              {m.quantity_delta} {m.unit} → Bal: {m.balance_after}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

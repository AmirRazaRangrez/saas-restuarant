'use client';

import { useMemo, useState } from 'react';
import {
  Check,
  Grid2x2,
  Plus,
  Star,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { PosHeader } from '@/components/shared/PosHeader';
import { FoodTypeBadge } from '@/components/shared/FoodTypeBadge';
import type {
  DiningArea,
  DiningTable,
  FoodType,
  KitchenStation,
  MenuCategory,
  MenuItem,
  Outlet,
  Restaurant,
  RestaurantStaff,
} from '@/types/pos';

export function MenuManagerClient({
  restaurant,
  outlet,
  staff,
  initialCategories,
  initialItems,
  initialStations,
  initialAreas,
  initialTables,
}: {
  restaurant: Restaurant;
  outlet: Outlet;
  staff: RestaurantStaff;
  initialCategories: MenuCategory[];
  initialItems: MenuItem[];
  initialStations: KitchenStation[];
  initialAreas: DiningArea[];
  initialTables: DiningTable[];
}) {
  const supabase = useMemo(() => createClient(), []);
  const curr = outlet.currency_symbol || '₹';

  const [tab, setTab] = useState<'items' | 'tables'>('items');
  const [categories, setCategories] = useState<MenuCategory[]>(initialCategories);
  const [items, setItems] = useState<MenuItem[]>(initialItems);
  const [stations] = useState<KitchenStation[]>(initialStations);
  const [areas, setAreas] = useState<DiningArea[]>(initialAreas);
  const [tables, setTables] = useState<DiningTable[]>(initialTables);

  const [newCatName, setNewCatName] = useState('');
  const [newAreaName, setNewAreaName] = useState('');
  const [newTableNo, setNewTableNo] = useState('');
  const [newTableCap, setNewTableCap] = useState('4');
  const [newTableAreaId, setNewTableAreaId] = useState<number>(areas[0]?.id ?? 0);

  // Add item modal
  const [showAddItem, setShowAddItem] = useState(false);
  const [itemName, setItemName] = useState('');
  const [itemCode, setItemCode] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemTax, setItemTax] = useState(String(outlet.default_tax_rate));
  const [itemCategoryId, setItemCategoryId] = useState<number>(categories[0]?.id ?? 0);
  const [itemStationId, setItemStationId] = useState<number>(stations[0]?.id ?? 0);
  const [itemFoodType, setItemFoodType] = useState<FoodType>('veg');
  const [itemFav, setItemFav] = useState(false);

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function reloadMenu() {
    const [{ data: c }, { data: m }, { data: a }, { data: t }] = await Promise.all([
      supabase
        .from('menu_categories')
        .select('*')
        .eq('outlet_id', outlet.id)
        .order('sort_order', { ascending: true }),
      supabase
        .from('menu_items')
        .select('*')
        .eq('outlet_id', outlet.id)
        .order('sort_order', { ascending: true }),
      supabase
        .from('dining_areas')
        .select('*')
        .eq('outlet_id', outlet.id)
        .order('sort_order', { ascending: true }),
      supabase
        .from('dining_tables')
        .select('*')
        .eq('outlet_id', outlet.id)
        .order('sort_order', { ascending: true }),
    ]);
    if (c) setCategories(c as MenuCategory[]);
    if (m) setItems(m as MenuItem[]);
    if (a) setAreas(a as DiningArea[]);
    if (t) setTables(t as DiningTable[]);
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('menu_categories').insert({
      restaurant_id: restaurant.id,
      outlet_id: outlet.id,
      name: newCatName.trim(),
      sort_order: categories.length + 1,
    });
    setBusy(false);
    if (error) setMsg(error.message);
    else {
      setNewCatName('');
      await reloadMenu();
    }
  }

  async function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    if (!itemName.trim() || !itemCategoryId) return;
    setBusy(true);
    const { error } = await supabase.from('menu_items').insert({
      restaurant_id: restaurant.id,
      outlet_id: outlet.id,
      category_id: itemCategoryId,
      station_id: itemStationId || null,
      shortcode: itemCode.trim() || null,
      name: itemName.trim(),
      food_type: itemFoodType,
      base_price: Number(itemPrice) || 0,
      tax_rate: Number(itemTax) || 5,
      is_favorite: itemFav,
      is_available: true,
      sort_order: items.length + 1,
    });
    setBusy(false);
    if (error) {
      setMsg(error.message);
    } else {
      setShowAddItem(false);
      setItemName('');
      setItemCode('');
      setItemPrice('');
      await reloadMenu();
    }
  }

  async function toggleAvailability(item: MenuItem) {
    await supabase
      .from('menu_items')
      .update({ is_available: !item.is_available })
      .eq('id', item.id);
    await reloadMenu();
  }

  async function toggleFavorite(item: MenuItem) {
    await supabase
      .from('menu_items')
      .update({ is_favorite: !item.is_favorite })
      .eq('id', item.id);
    await reloadMenu();
  }

  async function deleteItem(id: number) {
    if (!window.confirm('Remove this menu item?')) return;
    await supabase.from('menu_items').delete().eq('id', id);
    await reloadMenu();
  }

  async function handleAddArea(e: React.FormEvent) {
    e.preventDefault();
    if (!newAreaName.trim()) return;
    setBusy(true);
    await supabase.from('dining_areas').insert({
      restaurant_id: restaurant.id,
      outlet_id: outlet.id,
      name: newAreaName.trim(),
      sort_order: areas.length + 1,
    });
    setBusy(false);
    setNewAreaName('');
    await reloadMenu();
  }

  async function handleAddTable(e: React.FormEvent) {
    e.preventDefault();
    if (!newTableNo.trim() || !newTableAreaId) return;
    setBusy(true);
    const { error } = await supabase.from('dining_tables').insert({
      restaurant_id: restaurant.id,
      outlet_id: outlet.id,
      area_id: newTableAreaId,
      table_number: newTableNo.trim(),
      capacity: Math.max(1, Number(newTableCap) || 4),
      sort_order: tables.length + 1,
    });
    setBusy(false);
    if (error) setMsg(error.message);
    else {
      setNewTableNo('');
      await reloadMenu();
    }
  }

  return (
    <div className="min-h-screen bg-[#F5F6FA] flex flex-col">
      <PosHeader restaurant={restaurant} outlet={outlet} staff={staff} />

      <main className="max-w-7xl w-full mx-auto px-4 py-5 space-y-5">
        {msg && (
          <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-2xl text-xs font-semibold text-rose-700 flex justify-between">
            <span>{msg}</span>
            <button type="button" onClick={() => setMsg(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="ios-card rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl border border-slate-200/70">
            <button
              type="button"
              onClick={() => setTab('items')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold active:scale-[0.97] transition cursor-pointer ${
                tab === 'items'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UtensilsCrossed className="w-3.5 h-3.5" />
              Categories & Menu Items ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('tables')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold active:scale-[0.97] transition cursor-pointer ${
                tab === 'tables'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Grid2x2 className="w-3.5 h-3.5" />
              Dining Areas & Tables ({tables.length})
            </button>
          </div>

          {tab === 'items' && (
            <button
              type="button"
              onClick={() => {
                setItemCategoryId(categories[0]?.id ?? 0);
                setItemStationId(stations[0]?.id ?? 0);
                setShowAddItem(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white text-xs font-semibold shadow-sm shadow-rose-500/20 active:scale-[0.97] transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Menu Item
            </button>
          )}
        </div>

        {tab === 'items' ? (
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
            {/* Categories Panel */}
            <div className="ios-card rounded-3xl p-5 space-y-3.5 h-fit">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Categories
              </h2>
              <form onSubmit={handleAddCategory} className="flex gap-1.5">
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="New category..."
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2 text-xs focus:outline-none focus:border-rose-400"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Add
                </button>
              </form>
              <div className="divide-y divide-slate-100 text-xs">
                {categories.map((cat) => (
                  <div key={cat.id} className="py-2.5 flex items-center justify-between">
                    <span className="font-semibold text-slate-800">{cat.name}</span>
                    <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                      {items.filter((i) => i.category_id === cat.id).length} items
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Menu Items Table */}
            <div className="lg:col-span-3 ios-card rounded-3xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      <th className="py-3.5 px-5">Item</th>
                      <th className="py-3.5 px-4">Code</th>
                      <th className="py-3.5 px-4">Category</th>
                      <th className="py-3.5 px-4">Station</th>
                      <th className="py-3.5 px-4">Price / GST</th>
                      <th className="py-3.5 px-4">In Stock</th>
                      <th className="py-3.5 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((item) => {
                      const cat = categories.find((c) => c.id === item.category_id);
                      const st = stations.find((s) => s.id === item.station_id);
                      return (
                        <tr key={item.id} className="hover:bg-slate-50/75 transition">
                          <td className="py-3 px-5">
                            <div className="flex items-center gap-2.5">
                              <FoodTypeBadge type={item.food_type} />
                              <span className="font-semibold text-slate-900">{item.name}</span>
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-400">
                            {item.shortcode ? `#${item.shortcode}` : '-'}
                          </td>
                          <td className="py-3 px-4 text-slate-600">{cat?.name ?? '-'}</td>
                          <td className="py-3 px-4 text-slate-600">{st?.name ?? 'Main'}</td>
                          <td className="py-3 px-4 font-bold tabular-nums">
                            {curr}
                            {Number(item.base_price).toFixed(0)}{' '}
                            <span className="text-[10px] font-normal text-slate-400">
                              ({item.tax_rate}% GST)
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => toggleAvailability(item)}
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                                item.is_available
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                                  : 'bg-rose-50 text-rose-700 border-rose-200/80'
                              }`}
                            >
                              {item.is_available ? (
                                <>
                                  <Check className="w-3 h-3" /> In Stock
                                </>
                              ) : (
                                'Out of Stock'
                              )}
                            </button>
                          </td>
                          <td className="py-3 px-5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => toggleFavorite(item)}
                                title="Toggle Favorite"
                                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
                              >
                                <Star
                                  className={`w-3.5 h-3.5 ${
                                    item.is_favorite
                                      ? 'fill-amber-400 text-amber-500'
                                      : 'text-slate-300'
                                  }`}
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteItem(item.id)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="ios-card rounded-3xl p-5 space-y-4 h-fit">
              <div>
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Add Dining Area
                </h2>
                <form onSubmit={handleAddArea} className="flex gap-2">
                  <input
                    type="text"
                    value={newAreaName}
                    onChange={(e) => setNewAreaName(e.target.value)}
                    placeholder="e.g. Rooftop Lounge"
                    className="flex-1 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                  >
                    Add
                  </button>
                </form>
              </div>

              <div className="pt-4 border-t border-slate-100">
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Add Dining Table
                </h2>
                <form onSubmit={handleAddTable} className="space-y-2.5 text-xs">
                  <select
                    value={newTableAreaId}
                    onChange={(e) => setNewTableAreaId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 bg-slate-50/70 focus:bg-white"
                  >
                    {areas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      value={newTableNo}
                      onChange={(e) => setNewTableNo(e.target.value)}
                      placeholder="Table # (e.g. R1)"
                      className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
                    />
                    <input
                      type="number"
                      min={1}
                      value={newTableCap}
                      onChange={(e) => setNewTableCap(e.target.value)}
                      placeholder="Seats"
                      className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white font-semibold py-2.5 rounded-2xl shadow-sm shadow-rose-500/20 active:scale-[0.98] transition cursor-pointer"
                  >
                    Create Table
                  </button>
                </form>
              </div>
            </div>

            <div className="lg:col-span-2 ios-card rounded-3xl p-5">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-3.5">
                Configured Floor Tables
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                {tables.map((t) => {
                  const area = areas.find((a) => a.id === t.area_id);
                  return (
                    <div
                      key={t.id}
                      className="p-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/80 flex items-center justify-between"
                    >
                      <div>
                        <p className="font-bold text-slate-900">{t.table_number}</p>
                        <p className="text-[11px] text-slate-500">
                          {area?.name} · {t.capacity} seats
                        </p>
                      </div>
                      <span className="text-[10px] uppercase font-bold text-slate-500">
                        {t.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Modal: Add Menu Item */}
      {showAddItem && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200/80 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-sm text-slate-900">Add Menu Item</h3>
              <button
                type="button"
                onClick={() => setShowAddItem(false)}
                className="p-2 hover:bg-slate-100 rounded-full text-slate-500 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddItem} className="space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block font-semibold text-slate-600 mb-1">Item Name *</label>
                  <input
                    type="text"
                    required
                    value={itemName}
                    onChange={(e) => setItemName(e.target.value)}
                    placeholder="Paneer Lababdar"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Shortcode</label>
                  <input
                    type="text"
                    value={itemCode}
                    onChange={(e) => setItemCode(e.target.value)}
                    placeholder="206"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Category *</label>
                  <select
                    value={itemCategoryId}
                    onChange={(e) => setItemCategoryId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-slate-50/70 focus:bg-white"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    Kitchen Station
                  </label>
                  <select
                    value={itemStationId}
                    onChange={(e) => setItemStationId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-slate-50/70 focus:bg-white"
                  >
                    {stations.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    Price ({curr}) *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="0.01"
                    value={itemPrice}
                    onChange={(e) => setItemPrice(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">GST (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={itemTax}
                    onChange={(e) => setItemTax(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Food Type</label>
                  <select
                    value={itemFoodType}
                    onChange={(e) => setItemFoodType(e.target.value as FoodType)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-slate-50/70"
                  >
                    <option value="veg">Veg</option>
                    <option value="non_veg">Non-Veg</option>
                    <option value="egg">Egg</option>
                    <option value="beverage">Beverage</option>
                  </select>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={itemFav}
                  onChange={(e) => setItemFav(e.target.checked)}
                  className="accent-rose-600"
                />
                <span className="font-medium text-slate-700">Pin to POS Favorites tab</span>
              </label>

              <button
                type="submit"
                disabled={busy}
                className="w-full bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white font-semibold py-2.5 rounded-2xl shadow-sm shadow-rose-500/25 active:scale-[0.98] transition cursor-pointer"
              >
                {busy ? 'Saving...' : 'Save Menu Item'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

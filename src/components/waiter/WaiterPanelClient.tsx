'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Minus,
  Plus,
  Search,
  Send,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { PosHeader } from '@/components/shared/PosHeader';
import { FoodTypeBadge } from '@/components/shared/FoodTypeBadge';
import { PwaInstallBanner } from '@/components/shared/PwaInstallBanner';
import type {
  AddonGroup,
  AddonItem,
  DiningArea,
  DiningTable,
  FoodType,
  ItemVariant,
  Kot,
  MenuCategory,
  MenuItem,
  Order,
  OrderItem,
  Outlet,
  Restaurant,
  RestaurantStaff,
  SelectedAddon,
} from '@/types/pos';

interface DraftWaiterItem {
  key: string;
  menuItem: MenuItem;
  variant: ItemVariant | null;
  addons: SelectedAddon[];
  quantity: number;
  notes: string;
}

const QUICK_NOTES = ['Less Spicy', 'Jain', 'No Onion/Garlic', 'Extra Crispy', 'Serve First'];

export function WaiterPanelClient({
  restaurant,
  outlet,
  staff,
  areas,
  initialTables,
  categories,
  menuItems,
  variants,
  addonGroups,
  addonItems,
  itemAddonLinks,
  initialReadyKots,
  initialTableId = null,
}: {
  restaurant: Restaurant;
  outlet: Outlet;
  staff: RestaurantStaff;
  areas: DiningArea[];
  initialTables: DiningTable[];
  categories: MenuCategory[];
  menuItems: MenuItem[];
  variants: ItemVariant[];
  addonGroups: AddonGroup[];
  addonItems: AddonItem[];
  itemAddonLinks: Array<{ menu_item_id: number; addon_group_id: number }>;
  initialReadyKots: Kot[];
  initialTableId?: number | null;
}) {
  const supabase = useMemo(() => createClient(), []);
  const curr = outlet.currency_symbol || '₹';

  const [tables, setTables] = useState<DiningTable[]>(initialTables);
  const [selectedTableId, setSelectedTableId] = useState<number | null>(
    initialTableId ?? initialTables[0]?.id ?? null
  );
  const [pax, setPax] = useState(2);
  const [activeOrder, setActiveOrder] = useState<Order | null>(null);
  const [existingItems, setExistingItems] = useState<OrderItem[]>([]);
  const [draftItems, setDraftItems] = useState<DraftWaiterItem[]>([]);
  const [readyKots, setReadyKots] = useState<Kot[]>(initialReadyKots);

  const [categoryFilter, setCategoryFilter] = useState<'all' | number>('all');
  const [foodFilter, setFoodFilter] = useState<'all' | FoodType>('all');
  const [search, setSearch] = useState('');

  // Modifier modal
  const [modItem, setModItem] = useState<MenuItem | null>(null);
  const [modVariantId, setModVariantId] = useState<number | null>(null);
  const [modAddonIds, setModAddonIds] = useState<number[]>([]);
  const [modNotes, setModNotes] = useState('');
  const [modQty, setModQty] = useState(1);

  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const notify = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3500);
  };

  const variantsByItem = useMemo(() => {
    const map = new Map<number, ItemVariant[]>();
    variants.forEach((v) => {
      if (!v.is_available) return;
      const list = map.get(v.menu_item_id) ?? [];
      list.push(v);
      map.set(v.menu_item_id, list);
    });
    return map;
  }, [variants]);

  const addonGroupsByItem = useMemo(() => {
    const grpMap = new Map<number, AddonGroup>();
    addonGroups.forEach((g) => {
      if (g.is_active) {
        grpMap.set(g.id, {
          ...g,
          items: addonItems.filter((a) => a.addon_group_id === g.id && a.is_available),
        });
      }
    });
    const map = new Map<number, AddonGroup[]>();
    itemAddonLinks.forEach((l) => {
      const grp = grpMap.get(l.addon_group_id);
      if (grp && grp.items && grp.items.length > 0) {
        const list = map.get(l.menu_item_id) ?? [];
        list.push(grp);
        map.set(l.menu_item_id, list);
      }
    });
    return map;
  }, [addonGroups, addonItems, itemAddonLinks]);

  const reloadLive = useCallback(async () => {
    const [{ data: tbls }, { data: kots }] = await Promise.all([
      supabase
        .from('dining_tables')
        .select('*')
        .eq('outlet_id', outlet.id)
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
      supabase
        .from('kots')
        .select('*')
        .eq('outlet_id', outlet.id)
        .eq('status', 'ready')
        .order('ready_at', { ascending: false }),
    ]);
    if (tbls) setTables(tbls as DiningTable[]);
    if (kots) setReadyKots(kots as Kot[]);
  }, [outlet.id, supabase]);

  const loadTableOrder = useCallback(
    async (tableId: number | null) => {
      if (!tableId) return;
      const tbl = tables.find((t) => t.id === tableId);
      if (!tbl?.current_order_id) {
        setActiveOrder(null);
        setExistingItems([]);
        return;
      }
      const [{ data: ord }, { data: items }] = await Promise.all([
        supabase.from('orders').select('*').eq('id', tbl.current_order_id).single(),
        supabase
          .from('order_items')
          .select('*')
          .eq('order_id', tbl.current_order_id)
          .eq('is_cancelled', false)
          .order('id', { ascending: true }),
      ]);
      if (ord) {
        setActiveOrder(ord as Order);
        setPax((ord as Order).pax);
      }
      if (items) setExistingItems(items as OrderItem[]);
    },
    [supabase, tables]
  );

  useEffect(() => {
    if (!selectedTableId) return;
    const tbl = tables.find((t) => t.id === selectedTableId);
    if (!tbl?.current_order_id) return;

    let active = true;
    Promise.all([
      supabase.from('orders').select('*').eq('id', tbl.current_order_id).single(),
      supabase
        .from('order_items')
        .select('*')
        .eq('order_id', tbl.current_order_id)
        .eq('is_cancelled', false)
        .order('id', { ascending: true }),
    ]).then(([{ data: ord }, { data: items }]) => {
      if (!active) return;
      if (ord) {
        setActiveOrder(ord as Order);
        setPax((ord as Order).pax);
      }
      if (items) setExistingItems(items as OrderItem[]);
    });

    return () => {
      active = false;
    };
  }, [selectedTableId, supabase, tables]);

  useEffect(() => {
    const channel = supabase
      .channel(`waiter-sync-${outlet.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'dining_tables',
          filter: `outlet_id=eq.${outlet.id}`,
        },
        reloadLive
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'kots',
          filter: `outlet_id=eq.${outlet.id}`,
        },
        reloadLive
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [outlet.id, reloadLive, supabase]);

  function addDraft(
    menuItem: MenuItem,
    variant: ItemVariant | null = null,
    addons: SelectedAddon[] = [],
    qty = 1,
    notes = ''
  ) {
    const addonKey = addons
      .map((a) => a.id)
      .sort((a, b) => a - b)
      .join(',');
    const key = `${menuItem.id}|${variant?.id ?? 0}|${addonKey}|${notes.trim()}`;
    setDraftItems((prev) => {
      const idx = prev.findIndex((d) => d.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + qty };
        return next;
      }
      return [...prev, { key, menuItem, variant, addons, quantity: qty, notes }];
    });
  }

  function handleMenuTap(item: MenuItem) {
    if (!item.is_available) return;
    const itemVars = variantsByItem.get(item.id) ?? [];
    const itemGrps = addonGroupsByItem.get(item.id) ?? [];
    if (itemVars.length > 0 || itemGrps.length > 0) {
      setModItem(item);
      setModVariantId(itemVars.find((v) => v.is_default)?.id ?? itemVars[0]?.id ?? null);
      setModAddonIds([]);
      setModNotes('');
      setModQty(1);
    } else {
      addDraft(item);
    }
  }

  async function handleFireKot() {
    if (!selectedTableId) {
      notify('err', 'Please select a dining table');
      return;
    }
    if (draftItems.length === 0) {
      notify('err', 'Add items to send a KOT to kitchen');
      return;
    }
    setBusy(true);
    try {
      const itemsPayload = draftItems.map((d) => ({
        menu_item_id: d.menuItem.id,
        variant_id: d.variant?.id ?? null,
        addons: d.addons.map((a) => ({ id: a.id })),
        quantity: d.quantity,
        notes: d.notes || null,
      }));

      const { data, error } = await supabase.rpc('save_order_and_kot', {
        p_outlet_id: outlet.id,
        p_order_id: activeOrder?.id ?? null,
        p_order_type: 'dine_in',
        p_table_id: selectedTableId,
        p_pax: pax,
        p_items: itemsPayload,
        p_send_kot: true,
        p_is_hold: false,
        p_acting_staff_id: staff.id,
      });

      if (error) {
        notify('err', error.message);
        return;
      }

      const res = data as { order: Order; created_kots: Array<{ kot_number: number }> };
      setDraftItems([]);
      await reloadLive();
      await loadTableOrder(selectedTableId);
      const kotNums = (res.created_kots ?? []).map((k) => `#${k.kot_number}`).join(', ');
      notify('ok', `KOT ${kotNums} sent to Kitchen Display!`);
    } finally {
      setBusy(false);
    }
  }

  async function markKotServed(kotId: number) {
    const { error } = await supabase.rpc('update_kot_status', {
      p_kot_id: kotId,
      p_status: 'served',
    });
    if (!error) {
      await reloadLive();
      notify('ok', 'Marked KOT as Served');
    }
  }

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems.filter((m) => {
      if (!m.is_available) return false;
      if (foodFilter !== 'all' && m.food_type !== foodFilter) return false;
      if (q) {
        return (
          m.name.toLowerCase().includes(q) ||
          (m.shortcode ?? '').toLowerCase().includes(q)
        );
      }
      if (categoryFilter === 'all') return true;
      return m.category_id === categoryFilter;
    });
  }, [categoryFilter, foodFilter, menuItems, search]);

  const draftTotal = useMemo(() => {
    return draftItems.reduce((sum, d) => {
      const unit =
        (d.variant ? Number(d.variant.price) : Number(d.menuItem.base_price)) +
        d.addons.reduce((s, a) => s + a.price, 0);
      return sum + unit * d.quantity;
    }, 0);
  }, [draftItems]);

  const selectedTable = tables.find((t) => t.id === selectedTableId) ?? null;

  return (
    <div className="min-h-screen bg-[#F5F6FA] flex flex-col">
      <PwaInstallBanner roleLabel="Dominal Waiter App" />
      <PosHeader restaurant={restaurant} outlet={outlet} staff={staff} />

      {toast && (
        <div
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-2xl shadow-xl border text-xs font-semibold text-white backdrop-blur-md ${
            toast.type === 'ok'
              ? 'bg-emerald-600/95 border-emerald-400/40'
              : 'bg-rose-600/95 border-rose-400/40'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Ready-to-Serve Kitchen Alerts */}
      {readyKots.length > 0 && (
        <div className="bg-gradient-to-r from-emerald-600 to-teal-600 text-white px-4 py-2.5 flex items-center gap-3 overflow-x-auto no-scrollbar shadow-sm">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider shrink-0">
            <BellRing className="w-4 h-4 animate-bounce" />
            Ready at Kitchen
          </span>
          {readyKots.map((k) => (
            <div
              key={k.id}
              className="inline-flex items-center gap-2 bg-white/15 backdrop-blur-sm border border-white/20 px-3 py-1 rounded-full text-xs shrink-0"
            >
              <span className="font-semibold">
                {k.table_label ? `Table ${k.table_label}` : 'Takeaway'} · KOT #{k.kot_number} (
                {k.station_name})
              </span>
              <button
                type="button"
                onClick={() => markKotServed(k.id)}
                className="bg-white text-emerald-700 font-bold px-2.5 py-0.5 rounded-full text-[10px] hover:bg-emerald-50 active:scale-95 transition cursor-pointer"
              >
                Served
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Main Split iPadOS Waiter Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row gap-3 p-2.5 sm:p-3.5 min-h-0">
        {/* Left: Table Strip + Touch Menu */}
        <div className="flex-1 flex flex-col gap-3 min-w-0">
          {/* Table Horizontal Bar */}
          <div className="ios-card rounded-3xl p-3 space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                1. Tap Dining Table
              </span>
              <div className="inline-flex items-center gap-1.5 bg-slate-100/90 border border-slate-200/70 rounded-xl px-2 py-1 text-xs">
                <Users className="w-3.5 h-3.5 text-slate-400" />
                <span className="text-[11px] font-medium text-slate-500">Pax</span>
                <button
                  type="button"
                  onClick={() => setPax((p) => Math.max(1, p - 1))}
                  className="px-1.5 py-0.5 hover:bg-white rounded-lg font-bold text-slate-700 cursor-pointer"
                >
                  -
                </button>
                <span className="font-bold w-4 text-center tabular-nums">{pax}</span>
                <button
                  type="button"
                  onClick={() => setPax((p) => p + 1)}
                  className="px-1.5 py-0.5 hover:bg-white rounded-lg font-bold text-slate-700 cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              {tables.map((t) => {
                const selected = t.id === selectedTableId;
                const area = areas.find((a) => a.id === t.area_id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setSelectedTableId(t.id);
                      setDraftItems([]);
                      if (!t.current_order_id) {
                        setActiveOrder(null);
                        setExistingItems([]);
                      }
                    }}
                    className={`px-3.5 py-2.5 rounded-2xl border text-left shrink-0 min-w-[90px] active:scale-[0.97] transition cursor-pointer ${
                      selected
                        ? 'border-rose-500 bg-rose-50 ring-2 ring-rose-500/20 shadow-xs'
                        : t.status === 'running'
                        ? 'border-rose-200 bg-rose-50/50 hover:border-rose-300'
                        : t.status === 'printed'
                        ? 'border-amber-300 bg-amber-50/70 hover:border-amber-400'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <p className="font-bold text-xs text-slate-900">{t.table_number}</p>
                    <p className="text-[10px] font-medium text-slate-500 truncate mt-0.5">
                      {t.status === 'vacant' ? area?.name ?? 'Vacant' : t.status.toUpperCase()}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search & Category Chips */}
          <div className="ios-card rounded-2xl p-2.5 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search dish or shortcode..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-100/85 hover:bg-slate-100 focus:bg-white border border-transparent focus:border-rose-300 text-xs focus:outline-none focus:ring-2 focus:ring-rose-500/15 transition"
                />
              </div>
              <div className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl border border-slate-200/70">
                {(['all', 'veg', 'non_veg', 'beverage'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFoodFilter(f)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold active:scale-[0.97] transition cursor-pointer ${
                      foodFilter === f
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {f === 'all' ? 'All' : f === 'non_veg' ? 'Non-Veg' : f.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 active:scale-[0.97] transition cursor-pointer ${
                  categoryFilter === 'all'
                    ? 'bg-gradient-to-r from-rose-600 to-rose-500 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                All Dishes
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategoryFilter(c.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 active:scale-[0.97] transition cursor-pointer ${
                    categoryFilter === c.id
                      ? 'bg-gradient-to-r from-rose-600 to-rose-500 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          {/* Touch Menu Grid */}
          <div className="flex-1 overflow-y-auto pr-0.5 pb-1">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {filteredItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleMenuTap(item)}
                  className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_4px_14px_-6px_rgba(15,23,42,0.07)] hover:border-rose-300/80 hover:shadow-md active:scale-[0.97] transition text-left flex flex-col justify-between min-h-[100px] cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[13px] font-semibold tracking-tight text-slate-900 line-clamp-2">
                      {item.name}
                    </span>
                    <FoodTypeBadge type={item.food_type} />
                  </div>
                  <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-slate-100">
                    <span className="text-sm font-bold text-slate-900 tabular-nums">
                      <span className="text-slate-400 text-xs font-semibold mr-0.5">{curr}</span>
                      {Number(item.base_price).toFixed(0)}
                    </span>
                    <span className="w-7 h-7 rounded-full bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center">
                      <Plus className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Floating Waiter KOT Drawer */}
        <aside className="w-full lg:w-[390px] ios-card rounded-3xl flex flex-col shrink-0 overflow-hidden max-h-[calc(100vh-80px)]">
          <div className="px-4 py-3.5 bg-slate-900 text-white flex items-center justify-between">
            <div>
              <p className="text-xs font-bold tracking-tight">
                {selectedTable
                  ? `Table ${selectedTable.table_number} · Captain Order`
                  : 'Select a Table'}
              </p>
              <p className="text-[11px] text-slate-300 tabular-nums">
                {activeOrder
                  ? `Running Order ${activeOrder.order_number} · ${curr}${Number(
                      activeOrder.grand_total
                    ).toFixed(0)}`
                  : 'New Table Order'}
              </p>
            </div>
            <div className="w-9 h-9 rounded-2xl bg-rose-500/20 border border-rose-400/30 flex items-center justify-center">
              <ShoppingBag className="w-4 h-4 text-rose-400" />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {/* Already Sent Kitchen Items */}
            {existingItems.length > 0 && (
              <div className="p-3.5 bg-slate-50/80 space-y-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Already Sent to Kitchen ({existingItems.length})
                </p>
                {existingItems.map((ei) => (
                  <div
                    key={ei.id}
                    className="flex items-center justify-between text-xs text-slate-700"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      {ei.item_name}
                      {ei.variant_name ? ` (${ei.variant_name})` : ''}
                    </span>
                    <span className="font-bold tabular-nums">x{ei.quantity}</span>
                  </div>
                ))}
              </div>
            )}

            {/* New KOT Draft Items */}
            {draftItems.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400 space-y-1">
                <p className="font-semibold text-slate-500">No items queued</p>
                <p>Tap dishes from the menu to queue a new KOT for the kitchen.</p>
              </div>
            ) : (
              draftItems.map((d) => (
                <div key={d.key} className="p-3.5 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {d.menuItem.name}
                        {d.variant ? ` (${d.variant.name})` : ''}
                      </p>
                      {d.addons.length > 0 && (
                        <p className="text-[10px] text-slate-500">
                          + {d.addons.map((a) => a.name).join(', ')}
                        </p>
                      )}
                    </div>
                    <div className="inline-flex items-center gap-1 bg-slate-100/90 border border-slate-200/80 rounded-xl p-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setDraftItems((prev) =>
                            prev
                              .map((x) =>
                                x.key === d.key ? { ...x, quantity: x.quantity - 1 } : x
                              )
                              .filter((x) => x.quantity > 0)
                          )
                        }
                        className="p-1.5 hover:bg-white rounded-lg transition cursor-pointer"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="px-2 font-bold tabular-nums">{d.quantity}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setDraftItems((prev) =>
                            prev.map((x) =>
                              x.key === d.key ? { ...x, quantity: x.quantity + 1 } : x
                            )
                          )
                        }
                        className="p-1.5 hover:bg-white rounded-lg transition cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={d.notes}
                    onChange={(e) =>
                      setDraftItems((prev) =>
                        prev.map((x) => (x.key === d.key ? { ...x, notes: e.target.value } : x))
                      )
                    }
                    placeholder="Kitchen note (e.g. Less spicy, Jain)..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-2.5 py-1.5 text-[11px] focus:outline-none focus:border-rose-400"
                  />
                </div>
              ))
            )}
          </div>

          <div className="p-3.5 border-t border-slate-200/80 bg-slate-50/80 space-y-3">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-slate-500">New KOT Est. Subtotal</span>
              <span className="text-base font-extrabold text-slate-900 tabular-nums">
                {curr}
                {draftTotal.toFixed(0)}
              </span>
            </div>
            <button
              type="button"
              disabled={busy || draftItems.length === 0 || !selectedTableId}
              onClick={handleFireKot}
              className="w-full bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 disabled:opacity-50 text-white font-semibold py-3 rounded-2xl text-sm shadow-sm shadow-rose-500/25 inline-flex items-center justify-center gap-2 active:scale-[0.98] transition cursor-pointer"
            >
              <Send className="w-4 h-4" />
              {busy ? 'Sending KOT...' : 'Send KOT to Kitchen'}
            </button>
          </div>
        </aside>
      </div>

      {/* Modifier Modal */}
      {modItem && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full max-h-[88vh] overflow-y-auto p-6 shadow-2xl border border-slate-200/80 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <FoodTypeBadge type={modItem.food_type} />
                <h3 className="font-bold text-slate-900 tracking-tight">{modItem.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setModItem(null)}
                className="p-2 rounded-full hover:bg-slate-100 text-slate-500 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(variantsByItem.get(modItem.id)?.length ?? 0) > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {(variantsByItem.get(modItem.id) ?? []).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setModVariantId(v.id)}
                    className={`p-3 rounded-2xl border text-xs font-semibold flex justify-between active:scale-[0.98] transition cursor-pointer ${
                      modVariantId === v.id
                        ? 'border-rose-500 bg-rose-50 text-rose-700 ring-1 ring-rose-500/20'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span>{v.name}</span>
                    <span className="tabular-nums font-bold">
                      {curr}
                      {Number(v.price).toFixed(0)}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {(addonGroupsByItem.get(modItem.id) ?? []).map((grp) => (
              <div key={grp.id}>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                  {grp.name}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(grp.items ?? []).map((a) => {
                    const active = modAddonIds.includes(a.id);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() =>
                          setModAddonIds((prev) =>
                            active ? prev.filter((id) => id !== a.id) : [...prev, a.id]
                          )
                        }
                        className={`p-2.5 rounded-xl border text-xs flex justify-between active:scale-[0.98] transition cursor-pointer ${
                          active
                            ? 'border-rose-500 bg-rose-50 font-semibold text-rose-700'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <span className="truncate">{a.name}</span>
                        <span className="tabular-nums">
                          +{curr}
                          {Number(a.price).toFixed(0)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_NOTES.map((qn) => (
                  <button
                    key={qn}
                    type="button"
                    onClick={() => setModNotes((prev) => (prev ? `${prev}, ${qn}` : qn))}
                    className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-[11px] font-medium active:scale-95 transition cursor-pointer"
                  >
                    + {qn}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={modNotes}
                onChange={(e) => setModNotes(e.target.value)}
                placeholder="Custom kitchen instruction..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-rose-500/15 focus:border-rose-400"
              />
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <div className="inline-flex items-center gap-2 bg-slate-100/90 border border-slate-200/80 rounded-2xl p-1">
                <button
                  type="button"
                  onClick={() => setModQty((q) => Math.max(1, q - 1))}
                  className="p-1.5 hover:bg-white rounded-xl transition cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="font-bold text-sm px-2.5 tabular-nums">{modQty}</span>
                <button
                  type="button"
                  onClick={() => setModQty((q) => q + 1)}
                  className="p-1.5 hover:bg-white rounded-xl transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  const itemVars = variantsByItem.get(modItem.id) ?? [];
                  const chosenVar = itemVars.find((v) => v.id === modVariantId) ?? null;
                  const allAddons = (addonGroupsByItem.get(modItem.id) ?? []).flatMap(
                    (g) => g.items ?? []
                  );
                  const chosenAddons = allAddons
                    .filter((a) => modAddonIds.includes(a.id))
                    .map((a) => ({ id: a.id, name: a.name, price: Number(a.price) }));
                  addDraft(modItem, chosenVar, chosenAddons, modQty, modNotes);
                  setModItem(null);
                }}
                className="bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white text-xs font-semibold px-6 py-3 rounded-2xl shadow-sm shadow-rose-500/25 active:scale-[0.98] transition cursor-pointer"
              >
                Add to Table KOT
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Clock,
  CreditCard,
  Edit3,
  Grid2x2,
  Minus,
  PauseCircle,
  Plus,
  Printer,
  Receipt,
  Search,
  Sparkles,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { PosHeader } from '@/components/shared/PosHeader';
import { FoodTypeBadge } from '@/components/shared/FoodTypeBadge';
import {
  ThermalPrintModal,
  type PrintPayload,
} from '@/components/pos/ThermalPrintModal';
import type {
  AddonGroup,
  AddonItem,
  DiningArea,
  DiningTable,
  FoodType,
  ItemVariant,
  Kot,
  KotItem,
  MenuCategory,
  MenuItem,
  Order,
  OrderItem,
  OrderType,
  Outlet,
  PaymentMethod,
  Restaurant,
  RestaurantStaff,
  SelectedAddon,
} from '@/types/pos';

interface DraftCartItem {
  key: string;
  menuItem: MenuItem;
  variant: ItemVariant | null;
  addons: SelectedAddon[];
  quantity: number;
  notes: string;
}

interface PosTerminalProps {
  restaurant: Restaurant;
  outlet: Outlet;
  staff: RestaurantStaff;
  allStaff: RestaurantStaff[];
  areas: DiningArea[];
  initialTables: DiningTable[];
  categories: MenuCategory[];
  menuItems: MenuItem[];
  variants: ItemVariant[];
  addonGroups: AddonGroup[];
  addonItems: AddonItem[];
  itemAddonLinks: Array<{ menu_item_id: number; addon_group_id: number }>;
  initialOpenOrders: Order[];
  initialTableId?: number | null;
  initialOrderId?: number | null;
}

export function PosTerminalClient({
  restaurant,
  outlet,
  staff,
  allStaff,
  areas,
  initialTables,
  categories,
  menuItems,
  variants,
  addonGroups,
  addonItems,
  itemAddonLinks,
  initialOpenOrders,
  initialTableId = null,
  initialOrderId = null,
}: PosTerminalProps) {
  const supabase = useMemo(() => createClient(), []);
  const searchRef = useRef<HTMLInputElement>(null);
  const curr = outlet.currency_symbol || '₹';

  const [activeStaff, setActiveStaff] = useState<RestaurantStaff>(staff);
  const [tables, setTables] = useState<DiningTable[]>(initialTables);
  const [openOrders, setOpenOrders] = useState<Order[]>(initialOpenOrders);

  // Menu browsing state
  const [selectedCategory, setSelectedCategory] = useState<'favorites' | 'all' | number>(
    'favorites'
  );
  const [foodFilter, setFoodFilter] = useState<'all' | FoodType>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Current order / cart state
  const [activeOrder, setActiveOrder] = useState<Order | null>(null);
  const [savedItems, setSavedItems] = useState<OrderItem[]>([]);
  const [draftItems, setDraftItems] = useState<DraftCartItem[]>([]);

  const [orderType, setOrderType] = useState<OrderType>('dine_in');
  const [selectedTableId, setSelectedTableId] = useState<number | null>(initialTableId);
  const [pax, setPax] = useState<number>(2);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [discountMode, setDiscountMode] = useState<'percent' | 'flat'>('percent');
  const [discountInput, setDiscountInput] = useState<string>('0');
  const [packagingCharge, setPackagingCharge] = useState<string>('0');
  const [serviceCharge, setServiceCharge] = useState<string>('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');

  // Modals & notifications
  const [modifierItem, setModifierItem] = useState<MenuItem | null>(null);
  const [modVariantId, setModVariantId] = useState<number | null>(null);
  const [modAddonIds, setModAddonIds] = useState<number[]>([]);
  const [modNotes, setModNotes] = useState('');
  const [modQty, setModQty] = useState(1);

  const [showTableModal, setShowTableModal] = useState(false);
  const [showRunningModal, setShowRunningModal] = useState(false);
  const [showSplitModal, setShowSplitModal] = useState(false);
  const [splitCash, setSplitCash] = useState('0');
  const [splitUpi, setSplitUpi] = useState('0');
  const [splitCard, setSplitCard] = useState('0');
  const [paymentRef, setPaymentRef] = useState('');

  const [editingDraftNoteKey, setEditingDraftNoteKey] = useState<string | null>(null);
  const [printPayload, setPrintPayload] = useState<PrintPayload | null>(null);

  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3500);
  }, []);

  // Pre-build lookup maps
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
    const groupMap = new Map<number, AddonGroup>();
    addonGroups.forEach((g) => {
      if (g.is_active) {
        groupMap.set(g.id, {
          ...g,
          items: addonItems.filter((a) => a.addon_group_id === g.id && a.is_available),
        });
      }
    });
    const map = new Map<number, AddonGroup[]>();
    itemAddonLinks.forEach((link) => {
      const grp = groupMap.get(link.addon_group_id);
      if (grp && grp.items && grp.items.length > 0) {
        const list = map.get(link.menu_item_id) ?? [];
        list.push(grp);
        map.set(link.menu_item_id, list);
      }
    });
    return map;
  }, [addonGroups, addonItems, itemAddonLinks]);

  const refreshTablesAndOrders = useCallback(async () => {
    const [{ data: tbls }, { data: ords }] = await Promise.all([
      supabase
        .from('dining_tables')
        .select('*')
        .eq('outlet_id', outlet.id)
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
      supabase
        .from('orders')
        .select('*')
        .eq('outlet_id', outlet.id)
        .in('status', ['open', 'kot_printed', 'billed', 'hold'])
        .order('created_at', { ascending: false }),
    ]);
    if (tbls) setTables(tbls as DiningTable[]);
    if (ords) setOpenOrders(ords as Order[]);
  }, [outlet.id, supabase]);

  const loadOrderIntoTerminal = useCallback(
    async (orderId: number) => {
      const [{ data: ord }, { data: items }] = await Promise.all([
        supabase.from('orders').select('*').eq('id', orderId).single(),
        supabase
          .from('order_items')
          .select('*')
          .eq('order_id', orderId)
          .eq('is_cancelled', false)
          .order('id', { ascending: true }),
      ]);
      if (ord) {
        const orderObj = ord as Order;
        setActiveOrder(orderObj);
        setSavedItems((items as OrderItem[]) ?? []);
        setDraftItems([]);
        setOrderType(orderObj.order_type);
        setSelectedTableId(orderObj.table_id);
        setPax(orderObj.pax);
        setCustomerName(orderObj.customer_name ?? '');
        setCustomerPhone(orderObj.customer_phone ?? '');
        setDeliveryAddress(orderObj.delivery_address ?? '');
        setOrderNotes(orderObj.notes ?? '');
        if (Number(orderObj.discount_percent) > 0) {
          setDiscountMode('percent');
          setDiscountInput(String(orderObj.discount_percent));
        } else {
          setDiscountMode('flat');
          setDiscountInput(String(orderObj.discount_amount ?? 0));
        }
        setPackagingCharge(String(orderObj.packaging_charge ?? 0));
        setServiceCharge(String(orderObj.service_charge ?? 0));
      }
    },
    [supabase]
  );

  // Initial load from URL tableId or orderId
  useEffect(() => {
    let targetOrderId: number | null = initialOrderId ?? null;
    if (!targetOrderId && initialTableId) {
      const tbl = initialTables.find((t) => t.id === initialTableId);
      if (tbl?.current_order_id) {
        targetOrderId = tbl.current_order_id;
      }
    }
    if (!targetOrderId) return;

    let active = true;
    Promise.all([
      supabase.from('orders').select('*').eq('id', targetOrderId).single(),
      supabase
        .from('order_items')
        .select('*')
        .eq('order_id', targetOrderId)
        .eq('is_cancelled', false)
        .order('id', { ascending: true }),
    ]).then(([{ data: ord }, { data: items }]) => {
      if (!active || !ord) return;
      const orderObj = ord as Order;
      setActiveOrder(orderObj);
      setSavedItems((items as OrderItem[]) ?? []);
      setDraftItems([]);
      setOrderType(orderObj.order_type);
      setSelectedTableId(orderObj.table_id);
      setPax(orderObj.pax);
      setCustomerName(orderObj.customer_name ?? '');
      setCustomerPhone(orderObj.customer_phone ?? '');
      setDeliveryAddress(orderObj.delivery_address ?? '');
      setOrderNotes(orderObj.notes ?? '');
      if (Number(orderObj.discount_percent) > 0) {
        setDiscountMode('percent');
        setDiscountInput(String(orderObj.discount_percent));
      } else {
        setDiscountMode('flat');
        setDiscountInput(String(orderObj.discount_amount ?? 0));
      }
      setPackagingCharge(String(orderObj.packaging_charge ?? 0));
      setServiceCharge(String(orderObj.service_charge ?? 0));
    });

    return () => {
      active = false;
    };
  }, [initialOrderId, initialTableId, initialTables, supabase]);

  // Realtime listener for tables & orders
  useEffect(() => {
    const channel = supabase
      .channel(`pos-live-${outlet.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'dining_tables',
          filter: `outlet_id=eq.${outlet.id}`,
        },
        () => {
          refreshTablesAndOrders();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'orders',
          filter: `outlet_id=eq.${outlet.id}`,
        },
        (payload) => {
          refreshTablesAndOrders();
          const changed = payload.new as Order | undefined;
          if (changed && activeOrder && changed.id === activeOrder.id) {
            loadOrderIntoTerminal(changed.id);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeOrder, loadOrderIntoTerminal, outlet.id, refreshTablesAndOrders, supabase]);

  function resetBill() {
    setActiveOrder(null);
    setSavedItems([]);
    setDraftItems([]);
    setSelectedTableId(null);
    setPax(2);
    setCustomerName('');
    setCustomerPhone('');
    setDeliveryAddress('');
    setOrderNotes('');
    setDiscountInput('0');
    setPackagingCharge('0');
    setServiceCharge('0');
    setPaymentMethod('cash');
    setPaymentRef('');
  }

  function handleSelectTable(tbl: DiningTable) {
    setOrderType('dine_in');
    setSelectedTableId(tbl.id);
    setShowTableModal(false);
    if (tbl.current_order_id) {
      loadOrderIntoTerminal(tbl.current_order_id);
    } else {
      setActiveOrder(null);
      setSavedItems([]);
      setPax(Math.min(2, tbl.capacity));
    }
  }

  function addItemDirect(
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

  function handleMenuCardClick(item: MenuItem) {
    if (!item.is_available) return;
    const itemVars = variantsByItem.get(item.id) ?? [];
    const itemAddonGrps = addonGroupsByItem.get(item.id) ?? [];

    if (itemVars.length > 0 || itemAddonGrps.length > 0) {
      const defaultVar = itemVars.find((v) => v.is_default) ?? itemVars[0] ?? null;
      setModifierItem(item);
      setModVariantId(defaultVar?.id ?? null);
      setModAddonIds([]);
      setModNotes('');
      setModQty(1);
    } else {
      addItemDirect(item);
    }
  }

  function handleConfirmModifier() {
    if (!modifierItem) return;
    const itemVars = variantsByItem.get(modifierItem.id) ?? [];
    const chosenVar = itemVars.find((v) => v.id === modVariantId) ?? null;
    const itemAddonGrps = addonGroupsByItem.get(modifierItem.id) ?? [];
    const allAddons = itemAddonGrps.flatMap((g) => g.items ?? []);
    const chosenAddons: SelectedAddon[] = allAddons
      .filter((a) => modAddonIds.includes(a.id))
      .map((a) => ({ id: a.id, name: a.name, price: Number(a.price) }));

    addItemDirect(modifierItem, chosenVar, chosenAddons, modQty, modNotes);
    setModifierItem(null);
  }

  // Live Bill Math (mirrors Postgres recalculate_order_totals)
  const totals = useMemo(() => {
    const savedRaw = savedItems.reduce(
      (acc, i) => acc + (Number(i.unit_price) + Number(i.addons_total)) * i.quantity,
      0
    );
    const draftRaw = draftItems.reduce((acc, d) => {
      const unit = d.variant ? Number(d.variant.price) : Number(d.menuItem.base_price);
      const addonsSum = d.addons.reduce((s, a) => s + a.price, 0);
      return acc + (unit + addonsSum) * d.quantity;
    }, 0);

    const subtotal = savedRaw + draftRaw;
    const discVal = Math.max(0, Number(discountInput) || 0);
    const discountAmount =
      discountMode === 'percent'
        ? Math.round(((subtotal * Math.min(discVal, 100)) / 100) * 100) / 100
        : Math.min(discVal, subtotal);

    const allLines = [
      ...savedItems.map((i) => ({
        gross: (Number(i.unit_price) + Number(i.addons_total)) * i.quantity,
        taxRate: Number(i.tax_rate),
      })),
      ...draftItems.map((d) => {
        const unit = d.variant ? Number(d.variant.price) : Number(d.menuItem.base_price);
        const addonsSum = d.addons.reduce((s, a) => s + a.price, 0);
        return {
          gross: (unit + addonsSum) * d.quantity,
          taxRate: Number(d.menuItem.tax_rate),
        };
      }),
    ];

    let totalTax = 0;
    if (subtotal > 0) {
      for (const line of allLines) {
        const netAfterDisc = line.gross - (line.gross / subtotal) * discountAmount;
        if (outlet.tax_inclusive) {
          totalTax += Math.round((netAfterDisc - netAfterDisc / (1 + line.taxRate / 100)) * 100) / 100;
        } else {
          totalTax += Math.round(netAfterDisc * (line.taxRate / 100) * 100) / 100;
        }
      }
    }

    const pkg = Math.max(0, Number(packagingCharge) || 0);
    const srv = Math.max(0, Number(serviceCharge) || 0);
    const grossBeforeRound = outlet.tax_inclusive
      ? Math.max(subtotal - discountAmount, 0) + pkg + srv
      : Math.max(subtotal - discountAmount, 0) + totalTax + pkg + srv;

    const grandTotal = Math.round(grossBeforeRound);
    const roundOff = Math.round((grandTotal - grossBeforeRound) * 100) / 100;
    const cgst = Math.round((totalTax / 2) * 100) / 100;
    const sgst = Math.round((totalTax - cgst) * 100) / 100;

    return {
      subtotal,
      discountAmount,
      cgst,
      sgst,
      roundOff,
      grandTotal,
      pkg,
      srv,
    };
  }, [
    discountInput,
    discountMode,
    draftItems,
    outlet.tax_inclusive,
    packagingCharge,
    savedItems,
    serviceCharge,
  ]);

  const filteredMenu = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (foodFilter !== 'all' && item.food_type !== foodFilter) return false;
      if (q) {
        return (
          item.name.toLowerCase().includes(q) ||
          (item.shortcode ?? '').toLowerCase().includes(q)
        );
      }
      if (selectedCategory === 'favorites') return item.is_favorite;
      if (selectedCategory === 'all') return true;
      return item.category_id === selectedCategory;
    });
  }, [foodFilter, menuItems, searchQuery, selectedCategory]);

  // Core transactional actions
  const persistOrderOrKot = useCallback(
    async (opts: { sendKot: boolean; isHold?: boolean; printKot?: boolean }) => {
      if (savedItems.length === 0 && draftItems.length === 0) {
        showToast('err', 'Add at least one item to the bill');
        return null;
      }
      if (orderType === 'dine_in' && !selectedTableId && !opts.isHold) {
        setShowTableModal(true);
        showToast('err', 'Select a table for Dine-In order');
        return null;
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

        const discVal = Math.max(0, Number(discountInput) || 0);
        const { data, error } = await supabase.rpc('save_order_and_kot', {
          p_outlet_id: outlet.id,
          p_order_id: activeOrder?.id ?? null,
          p_order_type: orderType,
          p_table_id: orderType === 'dine_in' ? selectedTableId : null,
          p_pax: pax,
          p_customer_name: customerName || null,
          p_customer_phone: customerPhone || null,
          p_delivery_address: deliveryAddress || null,
          p_discount_percent: discountMode === 'percent' ? Math.min(discVal, 100) : 0,
          p_discount_amount: discountMode === 'flat' ? discVal : 0,
          p_packaging_charge: Math.max(0, Number(packagingCharge) || 0),
          p_service_charge: Math.max(0, Number(serviceCharge) || 0),
          p_notes: orderNotes || null,
          p_items: itemsPayload,
          p_send_kot: opts.sendKot,
          p_is_hold: Boolean(opts.isHold),
          p_acting_staff_id: activeStaff.id,
        });

        if (error) {
          showToast('err', error.message);
          return null;
        }

        const result = data as {
          order: Order;
          created_kots: Array<{ kot_id: number; kot_number: number }>;
        };

        await loadOrderIntoTerminal(result.order.id);
        await refreshTablesAndOrders();

        if (opts.isHold) {
          showToast('ok', `Order ${result.order.order_number} placed on Hold`);
          resetBill();
        } else if (opts.sendKot) {
          const kotCount = result.created_kots?.length ?? 0;
          showToast(
            'ok',
            kotCount > 0
              ? `Fired ${kotCount} KOT(s) to Kitchen!`
              : `Order ${result.order.order_number} saved`
          );

          if (opts.printKot && kotCount > 0) {
            const kotIds = result.created_kots.map((k) => k.kot_id);
            const [{ data: kotsData }, { data: kotItemsData }] = await Promise.all([
              supabase.from('kots').select('*').in('id', kotIds),
              supabase.from('kot_items').select('*').in('kot_id', kotIds),
            ]);
            const merged = ((kotsData as Kot[]) ?? []).map((k) => ({
              ...k,
              items: ((kotItemsData as KotItem[]) ?? []).filter((ki) => ki.kot_id === k.id),
            }));
            setPrintPayload({ kind: 'kot', kots: merged });
          }
        } else {
          showToast('ok', `Order ${result.order.order_number} saved`);
        }

        return result.order;
      } finally {
        setBusy(false);
      }
    },
    [
      activeOrder?.id,
      activeStaff.id,
      customerName,
      customerPhone,
      deliveryAddress,
      discountInput,
      discountMode,
      draftItems,
      loadOrderIntoTerminal,
      orderNotes,
      orderType,
      outlet.id,
      packagingCharge,
      pax,
      refreshTablesAndOrders,
      savedItems.length,
      selectedTableId,
      serviceCharge,
      showToast,
      supabase,
    ]
  );

  const handleSaveAndPrintBill = useCallback(async () => {
    let targetOrder = activeOrder;
    if (draftItems.length > 0 || !targetOrder) {
      targetOrder = await persistOrderOrKot({ sendKot: false });
      if (!targetOrder) return;
    }

    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('settle_order_bill', {
        p_order_id: targetOrder.id,
        p_mark_printed_only: true,
        p_acting_staff_id: activeStaff.id,
      });

      if (error) {
        showToast('err', error.message);
        return;
      }

      const settledOrder = (data as { order: Order }).order;
      const { data: freshItems } = await supabase
        .from('order_items')
        .select('*')
        .eq('order_id', settledOrder.id)
        .eq('is_cancelled', false)
        .order('id', { ascending: true });

      const tbl = tables.find((t) => t.id === settledOrder.table_id);
      setActiveOrder(settledOrder);
      setSavedItems((freshItems as OrderItem[]) ?? []);
      setPrintPayload({
        kind: 'bill',
        order: settledOrder,
        items: (freshItems as OrderItem[]) ?? [],
        tableLabel: tbl?.table_number ?? null,
      });
      await refreshTablesAndOrders();
      showToast('ok', `Bill ${settledOrder.invoice_number} generated`);
    } finally {
      setBusy(false);
    }
  }, [
    activeOrder,
    activeStaff.id,
    draftItems.length,
    persistOrderOrKot,
    refreshTablesAndOrders,
    showToast,
    supabase,
    tables,
  ]);

  const handleSettleAndPrint = useCallback(
    async (
      overrideMethod?: PaymentMethod,
      splitDetails: Array<{ method: string; amount: number }> = []
    ) => {
      const methodToUse = overrideMethod ?? paymentMethod;
      if (methodToUse === 'split' && splitDetails.length === 0) {
        setSplitCash(String(totals.grandTotal));
        setSplitUpi('0');
        setSplitCard('0');
        setShowSplitModal(true);
        return;
      }

      let targetOrder = activeOrder;
      if (draftItems.length > 0 || !targetOrder) {
        targetOrder = await persistOrderOrKot({ sendKot: false });
        if (!targetOrder) return;
      }

      setBusy(true);
      try {
        const { data, error } = await supabase.rpc('settle_order_bill', {
          p_order_id: targetOrder.id,
          p_payment_method: methodToUse,
          p_paid_amount: targetOrder.grand_total,
          p_reference_no: paymentRef || null,
          p_split_details: splitDetails,
          p_mark_printed_only: false,
          p_acting_staff_id: activeStaff.id,
        });

        if (error) {
          showToast('err', error.message);
          return;
        }

        const settledOrder = (data as { order: Order }).order;
        const { data: freshItems } = await supabase
          .from('order_items')
          .select('*')
          .eq('order_id', settledOrder.id)
          .eq('is_cancelled', false)
          .order('id', { ascending: true });

        const tbl = tables.find((t) => t.id === settledOrder.table_id);
        setShowSplitModal(false);
        setPrintPayload({
          kind: 'bill',
          order: settledOrder,
          items: (freshItems as OrderItem[]) ?? [],
          tableLabel: tbl?.table_number ?? null,
          paymentMethod: methodToUse,
        });
        showToast('ok', `Settled ${settledOrder.invoice_number} (${curr}${settledOrder.grand_total})`);
        resetBill();
        await refreshTablesAndOrders();
      } finally {
        setBusy(false);
      }
    },
    [
      activeOrder,
      activeStaff.id,
      curr,
      draftItems.length,
      paymentMethod,
      paymentRef,
      persistOrderOrKot,
      refreshTablesAndOrders,
      showToast,
      supabase,
      tables,
      totals.grandTotal,
    ]
  );

  async function handleSavedItemQty(item: OrderItem, nextQty: number) {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('update_order_item_qty', {
        p_order_item_id: item.id,
        p_quantity: nextQty,
        p_cancel: nextQty <= 0,
      });
      if (error) {
        showToast('err', error.message);
        return;
      }
      if (activeOrder) {
        await loadOrderIntoTerminal(activeOrder.id);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleVoidActiveOrder() {
    if (!activeOrder) {
      resetBill();
      return;
    }
    if (!window.confirm(`Cancel order ${activeOrder.order_number}?`)) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('cancel_order', {
        p_order_id: activeOrder.id,
        p_reason: 'Cancelled at POS counter',
      });
      if (error) {
        showToast('err', error.message);
        return;
      }
      showToast('ok', `Order ${activeOrder.order_number} cancelled`);
      resetBill();
      await refreshTablesAndOrders();
    } finally {
      setBusy(false);
    }
  }

  // Keyboard shortcuts (F2 search, F4 KOT, F8 Save & Print, F9 Settle & Print)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        persistOrderOrKot({ sendKot: true, printKot: false });
      } else if (e.key === 'F8') {
        e.preventDefault();
        handleSaveAndPrintBill();
      } else if (e.key === 'F9') {
        e.preventDefault();
        handleSettleAndPrint();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSaveAndPrintBill, handleSettleAndPrint, persistOrderOrKot]);

  const selectedTable = tables.find((t) => t.id === selectedTableId) ?? null;

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F6FA]">
      <PosHeader
        restaurant={restaurant}
        outlet={outlet}
        staff={staff}
        allStaff={allStaff}
        activeStaff={activeStaff}
        onSwitchStaff={setActiveStaff}
      />

      {toast && (
        <div
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-2xl shadow-xl border text-xs font-semibold text-white backdrop-blur-md no-print ${
            toast.type === 'ok'
              ? 'bg-emerald-600/95 border-emerald-400/40'
              : 'bg-rose-600/95 border-rose-400/40'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Main 3-Column iPadOS POS Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row gap-3 p-2.5 sm:p-3.5 min-h-0 overflow-hidden no-print">
        {/* Column 1: Floating Category Dock */}
        <aside className="lg:w-48 ios-card rounded-3xl p-2 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-y-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('favorites');
              setSearchQuery('');
            }}
            className={`px-3.5 py-2.5 rounded-2xl text-left text-[12px] font-semibold flex items-center gap-2 whitespace-nowrap active:scale-[0.98] transition cursor-pointer ${
              selectedCategory === 'favorites'
                ? 'bg-gradient-to-r from-rose-600 to-rose-500 text-white shadow-sm shadow-rose-500/20'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
            }`}
          >
            <Star
              className={`w-3.5 h-3.5 shrink-0 ${
                selectedCategory === 'favorites'
                  ? 'fill-amber-300 text-amber-200'
                  : 'fill-amber-400 text-amber-500'
              }`}
            />
            <span>Favorites</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('all');
              setSearchQuery('');
            }}
            className={`px-3.5 py-2.5 rounded-2xl text-left text-[12px] font-semibold whitespace-nowrap active:scale-[0.98] transition cursor-pointer ${
              selectedCategory === 'all'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
            }`}
          >
            All Items
          </button>
          <div className="hidden lg:block h-px bg-slate-100 my-1 mx-1.5" />
          {categories
            .filter((c) => c.is_active)
            .map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat.id);
                  setSearchQuery('');
                }}
                className={`px-3.5 py-2.5 rounded-2xl text-left text-[12px] font-semibold whitespace-nowrap active:scale-[0.98] transition cursor-pointer ${
                  selectedCategory === cat.id
                    ? 'bg-gradient-to-r from-rose-600 to-rose-500 text-white shadow-sm shadow-rose-500/20'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                }`}
              >
                {cat.name}
              </button>
            ))}
        </aside>

        {/* Column 2: Menu Spotlight & Squircle Grid */}
        <section className="flex-1 flex flex-col gap-3 min-w-0">
          {/* Search + iOS Segmented Food Filter Bar */}
          <div className="ios-card rounded-2xl p-2 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchQuery.trim()) {
                    const exact = menuItems.find(
                      (m) =>
                        m.shortcode?.toLowerCase() === searchQuery.trim().toLowerCase()
                    );
                    if (exact) {
                      handleMenuCardClick(exact);
                      setSearchQuery('');
                    } else if (filteredMenu.length === 1) {
                      handleMenuCardClick(filteredMenu[0]);
                      setSearchQuery('');
                    }
                  }
                }}
                placeholder="Search item or shortcode (Enter to add)..."
                className="w-full pl-9 pr-11 py-2 rounded-xl bg-slate-100/85 hover:bg-slate-100 focus:bg-white border border-transparent focus:border-rose-300 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500/15 transition"
              />
              <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-md bg-white border border-slate-200/80 text-[10px] font-bold text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2">
                F2
              </span>
            </div>

            <div className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl border border-slate-200/70">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'veg', label: 'Veg' },
                  { id: 'non_veg', label: 'Non-Veg' },
                  { id: 'egg', label: 'Egg' },
                  { id: 'beverage', label: 'Bev' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFoodFilter(f.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition active:scale-[0.97] cursor-pointer ${
                    foodFilter === f.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowRunningModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100/80 border border-amber-200/90 text-amber-800 text-xs font-semibold active:scale-[0.97] transition cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              <span>Running / Hold</span>
              <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold tabular-nums">
                {openOrders.length}
              </span>
            </button>
          </div>

          {/* Menu Grid */}
          <div className="flex-1 overflow-y-auto pr-0.5 pb-1">
            {filteredMenu.length === 0 ? (
              <div className="h-56 ios-card rounded-3xl flex flex-col items-center justify-center text-xs text-slate-500 gap-1.5">
                <Search className="w-6 h-6 text-slate-300" />
                <p className="font-semibold text-slate-600">No matching menu items</p>
                <p className="text-[11px] text-slate-400">Try clearing filters or searching another dish.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
                {filteredMenu.map((item) => {
                  const accentDot =
                    item.food_type === 'veg'
                      ? 'bg-emerald-500'
                      : item.food_type === 'non_veg'
                      ? 'bg-rose-500'
                      : item.food_type === 'egg'
                      ? 'bg-amber-500'
                      : 'bg-sky-500';
                  const hasMods =
                    (variantsByItem.get(item.id)?.length ?? 0) > 0 ||
                    (addonGroupsByItem.get(item.id)?.length ?? 0) > 0;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={!item.is_available}
                      onClick={() => handleMenuCardClick(item)}
                      className="group bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_4px_14px_-6px_rgba(15,23,42,0.07)] hover:shadow-[0_12px_28px_-10px_rgba(225,29,72,0.2)] hover:border-rose-300/80 active:scale-[0.97] transition duration-150 flex flex-col justify-between min-h-[104px] text-left cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <div className="space-y-1.5 w-full">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className={`w-1.5 h-1.5 rounded-full ${accentDot}`} />
                            {item.shortcode && (
                              <span className="text-[10px] font-mono font-semibold text-slate-400">
                                #{item.shortcode}
                              </span>
                            )}
                          </div>
                          <FoodTypeBadge type={item.food_type} />
                        </div>
                        <p className="text-[13px] font-semibold tracking-tight text-slate-900 leading-snug line-clamp-2 group-hover:text-rose-700 transition-colors">
                          {item.name}
                        </p>
                      </div>

                      <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-slate-100 w-full">
                        <span className="text-[15px] font-bold tracking-tight text-slate-900 tabular-nums">
                          <span className="text-slate-400 font-semibold text-xs mr-0.5">{curr}</span>
                          {Number(item.base_price).toFixed(0)}
                        </span>
                        {hasMods && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-600 border border-indigo-100">
                            Customize
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Column 3: Floating iPadOS Order Sheet */}
        <aside className="w-full lg:w-[420px] xl:w-[440px] ios-card rounded-3xl flex flex-col shrink-0 max-h-[calc(100vh-80px)] overflow-hidden">
          {/* Segmented iOS Order Type Control */}
          <div className="p-2.5 border-b border-slate-100 bg-slate-50/70">
            <div className="grid grid-cols-3 bg-slate-200/75 p-1 rounded-2xl gap-1">
              {(
                [
                  { id: 'dine_in', label: 'Dine In' },
                  { id: 'delivery', label: 'Delivery' },
                  { id: 'takeaway', label: 'Pick Up' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setOrderType(t.id)}
                  className={`py-2 rounded-xl text-xs font-bold transition active:scale-[0.97] cursor-pointer ${
                    orderType === t.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Table / Guest Context Strip */}
          <div className="p-3 border-b border-slate-100 bg-white space-y-2">
            {orderType === 'dine_in' ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowTableModal(true)}
                  className="flex-1 inline-flex items-center justify-between px-3 py-2 rounded-xl border border-slate-200/90 bg-slate-50/70 hover:bg-white hover:border-rose-300 text-xs font-semibold transition cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 text-slate-900">
                    <Grid2x2 className="w-3.5 h-3.5 text-rose-500" />
                    {selectedTable
                      ? `Table ${selectedTable.table_number} · ${selectedTable.status.toUpperCase()}`
                      : 'Select Dining Table'}
                  </span>
                  <span className="text-[11px] text-rose-600 font-semibold">Change</span>
                </button>

                <div className="inline-flex items-center gap-1.5 bg-slate-50/70 border border-slate-200/90 rounded-xl px-2 py-1.5">
                  <Users className="w-3.5 h-3.5 text-slate-400" />
                  <button
                    type="button"
                    onClick={() => setPax((p) => Math.max(1, p - 1))}
                    className="p-1 hover:bg-white rounded-lg text-slate-600 transition cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="text-xs font-bold w-4 text-center tabular-nums">{pax}</span>
                  <button
                    type="button"
                    onClick={() => setPax((p) => p + 1)}
                    className="p-1 hover:bg-white rounded-lg text-slate-600 transition cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                {activeOrder && (
                  <button
                    type="button"
                    onClick={resetBill}
                    title="Start New Blank Bill"
                    className="p-2 rounded-xl border border-slate-200/90 bg-slate-50 hover:bg-white text-slate-600 transition cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                  </button>
                )}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="Customer Mobile"
                className="rounded-xl border border-slate-200/90 bg-slate-50/70 focus:bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-rose-500/15 focus:border-rose-400 transition"
              />
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Guest Name"
                className="rounded-xl border border-slate-200/90 bg-slate-50/70 focus:bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-rose-500/15 focus:border-rose-400 transition"
              />
            </div>

            {orderType === 'delivery' && (
              <input
                type="text"
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="Delivery Address / Landmark"
                className="w-full rounded-xl border border-slate-200/90 bg-slate-50/70 focus:bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-rose-500/15 focus:border-rose-400 transition"
              />
            )}
          </div>

          {/* Cart Items Table */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {savedItems.length === 0 && draftItems.length === 0 ? (
              <div className="h-48 flex flex-col items-center justify-center text-slate-400 text-xs gap-2 px-6 text-center">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400">
                  <Receipt className="w-6 h-6" />
                </div>
                <p className="font-semibold text-slate-600">Current Ticket is Empty</p>
                <p className="text-[11px] text-slate-400">
                  Tap menu items on the left or press F2 to quick-add by shortcode.
                </p>
              </div>
            ) : (
              <>
                {savedItems.map((item) => {
                  const unit = Number(item.unit_price) + Number(item.addons_total);
                  return (
                    <div key={`saved-${item.id}`} className="px-3.5 py-2.5 text-xs bg-emerald-50/35">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-700">
                              {item.is_kot_sent ? 'KOT' : 'SAVED'}
                            </span>
                            <span className="font-semibold text-slate-900 truncate">
                              {item.item_name}
                              {item.variant_name ? ` (${item.variant_name})` : ''}
                            </span>
                          </div>
                          {item.addons_json?.length > 0 && (
                            <p className="text-[10px] text-slate-500 mt-0.5">
                              + {item.addons_json.map((a) => a.name).join(', ')}
                            </p>
                          )}
                          {item.notes && (
                            <p className="text-[10px] text-amber-700 font-medium mt-0.5">
                              Note: {item.notes}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-0.5 shadow-2xs">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleSavedItemQty(item, item.quantity - 1)}
                              className="p-1 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="px-2 font-bold tabular-nums">{item.quantity}</span>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleSavedItemQty(item, item.quantity + 1)}
                              className="p-1 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                          <span className="font-bold text-slate-900 w-14 text-right tabular-nums">
                            {curr}
                            {(unit * item.quantity).toFixed(0)}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleSavedItemQty(item, 0)}
                            title="Void Item"
                            className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {draftItems.map((d) => {
                  const unit =
                    (d.variant ? Number(d.variant.price) : Number(d.menuItem.base_price)) +
                    d.addons.reduce((s, a) => s + a.price, 0);
                  return (
                    <div key={d.key} className="px-3.5 py-2.5 text-xs hover:bg-slate-50/70 transition">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-700">
                              NEW
                            </span>
                            <span className="font-semibold text-slate-900 truncate">
                              {d.menuItem.name}
                              {d.variant ? ` (${d.variant.name})` : ''}
                            </span>
                          </div>
                          {d.addons.length > 0 && (
                            <p className="text-[10px] text-slate-500 mt-0.5">
                              + {d.addons.map((a) => a.name).join(', ')}
                            </p>
                          )}
                          {d.notes && (
                            <p className="text-[10px] text-amber-700 font-medium mt-0.5">
                              Note: {d.notes}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            title="Add kitchen note"
                            onClick={() =>
                              setEditingDraftNoteKey(
                                editingDraftNoteKey === d.key ? null : d.key
                              )
                            }
                            className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <div className="inline-flex items-center bg-slate-100/90 border border-slate-200/80 rounded-xl p-0.5">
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
                              className="p-1 hover:bg-white rounded-lg transition cursor-pointer"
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
                              className="p-1 hover:bg-white rounded-lg transition cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                          <span className="font-bold text-slate-900 w-14 text-right tabular-nums">
                            {curr}
                            {(unit * d.quantity).toFixed(0)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setDraftItems((prev) => prev.filter((x) => x.key !== d.key))
                            }
                            className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {editingDraftNoteKey === d.key && (
                        <input
                          type="text"
                          value={d.notes}
                          onChange={(e) =>
                            setDraftItems((prev) =>
                              prev.map((x) =>
                                x.key === d.key ? { ...x, notes: e.target.value } : x
                              )
                            )
                          }
                          placeholder="Kitchen instruction (e.g. Less spicy, No onion)..."
                          className="mt-2 w-full rounded-xl border border-amber-300 bg-amber-50/80 px-2.5 py-1.5 text-[11px] focus:outline-none focus:ring-2 focus:ring-amber-400/30"
                        />
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </div>

          {/* Totals, Discounts & Checkout Dock */}
          <div className="border-t border-slate-200/80 bg-slate-50/80 p-3.5 space-y-3 text-xs">
            {/* Discount & Charges row */}
            <div className="grid grid-cols-3 gap-2">
              <div className="flex rounded-xl border border-slate-200 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() =>
                    setDiscountMode((m) => (m === 'percent' ? 'flat' : 'percent'))
                  }
                  className="px-2.5 bg-slate-100 hover:bg-slate-200/70 font-bold text-slate-700 border-r border-slate-200 transition cursor-pointer"
                  title="Toggle % or Flat Discount"
                >
                  {discountMode === 'percent' ? '%' : curr}
                </button>
                <input
                  type="number"
                  min={0}
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  placeholder="Disc"
                  className="w-full px-2 py-1.5 text-xs tabular-nums focus:outline-none"
                />
              </div>
              <input
                type="number"
                min={0}
                value={packagingCharge}
                onChange={(e) => setPackagingCharge(e.target.value)}
                placeholder="Pkg ₹"
                title="Packaging Charge"
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums focus:outline-none focus:border-rose-400"
              />
              <input
                type="number"
                min={0}
                value={serviceCharge}
                onChange={(e) => setServiceCharge(e.target.value)}
                placeholder="Srv ₹"
                title="Service Charge"
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums focus:outline-none focus:border-rose-400"
              />
            </div>

            {/* Tax & Grand Total Summary */}
            <div className="bg-white rounded-2xl p-3 border border-slate-200/75 space-y-1 text-[11px] text-slate-500">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-medium text-slate-700 tabular-nums">
                  {curr}
                  {totals.subtotal.toFixed(2)}
                </span>
              </div>
              {totals.discountAmount > 0 && (
                <div className="flex justify-between text-emerald-600 font-semibold">
                  <span>Discount</span>
                  <span className="tabular-nums">
                    -{curr}
                    {totals.discountAmount.toFixed(2)}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span>CGST + SGST {outlet.tax_inclusive ? '(Incl.)' : ''}</span>
                <span className="font-medium text-slate-700 tabular-nums">
                  {curr}
                  {totals.cgst.toFixed(2)} + {curr}
                  {totals.sgst.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between items-center pt-2 mt-1 border-t border-slate-100 text-sm font-bold text-slate-900">
                <span>Grand Total</span>
                <span className="text-lg font-extrabold tracking-tight text-slate-900 tabular-nums">
                  {curr}
                  {totals.grandTotal.toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            {/* Payment Mode Segmented Bar */}
            <div className="grid grid-cols-5 gap-1 bg-slate-200/75 p-1 rounded-2xl">
              {(['cash', 'upi', 'card', 'split', 'due'] as PaymentMethod[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPaymentMethod(mode)}
                  className={`py-1.5 rounded-xl text-[11px] font-bold uppercase transition active:scale-[0.97] cursor-pointer ${
                    paymentMethod === mode
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            {/* Tactile Action Buttons */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => persistOrderOrKot({ sendKot: false })}
                className="py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-200/90 font-semibold text-xs active:scale-[0.97] transition cursor-pointer disabled:opacity-50"
              >
                Save
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveAndPrintBill}
                className="py-2.5 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white font-semibold text-xs shadow-sm shadow-rose-500/20 inline-flex items-center justify-center gap-1.5 active:scale-[0.97] transition cursor-pointer disabled:opacity-50"
              >
                <Printer className="w-3.5 h-3.5" />
                Save & Print
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => persistOrderOrKot({ sendKot: false, isHold: true })}
                className="py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 font-semibold text-xs inline-flex items-center justify-center gap-1 active:scale-[0.97] transition cursor-pointer disabled:opacity-50"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                Hold
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => persistOrderOrKot({ sendKot: true, printKot: false })}
                className="py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs active:scale-[0.97] transition cursor-pointer disabled:opacity-50"
              >
                KOT (F4)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => persistOrderOrKot({ sendKot: true, printKot: true })}
                className="py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs shadow-sm shadow-indigo-500/20 active:scale-[0.97] transition cursor-pointer disabled:opacity-50"
              >
                KOT & Print
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSettleAndPrint()}
                className="py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-700 hover:to-emerald-600 text-white font-semibold text-xs shadow-sm shadow-emerald-500/25 inline-flex items-center justify-center gap-1.5 active:scale-[0.97] transition cursor-pointer disabled:opacity-50"
              >
                <CreditCard className="w-3.5 h-3.5" />
                Settle (F9)
              </button>
            </div>

            {activeOrder && (
              <button
                type="button"
                disabled={busy}
                onClick={handleVoidActiveOrder}
                className="w-full py-2 rounded-xl border border-rose-200/90 bg-rose-50/70 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.99] transition cursor-pointer"
              >
                <Ban className="w-3 h-3" />
                Cancel Running Order ({activeOrder.order_number})
              </button>
            )}
          </div>
        </aside>
      </div>

      {/* Modal: Variant & Add-on Modifier */}
      {modifierItem && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-3xl max-w-md w-full max-h-[88vh] overflow-y-auto p-6 shadow-2xl border border-slate-200/80 space-y-5">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3.5">
              <div className="flex items-center gap-2.5">
                <FoodTypeBadge type={modifierItem.food_type} />
                <div>
                  <h3 className="font-bold text-slate-900 tracking-tight">{modifierItem.name}</h3>
                  <p className="text-xs text-slate-500">Customize portion, add-ons & instructions</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModifierItem(null)}
                className="p-2 hover:bg-slate-100 rounded-full text-slate-500 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(variantsByItem.get(modifierItem.id)?.length ?? 0) > 0 && (
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Portion / Variant
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(variantsByItem.get(modifierItem.id) ?? []).map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setModVariantId(v.id)}
                      className={`p-3 rounded-2xl border text-left text-xs font-semibold flex justify-between active:scale-[0.98] transition cursor-pointer ${
                        modVariantId === v.id
                          ? 'border-rose-500 bg-rose-50 text-rose-700 ring-1 ring-rose-500/20'
                          : 'border-slate-200 hover:bg-slate-50 text-slate-800'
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
              </div>
            )}

            {(addonGroupsByItem.get(modifierItem.id) ?? []).map((grp) => (
              <div key={grp.id}>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                  {grp.name}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(grp.items ?? []).map((addon) => {
                    const checked = modAddonIds.includes(addon.id);
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        onClick={() =>
                          setModAddonIds((prev) =>
                            checked
                              ? prev.filter((id) => id !== addon.id)
                              : [...prev, addon.id]
                          )
                        }
                        className={`p-2.5 rounded-xl border text-left text-xs flex justify-between active:scale-[0.98] transition cursor-pointer ${
                          checked
                            ? 'border-rose-500 bg-rose-50 text-rose-700 font-semibold'
                            : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="truncate">{addon.name}</span>
                        <span className="tabular-nums">
                          +{curr}
                          {Number(addon.price).toFixed(0)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                Special Kitchen Note
              </label>
              <input
                type="text"
                value={modNotes}
                onChange={(e) => setModNotes(e.target.value)}
                placeholder="e.g. Make it Jain, extra butter..."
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
                <span className="text-sm font-bold px-2.5 tabular-nums">{modQty}</span>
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
                onClick={handleConfirmModifier}
                className="bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white text-xs font-semibold px-6 py-3 rounded-2xl shadow-sm shadow-rose-500/25 active:scale-[0.98] transition cursor-pointer"
              >
                Add to Bill
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Quick Table Picker */}
      {showTableModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-3xl max-w-3xl w-full max-h-[85vh] overflow-y-auto p-6 shadow-2xl border border-slate-200/80 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <div>
                <h3 className="font-bold text-slate-900 tracking-tight">Select Dining Table</h3>
                <p className="text-[11px] text-slate-500">Tap a blank table to start or an active table to resume</p>
              </div>
              <button
                type="button"
                onClick={() => setShowTableModal(false)}
                className="p-2 hover:bg-slate-100 rounded-full text-slate-500 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-5">
              {areas.map((area) => {
                const areaTables = tables.filter((t) => t.area_id === area.id);
                if (areaTables.length === 0) return null;
                return (
                  <div key={area.id}>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2.5">
                      {area.name}
                    </p>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                      {areaTables.map((tbl) => {
                        const ord = openOrders.find((o) => o.id === tbl.current_order_id);
                        return (
                          <button
                            key={tbl.id}
                            type="button"
                            onClick={() => handleSelectTable(tbl)}
                            className={`p-3.5 rounded-2xl border text-center active:scale-[0.97] transition cursor-pointer ${
                              tbl.status === 'running'
                                ? 'bg-rose-50/90 border-rose-300 text-rose-700 shadow-xs'
                                : tbl.status === 'printed'
                                ? 'bg-amber-50/90 border-amber-300 text-amber-800 shadow-xs'
                                : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-sm text-slate-800'
                            }`}
                          >
                            <p className="font-bold text-sm">{tbl.table_number}</p>
                            <p className="text-[10px] font-semibold uppercase mt-1 tabular-nums">
                              {ord ? `${curr}${Number(ord.grand_total).toFixed(0)}` : tbl.status}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Running & Held Orders */}
      {showRunningModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 shadow-2xl border border-slate-200/80 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <div>
                <h3 className="font-bold text-slate-900 tracking-tight">
                  Running & Held Orders ({openOrders.length})
                </h3>
                <p className="text-[11px] text-slate-500">Tap any ticket to load it back onto your register</p>
              </div>
              <button
                type="button"
                onClick={() => setShowRunningModal(false)}
                className="p-2 hover:bg-slate-100 rounded-full text-slate-500 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {openOrders.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 col-span-full text-center">
                  No running or held orders right now.
                </p>
              ) : (
                openOrders.map((ord) => {
                  const tbl = tables.find((t) => t.id === ord.table_id);
                  return (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => {
                        loadOrderIntoTerminal(ord.id);
                        setShowRunningModal(false);
                      }}
                      className="p-4 rounded-2xl border border-slate-200/90 hover:border-rose-300 text-left bg-slate-50/70 hover:bg-rose-50/40 active:scale-[0.98] transition cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs text-slate-900">
                          {tbl ? `Table ${tbl.table_number}` : ord.order_type.toUpperCase()} ·{' '}
                          <span className="font-mono text-slate-500">{ord.order_number}</span>
                        </span>
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                          {ord.status}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span>{ord.customer_name || 'Walk-in Guest'}</span>
                        <span className="font-bold text-rose-600 tabular-nums">
                          {curr}
                          {Number(ord.grand_total).toFixed(0)}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Split Payment */}
      {showSplitModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200/80 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900">Split Payment</h3>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  Total due: {curr}
                  {totals.grandTotal}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSplitModal(false)}
                className="p-2 hover:bg-slate-100 rounded-full text-slate-500 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Cash ({curr})</label>
                <input
                  type="number"
                  min={0}
                  value={splitCash}
                  onChange={(e) => setSplitCash(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">UPI ({curr})</label>
                <input
                  type="number"
                  min={0}
                  value={splitUpi}
                  onChange={(e) => setSplitUpi(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Card ({curr})</label>
                <input
                  type="number"
                  min={0}
                  value={splitCard}
                  onChange={(e) => setSplitCard(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  UPI / Card Ref (Optional)
                </label>
                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const cash = Number(splitCash) || 0;
                  const upi = Number(splitUpi) || 0;
                  const card = Number(splitCard) || 0;
                  if (Math.round(cash + upi + card) !== totals.grandTotal) {
                    showToast(
                      'err',
                      `Split sum (${curr}${cash + upi + card}) must equal ${curr}${totals.grandTotal}`
                    );
                    return;
                  }
                  handleSettleAndPrint('split', [
                    { method: 'cash', amount: cash },
                    { method: 'upi', amount: upi },
                    { method: 'card', amount: card },
                  ]);
                }}
                className="w-full bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-700 hover:to-emerald-600 text-white font-semibold py-3 rounded-2xl shadow-sm shadow-emerald-500/25 active:scale-[0.98] transition cursor-pointer"
              >
                Confirm & Settle Bill
              </button>
            </div>
          </div>
        </div>
      )}

      <ThermalPrintModal
        payload={printPayload}
        restaurant={restaurant}
        outlet={outlet}
        onClose={() => setPrintPayload(null)}
      />
    </div>
  );
}

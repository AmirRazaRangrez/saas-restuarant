import { DEMO_50_DISHES, DEMO_DEPARTMENTS } from './demoMenu.js';

/**
 * Local Disk Database Adapter + Hybrid Plan 2 Waiter Relay Engine.
 * All operational restaurant data (settings, menu, waiters, orders, grocery, expenses)
 * stays permanently inside %APPDATA%\Dominal Cloud POS\pos-data\<CODE>.json on the counter PC.
 */

const FALLBACK_STORAGE_KEY = 'dominal_local_pos_fallback_v1';

let dbCache = null;
let posContextCache = null;
let flushTimer = null;
let syncCatalogTimer = null;
let pollTimer = null;
const processedRelayIds = new Set();

const listeners = {
  settings: new Set(),
  products: new Set(),
  waiters: new Set(),
  orders: new Set(),
  order_items: new Set(),
  grocery_inventory: new Set(),
  expenses: new Set(),
  customers: new Set(),
  dish_recipes: new Set(),
  kot_cancellations: new Set(),
};

class LocalRealtimeChannel {
  constructor(name) {
    this.name = name;
    this.handlers = [];
  }

  on(type, filter, callback) {
    this.handlers.push({ type, filter, callback });
    return this;
  }

  subscribe() {
    this.handlers.forEach((h) => {
      const table = h.filter?.table;
      if (table && listeners[table]) {
        listeners[table].add(h);
      }
    });
    return this;
  }

  unsubscribe() {
    this.handlers.forEach((h) => {
      const table = h.filter?.table;
      if (table && listeners[table]) {
        listeners[table].delete(h);
      }
    });
  }
}

function getLocalDateStr(offsetDays = 0) {
  const ist = new Date(Date.now() + 330 * 60 * 1000 + offsetDays * 86400000);
  return ist.toISOString().slice(0, 10);
}

function buildDefaultDatabase(ctx) {
  const restName = ctx?.restaurantName || 'Dominal Restaurant';
  const restPhone = ctx?.outletPhone || ctx?.ownerPhone || '';
  const addressParts = [ctx?.outletAddress, ctx?.outletCity].filter(Boolean).join(', ');
  const footer = ctx?.outletFooter || `Thank you! Visit ${restName} Again`;

  return {
    settings: [
      {
        id: 1,
        tables: ['1A', '1B', '2', '3', '4', '5'],
        sections: ['FAM', 'COM'],
        table_sections: ['1A:FAM', '1B:FAM', '2:FAM', '3:COM', '4:COM', '5:COM'],
        grocery_groups: ['Bakery', 'Dairy', 'Vegetables', 'Grocery'],
        admin_password: ctx?.initialPosAdminPassword || '1234',
        owner_password: ctx?.initialPosOwnerPassword || '1234',
        waiter_password: '1234',
        pos_password_updated_at: ctx?.posPasswordUpdatedAt || null,
        pending_password_sync: false,
        auto_reset_orders: true,
        restaurant_name: restName,
        restaurant_phone: restPhone,
        restaurant_address: addressParts,
        restaurant_gstin: ctx?.outletGstin || '',
        receipt_footer: footer,
        gst_enabled: Number(ctx?.defaultTaxRate ?? 0) > 0,
        gst_rate: Number(ctx?.defaultTaxRate ?? 0) > 0 ? Number(ctx.defaultTaxRate) : 5,
        gst_mode: ctx?.taxInclusive ? 'inclusive' : 'exclusive',
        payment_fees: { cash: 0, upi: 0, card: 1.8 },
        departments: [...DEMO_DEPARTMENTS],
        department_priorities: {
          Starters: 1,
          Tandoor: 2,
          Beverages: 3,
          Chinese: 4,
          Breads: 5,
          'Main Course': 6,
          'Rice & Biryani': 7,
          Desserts: 8,
          General: 9,
        },
        inventory_mode: 'manual',
        upi_mobile_or_id: '',
        upi_handle: '@ybl',
        upi_payee_name: restName,
        default_container_charge: 0,
        expense_categories: ['Grocery', 'Staff', 'Gas & Fuel', 'Utilities', 'Maintenance', 'Other'],
      },
    ],
    products: DEMO_50_DISHES.map((d, idx) => ({
      id: idx + 1,
      ...d,
      created_at: new Date().toISOString(),
    })),
    waiters: [{ id: 1, name: 'Captain 1', mobile: '', passkey: '1234', created_at: new Date().toISOString() }],
    orders: [],
    order_items: [],
    grocery_inventory: [],
    expenses: [],
    customers: [],
    dish_recipes: [],
    kot_cancellations: [],
    _nextIds: {
      products: DEMO_50_DISHES.length + 1,
      waiters: 2,
      orders: 1,
      order_items: 1,
      grocery_inventory: 1,
      expenses: 1,
      customers: 1,
      dish_recipes: 1,
      kot_cancellations: 1,
      settings: 2,
    },
    _meta: {
      restaurantCode: ctx?.restaurantCode || 'LOCAL',
      planTier: ctx?.planTier || 'pos_only',
      initializedAt: new Date().toISOString(),
    },
  };
}

function normalizeSectionRates(rawMap) {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return {};
  const clean = {};
  Object.entries(rawMap).forEach(([secKey, entry]) => {
    const cleanSec = String(secKey || '').trim();
    if (!cleanSec || !entry || typeof entry !== 'object') return;
    const item = {};
    if (Number(entry.rate_full) > 0) item.rate_full = Number(entry.rate_full);
    if (Number(entry.rate_half) > 0) item.rate_half = Number(entry.rate_half);
    if (Number(entry.custom1_rate) > 0) item.custom1_rate = Number(entry.custom1_rate);
    if (Number(entry.custom2_rate) > 0) item.custom2_rate = Number(entry.custom2_rate);
    if (Object.keys(item).length > 0) {
      clean[cleanSec] = item;
    }
  });
  return clean;
}

function normalizeDatabase(raw, ctx) {
  const base = buildDefaultDatabase(ctx);
  if (!raw || typeof raw !== 'object') return base;

  const settings = Array.isArray(raw.settings) && raw.settings.length > 0 ? raw.settings : base.settings;
  settings[0] = {
    ...base.settings[0],
    ...settings[0],
    payment_fees: { ...base.settings[0].payment_fees, ...(settings[0].payment_fees || {}) },
    departments: Array.isArray(settings[0].departments) && settings[0].departments.length > 0 ? settings[0].departments : base.settings[0].departments,
    department_priorities: { ...base.settings[0].department_priorities, ...(settings[0].department_priorities || {}) },
    expense_categories: Array.isArray(settings[0].expense_categories) && settings[0].expense_categories.length > 0 ? settings[0].expense_categories : base.settings[0].expense_categories,
  };
  if (ctx?.restaurantName && !settings[0].restaurant_name) {
    settings[0].restaurant_name = ctx.restaurantName;
  }

  return {
    settings,
    products: (Array.isArray(raw.products) ? raw.products : []).map((p) => ({
      ...p,
      department: p.department || 'General',
      food_type: p.food_type || 'Veg',
      custom1_label: p.custom1_label || '',
      custom1_rate: p.custom1_rate ? Number(p.custom1_rate) : null,
      custom2_label: p.custom2_label || '',
      custom2_rate: p.custom2_rate ? Number(p.custom2_rate) : null,
      section_rates: normalizeSectionRates(p.section_rates),
    })),
    waiters: Array.isArray(raw.waiters) && raw.waiters.length > 0 ? raw.waiters : base.waiters,
    orders: Array.isArray(raw.orders) ? raw.orders : [],
    order_items: Array.isArray(raw.order_items) ? raw.order_items : [],
    grocery_inventory: Array.isArray(raw.grocery_inventory) ? raw.grocery_inventory : [],
    expenses: Array.isArray(raw.expenses) ? raw.expenses : [],
    customers: Array.isArray(raw.customers) ? raw.customers : [],
    dish_recipes: Array.isArray(raw.dish_recipes) ? raw.dish_recipes : [],
    kot_cancellations: Array.isArray(raw.kot_cancellations) ? raw.kot_cancellations : [],
    _nextIds: { ...base._nextIds, ...(raw._nextIds || {}) },
    _meta: {
      ...(raw._meta || {}),
      restaurantCode: ctx?.restaurantCode || raw._meta?.restaurantCode || 'LOCAL',
      planTier: ctx?.planTier || raw._meta?.planTier || 'pos_only',
    },
  };
}

function scheduleDiskFlush() {
  if (!dbCache) return;
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushDiskNow();
  }, 60);
}

function flushDiskNow() {
  if (!dbCache) return;
  try {
    const cleanSnapshot = JSON.parse(JSON.stringify(dbCache));
    if (window.localPosDb?.writeDb) {
      void Promise.resolve(window.localPosDb.writeDb(cleanSnapshot)).catch((err) => {
        console.error('[localSupabase] Disk IPC writeDb failed:', err);
      });
    } else {
      localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(cleanSnapshot));
    }
  } catch (err) {
    console.error('[localSupabase] Failed to persist local database:', err);
  }
}

function emitEvent(table, eventType, newRow, oldRow) {
  const tableListeners = listeners[table];
  if (!tableListeners) return;
  tableListeners.forEach((handler) => {
    const targetEvent = handler.filter?.event || '*';
    if (targetEvent === '*' || targetEvent.toUpperCase() === eventType.toUpperCase()) {
      try {
        handler.callback({
          schema: 'public',
          table,
          eventType: eventType.toUpperCase(),
          new: newRow ? { ...newRow } : null,
          old: oldRow ? { ...oldRow } : null,
        });
      } catch (err) {
        console.error('[localSupabase] Subscriber callback error:', err);
      }
    }
  });
}

function schedulePlan2CatalogSync(tablesTouched = []) {
  if (!posContextCache || posContextCache.planTier !== 'pos_waiter_kds') return;
  if (!window.localPosDb?.syncWaiterCatalog) return;
  if (
    !tablesTouched.some((t) => ['products', 'settings', 'waiters', 'orders', 'order_items'].includes(t))
  ) {
    return;
  }
  if (syncCatalogTimer) clearTimeout(syncCatalogTimer);
  syncCatalogTimer = setTimeout(() => {
    void triggerImmediateWaiterCatalogSync();
  }, 450);
}

export async function triggerImmediateWaiterCatalogSync() {
  if (!dbCache || !posContextCache || posContextCache.planTier !== 'pos_waiter_kds') return;
  if (!window.localPosDb?.syncWaiterCatalog) return;

  const s = dbCache.settings?.[0] || {};
  const today = getLocalDateStr();
  const tableMap = {};
  if (Array.isArray(s.table_sections)) {
    s.table_sections.forEach((entry) => {
      if (typeof entry === 'string' && entry.includes(':')) {
        const [tbl, sec] = entry.split(':');
        if (tbl && sec) tableMap[tbl] = sec;
      }
    });
  }

  const activeTables = (dbCache.orders || [])
    .filter((o) => o.status === 'accepted' && o.order_date === today && o.table_number !== 'Parcel')
    .map((o) => ({
      local_order_ref: String(o.id),
      relay_id: o.relay_id || null,
      token_number: o.token_number,
      table_number: o.table_number,
      section: o.section,
      waiter_name: o.waiter_name,
      total_amount: Number(o.total_amount || 0),
      created_at: o.created_at,
      items: (dbCache.order_items || []).filter((i) => i.order_id === o.id),
    }));

  try {
    await window.localPosDb.syncWaiterCatalog({
      products: dbCache.products || [],
      tables: Array.isArray(s.tables) ? s.tables : [],
      sections: Array.isArray(s.sections) ? s.sections : [],
      tableSections: tableMap,
      waiters: (dbCache.waiters || []).map((w) => ({
        id: w.id,
        name: w.name,
        mobile: w.mobile || '',
        passkey: w.passkey || s.waiter_password || '1234',
      })),
      settings: {
        restaurant_name: s.restaurant_name || posContextCache.restaurantName,
        restaurant_phone: s.restaurant_phone || posContextCache.outletPhone || '',
        waiter_password: s.waiter_password || s.admin_password || '1234',
      },
      activeTables,
    });
  } catch (err) {
    console.warn('[waiter-sync] Offline or sync deferred:', err);
  }
}

export async function clearSettledRelayOnServer(payload) {
  if (!posContextCache || posContextCache.planTier !== 'pos_waiter_kds') return;
  if (!window.localPosDb?.clearSettledWaiterRelay) return;
  try {
    await window.localPosDb.clearSettledWaiterRelay(payload);
    void triggerImmediateWaiterCatalogSync();
  } catch (err) {
    console.warn('[waiter-clear] Clear relay deferred:', err);
  }
}

async function pollRelayOrdersOnce() {
  if (!dbCache || !posContextCache || posContextCache.planTier !== 'pos_waiter_kds') return;
  if (!window.localPosDb?.pollWaiterRelay) return;

  try {
    const res = await window.localPosDb.pollWaiterRelay();
    if (!res?.ok || !Array.isArray(res.pendingOrders)) return;

    const today = getLocalDateStr();
    for (const relayOrder of res.pendingOrders) {
      if (!relayOrder?.id || processedRelayIds.has(relayOrder.id)) continue;

      const existingLocal = (dbCache.orders || []).find((o) => o.relay_id === relayOrder.id);
      if (existingLocal) {
        processedRelayIds.add(relayOrder.id);
        continue;
      }

      processedRelayIds.add(relayOrder.id);

      // Handle table move requests sent from Waiter Phone
      if (relayOrder.action_type === 'move_table' && relayOrder.move_info) {
        const { from_table, to_table, from_section, to_section } = relayOrder.move_info;
        const targetLocal = (dbCache.orders || []).find(
          (o) =>
            o.status === 'accepted' &&
            o.order_date === today &&
            o.table_number === from_table &&
            (!from_section || o.section === from_section)
        );
        if (targetLocal) {
          targetLocal.table_number = to_table;
          if (to_section) targetLocal.section = to_section;
          flushDiskNow();
          emitEvent('orders', 'UPDATE', targetLocal, targetLocal);
          void window.localPosDb.updateWaiterRelayStatus({
            relayId: relayOrder.id,
            status: 'accepted',
            localOrderRef: String(targetLocal.id),
            tokenNumber: String(targetLocal.token_number || ''),
          });
          void clearSettledRelayOnServer({ relayIds: [relayOrder.id] });
          void triggerImmediateWaiterCatalogSync();
        }
        continue;
      }

      // Convert Waiter Relay pending order into local pending order so Chowpati approval modal + audio trigger
      const newOrderId = dbCache._nextIds.orders++;
      const openParent = (dbCache.orders || []).find(
        (o) =>
          o.status === 'accepted' &&
          o.order_date === today &&
          o.table_number === relayOrder.table_number &&
          (!relayOrder.section || o.section === relayOrder.section) &&
          relayOrder.table_number !== 'Parcel'
      );

      const parentIdNum = relayOrder.local_order_ref
        ? Number(relayOrder.local_order_ref)
        : openParent?.id || null;

      const newOrderRow = {
        id: newOrderId,
        relay_id: relayOrder.id,
        table_number: relayOrder.table_number,
        section: relayOrder.section || openParent?.section || 'FAM',
        waiter_name: relayOrder.waiter_name || 'Captain',
        status: 'pending',
        total_amount: Number(relayOrder.total_amount || 0),
        payment_method: 'Cash',
        token_number: null,
        parent_order_id: parentIdNum,
        order_date: relayOrder.order_date || today,
        created_at: relayOrder.created_at || new Date().toISOString(),
      };

      dbCache.orders.push(newOrderRow);

      const items = Array.isArray(relayOrder.items) ? relayOrder.items : [];
      items.forEach((it) => {
        const itemId = dbCache._nextIds.order_items++;
        dbCache.order_items.push({
          id: itemId,
          order_id: newOrderId,
          product_id: it.product_id ?? null,
          product_name: it.product_name,
          variant: it.variant || 'Full',
          quantity: Number(it.quantity || 1),
          rate: Number(it.rate || 0),
          subtotal: Number(it.subtotal || 0),
        });
      });

      flushDiskNow();
      emitEvent('orders', 'INSERT', newOrderRow, null);
    }
  } catch {
    // Non-fatal offline polling guard
  }
}

export function getPosContext() {
  return posContextCache;
}

export function refreshDbFromRestore(restoredData) {
  dbCache = normalizeDatabase(restoredData, posContextCache);
  flushDiskNow();
  Object.keys(listeners).forEach((tbl) => emitEvent(tbl, 'UPDATE', {}, {}));
  schedulePlan2CatalogSync(['products', 'settings', 'waiters', 'orders']);
}

export async function syncLocalPasswordsToCloud(payload = {}) {
  if (!dbCache || !window.localPosDb?.syncPasswords) return { ok: false };
  const s0 = dbCache.settings?.[0] || {};
  const posOwnerPassword = payload.posOwnerPassword ?? s0.owner_password;
  const posAdminPassword = payload.posAdminPassword ?? s0.admin_password;
  try {
    const res = await window.localPosDb.syncPasswords({ posOwnerPassword, posAdminPassword });
    if (res?.ok && dbCache.settings?.[0]) {
      dbCache.settings[0].pending_password_sync = false;
      if (res.posPasswordUpdatedAt) {
        dbCache.settings[0].pos_password_updated_at = res.posPasswordUpdatedAt;
      }
      scheduleDiskFlush();
    }
    return res;
  } catch {
    return { ok: false, offline: true };
  }
}

export async function initLocalDatabase() {
  if (dbCache) return { context: posContextCache, db: dbCache };

  try {
    if (window.localPosDb?.getPosContext) {
      posContextCache = await window.localPosDb.getPosContext();
    }
    let diskRaw = null;
    if (window.localPosDb?.readDb) {
      diskRaw = await window.localPosDb.readDb();
    } else {
      const ls = localStorage.getItem(FALLBACK_STORAGE_KEY);
      if (ls) diskRaw = JSON.parse(ls);
    }

    dbCache = normalizeDatabase(diskRaw, posContextCache);
    if (!diskRaw) {
      flushDiskNow();
    }
  } catch (err) {
    console.error('[localSupabase] Init fallback:', err);
    dbCache = buildDefaultDatabase(posContextCache);
  }

  // Subscribe to cloud-pushed password updates (Developer Console -> Client PC)
  if (window.localPosDb?.onPasswordsSynced) {
    window.localPosDb.onPasswordsSynced((synced) => {
      if (dbCache?.settings?.[0]) {
        const oldRow = { ...dbCache.settings[0] };
        if (synced?.owner_password) dbCache.settings[0].owner_password = synced.owner_password;
        if (synced?.admin_password) dbCache.settings[0].admin_password = synced.admin_password;
        if (synced?.pos_password_updated_at) {
          dbCache.settings[0].pos_password_updated_at = synced.pos_password_updated_at;
        }
        dbCache.settings[0].pending_password_sync = false;
        emitEvent('settings', 'UPDATE', dbCache.settings[0], oldRow);
      }
    });
  }

  // Initial sync up to cloud vault if PC hasn't uploaded its local passwords yet or had pending offline edits
  const s0 = dbCache.settings?.[0];
  if (s0 && (!posContextCache?.posPasswordUpdatedAt || s0.pending_password_sync)) {
    void syncLocalPasswordsToCloud();
  }

  // Sync Waiter catalog immediately & start Plan 2 background relay poller
  if (posContextCache?.planTier === 'pos_waiter_kds') {
    void triggerImmediateWaiterCatalogSync();
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      void pollRelayOrdersOnce();
    }, 3500);
    void pollRelayOrdersOnce();
  }

  return { context: posContextCache, db: dbCache };
}

function getDb() {
  if (!dbCache) {
    dbCache = buildDefaultDatabase(posContextCache);
  }
  return dbCache;
}

class LocalQueryBuilder {
  constructor(table) {
    this.table = table;
    this.operation = 'select';
    this.filters = [];
    this.sorts = [];
    this.limitVal = null;
    this.rangeVal = null;
    this.isSingle = false;
    this.isMaybeSingle = false;
    this.insertData = null;
    this.updateData = null;
    this.upsertOptions = null;
    this.selectQuery = '*';
    this.returnData = false;
  }

  select(query = '*') {
    if (this.operation === 'insert' || this.operation === 'update' || this.operation === 'upsert') {
      this.returnData = true;
      this.selectQuery = query;
      return this;
    }
    this.operation = 'select';
    this.selectQuery = query;
    return this;
  }

  insert(data) {
    this.operation = 'insert';
    this.insertData = Array.isArray(data) ? data : [data];
    return this;
  }

  upsert(data, options = {}) {
    this.operation = 'upsert';
    this.insertData = Array.isArray(data) ? data : [data];
    this.upsertOptions = options;
    return this;
  }

  update(data) {
    this.operation = 'update';
    this.updateData = data;
    return this;
  }

  delete() {
    this.operation = 'delete';
    return this;
  }

  eq(col, val) {
    this.filters.push((row) => row[col] === val);
    return this;
  }

  neq(col, val) {
    this.filters.push((row) => row[col] !== val);
    return this;
  }

  gt(col, val) {
    this.filters.push((row) => row[col] > val);
    return this;
  }

  gte(col, val) {
    this.filters.push((row) => row[col] >= val);
    return this;
  }

  lt(col, val) {
    this.filters.push((row) => row[col] < val);
    return this;
  }

  lte(col, val) {
    this.filters.push((row) => row[col] <= val);
    return this;
  }

  is(col, val) {
    this.filters.push((row) => (val === null ? row[col] === null || row[col] === undefined : row[col] === val));
    return this;
  }

  in(col, values) {
    const arr = Array.isArray(values) ? values : [];
    this.filters.push((row) => arr.includes(row[col]));
    return this;
  }

  like(col, pattern) {
    const regex = new RegExp(`^${String(pattern).replace(/%/g, '.*').replace(/_/g, '.')}$`);
    this.filters.push((row) => regex.test(String(row[col] ?? '')));
    return this;
  }

  ilike(col, pattern) {
    const regex = new RegExp(`^${String(pattern).replace(/%/g, '.*').replace(/_/g, '.')}$`, 'i');
    this.filters.push((row) => regex.test(String(row[col] ?? '')));
    return this;
  }

  not(col, op, val) {
    if (op === 'is' && val === null) {
      this.filters.push((row) => row[col] !== null && row[col] !== undefined);
    } else if (op === 'eq') {
      this.filters.push((row) => row[col] !== val);
    } else if (op === 'in') {
      let arr = [];
      if (typeof val === 'string' && val.startsWith('(') && val.endsWith(')')) {
        arr = val.slice(1, -1).split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, ''));
      } else if (Array.isArray(val)) {
        arr = val;
      }
      this.filters.push((row) => !arr.includes(row[col]));
    }
    return this;
  }

  order(col, { ascending = true } = {}) {
    this.sorts.push({ col, ascending });
    return this;
  }

  limit(n) {
    this.limitVal = n;
    return this;
  }

  range(from, to) {
    this.rangeVal = { from, to };
    return this;
  }

  single() {
    this.isSingle = true;
    return this;
  }

  maybeSingle() {
    this.isMaybeSingle = true;
    return this;
  }

  then(resolve, reject) {
    this.execute().then(resolve, reject);
  }

  async execute() {
    const db = getDb();
    let rows = [...(db[this.table] || [])];

    const matchesFilters = (row) => this.filters.every((f) => f(row));

    try {
      if (this.operation === 'select') {
        rows = rows.filter(matchesFilters);

        if (this.table === 'orders' && this.selectQuery.includes('order_items')) {
          rows = rows.map((r) => ({
            ...r,
            order_items: (db.order_items || []).filter((item) => item.order_id === r.id),
          }));
        }

        if (this.sorts.length > 0) {
          rows.sort((a, b) => {
            for (const s of this.sorts) {
              const va = a[s.col];
              const vb = b[s.col];
              if (va === vb) continue;
              if (va === null || va === undefined) return s.ascending ? 1 : -1;
              if (vb === null || vb === undefined) return s.ascending ? -1 : 1;
              if (va < vb) return s.ascending ? -1 : 1;
              if (va > vb) return s.ascending ? 1 : -1;
            }
            return 0;
          });
        }

        if (this.rangeVal) {
          rows = rows.slice(this.rangeVal.from, this.rangeVal.to + 1);
        }
        if (this.limitVal !== null) {
          rows = rows.slice(0, this.limitVal);
        }

        if (this.isSingle) {
          if (rows.length === 0) return { data: null, error: { message: 'Row not found' } };
          return { data: rows[0], error: null };
        }
        if (this.isMaybeSingle) {
          return { data: rows[0] || null, error: null };
        }
        return { data: rows, error: null };
      }

      if (this.operation === 'insert') {
        const inserted = [];
        for (const item of this.insertData) {
          if (this.table === 'products' && item.serial_number) {
            const dup = (db.products || []).some(
              (p) => String(p.serial_number).toLowerCase() === String(item.serial_number).toLowerCase()
            );
            if (dup) {
              return { data: null, error: { message: `Duplicate serial_number "${item.serial_number}"` } };
            }
          }
          const nextId = db._nextIds[this.table] || Date.now();
          db._nextIds[this.table] = nextId + 1;
          const newRow = {
            ...item,
            id: item.id !== undefined ? item.id : nextId,
            created_at: item.created_at || new Date().toISOString(),
          };
          db[this.table].push(newRow);
          inserted.push(newRow);
          emitEvent(this.table, 'INSERT', newRow, null);
        }
        scheduleDiskFlush();
        schedulePlan2CatalogSync([this.table]);

        if (this.returnData) {
          const out = this.isSingle ? inserted[0] : inserted;
          return { data: out, error: null };
        }
        return { data: inserted, error: null };
      }

      if (this.operation === 'upsert') {
        const conflictCol = this.upsertOptions?.onConflict || 'id';
        const results = [];
        for (const item of this.insertData) {
          const idx = (db[this.table] || []).findIndex(
            (r) =>
              item[conflictCol] !== undefined &&
              String(r[conflictCol]).toLowerCase() === String(item[conflictCol]).toLowerCase()
          );
          if (idx >= 0) {
            const oldRow = { ...db[this.table][idx] };
            const updated = { ...oldRow, ...item };
            db[this.table][idx] = updated;
            results.push(updated);
            emitEvent(this.table, 'UPDATE', updated, oldRow);
          } else {
            const nextId = db._nextIds[this.table] || Date.now();
            db._nextIds[this.table] = nextId + 1;
            const created = {
              ...item,
              id: item.id !== undefined ? item.id : nextId,
              created_at: item.created_at || new Date().toISOString(),
            };
            db[this.table].push(created);
            results.push(created);
            emitEvent(this.table, 'INSERT', created, null);
          }
        }
        scheduleDiskFlush();
        schedulePlan2CatalogSync([this.table]);
        if (this.returnData) {
          return { data: this.isSingle ? results[0] : results, error: null };
        }
        return { data: results, error: null };
      }

      if (this.operation === 'update') {
        const updatedRows = [];
        const list = db[this.table] || [];
        for (let i = 0; i < list.length; i++) {
          if (matchesFilters(list[i])) {
            const oldRow = { ...list[i] };
            const updated = { ...oldRow, ...this.updateData };
            list[i] = updated;
            updatedRows.push(updated);
            emitEvent(this.table, 'UPDATE', updated, oldRow);

            if (this.table === 'orders') {
              // Notify Plan 2 Waiter Relay on Accept/Reject and auto-delete Supabase relay once Final Bill Settles!
              if (oldRow.relay_id && updated.status === 'accepted' && oldRow.status === 'pending') {
                void window.localPosDb?.updateWaiterRelayStatus?.({
                  relayId: oldRow.relay_id,
                  status: 'accepted',
                  localOrderRef: String(updated.parent_order_id || updated.id),
                  tokenNumber: updated.token_number ? String(updated.token_number) : null,
                });
              } else if (oldRow.relay_id && updated.status === 'rejected' && oldRow.status === 'pending') {
                void window.localPosDb?.updateWaiterRelayStatus?.({
                  relayId: oldRow.relay_id,
                  status: 'rejected',
                  localOrderRef: String(updated.parent_order_id || updated.id),
                });
              } else if (updated.status === 'completed' || (updated.status === 'rejected' && oldRow.status === 'accepted')) {
                void clearSettledRelayOnServer({
                  relayIds: updated.relay_id ? [updated.relay_id] : [],
                  localOrderRefs: [String(updated.id)],
                  tableNumber: updated.table_number,
                });
              }
            }
          }
        }
        scheduleDiskFlush();
        schedulePlan2CatalogSync([this.table]);

        if (this.returnData) {
          if (this.isSingle) return { data: updatedRows[0] || null, error: null };
          return { data: updatedRows, error: null };
        }
        return { data: updatedRows, error: null };
      }

      if (this.operation === 'delete') {
        const deleted = [];
        const remaining = [];
        for (const r of db[this.table] || []) {
          if (matchesFilters(r)) {
            deleted.push(r);
            emitEvent(this.table, 'DELETE', null, r);
          } else {
            remaining.push(r);
          }
        }
        db[this.table] = remaining;

        if (this.table === 'orders' && deleted.length > 0) {
          const delIds = deleted.map((d) => d.id);
          db.order_items = (db.order_items || []).filter((item) => !delIds.includes(item.order_id));

          // Delay clearing append_items / rejected child relay rows slightly so waiter app reads accepted/rejected status cleanly
          const relayIds = deleted.map((d) => d.relay_id).filter(Boolean);
          if (relayIds.length > 0) {
            setTimeout(() => {
              void clearSettledRelayOnServer({ relayIds });
            }, 4000);
          }
        }

        scheduleDiskFlush();
        schedulePlan2CatalogSync([this.table]);
        return { data: deleted, error: null };
      }

      return { data: [], error: null };
    } catch (err) {
      return { data: null, error: { message: err.message } };
    }
  }
}

export const localSupabase = {
  from(table) {
    return new LocalQueryBuilder(table);
  },
  channel(name) {
    return new LocalRealtimeChannel(name);
  },
  removeChannel(ch) {
    if (ch && typeof ch.unsubscribe === 'function') {
      ch.unsubscribe();
    }
  },
};

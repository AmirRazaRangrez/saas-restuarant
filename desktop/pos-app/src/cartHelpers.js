const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const r3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;

/**
 * Resolves section-specific rate override object (case-insensitive section match).
 */
export function getSectionRateOverride(product, sectionName = '') {
  const ratesMap = product?.section_rates;
  const cleanSec = String(sectionName || '').trim();
  if (!ratesMap || typeof ratesMap !== 'object' || !cleanSec) return null;
  if (ratesMap[cleanSec] && typeof ratesMap[cleanSec] === 'object') {
    return ratesMap[cleanSec];
  }
  const lower = cleanSec.toLowerCase();
  const matchedKey = Object.keys(ratesMap).find((k) => k.trim().toLowerCase() === lower);
  return matchedKey && ratesMap[matchedKey] && typeof ratesMap[matchedKey] === 'object'
    ? ratesMap[matchedKey]
    : null;
}

/**
 * Returns all configured portions for a dish in the given section:
 * Full + optional Half + up to 2 custom key/value portion options.
 */
export function getDishPortions(product, sectionName = '') {
  if (!product) return [];
  const ov = getSectionRateOverride(product, sectionName);
  const list = [];

  const fullRate = Number(ov?.rate_full) > 0 ? Number(ov.rate_full) : Number(product.rate_full);
  if (fullRate !== undefined && fullRate !== null && Number.isFinite(fullRate) && fullRate > 0) {
    list.push({ key: 'Full', label: 'Full Plate', shortLabel: 'Full', rate: fullRate });
  }

  const halfRate = Number(ov?.rate_half) > 0 ? Number(ov.rate_half) : Number(product.rate_half);
  if (Number.isFinite(halfRate) && halfRate > 0) {
    list.push({ key: 'Half', label: 'Half Plate', shortLabel: 'Half', rate: halfRate });
  }

  const c1Label = String(product.custom1_label || '').trim();
  const c1Rate = Number(ov?.custom1_rate) > 0 ? Number(ov.custom1_rate) : Number(product.custom1_rate);
  if (c1Label && Number.isFinite(c1Rate) && c1Rate > 0) {
    list.push({ key: c1Label, label: c1Label, shortLabel: c1Label, rate: c1Rate });
  }

  const c2Label = String(product.custom2_label || '').trim();
  const c2Rate = Number(ov?.custom2_rate) > 0 ? Number(ov.custom2_rate) : Number(product.custom2_rate);
  if (c2Label && Number.isFinite(c2Rate) && c2Rate > 0) {
    list.push({ key: c2Label, label: c2Label, shortLabel: c2Label, rate: c2Rate });
  }
  return list;
}

/**
 * Returns the exact price for a given portion key & section on a product.
 */
export function getPortionRate(product, variantKey, sectionName = '') {
  const portions = getDishPortions(product, sectionName);
  const found = portions.find((p) => p.key === variantKey);
  if (found) return found.rate;
  const ov = getSectionRateOverride(product, sectionName);
  return Number(ov?.rate_full) > 0 ? Number(ov.rate_full) : Number(product?.rate_full || 0);
}

/**
 * Switches a POS cart line item at `index` between any configured portions.
 * Recalculates rate and subtotal, and merges rows if the target variant already exists.
 */
export function switchPosCartVariant(cart, index, targetVariant, sectionName = '') {
  if (!Array.isArray(cart) || index < 0 || index >= cart.length) return cart;
  const current = cart[index];
  const portions = getDishPortions(current?.product, sectionName);
  if (portions.length <= 1) return cart;
  const matched = portions.find((p) => p.key === targetVariant);
  if (!matched || current.variant === targetVariant) return cart;

  const newRate = matched.rate;
  const existingIdx = cart.findIndex(
    (item, idx) =>
      idx !== index &&
      item.product?.id === current.product.id &&
      item.variant === targetVariant
  );

  if (existingIdx !== -1) {
    return cart
      .map((item, idx) => {
        if (idx !== existingIdx) return item;
        const qty = item.quantity + current.quantity;
        return { ...item, quantity: qty, rate: newRate, subtotal: r2(qty * newRate) };
      })
      .filter((_, idx) => idx !== index);
  }

  return cart.map((item, idx) =>
    idx === index
      ? { ...item, variant: targetVariant, rate: newRate, subtotal: r2(item.quantity * newRate) }
      : item
  );
}

/**
 * Switches an ongoing-order item row between any configured portions on `product`.
 * Merges rows cleanly when both variants of the same dish already exist.
 */
export function switchOngoingVariant(items, index, targetVariant, product, sectionName = '') {
  if (!Array.isArray(items) || index < 0 || index >= items.length) return items;
  const current = items[index];
  const portions = getDishPortions(product, sectionName);
  const matched = portions.find((p) => p.key === targetVariant);
  if (portions.length <= 1 || !matched || current.variant === targetVariant) return items;

  const newRate = matched.rate;
  const existingIdx = items.findIndex(
    (item, idx) =>
      idx !== index &&
      item.product_id === current.product_id &&
      item.variant === targetVariant
  );

  if (existingIdx !== -1) {
    return items
      .map((item, idx) => {
        if (idx !== existingIdx) return item;
        const qty = item.quantity + current.quantity;
        return { ...item, quantity: qty, rate: newRate, subtotal: r2(qty * newRate) };
      })
      .filter((_, idx) => idx !== index);
  }

  return items.map((item, idx) =>
    idx === index
      ? { ...item, variant: targetVariant, rate: newRate, subtotal: r2(item.quantity * newRate) }
      : item
  );
}

/**
 * Recalculates an order's item rates and subtotals when moving tables across sections.
 */
export function repriceItemsForSection(items = [], products = [], targetSection = '') {
  return (items || []).map((item) => {
    const prod = (products || []).find((p) => p.id === (item.product?.id ?? item.product_id));
    if (!prod) return item;
    const qty = Math.max(0, Number(item.quantity || 0));
    const nextRate = getPortionRate(prod, item.variant || 'Full', targetSection);
    return {
      ...item,
      rate: nextRate,
      subtotal: r2(qty * nextRate),
    };
  });
}

/**
 * Pure calculation for shifting selected quantities of dishes from a source table order
 * onto a destination table order (empty or occupied), merging identical lines and
 * recalculating both bills cleanly (with optional destination section repricing).
 */
export function transferDishesBetweenOrders({
  sourceItems = [],
  transferQtyMap = {},
  destItems = [],
  products = [],
  destSection = '',
  repriceToDestSection = false,
}) {
  const remainingSourceItems = [];
  const movedItems = [];

  (sourceItems || []).forEach((item, idx) => {
    const curQty = Math.max(0, Number(item.quantity || 0));
    const rate = Number(item.rate || 0);
    const moveQty = Math.max(0, Math.min(curQty, Math.floor(Number(transferQtyMap[idx] || 0))));
    const keepQty = curQty - moveQty;

    if (keepQty > 0) {
      remainingSourceItems.push({
        product_id: item.product_id,
        product_name: item.product_name,
        variant: item.variant || '',
        quantity: keepQty,
        rate,
        subtotal: r2(keepQty * rate),
      });
    }

    if (moveQty > 0) {
      let destRate = rate;
      if (repriceToDestSection && destSection) {
        const prod = (products || []).find((p) => p.id === item.product_id);
        if (prod) {
          destRate = getPortionRate(prod, item.variant || 'Full', destSection);
        }
      }
      movedItems.push({
        product_id: item.product_id,
        product_name: item.product_name,
        variant: item.variant || '',
        quantity: moveQty,
        rate: destRate,
        subtotal: r2(moveQty * destRate),
      });
    }
  });

  const mergedDestItems = (destItems || []).map((item) => ({
    product_id: item.product_id,
    product_name: item.product_name,
    variant: item.variant || '',
    quantity: Number(item.quantity || 0),
    rate: Number(item.rate || 0),
    subtotal: r2(Number(item.quantity || 0) * Number(item.rate || 0)),
  }));

  movedItems.forEach((moved) => {
    const matchIdx = mergedDestItems.findIndex(
      (d) =>
        d.product_id === moved.product_id &&
        (d.variant || '') === (moved.variant || '') &&
        Number(d.rate) === Number(moved.rate)
    );
    if (matchIdx !== -1) {
      const nextQty = mergedDestItems[matchIdx].quantity + moved.quantity;
      mergedDestItems[matchIdx] = {
        ...mergedDestItems[matchIdx],
        quantity: nextQty,
        subtotal: r2(nextQty * Number(mergedDestItems[matchIdx].rate)),
      };
    } else {
      mergedDestItems.push({ ...moved });
    }
  });

  const movedSubtotal = r2(movedItems.reduce((sum, i) => sum + Number(i.subtotal || 0), 0));
  const remainingSourceTotal = r2(remainingSourceItems.reduce((sum, i) => sum + Number(i.subtotal || 0), 0));
  const newDestTotal = r2(mergedDestItems.reduce((sum, i) => sum + Number(i.subtotal || 0), 0));

  return {
    movedItems,
    remainingSourceItems,
    mergedDestItems,
    movedSubtotal,
    remainingSourceTotal,
    newDestTotal,
  };
}

/**
 * Computes items reduced or completely removed compared to a previous KOT snapshot.
 */
export function getKOTRemovedDiff(currentItems = [], originalItems = [], products = []) {
  const removed = [];
  const normCurr = (currentItems || []).map((it) => ({
    product_id: it.product?.id ?? it.product_id,
    variant: it.variant || '',
    quantity: Number(it.quantity || 0),
  }));

  (originalItems || []).forEach((ori) => {
    const prod = products.find((p) => p.id === ori.product_id);
    if (prod && prod.print_kot === false) return;

    const match = normCurr.find(
      (c) => c.product_id === ori.product_id && c.variant === (ori.variant || '')
    );
    const currQty = match ? match.quantity : 0;
    const origQty = Number(ori.quantity || 0);
    if (origQty > currQty) {
      removed.push({
        product_id: ori.product_id,
        product_name: ori.product_name || prod?.name || 'Dish',
        variant: ori.variant || '',
        quantity: origQty - currQty,
      });
    }
  });

  return removed;
}

/**
 * Sorts items consistently by Category Print Priority (ascending) and Product Serial (ascending)
 * so KOT slips, Pre-Bills, and Final Customer Bills print courses in the exact configured order.
 */
export function sortPrintItemsByPriority(items = [], products = [], departmentPriorities = {}) {
  const getMeta = (item) => {
    const prod =
      products.find((p) => p.id === (item.product?.id ?? item.product_id)) ||
      products.find(
        (p) =>
          String(p.name || '').trim().toLowerCase() ===
          String(item.product?.name ?? item.product_name ?? '').trim().toLowerCase()
      );
    const dept = item.department || prod?.department || 'General';
    const rawPri = Number(departmentPriorities?.[dept]);
    const priority = Number.isFinite(rawPri) && rawPri > 0 ? rawPri : 9999;
    const rawSerial = parseInt(prod?.serial_number, 10);
    const serial = Number.isFinite(rawSerial) ? rawSerial : 999999;
    const name = String(item.product?.name ?? item.product_name ?? '');
    return { priority, serial, name };
  };

  return [...(items || [])].sort((a, b) => {
    const ma = getMeta(a);
    const mb = getMeta(b);
    if (ma.priority !== mb.priority) return ma.priority - mb.priority;
    if (ma.serial !== mb.serial) return ma.serial - mb.serial;
    return ma.name.localeCompare(mb.name);
  });
}

/**
 * Converts recipe ingredient quantity between compatible units (kg<->g, ltr<->ml, unit/pcs).
 */
export function convertUnitQty(qty, fromUnit, toUnit) {
  const cleanQty = Math.max(0, Number(qty) || 0);
  const f = String(fromUnit || '').trim().toLowerCase();
  const t = String(toUnit || '').trim().toLowerCase();
  if (!f || !t || f === t) return cleanQty;

  if (f === 'g' && t === 'kg') return r3(cleanQty / 1000);
  if (f === 'kg' && t === 'g') return r3(cleanQty * 1000);
  if ((f === 'ml') && (t === 'ltr' || t === 'l')) return r3(cleanQty / 1000);
  if ((f === 'ltr' || f === 'l') && t === 'ml') return r3(cleanQty * 1000);
  if ((f === 'pcs' || f === 'pc' || f === 'unit') && (t === 'pcs' || t === 'pc' || t === 'unit')) {
    return cleanQty;
  }
  return cleanQty;
}

/**
 * Calculates per-grocery stock deductions when dishes & portions are sold in Automatic mode.
 */
export function computeAutomaticStockDeductions({ orderItems = [], recipes = [], inventory = [] }) {
  const usageByGroceryId = new Map();

  (orderItems || []).forEach((sold) => {
    const pid = sold.product?.id ?? sold.product_id;
    const soldVariant = sold.variant || 'Full';
    const soldQty = Math.max(0, Number(sold.quantity || 0));
    if (!pid || soldQty <= 0) return;

    const recipe =
      (recipes || []).find(
        (r) => String(r.product_id) === String(pid) && String(r.variant || 'Full') === String(soldVariant)
      ) ||
      (recipes || []).find(
        (r) => String(r.product_id) === String(pid) && String(r.variant || 'Full') === 'Full'
      );

    if (!recipe || !Array.isArray(recipe.ingredients)) return;

    recipe.ingredients.forEach((ing) => {
      const gid = ing.grocery_id;
      const mat = (inventory || []).find((g) => String(g.id) === String(gid));
      if (!mat) return;
      const perUnit = convertUnitQty(Number(ing.qty || 0), ing.unit || mat.unit, mat.unit);
      if (perUnit <= 0) return;
      const totalAdd = r3(perUnit * soldQty);
      usageByGroceryId.set(mat.id, r3((usageByGroceryId.get(mat.id) || 0) + totalAdd));
    });
  });

  const updates = [];
  const lowStockAlerts = [];

  usageByGroceryId.forEach((deducted, gid) => {
    const mat = (inventory || []).find((g) => g.id === gid);
    if (!mat) return;
    const prevStock = Number(mat.current_stock || 0);
    const nextStock = Math.max(0, r3(prevStock - deducted));
    const becameRed = nextStock <= Number(mat.threshold_red || 0);
    updates.push({
      id: gid,
      item_name: mat.item_name,
      unit: mat.unit,
      deducted,
      prevStock,
      nextStock,
      becameRed,
    });
    if (becameRed) {
      lowStockAlerts.push(`${mat.item_name}: ${nextStock} ${mat.unit} left`);
    }
  });

  return { updates, lowStockAlerts };
}

/**
 * Formats a mobile number + @handle OR full VPA into a standard NPCI `upi://pay` URI.
 */
export function buildUpiPaymentUri({ upiMobileOrId = '', upiHandle = '@ybl', payeeName = 'Restaurant', amount = 0, token = '' }) {
  const raw = String(upiMobileOrId || '').trim();
  const cleanAmt = Number(amount || 0);
  if (!raw || cleanAmt <= 0) return '';

  let vpa = raw;
  if (!raw.includes('@')) {
    const digitsOnly = raw.replace(/[^a-zA-Z0-9._-]/g, '');
    const handle = String(upiHandle || '@ybl').trim();
    const formattedHandle = handle.startsWith('@') ? handle : `@${handle}`;
    vpa = `${digitsOnly}${formattedHandle}`;
  }

  const params = new URLSearchParams({
    pa: vpa,
    pn: String(payeeName || 'Restaurant').slice(0, 40),
    am: cleanAmt.toFixed(2),
    cu: 'INR',
  });
  if (token) {
    params.set('tn', `Bill #${token}`);
  }
  return `upi://pay?${params.toString()}`;
}

/**
 * Builds a unified `{ [tableName]: sectionName }` map from both array
 * (`['1:FAM', '3:COM']`) and object (`{ '1': 'FAM' }`) table_sections configs.
 */
export function buildTableSectionMap({ tables = [], sections = [], tableSections = [] } = {}) {
  const secList = Array.isArray(sections) && sections.length > 0
    ? sections
    : ['Ground Floor', 'BASEMENT', 'Party Hall'];
  const map = {};

  (Array.isArray(tables) ? tables : []).forEach((rawTbl) => {
    const t = String(rawTbl);
    const num = parseInt(t, 10);
    if (!Number.isNaN(num)) {
      if (num >= 1 && num <= 10) {
        map[t] = secList[0] || 'Ground Floor';
      } else if (num >= 11 && num <= 20) {
        map[t] = secList[1] || secList[0] || 'Ground Floor';
      } else {
        map[t] = secList[0] || 'Ground Floor';
      }
    } else {
      map[t] = secList[0] || 'Ground Floor';
    }
  });

  if (Array.isArray(tableSections)) {
    tableSections.forEach((item) => {
      if (typeof item === 'string') {
        const parts = item.split(':');
        if (parts.length >= 2) {
          map[String(parts[0])] = parts.slice(1).join(':');
        }
      }
    });
  } else if (tableSections && typeof tableSections === 'object') {
    Object.entries(tableSections).forEach(([tbl, sec]) => {
      if (tbl !== undefined && tbl !== null && sec) {
        map[String(tbl)] = sec;
      }
    });
  }

  return map;
}

/**
 * Navigates Dashboard cards by section row (`FAM` / `COM` / `PARCEL`):
 * - left / right wrap strictly across cards inside the active section row.
 * - up / down jump cleanly between section rows while preserving column alignment.
 */
export function moveDashboardSectionCursor(cards = [], currentIdx = 0, direction = 'right') {
  if (!Array.isArray(cards) || cards.length === 0) return 0;
  const clamped = Math.max(0, Math.min(cards.length - 1, Number(currentIdx) || 0));

  const orderedSections = [];
  const bySection = new Map();
  cards.forEach((card, idx) => {
    const secKey = String(card?.section || 'Default');
    if (!bySection.has(secKey)) {
      bySection.set(secKey, []);
      orderedSections.push(secKey);
    }
    bySection.get(secKey).push(idx);
  });

  const curSec = String(cards[clamped]?.section || orderedSections[0]);
  const curRow = bySection.get(curSec) || [clamped];
  const posInRow = Math.max(0, curRow.indexOf(clamped));

  if (direction === 'right') {
    return curRow[(posInRow + 1) % curRow.length];
  }
  if (direction === 'left') {
    return curRow[(posInRow - 1 + curRow.length) % curRow.length];
  }

  const secIdx = orderedSections.indexOf(curSec);
  const nextSecIdx = direction === 'down'
    ? Math.min(orderedSections.length - 1, secIdx + 1)
    : Math.max(0, secIdx - 1);
  if (nextSecIdx === secIdx) return clamped;

  const targetRow = bySection.get(orderedSections[nextSecIdx]) || curRow;
  return targetRow[Math.min(posInRow, targetRow.length - 1)];
}

/**
 * Navigates Portion Picker choices across a 2-column grid using arrow keys.
 */
export function movePortionPickerCursor(currentIdx = 0, direction = 'right', count = 0, cols = 2) {
  if (!Number.isFinite(count) || count <= 0) return 0;
  const clamped = Math.max(0, Math.min(count - 1, Number(currentIdx) || 0));
  const safeCols = Math.max(1, Number(cols) || 2);

  if (direction === 'right') {
    return (clamped + 1) % count;
  }
  if (direction === 'left') {
    return (clamped - 1 + count) % count;
  }
  if (direction === 'down') {
    if (count <= safeCols) return (clamped + 1) % count;
    if (clamped + safeCols < count) return clamped + safeCols;
    return clamped % safeCols;
  }
  if (direction === 'up') {
    if (count <= safeCols) return (clamped - 1 + count) % count;
    if (clamped - safeCols >= 0) return clamped - safeCols;
    const col = clamped % safeCols;
    return col + Math.floor((count - 1 - col) / safeCols) * safeCols;
  }
  return clamped;
}

const escapeTableRegex = (val) => String(val || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Returns all active ongoing orders belonging to `baseTableName` in `sectionName`
 * (matching exact table e.g. "1" as well as split tables e.g. "1A", "1B", ..., "1Z"),
 * sorted cleanly so base table precedes A, B, C...
 */
export function getOrdersForBaseTable(ongoingOrders = [], baseTableName, sectionName = '') {
  const cleanBase = String(baseTableName || '').trim();
  if (!cleanBase || !Array.isArray(ongoingOrders)) return [];
  const regex = new RegExp(`^${escapeTableRegex(cleanBase)}[A-Z]?$`);
  return ongoingOrders
    .filter((o) => {
      if (!o || o.status !== 'accepted') return false;
      if (sectionName && o.section !== sectionName) return false;
      return regex.test(String(o.table_number || ''));
    })
    .sort((a, b) => String(a.table_number || '').localeCompare(String(b.table_number || ''), undefined, { numeric: true }));
}

/**
 * Computes the split-table plan when clicking the Split button on an occupied table card:
 * - If only base table ("1") is occupied and "1A" is free: renames "1" -> "1A" and creates "1B".
 * - If split tables ("1A", "1B", ...) already exist: keeps existing labels intact and creates the next letter ("1C", ...).
 */
export function computeSplitTablePlan(baseTableName, sectionName, ongoingOrders = []) {
  const cleanBase = String(baseTableName || '').trim();
  const activeOrders = getOrdersForBaseTable(ongoingOrders, cleanBase, sectionName);
  const usedLetters = new Set();
  let baseOrder = null;

  activeOrders.forEach((o) => {
    const tbl = String(o.table_number || '');
    const suffix = tbl.slice(cleanBase.length);
    if (!suffix) {
      baseOrder = o;
    } else if (/^[A-Z]$/.test(suffix)) {
      usedLetters.add(suffix);
    }
  });

  let renameOrderId = null;
  let renameToTableNumber = null;
  if (baseOrder && !usedLetters.has('A')) {
    renameOrderId = baseOrder.id;
    renameToTableNumber = `${cleanBase}A`;
    usedLetters.add('A');
  }

  let nextSuffix = 'B';
  if (usedLetters.size === 0) {
    nextSuffix = 'A';
  } else {
    let maxCode = 64; // before 'A' (65)
    usedLetters.forEach((ch) => {
      const code = ch.charCodeAt(0);
      if (code > maxCode) maxCode = code;
    });
    if (maxCode < 90) {
      nextSuffix = String.fromCharCode(maxCode + 1);
    } else {
      const fallbackCode = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)).find((ch) => !usedLetters.has(ch));
      nextSuffix = fallbackCode || 'A';
    }
  }

  return {
    renameOrderId,
    renameToTableNumber,
    nextSuffix,
    newTableNumber: `${cleanBase}${nextSuffix}`,
  };
}


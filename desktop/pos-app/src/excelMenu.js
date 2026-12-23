import * as XLSX from 'xlsx';

const SAMPLE_PRODUCTS = [
  {
    serial_number: '101',
    name: 'Paneer Tikka Masala',
    department: 'Main Course',
    food_type: 'Veg',
    rate_full: 260,
    rate_half: 150,
    custom1_label: 'Quarter',
    custom1_rate: 95,
    custom2_label: '',
    custom2_rate: null,
    is_best_selling: true,
    print_kot: true,
    section_rates: {
      COM: { rate_full: 220, rate_half: 130, custom1_rate: 85 },
      FAM: { rate_full: 260, rate_half: 150, custom1_rate: 95 },
      Parcel: { rate_full: 240, rate_half: 140 },
    },
  },
  {
    serial_number: '102',
    name: 'Butter Chicken',
    department: 'Main Course',
    food_type: 'Non-Veg',
    rate_full: 320,
    rate_half: 185,
    custom1_label: '',
    custom1_rate: null,
    custom2_label: '',
    custom2_rate: null,
    is_best_selling: true,
    print_kot: true,
    section_rates: {
      COM: { rate_full: 290, rate_half: 165 },
      FAM: { rate_full: 320, rate_half: 185 },
    },
  },
  {
    serial_number: '103',
    name: 'Egg Masala Curry',
    department: 'Main Course',
    food_type: 'Egg',
    rate_full: 190,
    rate_half: 110,
    is_best_selling: false,
    print_kot: true,
    section_rates: { COM: { rate_full: 170, rate_half: 100 } },
  },
  {
    serial_number: '104',
    name: 'Butter Naan',
    department: 'Breads',
    food_type: 'Veg',
    rate_full: 50,
    rate_half: null,
    is_best_selling: true,
    print_kot: true,
    section_rates: { COM: { rate_full: 45 }, FAM: { rate_full: 50 } },
  },
  {
    serial_number: '105',
    name: 'Mineral Water (1L)',
    department: 'Beverages',
    food_type: 'Veg',
    rate_full: 25,
    rate_half: null,
    is_best_selling: false,
    print_kot: false,
    section_rates: {},
  },
];

const SAMPLE_HALLS_TABLES = [
  { 'Section Name': 'FAM', Tables: '1A, 1B, 2' },
  { 'Section Name': 'COM', Tables: '3, 4, 5' },
  { 'Section Name': 'Garden', Tables: 'G1, G2' },
];

const SAMPLE_GROCERY = [
  { 'Item Name': 'Paneer Block', Group: 'Dairy', Unit: 'kg', 'Opening Stock': 10, 'Red Alert': 2, 'Yellow Alert': 4 },
  { 'Item Name': 'Cooking Oil', Group: 'Grocery', Unit: 'ltr', 'Opening Stock': 15, 'Red Alert': 3, 'Yellow Alert': 6 },
];

const SAMPLE_RECIPES = [
  { 'Dish Serial or Name': '101', Portion: 'Full', 'Ingredient Name': 'Paneer Block', 'Qty Used': 200, Unit: 'g' },
  { 'Dish Serial or Name': '101', Portion: 'Half', 'Ingredient Name': 'Paneer Block', 'Qty Used': 100, Unit: 'g' },
];

const SAMPLE_SETUP_ROWS = [
  { Setting: 'Restaurant Name', Value: 'Dominal Restaurant', Notes: 'Printed at top of customer bills' },
  { Setting: 'Phone', Value: '', Notes: 'Outlet contact number' },
  { Setting: 'Address', Value: '', Notes: 'Printed below restaurant name on bills' },
  { Setting: 'GSTIN', Value: '', Notes: 'Leave blank if non-GST' },
  { Setting: 'Receipt Footer', Value: 'Thank you, Visit Again!', Notes: 'Bottom message on thermal bill' },
  { Setting: 'GST Type', Value: 'None', Notes: 'None | Excluded | Included' },
  { Setting: 'GST Rate %', Value: 5, Notes: 'Split 50/50 CGST + SGST (0, 5, 12, 18)' },
  { Setting: 'Inventory Mode', Value: 'Manual', Notes: 'Manual | Automatic' },
  { Setting: 'Default Container Charge', Value: 0, Notes: 'Default ₹ packing charge for Parcel / Takeaway' },
  { Setting: 'UPI Mobile or ID', Value: '', Notes: '10-digit mobile OR full UPI VPA (e.g. shop@okaxis)' },
  { Setting: 'UPI Handle', Value: '@ybl', Notes: '@ybl | @paytm | @okaxis | @okicici | @ibl | @upi' },
  { Setting: 'UPI Payee Name', Value: '', Notes: 'Display name in customer UPI app' },
  { Setting: 'Cash Fee %', Value: 0, Notes: 'Optional Report #4 gateway/handling fee %' },
  { Setting: 'UPI Fee %', Value: 0, Notes: 'Optional Report #4 gateway/handling fee %' },
  { Setting: 'Card Fee %', Value: 1.8, Notes: 'Optional Report #4 card MDR fee %' },
];

const SAMPLE_WAITERS = [
  { 'Waiter Name': 'Captain 1', Mobile: '', Passkey: '1234' },
];

const BASE_RATE_HEADER_KEYS = new Set([
  'full rate',
  'rate full',
  'full',
  'price',
  'rate',
  'half rate',
  'rate half',
  'half',
  'option 1 rate',
  'entity 1 value',
  'custom 1 rate',
  'option 2 rate',
  'entity 2 value',
  'custom 2 rate',
]);

function parseBooleanCell(value, defaultValue) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return defaultValue;
  }
  const normalized = String(value).trim().toLowerCase();
  if (['yes', 'true', '1', 'y'].includes(normalized)) return true;
  if (['no', 'false', '0', 'n'].includes(normalized)) return false;
  return defaultValue;
}

export function normalizeFoodType(value, fallbackDishName = '') {
  const s = String(value || '').trim().toLowerCase();
  if (s) {
    if (s.includes('non') || s === 'nv' || s === 'nonveg' || /\b(chicken|mutton|fish|meat|prawn|prawns|seafood|keema|lamb)\b/.test(s)) {
      return 'Non-Veg';
    }
    if (/\begg\b/.test(s) || s.includes('eggetarian') || s.includes('omelette')) {
      return 'Egg';
    }
    return 'Veg';
  }
  const nameHint = String(fallbackDishName || '').trim().toLowerCase();
  if (/\b(chicken|mutton|fish|meat|prawn|prawns|seafood|keema|lamb)\b/.test(nameHint)) return 'Non-Veg';
  if (/\b(egg|eggs|omelette)\b/.test(nameHint)) return 'Egg';
  return 'Veg';
}

function pickCell(row, candidates) {
  const keys = Object.keys(row || {});
  for (const candidate of candidates) {
    const exact = keys.find((k) => k.trim().toLowerCase() === candidate.toLowerCase());
    if (exact !== undefined && row[exact] !== undefined && row[exact] !== null) {
      return row[exact];
    }
  }
  for (const candidate of candidates) {
    const partial = keys.find((k) => k.trim().toLowerCase().includes(candidate.toLowerCase()));
    if (partial !== undefined && row[partial] !== undefined && row[partial] !== null) {
      return row[partial];
    }
  }
  return '';
}

function getSectionColumnDefs(products = [], configuredSections = []) {
  const seen = new Set();
  const ordered = [];
  const addSec = (name) => {
    const clean = String(name || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      ordered.push(clean);
    }
  };

  (configuredSections || []).forEach(addSec);
  (products || []).forEach((p) => {
    if (p?.section_rates && typeof p.section_rates === 'object') {
      Object.keys(p.section_rates).forEach(addSec);
    }
  });
  addSec('Parcel');
  addSec('Takeaway');
  return ordered;
}

function buildMenuSheetRows(products = [], sections = [], departmentPriorities = {}) {
  const activeSections = getSectionColumnDefs(products, sections);
  const rows = (products || []).map((item) => {
    const base = {
      'Serial Number': String(item.serial_number ?? ''),
      'Dish Name': String(item.name ?? ''),
      Department: String(item.department || 'General'),
      'Category Priority': departmentPriorities?.[item.department || 'General'] || '',
      'Food Type': String(item.food_type || 'Veg'),
      'Full Rate': Number(item.rate_full || 0),
      'Half Rate': item.rate_half ? Number(item.rate_half) : '',
      'Option 1 Label': String(item.custom1_label || ''),
      'Option 1 Rate': item.custom1_rate ? Number(item.custom1_rate) : '',
      'Option 2 Label': String(item.custom2_label || ''),
      'Option 2 Rate': item.custom2_rate ? Number(item.custom2_rate) : '',
      'Best Selling': item.is_best_selling ? 'Yes' : 'No',
      'Print KOT': item.print_kot === false ? 'No' : 'Yes',
    };

    activeSections.forEach((sec) => {
      const ov = item?.section_rates?.[sec] || {};
      base[`${sec} Full Rate`] = ov.rate_full ? Number(ov.rate_full) : '';
      base[`${sec} Half Rate`] = ov.rate_half ? Number(ov.rate_half) : '';
      if (item.custom1_label || products.some((p) => p.custom1_label)) {
        base[`${sec} Option 1 Rate`] = ov.custom1_rate ? Number(ov.custom1_rate) : '';
      }
      if (item.custom2_label || products.some((p) => p.custom2_label)) {
        base[`${sec} Option 2 Rate`] = ov.custom2_rate ? Number(ov.custom2_rate) : '';
      }
    });
    return base;
  });

  return { rows, activeSections };
}

function buildHallsSheetRows(sections = [], tables = [], tableSections = {}) {
  const secList = Array.isArray(sections) && sections.length > 0 ? sections : ['FAM', 'COM'];
  const map = new Map();
  secList.forEach((s) => map.set(s, []));
  (tables || []).forEach((t) => {
    const sec = tableSections?.[t] || secList[0];
    if (!map.has(sec)) map.set(sec, []);
    map.get(sec).push(t);
  });
  const rows = [];
  map.forEach((tbls, sec) => {
    rows.push({ 'Section Name': sec, Tables: tbls.join(', ') });
  });
  return rows.length > 0 ? rows : SAMPLE_HALLS_TABLES;
}

/**
 * Parses a Menu Items header such as "FAM Full Rate", "COM Half Rate", "Garden Option 1 Rate".
 */
export function parseSectionRateHeader(headerName, existingSections = []) {
  const raw = String(headerName || '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (BASE_RATE_HEADER_KEYS.has(lower)) return null;

  let suffixLen = 0;
  let field = null;
  if (/\s+(full rate|rate full|full price)$/i.test(raw)) {
    const m = raw.match(/\s+(full rate|rate full|full price)$/i);
    suffixLen = m[0].length;
    field = 'rate_full';
  } else if (/\s+(half rate|rate half|half price)$/i.test(raw)) {
    const m = raw.match(/\s+(half rate|rate half|half price)$/i);
    suffixLen = m[0].length;
    field = 'rate_half';
  } else if (/\s+(option 1 rate|custom 1 rate)$/i.test(raw)) {
    const m = raw.match(/\s+(option 1 rate|custom 1 rate)$/i);
    suffixLen = m[0].length;
    field = 'custom1_rate';
  } else if (/\s+(option 2 rate|custom 2 rate)$/i.test(raw)) {
    const m = raw.match(/\s+(option 2 rate|custom 2 rate)$/i);
    suffixLen = m[0].length;
    field = 'custom2_rate';
  }

  if (!field) return null;
  const rawSec = raw.slice(0, raw.length - suffixLen).replace(/[:\-_]+$/, '').trim();
  if (!rawSec) return null;
  const matchedExisting = (existingSections || []).find(
    (s) => String(s || '').trim().toLowerCase() === rawSec.toLowerCase()
  );
  return { sectionName: matchedExisting || rawSec, field };
}

function appendOnboardingSheetsToWorkbook(workbook, options = {}) {
  const hallsRows = options.tables?.length
    ? buildHallsSheetRows(options.sections, options.tables, options.tableSections)
    : SAMPLE_HALLS_TABLES;
  const wsHalls = XLSX.utils.json_to_sheet(hallsRows);
  wsHalls['!cols'] = [{ wch: 20 }, { wch: 36 }];
  XLSX.utils.book_append_sheet(workbook, wsHalls, 'Halls & Tables');

  const grocRows = (options.groceryItems && options.groceryItems.length > 0)
    ? options.groceryItems.map((g) => ({
        'Item Name': g.item_name,
        Group: g.grocery_group || 'Grocery',
        Unit: g.unit || 'kg',
        'Opening Stock': Number(g.current_stock || 0),
        'Red Alert': Number(g.threshold_red || 0),
        'Yellow Alert': Number(g.threshold_yellow || 0),
      }))
    : SAMPLE_GROCERY;
  const wsGrocery = XLSX.utils.json_to_sheet(grocRows);
  wsGrocery['!cols'] = [{ wch: 24 }, { wch: 16 }, { wch: 10 }, { wch: 16 }, { wch: 12 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(workbook, wsGrocery, 'Grocery Stock');

  const recipeRows = [];
  if (Array.isArray(options.dishRecipes) && options.dishRecipes.length > 0) {
    options.dishRecipes.forEach((rec) => {
      (rec.ingredients || []).forEach((ing) => {
        const mat = (options.groceryItems || []).find((g) => String(g.id) === String(ing.grocery_id));
        recipeRows.push({
          'Dish Serial or Name': rec.product_name,
          Portion: rec.variant || 'Full',
          'Ingredient Name': mat ? mat.item_name : String(ing.grocery_id),
          'Qty Used': Number(ing.qty || 0),
          Unit: ing.unit || 'kg',
        });
      });
    });
  }
  const wsRecipes = XLSX.utils.json_to_sheet(recipeRows.length > 0 ? recipeRows : SAMPLE_RECIPES);
  wsRecipes['!cols'] = [{ wch: 26 }, { wch: 14 }, { wch: 22 }, { wch: 12 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(workbook, wsRecipes, 'Dish Recipes');

  const s = options.settings || {};
  const setupRows = options.settings
    ? [
        { Setting: 'Restaurant Name', Value: s.restaurant_name || '', Notes: 'Printed at top of customer bills' },
        { Setting: 'Phone', Value: s.restaurant_phone || '', Notes: 'Outlet contact number' },
        { Setting: 'Address', Value: s.restaurant_address || '', Notes: 'Printed below restaurant name on bills' },
        { Setting: 'GSTIN', Value: s.restaurant_gstin || '', Notes: 'Leave blank if non-GST' },
        { Setting: 'Receipt Footer', Value: s.receipt_footer || 'Thank you, Visit Again!', Notes: 'Bottom message on thermal bill' },
        { Setting: 'GST Type', Value: !s.gst_enabled ? 'None' : (s.gst_mode === 'inclusive' ? 'Included' : 'Excluded'), Notes: 'None | Excluded | Included' },
        { Setting: 'GST Rate %', Value: Number(s.gst_rate ?? 5), Notes: 'Split 50/50 CGST + SGST' },
        { Setting: 'Inventory Mode', Value: s.inventory_mode === 'automatic' ? 'Automatic' : 'Manual', Notes: 'Manual | Automatic' },
        { Setting: 'Default Container Charge', Value: Number(s.default_container_charge || 0), Notes: 'Default ₹ charge for Parcel / Takeaway' },
        { Setting: 'UPI Mobile or ID', Value: s.upi_mobile_or_id || '', Notes: 'Mobile number or full VPA' },
        { Setting: 'UPI Handle', Value: s.upi_handle || '@ybl', Notes: '@ybl | @paytm | @okaxis | @okicici | @ibl | @upi' },
        { Setting: 'UPI Payee Name', Value: s.upi_payee_name || '', Notes: 'Payee name inside UPI app' },
        { Setting: 'Cash Fee %', Value: Number(s.payment_fees?.cash || 0), Notes: 'Optional payment fee %' },
        { Setting: 'UPI Fee %', Value: Number(s.payment_fees?.upi || 0), Notes: 'Optional payment fee %' },
        { Setting: 'Card Fee %', Value: Number(s.payment_fees?.card || 0), Notes: 'Optional card MDR %' },
      ]
    : SAMPLE_SETUP_ROWS;
  const wsSetup = XLSX.utils.json_to_sheet(setupRows);
  wsSetup['!cols'] = [{ wch: 26 }, { wch: 30 }, { wch: 46 }];
  XLSX.utils.book_append_sheet(workbook, wsSetup, 'Restaurant & Tax Setup');

  const wRows = Array.isArray(options.waiters) && options.waiters.length > 0
    ? options.waiters.map((w) => ({ 'Waiter Name': w.name, Mobile: w.mobile || '', Passkey: w.passkey || '1234' }))
    : SAMPLE_WAITERS;
  const wsWaiters = XLSX.utils.json_to_sheet(wRows);
  wsWaiters['!cols'] = [{ wch: 22 }, { wch: 16 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(workbook, wsWaiters, 'Waiters');
}

/**
 * Downloads the full multi-sheet onboarding + Section Rates Excel template.
 */
export function downloadSampleMenuExcel(optionsOrSections = {}) {
  const opts = Array.isArray(optionsOrSections) ? { sections: optionsOrSections } : (optionsOrSections || {});
  const { rows } = buildMenuSheetRows(SAMPLE_PRODUCTS, opts.sections || ['FAM', 'COM', 'Parcel', 'Takeaway'], opts.departmentPriorities || {});
  const wsMenu = XLSX.utils.json_to_sheet(rows);
  wsMenu['!cols'] = [{ wch: 14 }, { wch: 26 }, { wch: 16 }, { wch: 16 }, { wch: 12 }, { wch: 11 }, { wch: 11 }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, wsMenu, 'Menu Items');
  appendOnboardingSheetsToWorkbook(workbook, opts);
  XLSX.writeFile(workbook, 'Dominal-POS-Full-Setup-Template.xlsx');
}

/**
 * Exports all current POS products (including dynamic Section Rates), tables, grocery,
 * recipes, tax/UPI settings, and waiters to one editable Excel (.xlsx) workbook.
 */
export function exportMenuToExcel(products, restaurantName = 'Restaurant', options = {}) {
  const { rows } = buildMenuSheetRows(
    products && products.length > 0 ? products : SAMPLE_PRODUCTS,
    options.sections || ['FAM', 'COM', 'Parcel', 'Takeaway'],
    options.departmentPriorities || {}
  );
  const wsMenu = XLSX.utils.json_to_sheet(rows);
  wsMenu['!cols'] = [{ wch: 14 }, { wch: 28 }, { wch: 18 }, { wch: 16 }, { wch: 12 }, { wch: 11 }, { wch: 11 }];

  const safeName = String(restaurantName || 'Restaurant')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 30);
  const dateStr = new Date().toISOString().slice(0, 10);

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, wsMenu, 'Menu Items');
  appendOnboardingSheetsToWorkbook(workbook, options);
  XLSX.writeFile(workbook, `${safeName}-Full-Menu-Setup-${dateStr}.xlsx`);
}

function findSheetByNames(workbook, candidates = []) {
  const lowerNames = workbook.SheetNames.map((n) => ({ orig: n, low: n.trim().toLowerCase() }));
  for (const cand of candidates) {
    const exact = lowerNames.find((s) => s.low === cand.toLowerCase());
    if (exact) return workbook.Sheets[exact.orig];
  }
  for (const cand of candidates) {
    const partial = lowerNames.find((s) => s.low.includes(cand.toLowerCase()));
    if (partial) return workbook.Sheets[partial.orig];
  }
  return null;
}

/**
 * Parses a full onboarding .xlsx/.xls/.csv workbook containing:
 * 1) Menu Items + dynamic `<Section> Full Rate / Half Rate / Option 1 Rate / Option 2 Rate`
 * 2) Optional Halls & Tables
 * 3) Optional Grocery Stock
 * 4) Optional Dish Recipes
 * 5) Optional Restaurant & Tax Setup
 * 6) Optional Waiters
 */
export function parseMenuExcelBuffer(arrayBuffer, existingProducts = [], existingSections = []) {
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });
  const menuSheet = findSheetByNames(workbook, ['Menu Items', 'Menu', 'Dishes', 'Items']) ||
    (workbook.SheetNames[0] ? workbook.Sheets[workbook.SheetNames[0]] : null);

  if (!menuSheet) {
    return {
      validRows: [],
      discoveredDepartments: [],
      departmentPriorities: {},
      discoveredSections: [],
      tablesConfig: null,
      groceryRows: [],
      recipeRows: [],
      settingsPatch: null,
      waiterRows: [],
      errors: ['The uploaded spreadsheet contains no sheets.'],
    };
  }

  const rawRows = XLSX.utils.sheet_to_json(menuSheet, { defval: '' });
  const validRows = [];
  const errors = [];
  const seenSerials = new Set();
  const discoveredDepts = new Set();
  const departmentPriorities = {};
  const discoveredSections = new Set();

  // First inspect optional Halls & Tables so sections discovered there normalize Menu headers
  let tablesConfig = null;
  const hallsSheet = findSheetByNames(workbook, ['Halls & Tables', 'Sections & Tables', 'Tables']);
  if (hallsSheet) {
    const hallRaw = XLSX.utils.sheet_to_json(hallsSheet, { defval: '' });
    const parsedSections = [];
    const parsedTables = [];
    const parsedTableSections = [];
    hallRaw.forEach((hr) => {
      const secName = String(pickCell(hr, ['Section Name', 'Section', 'Hall'])).trim();
      const rawTables = String(pickCell(hr, ['Tables', 'Table Numbers', 'Table'])).trim();
      if (!secName) return;
      if (!parsedSections.some((s) => s.toLowerCase() === secName.toLowerCase())) {
        parsedSections.push(secName);
      }
      discoveredSections.add(secName);
      rawTables
        .split(/[,;]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .forEach((tbl) => {
          if (!parsedTables.includes(tbl)) parsedTables.push(tbl);
          const idx = parsedTableSections.findIndex((entry) => entry.startsWith(`${tbl}:`));
          if (idx >= 0) parsedTableSections[idx] = `${tbl}:${secName}`;
          else parsedTableSections.push(`${tbl}:${secName}`);
        });
    });
    if (parsedSections.length > 0 || parsedTables.length > 0) {
      tablesConfig = {
        sections: parsedSections,
        tables: parsedTables,
        table_sections: parsedTableSections,
      };
    }
  }

  const combinedExistingSections = Array.from(new Set([...(existingSections || []), ...discoveredSections]));

  let autoSerialCursor = (existingProducts || []).reduce((max, p) => {
    const n = parseInt(p.serial_number, 10);
    return Number.isFinite(n) && n > max ? n : max;
  }, 100);

  if (Array.isArray(rawRows) && rawRows.length > 0) {
    rawRows.forEach((rawRow, idx) => {
      const rowNumber = idx + 2;
      const rawName = String(
        pickCell(rawRow, ['Dish Name', 'Product Name', 'Item Name', 'Dish', 'Name', 'Item'])
      ).trim();
      const rawDept = String(
        pickCell(rawRow, ['Department', 'Category', 'Dept', 'Group', 'Kitchen'])
      ).trim();
      const rawCatPriority = pickCell(rawRow, ['Category Priority', 'Print Priority', 'Priority']);
      const rawFoodType = pickCell(rawRow, ['Food Type', 'Dietary', 'Diet', 'Veg / Non-Veg', 'Veg', 'Type']);
      const rawSerial = String(
        pickCell(rawRow, ['Serial Number', 'Serial', 'Code', 'Item Code', 'No'])
      ).trim();
      const rawFull = pickCell(rawRow, ['Full Rate', 'Rate Full', 'Full', 'Price', 'Rate']);
      const rawHalf = pickCell(rawRow, ['Half Rate', 'Rate Half', 'Half']);
      const rawOpt1Label = String(pickCell(rawRow, ['Option 1 Label', 'Entity 1 Key', 'Custom 1 Label', 'Option 1'])).trim();
      const rawOpt1Rate = pickCell(rawRow, ['Option 1 Rate', 'Entity 1 Value', 'Custom 1 Rate']);
      const rawOpt2Label = String(pickCell(rawRow, ['Option 2 Label', 'Entity 2 Key', 'Custom 2 Label', 'Option 2'])).trim();
      const rawOpt2Rate = pickCell(rawRow, ['Option 2 Rate', 'Entity 2 Value', 'Custom 2 Rate']);
      const rawBestSelling = pickCell(rawRow, ['Best Selling', 'Pin', 'Popular']);
      const rawPrintKot = pickCell(rawRow, ['Print KOT', 'KOT']);

      if (!rawName && !rawSerial && !rawFull) return;

      const rateFull = Number(rawFull);
      if (!rawName) {
        errors.push(`Row ${rowNumber}: Dish Name is required.`);
        return;
      }
      if (!Number.isFinite(rateFull) || rateFull <= 0) {
        errors.push(`Row ${rowNumber} (${rawName}): Full Rate must be a positive number.`);
        return;
      }

      let serialNumber = rawSerial;
      if (!serialNumber) {
        autoSerialCursor += 1;
        serialNumber = String(autoSerialCursor);
      }
      const dedupKey = serialNumber.toLowerCase();
      if (seenSerials.has(dedupKey)) {
        errors.push(`Row ${rowNumber} (${rawName}): Duplicate Serial Number "${serialNumber}" skipped.`);
        return;
      }
      seenSerials.add(dedupKey);

      const parsedHalf = rawHalf !== '' ? Number(rawHalf) : null;
      const rateHalf = parsedHalf && Number.isFinite(parsedHalf) && parsedHalf > 0 ? parsedHalf : null;
      const parsedOpt1Rate = rawOpt1Rate !== '' ? Number(rawOpt1Rate) : null;
      const opt1Rate = rawOpt1Label && parsedOpt1Rate && Number.isFinite(parsedOpt1Rate) && parsedOpt1Rate > 0 ? parsedOpt1Rate : null;
      const parsedOpt2Rate = rawOpt2Rate !== '' ? Number(rawOpt2Rate) : null;
      const opt2Rate = rawOpt2Label && parsedOpt2Rate && Number.isFinite(parsedOpt2Rate) && parsedOpt2Rate > 0 ? parsedOpt2Rate : null;
      const cleanDept = rawDept || 'General';
      discoveredDepts.add(cleanDept);

      const priInt = parseInt(rawCatPriority, 10);
      if (Number.isFinite(priInt) && priInt > 0 && departmentPriorities[cleanDept] === undefined) {
        departmentPriorities[cleanDept] = priInt;
      }

      const sectionRates = {};
      Object.keys(rawRow).forEach((colKey) => {
        const parsedCol = parseSectionRateHeader(colKey, combinedExistingSections);
        if (!parsedCol) return;
        const cellRaw = rawRow[colKey];
        if (cellRaw === '' || cellRaw === null || cellRaw === undefined) return;
        const cellNum = Number(cellRaw);
        if (Number.isFinite(cellNum) && cellNum > 0) {
          if (!sectionRates[parsedCol.sectionName]) sectionRates[parsedCol.sectionName] = {};
          sectionRates[parsedCol.sectionName][parsedCol.field] = cellNum;
          discoveredSections.add(parsedCol.sectionName);
        }
      });

      validRows.push({
        name: rawName,
        department: cleanDept,
        food_type: normalizeFoodType(rawFoodType, rawName),
        serial_number: serialNumber,
        rate_full: rateFull,
        rate_half: rateHalf,
        custom1_label: opt1Rate ? rawOpt1Label : '',
        custom1_rate: opt1Rate,
        custom2_label: opt2Rate ? rawOpt2Label : '',
        custom2_rate: opt2Rate,
        section_rates: sectionRates,
        is_best_selling: parseBooleanCell(rawBestSelling, false),
        print_kot: parseBooleanCell(rawPrintKot, true),
      });
    });
  }

  // Sheet 3: Grocery Stock
  const groceryRows = [];
  const grocerySheet = findSheetByNames(workbook, ['Grocery Stock', 'Grocery', 'Raw Materials']);
  if (grocerySheet) {
    const gRaw = XLSX.utils.sheet_to_json(grocerySheet, { defval: '' });
    gRaw.forEach((gr) => {
      const itemName = String(pickCell(gr, ['Item Name', 'Material', 'Ingredient', 'Name'])).trim();
      if (!itemName) return;
      const group = String(pickCell(gr, ['Group', 'Category'])).trim() || 'Grocery';
      const unit = String(pickCell(gr, ['Unit'])).trim() || 'kg';
      const curStock = Number(pickCell(gr, ['Opening Stock', 'Current Stock', 'Stock', 'Qty']) || 0);
      const redAlert = Number(pickCell(gr, ['Red Alert', 'Threshold Red']) || 0);
      const yellowAlert = Number(pickCell(gr, ['Yellow Alert', 'Threshold Yellow']) || 0);
      groceryRows.push({
        item_name: itemName,
        grocery_group: group,
        unit,
        current_stock: Number.isFinite(curStock) ? Math.max(0, curStock) : 0,
        threshold_red: Number.isFinite(redAlert) ? Math.max(0, redAlert) : 0,
        threshold_yellow: Number.isFinite(yellowAlert) ? Math.max(0, yellowAlert) : 0,
      });
    });
  }

  // Sheet 4: Dish Recipes
  const recipeRows = [];
  const recipeSheet = findSheetByNames(workbook, ['Dish Recipes', 'Recipes']);
  if (recipeSheet) {
    const rRaw = XLSX.utils.sheet_to_json(recipeSheet, { defval: '' });
    rRaw.forEach((rr) => {
      const dishRef = String(pickCell(rr, ['Dish Serial or Name', 'Dish Name', 'Serial Number', 'Dish'])).trim();
      const ingredientName = String(pickCell(rr, ['Ingredient Name', 'Grocery Item', 'Ingredient', 'Material'])).trim();
      const qtyUsed = Number(pickCell(rr, ['Qty Used', 'Qty', 'Quantity']) || 0);
      const portion = String(pickCell(rr, ['Portion', 'Variant'])).trim() || 'Full';
      const unit = String(pickCell(rr, ['Unit'])).trim() || 'kg';
      if (dishRef && ingredientName && Number.isFinite(qtyUsed) && qtyUsed > 0) {
        recipeRows.push({ dishRef, portion, ingredientName, qty: qtyUsed, unit });
      }
    });
  }

  // Sheet 5: Restaurant & Tax Setup
  let settingsPatch = null;
  const setupSheet = findSheetByNames(workbook, ['Restaurant & Tax Setup', 'Profile & Tax', 'Restaurant Setup', 'Settings']);
  if (setupSheet) {
    const sRaw = XLSX.utils.sheet_to_json(setupSheet, { defval: '' });
    const patch = {};
    const fees = {};
    sRaw.forEach((sr) => {
      const k = String(pickCell(sr, ['Setting', 'Key', 'Field'])).trim().toLowerCase();
      const v = pickCell(sr, ['Value', 'Setting Value']);
      const vStr = String(v ?? '').trim();
      if (!k) return;
      if (k === 'restaurant name' && vStr) patch.restaurant_name = vStr;
      else if ((k === 'phone' || k === 'mobile') && vStr !== '') patch.restaurant_phone = vStr;
      else if (k === 'address' && vStr !== '') patch.restaurant_address = vStr;
      else if (k === 'gstin' && vStr !== '') patch.restaurant_gstin = vStr;
      else if ((k === 'receipt footer' || k === 'footer') && vStr !== '') patch.receipt_footer = vStr;
      else if ((k === 'gst type' || k === 'gst mode') && vStr) {
        const low = vStr.toLowerCase();
        if (low.includes('none') || low.includes('no')) {
          patch.gst_enabled = false;
        } else if (low.includes('incl')) {
          patch.gst_enabled = true;
          patch.gst_mode = 'inclusive';
        } else {
          patch.gst_enabled = true;
          patch.gst_mode = 'exclusive';
        }
      } else if (k.startsWith('gst rate') && vStr !== '') {
        const num = Number(vStr);
        if (Number.isFinite(num) && num >= 0) patch.gst_rate = num;
      } else if (k === 'inventory mode' && vStr) {
        patch.inventory_mode = vStr.toLowerCase().includes('auto') ? 'automatic' : 'manual';
      } else if (k === 'default container charge' && vStr !== '') {
        const num = Number(vStr);
        if (Number.isFinite(num) && num >= 0) patch.default_container_charge = num;
      } else if ((k === 'upi mobile or id' || k === 'upi id') && vStr !== '') {
        patch.upi_mobile_or_id = vStr;
      } else if (k === 'upi handle' && vStr) {
        patch.upi_handle = vStr.startsWith('@') ? vStr : `@${vStr}`;
      } else if (k === 'upi payee name' && vStr !== '') {
        patch.upi_payee_name = vStr;
      } else if (k === 'cash fee %' && vStr !== '') fees.cash = Number(vStr) || 0;
      else if (k === 'upi fee %' && vStr !== '') fees.upi = Number(vStr) || 0;
      else if (k === 'card fee %' && vStr !== '') fees.card = Number(vStr) || 0;
    });
    if (Object.keys(fees).length > 0) patch.payment_fees = fees;
    if (Object.keys(patch).length > 0) settingsPatch = patch;
  }

  // Sheet 6: Waiters
  const waiterRows = [];
  const waiterSheet = findSheetByNames(workbook, ['Waiters', 'Staff']);
  if (waiterSheet) {
    const wRaw = XLSX.utils.sheet_to_json(waiterSheet, { defval: '' });
    wRaw.forEach((wr) => {
      const name = String(pickCell(wr, ['Waiter Name', 'Name'])).trim();
      if (!name) return;
      const mobile = String(pickCell(wr, ['Mobile', 'Phone'])).trim();
      const passkey = String(pickCell(wr, ['Passkey', 'PIN', 'Password'])).trim() || '1234';
      waiterRows.push({ name, mobile, passkey });
    });
  }

  if (
    validRows.length === 0 &&
    !tablesConfig &&
    groceryRows.length === 0 &&
    recipeRows.length === 0 &&
    !settingsPatch &&
    waiterRows.length === 0 &&
    errors.length === 0
  ) {
    errors.push('No valid rows found in the uploaded Excel file.');
  }

  return {
    validRows,
    discoveredDepartments: Array.from(discoveredDepts),
    departmentPriorities,
    discoveredSections: Array.from(discoveredSections),
    tablesConfig,
    groceryRows,
    recipeRows,
    settingsPatch,
    waiterRows,
    errors,
  };
}

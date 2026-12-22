import * as XLSX from 'xlsx';

const SAMPLE_ROWS = [
  {
    'Serial Number': '101',
    'Dish Name': 'Paneer Tikka Masala',
    Department: 'Main Course',
    'Food Type': 'Veg',
    'Full Rate': 260,
    'Half Rate': 150,
    'Option 1 Label': 'Quarter',
    'Option 1 Rate': 95,
    'Option 2 Label': '',
    'Option 2 Rate': '',
    'Best Selling': 'Yes',
    'Print KOT': 'Yes',
  },
  {
    'Serial Number': '102',
    'Dish Name': 'Butter Chicken',
    Department: 'Main Course',
    'Food Type': 'Non-Veg',
    'Full Rate': 320,
    'Half Rate': 185,
    'Option 1 Label': '',
    'Option 1 Rate': '',
    'Option 2 Label': '',
    'Option 2 Rate': '',
    'Best Selling': 'Yes',
    'Print KOT': 'Yes',
  },
  {
    'Serial Number': '103',
    'Dish Name': 'Egg Masala Curry',
    Department: 'Main Course',
    'Food Type': 'Egg',
    'Full Rate': 190,
    'Half Rate': 110,
    'Option 1 Label': '',
    'Option 1 Rate': '',
    'Option 2 Label': '',
    'Option 2 Rate': '',
    'Best Selling': 'No',
    'Print KOT': 'Yes',
  },
  {
    'Serial Number': '104',
    'Dish Name': 'Butter Naan',
    Department: 'Breads',
    'Food Type': 'Veg',
    'Full Rate': 50,
    'Half Rate': '',
    'Option 1 Label': '',
    'Option 1 Rate': '',
    'Option 2 Label': '',
    'Option 2 Rate': '',
    'Best Selling': 'Yes',
    'Print KOT': 'Yes',
  },
  {
    'Serial Number': '105',
    'Dish Name': 'Mineral Water (1L)',
    Department: 'Beverages',
    'Food Type': 'Veg',
    'Full Rate': 25,
    'Half Rate': '',
    'Option 1 Label': '',
    'Option 1 Rate': '',
    'Option 2 Label': '',
    'Option 2 Rate': '',
    'Best Selling': 'No',
    'Print KOT': 'No',
  },
];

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

/**
 * Downloads a pre-formatted Excel sample template showing Veg/Non-Veg/Egg, Departments,
 * Half/Full vs Single Rate, and KOT routing.
 */
export function downloadSampleMenuExcel() {
  const worksheet = XLSX.utils.json_to_sheet(SAMPLE_ROWS);
  worksheet['!cols'] = [
    { wch: 16 },
    { wch: 28 },
    { wch: 18 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Menu Items');
  XLSX.writeFile(workbook, 'Dominal-Menu-Import-Template.xlsx');
}

/**
 * Exports all current POS products/dishes to a formatted Excel (.xlsx) workbook.
 */
export function exportMenuToExcel(products, restaurantName = 'Restaurant') {
  const rows = (products || []).map((item) => ({
    'Serial Number': String(item.serial_number ?? ''),
    'Dish Name': String(item.name ?? ''),
    Department: String(item.department || 'General'),
    'Food Type': String(item.food_type || 'Veg'),
    'Full Rate': Number(item.rate_full || 0),
    'Half Rate': item.rate_half ? Number(item.rate_half) : '',
    'Option 1 Label': String(item.custom1_label || ''),
    'Option 1 Rate': item.custom1_rate ? Number(item.custom1_rate) : '',
    'Option 2 Label': String(item.custom2_label || ''),
    'Option 2 Rate': item.custom2_rate ? Number(item.custom2_rate) : '',
    'Best Selling': item.is_best_selling ? 'Yes' : 'No',
    'Print KOT': item.print_kot === false ? 'No' : 'Yes',
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : SAMPLE_ROWS);
  worksheet['!cols'] = [
    { wch: 16 },
    { wch: 30 },
    { wch: 18 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
  ];

  const safeName = String(restaurantName || 'Restaurant')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 30);
  const dateStr = new Date().toISOString().slice(0, 10);

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Menu Items');
  XLSX.writeFile(workbook, `${safeName}-Menu-${dateStr}.xlsx`);
}

/**
 * Parses an uploaded .xlsx, .xls, or .csv sheet into validated POS product rows + discovered departments.
 */
export function parseMenuExcelBuffer(arrayBuffer, existingProducts = []) {
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return { validRows: [], discoveredDepartments: [], errors: ['The uploaded spreadsheet contains no sheets.'] };
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return { validRows: [], discoveredDepartments: [], errors: ['No product rows found in the spreadsheet.'] };
  }

  const validRows = [];
  const errors = [];
  const seenSerials = new Set();
  const discoveredDepts = new Set();

  let autoSerialCursor = (existingProducts || []).reduce((max, p) => {
    const n = parseInt(p.serial_number, 10);
    return Number.isFinite(n) && n > max ? n : max;
  }, 100);

  rawRows.forEach((rawRow, idx) => {
    const rowNumber = idx + 2;
    const rawName = String(
      pickCell(rawRow, ['Dish Name', 'Product Name', 'Item Name', 'Dish', 'Name', 'Item'])
    ).trim();
    const rawDept = String(
      pickCell(rawRow, ['Department', 'Category', 'Dept', 'Group', 'Kitchen'])
    ).trim();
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
      is_best_selling: parseBooleanCell(rawBestSelling, false),
      print_kot: parseBooleanCell(rawPrintKot, true),
    });
  });

  return {
    validRows,
    discoveredDepartments: Array.from(discoveredDepts),
    errors,
  };
}

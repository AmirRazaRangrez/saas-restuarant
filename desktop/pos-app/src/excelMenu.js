import * as XLSX from 'xlsx';

const SAMPLE_ROWS = [
  {
    'Serial Number': '101',
    'Dish Name': 'Paneer Tikka Masala',
    Department: 'Main Course',
    'Full Rate': 260,
    'Half Rate': 150,
    'Best Selling': 'Yes',
    'Print KOT': 'Yes',
  },
  {
    'Serial Number': '102',
    'Dish Name': 'Butter Naan',
    Department: 'Breads',
    'Full Rate': 45,
    'Half Rate': '',
    'Best Selling': 'No',
    'Print KOT': 'Yes',
  },
  {
    'Serial Number': '103',
    'Dish Name': 'Mineral Water (1L)',
    Department: 'Beverages',
    'Full Rate': 25,
    'Half Rate': '',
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
 * Downloads a pre-formatted Excel sample template for first-time bulk menu onboarding.
 */
export function downloadSampleMenuExcel() {
  const worksheet = XLSX.utils.json_to_sheet(SAMPLE_ROWS);
  worksheet['!cols'] = [
    { wch: 16 },
    { wch: 28 },
    { wch: 18 },
    { wch: 14 },
    { wch: 14 },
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
    'Full Rate': Number(item.rate_full || 0),
    'Half Rate': item.rate_half ? Number(item.rate_half) : '',
    'Best Selling': item.is_best_selling ? 'Yes' : 'No',
    'Print KOT': item.print_kot === false ? 'No' : 'Yes',
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : SAMPLE_ROWS);
  worksheet['!cols'] = [
    { wch: 16 },
    { wch: 30 },
    { wch: 18 },
    { wch: 14 },
    { wch: 14 },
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
 * Parses an uploaded .xlsx, .xls, or .csv sheet into validated POS product rows.
 */
export function parseMenuExcelBuffer(arrayBuffer) {
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return { validRows: [], errors: ['The uploaded spreadsheet contains no sheets.'] };
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return { validRows: [], errors: ['No product rows found in the spreadsheet.'] };
  }

  const validRows = [];
  const errors = [];
  const seenSerials = new Set();

  rawRows.forEach((rawRow, idx) => {
    const rowNumber = idx + 2;
    const rawName = String(
      pickCell(rawRow, ['Dish Name', 'Product Name', 'Item Name', 'Dish', 'Name', 'Item'])
    ).trim();
    const rawDept = String(
      pickCell(rawRow, ['Department', 'Category', 'Dept', 'Group', 'Kitchen'])
    ).trim();
    const rawSerial = String(
      pickCell(rawRow, ['Serial Number', 'Serial', 'Code', 'Item Code', 'No'])
    ).trim();
    const rawFull = pickCell(rawRow, ['Full Rate', 'Rate Full', 'Full', 'Price', 'Rate']);
    const rawHalf = pickCell(rawRow, ['Half Rate', 'Rate Half', 'Half']);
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

    const serialNumber = rawSerial || String(101 + idx);
    const dedupKey = serialNumber.toLowerCase();
    if (seenSerials.has(dedupKey)) {
      errors.push(`Row ${rowNumber} (${rawName}): Duplicate Serial Number "${serialNumber}" skipped.`);
      return;
    }
    seenSerials.add(dedupKey);

    const parsedHalf = rawHalf !== '' ? Number(rawHalf) : null;
    const rateHalf = parsedHalf && Number.isFinite(parsedHalf) && parsedHalf > 0 ? parsedHalf : null;

    validRows.push({
      name: rawName,
      department: rawDept || 'General',
      serial_number: serialNumber,
      rate_full: rateFull,
      rate_half: rateHalf,
      is_best_selling: parseBooleanCell(rawBestSelling, false),
      print_kot: parseBooleanCell(rawPrintKot, true),
    });
  });

  return { validRows, errors };
}

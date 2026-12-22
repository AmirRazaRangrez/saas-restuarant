import * as XLSX from 'xlsx';
import { parseOrderPaymentBuckets, round2 } from './billingMath.js';

export const REPORT_DEFINITIONS = [
  { id: 'daily_item_sales', num: 1, title: 'Details Daily Summary - Item Wise', category: 'Sales' },
  { id: 'periodic_sales', num: 2, title: 'Periodic Sales', category: 'Sales' },
  { id: 'hall_day_wise', num: 3, title: 'Hall Wise / Day Wise', category: 'Sales' },
  { id: 'payment_wise', num: 4, title: 'Payment Wise (Cash / UPI / Card + Fees %)', category: 'Finance' },
  { id: 'expense_summary', num: 5, title: 'Expense Summary', category: 'Finance' },
  { id: 'cancelled_orders', num: 6, title: 'Cancelled Orders', category: 'Audit' },
  { id: 'popular_items', num: 7, title: 'Popular Items', category: 'Menu' },
  { id: 'hourly_items', num: 8, title: 'Hourly Items', category: 'Menu' },
  { id: 'no_charge', num: 9, title: 'No Charge (NC) Bills', category: 'Audit' },
  { id: 'gst_ca_report', num: 10, title: 'GST (CA) Report', category: 'Tax & CA' },
  { id: 'discounted_bills', num: 11, title: 'Discounted Bills', category: 'Audit' },
  { id: 'modified_reprints', num: 12, title: 'Modified / Reprint Bills', category: 'Audit' },
  { id: 'department_wise', num: 13, title: 'Department Wise Sales', category: 'Menu' },
  { id: 'occupancy_analysis', num: 14, title: 'Occupancy Analysis', category: 'Operations' },
];

export function getIstDateFromIso(isoOrDate) {
  if (!isoOrDate) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(isoOrDate))) return String(isoOrDate);
  const t = Date.parse(isoOrDate);
  if (Number.isNaN(t)) return '';
  return new Date(t + 330 * 60 * 1000).toISOString().slice(0, 10);
}

export function getIstHourFromIso(iso) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return 0;
  return new Date(t + 330 * 60 * 1000).getUTCHours();
}

function getIsoWeekKey(dateYmd) {
  const [y, m, d] = dateYmd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function matchesCommonOrderFilters(order, filters) {
  const orderDate = order.order_date || getIstDateFromIso(order.created_at);
  if (filters.dateStart && orderDate < filters.dateStart) return false;
  if (filters.dateEnd && orderDate > filters.dateEnd) return false;

  if (filters.section && filters.section !== 'all') {
    const isParcelOrder = order.table_number === 'Parcel' || String(order.section || '').toLowerCase() === 'parcel';
    if (filters.section === 'Parcel') {
      if (!isParcelOrder) return false;
    } else if (order.section !== filters.section) {
      return false;
    }
  }

  if (filters.orderType && filters.orderType !== 'all') {
    const isParcelOrder = order.table_number === 'Parcel';
    if (filters.orderType === 'parcel' && !isParcelOrder) return false;
    if (filters.orderType === 'dine-in' && isParcelOrder) return false;
  }

  return true;
}

function buildProductLookup(products) {
  const byId = new Map();
  const byName = new Map();
  (products || []).forEach((p) => {
    byId.set(p.id, p);
    byName.set(String(p.name || '').trim().toLowerCase(), p);
  });
  return {
    findProduct(item) {
      if (item.product_id && byId.has(item.product_id)) return byId.get(item.product_id);
      return byName.get(String(item.product_name || '').trim().toLowerCase()) || null;
    },
  };
}

/**
 * Generates any of the 14 structured POS reports from local orders, order_items, expenses & catalog.
 */
export function buildReportData({
  reportId,
  orders = [],
  expenses = [],
  products = [],
  settings = {},
  filters = {},
}) {
  const prodLookup = buildProductLookup(products);
  const completedOrders = orders.filter(
    (o) => o.status === 'completed' && matchesCommonOrderFilters(o, filters)
  );
  const filteredExpenses = expenses.filter((exp) => {
    const expDate = exp.expense_date || exp.date || getIstDateFromIso(exp.created_at);
    if (filters.dateStart && expDate < filters.dateStart) return false;
    if (filters.dateEnd && expDate > filters.dateEnd) return false;
    if (filters.paymentMode && filters.paymentMode !== 'all') {
      if (String(exp.payment_type || '').toLowerCase() !== filters.paymentMode.toLowerCase()) return false;
    }
    if (filters.expenseCategory && filters.expenseCategory !== 'all') {
      if ((exp.category || 'Grocery') !== filters.expenseCategory) return false;
    }
    return true;
  });

  switch (reportId) {
    case 'daily_item_sales': {
      const itemMap = new Map();
      let totalQty = 0;
      let totalAmt = 0;

      completedOrders.forEach((order) => {
        if (order.is_nc) return;
        (order.order_items || []).forEach((item) => {
          const prod = prodLookup.findProduct(item);
          const dept = item.department || prod?.department || 'General';
          if (filters.department && filters.department !== 'all' && dept !== filters.department) return;
          if (filters.dishQuery && !String(item.product_name || '').toLowerCase().includes(filters.dishQuery.toLowerCase())) return;

          const key = `${item.product_name}__${item.variant || 'Full'}__${dept}`;
          const prev = itemMap.get(key) || {
            serial: prod?.serial_number || '-',
            name: item.product_name,
            department: dept,
            variant: item.variant || 'Full',
            qty: 0,
            gross: 0,
          };
          const qty = Number(item.quantity || 0);
          const sub = Number(item.subtotal || 0);
          prev.qty += qty;
          prev.gross += sub;
          itemMap.set(key, prev);
          totalQty += qty;
          totalAmt += sub;
        });
      });

      const list = Array.from(itemMap.values()).sort((a, b) => b.qty - a.qty || b.gross - a.gross);
      return {
        summaryCards: [
          { label: 'Unique Items Sold', value: list.length },
          { label: 'Total Portions Qty', value: totalQty },
          { label: 'Gross Item Revenue', value: `₹${round2(totalAmt)}` },
          { label: 'Completed Bills', value: completedOrders.filter((o) => !o.is_nc).length },
        ],
        columns: ['Serial #', 'Dish / Item Name', 'Department', 'Variant', 'Qty Sold', 'Avg Rate (₹)', 'Gross Sales (₹)', 'Share (%)'],
        rows: list.map((r) => [
          r.serial,
          r.name,
          r.department,
          r.variant,
          r.qty,
          r.qty > 0 ? round2(r.gross / r.qty) : 0,
          round2(r.gross),
          totalAmt > 0 ? `${round2((r.gross / totalAmt) * 100)}%` : '0%',
        ]),
      };
    }

    case 'periodic_sales': {
      const groupBy = filters.groupBy || 'day';
      const bucketMap = new Map();

      const ensureBucket = (key) => {
        if (!bucketMap.has(key)) {
          bucketMap.set(key, {
            period: key,
            bills: 0,
            dineIn: 0,
            parcel: 0,
            nc: 0,
            gross: 0,
            discount: 0,
            gst: 0,
            netSales: 0,
            expense: 0,
          });
        }
        return bucketMap.get(key);
      };

      const toPeriodKey = (dateStr) => {
        if (!dateStr) return 'Unknown';
        if (groupBy === 'month') return dateStr.slice(0, 7);
        if (groupBy === 'week') return getIsoWeekKey(dateStr);
        return dateStr;
      };

      completedOrders.forEach((o) => {
        const d = o.order_date || getIstDateFromIso(o.created_at);
        const b = ensureBucket(toPeriodKey(d));
        b.bills += 1;
        if (o.table_number === 'Parcel') b.parcel += 1;
        else b.dineIn += 1;
        if (o.is_nc) {
          b.nc += 1;
          return;
        }
        const net = Number(o.total_amount || 0);
        const disc = Number(o.discount_amount || 0);
        const gst = Number(o.gst_amount ?? o.tax_amount ?? 0);
        const gstMode = o.gst_mode || o.tax_mode || 'exclusive';
        const gross = Number(o.subtotal ?? net + disc - (gstMode === 'exclusive' ? gst : 0));
        b.gross += gross;
        b.discount += disc;
        b.gst += gst;
        b.netSales += net;
      });

      filteredExpenses.forEach((exp) => {
        const d = exp.expense_date || exp.date || getIstDateFromIso(exp.created_at);
        const b = ensureBucket(toPeriodKey(d));
        b.expense += Number(exp.amount || 0);
      });

      const list = Array.from(bucketMap.values()).sort((a, b) => a.period.localeCompare(b.period));
      const sumNet = list.reduce((s, x) => s + x.netSales, 0);
      const sumExp = list.reduce((s, x) => s + x.expense, 0);
      const sumBills = list.reduce((s, x) => s + x.bills, 0);

      return {
        summaryCards: [
          { label: 'Periods Logged', value: list.length },
          { label: 'Total Net Sales', value: `₹${round2(sumNet)}` },
          { label: 'Total Expenses', value: `₹${round2(sumExp)}` },
          { label: 'Net Operating Profit', value: `₹${round2(sumNet - sumExp)}` },
        ],
        chartSeries: list.map((r) => ({ label: r.period, sales: round2(r.netSales), expense: round2(r.expense) })),
        columns: ['Period', 'Bills', 'Dine-In', 'Parcel', 'NC', 'Avg Bill (₹)', 'Gross (₹)', 'Discount (₹)', 'GST (₹)', 'Net Sales (₹)', 'Expense (₹)', 'Profit (₹)'],
        rows: list.map((r) => [
          r.period,
          r.bills,
          r.dineIn,
          r.parcel,
          r.nc,
          r.bills - r.nc > 0 ? round2(r.netSales / (r.bills - r.nc)) : 0,
          round2(r.gross),
          round2(r.discount),
          round2(r.gst),
          round2(r.netSales),
          round2(r.expense),
          round2(r.netSales - r.expense),
        ]),
        footerNote: `Average Order Value across ${sumBills} bills: ₹${sumBills > 0 ? round2(sumNet / sumBills) : 0}`,
      };
    }

    case 'hall_day_wise': {
      const configuredSections = Array.isArray(settings.sections) ? settings.sections : ['FAM', 'COM'];
      const secSet = new Set([...configuredSections, 'Parcel']);
      completedOrders.forEach((o) => {
        const sec = o.table_number === 'Parcel' ? 'Parcel' : (o.section || configuredSections[0] || 'FAM');
        secSet.add(sec);
      });
      const halls = Array.from(secSet);
      const dayMap = new Map();

      completedOrders.forEach((o) => {
        const date = o.order_date || getIstDateFromIso(o.created_at);
        const sec = o.table_number === 'Parcel' ? 'Parcel' : (o.section || configuredSections[0] || 'FAM');
        if (!dayMap.has(date)) {
          dayMap.set(date, { date, totalAmt: 0, totalBills: 0, halls: {} });
        }
        const entry = dayMap.get(date);
        if (!entry.halls[sec]) entry.halls[sec] = { amt: 0, bills: 0 };
        entry.halls[sec].bills += 1;
        entry.halls[sec].amt += o.is_nc ? 0 : Number(o.total_amount || 0);
        entry.totalBills += 1;
        entry.totalAmt += o.is_nc ? 0 : Number(o.total_amount || 0);
      });

      const list = Array.from(dayMap.values()).sort((a, b) => b.date.localeCompare(a.date));
      const grandTotal = list.reduce((s, d) => s + d.totalAmt, 0);
      return {
        summaryCards: [
          { label: 'Active Halls / Sections', value: halls.length },
          { label: 'Days Reported', value: list.length },
          { label: 'Total Revenue', value: `₹${round2(grandTotal)}` },
        ],
        columns: ['Date', ...halls.map((h) => `${h} (₹ / Bills)`), 'Total Bills', 'Day Total (₹)'],
        rows: list.map((d) => [
          d.date,
          ...halls.map((h) => {
            const cell = d.halls[h];
            return cell ? `₹${round2(cell.amt)} (${cell.bills})` : '₹0 (0)';
          }),
          d.totalBills,
          round2(d.totalAmt),
        ]),
      };
    }

    case 'payment_wise': {
      const fees = filters.paymentFees || settings.payment_fees || { Cash: 0, UPI: 0, Card: 1.8 };
      const buckets = {
        Cash: { mode: 'Cash', tx: 0, gross: 0, feePct: Number(fees.cash ?? fees.Cash ?? 0) },
        UPI: { mode: 'UPI / Online', tx: 0, gross: 0, feePct: Number(fees.upi ?? fees.UPI ?? 0) },
        Card: { mode: 'Card', tx: 0, gross: 0, feePct: Number(fees.card ?? fees.Card ?? 0) },
        NC: { mode: 'No Charge (NC - Menu Value)', tx: 0, gross: 0, feePct: 0 },
      };

      completedOrders.forEach((o) => {
        const b = parseOrderPaymentBuckets(o);
        if (b.cash > 0) { buckets.Cash.tx += 1; buckets.Cash.gross += b.cash; }
        if (b.upi + b.otherOnline > 0) { buckets.UPI.tx += 1; buckets.UPI.gross += b.upi + b.otherOnline; }
        if (b.card > 0) { buckets.Card.tx += 1; buckets.Card.gross += b.card; }
        if (b.nc > 0) { buckets.NC.tx += 1; buckets.NC.gross += b.nc; }
      });

      const paidGross = buckets.Cash.gross + buckets.UPI.gross + buckets.Card.gross;
      const rowsList = Object.values(buckets).map((item) => {
        const feeAmt = item.mode.includes('No Charge') ? 0 : round2((item.gross * item.feePct) / 100);
        const net = item.mode.includes('No Charge') ? 0 : round2(item.gross - feeAmt);
        const share = paidGross > 0 && !item.mode.includes('No Charge') ? `${round2((item.gross / paidGross) * 100)}%` : '—';
        return { ...item, feeAmt, net, share };
      });
      const totalFees = rowsList.reduce((s, r) => s + r.feeAmt, 0);

      return {
        summaryCards: [
          { label: 'Cash Collected', value: `₹${round2(buckets.Cash.gross)}` },
          { label: 'UPI / Online Collected', value: `₹${round2(buckets.UPI.gross)}` },
          { label: 'Card Collected', value: `₹${round2(buckets.Card.gross)}` },
          { label: 'Total Gateway Fees / Net', value: `-₹${round2(totalFees)} / ₹${round2(paidGross - totalFees)}` },
        ],
        columns: ['Payment Mode', 'Tx Count', 'Gross Collected (₹)', 'Fee (%)', 'Fee Deducted (₹)', 'Net Settlement (₹)', 'Paid Share'],
        rows: rowsList.map((r) => [
          r.mode,
          r.tx,
          round2(r.gross),
          `${r.feePct}%`,
          r.feeAmt,
          r.net,
          r.share,
        ]),
      };
    }

    case 'expense_summary': {
      const catTotals = new Map();
      let cashExp = 0;
      let upiExp = 0;
      let cardExp = 0;
      filteredExpenses.forEach((exp) => {
        const amt = Number(exp.amount || 0);
        const cat = exp.category || 'Grocery';
        catTotals.set(cat, (catTotals.get(cat) || 0) + amt);
        const mode = String(exp.payment_type || 'Cash').toLowerCase();
        if (mode === 'cash') cashExp += amt;
        else if (mode === 'card') cardExp += amt;
        else upiExp += amt;
      });
      const totalCashSales = completedOrders.reduce((s, o) => s + parseOrderPaymentBuckets(o).cash, 0);
      const totalExp = cashExp + upiExp + cardExp;
      const topCategory = Array.from(catTotals.entries()).sort((a, b) => b[1] - a[1])[0];

      return {
        summaryCards: [
          { label: 'Total Expenses', value: `₹${round2(totalExp)}` },
          { label: 'Cash / UPI / Card Exp', value: `₹${round2(cashExp)} / ₹${round2(upiExp)} / ₹${round2(cardExp)}` },
          { label: 'Top Expense Category', value: topCategory ? `${topCategory[0]} (₹${round2(topCategory[1])})` : '—' },
          { label: 'Cash-in-Hand (Cash Sales - Cash Exp)', value: `₹${round2(totalCashSales - cashExp)}` },
        ],
        columns: ['Date & Time', 'Expense Description', 'Category', 'Payment Mode', 'Amount (₹)'],
        rows: filteredExpenses.map((e) => [
          `${e.expense_date || e.date || getIstDateFromIso(e.created_at)}${e.created_at ? ' ' + new Date(e.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : ''}`,
          e.expense_name,
          e.category || 'Grocery',
          e.payment_type || 'Cash',
          round2(e.amount),
        ]),
      };
    }

    case 'cancelled_orders': {
      const rejected = orders
        .filter((o) => (o.status === 'rejected' || o.status === 'cancelled') && matchesCommonOrderFilters(o, filters))
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const totalCancelledVal = rejected.reduce((s, o) => s + Number(o.total_amount || 0), 0);

      return {
        summaryCards: [
          { label: 'Total Cancelled Tickets', value: rejected.length },
          { label: 'Total Cancelled Value', value: `₹${round2(totalCancelledVal)}` },
          { label: 'After KOT / Counter', value: rejected.filter((r) => r.cancelled_stage !== 'waiter_pending').length },
        ],
        columns: ['Date & Time', 'Token #', 'Table / Hall', 'Waiter', 'Cancelled Value (₹)', 'Reason', 'Cancelled By', 'Items'],
        rows: rejected.map((o) => [
          `${o.order_date || getIstDateFromIso(o.created_at)} ${o.cancelled_at ? new Date(o.cancelled_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : ''}`,
          o.token_number ? `#${o.token_number}` : 'Pending',
          `${o.table_number === 'Parcel' ? 'Parcel' : `Table ${o.table_number}`} (${o.section || '-'})`,
          o.waiter_name || 'Counter',
          round2(o.total_amount),
          o.cancellation_reason || 'No reason recorded',
          o.cancelled_by || 'Cashier / Admin',
          (o.order_items || []).map((i) => `${i.product_name} ×${i.quantity}`).join(', ') || '—',
        ]),
      };
    }

    case 'popular_items': {
      const sortBy = filters.sortBy || 'qty';
      const itemMap = new Map();
      let grandQty = 0;

      completedOrders.forEach((order) => {
        if (order.is_nc) return;
        const seenInOrder = new Set();
        (order.order_items || []).forEach((item) => {
          const prod = prodLookup.findProduct(item);
          const dept = item.department || prod?.department || 'General';
          if (filters.department && filters.department !== 'all' && dept !== filters.department) return;
          const key = item.product_name;
          const prev = itemMap.get(key) || {
            serial: prod?.serial_number || '-',
            name: item.product_name,
            department: dept,
            qty: 0,
            orders: 0,
            revenue: 0,
          };
          prev.qty += Number(item.quantity || 0);
          prev.revenue += Number(item.subtotal || 0);
          if (!seenInOrder.has(key)) {
            prev.orders += 1;
            seenInOrder.add(key);
          }
          itemMap.set(key, prev);
          grandQty += Number(item.quantity || 0);
        });
      });

      const list = Array.from(itemMap.values()).sort((a, b) =>
        sortBy === 'revenue' ? b.revenue - a.revenue : b.qty - a.qty
      );
      return {
        summaryCards: [
          { label: '#1 Best Seller', value: list[0] ? `${list[0].name} (${list[0].qty})` : '—' },
          { label: 'Total Portions Sold', value: grandQty },
          { label: 'Unique Dishes Ordered', value: list.length },
        ],
        columns: ['Rank', 'Serial #', 'Dish Name', 'Department', 'Qty Sold', 'Orders', 'Revenue (₹)', 'Volume Share (%)'],
        rows: list.map((r, idx) => [
          `#${idx + 1}`,
          r.serial,
          r.name,
          r.department,
          r.qty,
          r.orders,
          round2(r.revenue),
          grandQty > 0 ? `${round2((r.qty / grandQty) * 100)}%` : '0%',
        ]),
      };
    }

    case 'hourly_items': {
      const hourBuckets = Array.from({ length: 24 }, (_, hour) => ({
        hour,
        label: `${String(hour).padStart(2, '0')}:00 - ${String(hour).padStart(2, '0')}:59`,
        bills: 0,
        qty: 0,
        revenue: 0,
        items: new Map(),
      }));

      completedOrders.forEach((order) => {
        if (order.is_nc) return;
        const h = getIstHourFromIso(order.created_at);
        const bucket = hourBuckets[h];
        let matchedItemsInOrder = 0;
        let matchedAmtInOrder = 0;

        (order.order_items || []).forEach((item) => {
          const prod = prodLookup.findProduct(item);
          const dept = item.department || prod?.department || 'General';
          if (filters.department && filters.department !== 'all' && dept !== filters.department) return;
          if (filters.dishQuery && !String(item.product_name || '').toLowerCase().includes(filters.dishQuery.toLowerCase())) return;
          const q = Number(item.quantity || 0);
          const s = Number(item.subtotal || 0);
          matchedItemsInOrder += q;
          matchedAmtInOrder += s;
          bucket.items.set(item.product_name, (bucket.items.get(item.product_name) || 0) + q);
        });

        if (matchedItemsInOrder > 0) {
          bucket.bills += 1;
          bucket.qty += matchedItemsInOrder;
          bucket.revenue += filters.department && filters.department !== 'all' || filters.dishQuery
            ? matchedAmtInOrder
            : Number(order.total_amount || 0);
        }
      });

      const activeHours = hourBuckets.filter((b) => b.qty > 0);
      const peak = [...activeHours].sort((a, b) => b.revenue - a.revenue)[0];

      return {
        summaryCards: [
          { label: 'Peak Revenue Hour', value: peak ? `${peak.label} (₹${round2(peak.revenue)})` : '—' },
          { label: 'Active Operating Hours', value: activeHours.length },
          { label: 'Matched Item Qty', value: activeHours.reduce((s, x) => s + x.qty, 0) },
        ],
        chartSeries: activeHours.map((b) => ({ label: `${String(b.hour).padStart(2, '0')}h`, sales: round2(b.revenue), qty: b.qty })),
        columns: ['Hour Window (IST)', 'Bills', 'Item Qty Sold', 'Revenue (₹)', 'Top Items in Hour'],
        rows: activeHours.map((b) => {
          const topList = Array.from(b.items.entries())
            .sort((a, c) => c[1] - a[1])
            .slice(0, 4)
            .map(([n, q]) => `${n} (×${q})`)
            .join(', ');
          return [b.label, b.bills, b.qty, round2(b.revenue), topList || '—'];
        }),
      };
    }

    case 'no_charge': {
      const ncOrders = completedOrders.filter(
        (o) => o.is_nc || String(o.payment_method || '').toLowerCase().includes('no charge')
      );
      const totalWaived = ncOrders.reduce(
        (s, o) => s + Number(o.nc_value || o.subtotal || 0),
        0
      );

      return {
        summaryCards: [
          { label: 'No Charge (NC) Bills', value: ncOrders.length },
          { label: 'Total Menu Value Waived', value: `₹${round2(totalWaived)}` },
          { label: 'Cash Collected', value: '₹0' },
        ],
        columns: ['Date & Time', 'Token #', 'Table / Hall', 'Waiter', 'Items Given', 'Menu Value (₹)', 'NC Reason / Recipient'],
        rows: ncOrders.map((o) => [
          `${o.order_date || getIstDateFromIso(o.created_at)} ${o.completed_time || ''}`,
          `#${o.token_number}`,
          `${o.table_number === 'Parcel' ? 'Parcel' : `Table ${o.table_number}`} (${o.section || '-'})`,
          o.waiter_name || 'Counter',
          (o.order_items || []).map((i) => `${i.product_name} ×${i.quantity}`).join(', '),
          round2(o.nc_value || o.subtotal || 0),
          o.nc_reason || 'Owner / Complimentary',
        ]),
      };
    }

    case 'gst_ca_report': {
      const taxedOnly = Boolean(filters.onlyTaxedGst);
      const gstRows = completedOrders.filter((o) => {
        if (o.is_nc) return false;
        if (taxedOnly && Number(o.gst_amount ?? o.tax_amount ?? 0) <= 0) return false;
        return true;
      });

      let totalTaxable = 0;
      let totalCgst = 0;
      let totalSgst = 0;
      let totalGst = 0;
      let totalBill = 0;

      const rows = gstRows.map((o) => {
        const net = Number(o.total_amount || 0);
        const gstRate = Number(o.gst_rate ?? o.tax_rate ?? 0);
        const gstAmt = Number(o.gst_amount ?? o.tax_amount ?? 0);
        const gstMode = o.gst_mode || o.tax_mode || 'exclusive';
        const taxable = Number(o.taxable_amount ?? round2(net - gstAmt));
        const cgst = Number(o.cgst_amount ?? round2(gstAmt / 2));
        const sgst = Number(o.sgst_amount ?? round2(gstAmt - cgst));

        totalTaxable += taxable;
        totalCgst += cgst;
        totalSgst += sgst;
        totalGst += gstAmt;
        totalBill += net;

        return [
          o.order_date || getIstDateFromIso(o.created_at),
          `INV-${o.token_number || o.id}`,
          `${o.table_number === 'Parcel' ? 'Parcel' : `Table ${o.table_number}`} (${o.section || '-'})`,
          o.payment_method || 'Cash',
          `${gstRate}%`,
          gstMode === 'inclusive' ? 'Inclusive' : 'Exclusive',
          round2(taxable),
          round2(cgst),
          round2(sgst),
          round2(gstAmt),
          round2(net),
        ];
      });

      return {
        summaryCards: [
          { label: 'Taxable Turnover', value: `₹${round2(totalTaxable)}` },
          { label: 'CGST Total', value: `₹${round2(totalCgst)}` },
          { label: 'SGST Total', value: `₹${round2(totalSgst)}` },
          { label: 'Total GST Liability', value: `₹${round2(totalGst)} (Gross: ₹${round2(totalBill)})` },
        ],
        columns: ['Date', 'Invoice #', 'Type / Hall', 'Pay Mode', 'GST %', 'Tax Mode', 'Taxable Value (₹)', 'CGST (₹)', 'SGST (₹)', 'Total GST (₹)', 'Invoice Total (₹)'],
        rows,
      };
    }

    case 'discounted_bills': {
      const discOrders = completedOrders.filter((o) => Number(o.discount_amount || 0) > 0);
      const sumDisc = discOrders.reduce((s, o) => s + Number(o.discount_amount || 0), 0);
      const sumOrig = discOrders.reduce((s, o) => s + Number(o.subtotal || o.total_amount || 0), 0);

      return {
        summaryCards: [
          { label: 'Discounted Bills Count', value: discOrders.length },
          { label: 'Total Discount Given', value: `₹${round2(sumDisc)}` },
          { label: 'Effective Discount %', value: sumOrig > 0 ? `${round2((sumDisc / sumOrig) * 100)}%` : '0%' },
        ],
        columns: ['Date & Time', 'Token #', 'Table / Hall', 'Waiter', 'Subtotal (₹)', 'Discount', 'Discount Amt (₹)', 'Reason', 'Net Billed (₹)'],
        rows: discOrders.map((o) => [
          `${o.order_date || getIstDateFromIso(o.created_at)} ${o.completed_time || ''}`,
          `#${o.token_number}`,
          `${o.table_number === 'Parcel' ? 'Parcel' : `Table ${o.table_number}`} (${o.section || '-'})`,
          o.waiter_name || 'Counter',
          round2(o.subtotal || Number(o.total_amount || 0) + Number(o.discount_amount || 0)),
          o.discount_type === 'percent' ? `${o.discount_value}%` : `Flat ₹${o.discount_value}`,
          round2(o.discount_amount),
          o.discount_reason || 'Counter Discount',
          round2(o.total_amount),
        ]),
      };
    }

    case 'modified_reprints': {
      const flagged = orders.filter((o) => {
        if (!matchesCommonOrderFilters(o, filters)) return false;
        const repCount = Number(o.reprint_count || 0) + Number(o.kot_reprint_count || 0);
        const modCount = Array.isArray(o.modification_logs) ? o.modification_logs.length : 0;
        return repCount > 0 || modCount > 0;
      });
      const totalReprints = flagged.reduce(
        (s, o) => s + Number(o.reprint_count || 0) + Number(o.kot_reprint_count || 0),
        0
      );
      const totalMods = flagged.reduce(
        (s, o) => s + (Array.isArray(o.modification_logs) ? o.modification_logs.length : 0),
        0
      );

      return {
        summaryCards: [
          { label: 'Flagged Bills / Orders', value: flagged.length },
          { label: 'Total Duplicate Reprints', value: totalReprints },
          { label: 'Post-KOT Modifications', value: totalMods },
        ],
        columns: ['Date', 'Token #', 'Table / Hall', 'Status', 'Current Total (₹)', 'Bill Reprints', 'KOT Reprints', 'Modifications', 'Audit Trail Summary'],
        rows: flagged.map((o) => {
          const mods = Array.isArray(o.modification_logs) ? o.modification_logs : [];
          const reps = Array.isArray(o.reprint_logs) ? o.reprint_logs : [];
          const latestNote = [
            mods.length > 0 ? `Edited ${mods.length}x (last: ${mods[mods.length - 1].summary || `₹${mods[mods.length - 1].old_total}->₹${mods[mods.length - 1].new_total}`})` : '',
            reps.length > 0 ? `Reprinted ${reps.length}x` : '',
          ]
            .filter(Boolean)
            .join(' | ');
          return [
            o.order_date || getIstDateFromIso(o.created_at),
            o.token_number ? `#${o.token_number}` : '-',
            `${o.table_number === 'Parcel' ? 'Parcel' : `Table ${o.table_number}`} (${o.section || '-'})`,
            String(o.status || '').toUpperCase(),
            round2(o.total_amount),
            Number(o.reprint_count || 0),
            Number(o.kot_reprint_count || 0),
            mods.length,
            latestNote || 'Logged',
          ];
        }),
      };
    }

    case 'department_wise': {
      const deptMap = new Map();
      let grandAmt = 0;

      completedOrders.forEach((o) => {
        if (o.is_nc) return;
        (o.order_items || []).forEach((item) => {
          const prod = prodLookup.findProduct(item);
          const dept = item.department || prod?.department || 'General';
          if (filters.department && filters.department !== 'all' && dept !== filters.department) return;
          const prev = deptMap.get(dept) || {
            department: dept,
            dishes: new Map(),
            qty: 0,
            gross: 0,
          };
          const q = Number(item.quantity || 0);
          const s = Number(item.subtotal || 0);
          prev.qty += q;
          prev.gross += s;
          prev.dishes.set(item.product_name, (prev.dishes.get(item.product_name) || 0) + q);
          deptMap.set(dept, prev);
          grandAmt += s;
        });
      });

      const list = Array.from(deptMap.values()).sort((a, b) => b.gross - a.gross);
      return {
        summaryCards: [
          { label: 'Active Departments', value: list.length },
          { label: 'Top Department', value: list[0] ? `${list[0].department} (₹${round2(list[0].gross)})` : '—' },
          { label: 'Department Gross Total', value: `₹${round2(grandAmt)}` },
        ],
        columns: ['Department', 'Unique Dishes', 'Qty Sold', 'Gross Revenue (₹)', 'Share (%)', 'Top Selling Item'],
        rows: list.map((d) => {
          const topDish = Array.from(d.dishes.entries()).sort((a, b) => b[1] - a[1])[0];
          return [
            d.department,
            d.dishes.size,
            d.qty,
            round2(d.gross),
            grandAmt > 0 ? `${round2((d.gross / grandAmt) * 100)}%` : '0%',
            topDish ? `${topDish[0]} (×${topDish[1]})` : '—',
          ];
        }),
      };
    }

    case 'occupancy_analysis': {
      const tableMap = new Map();
      const dineInCompleted = completedOrders.filter((o) => o.table_number !== 'Parcel');
      let totalDurationMins = 0;
      let measuredSessions = 0;
      let totalPax = 0;

      dineInCompleted.forEach((o) => {
        const startMs = Date.parse(o.accepted_at || o.created_at);
        const endMs = Date.parse(o.completed_at || o.updated_at || '');
        let mins = 0;
        if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs) {
          mins = Math.round((endMs - startMs) / 60000);
          totalDurationMins += mins;
          measuredSessions += 1;
        }
        const pax = Number(o.pax || 2);
        totalPax += pax;
        const key = `${o.table_number}__${o.section || 'FAM'}`;
        const prev = tableMap.get(key) || {
          table: o.table_number,
          section: o.section || 'FAM',
          turns: 0,
          pax: 0,
          totalMins: 0,
          timedTurns: 0,
          revenue: 0,
          hours: new Map(),
        };
        prev.turns += 1;
        prev.pax += pax;
        if (mins > 0) {
          prev.totalMins += mins;
          prev.timedTurns += 1;
        }
        prev.revenue += o.is_nc ? 0 : Number(o.total_amount || 0);
        const h = getIstHourFromIso(o.created_at);
        prev.hours.set(h, (prev.hours.get(h) || 0) + 1);
        tableMap.set(key, prev);
      });

      const list = Array.from(tableMap.values()).sort((a, b) => b.revenue - a.revenue);
      const totalRev = list.reduce((s, t) => s + t.revenue, 0);

      return {
        summaryCards: [
          { label: 'Tables Occupied (Turns)', value: `${list.length} tables / ${dineInCompleted.length} turns` },
          { label: 'Avg Dining Duration', value: measuredSessions > 0 ? `${Math.round(totalDurationMins / measuredSessions)} mins` : 'Tracked on new bills' },
          { label: 'Estimated Covers (Pax)', value: totalPax },
          { label: 'Dine-In Avg / Turn', value: dineInCompleted.length > 0 ? `₹${round2(totalRev / dineInCompleted.length)}` : '₹0' },
        ],
        columns: ['Table #', 'Hall / Section', 'Turns (Orders)', 'Total Pax', 'Avg Duration (mins)', 'Peak Hour', 'Revenue (₹)', 'Avg / Turn (₹)'],
        rows: list.map((t) => {
          const topHr = Array.from(t.hours.entries()).sort((a, b) => b[1] - a[1])[0];
          const avgDur = t.timedTurns > 0 ? `${Math.round(t.totalMins / t.timedTurns)} min` : 'Quick Bill';
          return [
            `Table ${t.table}`,
            t.section,
            t.turns,
            t.pax,
            avgDur,
            topHr ? `${String(topHr[0]).padStart(2, '0')}:00` : '—',
            round2(t.revenue),
            t.turns > 0 ? round2(t.revenue / t.turns) : 0,
          ];
        }),
      };
    }

    default:
      return { summaryCards: [], columns: [], rows: [] };
  }
}

/**
 * Exports the currently selected report table directly to an Excel (.xlsx) workbook.
 */
export function exportSingleReportToExcel(reportTitle, columns, rows, restaurantName = 'Restaurant') {
  const aoa = [columns, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = columns.map((c) => ({ wch: Math.max(14, String(c).length + 4) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, String(reportTitle).slice(0, 31));
  const safeRest = String(restaurantName).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
  const safeTitle = String(reportTitle).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30);
  XLSX.writeFile(wb, `${safeRest}-${safeTitle}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

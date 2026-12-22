/**
 * Shared Billing, Discount, GST, Payment Mode & Fee calculation helpers.
 */

export const PAYMENT_MODES = ['Cash', 'UPI', 'Card', 'Split', 'No Charge (NC)'];

/**
 * Computes consistent bill subtotal, discount, taxable value, CGST/SGST, and final payable amount.
 */
export function computeBillTotals({
  subtotal = 0,
  containerCharge = 0,
  discountType = 'flat',
  discountValue = 0,
  paymentMethod = 'Cash',
  gstEnabled = false,
  gstRate = 5,
  gstMode = 'exclusive',
}) {
  const cleanSubtotal = Math.max(0, Number(subtotal) || 0);
  const isNc = paymentMethod === 'No Charge (NC)';

  if (isNc) {
    return {
      is_nc: true,
      nc_value: round2(cleanSubtotal),
      subtotal: round2(cleanSubtotal),
      container_charge: 0,
      discount_type: 'flat',
      discount_value: 0,
      discount_amount: 0,
      gst_rate: 0,
      gst_mode: gstMode,
      taxable_amount: 0,
      cgst_amount: 0,
      sgst_amount: 0,
      gst_amount: 0,
      total_amount: 0,
    };
  }

  const cleanContainer = Math.max(0, round2(Number(containerCharge) || 0));
  const rawDiscVal = Math.max(0, Number(discountValue) || 0);
  const discountAmount =
    discountType === 'percent'
      ? Math.min(cleanSubtotal, round2((cleanSubtotal * Math.min(100, rawDiscVal)) / 100))
      : Math.min(cleanSubtotal, round2(rawDiscVal));

  const discountedTotal = Math.max(0, round2(cleanSubtotal - discountAmount + cleanContainer));
  const activeGstRate = gstEnabled ? Math.max(0, Number(gstRate) || 0) : 0;

  let taxableAmount = discountedTotal;
  let gstAmount = 0;
  let grandTotal = discountedTotal;

  if (activeGstRate > 0) {
    if (gstMode === 'inclusive') {
      taxableAmount = round2(discountedTotal / (1 + activeGstRate / 100));
      gstAmount = round2(discountedTotal - taxableAmount);
      grandTotal = discountedTotal;
    } else {
      taxableAmount = discountedTotal;
      gstAmount = round2((discountedTotal * activeGstRate) / 100);
      grandTotal = round2(taxableAmount + gstAmount);
    }
  }

  const cgstAmount = round2(gstAmount / 2);
  const sgstAmount = round2(gstAmount - cgstAmount);

  return {
    is_nc: false,
    nc_value: 0,
    subtotal: round2(cleanSubtotal),
    container_charge: cleanContainer,
    discount_type: discountType,
    discount_value: rawDiscVal,
    discount_amount: discountAmount,
    gst_rate: activeGstRate,
    gst_mode: gstMode,
    taxable_amount: taxableAmount,
    cgst_amount: cgstAmount,
    sgst_amount: sgstAmount,
    gst_amount: gstAmount,
    total_amount: Math.round(grandTotal),
  };
}

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function formatSplitPaymentLabel(cashAmt, upiAmt, cardAmt) {
  const parts = [];
  const cash = round2(Number(cashAmt) || 0);
  const upi = round2(Number(upiAmt) || 0);
  const card = round2(Number(cardAmt) || 0);
  if (cash > 0) parts.push(`Cash: ${cash}`);
  if (upi > 0) parts.push(`UPI: ${upi}`);
  if (card > 0) parts.push(`Card: ${card}`);
  return `Split (${parts.join(', ')})`;
}

/**
 * Extracts normalized payment bucket amounts (cash, upi, card, online, nc) from any order record.
 */
export function parseOrderPaymentBuckets(order) {
  const method = String(order?.payment_method || 'Cash').trim();
  const total = Number(order?.total_amount || 0);

  if (order?.is_nc || method.toLowerCase().includes('no charge')) {
    return { cash: 0, upi: 0, card: 0, otherOnline: 0, nc: Number(order?.nc_value || order?.subtotal || total || 0) };
  }

  if (method.startsWith('Split')) {
    const cashMatch = method.match(/Cash:\s*([\d.]+)/i);
    const upiMatch = method.match(/UPI:\s*([\d.]+)/i);
    const cardMatch = method.match(/Card:\s*([\d.]+)/i);
    const onlineMatch = method.match(/Online:\s*([\d.]+)/i);
    const cash = cashMatch ? parseFloat(cashMatch[1]) : 0;
    const upi = (upiMatch ? parseFloat(upiMatch[1]) : 0) + (onlineMatch ? parseFloat(onlineMatch[1]) : 0);
    const card = cardMatch ? parseFloat(cardMatch[1]) : 0;
    return { cash, upi, card, otherOnline: 0, nc: 0 };
  }

  const lower = method.toLowerCase();
  if (lower === 'upi') return { cash: 0, upi: total, card: 0, otherOnline: 0, nc: 0 };
  if (lower === 'card') return { cash: 0, upi: 0, card: total, otherOnline: 0, nc: 0 };
  if (lower === 'online') return { cash: 0, upi: total, card: 0, otherOnline: 0, nc: 0 };
  return { cash: total, upi: 0, card: 0, otherOnline: 0, nc: 0 };
}

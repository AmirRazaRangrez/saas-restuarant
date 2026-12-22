import React from 'react';
import { computeBillTotals, PAYMENT_MODES } from './billingMath';

export default function CheckoutControls({
  subtotal,
  paymentMethod,
  setPaymentMethod,
  splitCashAmount,
  setSplitCashAmount,
  splitOnlineAmount,
  setSplitOnlineAmount,
  splitCardAmount,
  setSplitCardAmount,
  discountType,
  setDiscountType,
  discountValue,
  setDiscountValue,
  discountReason,
  setDiscountReason,
  ncReason,
  setNcReason,
  orderPax,
  setOrderPax,
  taxConfig,
  compact = false,
}) {
  const math = computeBillTotals({
    subtotal,
    discountType,
    discountValue,
    paymentMethod,
    gstEnabled: taxConfig?.gst_enabled,
    gstRate: taxConfig?.gst_rate,
    gstMode: taxConfig?.gst_mode,
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? '8px' : '10px' }}>
      {/* Live Payable Summary */}
      <div
        style={{
          background: 'var(--bg-input)',
          border: '1px solid var(--border)',
          borderRadius: '10px',
          padding: compact ? '8px 10px' : '10px 12px',
          fontSize: '0.8rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>Subtotal:</span>
          <strong>₹{math.subtotal}</strong>
        </div>
        {math.discount_amount > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#dc2626' }}>
            <span>Discount ({discountType === 'percent' ? `${discountValue}%` : 'Flat'}):</span>
            <strong>-₹{math.discount_amount}</strong>
          </div>
        )}
        {math.gst_amount > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0f766e' }}>
            <span>GST ({math.gst_rate}% {math.gst_mode}):</span>
            <strong>₹{math.gst_amount}</strong>
          </div>
        )}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            borderTop: '1px dashed var(--border)',
            marginTop: '4px',
            paddingTop: '4px',
            fontWeight: 800,
            fontSize: '0.95rem',
            color: math.is_nc ? '#dc2626' : 'var(--accent)',
          }}
        >
          <span>{math.is_nc ? 'No Charge (NC) Payable:' : 'Final Payable:'}</span>
          <span>₹{math.total_amount}</span>
        </div>
      </div>

      {/* Discount & Pax row */}
      <div style={{ display: 'grid', gridTemplateColumns: '68px 1fr 1fr 70px', gap: '6px', alignItems: 'center' }}>
        <select
          className="input-field"
          value={discountType}
          onChange={(e) => setDiscountType(e.target.value)}
          style={{ padding: '5px 6px', fontSize: '0.75rem' }}
          title="Discount Type"
        >
          <option value="flat">Disc ₹</option>
          <option value="percent">Disc %</option>
        </select>
        <input
          type="number"
          min="0"
          className="input-field"
          placeholder={discountType === 'percent' ? 'Disc %' : 'Disc ₹'}
          value={discountValue}
          onChange={(e) => setDiscountValue(e.target.value)}
          style={{ padding: '5px 8px', fontSize: '0.78rem' }}
        />
        <input
          type="text"
          className="input-field"
          placeholder="Disc Reason"
          value={discountReason}
          onChange={(e) => setDiscountReason(e.target.value)}
          style={{ padding: '5px 8px', fontSize: '0.78rem' }}
        />
        <input
          type="number"
          min="1"
          max="99"
          className="input-field"
          placeholder="Pax"
          value={orderPax}
          onChange={(e) => setOrderPax(e.target.value)}
          title="Guests / Pax Count (for Occupancy Analysis)"
          style={{ padding: '5px 6px', fontSize: '0.78rem' }}
        />
      </div>

      {/* Payment Mode Buttons */}
      <div>
        <div style={{ fontSize: '0.75rem', fontWeight: 700, marginBottom: '5px', color: 'var(--text-main)' }}>
          Payment Mode
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
          {PAYMENT_MODES.map((mode) => {
            const active = paymentMethod === mode;
            const isNcMode = mode === 'No Charge (NC)';
            return (
              <button
                key={mode}
                type="button"
                className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setPaymentMethod(mode);
                  if (mode === 'Split') {
                    setSplitCashAmount('');
                    setSplitOnlineAmount('');
                    setSplitCardAmount('');
                  }
                }}
                style={{
                  fontSize: '0.72rem',
                  padding: '6px 4px',
                  gridColumn: isNcMode ? 'span 2' : undefined,
                  borderColor: active && isNcMode ? '#dc2626' : undefined,
                  background: active && isNcMode ? '#dc2626' : undefined,
                  color: active && isNcMode ? '#ffffff' : undefined,
                }}
              >
                {mode}
              </button>
            );
          })}
        </div>
      </div>

      {/* Split Inputs (Cash + UPI + Card) */}
      {paymentMethod === 'Split' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
          <input
            type="number"
            className="input-field"
            style={{ padding: '6px', fontSize: '0.78rem' }}
            value={splitCashAmount}
            onChange={(e) => setSplitCashAmount(e.target.value)}
            placeholder="Cash ₹"
          />
          <input
            type="number"
            className="input-field"
            style={{ padding: '6px', fontSize: '0.78rem' }}
            value={splitOnlineAmount}
            onChange={(e) => setSplitOnlineAmount(e.target.value)}
            placeholder="UPI ₹"
          />
          <input
            type="number"
            className="input-field"
            style={{ padding: '6px', fontSize: '0.78rem' }}
            value={splitCardAmount}
            onChange={(e) => setSplitCardAmount(e.target.value)}
            placeholder="Card ₹"
          />
        </div>
      )}

      {/* No Charge (NC) Reason Input */}
      {paymentMethod === 'No Charge (NC)' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
            {['Owner Hospitality', 'Staff Meal', 'Guest Complaint', 'Menu Tasting'].map((preset) => (
              <button
                key={preset}
                type="button"
                className={`btn btn-xs ${ncReason === preset ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setNcReason(preset)}
                style={{ fontSize: '0.68rem', padding: '3px 7px' }}
              >
                {preset}
              </button>
            ))}
          </div>
          <input
            type="text"
            className="input-field"
            placeholder="NC Reason / Recipient"
            value={ncReason}
            onChange={(e) => setNcReason(e.target.value)}
            style={{ padding: '6px 8px', fontSize: '0.78rem' }}
          />
        </div>
      )}
    </div>
  );
}

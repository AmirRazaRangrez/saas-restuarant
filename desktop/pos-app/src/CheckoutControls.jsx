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
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? '8px' : '12px' }}>
      {/* Live Payable Summary */}
      <div
        className="tabular-nums"
        style={{
          background: 'var(--bg-app)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-sm)',
          padding: compact ? '8px 10px' : '10px 12px',
          fontSize: '0.82rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '3px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)' }}>
          <span>Subtotal</span>
          <strong style={{ color: 'var(--text-main)' }}>₹{math.subtotal}</strong>
        </div>
        {math.discount_amount > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--danger)' }}>
            <span>Discount ({discountType === 'percent' ? `${discountValue}%` : 'Flat'})</span>
            <strong>-₹{math.discount_amount}</strong>
          </div>
        )}
        {math.gst_amount > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--accent)' }}>
            <span>GST ({math.gst_rate}% {math.gst_mode})</span>
            <strong>₹{math.gst_amount}</strong>
          </div>
        )}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            borderTop: '1px solid var(--border)',
            marginTop: '4px',
            paddingTop: '6px',
            fontWeight: 700,
            fontSize: '0.96rem',
            color: math.is_nc ? 'var(--danger)' : 'var(--text-main)',
          }}
        >
          <span>{math.is_nc ? 'No Charge (NC) Payable' : 'Net Payable'}</span>
          <span>₹{math.total_amount}</span>
        </div>
      </div>

      {/* Discount & Covers (Pax) Controls */}
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 92px 1fr 68px', gap: '6px', alignItems: 'center' }}>
        <div className="segmented-group" title="Discount Type">
          <button
            type="button"
            className={`segmented-btn ${discountType === 'flat' ? 'active' : ''}`}
            onClick={() => setDiscountType('flat')}
          >
            ₹
          </button>
          <button
            type="button"
            className={`segmented-btn ${discountType === 'percent' ? 'active' : ''}`}
            onClick={() => setDiscountType('percent')}
          >
            %
          </button>
        </div>

        <input
          type="number"
          min="0"
          className="input-field tabular-nums"
          placeholder={discountType === 'percent' ? 'Disc %' : 'Disc ₹'}
          value={discountValue}
          onChange={(e) => setDiscountValue(e.target.value)}
          style={{ padding: '6px 8px', fontSize: '0.8rem' }}
        />

        <input
          type="text"
          className="input-field"
          placeholder="Discount note"
          value={discountReason}
          onChange={(e) => setDiscountReason(e.target.value)}
          style={{ padding: '6px 8px', fontSize: '0.8rem' }}
        />

        <input
          type="number"
          min="1"
          max="99"
          className="input-field tabular-nums"
          placeholder="Pax"
          value={orderPax}
          onChange={(e) => setOrderPax(e.target.value)}
          title="Guests / Pax Count"
          style={{ padding: '6px 8px', fontSize: '0.8rem' }}
        />
      </div>

      {/* Payment Mode Selection */}
      <div>
        <div style={{ fontSize: '0.76rem', fontWeight: 600, marginBottom: '6px', color: 'var(--text-muted)' }}>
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
                className={`btn btn-sm ${active ? (isNcMode ? 'btn-danger' : 'btn-primary') : 'btn-secondary'}`}
                onClick={() => {
                  setPaymentMethod(mode);
                  if (mode === 'Split') {
                    setSplitCashAmount('');
                    setSplitOnlineAmount('');
                    setSplitCardAmount('');
                  }
                }}
                style={{
                  fontSize: '0.74rem',
                  padding: '6px 6px',
                  gridColumn: isNcMode ? 'span 2' : undefined,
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
            className="input-field tabular-nums"
            style={{ padding: '6px 8px', fontSize: '0.8rem' }}
            value={splitCashAmount}
            onChange={(e) => setSplitCashAmount(e.target.value)}
            placeholder="Cash ₹"
          />
          <input
            type="number"
            className="input-field tabular-nums"
            style={{ padding: '6px 8px', fontSize: '0.8rem' }}
            value={splitOnlineAmount}
            onChange={(e) => setSplitOnlineAmount(e.target.value)}
            placeholder="UPI ₹"
          />
          <input
            type="number"
            className="input-field tabular-nums"
            style={{ padding: '6px 8px', fontSize: '0.8rem' }}
            value={splitCardAmount}
            onChange={(e) => setSplitCardAmount(e.target.value)}
            placeholder="Card ₹"
          />
        </div>
      )}

      {/* No Charge (NC) Reason Presets */}
      {paymentMethod === 'No Charge (NC)' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
            {['Owner Hospitality', 'Staff Meal', 'Guest Complaint', 'Menu Tasting'].map((preset) => (
              <button
                key={preset}
                type="button"
                className={`btn btn-xs ${ncReason === preset ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setNcReason(preset)}
              >
                {preset}
              </button>
            ))}
          </div>
          <input
            type="text"
            className="input-field"
            placeholder="NC recipient / reason"
            value={ncReason}
            onChange={(e) => setNcReason(e.target.value)}
            style={{ padding: '6px 8px', fontSize: '0.8rem' }}
          />
        </div>
      )}
    </div>
  );
}

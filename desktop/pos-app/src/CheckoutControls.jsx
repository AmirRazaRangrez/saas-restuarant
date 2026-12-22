import React, { useEffect, useState } from 'react';
import { computeBillTotals, PAYMENT_MODES } from './billingMath';
import CustomerLookupFields from './CustomerLookupFields';

export default function CheckoutControls({
  subtotal,
  containerCharge = '',
  setContainerCharge,
  isParcelOrTakeaway = false,
  customerPhone = '',
  setCustomerPhone,
  customerName = '',
  setCustomerName,
  customers = [],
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
  const [cashTendered, setCashTendered] = useState('');

  const math = computeBillTotals({
    subtotal,
    containerCharge: isParcelOrTakeaway ? Number(containerCharge || 0) : 0,
    discountType,
    discountValue,
    paymentMethod,
    gstEnabled: taxConfig?.gst_enabled,
    gstRate: taxConfig?.gst_rate,
    gstMode: taxConfig?.gst_mode,
  });

  useEffect(() => {
    setCashTendered('');
  }, [subtotal, paymentMethod]);

  const parsedTender = cashTendered !== '' ? parseFloat(cashTendered) : null;
  const changeReturn =
    parsedTender !== null && !Number.isNaN(parsedTender)
      ? Math.round((parsedTender - math.total_amount) * 100) / 100
      : null;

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
        {math.container_charge > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0f172a' }}>
            <span>Container Charge</span>
            <strong>+₹{math.container_charge}</strong>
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
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 88px 1fr 64px', gap: '6px', alignItems: 'center' }}>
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

      {/* Container Charge (Parcel / Takeaway) */}
      {isParcelOrTakeaway && typeof setContainerCharge === 'function' && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', background: '#f8fafc', padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-main)' }}>
            Container / Packing Charge (₹)
          </span>
          <input
            type="number"
            min="0"
            step="1"
            className="input-field tabular-nums"
            placeholder="0"
            value={containerCharge}
            onChange={(e) => setContainerCharge(e.target.value)}
            style={{ width: '92px', padding: '5px 8px', fontSize: '0.82rem', textAlign: 'right' }}
          />
        </div>
      )}

      {/* Optional Returning Customer Lookup (Name & Mobile) */}
      {typeof setCustomerPhone === 'function' && typeof setCustomerName === 'function' && (
        <CustomerLookupFields
          compact={compact}
          customers={customers}
          customerPhone={customerPhone}
          setCustomerPhone={setCustomerPhone}
          customerName={customerName}
          setCustomerName={setCustomerName}
        />
      )}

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

      {/* Cash Tendered & Quick Change Return Calculator */}
      {paymentMethod === 'Cash' && !math.is_nc && math.total_amount > 0 && (
        <div
          className="tabular-nums"
          style={{
            background: 'var(--bg-app)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-sm)',
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--text-muted)' }}>Cash Received</span>
            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
              {[
                { label: 'Exact', val: String(math.total_amount) },
                { label: '₹100', val: '100' },
                { label: '₹200', val: '200' },
                { label: '₹500', val: '500' },
                { label: '₹2000', val: '2000' },
              ].map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  className={`btn btn-xs ${cashTendered === chip.val ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setCashTendered(chip.val)}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <input
              type="number"
              min="0"
              className="input-field tabular-nums"
              placeholder="Enter cash given ₹"
              value={cashTendered}
              onChange={(e) => setCashTendered(e.target.value)}
              style={{ flex: 1, padding: '5px 8px', fontSize: '0.8rem' }}
            />
            {changeReturn !== null && (
              <span
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  padding: '5px 10px',
                  borderRadius: '6px',
                  background: changeReturn >= 0 ? 'var(--accent-light)' : 'var(--danger-light)',
                  color: changeReturn >= 0 ? 'var(--accent)' : 'var(--danger)',
                  whiteSpace: 'nowrap',
                }}
              >
                {changeReturn >= 0 ? `Return ₹${changeReturn}` : `Short ₹${Math.abs(changeReturn)}`}
              </span>
            )}
          </div>
        </div>
      )}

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

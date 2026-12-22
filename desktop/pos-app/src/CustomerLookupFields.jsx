import React, { useMemo, useState } from 'react';

/**
 * Reusable optional Customer Mobile + Name fields with keyboard-navigable
 * (ArrowUp / ArrowDown / Enter) & mouse-clickable returning customer autocomplete.
 */
export default function CustomerLookupFields({
  customers = [],
  customerPhone = '',
  setCustomerPhone,
  customerName = '',
  setCustomerName,
  compact = false,
}) {
  const [focusedField, setFocusedField] = useState(null); // 'phone' | 'name' | null
  const [highlightIdx, setHighlightIdx] = useState(0);

  const matches = useMemo(() => {
    const qPhone = String(customerPhone || '').trim().toLowerCase();
    const qName = String(customerName || '').trim().toLowerCase();
    const activeQ = focusedField === 'phone' ? qPhone : focusedField === 'name' ? qName : '';
    if (!focusedField || !activeQ) return [];

    return (customers || [])
      .filter((c) => {
        const cPhone = String(c.phone || '').toLowerCase();
        const cName = String(c.name || '').toLowerCase();
        if (focusedField === 'phone') return cPhone.includes(qPhone) || cName.includes(qPhone);
        return cName.includes(qName) || cPhone.includes(qName);
      })
      .slice(0, 6);
  }, [customers, customerPhone, customerName, focusedField]);

  const selectCustomer = (cust) => {
    if (!cust) return;
    setCustomerPhone(cust.phone || '');
    setCustomerName(cust.name || '');
    setFocusedField(null);
    setHighlightIdx(0);
  };

  const handleKeyDown = (e) => {
    if (matches.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((prev) => (prev + 1) % matches.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((prev) => (prev - 1 + matches.length) % matches.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      selectCustomer(matches[highlightIdx] || matches[0]);
    } else if (e.key === 'Escape') {
      setFocusedField(null);
    }
  };

  return (
    <div style={{ position: 'relative' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
        <div>
          {!compact && <label className="form-label" style={{ fontSize: '0.72rem' }}>Customer Mobile (Optional)</label>}
          <input
            type="tel"
            className="input-field tabular-nums"
            placeholder={compact ? 'Cust Mobile (Opt.)' : 'Customer mobile...'}
            value={customerPhone}
            onFocus={() => {
              setFocusedField('phone');
              setHighlightIdx(0);
            }}
            onBlur={() => setTimeout(() => setFocusedField(null), 150)}
            onChange={(e) => {
              setCustomerPhone(e.target.value);
              setFocusedField('phone');
              setHighlightIdx(0);
            }}
            onKeyDown={handleKeyDown}
            style={{ padding: compact ? '6px 8px' : '7px 10px', fontSize: '0.8rem' }}
          />
        </div>
        <div>
          {!compact && <label className="form-label" style={{ fontSize: '0.72rem' }}>Customer Name (Optional)</label>}
          <input
            type="text"
            className="input-field"
            placeholder={compact ? 'Cust Name (Opt.)' : 'Customer name...'}
            value={customerName}
            onFocus={() => {
              setFocusedField('name');
              setHighlightIdx(0);
            }}
            onBlur={() => setTimeout(() => setFocusedField(null), 150)}
            onChange={(e) => {
              setCustomerName(e.target.value);
              setFocusedField('name');
              setHighlightIdx(0);
            }}
            onKeyDown={handleKeyDown}
            style={{ padding: compact ? '6px 8px' : '7px 10px', fontSize: '0.8rem' }}
          />
        </div>
      </div>

      {focusedField && matches.length > 0 && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: '100%',
            marginTop: '4px',
            background: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: '8px',
            boxShadow: '0 10px 25px rgba(15, 23, 42, 0.16)',
            zIndex: 1400,
            maxHeight: '175px',
            overflowY: 'auto',
          }}
        >
          {matches.map((c, idx) => {
            const active = idx === highlightIdx;
            return (
              <div
                key={c.id || `${c.phone}-${c.name}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectCustomer(c);
                }}
                onMouseEnter={() => setHighlightIdx(idx)}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '7px 10px',
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  background: active ? '#f0fdfa' : '#ffffff',
                  borderBottom: idx < matches.length - 1 ? '1px solid #f1f5f9' : 'none',
                  color: active ? '#0f766e' : 'var(--text-main)',
                  fontWeight: active ? 600 : 500,
                }}
              >
                <span>{c.name || 'Guest'}</span>
                <span className="tabular-nums" style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                  {c.phone || '—'} {(c.visit_count || c.visits || 0) > 1 ? `· ${c.visit_count || c.visits}×` : ''}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

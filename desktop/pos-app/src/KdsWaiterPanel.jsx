import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  Copy,
  ExternalLink,
  Flame,
  Maximize2,
  Minimize2,
  Printer,
  RefreshCw,
  Smartphone,
  Users,
  Check,
  X,
} from 'lucide-react';

function getElapsedMins(iso) {
  if (!iso) return 0;
  const ms = Date.now() - Date.parse(iso);
  if (Number.isNaN(ms) || ms < 0) return 0;
  return Math.floor(ms / 60000);
}

export default function KdsWaiterPanel({
  isPlan2 = false,
  posContext = null,
  waiterList = [],
  ongoingOrders = [],
  pendingOrders = [],
  onlineStatus = true,
  onSyncWaiterCatalog,
  onApproveWaiterOrder,
  onUpdateKdsStatus,
  onReprintKOT,
  onOpenSettings,
}) {
  const [kdsFilter, setKdsFilter] = useState('active');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const serverBase = (posContext?.serverUrl || 'https://resto.dominal.in').replace(/\/+$/, '');
  const restaurantCode = posContext?.restaurantCode || 'REST-DEMO';
  const waiterUrl = `${serverBase}/waiter?code=${encodeURIComponent(restaurantCode)}`;

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(waiterUrl, {
      margin: 1,
      width: 112,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [waiterUrl]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // Ignored if fullscreen disallowed
    }
  };

  const copyWaiterLink = async () => {
    try {
      await navigator.clipboard.writeText(waiterUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const activeKitchenTickets = useMemo(() => {
    const todayStr = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
    const pendingList = (pendingOrders || []).map((o) => ({
      ...o,
      _stage: 'waiter_pending',
    }));
    const acceptedList = (ongoingOrders || [])
      .filter((o) => o.status === 'accepted' && (!o.order_date || o.order_date === todayStr))
      .map((o) => ({
        ...o,
        _stage: o.kds_status || 'pending',
      }));
    return [...pendingList, ...acceptedList].sort((a, b) =>
      String(a.created_at || '').localeCompare(String(b.created_at || ''))
    );
  }, [ongoingOrders, pendingOrders]);

  const filteredTickets = useMemo(() => {
    if (kdsFilter === 'waiter_pending') return activeKitchenTickets.filter((t) => t._stage === 'waiter_pending');
    if (kdsFilter === 'preparing') return activeKitchenTickets.filter((t) => t._stage === 'preparing');
    if (kdsFilter === 'ready') return activeKitchenTickets.filter((t) => t._stage === 'ready');
    if (kdsFilter === 'served') return activeKitchenTickets.filter((t) => t._stage === 'served');
    return activeKitchenTickets.filter((t) => t._stage !== 'served');
  }, [activeKitchenTickets, kdsFilter]);

  return (
    <div className="report-detail-shell">
      {/* Plan + Waiter Relay Header Strip */}
      <div
        style={{
          background: 'var(--bg-panel)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-md)',
          padding: '16px 18px',
          display: 'grid',
          gridTemplateColumns: '1.45fr 1fr',
          gap: '18px',
          alignItems: 'center',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '10px' }}>
            <ChefHat size={20} style={{ color: 'var(--primary)' }} />
            <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700 }}>
              Kitchen Display &amp; Waiter Relay
            </h2>
            <span className={`badge ${isPlan2 ? 'badge-green' : 'badge-yellow'}`}>
              {isPlan2 ? 'Plan 2 · Active' : 'Plan 1 · Local POS Only'}
            </span>
          </div>

          {!isPlan2 ? (
            <div
              style={{
                background: 'var(--warning-light)',
                border: '1px solid rgba(217, 119, 6, 0.25)',
                borderRadius: 'var(--radius-sm)',
                padding: '10px 12px',
                fontSize: '0.82rem',
                color: '#92400e',
                lineHeight: 1.5,
              }}
            >
              Waiter mobile sync requires <strong>Plan 2 (POS + Waiter + KDS)</strong> in Dominal SaaS Admin. Counter KOT display below continues to operate locally.
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
              {qrDataUrl && (
                <div
                  style={{
                    background: '#ffffff',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '6px',
                    flexShrink: 0,
                    textAlign: 'center',
                  }}
                >
                  <img
                    src={qrDataUrl}
                    alt="Scan to open Waiter App"
                    style={{ width: '88px', height: '88px', display: 'block' }}
                  />
                  <div style={{ fontSize: '0.65rem', fontWeight: 600, color: 'var(--text-muted)', marginTop: '3px' }}>
                    Scan on Waiter Phone
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                  Waiter PWA URL · Code <span style={{ color: 'var(--text-main)' }}>{restaurantCode}</span> ·{' '}
                  <strong style={{ color: onlineStatus ? '#0f766e' : '#d97706' }}>
                    {onlineStatus ? 'Connected' : 'Offline'}
                  </strong>
                </div>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    readOnly
                    className="input-field"
                    value={waiterUrl}
                    style={{ flex: 1, minWidth: '160px', fontFamily: 'var(--font-mono)', fontSize: '0.76rem', padding: '7px 10px' }}
                  />
                  <button type="button" className="btn btn-secondary btn-sm" onClick={copyWaiterLink}>
                    {copiedUrl ? <Check size={14} color="#0f766e" /> : <Copy size={14} />}
                    {copiedUrl ? 'Copied' : 'Copy'}
                  </button>
                  <a
                    href={waiterUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-primary btn-sm"
                    style={{ textDecoration: 'none' }}
                  >
                    <ExternalLink size={14} /> Open App
                  </a>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={onSyncWaiterCatalog}>
                    <RefreshCw size={14} /> Sync Menu
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Registered Waiters Box */}
        <div
          style={{
            background: 'var(--bg-app)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-md)',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '8px',
            height: '100%',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 600, fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Smartphone size={14} style={{ color: 'var(--text-muted)' }} /> Registered Waiters ({waiterList.length})
            </span>
            <button type="button" className="btn btn-secondary btn-xs" onClick={onOpenSettings}>
              Manage Waiters
            </button>
          </div>
          {waiterList.length === 0 ? (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              No waiters configured. Add captain logins and PINs under App Settings.
            </div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', maxHeight: '78px', overflowY: 'auto' }}>
              {waiterList.map((w) => (
                <span
                  key={w.id}
                  className="tabular-nums"
                  style={{
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    padding: '4px 9px',
                    borderRadius: '6px',
                    background: '#ffffff',
                    border: '1px solid var(--border)',
                  }}
                >
                  <Users size={11} style={{ verticalAlign: 'middle', marginRight: '4px', color: 'var(--text-muted)' }} />
                  {w.name} · PIN {w.passkey || '1234'}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Segmented Queue Tabs + Fullscreen Kitchen Toggle */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div className="segmented-group">
          {[
            { id: 'active', label: `Active (${activeKitchenTickets.filter((t) => t._stage !== 'served').length})` },
            { id: 'waiter_pending', label: `Waiter Pending (${activeKitchenTickets.filter((t) => t._stage === 'waiter_pending').length})` },
            { id: 'preparing', label: `Preparing (${activeKitchenTickets.filter((t) => t._stage === 'preparing').length})` },
            { id: 'ready', label: `Ready (${activeKitchenTickets.filter((t) => t._stage === 'ready').length})` },
            { id: 'served', label: `Served (${activeKitchenTickets.filter((t) => t._stage === 'served').length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`segmented-btn tabular-nums ${kdsFilter === tab.id ? 'active' : ''}`}
              onClick={() => setKdsFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button type="button" className="btn btn-secondary btn-sm" onClick={toggleFullscreen}>
          {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen KDS'}
        </button>
      </div>

      {/* Live KDS Tickets Grid */}
      {filteredTickets.length === 0 ? (
        <div
          style={{
            background: 'var(--bg-panel)',
            border: '1px dashed var(--border)',
            borderRadius: 'var(--radius-md)',
            padding: '48px 20px',
            textAlign: 'center',
            color: 'var(--text-muted)',
          }}
        >
          <ChefHat size={32} style={{ opacity: 0.35, marginBottom: '8px' }} />
          <div style={{ fontWeight: 600, fontSize: '0.96rem', color: 'var(--text-main)' }}>
            No Kitchen Tickets in Queue
          </div>
          <div style={{ fontSize: '0.82rem', marginTop: '4px' }}>
            New table KOTs, parcel orders, and Plan 2 waiter submissions appear here automatically.
          </div>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
            gap: '12px',
          }}
        >
          {filteredTickets.map((ticket) => {
            const mins = getElapsedMins(ticket.accepted_at || ticket.created_at);
            const stage = ticket._stage;
            const stageBadgeClass =
              stage === 'ready'
                ? 'badge-green'
                : stage === 'waiter_pending'
                ? 'badge-yellow'
                : stage === 'preparing'
                ? 'badge-blue'
                : 'badge-red';
            const stageLabel =
              stage === 'waiter_pending'
                ? 'Waiter Pending'
                : stage === 'preparing'
                ? 'Preparing'
                : stage === 'ready'
                ? 'Ready'
                : stage === 'served'
                ? 'Served'
                : 'New KOT';

            return (
              <div
                key={ticket.id}
                style={{
                  background: 'var(--bg-panel)',
                  border: stage === 'ready' ? '1.5px solid #0f766e' : '1px solid var(--border)',
                  borderRadius: 'var(--radius-md)',
                  padding: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '10px',
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
                    <div>
                      <div className="tabular-nums" style={{ fontWeight: 700, fontSize: '1rem' }}>
                        {ticket.token_number ? `Token #${ticket.token_number}` : 'Waiter Request'}
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                        {ticket.table_number === 'Parcel' ? 'Parcel' : `Table ${ticket.table_number}`} ({ticket.section || '-'}) · {ticket.waiter_name || 'Counter'}
                      </div>
                    </div>
                    <span className={`badge tabular-nums ${mins >= 15 ? 'badge-red' : ''}`} style={mins < 15 ? { background: 'var(--bg-input)', color: 'var(--text-main)' } : undefined}>
                      <Clock size={11} style={{ marginRight: '4px' }} /> {mins}m
                    </span>
                  </div>

                  <div style={{ marginBottom: '10px' }}>
                    <span className={`badge ${stageBadgeClass}`}>{stageLabel}</span>
                  </div>

                  <div style={{ borderTop: '1px solid var(--border)', paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    {(ticket.order_items || []).map((item, idx) => (
                      <div key={idx} className="tabular-nums" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem' }}>
                        <span style={{ fontWeight: 500 }}>
                          {item.product_name} {item.variant ? `(${item.variant})` : ''}
                        </span>
                        <span style={{ fontWeight: 700 }}>×{item.quantity}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '6px', borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
                  {stage === 'waiter_pending' ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-success btn-sm"
                        style={{ flex: 1 }}
                        onClick={() => onApproveWaiterOrder(ticket, 'accepted')}
                      >
                        <Check size={14} /> Accept KOT
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => onApproveWaiterOrder(ticket, 'rejected')}
                        title="Reject Order"
                      >
                        <X size={14} />
                      </button>
                    </>
                  ) : (
                    <>
                      {stage !== 'preparing' && stage !== 'ready' && stage !== 'served' && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          style={{ flex: 1 }}
                          onClick={() => onUpdateKdsStatus(ticket.id, 'preparing')}
                        >
                          <Flame size={14} /> Start Preparing
                        </button>
                      )}
                      {stage === 'preparing' && (
                        <button
                          type="button"
                          className="btn btn-success btn-sm"
                          style={{ flex: 1 }}
                          onClick={() => onUpdateKdsStatus(ticket.id, 'ready')}
                        >
                          <CheckCircle2 size={14} /> Mark Ready
                        </button>
                      )}
                      {stage === 'ready' && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{ flex: 1 }}
                          onClick={() => onUpdateKdsStatus(ticket.id, 'served')}
                        >
                          Bump Order
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onReprintKOT(ticket)}
                        title="Reprint KOT"
                      >
                        <Printer size={14} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

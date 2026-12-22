import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  Copy,
  ExternalLink,
  Flame,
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

  const serverBase = (posContext?.serverUrl || 'https://resto.dominal.in').replace(/\/+$/, '');
  const restaurantCode = posContext?.restaurantCode || 'REST-DEMO';
  const waiterUrl = `${serverBase}/waiter?code=${encodeURIComponent(restaurantCode)}`;

  const copyWaiterLink = async () => {
    try {
      await navigator.clipboard.writeText(waiterUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Fallback ignored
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
    if (kdsFilter === 'waiter_pending') {
      return activeKitchenTickets.filter((t) => t._stage === 'waiter_pending');
    }
    if (kdsFilter === 'preparing') {
      return activeKitchenTickets.filter((t) => t._stage === 'preparing');
    }
    if (kdsFilter === 'ready') {
      return activeKitchenTickets.filter((t) => t._stage === 'ready');
    }
    if (kdsFilter === 'served') {
      return activeKitchenTickets.filter((t) => t._stage === 'served');
    }
    return activeKitchenTickets.filter((t) => t._stage !== 'served');
  }, [activeKitchenTickets, kdsFilter]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Top Plan + Waiter Relay Setup Strip */}
      <div
        style={{
          background: 'var(--bg-panel)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
          padding: '16px 20px',
          display: 'grid',
          gridTemplateColumns: '1.35fr 1fr',
          gap: '16px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '8px' }}>
            <ChefHat size={22} color="var(--accent)" />
            <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>
              Kitchen Display (KDS) &amp; Waiter Panel
            </h2>
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: '999px',
                background: isPlan2 ? 'rgba(15, 118, 110, 0.14)' : 'rgba(239, 68, 68, 0.14)',
                color: isPlan2 ? '#0f766e' : '#b91c1c',
                border: `1px solid ${isPlan2 ? 'rgba(15,118,110,0.3)' : 'rgba(239,68,68,0.3)'}`,
              }}
            >
              {isPlan2 ? 'Plan 2 Active · POS + Waiter + KDS' : 'Plan 1 Active · Local POS Only'}
            </span>
          </div>

          {!isPlan2 ? (
            <div
              style={{
                background: '#fef3c7',
                border: '1px solid #f59e0b',
                borderRadius: '10px',
                padding: '10px 14px',
                fontSize: '0.82rem',
                color: '#78350f',
                lineHeight: 1.5,
              }}
            >
              <strong>Mobile Waiter Cloud Relay is disabled on Plan 1.</strong> Switch this restaurant&apos;s plan to{' '}
              <strong>Plan 2 · POS + Waiter + KDS</strong> in <strong>Dominal SaaS Admin</strong> (then restart POS) to enable live phone ordering from Waiters. Meanwhile, your live Counter Kitchen Display (KDS) tickets below still work offline on this PC!
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                <strong>Waiter Mobile / PWA Link:</strong> Open this URL on any phone/tablet browser or Add to Home Screen:
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  readOnly
                  className="input-field"
                  value={waiterUrl}
                  style={{ flex: 1, fontFamily: 'monospace', fontSize: '0.8rem', padding: '7px 10px' }}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={copyWaiterLink}
                  style={{ display: 'flex', alignItems: 'center', gap: '5px' }}
                >
                  {copiedUrl ? <Check size={14} color="#16a34a" /> : <Copy size={14} />}
                  {copiedUrl ? 'Copied' : 'Copy Link'}
                </button>
                <a
                  href={waiterUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-primary btn-sm"
                  style={{ display: 'flex', alignItems: 'center', gap: '5px', textDecoration: 'none' }}
                >
                  <ExternalLink size={14} /> Open Waiter App
                </a>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onSyncWaiterCatalog}
                  style={{ display: 'flex', alignItems: 'center', gap: '5px' }}
                  title="Push current menu, tables and waiter PINs to the Waiter Relay"
                >
                  <RefreshCw size={14} /> Sync Menu &amp; PINs
                </button>
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Relay status: <strong style={{ color: onlineStatus ? '#15803d' : '#b45309' }}>{onlineStatus ? 'Connected Live' : 'Offline Mode'}</strong> · Test steps: (1) Open Waiter Link above (2) Enter Restaurant ID <code>{restaurantCode}</code> + Waiter PIN (3) Send Table Order (4) Approve / Prepare / Ready below!
              </div>
            </div>
          )}
        </div>

        {/* Registered Waiters & Quick Test Credentials Box */}
        <div
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border)',
            borderRadius: '12px',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 700, fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Smartphone size={15} color="var(--accent)" /> Waiter Credentials ({waiterList.length})
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={onOpenSettings}
              style={{ fontSize: '0.72rem', padding: '4px 9px' }}
            >
              Manage in App Settings
            </button>
          </div>
          {waiterList.length === 0 ? (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              No waiters added yet. Add waiters &amp; PINs in App Settings, or log in using the Counter Staff PIN.
            </div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', maxHeight: '74px', overflowY: 'auto' }}>
              {waiterList.map((w) => (
                <span
                  key={w.id}
                  style={{
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    padding: '4px 8px',
                    borderRadius: '8px',
                    background: 'var(--bg-panel)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <Users size={11} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                  {w.name} · PIN: <strong>{w.passkey || '1234'}</strong>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* KDS Queue Filter Pills */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        {[
          { id: 'active', label: `All Active Kitchen (${activeKitchenTickets.filter((t) => t._stage !== 'served').length})` },
          { id: 'waiter_pending', label: `Waiter Pending (${activeKitchenTickets.filter((t) => t._stage === 'waiter_pending').length})` },
          { id: 'preparing', label: `Preparing (${activeKitchenTickets.filter((t) => t._stage === 'preparing').length})` },
          { id: 'ready', label: `Ready to Serve (${activeKitchenTickets.filter((t) => t._stage === 'ready').length})` },
          { id: 'served', label: `Served / Bumped (${activeKitchenTickets.filter((t) => t._stage === 'served').length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`btn btn-sm ${kdsFilter === tab.id ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setKdsFilter(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Live KDS Tickets Grid */}
      {filteredTickets.length === 0 ? (
        <div
          style={{
            background: 'var(--bg-panel)',
            border: '1px dashed var(--border)',
            borderRadius: 'var(--radius-lg)',
            padding: '48px 20px',
            textAlign: 'center',
            color: 'var(--text-muted)',
          }}
        >
          <ChefHat size={36} style={{ opacity: 0.45, marginBottom: '10px' }} />
          <div style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--text-main)' }}>
            Kitchen Queue is Clear
          </div>
          <div style={{ fontSize: '0.84rem', marginTop: '4px' }}>
            Create an order on any table/parcel (Add Table / Add &amp; Print KOT) or send one from the Waiter PWA to see live KDS tickets here.
          </div>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
            gap: '14px',
          }}
        >
          {filteredTickets.map((ticket) => {
            const mins = getElapsedMins(ticket.accepted_at || ticket.created_at);
            const stage = ticket._stage;
            const badgeStyle =
              stage === 'waiter_pending'
                ? { bg: '#fef3c7', color: '#92400e', label: 'Waiter Approval Pending' }
                : stage === 'preparing'
                ? { bg: '#dbeafe', color: '#1d4ed8', label: 'Cooking / Preparing' }
                : stage === 'ready'
                ? { bg: '#dcfce7', color: '#15803d', label: 'Ready to Serve' }
                : stage === 'served'
                ? { bg: '#f1f5f9', color: '#475569', label: 'Served (Bumped)' }
                : { bg: '#fee2e2', color: '#b91c1c', label: 'New KOT' };

            return (
              <div
                key={ticket.id}
                style={{
                  background: 'var(--bg-panel)',
                  border: stage === 'ready' ? '2px solid #22c55e' : stage === 'waiter_pending' ? '2px solid #f59e0b' : '1px solid var(--border)',
                  borderRadius: '14px',
                  padding: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '12px',
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <div>
                      <span style={{ fontWeight: 800, fontSize: '1.05rem' }}>
                        {ticket.token_number ? `Token #${ticket.token_number}` : 'Waiter Request'}
                      </span>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                        {ticket.table_number === 'Parcel' ? '🛍️ Parcel' : `🍽️ Table ${ticket.table_number}`} ({ticket.section || '-'}) · {ticket.waiter_name || 'Counter'}
                      </div>
                    </div>
                    <span
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '0.74rem',
                        fontWeight: 800,
                        padding: '3px 8px',
                        borderRadius: '999px',
                        background: mins >= 15 ? '#fee2e2' : 'var(--bg-input)',
                        color: mins >= 15 ? '#b91c1c' : 'var(--text-main)',
                      }}
                    >
                      <Clock size={12} /> {mins}m
                    </span>
                  </div>

                  <div style={{ marginBottom: '10px' }}>
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        padding: '3px 8px',
                        borderRadius: '6px',
                        background: badgeStyle.bg,
                        color: badgeStyle.color,
                      }}
                    >
                      {badgeStyle.label}
                    </span>
                  </div>

                  <div style={{ borderTop: '1px dashed var(--border)', paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    {(ticket.order_items || []).map((item, idx) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem' }}>
                        <span style={{ fontWeight: 600 }}>
                          {item.product_name} {item.variant ? `(${item.variant})` : ''}
                        </span>
                        <span style={{ fontWeight: 800, color: 'var(--accent)' }}>×{item.quantity}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
                  {stage === 'waiter_pending' ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ flex: 1, background: '#16a34a', color: '#fff', border: 'none', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '4px' }}
                        onClick={() => onApproveWaiterOrder(ticket, 'accepted')}
                      >
                        <Check size={14} /> Accept KOT
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => onApproveWaiterOrder(ticket, 'rejected')}
                      >
                        <X size={14} />
                      </button>
                    </>
                  ) : (
                    <>
                      {stage !== 'preparing' && stage !== 'ready' && stage !== 'served' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ flex: 1, background: '#2563eb', color: '#fff', border: 'none', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '4px' }}
                          onClick={() => onUpdateKdsStatus(ticket.id, 'preparing')}
                        >
                          <Flame size={14} /> Start Preparing
                        </button>
                      )}
                      {stage === 'preparing' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ flex: 1, background: '#16a34a', color: '#fff', border: 'none', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '4px' }}
                          onClick={() => onUpdateKdsStatus(ticket.id, 'ready')}
                        >
                          <CheckCircle2 size={14} /> Mark Ready
                        </button>
                      )}
                      {stage === 'ready' && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{ flex: 1, fontWeight: 700 }}
                          onClick={() => onUpdateKdsStatus(ticket.id, 'served')}
                        >
                          Bump / Done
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

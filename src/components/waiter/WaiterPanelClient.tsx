'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Download,
  Eye,
  EyeOff,
  LogOut,
  Minus,
  Move,
  Package,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShoppingBag,
  Star,
  Trash2,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { WaiterRelaySessionPayload } from '@/lib/saas/waiter-session';

interface SectionRateEntry {
  rate_full?: number;
  rate_half?: number;
  custom1_rate?: number;
  custom2_rate?: number;
}

interface SyncedProduct {
  id: number | string;
  name: string;
  serial_number: string;
  rate_full: number;
  rate_half?: number | null;
  custom1_label?: string;
  custom1_rate?: number | null;
  custom2_label?: string;
  custom2_rate?: number | null;
  section_rates?: Record<string, SectionRateEntry>;
  is_best_selling?: boolean;
  print_kot?: boolean;
}

function getWaiterSectionOverride(product: SyncedProduct, sectionName: string): SectionRateEntry | null {
  const map = product?.section_rates;
  const clean = String(sectionName || '').trim();
  if (!map || typeof map !== 'object' || !clean) return null;
  if (map[clean]) return map[clean];
  const low = clean.toLowerCase();
  const matchedKey = Object.keys(map).find((k) => k.trim().toLowerCase() === low);
  return matchedKey ? map[matchedKey] : null;
}

function getWaiterProductPortions(product: SyncedProduct, sectionName: string) {
  const ov = getWaiterSectionOverride(product, sectionName);
  const portions: Array<{ key: string; shortLabel: string; rate: number }> = [];
  const fullRate = Number(ov?.rate_full) > 0 ? Number(ov?.rate_full) : Number(product.rate_full || 0);
  if (fullRate > 0) portions.push({ key: 'Full', shortLabel: 'Full', rate: fullRate });
  const halfRate = Number(ov?.rate_half) > 0 ? Number(ov?.rate_half) : Number(product.rate_half || 0);
  if (halfRate > 0) portions.push({ key: 'Half', shortLabel: 'Half', rate: halfRate });
  const c1Label = String(product.custom1_label || '').trim();
  const c1Rate = Number(ov?.custom1_rate) > 0 ? Number(ov?.custom1_rate) : Number(product.custom1_rate || 0);
  if (c1Label && c1Rate > 0) portions.push({ key: c1Label, shortLabel: c1Label, rate: c1Rate });
  const c2Label = String(product.custom2_label || '').trim();
  const c2Rate = Number(ov?.custom2_rate) > 0 ? Number(ov?.custom2_rate) : Number(product.custom2_rate || 0);
  if (c2Label && c2Rate > 0) portions.push({ key: c2Label, shortLabel: c2Label, rate: c2Rate });
  return portions;
}

interface SyncedActiveTable {
  local_order_ref: string;
  relay_id?: string | null;
  token_number?: string | number | null;
  table_number: string;
  section?: string | null;
  waiter_name?: string | null;
  total_amount: number;
  created_at?: string;
  items?: Array<{
    product_name: string;
    variant?: string;
    quantity: number;
    rate: number;
    subtotal: number;
  }>;
}

interface WaiterRelayOrder {
  id: string;
  local_order_ref?: string | null;
  action_type: 'new_order' | 'append_items' | 'move_table';
  token_number?: string | null;
  table_number: string;
  section?: string | null;
  order_type: 'dine-in' | 'parcel';
  waiter_name: string;
  status: 'pending' | 'accepted' | 'rejected';
  items: Array<{
    product_id: number | string;
    product_name: string;
    variant: string;
    quantity: number;
    rate: number;
    subtotal: number;
  }>;
  total_amount: number;
  order_date: string;
  created_at: string;
}

interface SnapshotData {
  products?: SyncedProduct[];
  tables?: string[];
  sections?: string[];
  table_sections?: Record<string, string>;
  active_tables?: SyncedActiveTable[];
  settings?: {
    restaurant_name?: string;
    restaurant_phone?: string;
  };
  updated_at?: string;
}

interface CartItem {
  key: string;
  product: SyncedProduct;
  variant: string;
  rate: number;
  quantity: number;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface RelayApiResponse {
  error?: string;
  session?: WaiterRelaySessionPayload;
  snapshot?: SnapshotData;
  relayOrders?: WaiterRelayOrder[];
}

function getLocalIstDateString(): string {
  return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

function matchSearchQuery(product: SyncedProduct, query: string): boolean {
  if (!query.trim()) return true;
  const cleanQuery = query.trim().toLowerCase();
  const name = String(product.name || '').toLowerCase();
  const serial = String(product.serial_number || '').toLowerCase();
  if (name.includes(cleanQuery) || serial.includes(cleanQuery)) return true;

  const words = name.split(/\s+/).filter(Boolean);
  const queryLetters = cleanQuery.replace(/\s+/g, '');
  if (words.length >= queryLetters.length && queryLetters.length > 0) {
    const initials = words.map((w) => w[0]).join('');
    if (initials.includes(queryLetters)) return true;
    let qIdx = 0;
    for (let i = 0; i < words.length; i++) {
      if (words[i][0] === queryLetters[qIdx]) {
        qIdx++;
        if (qIdx === queryLetters.length) return true;
      }
    }
  }
  return false;
}

function playTone(freqA = 523.25, freqB = 783.99) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const play = (freq: number, start: number, dur: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.14, start);
      gain.gain.exponentialRampToValueAtTime(0.01, start + dur);
      osc.start(start);
      osc.stop(start + dur);
    };
    const now = ctx.currentTime;
    play(freqA, now, 0.16);
    play(freqB, now + 0.12, 0.28);
  } catch {
    // Ignore autoplay restriction
  }
}

export function WaiterPanelClient({
  initialSession,
  initialRestaurantCode,
}: {
  initialSession: WaiterRelaySessionPayload | null;
  initialRestaurantCode: string;
}) {
  const [session, setSession] = useState<WaiterRelaySessionPayload | null>(initialSession);
  const [loginForm, setLoginForm] = useState({
    restaurantCode: initialRestaurantCode,
    waiterName: '',
    waiterMobile: '',
    passkey: '',
  });
  const [showPasskey, setShowPasskey] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  const [snapshot, setSnapshot] = useState<SnapshotData | null>(null);
  const [relayOrders, setRelayOrders] = useState<WaiterRelayOrder[]>([]);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [isParcelMode, setIsParcelMode] = useState(false);
  const [selectedSection, setSelectedSection] = useState('');
  const [selectedTable, setSelectedTable] = useState('');
  const [tableSuffix, setTableSuffix] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartExpanded, setCartExpanded] = useState(false);
  const [ordersModalOpen, setOrdersModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [clickFlash, setClickFlash] = useState<string | null>(null);
  const [clockLabel, setClockLabel] = useState('');

  const [isMoveMode, setIsMoveMode] = useState(false);
  const [moveSource, setMoveSource] = useState<string | null>(null);
  const [moveConfirm, setMoveConfirm] = useState<{
    fromTable: string;
    toTable: string;
    fromSection: string;
    toSection: string;
    merged: boolean;
    localOrderRef?: string | null;
  } | null>(null);

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const prevRelayStatusRef = useRef<Map<string, string>>(new Map());
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ type, message });
    toastTimerRef.current = setTimeout(() => setToast(null), 5000);
  }, []);

  useEffect(() => {
    const tick = () => setClockLabel(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    tick();
    const t = setInterval(tick, 15000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const fetchRelayState = useCallback(async () => {
    if (!session) return;
    try {
      const res = await fetch('/api/waiter/relay', { cache: 'no-store' });
      if (res.status === 401) {
        setSession(null);
        return;
      }
      const data = (await res.json()) as RelayApiResponse;
      if (!res.ok) {
        setSyncError(data.error || 'Relay paused');
        return;
      }
      setSyncError(null);
      if (data.snapshot) setSnapshot(data.snapshot);
      if (Array.isArray(data.relayOrders)) {
        const nextList = data.relayOrders as WaiterRelayOrder[];
        // Detect status changes on this waiter's own submitted orders
        for (const order of nextList) {
          const prev = prevRelayStatusRef.current.get(order.id);
          if (prev === 'pending' && order.status === 'accepted') {
            if (soundEnabled) playTone(587.33, 880);
            showToast('success', `Accepted & KOT Printed: Table ${order.table_number}`);
          } else if (prev === 'pending' && order.status === 'rejected') {
            if (soundEnabled) playTone(320, 220);
            showToast('error', `Rejected by Counter: Table ${order.table_number}`);
          }
          prevRelayStatusRef.current.set(order.id, order.status);
        }
        setRelayOrders(nextList);
      }
    } catch {
      setSyncError('Offline or waiting for network...');
    }
  }, [session, soundEnabled, showToast]);

  useEffect(() => {
    if (!session) return;
    const initTimer = setTimeout(() => {
      void fetchRelayState();
    }, 0);
    const interval = setInterval(() => {
      void fetchRelayState();
    }, 3000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(interval);
    };
  }, [session, fetchRelayState]);

  const sections = useMemo(() => {
    const raw = snapshot?.sections;
    return Array.isArray(raw) && raw.length > 0 ? raw : ['FAM', 'COM'];
  }, [snapshot]);

  const tables = useMemo(() => {
    const raw = snapshot?.tables;
    return Array.isArray(raw) && raw.length > 0 ? raw : ['1A', '1B', '2', '3', '4', '5'];
  }, [snapshot]);

  const tableSectionMap = useMemo(() => {
    const map: Record<string, string> = { ...(snapshot?.table_sections || {}) };
    tables.forEach((t) => {
      if (!map[t]) map[t] = sections[0] || 'FAM';
    });
    return map;
  }, [snapshot, tables, sections]);

  const activeSection = selectedSection || sections[0] || 'FAM';

  const visibleTables = useMemo(() => {
    if (!activeSection) return tables;
    const filtered = tables.filter((t) => tableSectionMap[t] === activeSection);
    return filtered.length > 0 ? filtered : tables;
  }, [tables, activeSection, tableSectionMap]);

  const activeTable = selectedTable || visibleTables[0] || tables[0] || '';

  const activeTableMap = useMemo(() => {
    const map = new Map<string, SyncedActiveTable>();
    for (const active of snapshot?.active_tables || []) {
      map.set(active.table_number, active);
    }
    return map;
  }, [snapshot]);

  const pendingByTable = useMemo(() => {
    const map = new Map<string, WaiterRelayOrder[]>();
    for (const ro of relayOrders) {
      if (ro.status === 'pending' && ro.action_type !== 'move_table') {
        const list = map.get(ro.table_number) || [];
        list.push(ro);
        map.set(ro.table_number, list);
      }
    }
    return map;
  }, [relayOrders]);

  const filteredProducts = useMemo(() => {
    const list = snapshot?.products || [];
    const sorted = [...list].sort((a, b) => {
      if (Boolean(a.is_best_selling) !== Boolean(b.is_best_selling)) {
        return a.is_best_selling ? -1 : 1;
      }
      return String(a.name).localeCompare(String(b.name));
    });
    return sorted.filter((p) => matchSearchQuery(p, searchQuery));
  }, [snapshot, searchQuery]);

  const cartTotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.rate * item.quantity, 0),
    [cart]
  );

  const activePricingSection = isParcelMode ? 'Parcel' : (tableSectionMap[activeTable] || activeSection || 'FAM');

  useEffect(() => {
    setCart((prev) =>
      prev.map((item) => {
        const portions = getWaiterProductPortions(item.product, activePricingSection);
        const match = portions.find((p) => p.key === item.variant);
        const nextRate = match ? match.rate : (portions[0]?.rate ?? item.rate);
        return nextRate !== item.rate ? { ...item, rate: nextRate } : item;
      })
    );
  }, [activePricingSection]);

  const addToCart = (product: SyncedProduct, variant: string) => {
    const portions = getWaiterProductPortions(product, activePricingSection);
    const matched = portions.find((p) => p.key === variant);
    const rate = matched ? matched.rate : Number(product.rate_full || 0);
    const key = `${product.id}_${variant}`;
    setClickFlash(key);
    setTimeout(() => setClickFlash(null), 160);

    setCart((prev) => {
      const idx = prev.findIndex((c) => c.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1, rate };
        return next;
      }
      return [...prev, { key, product, variant, rate, quantity: 1 }];
    });
  };

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.key === key ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);
    try {
      const res = await fetch('/api/waiter/relay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'login',
          ...loginForm,
        }),
      });
      const data = (await res.json()) as RelayApiResponse;
      if (!res.ok) {
        setLoginError(data.error || 'Could not sign in');
        return;
      }
      if (data.session) {
        setSession(data.session);
        showToast('success', `Welcome ${data.session.waiterName}! Waiter Terminal ready.`);
      }
      if (data.snapshot) setSnapshot(data.snapshot);
      if (Array.isArray(data.relayOrders)) setRelayOrders(data.relayOrders);
    } catch {
      setLoginError('Network error reaching Dominal server.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/waiter/relay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'logout' }),
    }).catch(() => null);
    setSession(null);
    setSnapshot(null);
    setRelayOrders([]);
    setCart([]);
  };

  const fullTargetTable = isParcelMode ? 'Parcel' : `${activeTable}${tableSuffix}`;
  const targetSection = isParcelMode ? 'PARCEL' : tableSectionMap[activeTable] || activeSection || 'FAM';
  const existingOccupiedForTarget = !isParcelMode ? activeTableMap.get(fullTargetTable) : undefined;

  const handleSubmitOrder = async () => {
    if (cart.length === 0 || submitting) return;
    if (!isParcelMode && !activeTable) {
      showToast('error', 'Select a table first.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/waiter/relay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submit_order',
          actionType: existingOccupiedForTarget ? 'append_items' : 'new_order',
          localOrderRef: existingOccupiedForTarget?.local_order_ref ?? null,
          tableNumber: fullTargetTable,
          section: targetSection,
          orderType: isParcelMode ? 'parcel' : 'dine-in',
          orderDate: getLocalIstDateString(),
          totalAmount: cartTotal,
          items: cart.map((c) => ({
            product_id: c.product.id,
            product_name: c.product.name,
            variant: c.variant,
            quantity: c.quantity,
            rate: c.rate,
            subtotal: c.rate * c.quantity,
          })),
        }),
      });
      const data = (await res.json()) as RelayApiResponse;
      if (!res.ok) {
        showToast('error', data.error || 'Failed to send order to counter.');
        return;
      }
      if (soundEnabled) playTone(523.25, 659.25);
      setCart([]);
      setCartExpanded(false);
      showToast(
        'success',
        `Sent ${isParcelMode ? 'Parcel' : `Table ${fullTargetTable}`} order to Counter!`
      );
      void fetchRelayState();
    } catch {
      showToast('error', 'Network error sending order.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTableCardClick = (tbl: string) => {
    if (!isMoveMode) {
      setSelectedTable(tbl);
      return;
    }
    if (!moveSource) {
      if (!activeTableMap.has(tbl)) {
        showToast('error', `Table ${tbl} is free. Tap an Occupied table first.`);
        return;
      }
      setMoveSource(tbl);
      return;
    }
    if (moveSource === tbl) {
      setMoveSource(null);
      return;
    }
    const active = activeTableMap.get(moveSource);
    setMoveConfirm({
      fromTable: moveSource,
      toTable: tbl,
      fromSection: tableSectionMap[moveSource] || selectedSection,
      toSection: tableSectionMap[tbl] || selectedSection,
      merged: activeTableMap.has(tbl),
      localOrderRef: active?.local_order_ref ?? null,
    });
  };

  const confirmMoveTable = async () => {
    if (!moveConfirm) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/waiter/relay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'move_table',
          ...moveConfirm,
          orderDate: getLocalIstDateString(),
        }),
      });
      const data = (await res.json()) as RelayApiResponse;
      if (!res.ok) {
        showToast('error', data.error || 'Table move failed.');
        return;
      }
      showToast('success', `Requested move: Table ${moveConfirm.fromTable} -> ${moveConfirm.toTable}`);
      setMoveConfirm(null);
      setMoveSource(null);
      setIsMoveMode(false);
      void fetchRelayState();
    } finally {
      setSubmitting(false);
    }
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  // -------------------- FIRST-TIME WAITER REGISTRATION SCREEN --------------------
  if (!session) {
    return (
      <div
        style={{
          minHeight: '100vh',
          background: 'linear-gradient(160deg, #faf9f6 0%, #f3efe4 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px',
          fontFamily: 'Inter, system-ui, sans-serif',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '420px',
            background: '#ffffff',
            borderRadius: '20px',
            border: '1px solid #e7dcc8',
            boxShadow: '0 20px 45px rgba(184, 124, 20, 0.12)',
            padding: '28px 24px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '18px' }}>
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '12px',
                background: 'linear-gradient(135deg, #b87c14, #d99b26)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <UtensilsCrossed size={22} />
            </div>
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#b87c14', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                Dominal Plan 2 · Captain PWA
              </div>
              <h1 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: '#0f172a' }}>
                Waiter Terminal Login
              </h1>
            </div>
          </div>

          {installPrompt && (
            <button
              type="button"
              onClick={handleInstallPwa}
              style={{
                width: '100%',
                marginBottom: '14px',
                padding: '10px 14px',
                borderRadius: '12px',
                background: '#0f766e',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: '0.85rem',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                cursor: 'pointer',
              }}
            >
              <Download size={16} /> Install Waiter App on Phone
            </button>
          )}

          {loginError && (
            <div
              style={{
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#b91c1c',
                padding: '10px 12px',
                borderRadius: '10px',
                fontSize: '0.82rem',
                fontWeight: 600,
                marginBottom: '14px',
              }}
            >
              {loginError}
            </div>
          )}

          <form onSubmit={handleLoginSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                Restaurant ID *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. REST-23004"
                value={loginForm.restaurantCode}
                onChange={(e) => setLoginForm({ ...loginForm, restaurantCode: e.target.value.toUpperCase() })}
                style={{
                  width: '100%',
                  padding: '11px 12px',
                  borderRadius: '10px',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.95rem',
                  fontWeight: 700,
                  letterSpacing: '0.04em',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                Waiter / Captain Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Raju"
                value={loginForm.waiterName}
                onChange={(e) => setLoginForm({ ...loginForm, waiterName: e.target.value })}
                style={{
                  width: '100%',
                  padding: '11px 12px',
                  borderRadius: '10px',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.95rem',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                Mobile Number (Optional)
              </label>
              <input
                type="tel"
                placeholder="9876543210"
                value={loginForm.waiterMobile}
                onChange={(e) => setLoginForm({ ...loginForm, waiterMobile: e.target.value })}
                style={{
                  width: '100%',
                  padding: '11px 12px',
                  borderRadius: '10px',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.95rem',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                Waiter Passcode / PIN *
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showPasskey ? 'text' : 'password'}
                  required
                  placeholder="Enter Waiter PIN or Owner Password"
                  value={loginForm.passkey}
                  onChange={(e) => setLoginForm({ ...loginForm, passkey: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '11px 40px 11px 12px',
                    borderRadius: '10px',
                    border: '1px solid #cbd5e1',
                    fontSize: '0.95rem',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPasskey((v) => !v)}
                  style={{
                    position: 'absolute',
                    right: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    color: '#64748b',
                    cursor: 'pointer',
                  }}
                >
                  {showPasskey ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loginLoading}
              style={{
                marginTop: '6px',
                padding: '13px',
                borderRadius: '12px',
                border: 'none',
                background: 'linear-gradient(135deg, #b87c14, #d99b26)',
                color: '#ffffff',
                fontWeight: 800,
                fontSize: '0.95rem',
                cursor: 'pointer',
                boxShadow: '0 8px 20px rgba(184, 124, 20, 0.25)',
              }}
            >
              {loginLoading ? 'Verifying Restaurant...' : 'Register & Open Waiter POS'}
            </button>
          </form>

          <p style={{ marginTop: '14px', fontSize: '0.74rem', color: '#64748b', textAlign: 'center', lineHeight: 1.5 }}>
            Orders sent here go directly to the counter PC for instant KOT release and are automatically cleared from the cloud once the final bill settles.
          </p>
        </div>
      </div>
    );
  }

  // -------------------- CHOWPATI WAITER PANEL MOBILE UI --------------------
  const pendingCount = relayOrders.filter((r) => r.status === 'pending').length;

  return (
    <div
      style={{
        minHeight: '100vh',
        background: '#faf9f6',
        color: '#0f172a',
        fontFamily: 'Inter, system-ui, sans-serif',
        paddingBottom: '120px',
      }}
    >
      {/* Top Luxury Bar */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 40,
          background: '#ffffff',
          borderBottom: '1px solid #e7dcc8',
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          boxShadow: '0 2px 10px rgba(0,0,0,0.04)',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: '1rem', color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {snapshot?.settings?.restaurant_name || session.restaurantName}
          </div>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#b87c14', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span>{session.restaurantCode}</span>
            <span>•</span>
            <span>{session.waiterName}</span>
            <span>•</span>
            <span style={{ color: '#64748b' }}>{clockLabel}</span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {installPrompt && (
            <button
              type="button"
              onClick={handleInstallPwa}
              title="Install PWA"
              style={{
                padding: '7px 9px',
                borderRadius: '8px',
                border: '1px solid #0f766e',
                background: '#f0fdfa',
                color: '#0f766e',
                cursor: 'pointer',
              }}
            >
              <Download size={16} />
            </button>
          )}
          <button
            type="button"
            onClick={() => setSoundEnabled((s) => !s)}
            style={{
              padding: '7px 9px',
              borderRadius: '8px',
              border: '1px solid #e2e8f0',
              background: '#f8fafc',
              color: soundEnabled ? '#b87c14' : '#94a3b8',
              cursor: 'pointer',
            }}
          >
            {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>
          <button
            type="button"
            onClick={() => void fetchRelayState()}
            style={{
              padding: '7px 9px',
              borderRadius: '8px',
              border: '1px solid #e2e8f0',
              background: '#f8fafc',
              color: '#0f766e',
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={16} />
          </button>
          <button
            type="button"
            onClick={() => setOrdersModalOpen(true)}
            style={{
              padding: '7px 10px',
              borderRadius: '8px',
              border: 'none',
              background: '#b87c14',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: '0.78rem',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              cursor: 'pointer',
            }}
          >
            <ShoppingBag size={14} />
            Orders ({(snapshot?.active_tables?.length || 0) + pendingCount})
          </button>
          <button
            type="button"
            onClick={handleLogout}
            title="Logout Waiter"
            style={{
              padding: '7px 9px',
              borderRadius: '8px',
              border: '1px solid #fecaca',
              background: '#fef2f2',
              color: '#dc2626',
              cursor: 'pointer',
            }}
          >
            <LogOut size={16} />
          </button>
        </div>
      </header>

      {syncError && (
        <div style={{ background: '#fef3c7', color: '#92400e', padding: '8px 14px', fontSize: '0.8rem', fontWeight: 600 }}>
          {syncError}
        </div>
      )}

      <div style={{ maxWidth: '1040px', margin: '0 auto', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {/* Order Mode + Sections + Table Selector */}
        <section
          style={{
            background: '#ffffff',
            borderRadius: '14px',
            border: '1px solid #e7dcc8',
            padding: '12px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                onClick={() => { setIsParcelMode(false); setIsMoveMode(false); }}
                style={{
                  padding: '7px 14px',
                  borderRadius: '8px',
                  fontWeight: 700,
                  fontSize: '0.82rem',
                  border: '1px solid #b87c14',
                  background: !isParcelMode ? '#b87c14' : '#ffffff',
                  color: !isParcelMode ? '#ffffff' : '#b87c14',
                  cursor: 'pointer',
                }}
              >
                Dine-In
              </button>
              <button
                type="button"
                onClick={() => { setIsParcelMode(true); setIsMoveMode(false); }}
                style={{
                  padding: '7px 14px',
                  borderRadius: '8px',
                  fontWeight: 700,
                  fontSize: '0.82rem',
                  border: '1px solid #0f766e',
                  background: isParcelMode ? '#0f766e' : '#ffffff',
                  color: isParcelMode ? '#ffffff' : '#0f766e',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  cursor: 'pointer',
                }}
              >
                <Package size={14} /> Parcel
              </button>
            </div>

            {!isParcelMode && (
              <button
                type="button"
                onClick={() => { setIsMoveMode((m) => !m); setMoveSource(null); }}
                style={{
                  padding: '7px 12px',
                  borderRadius: '8px',
                  fontWeight: 700,
                  fontSize: '0.8rem',
                  border: '1px solid #d97706',
                  background: isMoveMode ? '#f59e0b' : '#fffbeb',
                  color: isMoveMode ? '#ffffff' : '#92400e',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  cursor: 'pointer',
                }}
              >
                <Move size={14} /> {isMoveMode ? (moveSource ? `Select Target for ${moveSource}` : 'Tap Occupied Table') : 'Move Table'}
              </button>
            )}
          </div>

          {!isParcelMode && (
            <>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px', alignItems: 'center' }}>
                {sections.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setSelectedSection(sec)}
                    style={{
                      padding: '5px 12px',
                      borderRadius: '20px',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      border: activeSection === sec ? '1px solid #0f172a' : '1px solid #e2e8f0',
                      background: activeSection === sec ? '#0f172a' : '#f8fafc',
                      color: activeSection === sec ? '#ffffff' : '#475569',
                      cursor: 'pointer',
                    }}
                  >
                    {sec}
                  </button>
                ))}
                <span style={{ marginLeft: 'auto', fontSize: '0.72rem', fontWeight: 700, color: '#64748b' }}>Split:</span>
                {['', 'A', 'B', 'C', 'D'].map((suf) => (
                  <button
                    key={suf || 'none'}
                    type="button"
                    onClick={() => setTableSuffix(suf)}
                    style={{
                      padding: '4px 9px',
                      borderRadius: '6px',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      border: '1px solid #cbd5e1',
                      background: tableSuffix === suf ? '#b87c14' : '#ffffff',
                      color: tableSuffix === suf ? '#ffffff' : '#475569',
                      cursor: 'pointer',
                    }}
                  >
                    {suf || 'Main'}
                  </button>
                ))}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(78px, 1fr))', gap: '8px' }}>
                {visibleTables.map((tbl) => {
                  const fullName = `${tbl}${tableSuffix}`;
                  const active = activeTableMap.get(fullName) || activeTableMap.get(tbl);
                  const pendingList = pendingByTable.get(fullName) || pendingByTable.get(tbl) || [];
                  const isSelected = activeTable === tbl && !isMoveMode;
                  const isMoveOrigin = moveSource === tbl;

                  let bg = '#ffffff';
                  let border = '1px solid #cbd5e1';
                  let textColor = '#0f172a';
                  if (isMoveOrigin) {
                    bg = '#fef3c7';
                    border = '2px solid #d97706';
                  } else if (isSelected) {
                    bg = '#b87c14';
                    border = '2px solid #92400e';
                    textColor = '#ffffff';
                  } else if (active) {
                    bg = '#fff7ed';
                    border = '1.5px solid #f59e0b';
                  } else if (pendingList.length > 0) {
                    bg = '#ecfeff';
                    border = '1.5px solid #0891b2';
                  }

                  return (
                    <button
                      key={tbl}
                      type="button"
                      onClick={() => handleTableCardClick(tbl)}
                      style={{
                        padding: '9px 6px',
                        borderRadius: '10px',
                        background: bg,
                        border,
                        color: textColor,
                        cursor: 'pointer',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: '0.92rem' }}>{tbl}</div>
                      <div style={{ fontSize: '0.68rem', fontWeight: 700, marginTop: '2px', opacity: 0.9 }}>
                        {active
                          ? `₹${active.total_amount}`
                          : pendingList.length > 0
                            ? 'Pending'
                            : 'Free'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </section>

        {/* Dish Search Bar */}
        <div style={{ position: 'relative' }}>
          <Search
            size={18}
            style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }}
          />
          <input
            type="text"
            placeholder="Search dish, #serial code, or initials (e.g. ctm)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: '100%',
              padding: '12px 38px 12px 42px',
              borderRadius: '12px',
              border: '1px solid #e7dcc8',
              background: '#ffffff',
              fontSize: '0.95rem',
              outline: 'none',
            }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              style={{
                position: 'absolute',
                right: '12px',
                top: '50%',
                transform: 'translateY(-50%)',
                border: 'none',
                background: 'none',
                color: '#64748b',
                cursor: 'pointer',
              }}
            >
              <X size={18} />
            </button>
          )}
        </div>

        {/* Dish Cards Grid */}
        {filteredProducts.length === 0 ? (
          <div
            style={{
              background: '#ffffff',
              border: '1px dashed #cbd5e1',
              borderRadius: '14px',
              padding: '32px 20px',
              textAlign: 'center',
              color: '#64748b',
              fontSize: '0.9rem',
            }}
          >
            {snapshot?.products?.length
              ? `No dishes match "${searchQuery}".`
              : 'Menu is empty — add or bulk-import dishes via Excel on the Restaurant PC Settings.'}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: '10px' }}>
            {filteredProducts.map((prod) => {
              const portions = getWaiterProductPortions(prod, activePricingSection);
              const fullRate = portions[0]?.rate ?? prod.rate_full;
              return (
                <div
                  key={prod.id}
                  style={{
                    background: '#ffffff',
                    borderRadius: '12px',
                    border: '1px solid #e7dcc8',
                    padding: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '10px',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.03)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px' }}>
                      <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#b87c14' }}>#{prod.serial_number}</span>
                      {prod.is_best_selling && <Star size={13} fill="#b87c14" color="#b87c14" />}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#0f172a', marginTop: '3px' }}>
                      {prod.name}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {portions.length <= 1 ? (
                      <button
                        type="button"
                        onClick={() => addToCart(prod, 'Full')}
                        style={{
                          flex: 1,
                          padding: '8px 6px',
                          borderRadius: '8px',
                          border: 'none',
                          background: clickFlash === `${prod.id}_Full` ? '#92400e' : '#0f172a',
                          color: '#ffffff',
                          fontWeight: 700,
                          fontSize: '0.78rem',
                          cursor: 'pointer',
                        }}
                      >
                        ₹{fullRate}
                      </button>
                    ) : (
                      portions.map((por, pIdx) => {
                        const pKey = `${prod.id}_${por.key}`;
                        const isPrimary = pIdx === 0;
                        return (
                          <button
                            key={por.key}
                            type="button"
                            onClick={() => addToCart(prod, por.key)}
                            style={{
                              flex: '1 1 46%',
                              padding: '7px 6px',
                              borderRadius: '8px',
                              border: isPrimary ? 'none' : '1px solid #b87c14',
                              background: clickFlash === pKey
                                ? (isPrimary ? '#92400e' : '#b87c14')
                                : (isPrimary ? '#0f172a' : '#fffbeb'),
                              color: isPrimary || clickFlash === pKey ? '#ffffff' : '#92400e',
                              fontWeight: 700,
                              fontSize: '0.74rem',
                              cursor: 'pointer',
                            }}
                          >
                            {por.shortLabel} ₹{por.rate}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Sticky Order Cart Bar */}
      {cart.length > 0 && (
        <div
          style={{
            position: 'fixed',
            bottom: 0,
            left: 0,
            right: 0,
            zIndex: 50,
            background: '#ffffff',
            borderTop: '2px solid #b87c14',
            boxShadow: '0 -8px 25px rgba(0,0,0,0.12)',
            padding: '12px 16px',
          }}
        >
          <div style={{ maxWidth: '1040px', margin: '0 auto' }}>
            {cartExpanded && (
              <div style={{ maxHeight: '220px', overflowY: 'auto', marginBottom: '10px', borderBottom: '1px solid #e2e8f0', paddingBottom: '8px' }}>
                {cart.map((item) => (
                  <div
                    key={item.key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '6px 0',
                      fontSize: '0.86rem',
                    }}
                  >
                    <div>
                      <strong>{item.product.name}</strong> ({item.variant}) · ₹{item.rate}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.key, -1)}
                        style={{ padding: '4px 7px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#f8fafc' }}
                      >
                        <Minus size={13} />
                      </button>
                      <strong>{item.quantity}</strong>
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.key, 1)}
                        style={{ padding: '4px 7px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#f8fafc' }}
                      >
                        <Plus size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.key, -item.quantity)}
                        style={{ padding: '4px 6px', border: 'none', background: 'none', color: '#dc2626' }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setCartExpanded((v) => !v)}
                style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  padding: '8px 12px',
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b' }}>
                  {isParcelMode ? 'PARCEL' : `TABLE ${fullTargetTable} (${targetSection})`}
                  {existingOccupiedForTarget ? ' · +APPEND' : ''}
                </div>
                <div style={{ fontSize: '0.98rem', fontWeight: 800, color: '#0f172a' }}>
                  {cart.reduce((s, c) => s + c.quantity, 0)} Items · ₹{cartTotal} {cartExpanded ? '▼' : '▲'}
                </div>
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmitOrder}
                style={{
                  padding: '12px 20px',
                  borderRadius: '12px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #b87c14, #d99b26)',
                  color: '#ffffff',
                  fontWeight: 800,
                  fontSize: '0.92rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '7px',
                  cursor: 'pointer',
                }}
              >
                <Send size={16} /> {submitting ? 'Sending...' : 'Send to Counter KOT'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Orders & Active Tables Overlay */}
      {ordersModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 60,
            background: '#faf9f6',
            display: 'flex',
            flexDirection: 'column',
            padding: '16px',
            overflowY: 'auto',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
            <button
              type="button"
              onClick={() => setOrdersModalOpen(false)}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                fontWeight: 700,
              }}
            >
              ← Back
            </button>
            <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>Active Tables & Pending Queue</h2>
            <div style={{ width: '60px' }} />
          </div>

          <h4 style={{ margin: '8px 0', color: '#0f766e' }}>Currently Dining on Counter PC ({snapshot?.active_tables?.length || 0})</h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '10px', marginBottom: '20px' }}>
            {(snapshot?.active_tables || []).map((t) => (
              <div
                key={t.local_order_ref}
                style={{
                  background: '#ffffff',
                  border: '1px solid #e7dcc8',
                  borderRadius: '12px',
                  padding: '12px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <div>
                  <div style={{ fontWeight: 800 }}>Table {t.table_number} ({t.section})</div>
                  <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                    Token #{t.token_number} · ₹{t.total_amount}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const m = t.table_number.match(/[A-D]$/);
                    setSelectedTable(m ? t.table_number.slice(0, -1) : t.table_number);
                    setTableSuffix(m ? m[0] : '');
                    setIsParcelMode(false);
                    setOrdersModalOpen(false);
                  }}
                  style={{
                    padding: '7px 12px',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#b87c14',
                    color: '#ffffff',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                  }}
                >
                  Add Dishes
                </button>
              </div>
            ))}
          </div>

          <h4 style={{ margin: '8px 0', color: '#b87c14' }}>Recent Relay Queue (Cleared when bill settles)</h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '10px' }}>
            {relayOrders.map((ro) => (
              <div
                key={ro.id}
                style={{
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: '12px',
                  padding: '12px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                  <span>{ro.order_type === 'parcel' ? 'Parcel' : `Table ${ro.table_number}`}</span>
                  <span
                    style={{
                      fontSize: '0.72rem',
                      padding: '2px 8px',
                      borderRadius: '20px',
                      background: ro.status === 'accepted' ? '#dcfce7' : ro.status === 'rejected' ? '#fee2e2' : '#fef3c7',
                      color: ro.status === 'accepted' ? '#166534' : ro.status === 'rejected' ? '#991b1b' : '#92400e',
                    }}
                  >
                    {ro.status.toUpperCase()}
                  </span>
                </div>
                <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '4px' }}>
                  ₹{ro.total_amount} · {ro.items?.length || 0} items · {ro.action_type.replace('_', ' ')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Move Table Confirmation */}
      {moveConfirm && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 70,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div style={{ background: '#ffffff', borderRadius: '16px', padding: '22px', maxWidth: '380px', width: '100%', textAlign: 'center' }}>
            <ArrowLeftRight size={28} color="#b87c14" style={{ margin: '0 auto 10px auto' }} />
            <h3 style={{ margin: '0 0 12px 0' }}>Move Table Order?</h3>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-around', background: '#faf9f6', padding: '12px', borderRadius: '10px', marginBottom: '16px' }}>
              <strong>Table {moveConfirm.fromTable}</strong>
              <ArrowRight size={18} />
              <strong>Table {moveConfirm.toTable} {moveConfirm.merged ? '(Merge)' : ''}</strong>
            </div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setMoveConfirm(null)}
                style={{ flex: 1, padding: '10px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700 }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={confirmMoveTable}
                style={{ flex: 1, padding: '10px', borderRadius: '8px', border: 'none', background: '#b87c14', color: '#fff', fontWeight: 700 }}
              >
                Confirm Move
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: cart.length > 0 ? '90px' : '20px',
            right: '16px',
            zIndex: 80,
            background: toast.type === 'error' ? '#dc2626' : '#0f766e',
            color: '#ffffff',
            padding: '10px 14px',
            borderRadius: '10px',
            fontWeight: 700,
            fontSize: '0.84rem',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
          }}
        >
          <Check size={15} /> {toast.message}
        </div>
      )}
    </div>
  );
}

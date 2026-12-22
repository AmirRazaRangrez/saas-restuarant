'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  CalendarClock,
  Check,
  Copy,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Monitor,
  PauseCircle,
  PlayCircle,
  Save,
  Trash2,
} from 'lucide-react';
import {
  PLAN_LABELS,
  type Outlet,
  type PlanTier,
  type PosTerminal,
  type Restaurant,
  type ServiceAuditLog,
  type SubscriptionStatus,
} from '@/types/pos';

interface StaffRow {
  id: number;
  full_name: string;
  email: string | null;
  phone: string | null;
  role: string;
  pin_code: string;
  is_active: boolean;
}

interface DetailPayload {
  restaurant: Restaurant;
  outlet: Outlet | null;
  staff: StaffRow[];
  auditLogs: ServiceAuditLog[];
  terminals: PosTerminal[];
  ownerPassword: string | null;
  posOwnerPassword: string | null;
  posAdminPassword: string | null;
  posPasswordUpdatedAt: string | null;
  posPasswordSource: string | null;
  vaultSchemaReady: boolean;
  terminalsSchemaReady: boolean;
  error?: string;
}

function formatIst(iso: string | null | undefined): string {
  if (!iso) return 'No expiry set';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  })} IST`;
}

export function AdminRestaurantDetailClient({
  restaurantId,
  adminEmail,
}: {
  restaurantId: number;
  adminEmail: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(0);

  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [terminals, setTerminals] = useState<PosTerminal[]>([]);
  const [auditLogs, setAuditLogs] = useState<ServiceAuditLog[]>([]);

  // Editable restaurant + owner fields
  const [name, setName] = useState('');
  const [outletName, setOutletName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [savedOwnerPassword, setSavedOwnerPassword] = useState<string | null>(null);
  const [showSavedPass, setShowSavedPass] = useState(false);
  const [newOwnerPassword, setNewOwnerPassword] = useState('');
  const [showNewPass, setShowNewPass] = useState(false);
  const [posOwnerPassword, setPosOwnerPassword] = useState<string | null>(null);
  const [showPosOwnerPass, setShowPosOwnerPass] = useState(false);
  const [newPosOwnerPassword, setNewPosOwnerPassword] = useState('');
  const [posAdminPassword, setPosAdminPassword] = useState<string | null>(null);
  const [showPosAdminPass, setShowPosAdminPass] = useState(false);
  const [newPosAdminPassword, setNewPosAdminPassword] = useState('');
  const [posPasswordUpdatedAt, setPosPasswordUpdatedAt] = useState<string | null>(null);
  const [posPasswordSource, setPosPasswordSource] = useState<string | null>(null);
  const [vaultSchemaReady, setVaultSchemaReady] = useState(true);
  const [copiedPosPass, setCopiedPosPass] = useState(false);
  const [savingPasswords, setSavingPasswords] = useState(false);
  const [planTier, setPlanTier] = useState<PlanTier>('pos_waiter_kds');
  const [subscriptionStatus, setSubscriptionStatus] = useState<SubscriptionStatus>('active');
  const [monthlyPrice, setMonthlyPrice] = useState('1499');
  const [planExpiresInput, setPlanExpiresInput] = useState('');

  // Editable outlet / billing details
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [address, setAddress] = useState('');
  const [outletPhone, setOutletPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [fssaiNo, setFssaiNo] = useState('');
  const [invoicePrefix, setInvoicePrefix] = useState('INV');
  const [gstMode, setGstMode] = useState<'none' | 'exclusive' | 'inclusive'>('none');
  const [defaultTaxRate, setDefaultTaxRate] = useState('5');
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [receiptFooter, setReceiptFooter] = useState('');

  // Offline unlock code state
  const [codeDays, setCodeDays] = useState<'30' | '90' | '365'>('30');
  const [codeDeviceId, setCodeDeviceId] = useState('');
  const [unlockCode, setUnlockCode] = useState<string | null>(null);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedPass, setCopiedPass] = useState(false);

  const hydrate = useCallback((data: DetailPayload) => {
    const r = data.restaurant;
    const o = data.outlet;
    setRestaurant(r);
    setStaff(data.staff ?? []);
    setTerminals(data.terminals ?? []);
    setAuditLogs(data.auditLogs ?? []);
    setSavedOwnerPassword(data.ownerPassword ?? null);
    setPosOwnerPassword(data.posOwnerPassword ?? null);
    setPosAdminPassword(data.posAdminPassword ?? null);
    setPosPasswordUpdatedAt(data.posPasswordUpdatedAt ?? null);
    setPosPasswordSource(data.posPasswordSource ?? null);
    setVaultSchemaReady(data.vaultSchemaReady !== false);
    setNowMs(Date.now());

    setName(r.name);
    setOwnerName(r.owner_name);
    setOwnerPhone(r.owner_phone ?? '');
    setOwnerEmail(r.owner_email);
    setPlanTier(r.plan_tier);
    setSubscriptionStatus(r.subscription_status);
    setMonthlyPrice(String(r.monthly_price ?? 0));
    if (r.plan_expires_at) {
      const istDate = new Date(new Date(r.plan_expires_at).getTime() + 330 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      setPlanExpiresInput(istDate);
    } else {
      setPlanExpiresInput('');
    }

    if (o) {
      setOutletName(o.name);
      setCity(o.city ?? '');
      setStateName(o.state ?? '');
      setAddress(o.address ?? '');
      setOutletPhone(o.phone ?? '');
      setGstin(o.gstin ?? '');
      setFssaiNo(o.fssai_no ?? '');
      setInvoicePrefix(o.invoice_prefix ?? 'INV');
      const loadedRate = Number(o.default_tax_rate ?? 0);
      setDefaultTaxRate(String(loadedRate > 0 ? loadedRate : 5));
      setTaxInclusive(Boolean(o.tax_inclusive));
      setGstMode(loadedRate <= 0 ? 'none' : o.tax_inclusive ? 'inclusive' : 'exclusive');
      setReceiptFooter(o.receipt_footer ?? '');
    }
  }, []);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/restaurants/${restaurantId}`);
      const json = (await res.json()) as DetailPayload;
      if (!res.ok) {
        setError(json.error ?? 'Failed to load restaurant');
      } else {
        hydrate(json);
      }
    } catch {
      setError('Network error loading restaurant details');
    } finally {
      setLoading(false);
    }
  }, [restaurantId, hydrate]);

  useEffect(() => {
    let active = true;
    fetch(`/api/admin/restaurants/${restaurantId}`)
      .then(async (res) => {
        const json = (await res.json()) as DetailPayload;
        if (!active) return;
        if (!res.ok) {
          setError(json.error ?? 'Failed to load restaurant');
        } else {
          hydrate(json);
        }
      })
      .catch(() => {
        if (active) setError('Network error loading restaurant details');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [restaurantId, hydrate]);

  async function handleSaveAll(e: React.FormEvent) {
    e.preventDefault();
    if (newOwnerPassword.trim().length > 0 && newOwnerPassword.trim().length < 6) {
      setError('New Owner Password must be at least 6 characters.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload: Record<string, unknown> = {
        name,
        outletName,
        ownerName,
        ownerPhone: ownerPhone.trim() || null,
        ownerEmail: ownerEmail.trim(),
        planTier,
        subscriptionStatus,
        monthlyPrice: Number(monthlyPrice) || 0,
        planExpiresAt: planExpiresInput.trim() || null,
        city: city.trim() || null,
        state: stateName.trim() || null,
        address: address.trim() || null,
        outletPhone: outletPhone.trim() || null,
        gstin: gstin.trim() || null,
        fssaiNo: fssaiNo.trim() || null,
        invoicePrefix: invoicePrefix.trim() || 'INV',
        defaultTaxRate: gstMode === 'none' ? 0 : Math.max(0, Number(defaultTaxRate) || 5),
        taxInclusive: gstMode === 'inclusive',
        receiptFooter: receiptFooter.trim(),
      };
      if (newOwnerPassword.trim()) {
        payload.ownerPassword = newOwnerPassword.trim();
      }
      if (newPosOwnerPassword.trim()) {
        payload.posOwnerPassword = newPosOwnerPassword.trim();
      }
      if (newPosAdminPassword.trim()) {
        payload.posAdminPassword = newPosAdminPassword.trim();
      }

      const res = await fetch(`/api/admin/restaurants/${restaurantId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to save changes');
        return;
      }

      setNewOwnerPassword('');
      setNewPosOwnerPassword('');
      setNewPosAdminPassword('');
      setNotice('Saved all restaurant, owner, and outlet details cleanly!');
      await loadDetail();
    } finally {
      setSaving(false);
    }
  }

  async function handleSavePasswordsNow() {
    if (newOwnerPassword.trim().length > 0 && newOwnerPassword.trim().length < 6) {
      setError('Terminal Activation Owner Password must be at least 6 characters.');
      return;
    }
    if (!newOwnerPassword.trim() && !newPosOwnerPassword.trim() && !newPosAdminPassword.trim()) {
      setError('Enter a new Owner Password, POS Counter Password, or Waiter PIN first.');
      return;
    }
    setSavingPasswords(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {};
      if (newOwnerPassword.trim()) body.ownerPassword = newOwnerPassword.trim();
      if (newPosOwnerPassword.trim()) body.posOwnerPassword = newPosOwnerPassword.trim();
      if (newPosAdminPassword.trim()) body.posAdminPassword = newPosAdminPassword.trim();

      const res = await fetch(`/api/admin/restaurants/${restaurantId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to save password');
        return;
      }
      setNewOwnerPassword('');
      setNewPosOwnerPassword('');
      setNewPosAdminPassword('');
      setNotice('Password saved cleanly! Active POS PC will sync automatically.');
      await loadDetail();
    } finally {
      setSavingPasswords(false);
    }
  }

  async function handleQuickService(nextStatus: 'active' | 'suspended') {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/restaurants/${restaurantId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscriptionStatus: nextStatus,
          serviceStoppedReason:
            nextStatus === 'suspended'
              ? 'Service paused by SaaS administrator. Please settle your subscription to resume.'
              : null,
        }),
      });
      if (!res.ok) {
        const j = (await res.json()) as { error?: string };
        setError(j.error ?? 'Status change failed');
      } else {
        setNotice(nextStatus === 'suspended' ? 'Service paused.' : 'Service resumed!');
        await loadDetail();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleGenerateCode(updateOnlineExpiry: boolean) {
    setUnlockBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/license-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId,
          deviceId: codeDeviceId.trim(),
          extendDays: Number(codeDays) || 30,
          updateOnlineExpiry,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        unlockCode?: string;
      };
      if (!res.ok) {
        setError(json.error ?? 'Failed to generate unlock code');
      } else {
        setUnlockCode(json.unlockCode ?? null);
        setNotice(
          updateOnlineExpiry
            ? `Extended validity +${codeDays} days (6:00 AM IST) & generated unlock code.`
            : 'Generated offline unlock code.'
        );
        await loadDetail();
      }
    } finally {
      setUnlockBusy(false);
    }
  }

  async function handleToggleTerminal(term: PosTerminal) {
    const res = await fetch(`/api/admin/terminals/${term.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        isActive: !term.is_active,
        revokedReason: term.is_active ? 'Revoked from Restaurant Details page' : null,
      }),
    });
    if (res.ok) {
      await loadDetail();
    }
  }

  async function handleDeleteTerminal(term: PosTerminal) {
    if (!window.confirm(`Unbind "${term.terminal_name}" (${term.device_id})?`)) return;
    const res = await fetch(`/api/admin/terminals/${term.id}`, { method: 'DELETE' });
    if (res.ok) {
      await loadDetail();
    }
  }

  async function handleDeleteRestaurant() {
    if (!restaurant) return;
    if (
      !window.confirm(
        `Permanently delete "${restaurant.name}" (${restaurant.code}) and all its data? This cannot be undone.`
      )
    ) {
      return;
    }
    const res = await fetch(`/api/admin/restaurants/${restaurant.id}`, { method: 'DELETE' });
    if (res.ok) {
      router.push('/admin');
    }
  }

  if (loading && !restaurant) {
    return (
      <div className="min-h-screen bg-[#F5F6FA] flex items-center justify-center text-sm text-slate-500">
        Loading restaurant account...
      </div>
    );
  }

  if (!restaurant) {
    return (
      <div className="min-h-screen bg-[#F5F6FA] flex flex-col items-center justify-center gap-3 p-6">
        <p className="text-sm font-semibold text-rose-600">{error ?? 'Restaurant not found'}</p>
        <Link
          href="/admin"
          className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
        >
          ← Back to Admin Dashboard
        </Link>
      </div>
    );
  }

  const isStopped =
    restaurant.subscription_status === 'suspended' ||
    restaurant.subscription_status === 'cancelled';
  const isExpired = Boolean(
    nowMs > 0 &&
      restaurant.plan_expires_at &&
      new Date(restaurant.plan_expires_at).getTime() <= nowMs
  );

  return (
    <div className="min-h-screen bg-[#F5F6FA] pb-12">
      <header className="ios-glass border-b border-slate-900/[0.07] sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/admin"
              className="p-2 rounded-xl bg-white border border-slate-200/90 hover:bg-slate-50 text-slate-700 transition"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-bold text-base text-slate-900 truncate">{restaurant.name}</h1>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(restaurant.code);
                    setCopiedId(true);
                    setTimeout(() => setCopiedId(false), 1500);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-mono text-xs font-bold cursor-pointer"
                >
                  {restaurant.code}
                  {copiedId ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                </button>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    isStopped || isExpired
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}
                >
                  {isExpired ? 'EXPIRED' : restaurant.subscription_status.toUpperCase()}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Developer Console ({adminEmail}) · Click Save below after editing
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isStopped ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleQuickService('active')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                <PlayCircle className="w-3.5 h-3.5" />
                Resume Service
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleQuickService('suspended')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                Stop Service
              </button>
            )}
            <button
              type="button"
              onClick={handleDeleteRestaurant}
              className="p-2 rounded-xl border border-slate-200 bg-white text-slate-400 hover:text-rose-600 hover:border-rose-200 cursor-pointer"
              title="Delete Restaurant"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
            {notice}
          </div>
        )}

        <form onSubmit={handleSaveAll} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left 2 Columns: Restaurant, Owner Credentials & Outlet Details */}
          <div className="lg:col-span-2 space-y-6">
            <section className="ios-card rounded-3xl p-6 space-y-4">
              <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
                <Building2 className="w-4 h-4 text-rose-600" />
                <h2 className="font-bold text-sm text-slate-900">
                  Restaurant, Plan &amp; Owner Credentials
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Restaurant ID (Auto-Generated)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={restaurant.code}
                    className="w-full rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-sm font-mono font-bold text-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    SaaS Plan
                  </label>
                  <select
                    value={planTier}
                    onChange={(e) => setPlanTier(e.target.value as PlanTier)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm font-semibold"
                  >
                    <option value="pos_only">{PLAN_LABELS.pos_only.title}</option>
                    <option value="pos_waiter_kds">{PLAN_LABELS.pos_waiter_kds.title}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Restaurant Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Primary Outlet Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={outletName}
                    onChange={(e) => setOutletName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Owner Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Owner Mobile Number
                  </label>
                  <input
                    type="tel"
                    value={ownerPhone}
                    onChange={(e) => setOwnerPhone(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Owner Login Email (Internal / Web Login)
                  </label>
                  <input
                    type="email"
                    required
                    value={ownerEmail}
                    onChange={(e) => setOwnerEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Monthly Price (₹) &amp; Status
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      value={monthlyPrice}
                      onChange={(e) => setMonthlyPrice(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm tabular-nums"
                    />
                    <select
                      value={subscriptionStatus}
                      onChange={(e) =>
                        setSubscriptionStatus(e.target.value as SubscriptionStatus)
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2.5 text-sm"
                    >
                      <option value="active">Active</option>
                      <option value="trial">Trial</option>
                      <option value="suspended">Suspended</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Current Owner Activation Password
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type={savedOwnerPassword ? (showSavedPass ? 'text' : 'password') : 'text'}
                      readOnly
                      value={savedOwnerPassword ?? 'Not recorded yet (set a new one →)'}
                      className={`flex-1 rounded-xl border px-3 py-2.5 text-sm font-mono ${
                        savedOwnerPassword
                          ? 'border-slate-200 bg-slate-100 text-slate-800'
                          : 'border-amber-200 bg-amber-50 text-amber-800 text-xs'
                      }`}
                    />
                    {savedOwnerPassword && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowSavedPass((v) => !v)}
                          title="Show / Hide Owner Password"
                          className="p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                        >
                          {showSavedPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(savedOwnerPassword);
                            setCopiedPass(true);
                            setTimeout(() => setCopiedPass(false), 1500);
                          }}
                          title="Copy Owner Password"
                          className="p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                        >
                          {copiedPass ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Change Owner Activation Password (min 6 chars)
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showNewPass ? 'text' : 'password'}
                        minLength={6}
                        value={newOwnerPassword}
                        onChange={(e) => setNewOwnerPassword(e.target.value)}
                        placeholder="New password (also syncs to POS PC)"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white pl-3.5 pr-10 py-2.5 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPass((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={savingPasswords || saving}
                      onClick={handleSavePasswordsNow}
                      className="px-3.5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      {savingPasswords ? 'Saving...' : 'Save Password'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Live POS PC Device Passwords (Two-Way Synced with Counter PC) */}
              <div className="mt-4 pt-4 border-t border-slate-100 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-800">
                      POS PC Lock &amp; Waiter Passwords (Synced from Client Device)
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Shows the exact Owner / Waiter password active on the restaurant&apos;s PC — even if changed locally by the owner.
                    </p>
                  </div>
                  {posPasswordUpdatedAt && (
                    <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
                      {posPasswordSource === 'client_pc' ? 'Changed on Client PC' : 'Set by Developer'} ·{' '}
                      {formatIst(posPasswordUpdatedAt)}
                    </span>
                  )}
                </div>

                {!vaultSchemaReady && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                    Vault table (`restaurant_owner_secrets`) is missing in Supabase. Run the Vault SQL migration so passwords save and sync across devices.
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      POS Counter Owner Password (Protected Tabs)
                    </label>
                    <div className="flex items-center gap-1.5 mb-2">
                      <input
                        type={posOwnerPassword ? (showPosOwnerPass ? 'text' : 'password') : 'text'}
                        readOnly
                        value={posOwnerPassword ?? 'Not synced from PC yet (default 1234)'}
                        className={`flex-1 rounded-xl border px-3 py-2 text-sm font-mono ${
                          posOwnerPassword
                            ? 'border-emerald-200 bg-emerald-50/50 text-slate-900 font-bold'
                            : 'border-slate-200 bg-slate-50 text-slate-500 text-xs'
                        }`}
                      />
                      {posOwnerPassword && (
                        <>
                          <button
                            type="button"
                            onClick={() => setShowPosOwnerPass((v) => !v)}
                            className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                          >
                            {showPosOwnerPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(posOwnerPassword);
                              setCopiedPosPass(true);
                              setTimeout(() => setCopiedPosPass(false), 1500);
                            }}
                            className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                          >
                            {copiedPosPass ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                          </button>
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newPosOwnerPassword}
                        onChange={(e) => setNewPosOwnerPassword(e.target.value)}
                        placeholder="Set new POS Owner PIN/Password"
                        className="flex-1 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        disabled={savingPasswords || saving}
                        onClick={handleSavePasswordsNow}
                        className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Push to PC
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      POS Waiter Access Password / PIN
                    </label>
                    <div className="flex items-center gap-1.5 mb-2">
                      <input
                        type={posAdminPassword ? (showPosAdminPass ? 'text' : 'password') : 'text'}
                        readOnly
                        value={posAdminPassword ?? 'Not synced from PC yet (default 1234)'}
                        className={`flex-1 rounded-xl border px-3 py-2 text-sm font-mono ${
                          posAdminPassword
                            ? 'border-slate-200 bg-slate-100 text-slate-900 font-bold'
                            : 'border-slate-200 bg-slate-50 text-slate-500 text-xs'
                        }`}
                      />
                      {posAdminPassword && (
                        <button
                          type="button"
                          onClick={() => setShowPosAdminPass((v) => !v)}
                          className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                        >
                          {showPosAdminPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newPosAdminPassword}
                        onChange={(e) => setNewPosAdminPassword(e.target.value)}
                        placeholder="Set new POS Waiter PIN"
                        className="flex-1 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        disabled={savingPasswords || saving}
                        onClick={handleSavePasswordsNow}
                        className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Push to PC
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Outlet, Tax & Receipt Settings */}
            <section className="ios-card rounded-3xl p-6 space-y-4">
              <h2 className="font-bold text-sm text-slate-900 border-b border-slate-100 pb-3">
                Outlet Address, GST &amp; Receipt Details
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">City</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">State</label>
                  <input
                    type="text"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Address</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Outlet Phone</label>
                  <input
                    type="text"
                    value={outletPhone}
                    onChange={(e) => setOutletPhone(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">GSTIN</label>
                  <input
                    type="text"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">FSSAI No</label>
                  <input
                    type="text"
                    value={fssaiNo}
                    onChange={(e) => setFssaiNo(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm font-mono"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Invoice Prefix</label>
                    <input
                      type="text"
                      value={invoicePrefix}
                      onChange={(e) => setInvoicePrefix(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Default GST (%)</label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={28}
                      disabled={gstMode === 'none'}
                      value={gstMode === 'none' ? '0' : defaultTaxRate}
                      onChange={(e) => setDefaultTaxRate(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm tabular-nums disabled:opacity-50"
                    />
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    GST Billing Type
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'none', title: 'No GST', sub: 'Non-GST / 0% Tax' },
                        { id: 'exclusive', title: 'GST Excluded', sub: '+GST added on bill' },
                        { id: 'inclusive', title: 'GST Included', sub: 'Tax inside menu price' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setGstMode(opt.id);
                          setTaxInclusive(opt.id === 'inclusive');
                        }}
                        className={`text-left px-3 py-2 rounded-xl border text-xs transition cursor-pointer ${
                          gstMode === opt.id
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <div className="font-semibold">{opt.title}</div>
                        <div className={`text-[11px] mt-0.5 ${gstMode === opt.id ? 'text-slate-300' : 'text-slate-500'}`}>
                          {opt.sub}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Thermal Receipt Footer
                  </label>
                  <input
                    type="text"
                    value={receiptFooter}
                    onChange={(e) => setReceiptFooter(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-3 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white text-xs font-semibold shadow-sm shadow-rose-500/25 active:scale-[0.98] transition cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Saving Changes...' : 'Save All Details'}
                </button>
              </div>
            </section>
          </div>

          {/* Right Column: Subscription Expiry, Unlock Code, PCs, Staff & Logs */}
          <div className="space-y-6">
            <section className="ios-card rounded-3xl p-5 space-y-4">
              <div className="flex items-center gap-2 text-indigo-700">
                <CalendarClock className="w-4 h-4" />
                <h2 className="font-bold text-sm text-slate-900">
                  6:00 AM Subscription Validity
                </h2>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs">
                <span className="text-slate-500">Current Cutoff:</span>{' '}
                <strong className="text-slate-900 block mt-0.5">
                  {formatIst(restaurant.plan_expires_at)}
                </strong>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Expiry Date (6:00 AM IST · Blank = No Expiry)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={planExpiresInput}
                    onChange={(e) => setPlanExpiresInput(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                  />
                  {planExpiresInput && (
                    <button
                      type="button"
                      onClick={() => setPlanExpiresInput('')}
                      className="px-2.5 py-2 rounded-xl border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-rose-500" />
                  Generate Offline Unlock Code (`DOM1-...`)
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['30', '90', '365'] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setCodeDays(d)}
                      className={`py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                        codeDays === d
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}
                    >
                      +{d}d
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={codeDeviceId}
                  onChange={(e) => setCodeDeviceId(e.target.value)}
                  placeholder="Optional Device ID (blank = any PC)"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-mono"
                />
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={unlockBusy}
                    onClick={() => handleGenerateCode(false)}
                    className="py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Code Only
                  </button>
                  <button
                    type="button"
                    disabled={unlockBusy}
                    onClick={() => handleGenerateCode(true)}
                    className="py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Extend &amp; Code
                  </button>
                </div>
                {unlockCode && (
                  <div className="p-3 rounded-2xl bg-indigo-50 border border-indigo-200 space-y-2">
                    <p className="text-[11px] font-mono break-all text-indigo-950">{unlockCode}</p>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(unlockCode);
                        setCopiedCode(true);
                        setTimeout(() => setCopiedCode(false), 1500);
                      }}
                      className="w-full py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      {copiedCode ? 'Copied DOM1 Code!' : 'Copy Unlock Code'}
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* Bound Windows PCs */}
            <section className="ios-card rounded-3xl p-5 space-y-3">
              <h2 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <Monitor className="w-4 h-4 text-indigo-600" />
                Bound Windows PCs ({terminals.length})
              </h2>
              {terminals.length === 0 ? (
                <p className="text-xs text-slate-500">No Windows POS terminals activated yet.</p>
              ) : (
                <div className="space-y-2">
                  {terminals.map((t) => (
                    <div
                      key={t.id}
                      className="p-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900">
                          {t.machine_hostname || t.terminal_name}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            t.is_active
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {t.is_active ? 'ACTIVE' : 'REVOKED'}
                        </span>
                      </div>
                      <p className="font-mono text-[10px] text-slate-500 break-all">
                        ID: {t.device_id}
                      </p>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleToggleTerminal(t)}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold hover:bg-slate-50 cursor-pointer"
                        >
                          {t.is_active ? 'Revoke' : 'Restore'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteTerminal(t)}
                          className="px-2.5 py-1 rounded-lg border border-rose-200 text-rose-600 text-[11px] font-semibold hover:bg-rose-50 cursor-pointer"
                        >
                          Unbind
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Staff Logins */}
            <section className="ios-card rounded-3xl p-5 space-y-3">
              <h2 className="font-bold text-sm text-slate-900">
                Staff &amp; Waiter/KDS Logins ({staff.length})
              </h2>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {staff.map((s) => (
                  <div
                    key={s.id}
                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 text-xs flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{s.full_name}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {s.email || s.phone || '—'} · PIN {s.pin_code}
                      </p>
                    </div>
                    <span className="uppercase text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200/80 text-slate-700 shrink-0">
                      {s.role}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            {/* Recent Audit Logs */}
            <section className="ios-card rounded-3xl p-5 space-y-3">
              <h2 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <History className="w-4 h-4 text-rose-500" />
                Audit History ({auditLogs.length})
              </h2>
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {auditLogs.map((l) => (
                  <div
                    key={l.id}
                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 text-[11px] space-y-0.5"
                  >
                    <div className="flex items-center justify-between">
                      <strong className="uppercase text-slate-800">{l.action}</strong>
                      <span className="text-slate-400">
                        {new Date(l.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    {l.reason && <p className="text-slate-600">{l.reason}</p>}
                  </div>
                ))}
              </div>
            </section>
          </div>
        </form>
      </main>
    </div>
  );
}

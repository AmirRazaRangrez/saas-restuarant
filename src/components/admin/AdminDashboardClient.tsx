'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Building2,
  CalendarClock,
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Lock,
  Monitor,
  PauseCircle,
  Phone,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { SignOutButton } from '@/components/shared/SignOutButton';
import {
  PLAN_LABELS,
  type Outlet,
  type PlanTier,
  type PosTerminal,
  type Restaurant,
  type ServiceAuditLog,
  type SubscriptionStatus,
} from '@/types/pos';

interface AdminTenantsPayload {
  restaurants?: Restaurant[];
  outlets?: Outlet[];
  staff?: StaffSummary[];
  auditLogs?: ServiceAuditLog[];
  terminals?: PosTerminal[];
  terminalsSchemaReady?: boolean;
  vaultSchemaReady?: boolean;
}

async function readJson<T = Record<string, unknown>>(
  res: Response
): Promise<T & { error?: string }> {
  return (await res.json()) as T & { error?: string };
}

interface StaffSummary {
  id: number;
  restaurant_id: number;
  outlet_id: number;
  full_name: string;
  email: string | null;
  role: string;
  is_active: boolean;
}

interface ProvisionedCredentials {
  restaurantName: string;
  code: string;
  planTier: PlanTier;
  ownerName: string;
  ownerPhone: string;
  email: string;
  password: string;
  pinCode: string;
}

export function AdminDashboardClient({ adminEmail }: { adminEmail: string }) {
  const router = useRouter();
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [staff, setStaff] = useState<StaffSummary[]>([]);
  const [auditLogs, setAuditLogs] = useState<ServiceAuditLog[]>([]);
  const [terminals, setTerminals] = useState<PosTerminal[]>([]);
  const [terminalsSchemaReady, setTerminalsSchemaReady] = useState(true);
  const [vaultSchemaReady, setVaultSchemaReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [planFilter, setPlanFilter] = useState<'all' | PlanTier>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SubscriptionStatus | 'expired'>('all');
  const [error, setError] = useState<string | null>(null);

  // Create restaurant modal (7 core fields)
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [restaurantName, setRestaurantName] = useState('');
  const [outletName, setOutletName] = useState('Main Branch');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [showCreateOwnerPass, setShowCreateOwnerPass] = useState(false);
  const [planTier, setPlanTier] = useState<PlanTier>('pos_waiter_kds');
  const [gstBillingMode, setGstBillingMode] = useState<'none' | 'exclusive' | 'inclusive'>('none');
  const [gstRateInput, setGstRateInput] = useState('5');
  const [gstinInput, setGstinInput] = useState('');
  const [validityPreset, setValidityPreset] = useState<'30' | '90' | '365' | 'custom' | 'unlimited'>('30');
  const [planExpiresDate, setPlanExpiresDate] = useState('');
  const [nowMs, setNowMs] = useState<number>(0);

  // Developer Settings modal
  const [showDevSettings, setShowDevSettings] = useState(false);
  const [devPassword, setDevPassword] = useState('');
  const [devPasswordUpdatedAt, setDevPasswordUpdatedAt] = useState<string | null>(null);
  const [devPasswordSource, setDevPasswordSource] = useState<'database' | 'env'>('env');
  const [devPasswordSchemaReady, setDevPasswordSchemaReady] = useState(true);
  const [offlineFallbackKey, setOfflineFallbackKey] = useState('');
  const [showCurrentDevPass, setShowCurrentDevPass] = useState(false);
  const [newDevPassword, setNewDevPassword] = useState('');
  const [showNewDevPass, setShowNewDevPass] = useState(false);
  const [devSettingsBusy, setDevSettingsBusy] = useState(false);
  const [devSettingsNotice, setDevSettingsNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedDevPass, setCopiedDevPass] = useState(false);

  // Expiry & Offline Unlock modal
  const [licenseTarget, setLicenseTarget] = useState<Restaurant | null>(null);
  const [licenseDays, setLicenseDays] = useState<'30' | '90' | '365' | 'custom'>('30');
  const [licenseDate, setLicenseDate] = useState('');
  const [licenseDeviceId, setLicenseDeviceId] = useState('');
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [generatedExpiryIso, setGeneratedExpiryIso] = useState<string | null>(null);
  const [licenseBusy, setLicenseBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Generated credentials popup
  const [credentials, setCredentials] = useState<ProvisionedCredentials | null>(null);
  const [copied, setCopied] = useState(false);

  // Kill switch modal
  const [stopTarget, setStopTarget] = useState<Restaurant | null>(null);
  const [stopReason, setStopReason] = useState(
    'Subscription payment overdue. Please contact SaaS support to reactivate.'
  );
  const [busyId, setBusyId] = useState<number | null>(null);

  // Audit logs & Terminals drawers
  const [showLogs, setShowLogs] = useState(false);
  const [showTerminals, setShowTerminals] = useState(false);
  const [terminalRestaurantFilter, setTerminalRestaurantFilter] = useState<number | 'all'>('all');
  const [busyTerminalId, setBusyTerminalId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/restaurants');
      const data = await readJson<AdminTenantsPayload>(res);
      if (!res.ok) {
        setError(data.error ?? 'Failed to load SaaS tenants');
      } else {
        setRestaurants(data.restaurants ?? []);
        setOutlets(data.outlets ?? []);
        setStaff(data.staff ?? []);
        setAuditLogs(data.auditLogs ?? []);
        setTerminals(data.terminals ?? []);
        setTerminalsSchemaReady(data.terminalsSchemaReady !== false);
        setVaultSchemaReady(data.vaultSchemaReady !== false);
        setNowMs(Date.now());
      }
    } catch {
      setError('Network error loading tenants');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/restaurants')
      .then(async (res) => {
        const data = await readJson<AdminTenantsPayload>(res);
        if (!active) return;
        if (!res.ok) {
          setError(data.error ?? 'Failed to load SaaS tenants');
        } else {
          setRestaurants(data.restaurants ?? []);
          setOutlets(data.outlets ?? []);
          setStaff(data.staff ?? []);
          setAuditLogs(data.auditLogs ?? []);
          setTerminals(data.terminals ?? []);
          setTerminalsSchemaReady(data.terminalsSchemaReady !== false);
          setVaultSchemaReady(data.vaultSchemaReady !== false);
          setNowMs(Date.now());
        }
      })
      .catch(() => {
        if (active) setError('Network error loading tenants');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredRestaurants = useMemo(() => {
    const isRowExpired = (r: Restaurant) =>
      Boolean(r.plan_expires_at && new Date(r.plan_expires_at).getTime() <= nowMs);

    return restaurants.filter((r) => {
      if (planFilter !== 'all' && r.plan_tier !== planFilter) return false;
      const expired = isRowExpired(r);
      const stopped = r.subscription_status === 'suspended' || r.subscription_status === 'cancelled';
      if (statusFilter === 'expired') {
        if (!expired || stopped) return false;
      } else if (statusFilter === 'active') {
        if (r.subscription_status !== 'active' || expired) return false;
      } else if (statusFilter !== 'all' && r.subscription_status !== statusFilter) {
        return false;
      }
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        r.name.toLowerCase().includes(q) ||
        r.code.toLowerCase().includes(q) ||
        r.owner_name.toLowerCase().includes(q) ||
        (r.owner_phone ?? '').toLowerCase().includes(q) ||
        r.owner_email.toLowerCase().includes(q)
      );
    });
  }, [restaurants, planFilter, statusFilter, search, nowMs]);

  const stats = useMemo(() => {
    const isRowExpired = (r: Restaurant) =>
      Boolean(r.plan_expires_at && new Date(r.plan_expires_at).getTime() <= nowMs);
    const activeCount = restaurants.filter(
      (r) => (r.subscription_status === 'active' || r.subscription_status === 'trial') && !isRowExpired(r)
    ).length;
    const suspendedCount = restaurants.filter(
      (r) => r.subscription_status === 'suspended' || r.subscription_status === 'cancelled'
    ).length;
    const expiredCount = restaurants.filter(
      (r) =>
        isRowExpired(r) &&
        r.subscription_status !== 'suspended' &&
        r.subscription_status !== 'cancelled'
    ).length;
    const plan1Count = restaurants.filter((r) => r.plan_tier === 'pos_only').length;
    const plan2Count = restaurants.filter((r) => r.plan_tier === 'pos_waiter_kds').length;
    return {
      total: restaurants.length,
      activeCount,
      suspendedCount,
      expiredCount,
      plan1Count,
      plan2Count,
    };
  }, [restaurants, nowMs]);

  async function handleCreateRestaurant(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (ownerPassword.trim().length < 6) {
      setError('Owner Password must be at least 6 characters.');
      return;
    }
    setCreating(true);
    try {
      const res = await fetch('/api/admin/restaurants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planTier,
          restaurantName,
          outletName: outletName.trim() || 'Main Branch',
          ownerName,
          ownerPhone,
          ownerPassword: ownerPassword.trim(),
          subscriptionStatus: 'active',
          ...(validityPreset === 'custom' && planExpiresDate
            ? { planExpiresDate }
            : validityPreset !== 'unlimited'
            ? { validityDays: Number(validityPreset) }
            : {}),
          monthlyPrice: planTier === 'pos_only' ? 999 : 1499,
          taxRate: gstBillingMode === 'none' ? 0 : Math.max(0, Number(gstRateInput) || 5),
          taxInclusive: gstBillingMode === 'inclusive',
          gstin: gstBillingMode === 'none' ? '' : gstinInput.trim(),
          seedDemoData: true,
        }),
      });
      const json = await readJson<{
        restaurant: Restaurant;
        credentials: {
          ownerPhone?: string | null;
          email: string;
          password: string;
          pinCode: string;
        };
      }>(res);
      if (!res.ok) {
        setError(json.error ?? 'Failed to create restaurant');
        setCreating(false);
        return;
      }

      setCredentials({
        restaurantName: json.restaurant.name,
        code: json.restaurant.code,
        planTier: json.restaurant.plan_tier,
        ownerName: json.restaurant.owner_name,
        ownerPhone: json.credentials.ownerPhone || json.restaurant.owner_phone || '',
        email: json.credentials.email,
        password: json.credentials.password,
        pinCode: json.credentials.pinCode,
      });

      setShowCreate(false);
      setRestaurantName('');
      setOutletName('Main Branch');
      setOwnerName('');
      setOwnerPhone('');
      setOwnerPassword('');
      setShowCreateOwnerPass(false);
      setValidityPreset('30');
      setPlanExpiresDate('');
      setGstBillingMode('none');
      setGstRateInput('5');
      setGstinInput('');
      await loadData();
    } catch {
      setError('Failed to provision restaurant');
    } finally {
      setCreating(false);
    }
  }

  async function openDeveloperSettings() {
    setShowDevSettings(true);
    setDevSettingsNotice(null);
    setNewDevPassword('');
    setShowCurrentDevPass(false);
    setShowNewDevPass(false);
    setCopiedDevPass(false);
    setDevSettingsBusy(true);
    try {
      const res = await fetch('/api/admin/developer-settings');
      const json = await readJson<{
        developerPassword: string;
        updatedAt: string | null;
        source: 'database' | 'env';
        schemaReady: boolean;
        offlineFallbackKey: string;
      }>(res);
      if (!res.ok) {
        setDevSettingsNotice({ type: 'error', text: json.error ?? 'Unable to load developer password.' });
      } else {
        setDevPassword(json.developerPassword ?? '');
        setDevPasswordUpdatedAt(json.updatedAt ?? null);
        setDevPasswordSource(json.source ?? 'env');
        setDevPasswordSchemaReady(json.schemaReady !== false);
        setOfflineFallbackKey(json.offlineFallbackKey ?? '');
      }
    } catch {
      setDevSettingsNotice({ type: 'error', text: 'Network error loading Developer Settings.' });
    } finally {
      setDevSettingsBusy(false);
    }
  }

  async function handleSaveDeveloperPassword(e: React.FormEvent) {
    e.preventDefault();
    if (newDevPassword.trim().length < 6) {
      setDevSettingsNotice({ type: 'error', text: 'New Developer Password must be at least 6 characters.' });
      return;
    }
    setDevSettingsBusy(true);
    setDevSettingsNotice(null);
    try {
      const res = await fetch('/api/admin/developer-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ developerPassword: newDevPassword.trim() }),
      });
      const json = await readJson<{ developerPassword: string; updatedAt: string }>(res);
      if (!res.ok) {
        setDevSettingsNotice({ type: 'error', text: json.error ?? 'Failed to update Developer Password.' });
      } else {
        setDevPassword(json.developerPassword);
        setDevPasswordUpdatedAt(json.updatedAt);
        setDevPasswordSource('database');
        setDevPasswordSchemaReady(true);
        setNewDevPassword('');
        setDevSettingsNotice({
          type: 'success',
          text: 'Developer Password updated! All online POS terminals will use it right away.',
        });
        await loadData();
      }
    } finally {
      setDevSettingsBusy(false);
    }
  }

  async function handleToggleService(
    restaurant: Restaurant,
    nextStatus: 'active' | 'suspended',
    reason?: string
  ) {
    setBusyId(restaurant.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/restaurants/${restaurant.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscriptionStatus: nextStatus,
          serviceStoppedReason: nextStatus === 'suspended' ? reason : null,
        }),
      });
      const json = await readJson(res);
      if (!res.ok) {
        setError(json.error ?? 'Failed to update status');
      } else {
        setStopTarget(null);
        await loadData();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleSwitchPlan(restaurant: Restaurant, nextPlan: PlanTier) {
    if (restaurant.plan_tier === nextPlan) return;
    setBusyId(restaurant.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/restaurants/${restaurant.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planTier: nextPlan }),
      });
      const json = await readJson(res);
      if (!res.ok) {
        setError(json.error ?? 'Failed to change plan');
      } else {
        await loadData();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteRestaurant(restaurant: Restaurant) {
    if (
      !window.confirm(
        `Permanently delete "${restaurant.name}" (${restaurant.code}) and its login accounts?`
      )
    ) {
      return;
    }
    setBusyId(restaurant.id);
    try {
      const res = await fetch(`/api/admin/restaurants/${restaurant.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const json = await readJson(res);
        setError(json.error ?? 'Delete failed');
      } else {
        await loadData();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleTerminal(term: PosTerminal, nextActive: boolean) {
    setBusyTerminalId(term.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/terminals/${term.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isActive: nextActive,
          revokedReason: nextActive ? null : 'Revoked remotely from SaaS Admin Console.',
        }),
      });
      const json = await readJson(res);
      if (!res.ok) {
        setError(json.error ?? 'Failed to update terminal');
      } else {
        await loadData();
      }
    } finally {
      setBusyTerminalId(null);
    }
  }

  async function handleDeleteTerminal(term: PosTerminal) {
    if (!window.confirm(`Remove desktop terminal "${term.terminal_name}" (${term.machine_hostname ?? term.device_id}) from Supabase? The PC will require Admin re-activation.`)) {
      return;
    }
    setBusyTerminalId(term.id);
    try {
      const res = await fetch(`/api/admin/terminals/${term.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const json = await readJson(res);
        setError(json.error ?? 'Failed to delete terminal');
      } else {
        await loadData();
      }
    } finally {
      setBusyTerminalId(null);
    }
  }

  async function handleGenerateUnlockCode(updateOnlineExpiry: boolean) {
    if (!licenseTarget) return;
    setLicenseBusy(true);
    setError(null);
    setCopiedCode(false);
    try {
      const res = await fetch('/api/admin/license-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: licenseTarget.id,
          deviceId: licenseDeviceId.trim(),
          ...(licenseDays === 'custom' && licenseDate
            ? { expiryDate: licenseDate }
            : { extendDays: Number(licenseDays) || 30 }),
          updateOnlineExpiry,
        }),
      });
      const json = await readJson<{ unlockCode: string; expiresAtIso: string }>(res);
      if (!res.ok) {
        setError(json.error ?? 'Failed to generate Dominal Unlock Code');
      } else {
        setGeneratedCode(json.unlockCode);
        setGeneratedExpiryIso(json.expiresAtIso);
        await loadData();
      }
    } finally {
      setLicenseBusy(false);
    }
  }

  async function handleClearExpiry(restaurant: Restaurant) {
    setBusyId(restaurant.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/restaurants/${restaurant.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planExpiresAt: null }),
      });
      if (res.ok) {
        setLicenseTarget(null);
        await loadData();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleQuickExtendDays(restaurant: Restaurant, days = 30) {
    setBusyId(restaurant.id);
    setError(null);
    try {
      const res = await fetch('/api/admin/license-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: restaurant.id,
          extendDays: days,
          updateOnlineExpiry: true,
        }),
      });
      const json = await readJson(res);
      if (!res.ok) {
        setError(json.error ?? `Failed to extend ${restaurant.code}`);
      } else {
        await loadData();
      }
    } finally {
      setBusyId(null);
    }
  }

  function copyCredentials() {
    if (!credentials) return;
    const text = [
      `Restaurant: ${credentials.restaurantName}`,
      `Restaurant ID: ${credentials.code}`,
      `Owner: ${credentials.ownerName} (${credentials.ownerPhone})`,
      `Owner Password: ${credentials.password}`,
      `Plan: ${PLAN_LABELS[credentials.planTier].title}`,
    ].join('\n');
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="min-h-screen bg-[#F5F6FA]">
      {/* Top Frosted SaaS Admin Bar */}
      <header className="ios-glass border-b border-slate-900/[0.07] text-slate-900 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-rose-500 to-rose-600 flex items-center justify-center shadow-sm shadow-rose-500/25">
              <UtensilsCrossed className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm tracking-tight text-slate-900">
                  Dominal SaaS Control
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200/80">
                  Super Admin
                </span>
              </div>
              <p className="text-[11px] font-medium text-slate-500">{adminEmail}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openDeveloperSettings}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/90 active:scale-[0.97] transition cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5 text-rose-500" />
              Developer Settings
            </button>
            <button
              type="button"
              onClick={() => {
                setTerminalRestaurantFilter('all');
                setShowTerminals(true);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/90 active:scale-[0.97] transition cursor-pointer"
            >
              <Monitor className="w-3.5 h-3.5 text-indigo-500" />
              PC Terminals ({terminals.length})
            </button>
            <button
              type="button"
              onClick={() => setShowLogs(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/90 active:scale-[0.97] transition cursor-pointer"
            >
              <History className="w-3.5 h-3.5 text-slate-500" />
              Audit Logs
            </button>
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/90 active:scale-[0.97] transition cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white shadow-sm shadow-rose-500/25 active:scale-[0.97] transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              New Restaurant Account
            </button>
            <SignOutButton />
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {!vaultSchemaReady && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>One DB step pending:</strong> Vault tables (<code className="font-mono">saas_developer_settings</code> / <code className="font-mono">restaurant_owner_secrets</code>) are not in Supabase yet. Run{' '}
              <code className="font-mono">supabase/migrations/20261219094500_developer_settings_vault.sql</code> inside Supabase SQL Editor so changing Developer Password and revealing Owner Passwords persist across sessions.
            </div>
          </div>
        )}

        {!terminalsSchemaReady && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>One DB step pending:</strong> Table <code className="font-mono">public.pos_terminals</code> is not in Supabase yet. Run{' '}
              <code className="font-mono">supabase/migrations/20261218114147_desktop_pos_terminals.sql</code> in Supabase SQL Editor so Windows <code>.exe</code> terminals save and verify against Supabase.
            </div>
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
          <div className="ios-card rounded-3xl p-4 sm:p-5">
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Total Restaurants
            </p>
            <p className="text-3xl font-extrabold tracking-tight text-slate-900 mt-1.5 tabular-nums">
              {stats.total}
            </p>
          </div>
          <div className="ios-card rounded-3xl p-4 sm:p-5 border-emerald-200/80 bg-gradient-to-br from-emerald-50/50 to-white">
            <p className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">
              Active Services
            </p>
            <p className="text-3xl font-extrabold tracking-tight text-emerald-600 mt-1.5 tabular-nums">
              {stats.activeCount}
            </p>
          </div>
          <div className="ios-card rounded-3xl p-4 sm:p-5 border-rose-200/80 bg-gradient-to-br from-rose-50/50 to-white">
            <p className="text-[11px] font-bold text-rose-700 uppercase tracking-wider">
              Stopped / Expired
            </p>
            <div className="flex items-baseline gap-2 mt-1.5">
              <p className="text-3xl font-extrabold tracking-tight text-rose-600 tabular-nums">
                {stats.suspendedCount + stats.expiredCount}
              </p>
              {stats.expiredCount > 0 && (
                <span className="text-[11px] font-bold text-rose-600">
                  ({stats.expiredCount} expired)
                </span>
              )}
            </div>
          </div>
          <div className="ios-card rounded-3xl p-4 sm:p-5">
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Plan 1 (POS Only)
            </p>
            <p className="text-3xl font-extrabold tracking-tight text-slate-900 mt-1.5 tabular-nums">
              {stats.plan1Count}
            </p>
          </div>
          <div className="ios-card rounded-3xl p-4 sm:p-5 border-indigo-200/80 bg-gradient-to-br from-indigo-50/50 to-white">
            <p className="text-[11px] font-bold text-indigo-700 uppercase tracking-wider">
              Plan 2 (POS+Waiter+KDS)
            </p>
            <p className="text-3xl font-extrabold tracking-tight text-indigo-600 mt-1.5 tabular-nums">
              {stats.plan2Count}
            </p>
          </div>
        </div>

        {/* Filters */}
        <div className="ios-card rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search restaurant name, code (REST-...), owner name or email..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-100/85 hover:bg-slate-100 focus:bg-white border border-transparent focus:border-rose-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/15 transition"
            />
          </div>
          <div className="flex items-center gap-2">
            <select
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value as 'all' | PlanTier)}
              className="rounded-xl border border-slate-200/90 px-3 py-2 text-xs font-semibold bg-slate-50/80 hover:bg-white cursor-pointer"
            >
              <option value="all">All Plans</option>
              <option value="pos_only">Plan 1 · Only POS</option>
              <option value="pos_waiter_kds">Plan 2 · POS + Waiter + KDS</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | SubscriptionStatus | 'expired')}
              className="rounded-xl border border-slate-200/90 px-3 py-2 text-xs font-semibold bg-slate-50/80 hover:bg-white cursor-pointer"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active (Live)</option>
              <option value="expired">Expired (Needs Renewal)</option>
              <option value="trial">Trial</option>
              <option value="suspended">Suspended (Stopped)</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        {/* Tenants Table */}
        <div className="ios-card rounded-3xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="py-3.5 px-5">Restaurant / Code</th>
                  <th className="py-3.5 px-4">Owner & Outlet</th>
                  <th className="py-3.5 px-4">Plan Tier (Switch Anytime)</th>
                  <th className="py-3.5 px-4">Service Status</th>
                  <th className="py-3.5 px-5 text-right">Service Kill-Switch & Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-14 text-center text-slate-500 text-xs">
                      Loading restaurant accounts...
                    </td>
                  </tr>
                ) : filteredRestaurants.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-14 text-center text-slate-500 text-xs">
                      No restaurants yet. Click <strong>New Restaurant Account</strong> to provision
                      your first customer!
                    </td>
                  </tr>
                ) : (
                  filteredRestaurants.map((rest) => {
                    const restOutlets = outlets.filter((o) => o.restaurant_id === rest.id);
                    const restStaff = staff.filter((s) => s.restaurant_id === rest.id);
                    const isStopped =
                      rest.subscription_status === 'suspended' ||
                      rest.subscription_status === 'cancelled';
                    const isExpired = Boolean(
                      nowMs > 0 &&
                        rest.plan_expires_at &&
                        new Date(rest.plan_expires_at).getTime() <= nowMs
                    );

                    return (
                      <tr
                        key={rest.id}
                        onClick={() => router.push(`/admin/restaurants/${rest.id}`)}
                        title="Click to view & edit all restaurant details"
                        className="hover:bg-slate-50/90 transition cursor-pointer group"
                      >
                        <td className="py-4 px-5">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center shrink-0 group-hover:bg-rose-600 group-hover:text-white transition">
                              <Building2 className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="font-bold text-slate-900 tracking-tight truncate">
                                  {rest.name}
                                </p>
                                <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-rose-500 transition shrink-0" />
                              </div>
                              <p className="text-[11px] font-mono font-semibold text-slate-500">
                                {rest.code}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-4 px-4 text-xs">
                          <p className="font-semibold text-slate-800">{rest.owner_name}</p>
                          <p className="text-slate-500 flex items-center gap-1 mt-0.5">
                            <Phone className="w-3 h-3 text-slate-400" />
                            {rest.owner_phone || rest.owner_email}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            <span className="text-[11px] text-slate-400">
                              {restOutlets[0]?.name ?? 'Outlet'} · {restStaff.length} staff
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setTerminalRestaurantFilter(rest.id);
                                setShowTerminals(true);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/80 text-[10px] font-bold hover:bg-indigo-100 cursor-pointer"
                            >
                              <Monitor className="w-3 h-3" />
                              {terminals.filter((t) => t.restaurant_id === rest.id).length} PC
                            </button>
                          </div>
                        </td>
                        <td className="py-4 px-4" onClick={(e) => e.stopPropagation()}>
                          <select
                            disabled={busyId === rest.id}
                            value={rest.plan_tier}
                            onChange={(e) =>
                              handleSwitchPlan(rest, e.target.value as PlanTier)
                            }
                            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                              rest.plan_tier === 'pos_waiter_kds'
                                ? 'bg-indigo-50 border-indigo-200/90 text-indigo-700'
                                : 'bg-slate-100 border-slate-200/90 text-slate-700'
                            }`}
                          >
                            <option value="pos_only">Plan 1 · Only POS</option>
                            <option value="pos_waiter_kds">Plan 2 · POS + Waiter + KDS</option>
                          </select>
                          {Number(rest.monthly_price) > 0 && (
                            <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                              ₹{Number(rest.monthly_price).toLocaleString('en-IN')}/mo
                            </p>
                          )}
                        </td>
                        <td className="py-4 px-4">
                          <div className="flex flex-col items-start gap-1">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                                isStopped || isExpired
                                  ? 'bg-rose-50 text-rose-700 border-rose-200/80'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  isStopped || isExpired ? 'bg-rose-500' : 'bg-emerald-500'
                                }`}
                              />
                              {isExpired ? 'EXPIRED' : rest.subscription_status.toUpperCase()}
                            </span>
                            {rest.plan_expires_at ? (
                              <span className="text-[11px] text-slate-500 tabular-nums">
                                Ends{' '}
                                {new Date(rest.plan_expires_at).toLocaleDateString('en-IN', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                  timeZone: 'Asia/Kolkata',
                                })}{' '}
                                · 6:00 AM IST
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400">No expiry set</span>
                            )}
                            {isStopped && rest.service_stopped_reason && (
                              <p
                                title={rest.service_stopped_reason}
                                className="text-[11px] text-rose-600 max-w-[220px] truncate"
                              >
                                {rest.service_stopped_reason}
                              </p>
                            )}
                          </div>
                        </td>
                        <td className="py-4 px-5 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-2">
                            {isExpired && !isStopped && (
                              <button
                                type="button"
                                disabled={busyId === rest.id}
                                onClick={() => handleQuickExtendDays(rest, 30)}
                                title="Extend validity +30 days (6:00 AM IST) right away"
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold active:scale-[0.97] transition cursor-pointer disabled:opacity-50"
                              >
                                +30d Extend
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setLicenseTarget(rest);
                                setLicenseDays('30');
                                setLicenseDate('');
                                setLicenseDeviceId('');
                                setGeneratedCode(null);
                                setGeneratedExpiryIso(null);
                                setCopiedCode(false);
                              }}
                              title="Extend 6:00 AM Expiry / Generate Offline Unlock Code"
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 text-xs font-semibold active:scale-[0.97] transition cursor-pointer"
                            >
                              <CalendarClock className="w-3.5 h-3.5" />
                              Unlock / Expiry
                            </button>
                            {isStopped ? (
                              <button
                                type="button"
                                disabled={busyId === rest.id}
                                onClick={() => handleToggleService(rest, 'active')}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-700 hover:to-emerald-600 text-white text-xs font-semibold shadow-xs active:scale-[0.97] transition cursor-pointer disabled:opacity-50"
                              >
                                <PlayCircle className="w-3.5 h-3.5" />
                                Resume Service
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busyId === rest.id}
                                onClick={() => {
                                  setStopTarget(rest);
                                  setStopReason(
                                    'Service paused by SaaS administrator. Please settle your subscription to resume.'
                                  );
                                }}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white text-xs font-semibold shadow-xs active:scale-[0.97] transition cursor-pointer disabled:opacity-50"
                              >
                                <PauseCircle className="w-3.5 h-3.5" />
                                Stop Service
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyId === rest.id}
                              onClick={() => handleDeleteRestaurant(rest)}
                              title="Delete Restaurant"
                              className="p-2 rounded-xl border border-slate-200/90 bg-white text-slate-400 hover:text-rose-600 hover:border-rose-200 transition cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>

      {/* Modal: Create Restaurant Account */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[92vh] overflow-y-auto shadow-2xl border border-slate-200/80">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 ios-glass z-10">
              <div>
                <h2 className="font-bold text-slate-900 tracking-tight">
                  Generate New Restaurant Account
                </h2>
                <p className="text-xs text-slate-500">
                  Creates restaurant tenant, primary outlet, owner login, and optional starter menu
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-2 rounded-full hover:bg-slate-100 text-slate-500 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRestaurant} className="p-6 space-y-5">
              {error && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-between gap-2">
                  <span>{error}</span>
                  <button type="button" onClick={() => setError(null)} className="cursor-pointer shrink-0">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* 1. Select SaaS Plan */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                  1. Select SaaS Plan *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(['pos_only', 'pos_waiter_kds'] as PlanTier[]).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setPlanTier(tier)}
                      className={`text-left p-4 rounded-2xl border active:scale-[0.98] transition cursor-pointer ${
                        planTier === tier
                          ? 'border-rose-500 bg-rose-50/70 ring-1 ring-rose-500/20'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-slate-900">
                          {PLAN_LABELS[tier].title}
                        </span>
                        {planTier === tier && (
                          <ShieldCheck className="w-4 h-4 text-rose-600" />
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        {PLAN_LABELS[tier].subtitle}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* 2. Restaurant Name * */}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    2. Restaurant Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={restaurantName}
                    onChange={(e) => setRestaurantName(e.target.value)}
                    placeholder="Spice Garden Kitchen"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/15 focus:border-rose-400"
                  />
                </div>

                {/* 3. Outlet Name */}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    3. Outlet Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={outletName}
                    onChange={(e) => setOutletName(e.target.value)}
                    placeholder="Main Branch"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/15 focus:border-rose-400"
                  />
                </div>

                {/* 4. Owner Full Name */}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    4. Owner Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="Rahul Sharma"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/15 focus:border-rose-400"
                  />
                </div>

                {/* 5. Owner Mobile Number */}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    5. Owner Mobile Number *
                  </label>
                  <input
                    type="tel"
                    required
                    minLength={6}
                    value={ownerPhone}
                    onChange={(e) => setOwnerPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/15 focus:border-rose-400"
                  />
                </div>

                {/* 6. Owner Password */}
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    6. Owner Password * <span className="font-normal text-slate-400">(Same password will be entered on Restaurant PC)</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showCreateOwnerPass ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={ownerPassword}
                      onChange={(e) => setOwnerPassword(e.target.value)}
                      placeholder="Min 6 characters"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white pl-3.5 pr-10 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/15 focus:border-rose-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCreateOwnerPass((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showCreateOwnerPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* 7. Subscription Validity */}
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    7. Subscription Validity (Locks at 6:00 AM on End Date)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        { id: '30', label: '30 Days' },
                        { id: '90', label: '90 Days' },
                        { id: '365', label: '1 Year' },
                        { id: 'unlimited', label: 'No Expiry' },
                        { id: 'custom', label: 'Pick Date' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setValidityPreset(opt.id)}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                          validityPreset === opt.id
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    {validityPreset === 'custom' && (
                      <input
                        type="date"
                        required
                        value={planExpiresDate}
                        onChange={(e) => setPlanExpiresDate(e.target.value)}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                      />
                    )}
                  </div>
                </div>

                {/* 8. GST Billing Configuration */}
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    8. GST Billing Mode <span className="font-normal text-slate-400">(Synced automatically to client POS)</span>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'none', title: 'No GST', sub: 'Non-GST / 0% Tax' },
                        { id: 'exclusive', title: 'GST Excluded', sub: '+GST added on top of bill' },
                        { id: 'inclusive', title: 'GST Included', sub: 'Tax already inside menu rate' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setGstBillingMode(opt.id)}
                        className={`text-left px-3 py-2.5 rounded-xl border text-xs transition cursor-pointer ${
                          gstBillingMode === opt.id
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <div className="font-semibold">{opt.title}</div>
                        <div className={`text-[11px] mt-0.5 ${gstBillingMode === opt.id ? 'text-slate-300' : 'text-slate-500'}`}>
                          {opt.sub}
                        </div>
                      </button>
                    ))}
                  </div>
                  {gstBillingMode !== 'none' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">GST % (Split CGST + SGST)</label>
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          max={28}
                          value={gstRateInput}
                          onChange={(e) => setGstRateInput(e.target.value)}
                          placeholder="5"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2 text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">GSTIN (Optional)</label>
                        <input
                          type="text"
                          value={gstinInput}
                          onChange={(e) => setGstinInput(e.target.value.toUpperCase())}
                          placeholder="24ABCDE1234F1Z5"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2 text-xs font-mono uppercase"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-[11px] text-slate-500">
                Restaurant ID (<span className="font-mono font-semibold text-slate-700">REST-XXXXX</span>) and starter menu/tables are created automatically. Click the restaurant row anytime afterwards to edit GSTIN, City, Price, Email, or Terminals.
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white text-xs font-semibold shadow-sm shadow-rose-500/25 active:scale-[0.98] transition cursor-pointer disabled:opacity-60"
                >
                  {creating ? 'Registering Restaurant...' : 'Register Restaurant & Generate ID'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Generated Credentials */}
      {credentials && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-emerald-200/80 space-y-4">
            <div className="flex items-center gap-3 text-emerald-700">
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-base text-slate-900 tracking-tight">
                  Restaurant Account Provisioned!
                </h3>
                <p className="text-xs text-slate-500">
                  Share these credentials with {credentials.restaurantName}
                </p>
              </div>
            </div>

            <div className="bg-slate-50/90 border border-slate-200/80 rounded-2xl p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200/80">
                <span className="text-slate-500 font-semibold">Restaurant ID (Enter on POS PC)</span>
                <strong className="font-mono text-base text-rose-600">{credentials.code}</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Owner Password</span>
                <strong className="font-mono text-slate-900">{credentials.password}</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Owner &amp; Mobile</span>
                <strong className="text-slate-900">
                  {credentials.ownerName} {credentials.ownerPhone ? `· ${credentials.ownerPhone}` : ''}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Plan</span>
                <strong className="text-slate-900">{PLAN_LABELS[credentials.planTier].title}</strong>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={copyCredentials}
                className="flex-1 inline-flex items-center justify-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold py-2.5 rounded-2xl active:scale-[0.98] transition cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copied Credentials!' : 'Copy Login Details'}
              </button>
              <button
                type="button"
                onClick={() => setCredentials(null)}
                className="px-4 py-2.5 rounded-2xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Stop Service Kill-Switch */}
      {stopTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-rose-200/80 space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="w-10 h-10 rounded-2xl bg-rose-50 flex items-center justify-center shrink-0">
                <PauseCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-base text-slate-900 tracking-tight">
                  Stop Service for {stopTarget.name}?
                </h3>
                <p className="text-xs text-slate-500">
                  Database RLS & active terminals will lock immediately.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                Suspension Message Shown to Restaurant Staff
              </label>
              <textarea
                rows={3}
                value={stopReason}
                onChange={(e) => setStopReason(e.target.value)}
                className="w-full rounded-2xl border border-slate-200 bg-slate-50/70 focus:bg-white p-3 text-xs focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStopTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === stopTarget.id}
                onClick={() => handleToggleService(stopTarget, 'suspended', stopReason)}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white text-xs font-semibold active:scale-[0.98] transition cursor-pointer disabled:opacity-50"
              >
                Confirm Stop Service
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Drawer: Registered PC Terminals */}
      {showTerminals && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex justify-end">
          <div className="w-full max-w-lg bg-white h-full overflow-y-auto p-6 shadow-2xl border-l border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <div>
                <h3 className="font-bold text-slate-900 flex items-center gap-2 tracking-tight">
                  <Monitor className="w-4 h-4 text-indigo-600" />
                  Registered Desktop PCs (Supabase)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Every Windows .exe terminal verifies against these Supabase rows on launch
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTerminals(false)}
                className="p-2 hover:bg-slate-100 rounded-full text-slate-500 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={terminalRestaurantFilter}
                onChange={(e) =>
                  setTerminalRestaurantFilter(
                    e.target.value === 'all' ? 'all' : Number(e.target.value)
                  )
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
              >
                <option value="all">All Restaurants ({terminals.length} PCs)</option>
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-3">
              {terminals
                .filter(
                  (t) =>
                    terminalRestaurantFilter === 'all' ||
                    t.restaurant_id === terminalRestaurantFilter
                )
                .map((term) => {
                  const r = restaurants.find((x) => x.id === term.restaurant_id);
                  return (
                    <div
                      key={term.id}
                      className={`p-4 rounded-2xl border text-xs space-y-2 ${
                        term.is_active
                          ? 'border-slate-200/90 bg-slate-50/70'
                          : 'border-rose-200 bg-rose-50/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-slate-900">{term.terminal_name}</p>
                          <p className="text-[11px] text-slate-500">
                            {r?.name ?? `#${term.restaurant_id}`} ({r?.code ?? 'N/A'})
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            term.is_active
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-700'
                          }`}
                        >
                          {term.is_active ? 'Active' : 'Revoked'}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-600 space-y-0.5 font-mono">
                        <p>Host: {term.machine_hostname ?? 'Windows'} · {term.os_platform ?? ''}</p>
                        <p>Login: {term.bound_email}</p>
                        <p>Device ID: {term.device_id}</p>
                        <p>Last Seen: {new Date(term.last_seen_at).toLocaleString()}</p>
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busyTerminalId === term.id}
                          onClick={() => handleToggleTerminal(term, !term.is_active)}
                          className={`flex-1 py-1.5 rounded-xl text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                            term.is_active
                              ? 'bg-amber-100 hover:bg-amber-200 text-amber-900'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          }`}
                        >
                          {term.is_active ? 'Revoke PC Access' : 'Restore PC Access'}
                        </button>
                        <button
                          type="button"
                          disabled={busyTerminalId === term.id}
                          onClick={() => handleDeleteTerminal(term)}
                          className="px-3 py-1.5 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Unbind
                        </button>
                      </div>
                    </div>
                  );
                })}
              {terminals.filter(
                (t) =>
                  terminalRestaurantFilter === 'all' ||
                  t.restaurant_id === terminalRestaurantFilter
              ).length === 0 && (
                <p className="text-xs text-slate-500 py-10 text-center">
                  No registered Windows .exe terminals yet.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Expiry Date & Dominal Offline Unlock Code */}
      {licenseTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200/80 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-slate-900 tracking-tight flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-indigo-600" />
                  Subscription Expiry &amp; Dominal Unlock Code
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {licenseTarget.name} ({licenseTarget.code}) · Auto-locks at 6:00 AM on expiry date
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLicenseTarget(null)}
                className="p-2 hover:bg-slate-100 rounded-full text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1.5">
                  Extend / Set End Date (6:00 AM IST Lock)
                </label>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: '30', label: '+30 Days' },
                      { id: '90', label: '+90 Days' },
                      { id: '365', label: '+1 Year' },
                      { id: 'custom', label: 'Pick Date' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setLicenseDays(opt.id)}
                      className={`px-3 py-2 rounded-xl font-semibold border cursor-pointer ${
                        licenseDays === opt.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                  {licenseDays === 'custom' && (
                    <input
                      type="date"
                      value={licenseDate}
                      onChange={(e) => setLicenseDate(e.target.value)}
                      className="rounded-xl border border-slate-200 px-3 py-1.5"
                    />
                  )}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-600 mb-1.5">
                  Target PC Terminal (for Offline Signed Code)
                </label>
                <select
                  value={licenseDeviceId}
                  onChange={(e) => setLicenseDeviceId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5"
                >
                  <option value="">Any Registered PC of {licenseTarget.code}</option>
                  {terminals
                    .filter((t) => t.restaurant_id === licenseTarget.id)
                    .map((t) => (
                      <option key={t.id} value={t.device_id}>
                        {t.terminal_name} ({t.machine_hostname ?? t.device_id})
                      </option>
                    ))}
                </select>
              </div>

              {generatedCode && (
                <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-emerald-800">
                      Dominal Signed Unlock Code (Read to Client)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(generatedCode);
                        setCopiedCode(true);
                        setTimeout(() => setCopiedCode(false), 2000);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer"
                    >
                      {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedCode ? 'Copied' : 'Copy Code'}
                    </button>
                  </div>
                  <p className="font-mono text-[11px] break-all bg-white p-2.5 rounded-xl border border-emerald-200 text-slate-900 select-all">
                    {generatedCode}
                  </p>
                  {generatedExpiryIso && (
                    <p className="text-[11px] text-emerald-700">
                      Valid until:{' '}
                      {new Date(generatedExpiryIso).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                        timeZone: 'Asia/Kolkata',
                      })}{' '}
                      IST
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  disabled={licenseBusy || (licenseDays === 'custom' && !licenseDate)}
                  onClick={() => handleGenerateUnlockCode(true)}
                  className="flex-1 py-2.5 px-4 rounded-2xl bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-700 hover:to-indigo-600 text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  {licenseBusy ? 'Generating...' : 'Extend Supabase + Generate Unlock Code'}
                </button>
                {licenseTarget.plan_expires_at && (
                  <button
                    type="button"
                    disabled={busyId === licenseTarget.id}
                    onClick={() => handleClearExpiry(licenseTarget)}
                    className="px-3.5 py-2.5 rounded-2xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                  >
                    Remove Expiry
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Drawer: Audit Logs */}
      {showLogs && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex justify-end">
          <div className="w-full max-w-md bg-white h-full overflow-y-auto p-6 shadow-2xl border-l border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <h3 className="font-bold text-slate-900 flex items-center gap-2 tracking-tight">
                <History className="w-4 h-4 text-rose-600" />
                Service & Plan Audit Logs
              </h3>
              <button
                type="button"
                onClick={() => setShowLogs(false)}
                className="p-2 hover:bg-slate-100 rounded-full text-slate-500 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5">
              {auditLogs.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">No audit events yet.</p>
              ) : (
                auditLogs.map((log) => {
                  const r = restaurants.find((x) => x.id === log.restaurant_id);
                  return (
                    <div
                      key={log.id}
                      className="p-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/80 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900">
                          {r?.name ?? `Restaurant #${log.restaurant_id}`}
                        </span>
                        <span className="uppercase font-bold text-[10px] px-2 py-0.5 rounded-full bg-slate-200/80 text-slate-700">
                          {log.action}
                        </span>
                      </div>
                      {log.reason && <p className="text-slate-600">{log.reason}</p>}
                      <p className="text-[11px] text-slate-400">
                        {new Date(log.created_at).toLocaleString()}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
      {/* Modal: Developer Settings */}
      {showDevSettings && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200/80 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-slate-900 tracking-tight">
                    Developer Settings
                  </h3>
                  <p className="text-xs text-slate-500">{adminEmail}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDevSettings(false)}
                className="p-2 rounded-full hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!devPasswordSchemaReady && (
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium">
                Vault migration pending (`saas_developer_settings`). Using fallback key until Migration 9 SQL is run in Supabase.
              </div>
            )}

            {devSettingsNotice && (
              <div
                className={`p-3 rounded-2xl text-xs font-semibold border ${
                  devSettingsNotice.type === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}
              >
                {devSettingsNotice.text}
              </div>
            )}

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-600">Current Developer Password</span>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-200/80 text-slate-700">
                  {devPasswordSource === 'database' ? 'Custom Saved' : 'Default'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type={showCurrentDevPass ? 'text' : 'password'}
                  readOnly
                  value={devPassword || 'Loading...'}
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-mono font-bold text-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentDevPass((v) => !v)}
                  title="Show / Hide Developer Password"
                  className="p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer"
                >
                  {showCurrentDevPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!devPassword) return;
                    navigator.clipboard.writeText(devPassword);
                    setCopiedDevPass(true);
                    setTimeout(() => setCopiedDevPass(false), 1800);
                  }}
                  title="Copy Developer Password"
                  className="p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer"
                >
                  {copiedDevPass ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
              {devPasswordUpdatedAt && (
                <p className="text-[11px] text-slate-400">
                  Last changed: {new Date(devPasswordUpdatedAt).toLocaleString()}
                </p>
              )}
              {offlineFallbackKey && offlineFallbackKey !== devPassword && (
                <p className="text-[11px] text-slate-500">
                  Offline `.exe` emergency fallback key: <code className="font-mono font-semibold">{offlineFallbackKey}</code>
                </p>
              )}
            </div>

            <form onSubmit={handleSaveDeveloperPassword} className="space-y-3 pt-1">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Change Developer Password (min 6 chars)
                </label>
                <div className="relative">
                  <input
                    type={showNewDevPass ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={newDevPassword}
                    onChange={(e) => setNewDevPassword(e.target.value)}
                    placeholder="Enter new developer password"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white pl-3.5 pr-10 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/15 focus:border-rose-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewDevPass((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showNewDevPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                This Developer Password is required alongside Restaurant ID &amp; Owner Password when activating any new client POS `.exe`, unbinding a PC, or unlocking expired terminals online.
              </p>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowDevSettings(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={devSettingsBusy}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white text-xs font-semibold active:scale-[0.98] transition cursor-pointer disabled:opacity-50"
                >
                  {devSettingsBusy ? 'Saving...' : 'Save New Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

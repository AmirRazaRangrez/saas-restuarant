'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  ChefHat,
  ClipboardList,
  Grid2x2,
  Lock,
  MonitorSmartphone,
  Receipt,
  Settings,
  UserCheck,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { SignOutButton } from '@/components/shared/SignOutButton';
import { PasswordInput } from '@/components/shared/PasswordInput';
import {
  PLAN_LABELS,
  type Outlet,
  type Restaurant,
  type RestaurantStaff,
} from '@/types/pos';

interface PosHeaderProps {
  restaurant: Restaurant;
  outlet: Outlet;
  staff: RestaurantStaff;
  allStaff?: RestaurantStaff[];
  activeStaff?: RestaurantStaff;
  onSwitchStaff?: (staff: RestaurantStaff) => void;
}

export function PosHeader({
  restaurant,
  outlet,
  staff,
  allStaff = [],
  activeStaff,
  onSwitchStaff,
}: PosHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [realtimeLive, setRealtimeLive] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const [selectedStaffId, setSelectedStaffId] = useState<number>(
    activeStaff?.id ?? staff.id
  );
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const hasPlan2 = restaurant.plan_tier === 'pos_waiter_kds';
  const currentOperator = activeStaff ?? staff;
  const isManagerPlus =
    currentOperator.role === 'owner' ||
    currentOperator.role === 'manager' ||
    currentOperator.role === 'cashier';

  // Live kill-switch & plan-change watcher
  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`restaurant-guard-${restaurant.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'restaurants',
          filter: `id=eq.${restaurant.id}`,
        },
        (payload) => {
          const next = payload.new as Restaurant;
          if (
            next.subscription_status === 'suspended' ||
            next.subscription_status === 'cancelled'
          ) {
            router.push('/suspended');
            router.refresh();
          } else if (next.plan_tier !== restaurant.plan_tier) {
            router.refresh();
          }
        }
      )
      .subscribe((status) => {
        setRealtimeLive(status === 'SUBSCRIBED');
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [restaurant.id, restaurant.plan_tier, router]);

  const navItems = [
    { href: '/pos', label: 'Billing', icon: Receipt, locked: false, show: isManagerPlus },
    { href: '/tables', label: 'Tables', icon: Grid2x2, locked: false, show: true },
    { href: '/orders', label: 'Live Orders', icon: ClipboardList, locked: false, show: isManagerPlus },
    {
      href: '/waiter',
      label: 'Waiter Panel',
      icon: MonitorSmartphone,
      locked: !hasPlan2,
      show: true,
    },
    {
      href: '/kds',
      label: 'KDS Kitchen',
      icon: ChefHat,
      locked: !hasPlan2,
      show: true,
    },
    { href: '/menu', label: 'Menu', icon: UtensilsCrossed, locked: false, show: isManagerPlus },
    { href: '/reports', label: 'Reports', icon: BarChart3, locked: false, show: isManagerPlus },
    {
      href: '/settings',
      label: 'Staff & Setup',
      icon: Settings,
      locked: false,
      show: currentOperator.role === 'owner' || currentOperator.role === 'manager',
    },
  ].filter((item) => item.show);

  function handlePinSwitch(e: React.FormEvent) {
    e.preventDefault();
    const target = allStaff.find((s) => s.id === selectedStaffId);
    if (!target) {
      setPinError('Select a staff member');
      return;
    }
    if (target.pin_code !== pinInput.trim()) {
      setPinError('Incorrect PIN code');
      return;
    }
    onSwitchStaff?.(target);
    setPinInput('');
    setPinError(null);
    setShowPinModal(false);
  }

  return (
    <>
      <header className="ios-glass border-b border-slate-900/[0.07] text-slate-900 sticky top-0 z-30 no-print">
        <div className="px-3 sm:px-5 h-14 flex items-center justify-between gap-3">
          {/* Brand + Outlet */}
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/pos"
              className="w-9 h-9 rounded-2xl bg-gradient-to-br from-rose-500 to-rose-600 flex items-center justify-center shrink-0 shadow-sm shadow-rose-500/25 active:scale-95 transition"
            >
              <UtensilsCrossed className="w-4 h-4 text-white" />
            </Link>
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-2">
                <span className="font-bold text-[14px] tracking-tight text-slate-900 truncate max-w-[165px]">
                  {restaurant.name}
                </span>
                <span
                  className={`hidden xl:inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                    hasPlan2
                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200/80'
                      : 'bg-slate-100 text-slate-600 border-slate-200/80'
                  }`}
                >
                  {PLAN_LABELS[restaurant.plan_tier].badge}
                </span>
              </div>
              <p className="text-[11px] font-medium text-slate-500 truncate">
                {outlet.name} · <span className="font-mono text-slate-400">{restaurant.code}</span>
              </p>
            </div>
          </div>

          {/* Primary POS Segmented Pill Navigation */}
          <nav className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-2xl border border-slate-200/70 overflow-x-auto no-scrollbar">
            {navItems.map((item) => {
              const active = pathname === item.href || pathname.startsWith(item.href + '/');
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition active:scale-[0.97] ${
                    active
                      ? 'bg-slate-900 text-white shadow-sm'
                      : item.locked
                      ? 'text-slate-400 hover:text-slate-600 hover:bg-white/60'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                  {item.locked && <Lock className="w-3 h-3 text-amber-500" />}
                </Link>
              );
            })}
          </nav>

          {/* Right Status & Staff Switcher */}
          <div className="flex items-center gap-2 shrink-0">
            <span
              title={realtimeLive ? 'Supabase Realtime Connected' : 'Connecting Realtime...'}
              className={`hidden sm:inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1.5 rounded-full border ${
                realtimeLive
                  ? 'bg-emerald-50/90 text-emerald-700 border-emerald-200/80'
                  : 'bg-amber-50/90 text-amber-700 border-amber-200/80'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  realtimeLive ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                }`}
              />
              {realtimeLive ? 'Live' : 'Sync'}
            </span>

            {onSwitchStaff && allStaff.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowPinModal(true)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200/90 shadow-2xs active:scale-[0.97] transition cursor-pointer"
                title="Switch active cashier/staff via PIN"
              >
                <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span className="hidden md:inline">{currentOperator.full_name}</span>
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  {currentOperator.role}
                </span>
              </button>
            ) : (
              <span className="hidden md:inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl bg-white border border-slate-200/80 text-slate-700">
                <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                {currentOperator.full_name}
                <span className="text-[10px] uppercase text-slate-400">{currentOperator.role}</span>
              </span>
            )}

            <SignOutButton label="Exit" />
          </div>
        </div>
      </header>

      {/* Quick PIN Switch Modal */}
      {showPinModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200/80 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-slate-900 text-base tracking-tight">
                  Switch Operator
                </h3>
                <p className="text-[11px] text-slate-500">Verify staff 4-digit counter PIN</p>
              </div>
              <button
                type="button"
                onClick={() => setShowPinModal(false)}
                className="p-2 hover:bg-slate-100 rounded-full text-slate-500 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handlePinSwitch} className="space-y-3.5">
              {pinError && (
                <p className="text-xs font-medium text-rose-700 bg-rose-50 px-3 py-2 rounded-xl border border-rose-200">
                  {pinError}
                </p>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Staff Member
                </label>
                <select
                  value={selectedStaffId}
                  onChange={(e) => setSelectedStaffId(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition"
                >
                  {allStaff
                    .filter((s) => s.is_active)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} ({s.role})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  4-Digit PIN <span className="text-slate-400 font-normal">(Owner default: 1111)</span>
                </label>
                <PasswordInput
                  required
                  maxLength={8}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="••••"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 text-sm tracking-widest focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition"
                />
              </div>
              <button
                type="submit"
                className="w-full bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white text-sm font-semibold py-2.5 rounded-xl shadow-sm shadow-rose-500/25 active:scale-[0.98] transition cursor-pointer"
              >
                Unlock Operator Terminal
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

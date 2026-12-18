import Link from 'next/link';
import { ArrowLeft, ChefHat, Lock, MonitorSmartphone } from 'lucide-react';
import { PosHeader } from '@/components/shared/PosHeader';
import type { Outlet, Restaurant, RestaurantStaff } from '@/types/pos';

export function PlanUpgradeGate({
  restaurant,
  outlet,
  staff,
  featureName,
}: {
  restaurant: Restaurant;
  outlet: Outlet;
  staff: RestaurantStaff;
  featureName: 'Waiter Captain Panel' | 'Kitchen Display System (KDS)';
}) {
  return (
    <div className="min-h-screen bg-[#F5F6FA] flex flex-col">
      <PosHeader restaurant={restaurant} outlet={outlet} staff={staff} />
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="max-w-lg w-full ios-card rounded-3xl p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center mx-auto shadow-lg shadow-amber-500/25">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <span className="inline-flex text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-slate-100 text-slate-600 border border-slate-200/80">
              Current Plan · Plan 1 (Only POS)
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 pt-1">
              {featureName} Requires Plan 2
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed max-w-md mx-auto">
              Your outlet is currently subscribed to <strong>Plan 1 (Only POS)</strong>. Ask your
              SaaS Administrator to upgrade your account to{' '}
              <strong>Plan 2 (POS + Waiter + KDS)</strong> to unlock real-time table ordering and
              live kitchen display screens.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-left text-xs pt-1">
            <div className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200/70 space-y-1.5">
              <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center">
                <MonitorSmartphone className="w-4 h-4" />
              </div>
              <p className="font-bold text-slate-900">Waiter Panel</p>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Table-side iPad ordering, modifier notes & instant KOT firing.
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200/70 space-y-1.5">
              <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center">
                <ChefHat className="w-4 h-4" />
              </div>
              <p className="font-bold text-slate-900">Live KDS</p>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Station-wise dark kitchen monitor, SLA clocks & ready chime.
              </p>
            </div>
          </div>

          <Link
            href="/pos"
            className="inline-flex items-center gap-2 bg-gradient-to-r from-slate-900 to-slate-800 hover:from-slate-800 hover:to-slate-700 text-white text-xs font-semibold px-6 py-3 rounded-2xl shadow-sm active:scale-[0.98] transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Return to POS Billing Terminal
          </Link>
        </div>
      </div>
    </div>
  );
}

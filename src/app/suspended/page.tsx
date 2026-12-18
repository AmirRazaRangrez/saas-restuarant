import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { ShieldAlert, PhoneCall } from 'lucide-react';
import { requireAuthenticatedContext } from '@/lib/auth/session';
import { SignOutButton } from '@/components/shared/SignOutButton';
import { RefreshStatusButton } from '@/components/shared/RefreshStatusButton';

async function SuspendedContent() {
  const session = await requireAuthenticatedContext();

  if (session.isPlatformAdmin && !session.restaurant) {
    redirect('/admin');
  }

  if (session.restaurant && session.isServiceActive) {
    redirect('/');
  }

  const isExpired = Boolean(
    session.restaurant?.plan_expires_at &&
      new Date(session.restaurant.plan_expires_at).getTime() <= session.serverNowMs
  );
  const expiryLabel = session.restaurant?.plan_expires_at
    ? new Date(session.restaurant.plan_expires_at).toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : null;

  return (
    <div className="min-h-screen bg-[#0B1120] relative overflow-hidden flex items-center justify-center p-4">
      <div className="pointer-events-none absolute -top-36 -left-36 w-[420px] h-[420px] rounded-full bg-rose-600/20 blur-3xl" />

      <div className="relative w-full max-w-lg bg-white rounded-[28px] shadow-[0_28px_80px_-16px_rgba(0,0,0,0.55)] overflow-hidden border border-white/10">
        <div className="bg-gradient-to-r from-rose-600 to-rose-500 px-6 py-5 text-white flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-white/15 backdrop-blur-sm border border-white/20 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight">
              {isExpired ? 'Subscription Ended (6:00 AM Closing Lock)' : 'POS Service Paused / Suspended'}
            </h1>
            <p className="text-xs text-rose-100">
              {session.restaurant?.name ?? 'Restaurant Account'} (
              {session.restaurant?.code ?? 'N/A'})
            </p>
          </div>
        </div>

        <div className="p-6 space-y-4 text-sm text-slate-700">
          <div className="p-4 rounded-2xl bg-rose-50/90 border border-rose-200/80 space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600">
              Status · {isExpired ? `Expired${expiryLabel ? ` (${expiryLabel})` : ''}` : session.restaurant?.subscription_status ?? 'suspended'}
            </p>
            <p className="text-slate-900 font-semibold leading-snug">
              {isExpired
                ? 'Your software subscription period has ended. Please renew with Dominal Technology (dominal.in) to unlock billing and kitchen operations.'
                : session.restaurant?.service_stopped_reason ||
                  'Your SaaS subscription has been paused by Dominal Technology administrator.'}
            </p>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            All billing terminals, KOT printing, Waiter Panel, and KDS operations are safely
            locked until Dominal Technology extends or reactivates your account. Your menu and sales
            history remain intact.
          </p>

          <div className="flex items-center gap-2.5 text-xs text-slate-700 bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80">
            <PhoneCall className="w-4 h-4 text-rose-600 shrink-0" />
            <span>
              Call <strong>Dominal Technology</strong> (<strong>dominal.in</strong>) for Admin Unlock &amp; Renewal.
            </span>
          </div>

          <div className="flex items-center gap-3 pt-2">
            <RefreshStatusButton />
            <SignOutButton className="px-4 py-2.5 rounded-2xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 active:scale-[0.98] transition cursor-pointer" />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SuspendedPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#1e2430] text-white text-sm">
          Checking service status...
        </div>
      }
    >
      <SuspendedContent />
    </Suspense>
  );
}

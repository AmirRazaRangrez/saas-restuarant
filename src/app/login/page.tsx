'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Lock, Mail, UtensilsCrossed, ArrowRight, Shield } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { PasswordInput } from '@/components/shared/PasswordInput';
import { PwaInstallBanner } from '@/components/shared/PwaInstallBanner';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const presetEmail = searchParams.get('email') ?? '';
  const boundRestaurant = searchParams.get('restaurant') ?? '';
  const boundCode = searchParams.get('code') ?? '';

  const [email, setEmail] = useState(presetEmail);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const supabase = createClient();
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInErr) {
        setError(signInErr.message);
        setLoading(false);
        return;
      }

      router.push('/');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0B1120] relative overflow-hidden flex flex-col">
      <PwaInstallBanner roleLabel="Dominal Waiter & KDS PWA" />
      <div className="flex-1 flex items-center justify-center p-4 sm:p-6">
      {/* Subtle Apple-like ambient glow */}
      <div className="pointer-events-none absolute -top-40 -left-40 w-[460px] h-[460px] rounded-full bg-rose-600/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-40 w-[460px] h-[460px] rounded-full bg-indigo-600/20 blur-3xl" />

      <div className="relative w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 bg-white rounded-[28px] shadow-[0_28px_80px_-16px_rgba(0,0,0,0.55)] overflow-hidden border border-white/10">
        {/* Left brand panel */}
        <div className="bg-gradient-to-br from-rose-600 via-rose-600 to-rose-700 text-white p-8 sm:p-9 flex flex-col justify-between gap-8">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 bg-white/15 backdrop-blur-sm border border-white/20 px-3.5 py-1.5 rounded-full text-xs font-semibold">
              <UtensilsCrossed className="w-3.5 h-3.5" />
              Dominal Cloud POS · resto.dominal.in
            </div>
            <h1 className="text-3xl font-bold tracking-tight leading-[1.15]">
              Fast Billing, Tables, Waiter & KDS in One Cloud Platform
            </h1>
            <p className="text-sm text-rose-100/90 leading-relaxed">
              Sign in with your Restaurant Owner, Cashier, Captain/Waiter, Kitchen Display, or
              SaaS Platform Admin credentials.
            </p>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex items-start gap-3 p-3 rounded-2xl bg-white/10 backdrop-blur-sm border border-white/15">
              <span className="font-bold bg-white text-rose-600 px-2 py-0.5 rounded-lg text-[10px] shrink-0 mt-0.5">
                PLAN 1
              </span>
              <span className="text-rose-50 leading-relaxed">
                Only POS — 3-click billing, tables, KOT print & GST reports
              </span>
            </div>
            <div className="flex items-start gap-3 p-3 rounded-2xl bg-white/10 backdrop-blur-sm border border-white/15">
              <span className="font-bold bg-amber-300 text-slate-950 px-2 py-0.5 rounded-lg text-[10px] shrink-0 mt-0.5">
                PLAN 2
              </span>
              <span className="text-rose-50 leading-relaxed">
                POS + Captain Waiter Panel + Real-time Kitchen Display (KDS)
              </span>
            </div>
          </div>
        </div>

        {/* Right sign in form */}
        <div className="p-8 sm:p-10 flex flex-col justify-center bg-white">
          <div className="mb-6">
            {boundCode && (
              <div className="mb-3 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-700 text-[11px] font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Bound Terminal · {boundRestaurant || boundCode} ({boundCode})
              </div>
            )}
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Sign In to Terminal</h2>
            <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
              You will be automatically routed to Admin, POS, Waiter, or KDS based on your role &
              active plan.
            </p>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="cashier@restaurant.com"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-100/80 focus:bg-white border border-slate-200/90 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                Password
              </label>
              <PasswordInput
                leftIcon={<Lock className="w-4 h-4" />}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full py-2.5 rounded-xl bg-slate-100/80 focus:bg-white border border-slate-200/90 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 disabled:opacity-60 text-white font-semibold py-3 rounded-2xl text-sm shadow-lg shadow-rose-500/25 flex items-center justify-center gap-2 active:scale-[0.98] transition cursor-pointer"
            >
              {loading ? 'Signing in...' : 'Sign In'}
              <ArrowRight className="w-4 h-4" />
            </button>

            <Link
              href={boundCode ? `/waiter?code=${encodeURIComponent(boundCode)}` : '/waiter'}
              className="w-full bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 font-semibold py-2.5 rounded-2xl text-sm flex items-center justify-center gap-2 transition"
            >
              <UtensilsCrossed className="w-4 h-4" /> Captain / Waiter Panel Login (/waiter)
            </Link>
          </form>

          <div className="mt-7 pt-5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Dominal Technology · dominal.in</span>
            <Link
              href="/setup"
              className="inline-flex items-center gap-1.5 font-semibold text-rose-600 hover:text-rose-700 transition"
            >
              <Shield className="w-3.5 h-3.5" /> SaaS Admin Setup
            </Link>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0B1120] text-slate-300 flex items-center justify-center text-sm">
          Loading login terminal...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}

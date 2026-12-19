'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  Database,
  KeyRound,
  ShieldCheck,
  AlertTriangle,
  ArrowRight,
  UtensilsCrossed,
} from 'lucide-react';
import { PasswordInput } from '@/components/shared/PasswordInput';

interface BootstrapStatus {
  configured: boolean;
  adminConfigured: boolean;
  hasPlatformAdmin: boolean;
  needsSecret: boolean;
  projectRef?: string | null;
  dbError?: string;
}

export default function SetupPage() {
  const router = useRouter();
  const [status, setStatus] = useState<BootstrapStatus | null>(null);
  const [fullName, setFullName] = useState('SaaS Owner');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState(false);

  useEffect(() => {
    fetch('/api/admin/bootstrap')
      .then((res) => res.json() as Promise<BootstrapStatus>)
      .then((data) => setStatus(data))
      .catch(() => setError('Failed to check SaaS setup status'));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/admin/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, fullName, bootstrapSecret }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to initialize admin');
        setLoading(false);
        return;
      }
      setCreated(true);
      setTimeout(() => router.push('/login'), 1200);
    } catch {
      setError('Network error while creating Platform Admin');
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0B1120] relative overflow-hidden flex items-center justify-center p-4 sm:p-6">
      <div className="pointer-events-none absolute -top-40 -left-40 w-[440px] h-[440px] rounded-full bg-rose-600/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-40 w-[440px] h-[440px] rounded-full bg-indigo-600/20 blur-3xl" />

      <div className="relative w-full max-w-xl bg-white rounded-[28px] shadow-[0_28px_80px_-16px_rgba(0,0,0,0.55)] overflow-hidden border border-white/10">
        <div className="bg-gradient-to-r from-rose-600 to-rose-500 px-6 py-5 text-white flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-2xl bg-white/15 backdrop-blur-sm border border-white/20 flex items-center justify-center">
              <UtensilsCrossed className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">
                Dominal Cloud POS · First-Time Setup
              </h1>
              <p className="text-xs text-rose-100">
                Initialize your Supabase database & Super Admin console
              </p>
            </div>
          </div>
          <Link
            href="/login"
            className="text-xs font-semibold bg-white/15 hover:bg-white/25 border border-white/20 px-3.5 py-2 rounded-xl transition"
          >
            Go to Login
          </Link>
        </div>

        <div className="p-6 sm:p-7 space-y-6">
          {!status ? (
            <div className="py-8 text-center text-sm text-slate-500">
              Checking Supabase connection...
            </div>
          ) : (
            <>
              {/* Environment checklist */}
              <div className="space-y-2.5 bg-slate-50/90 rounded-2xl p-4 border border-slate-200/80 text-sm">
                <p className="font-semibold text-slate-800 flex items-center gap-2">
                  <Database className="w-4 h-4 text-rose-600" />
                  Supabase Environment Checklist
                </p>
                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="text-slate-600">
                    <code>NEXT_PUBLIC_SUPABASE_URL</code> &{' '}
                    <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>
                  </span>
                  {status.configured ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5" /> Missing in .env.local
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600">
                    <code>SUPABASE_SECRET_KEY</code> (server provisioning)
                  </span>
                  {status.adminConfigured ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5" /> Missing in .env.local
                    </span>
                  )}
                </div>
                {status.dbError && (
                  <div className="mt-2 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800">
                    Database check: {status.dbError}. Make sure all SQL files in{' '}
                    <code>supabase/migrations/</code> have been applied to your Supabase project.
                  </div>
                )}
              </div>

              {status.hasPlatformAdmin ? (
                <div className="p-6 bg-emerald-50/80 border border-emerald-200/80 rounded-2xl text-center space-y-3">
                  <ShieldCheck className="w-9 h-9 text-emerald-600 mx-auto" />
                  <h2 className="font-bold text-slate-900 text-base">
                    Platform Admin Already Initialized
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Your SaaS control plane is ready. Sign in as the Platform Admin to create
                    restaurant accounts, assign Plan 1 / Plan 2, or manage service status.
                  </p>
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-2 bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white text-sm font-semibold px-6 py-2.5 rounded-2xl shadow-sm shadow-rose-500/25 active:scale-[0.98] transition"
                  >
                    Sign In Now <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              ) : !status.configured || !status.adminConfigured ? (
                <div className="p-4 bg-slate-100/90 rounded-2xl text-xs text-slate-700 space-y-2.5">
                  <p className="font-semibold text-slate-900">One step left to finish setup:</p>
                  <ol className="list-decimal pl-4 space-y-1.5">
                    {status.configured && !status.adminConfigured ? (
                      <>
                        <li>
                          Open your Supabase{' '}
                          {status.projectRef ? (
                            <a
                              href={`https://supabase.com/dashboard/project/${status.projectRef}/settings/api-keys`}
                              target="_blank"
                              rel="noreferrer"
                              className="font-semibold text-rose-600 underline"
                            >
                              API Keys settings
                            </a>
                          ) : (
                            <span>Project Settings → API Keys</span>
                          )}{' '}
                          and copy your <strong>Secret key</strong> (<code>sb_secret_...</code> or{' '}
                          <code>service_role</code>).
                        </li>
                        <li>
                          Paste it after <code>SUPABASE_SECRET_KEY=</code> in{' '}
                          <code>.env.local</code> and save the file.
                        </li>
                        <li>
                          Restart the dev server (or reply here to restart it) and refresh this
                          page to create your SaaS Admin account.
                        </li>
                      </>
                    ) : (
                      <>
                        <li>
                          Copy <code>.env.example</code> to <code>.env.local</code> and paste your
                          Supabase Project URL, Publishable key, and Secret key.
                        </li>
                        <li>
                          Apply all 7 SQL migrations from <code>supabase/migrations/</code> to your
                          Supabase project.
                        </li>
                        <li>
                          Restart the dev server and refresh this page to create your SaaS Admin.
                        </li>
                      </>
                    )}
                  </ol>
                </div>
              ) : created ? (
                <div className="p-6 bg-emerald-50 border border-emerald-200 rounded-2xl text-center space-y-2">
                  <CheckCircle2 className="w-9 h-9 text-emerald-600 mx-auto" />
                  <p className="font-bold text-emerald-900">
                    SaaS Admin Created! Redirecting to login...
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                    <KeyRound className="w-4 h-4 text-rose-600" />
                    Create First SaaS Platform Admin
                  </div>

                  {error && (
                    <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs font-medium">
                      {error}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                        Admin Name
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full rounded-xl border border-slate-200/90 bg-slate-100/80 focus:bg-white px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                        Admin Email
                      </label>
                      <input
                        type="email"
                        required
                        placeholder="owner@yoursaas.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full rounded-xl border border-slate-200/90 bg-slate-100/80 focus:bg-white px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Password (min 6 chars)
                    </label>
                    <PasswordInput
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-xl border border-slate-200/90 bg-slate-100/80 focus:bg-white py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition"
                    />
                  </div>

                  {status.needsSecret && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                        Bootstrap Secret
                      </label>
                      <PasswordInput
                        required
                        value={bootstrapSecret}
                        onChange={(e) => setBootstrapSecret(e.target.value)}
                        className="w-full rounded-xl border border-slate-200/90 bg-slate-100/80 focus:bg-white py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 disabled:opacity-60 text-white font-semibold py-3 rounded-2xl text-sm shadow-lg shadow-rose-500/25 active:scale-[0.98] transition cursor-pointer"
                  >
                    {loading ? 'Creating SaaS Admin...' : 'Initialize SaaS Admin Account'}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

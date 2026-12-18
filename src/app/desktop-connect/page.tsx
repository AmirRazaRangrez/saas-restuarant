'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { UtensilsCrossed } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

function DesktopConnectInner() {
  const router = useRouter();
  const [status, setStatus] = useState('Connecting terminal session...');

  useEffect(() => {
    let active = true;

    async function connect() {
      try {
        const rawHash = window.location.hash.startsWith('#')
          ? window.location.hash.slice(1)
          : window.location.hash;
        const params = new URLSearchParams(rawHash);
        const accessToken = params.get('access_token');
        const refreshToken = params.get('refresh_token');
        const nextPath = params.get('next') || '/';

        // Immediately strip tokens from browser history/URL bar
        window.history.replaceState(null, '', '/desktop-connect');

        if (!accessToken || !refreshToken) {
          router.replace('/login');
          return;
        }

        const supabase = createClient();
        const { error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });

        if (!active) return;
        if (error) {
          setStatus(`Session handoff failed: ${error.message}`);
          setTimeout(() => router.replace('/login'), 1500);
          return;
        }

        router.replace(nextPath);
        router.refresh();
      } catch {
        if (active) router.replace('/login');
      }
    }

    void connect();
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <div className="min-h-screen bg-[#0B1120] text-white flex flex-col items-center justify-center p-6 gap-4">
      <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-rose-500 to-rose-600 flex items-center justify-center shadow-lg shadow-rose-500/25">
        <UtensilsCrossed className="w-5 h-5 text-white animate-pulse" />
      </div>
      <p className="text-sm font-semibold tracking-tight text-slate-200">{status}</p>
    </div>
  );
}

export default function DesktopConnectPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0B1120] text-slate-300 flex items-center justify-center text-sm">
          Launching POS Terminal...
        </div>
      }
    >
      <DesktopConnectInner />
    </Suspense>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function PwaInstallBanner({ roleLabel = 'Waiter & KDS App' }: { roleLabel?: string }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIosSafari] = useState<boolean>(() => {
    if (typeof navigator === 'undefined') return false;
    return /iPad|iPhone|iPod/.test(navigator.userAgent) && !('MSStream' in window);
  });
  const [isStandalone] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const isElectron = navigator.userAgent.toLowerCase().includes('electron');
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    return isElectron || standalone;
  });
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .catch(() => {
          // ignore SW registration failures on non-HTTPS LAN testing
        });
    }

    function onBeforeInstallPrompt(e: Event) {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    };
  }, []);

  if (isStandalone || dismissed) return null;
  if (!deferredPrompt && !isIosSafari) return null;

  async function handleInstall() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
      setDismissed(true);
    }
  }

  return (
    <div className="bg-slate-900 text-white px-4 py-2.5 flex items-center justify-between gap-3 text-xs border-b border-white/10 no-print">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-7 h-7 rounded-xl bg-rose-500/20 border border-rose-400/30 flex items-center justify-center shrink-0">
          <Smartphone className="w-3.5 h-3.5 text-rose-400" />
        </div>
        <div className="min-w-0">
          <p className="font-semibold truncate">
            Install {roleLabel} on this device
          </p>
          {isIosSafari && !deferredPrompt ? (
            <p className="text-[11px] text-slate-300 flex items-center gap-1 flex-wrap">
              Tap <Share className="w-3 h-3 inline text-sky-400" /> Share and choose{' '}
              <strong>Add to Home Screen</strong>
            </p>
          ) : (
            <p className="text-[11px] text-slate-300 truncate">
              Full-screen standalone app for instant Waiter / Kitchen alerts (resto.dominal.in)
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {deferredPrompt && (
          <button
            type="button"
            onClick={handleInstall}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white font-semibold shadow-xs active:scale-95 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Install App
          </button>
        )}
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss install banner"
          className="p-1 text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

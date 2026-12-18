'use client';

import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';

export function RefreshStatusButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => {
        router.push('/');
        router.refresh();
      }}
      className="flex-1 inline-flex items-center justify-center gap-2 bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white text-xs font-semibold px-4 py-2.5 rounded-2xl shadow-sm shadow-rose-500/25 active:scale-[0.98] transition cursor-pointer"
    >
      <RefreshCw className="w-3.5 h-3.5" />
      Recheck Service Status
    </button>
  );
}

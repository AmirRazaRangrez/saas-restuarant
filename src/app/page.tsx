import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth/session';

async function EntryRouter() {
  const { configured, session } = await getSessionContext();

  if (!configured) {
    redirect('/setup');
  }
  if (!session) {
    redirect('/login');
  }

  if (session.isPlatformAdmin && !session.staff) {
    redirect('/admin');
  }

  if (session.staff && session.restaurant) {
    if (!session.isServiceActive) {
      redirect('/suspended');
    }
    if (session.staff.role === 'waiter') {
      redirect(session.hasWaiterKdsPlan ? '/waiter' : '/pos');
    }
    if (session.staff.role === 'kitchen') {
      redirect(session.hasWaiterKdsPlan ? '/kds' : '/pos');
    }
    redirect('/pos');
  }

  if (session.isPlatformAdmin) {
    redirect('/admin');
  }

  redirect('/login');
  return null;
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#1e2430] text-white">
          <div className="text-center space-y-2">
            <div className="w-10 h-10 border-4 border-[#d32f2f] border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-sm text-slate-300">Loading Dominal Cloud POS...</p>
          </div>
        </div>
      }
    >
      <EntryRouter />
    </Suspense>
  );
}

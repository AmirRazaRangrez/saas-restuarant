import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth/session';
import { PageSkeleton } from '@/components/shared/PageSkeleton';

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
      fallback={<PageSkeleton variant="dark" />}
    >
      <EntryRouter />
    </Suspense>
  );
}

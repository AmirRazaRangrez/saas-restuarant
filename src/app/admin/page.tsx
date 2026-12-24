import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { requireAuthenticatedContext } from '@/lib/auth/session';
import { AdminDashboardClient } from '@/components/admin/AdminDashboardClient';
import { PageSkeleton } from '@/components/shared/PageSkeleton';

async function AdminGate() {
  const session = await requireAuthenticatedContext();
  if (!session.isPlatformAdmin) {
    redirect('/');
  }
  return <AdminDashboardClient adminEmail={session.email} />;
}

export default function AdminPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="admin" />}>
      <AdminGate />
    </Suspense>
  );
}

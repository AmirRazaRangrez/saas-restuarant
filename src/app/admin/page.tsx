import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { requireAuthenticatedContext } from '@/lib/auth/session';
import { AdminDashboardClient } from '@/components/admin/AdminDashboardClient';

async function AdminGate() {
  const session = await requireAuthenticatedContext();
  if (!session.isPlatformAdmin) {
    redirect('/');
  }
  return <AdminDashboardClient adminEmail={session.email} />;
}

export default function AdminPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#f3f4f6] text-slate-600 text-sm">
          Loading SaaS Control Plane...
        </div>
      }
    >
      <AdminGate />
    </Suspense>
  );
}

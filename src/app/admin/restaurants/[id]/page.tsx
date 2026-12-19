import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { requireAuthenticatedContext } from '@/lib/auth/session';
import { AdminRestaurantDetailClient } from '@/components/admin/AdminRestaurantDetailClient';

async function RestaurantDetailGate({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireAuthenticatedContext();
  if (!session.isPlatformAdmin) {
    redirect('/');
  }
  const { id } = await params;
  const restaurantId = Number(id);
  if (!Number.isInteger(restaurantId) || restaurantId <= 0) {
    redirect('/admin');
  }

  return (
    <AdminRestaurantDetailClient
      restaurantId={restaurantId}
      adminEmail={session.email}
    />
  );
}

export default function AdminRestaurantDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#F5F6FA] text-slate-600 text-sm">
          Loading Restaurant Details...
        </div>
      }
    >
      <RestaurantDetailGate params={params} />
    </Suspense>
  );
}

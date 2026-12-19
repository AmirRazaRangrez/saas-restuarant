import { Suspense } from 'react';
import { cookies } from 'next/headers';
import {
  WAITER_RELAY_COOKIE,
  verifyWaiterSessionToken,
} from '@/lib/saas/waiter-session';
import { WaiterPanelClient } from '@/components/waiter/WaiterPanelClient';

async function WaiterRelayLoader({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const sp = await searchParams;
  const cookieStore = await cookies();
  const token = cookieStore.get(WAITER_RELAY_COOKIE)?.value;
  const session = verifyWaiterSessionToken(token);

  return (
    <WaiterPanelClient
      initialSession={session}
      initialRestaurantCode={sp.code?.trim().toUpperCase() || session?.restaurantCode || ''}
    />
  );
}

export default function WaiterPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#faf9f6',
            color: '#64748b',
            fontSize: '0.95rem',
            fontWeight: 600,
          }}
        >
          Loading Dominal Waiter Panel...
        </div>
      }
    >
      <WaiterRelayLoader searchParams={searchParams} />
    </Suspense>
  );
}

import { Suspense } from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireActiveRestaurantContext } from '@/lib/auth/session';
import { LiveOrdersClient } from '@/components/orders/LiveOrdersClient';
import type { DiningTable, Order } from '@/types/pos';

async function OrdersLoader() {
  const ctx = await requireActiveRestaurantContext();
  const supabase = await createClient();

  const [{ data: orders }, { data: tables }] = await Promise.all([
    supabase
      .from('orders')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .order('created_at', { ascending: false })
      .limit(120),
    supabase
      .from('dining_tables')
      .select('*')
      .eq('outlet_id', ctx.outlet.id),
  ]);

  return (
    <LiveOrdersClient
      restaurant={ctx.restaurant}
      outlet={ctx.outlet}
      staff={ctx.staff}
      initialOrders={(orders as Order[]) ?? []}
      tables={(tables as DiningTable[]) ?? []}
    />
  );
}

export default function OrdersPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#f3f4f6] text-slate-600 text-sm">
          Loading Live Orders...
        </div>
      }
    >
      <OrdersLoader />
    </Suspense>
  );
}

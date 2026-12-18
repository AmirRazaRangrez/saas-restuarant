import { Suspense } from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireActiveRestaurantContext } from '@/lib/auth/session';
import { ReportsClient } from '@/components/reports/ReportsClient';
import type { Order, OrderItem, Payment } from '@/types/pos';

async function ReportsLoader() {
  const ctx = await requireActiveRestaurantContext();
  const supabase = await createClient();

  const [{ data: orders }, { data: payments }, { data: items }] = await Promise.all([
    supabase
      .from('orders')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .eq('status', 'settled')
      .order('settled_at', { ascending: false })
      .limit(500),
    supabase
      .from('payments')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .order('created_at', { ascending: false })
      .limit(500),
    supabase
      .from('order_items')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .eq('is_cancelled', false)
      .order('created_at', { ascending: false })
      .limit(2000),
  ]);

  return (
    <ReportsClient
      restaurant={ctx.restaurant}
      outlet={ctx.outlet}
      staff={ctx.staff}
      settledOrders={(orders as Order[]) ?? []}
      payments={(payments as Payment[]) ?? []}
      orderItems={(items as OrderItem[]) ?? []}
      initialNowMs={ctx.serverNowMs}
    />
  );
}

export default function ReportsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#f3f4f6] text-slate-600 text-sm">
          Loading Sales & GST Reports...
        </div>
      }
    >
      <ReportsLoader />
    </Suspense>
  );
}

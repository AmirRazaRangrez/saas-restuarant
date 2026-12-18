import { Suspense } from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireActiveRestaurantContext } from '@/lib/auth/session';
import { TablesBoardClient } from '@/components/tables/TablesBoardClient';
import type { DiningArea, DiningTable, Order } from '@/types/pos';

async function TablesLoader() {
  const ctx = await requireActiveRestaurantContext();
  const supabase = await createClient();

  const [{ data: areas }, { data: tables }, { data: orders }] = await Promise.all([
    supabase
      .from('dining_areas')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .order('sort_order', { ascending: true }),
    supabase
      .from('dining_tables')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .eq('is_active', true)
      .order('sort_order', { ascending: true }),
    supabase
      .from('orders')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .in('status', ['open', 'kot_printed', 'billed'])
      .order('created_at', { ascending: false }),
  ]);

  return (
    <TablesBoardClient
      restaurant={ctx.restaurant}
      outlet={ctx.outlet}
      staff={ctx.staff}
      initialAreas={(areas as DiningArea[]) ?? []}
      initialTables={(tables as DiningTable[]) ?? []}
      initialOrders={(orders as Order[]) ?? []}
      initialNowMs={ctx.serverNowMs}
    />
  );
}

export default function TablesPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#f3f4f6] text-slate-600 text-sm">
          Loading Dining Tables...
        </div>
      }
    >
      <TablesLoader />
    </Suspense>
  );
}

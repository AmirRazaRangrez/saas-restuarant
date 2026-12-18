import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireActiveRestaurantContext } from '@/lib/auth/session';
import { PosTerminalClient } from '@/components/pos/PosTerminalClient';
import type {
  AddonGroup,
  AddonItem,
  DiningArea,
  DiningTable,
  ItemVariant,
  MenuCategory,
  MenuItem,
  Order,
  RestaurantStaff,
} from '@/types/pos';

async function PosLoader({
  searchParams,
}: {
  searchParams: Promise<{ tableId?: string; orderId?: string }>;
}) {
  const ctx = await requireActiveRestaurantContext();

  if (ctx.staff.role === 'waiter') {
    redirect(ctx.hasWaiterKdsPlan ? '/waiter' : '/suspended');
  }
  if (ctx.staff.role === 'kitchen') {
    redirect(ctx.hasWaiterKdsPlan ? '/kds' : '/suspended');
  }

  const sp = await searchParams;
  const supabase = await createClient();

  const [
    { data: allStaff },
    { data: areas },
    { data: tables },
    { data: categories },
    { data: menuItems },
    { data: variants },
    { data: addonGroups },
    { data: addonItems },
    { data: itemAddonLinks },
    { data: openOrders },
  ] = await Promise.all([
    supabase
      .from('restaurant_staff')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .order('id', { ascending: true }),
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
      .from('menu_categories')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .order('sort_order', { ascending: true }),
    supabase
      .from('menu_items')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .order('sort_order', { ascending: true }),
    supabase
      .from('item_variants')
      .select('*')
      .eq('restaurant_id', ctx.restaurant.id)
      .order('sort_order', { ascending: true }),
    supabase
      .from('addon_groups')
      .select('*')
      .eq('outlet_id', ctx.outlet.id),
    supabase
      .from('addon_items')
      .select('*')
      .eq('restaurant_id', ctx.restaurant.id),
    supabase
      .from('menu_item_addon_groups')
      .select('menu_item_id, addon_group_id')
      .eq('restaurant_id', ctx.restaurant.id),
    supabase
      .from('orders')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .in('status', ['open', 'kot_printed', 'billed', 'hold'])
      .order('created_at', { ascending: false }),
  ]);

  return (
    <PosTerminalClient
      restaurant={ctx.restaurant}
      outlet={ctx.outlet}
      staff={ctx.staff}
      allStaff={(allStaff as RestaurantStaff[]) ?? []}
      areas={(areas as DiningArea[]) ?? []}
      initialTables={(tables as DiningTable[]) ?? []}
      categories={(categories as MenuCategory[]) ?? []}
      menuItems={(menuItems as MenuItem[]) ?? []}
      variants={(variants as ItemVariant[]) ?? []}
      addonGroups={(addonGroups as AddonGroup[]) ?? []}
      addonItems={(addonItems as AddonItem[]) ?? []}
      itemAddonLinks={
        (itemAddonLinks as Array<{ menu_item_id: number; addon_group_id: number }>) ?? []
      }
      initialOpenOrders={(openOrders as Order[]) ?? []}
      initialTableId={sp.tableId ? Number(sp.tableId) : null}
      initialOrderId={sp.orderId ? Number(sp.orderId) : null}
    />
  );
}

export default function PosPage({
  searchParams,
}: {
  searchParams: Promise<{ tableId?: string; orderId?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#f3f4f6] text-slate-600 text-sm">
          Loading Billing Terminal...
        </div>
      }
    >
      <PosLoader searchParams={searchParams} />
    </Suspense>
  );
}

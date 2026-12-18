import { Suspense } from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireActiveRestaurantContext } from '@/lib/auth/session';
import { PlanUpgradeGate } from '@/components/shared/PlanUpgradeGate';
import { WaiterPanelClient } from '@/components/waiter/WaiterPanelClient';
import type {
  AddonGroup,
  AddonItem,
  DiningArea,
  DiningTable,
  ItemVariant,
  Kot,
  MenuCategory,
  MenuItem,
} from '@/types/pos';

async function WaiterLoader({
  searchParams,
}: {
  searchParams: Promise<{ tableId?: string }>;
}) {
  const ctx = await requireActiveRestaurantContext();

  if (!ctx.hasWaiterKdsPlan) {
    return (
      <PlanUpgradeGate
        restaurant={ctx.restaurant}
        outlet={ctx.outlet}
        staff={ctx.staff}
        featureName="Waiter Captain Panel"
      />
    );
  }

  const sp = await searchParams;
  const supabase = await createClient();

  const [
    { data: areas },
    { data: tables },
    { data: categories },
    { data: menuItems },
    { data: variants },
    { data: addonGroups },
    { data: addonItems },
    { data: itemAddonLinks },
    { data: readyKots },
  ] = await Promise.all([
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
      .eq('is_active', true)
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
      .from('kots')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .eq('status', 'ready')
      .order('ready_at', { ascending: false }),
  ]);

  return (
    <WaiterPanelClient
      restaurant={ctx.restaurant}
      outlet={ctx.outlet}
      staff={ctx.staff}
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
      initialReadyKots={(readyKots as Kot[]) ?? []}
      initialTableId={sp.tableId ? Number(sp.tableId) : null}
    />
  );
}

export default function WaiterPage({
  searchParams,
}: {
  searchParams: Promise<{ tableId?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#f3f4f6] text-slate-600 text-sm">
          Loading Waiter Captain Panel...
        </div>
      }
    >
      <WaiterLoader searchParams={searchParams} />
    </Suspense>
  );
}

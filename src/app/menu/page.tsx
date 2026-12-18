import { Suspense } from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireActiveRestaurantContext } from '@/lib/auth/session';
import { MenuManagerClient } from '@/components/menu/MenuManagerClient';
import type {
  DiningArea,
  DiningTable,
  KitchenStation,
  MenuCategory,
  MenuItem,
} from '@/types/pos';

async function MenuLoader() {
  const ctx = await requireActiveRestaurantContext();
  const supabase = await createClient();

  const [
    { data: categories },
    { data: items },
    { data: stations },
    { data: areas },
    { data: tables },
  ] = await Promise.all([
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
      .from('kitchen_stations')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .order('sort_order', { ascending: true }),
    supabase
      .from('dining_areas')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .order('sort_order', { ascending: true }),
    supabase
      .from('dining_tables')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .order('sort_order', { ascending: true }),
  ]);

  return (
    <MenuManagerClient
      restaurant={ctx.restaurant}
      outlet={ctx.outlet}
      staff={ctx.staff}
      initialCategories={(categories as MenuCategory[]) ?? []}
      initialItems={(items as MenuItem[]) ?? []}
      initialStations={(stations as KitchenStation[]) ?? []}
      initialAreas={(areas as DiningArea[]) ?? []}
      initialTables={(tables as DiningTable[]) ?? []}
    />
  );
}

export default function MenuPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#f3f4f6] text-slate-600 text-sm">
          Loading Menu & Floor Setup...
        </div>
      }
    >
      <MenuLoader />
    </Suspense>
  );
}

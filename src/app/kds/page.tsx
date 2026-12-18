import { Suspense } from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireActiveRestaurantContext } from '@/lib/auth/session';
import { PlanUpgradeGate } from '@/components/shared/PlanUpgradeGate';
import { KdsBoardClient } from '@/components/kds/KdsBoardClient';
import type { KitchenStation, Kot, KotItem } from '@/types/pos';

async function KdsLoader() {
  const ctx = await requireActiveRestaurantContext();

  if (!ctx.hasWaiterKdsPlan) {
    return (
      <PlanUpgradeGate
        restaurant={ctx.restaurant}
        outlet={ctx.outlet}
        staff={ctx.staff}
        featureName="Kitchen Display System (KDS)"
      />
    );
  }

  const supabase = await createClient();
  const [{ data: stations }, { data: kots }] = await Promise.all([
    supabase
      .from('kitchen_stations')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .eq('is_active', true)
      .order('sort_order', { ascending: true }),
    supabase
      .from('kots')
      .select('*')
      .eq('outlet_id', ctx.outlet.id)
      .order('created_at', { ascending: true })
      .limit(120),
  ]);

  let kotItems: KotItem[] = [];
  if (kots && kots.length > 0) {
    const { data: items } = await supabase
      .from('kot_items')
      .select('*')
      .in(
        'kot_id',
        kots.map((k) => k.id)
      )
      .order('id', { ascending: true });
    kotItems = (items as KotItem[]) ?? [];
  }

  return (
    <KdsBoardClient
      restaurant={ctx.restaurant}
      outlet={ctx.outlet}
      staff={ctx.staff}
      stations={(stations as KitchenStation[]) ?? []}
      initialKots={(kots as Kot[]) ?? []}
      initialKotItems={kotItems}
      initialNowMs={ctx.serverNowMs}
    />
  );
}

export default function KdsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#0f172a] text-slate-300 text-sm">
          Loading Kitchen Display System...
        </div>
      }
    >
      <KdsLoader />
    </Suspense>
  );
}

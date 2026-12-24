import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireActiveRestaurantContext } from '@/lib/auth/session';
import { SettingsClient } from '@/components/settings/SettingsClient';
import { PageSkeleton } from '@/components/shared/PageSkeleton';
import type { RestaurantStaff } from '@/types/pos';

async function SettingsLoader() {
  const ctx = await requireActiveRestaurantContext();
  if (ctx.staff.role !== 'owner' && ctx.staff.role !== 'manager') {
    redirect('/pos');
  }

  const supabase = await createClient();
  const { data: staffList } = await supabase
    .from('restaurant_staff')
    .select('*')
    .eq('outlet_id', ctx.outlet.id)
    .order('id', { ascending: true });

  return (
    <SettingsClient
      restaurant={ctx.restaurant}
      outlet={ctx.outlet}
      staff={ctx.staff}
      initialStaffList={(staffList as RestaurantStaff[]) ?? []}
    />
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="terminal" />}>
      <SettingsLoader />
    </Suspense>
  );
}

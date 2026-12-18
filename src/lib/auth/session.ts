import { io } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSupabaseEnv } from '@/lib/supabase/env';
import {
  isSubscriptionActive,
  type Outlet,
  type PlatformAdmin,
  type Restaurant,
  type RestaurantStaff,
  type SessionContext,
} from '@/types/pos';

export async function getSessionContext(): Promise<{
  configured: boolean;
  session: SessionContext | null;
}> {
  await io();

  const { isConfigured } = getSupabaseEnv();
  if (!isConfigured) {
    return { configured: false, session: null };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { configured: true, session: null };
  }

  const [{ data: adminRow }, { data: staffRow }] = await Promise.all([
    supabase
      .from('platform_admins')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle(),
    supabase
      .from('restaurant_staff')
      .select('*')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .maybeSingle(),
  ]);

  let restaurant: Restaurant | null = null;
  let outlet: Outlet | null = null;

  if (staffRow) {
    const [{ data: restRow }, { data: outletRow }] = await Promise.all([
      supabase
        .from('restaurants')
        .select('*')
        .eq('id', staffRow.restaurant_id)
        .maybeSingle(),
      supabase
        .from('outlets')
        .select('*')
        .eq('id', staffRow.outlet_id)
        .maybeSingle(),
    ]);
    restaurant = (restRow as Restaurant | null) ?? null;
    outlet = (outletRow as Outlet | null) ?? null;
  }

  const isServiceActive = isSubscriptionActive(restaurant);
  const hasWaiterKdsPlan = Boolean(
    restaurant && restaurant.plan_tier === 'pos_waiter_kds' && isServiceActive
  );

  return {
    configured: true,
    session: {
      userId: user.id,
      email: user.email ?? '',
      isPlatformAdmin: Boolean(adminRow),
      platformAdmin: (adminRow as PlatformAdmin | null) ?? null,
      staff: (staffRow as RestaurantStaff | null) ?? null,
      restaurant,
      outlet,
      isServiceActive,
      hasWaiterKdsPlan,
      serverNowMs: Date.now(),
    },
  };
}

export async function requireAuthenticatedContext(): Promise<SessionContext> {
  const { configured, session } = await getSessionContext();
  if (!configured) {
    redirect('/setup');
  }
  if (!session) {
    redirect('/login');
  }
  return session;
}

export async function requireActiveRestaurantContext(): Promise<
  SessionContext & {
    staff: RestaurantStaff;
    restaurant: Restaurant;
    outlet: Outlet;
  }
> {
  const session = await requireAuthenticatedContext();

  if (!session.staff || !session.restaurant || !session.outlet) {
    if (session.isPlatformAdmin) {
      redirect('/admin');
    }
    redirect('/login');
  }

  if (!session.isServiceActive) {
    redirect('/suspended');
  }

  return {
    ...session,
    staff: session.staff,
    restaurant: session.restaurant,
    outlet: session.outlet,
  };
}

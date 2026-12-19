import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { decryptVaultSecret } from '@/lib/saas/developer-settings';
import {
  WAITER_RELAY_COOKIE,
  isMissingWaiterRelayTableError,
  signWaiterSessionToken,
  verifyWaiterSessionToken,
} from '@/lib/saas/waiter-session';

const loginSchema = z.object({
  action: z.literal('login'),
  restaurantCode: z.string().trim().min(3).max(32),
  waiterName: z.string().trim().min(1).max(80),
  waiterMobile: z.string().trim().max(24).optional().default(''),
  passkey: z.string().trim().min(1).max(80),
});

const submitOrderSchema = z.object({
  action: z.literal('submit_order'),
  actionType: z.enum(['new_order', 'append_items']).optional().default('new_order'),
  localOrderRef: z.string().max(120).optional().nullable(),
  parentRelayId: z.string().uuid().optional().nullable(),
  tokenNumber: z.string().max(32).optional().nullable(),
  tableNumber: z.string().trim().min(1).max(40),
  section: z.string().max(40).optional().nullable(),
  orderType: z.enum(['dine-in', 'parcel']).optional().default('dine-in'),
  orderDate: z.string().min(8).max(20),
  totalAmount: z.number().nonnegative(),
  items: z.array(z.record(z.string(), z.unknown())).min(1),
});

const moveTableSchema = z.object({
  action: z.literal('move_table'),
  localOrderRef: z.string().max(120).optional().nullable(),
  parentRelayId: z.string().uuid().optional().nullable(),
  fromTable: z.string().trim().min(1).max(40),
  toTable: z.string().trim().min(1).max(40),
  fromSection: z.string().max(40).optional().nullable(),
  toSection: z.string().max(40).optional().nullable(),
  merged: z.boolean().optional().default(false),
  orderDate: z.string().min(8).max(20),
});

const logoutSchema = z.object({
  action: z.literal('logout'),
});

const postSchema = z.discriminatedUnion('action', [
  loginSchema,
  submitOrderSchema,
  moveTableSchema,
  logoutSchema,
]);

interface SyncedWaiterRow {
  name?: string;
  mobile?: string;
  passkey?: string;
  pin?: string;
}

async function loadActivePlan2Context(restaurantId: number) {
  const admin = createAdminClient();
  const [{ data: restaurant }, { data: snapshot }, { data: relayOrders, error: relayErr }] =
    await Promise.all([
      admin
        .from('restaurants')
        .select('id, code, name, plan_tier, subscription_status, service_stopped_reason, plan_expires_at')
        .eq('id', restaurantId)
        .maybeSingle(),
      admin
        .from('waiter_catalog_snapshots')
        .select('*')
        .eq('restaurant_id', restaurantId)
        .maybeSingle(),
      admin
        .from('waiter_relay_orders')
        .select('*')
        .eq('restaurant_id', restaurantId)
        .order('created_at', { ascending: false })
        .limit(80),
    ]);

  if (!restaurant) {
    return { ok: false as const, status: 404, error: 'Restaurant not found.' };
  }
  if (
    restaurant.subscription_status === 'suspended' ||
    restaurant.subscription_status === 'cancelled'
  ) {
    return {
      ok: false as const,
      status: 403,
      error: restaurant.service_stopped_reason || 'Restaurant service is paused.',
    };
  }
  if (
    restaurant.plan_expires_at &&
    new Date(restaurant.plan_expires_at).getTime() <= Date.now()
  ) {
    return { ok: false as const, status: 403, error: 'Restaurant subscription expired.' };
  }
  if (restaurant.plan_tier !== 'pos_waiter_kds') {
    return {
      ok: false as const,
      status: 403,
      error: 'Waiter Panel requires Plan 2 (POS + Waiter + KDS).',
    };
  }
  if (relayErr && isMissingWaiterRelayTableError(relayErr)) {
    return {
      ok: false as const,
      status: 503,
      error: 'Migration 10 SQL (waiter_relay_orders) has not been executed on Supabase.',
    };
  }

  return {
    ok: true as const,
    restaurant,
    snapshot,
    relayOrders: relayOrders ?? [],
  };
}

export async function GET() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(WAITER_RELAY_COOKIE)?.value;
    const session = verifyWaiterSessionToken(token);
    if (!session) {
      return NextResponse.json({ authenticated: false }, { status: 401 });
    }

    const ctx = await loadActivePlan2Context(session.restaurantId);
    if (!ctx.ok) {
      return NextResponse.json({ authenticated: false, error: ctx.error }, { status: ctx.status });
    }

    return NextResponse.json({
      authenticated: true,
      session,
      restaurant: ctx.restaurant,
      snapshot: ctx.snapshot,
      relayOrders: ctx.relayOrders,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load waiter relay' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const admin = createAdminClient();

    if (input.action === 'logout') {
      const res = NextResponse.json({ ok: true });
      res.cookies.delete(WAITER_RELAY_COOKIE);
      return res;
    }

    if (input.action === 'login') {
      const normalizedCode = input.restaurantCode.trim().toUpperCase();
      const { data: restaurant, error: restErr } = await admin
        .from('restaurants')
        .select('id, code, name, plan_tier, subscription_status, service_stopped_reason, plan_expires_at')
        .ilike('code', normalizedCode)
        .maybeSingle();

      if (restErr || !restaurant) {
        return NextResponse.json(
          { error: `Restaurant ID "${normalizedCode}" not found.` },
          { status: 404 }
        );
      }
      if (
        restaurant.subscription_status === 'suspended' ||
        restaurant.subscription_status === 'cancelled'
      ) {
        return NextResponse.json(
          { error: restaurant.service_stopped_reason || 'Restaurant service is currently paused.' },
          { status: 403 }
        );
      }
      if (
        restaurant.plan_expires_at &&
        new Date(restaurant.plan_expires_at).getTime() <= Date.now()
      ) {
        return NextResponse.json(
          { error: 'Restaurant subscription has expired. Contact Dominal Technology.' },
          { status: 403 }
        );
      }
      if (restaurant.plan_tier !== 'pos_waiter_kds') {
        return NextResponse.json(
          {
            error:
              'This restaurant is on Plan 1 (Only POS). Upgrade to Plan 2 in Dominal Admin to unlock the Waiter Panel.',
          },
          { status: 403 }
        );
      }

      const [{ data: snapshot, error: snapErr }, { data: ownerSecret }] = await Promise.all([
        admin
          .from('waiter_catalog_snapshots')
          .select('*')
          .eq('restaurant_id', restaurant.id)
          .maybeSingle(),
        admin
          .from('restaurant_owner_secrets')
          .select('owner_password_enc')
          .eq('restaurant_id', restaurant.id)
          .maybeSingle(),
      ]);

      if (snapErr && isMissingWaiterRelayTableError(snapErr)) {
        return NextResponse.json(
          { error: 'Run Migration 10 SQL in Supabase first before using the Waiter Panel.' },
          { status: 503 }
        );
      }

      const waitersList = (Array.isArray(snapshot?.waiters) ? snapshot?.waiters : []) as SyncedWaiterRow[];
      const settingsObj = (snapshot?.settings ?? {}) as Record<string, unknown>;
      const defaultWaiterPwd =
        typeof settingsObj.waiter_password === 'string' && settingsObj.waiter_password
          ? settingsObj.waiter_password
          : '1234';
      const decryptedOwnerPwd = decryptVaultSecret(ownerSecret?.owner_password_enc);

      const enteredName = input.waiterName.trim().toLowerCase();
      const enteredMobile = input.waiterMobile.trim();
      const enteredPass = input.passkey.trim();

      const matchedWaiter = waitersList.find((w) => {
        const wName = String(w.name ?? '').trim().toLowerCase();
        const wMobile = String(w.mobile ?? '').trim();
        return (enteredName && wName === enteredName) || (enteredMobile && wMobile === enteredMobile);
      });

      const validPasskeys = new Set<string>([defaultWaiterPwd]);
      if (decryptedOwnerPwd) validPasskeys.add(decryptedOwnerPwd);
      if (matchedWaiter?.passkey) validPasskeys.add(String(matchedWaiter.passkey));
      if (matchedWaiter?.pin) validPasskeys.add(String(matchedWaiter.pin));

      // Also check Supabase CRM restaurant_staff PINs if waiter was created there
      const { data: crmStaff } = await admin
        .from('restaurant_staff')
        .select('full_name, phone, pin_code')
        .eq('restaurant_id', restaurant.id)
        .eq('is_active', true);

      for (const s of crmStaff ?? []) {
        if (s.pin_code) validPasskeys.add(s.pin_code);
      }

      if (!validPasskeys.has(enteredPass)) {
        return NextResponse.json(
          { error: 'Invalid Waiter Passcode. Check App Settings -> Waiter Password on the counter PC.' },
          { status: 401 }
        );
      }

      const resolvedWaiterName =
        matchedWaiter?.name?.trim() || input.waiterName.trim();
      const resolvedWaiterMobile =
        matchedWaiter?.mobile?.trim() || enteredMobile;

      const sessionPayload = {
        restaurantId: restaurant.id,
        restaurantCode: restaurant.code,
        restaurantName: String(settingsObj.restaurant_name || restaurant.name),
        waiterName: resolvedWaiterName,
        waiterMobile: resolvedWaiterMobile,
      };
      const signedToken = signWaiterSessionToken(sessionPayload);

      const { data: relayOrders } = await admin
        .from('waiter_relay_orders')
        .select('*')
        .eq('restaurant_id', restaurant.id)
        .order('created_at', { ascending: false })
        .limit(80);

      const res = NextResponse.json({
        ok: true,
        session: { ...sessionPayload, exp: Date.now() + 1000 * 60 * 60 * 24 * 14 },
        restaurant,
        snapshot,
        relayOrders: relayOrders ?? [],
      });

      res.cookies.set(WAITER_RELAY_COOKIE, signedToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 60 * 60 * 24 * 14,
      });

      return res;
    }

    // Authenticated waiter mutations
    const cookieStore = await cookies();
    const session = verifyWaiterSessionToken(cookieStore.get(WAITER_RELAY_COOKIE)?.value);
    if (!session) {
      return NextResponse.json({ error: 'Waiter session expired. Sign in again.' }, { status: 401 });
    }

    const ctx = await loadActivePlan2Context(session.restaurantId);
    if (!ctx.ok) {
      return NextResponse.json({ error: ctx.error }, { status: ctx.status });
    }

    if (input.action === 'submit_order') {
      const { data, error } = await admin
        .from('waiter_relay_orders')
        .insert({
          restaurant_id: session.restaurantId,
          local_order_ref: input.localOrderRef ?? null,
          action_type: input.actionType,
          parent_relay_id: input.parentRelayId ?? null,
          token_number: input.tokenNumber ?? null,
          table_number: input.tableNumber,
          section: input.section ?? null,
          order_type: input.orderType,
          waiter_name: session.waiterName,
          waiter_mobile: session.waiterMobile || null,
          status: 'pending',
          items: input.items,
          total_amount: Number(input.totalAmount.toFixed(2)),
          order_date: input.orderDate,
        })
        .select('*')
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ ok: true, order: data });
    }

    if (input.action === 'move_table') {
      const { data, error } = await admin
        .from('waiter_relay_orders')
        .insert({
          restaurant_id: session.restaurantId,
          local_order_ref: input.localOrderRef ?? null,
          action_type: 'move_table',
          parent_relay_id: input.parentRelayId ?? null,
          table_number: input.toTable,
          section: input.toSection ?? input.fromSection ?? null,
          order_type: 'dine-in',
          waiter_name: session.waiterName,
          waiter_mobile: session.waiterMobile || null,
          status: 'pending',
          move_info: {
            from_table: input.fromTable,
            to_table: input.toTable,
            from_section: input.fromSection ?? null,
            to_section: input.toSection ?? null,
            merged: input.merged,
          },
          items: [],
          total_amount: 0,
          order_date: input.orderDate,
        })
        .select('*')
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ ok: true, order: data });
    }

    return NextResponse.json({ error: 'Unsupported action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Waiter relay error' },
      { status: 500 }
    );
  }
}

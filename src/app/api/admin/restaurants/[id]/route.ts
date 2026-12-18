import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { dateInputTo6AmIstIso } from '@/lib/saas/licensing';

const patchRestaurantSchema = z.object({
  subscriptionStatus: z.enum(['active', 'trial', 'suspended', 'cancelled']).optional(),
  serviceStoppedReason: z.string().max(240).nullable().optional(),
  planTier: z.enum(['pos_only', 'pos_waiter_kds']).optional(),
  monthlyPrice: z.number().min(0).optional(),
  planExpiresAt: z.string().nullable().optional(),
});

async function assertPlatformAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return null;

  const admin = createAdminClient();
  const { data: row } = await admin
    .from('platform_admins')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle();

  return row ? user : null;
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const adminUser = await assertPlatformAdmin();
  if (!adminUser) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await context.params;
  const restaurantId = Number(id);
  if (!Number.isInteger(restaurantId) || restaurantId <= 0) {
    return NextResponse.json({ error: 'Invalid restaurant ID' }, { status: 400 });
  }

  const body = await req.json();
  const parsed = patchRestaurantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid payload' },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: current, error: fetchErr } = await admin
    .from('restaurants')
    .select('*')
    .eq('id', restaurantId)
    .single();

  if (fetchErr || !current) {
    return NextResponse.json({ error: 'Restaurant not found' }, { status: 404 });
  }

  const updates: Record<string, unknown> = {};
  const input = parsed.data;

  if (input.subscriptionStatus !== undefined) {
    updates.subscription_status = input.subscriptionStatus;
    if (input.subscriptionStatus === 'suspended' || input.subscriptionStatus === 'cancelled') {
      updates.stopped_at = new Date().toISOString();
      updates.service_stopped_reason =
        input.serviceStoppedReason?.trim() ||
        'Service paused by SaaS administrator. Please contact support to reactivate.';
    } else {
      updates.stopped_at = null;
      updates.service_stopped_reason = null;
    }
  } else if (input.serviceStoppedReason !== undefined) {
    updates.service_stopped_reason = input.serviceStoppedReason;
  }

  if (input.planTier !== undefined) {
    updates.plan_tier = input.planTier;
  }
  if (input.monthlyPrice !== undefined) {
    updates.monthly_price = input.monthlyPrice;
  }
  if (input.planExpiresAt !== undefined) {
    updates.plan_expires_at =
      input.planExpiresAt === null || input.planExpiresAt === ''
        ? null
        : dateInputTo6AmIstIso(input.planExpiresAt) ?? input.planExpiresAt;
  }

  const { data: updated, error: updateErr } = await admin
    .from('restaurants')
    .update(updates)
    .eq('id', restaurantId)
    .select()
    .single();

  if (updateErr) {
    return NextResponse.json({ error: updateErr.message }, { status: 500 });
  }

  let action = 'updated';
  if (
    input.subscriptionStatus &&
    input.subscriptionStatus !== current.subscription_status
  ) {
    action =
      input.subscriptionStatus === 'suspended' || input.subscriptionStatus === 'cancelled'
        ? 'suspended'
        : 'activated';
  } else if (input.planTier && input.planTier !== current.plan_tier) {
    action = 'plan_changed';
  }

  await admin.from('service_audit_logs').insert({
    restaurant_id: restaurantId,
    actor_user_id: adminUser.id,
    action,
    previous_status: current.subscription_status,
    new_status: updated.subscription_status,
    previous_plan: current.plan_tier,
    new_plan: updated.plan_tier,
    reason:
      input.serviceStoppedReason ??
      (action === 'plan_changed'
        ? `Plan switched from ${current.plan_tier} to ${updated.plan_tier}`
        : null),
  });

  return NextResponse.json({ restaurant: updated });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const adminUser = await assertPlatformAdmin();
  if (!adminUser) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await context.params;
  const restaurantId = Number(id);
  if (!Number.isInteger(restaurantId) || restaurantId <= 0) {
    return NextResponse.json({ error: 'Invalid restaurant ID' }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: staffRows } = await admin
    .from('restaurant_staff')
    .select('user_id')
    .eq('restaurant_id', restaurantId);

  const { error } = await admin.from('restaurants').delete().eq('id', restaurantId);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  for (const row of staffRows ?? []) {
    if (row.user_id) {
      await admin.auth.admin.deleteUser(row.user_id);
    }
  }

  return NextResponse.json({ ok: true });
}

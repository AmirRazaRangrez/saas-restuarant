import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  addDaysAt6AmIstIso,
  dateInputTo6AmIstIso,
  signDominalUnlockCode,
} from '@/lib/saas/licensing';

const licenseSchema = z.object({
  restaurantId: z.number().int().positive(),
  deviceId: z.string().max(128).optional().or(z.literal('')),
  expiryDate: z.string().max(40).optional().or(z.literal('')),
  extendDays: z.number().int().min(1).max(3650).optional(),
  updateOnlineExpiry: z.boolean().default(true),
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

export async function POST(req: Request) {
  try {
    const adminUser = await assertPlatformAdmin();
    if (!adminUser) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json();
    const parsed = licenseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const admin = createAdminClient();
    const { data: restaurant, error: restErr } = await admin
      .from('restaurants')
      .select('id, code, name, plan_expires_at, subscription_status')
      .eq('id', input.restaurantId)
      .single();

    if (restErr || !restaurant) {
      return NextResponse.json({ error: 'Restaurant not found' }, { status: 404 });
    }

    let expiresAtIso: string | null = null;
    if (input.expiryDate?.trim()) {
      expiresAtIso = dateInputTo6AmIstIso(input.expiryDate);
    } else {
      const days = input.extendDays ?? 30;
      const baseMs = Math.max(
        Date.now(),
        restaurant.plan_expires_at ? new Date(restaurant.plan_expires_at).getTime() : 0
      );
      expiresAtIso = addDaysAt6AmIstIso(days, baseMs);
    }

    if (!expiresAtIso) {
      return NextResponse.json({ error: 'Invalid expiry date format' }, { status: 400 });
    }

    const unlockCode = signDominalUnlockCode({
      restaurantCode: restaurant.code,
      deviceId: input.deviceId?.trim() || '*',
      expiresAtIso,
    });

    if (input.updateOnlineExpiry) {
      await admin
        .from('restaurants')
        .update({
          plan_expires_at: expiresAtIso,
          ...(restaurant.subscription_status === 'suspended' ? {} : {}),
        })
        .eq('id', restaurant.id);
    }

    await admin.from('service_audit_logs').insert({
      restaurant_id: restaurant.id,
      actor_user_id: adminUser.id,
      action: 'license_generated',
      reason: `Generated 6:00 AM expiry unlock (${expiresAtIso}) for ${input.deviceId?.trim() || 'all PCs'}`,
    });

    return NextResponse.json({
      ok: true,
      unlockCode,
      expiresAtIso,
      restaurantCode: restaurant.code,
      deviceId: input.deviceId?.trim() || '*',
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to generate license code' },
      { status: 500 }
    );
  }
}

import { NextResponse } from 'next/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getSupabaseEnv } from '@/lib/supabase/env';
import { decryptVaultSecret, encryptVaultSecret, verifyDeveloperPassword } from '@/lib/saas/developer-settings';
import { formatIstDateTime } from '@/lib/saas/licensing';
import {
  generateDeviceSecret,
  hashDeviceSecret,
  isMissingTerminalsTableError,
} from '@/lib/saas/desktop-terminal';

const activateSchema = z.object({
  restaurantCode: z.string().trim().min(3, 'Restaurant ID is required').max(32),
  ownerPassword: z.string().trim().min(6, 'Owner password is required').max(72),
  developerPassword: z.string().trim().min(4, 'Developer password is required').max(72),
  deviceId: z.string().min(8).max(128),
  machineHostname: z.string().max(120).optional().default('Windows POS'),
  osPlatform: z.string().max(60).optional().default('win32'),
  appVersion: z.string().max(32).optional().default('1.0.0'),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = activateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid activation details' },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const { url, publishableKey, isConfigured } = getSupabaseEnv();
    if (!isConfigured) {
      return NextResponse.json(
        { error: 'Supabase environment variables are missing on server.' },
        { status: 500 }
      );
    }

    const admin = createAdminClient();

    // 1. Verify Developer Password (checks Developer Settings vault or default fallback)
    const devOk = await verifyDeveloperPassword(admin, input.developerPassword);
    if (!devOk) {
      return NextResponse.json(
        { error: 'Invalid Developer Password. Check Developer Settings in Dominal Admin.' },
        { status: 401 }
      );
    }

    // 2. Confirm pos_terminals table exists in Supabase
    const { error: schemaCheckErr } = await admin
      .from('pos_terminals')
      .select('id', { count: 'exact', head: true });
    if (isMissingTerminalsTableError(schemaCheckErr)) {
      return NextResponse.json(
        {
          error:
            'Database table pos_terminals is missing in Supabase. Run Migration 8 SQL first.',
        },
        { status: 503 }
      );
    }

    // 3. Locate & verify Target Restaurant exists in Supabase
    const normalizedCode = input.restaurantCode.trim().toUpperCase();
    const { data: restaurant, error: restErr } = await admin
      .from('restaurants')
      .select(
        'id, code, name, owner_name, owner_email, owner_phone, plan_tier, subscription_status, service_stopped_reason, plan_expires_at'
      )
      .ilike('code', normalizedCode)
      .maybeSingle();

    if (restErr || !restaurant) {
      return NextResponse.json(
        {
          error: `Restaurant ID "${normalizedCode}" not found. Register it first in Dominal Admin.`,
        },
        { status: 404 }
      );
    }

    if (
      restaurant.subscription_status === 'suspended' ||
      restaurant.subscription_status === 'cancelled'
    ) {
      return NextResponse.json(
        {
          error:
            restaurant.service_stopped_reason ||
            'This restaurant account is paused. Resume service in Dominal Admin first.',
        },
        { status: 403 }
      );
    }

    if (
      restaurant.plan_expires_at &&
      new Date(restaurant.plan_expires_at).getTime() <= Date.now()
    ) {
      return NextResponse.json(
        {
          error: `Subscription for ${restaurant.name} (${restaurant.code}) expired on ${formatIstDateTime(
            restaurant.plan_expires_at
          )}. Extend validity in Dominal Admin first.`,
        },
        { status: 403 }
      );
    }

    // 4. Verify Owner Password against the restaurant's owner login in Supabase Auth
    const authVerifier = createSupabaseClient(url, publishableKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: ownerLogin, error: ownerLoginErr } =
      await authVerifier.auth.signInWithPassword({
        email: restaurant.owner_email.trim().toLowerCase(),
        password: input.ownerPassword,
      });

    if (ownerLoginErr || !ownerLogin.session || !ownerLogin.user) {
      return NextResponse.json(
        { error: `Invalid Owner Password for Restaurant ID ${restaurant.code}.` },
        { status: 401 }
      );
    }

    const [{ data: outlet }, { data: staffRow }, { data: primaryAdmin }, { data: ownerSecret }] = await Promise.all([
      admin
        .from('outlets')
        .select('id, name, address, city, state, phone, gstin, fssai_no, default_tax_rate, tax_inclusive, receipt_footer')
        .eq('restaurant_id', restaurant.id)
        .eq('is_active', true)
        .order('id', { ascending: true })
        .limit(1)
        .maybeSingle(),
      admin
        .from('restaurant_staff')
        .select('id, role, full_name, is_active')
        .eq('restaurant_id', restaurant.id)
        .eq('user_id', ownerLogin.user.id)
        .maybeSingle(),
      admin
        .from('platform_admins')
        .select('user_id')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle(),
      admin
        .from('restaurant_owner_secrets')
        .select('owner_password_enc, pos_owner_password_enc, pos_admin_password_enc, pos_password_updated_at, pos_password_source')
        .eq('restaurant_id', restaurant.id)
        .maybeSingle(),
    ]);

    if (!outlet) {
      return NextResponse.json(
        { error: `No active outlet found for ${restaurant.name} (${restaurant.code}).` },
        { status: 400 }
      );
    }

    if (!staffRow || !staffRow.is_active) {
      return NextResponse.json(
        { error: `Owner login is inactive for ${restaurant.name} (${restaurant.code}).` },
        { status: 403 }
      );
    }

    // 5. Persist desktop terminal hardware registration in Supabase pos_terminals
    const deviceSecret = generateDeviceSecret();
    const deviceSecretHash = hashDeviceSecret(deviceSecret);
    const terminalLabel = input.machineHostname.trim() || 'Billing Counter';

    const { data: terminalRow, error: termErr } = await admin
      .from('pos_terminals')
      .upsert(
        {
          restaurant_id: restaurant.id,
          outlet_id: outlet.id,
          staff_id: staffRow.id,
          device_id: input.deviceId.trim(),
          device_secret_hash: deviceSecretHash,
          terminal_name: terminalLabel,
          machine_hostname: input.machineHostname.trim() || null,
          os_platform: input.osPlatform,
          app_version: input.appVersion,
          bound_email: restaurant.owner_email,
          registered_by_admin_id: primaryAdmin?.user_id ?? null,
          is_active: true,
          revoked_reason: null,
          last_seen_at: new Date().toISOString(),
        },
        { onConflict: 'device_id' }
      )
      .select('id, terminal_name, device_id')
      .single();

    if (termErr || !terminalRow) {
      return NextResponse.json(
        { error: termErr?.message ?? 'Failed to save terminal registration in Supabase.' },
        { status: 500 }
      );
    }

    await admin.from('service_audit_logs').insert({
      restaurant_id: restaurant.id,
      actor_user_id: primaryAdmin?.user_id ?? null,
      action: 'terminal_activated',
      reason: `Registered terminal "${terminalRow.terminal_name}" (${input.machineHostname}) via Developer Password`,
    });

    // Backfill owner_password_enc / pos_owner_password_enc quietly on successful activation when missing
    const existingOwnerEnc = ownerSecret?.owner_password_enc;
    const existingPosOwnerPlain = decryptVaultSecret(ownerSecret?.pos_owner_password_enc);
    const existingPosAdminPlain = decryptVaultSecret(ownerSecret?.pos_admin_password_enc);
    if (!existingOwnerEnc) {
      const enc = encryptVaultSecret(input.ownerPassword);
      await admin
        .from('restaurant_owner_secrets')
        .upsert(
          {
            restaurant_id: restaurant.id,
            owner_password_enc: enc,
            ...(existingPosOwnerPlain ? {} : { pos_owner_password_enc: enc, pos_password_updated_at: new Date().toISOString(), pos_password_source: 'developer' }),
          },
          { onConflict: 'restaurant_id' }
        );
    }

    return NextResponse.json({
      ok: true,
      restaurant: {
        id: restaurant.id,
        code: restaurant.code,
        name: restaurant.name,
        owner_name: restaurant.owner_name,
        owner_phone: restaurant.owner_phone,
        plan_tier: restaurant.plan_tier,
        plan_expires_at: restaurant.plan_expires_at,
      },
      serverNowMs: Date.now(),
      outlet,
      posOwnerPassword: existingPosOwnerPlain || input.ownerPassword,
      posAdminPassword: existingPosAdminPlain || null,
      posPasswordUpdatedAt: ownerSecret?.pos_password_updated_at ?? null,
      posPasswordSource: ownerSecret?.pos_password_source ?? null,
      terminalId: terminalRow.id,
      deviceId: terminalRow.device_id,
      deviceSecret,
      terminalEmail: restaurant.owner_email,
      staffRole: staffRow.role,
      staffName: staffRow.full_name,
      session: {
        access_token: ownerLogin.session.access_token,
        refresh_token: ownerLogin.session.refresh_token,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Terminal activation error' },
      { status: 500 }
    );
  }
}

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { decryptVaultSecret } from '@/lib/saas/developer-settings';
import {
  isMissingTerminalsTableError,
  verifyDeviceSecretHash,
} from '@/lib/saas/desktop-terminal';

const statusSchema = z.object({
  deviceId: z.string().min(8).max(128),
  deviceSecret: z.string().min(16).max(256),
  appVersion: z.string().max(32).optional(),
  machineHostname: z.string().max(120).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = statusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { valid: false, reason: 'invalid_payload', message: 'Invalid terminal verification payload.' },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const admin = createAdminClient();

    const { data: terminal, error: termErr } = await admin
      .from('pos_terminals')
      .select(
        'id, restaurant_id, outlet_id, staff_id, device_id, device_secret_hash, terminal_name, bound_email, is_active, revoked_reason'
      )
      .eq('device_id', input.deviceId.trim())
      .maybeSingle();

    if (isMissingTerminalsTableError(termErr)) {
      return NextResponse.json(
        {
          valid: false,
          reason: 'schema_missing',
          message: 'pos_terminals table does not exist in Supabase yet.',
        },
        { status: 503 }
      );
    }

    if (termErr || !terminal) {
      return NextResponse.json(
        {
          valid: false,
          reason: 'not_registered',
          message: 'This computer is not registered in Supabase. SaaS Admin activation is required.',
        },
        { status: 404 }
      );
    }

    if (!verifyDeviceSecretHash(input.deviceSecret, terminal.device_secret_hash)) {
      return NextResponse.json(
        {
          valid: false,
          reason: 'invalid_secret',
          message: 'Terminal secret mismatch against Supabase. Re-activation required.',
        },
        { status: 401 }
      );
    }

    if (!terminal.is_active) {
      return NextResponse.json(
        {
          valid: false,
          reason: 'revoked',
          message:
            terminal.revoked_reason ||
            'This POS terminal has been deactivated by the SaaS Administrator.',
        },
        { status: 403 }
      );
    }

    const { data: restaurant } = await admin
      .from('restaurants')
      .select('id, code, name, owner_name, owner_phone, plan_tier, subscription_status, service_stopped_reason, plan_expires_at')
      .eq('id', terminal.restaurant_id)
      .maybeSingle();

    if (!restaurant) {
      return NextResponse.json(
        {
          valid: false,
          reason: 'restaurant_missing',
          message: 'Restaurant record no longer exists in Supabase.',
        },
        { status: 404 }
      );
    }

    if (terminal.staff_id) {
      const { data: staffRow } = await admin
        .from('restaurant_staff')
        .select('id, is_active')
        .eq('id', terminal.staff_id)
        .maybeSingle();

      if (!staffRow || !staffRow.is_active) {
        return NextResponse.json(
          {
            valid: false,
            reason: 'staff_inactive',
            message: 'Assigned terminal staff account is disabled or deleted in Supabase.',
          },
          { status: 403 }
        );
      }
    }

    const [{ data: outlet }, { data: ownerSecret }] = await Promise.all([
      admin
        .from('outlets')
        .select('id, name, address, city, state, phone, gstin, fssai_no, default_tax_rate, tax_inclusive, receipt_footer')
        .eq('id', terminal.outlet_id)
        .maybeSingle(),
      admin
        .from('restaurant_owner_secrets')
        .select('pos_owner_password_enc, pos_admin_password_enc, pos_password_updated_at, pos_password_source')
        .eq('restaurant_id', restaurant.id)
        .maybeSingle(),
    ]);

    const posOwnerPassword = decryptVaultSecret(ownerSecret?.pos_owner_password_enc);
    const posAdminPassword = decryptVaultSecret(ownerSecret?.pos_admin_password_enc);

    await admin
      .from('pos_terminals')
      .update({
        last_seen_at: new Date().toISOString(),
        ...(input.appVersion ? { app_version: input.appVersion } : {}),
        ...(input.machineHostname ? { machine_hostname: input.machineHostname } : {}),
      })
      .eq('id', terminal.id);

    const nowMs = Date.now();
    const expired = Boolean(
      restaurant.plan_expires_at && new Date(restaurant.plan_expires_at).getTime() <= nowMs
    );
    const suspended =
      restaurant.subscription_status === 'suspended' ||
      restaurant.subscription_status === 'cancelled';

    return NextResponse.json({
      valid: true,
      suspended,
      expired,
      planExpiresAt: restaurant.plan_expires_at,
      serverNowMs: nowMs,
      suspendedReason: restaurant.service_stopped_reason,
      restaurant,
      outlet,
      posOwnerPassword,
      posAdminPassword,
      posPasswordUpdatedAt: ownerSecret?.pos_password_updated_at ?? null,
      posPasswordSource: ownerSecret?.pos_password_source ?? null,
      terminal: {
        id: terminal.id,
        deviceId: terminal.device_id,
        terminalName: terminal.terminal_name,
        boundEmail: terminal.bound_email,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        valid: false,
        reason: 'error',
        message: err instanceof Error ? err.message : 'Status check failed',
      },
      { status: 500 }
    );
  }
}

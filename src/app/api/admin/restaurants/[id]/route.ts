import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertPlatformAdmin } from '@/lib/saas/admin-auth';
import {
  decryptVaultSecret,
  encryptVaultSecret,
  isMissingVaultTableError,
} from '@/lib/saas/developer-settings';
import { isMissingTerminalsTableError } from '@/lib/saas/desktop-terminal';
import { dateInputTo6AmIstIso } from '@/lib/saas/licensing';

const patchRestaurantSchema = z.object({
  subscriptionStatus: z.enum(['active', 'trial', 'suspended', 'cancelled']).optional(),
  serviceStoppedReason: z.string().max(240).nullable().optional(),
  planTier: z.enum(['pos_only', 'pos_waiter_kds']).optional(),
  monthlyPrice: z.number().min(0).optional(),
  planExpiresAt: z.string().nullable().optional(),
  // Editable restaurant + owner + outlet fields
  name: z.string().trim().min(2).max(100).optional(),
  ownerName: z.string().trim().min(2).max(80).optional(),
  ownerPhone: z.string().trim().max(20).nullable().optional(),
  ownerEmail: z.string().trim().email().optional(),
  ownerPassword: z.string().trim().min(6).max(72).optional(),
  syncPosOwnerPassword: z.boolean().optional(),
  posOwnerPassword: z.string().trim().min(1).max(72).optional(),
  posAdminPassword: z.string().trim().min(1).max(72).optional(),
  outletName: z.string().trim().min(2).max(100).optional(),
  city: z.string().trim().max(60).nullable().optional(),
  state: z.string().trim().max(60).nullable().optional(),
  address: z.string().trim().max(240).nullable().optional(),
  outletPhone: z.string().trim().max(20).nullable().optional(),
  gstin: z.string().trim().max(30).nullable().optional(),
  fssaiNo: z.string().trim().max(30).nullable().optional(),
  invoicePrefix: z.string().trim().min(1).max(16).optional(),
  defaultTaxRate: z.number().min(0).max(100).optional(),
  taxInclusive: z.boolean().optional(),
  receiptFooter: z.string().trim().max(200).optional(),
});

export async function GET(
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
  const [
    { data: restaurant, error: restErr },
    { data: outlet },
    { data: staff },
    { data: auditLogs },
    terminalsResult,
    secretResult,
  ] = await Promise.all([
    admin.from('restaurants').select('*').eq('id', restaurantId).maybeSingle(),
    admin
      .from('outlets')
      .select('*')
      .eq('restaurant_id', restaurantId)
      .order('id', { ascending: true })
      .limit(1)
      .maybeSingle(),
    admin
      .from('restaurant_staff')
      .select('id, restaurant_id, outlet_id, user_id, full_name, email, phone, role, pin_code, is_active, created_at')
      .eq('restaurant_id', restaurantId)
      .order('id', { ascending: true }),
    admin
      .from('service_audit_logs')
      .select('*')
      .eq('restaurant_id', restaurantId)
      .order('created_at', { ascending: false })
      .limit(30),
    admin
      .from('pos_terminals')
      .select(
        'id, restaurant_id, outlet_id, staff_id, device_id, terminal_name, machine_hostname, os_platform, app_version, bound_email, is_active, revoked_reason, last_seen_at, created_at'
      )
      .eq('restaurant_id', restaurantId)
      .order('last_seen_at', { ascending: false }),
    admin
      .from('restaurant_owner_secrets')
      .select(
        'owner_password_enc, pos_owner_password_enc, pos_admin_password_enc, pos_password_updated_at, pos_password_source, updated_at'
      )
      .eq('restaurant_id', restaurantId)
      .maybeSingle(),
  ]);

  if (restErr || !restaurant) {
    return NextResponse.json({ error: 'Restaurant not found' }, { status: 404 });
  }

  const vaultSchemaReady = !isMissingVaultTableError(secretResult.error);
  const terminalsSchemaReady = !isMissingTerminalsTableError(terminalsResult.error);
  const ownerPassword = vaultSchemaReady
    ? decryptVaultSecret(secretResult.data?.owner_password_enc)
    : null;
  const posOwnerPassword = vaultSchemaReady
    ? decryptVaultSecret(secretResult.data?.pos_owner_password_enc)
    : null;
  const posAdminPassword = vaultSchemaReady
    ? decryptVaultSecret(secretResult.data?.pos_admin_password_enc)
    : null;

  return NextResponse.json({
    restaurant,
    outlet: outlet ?? null,
    staff: staff ?? [],
    auditLogs: auditLogs ?? [],
    terminals: terminalsSchemaReady ? (terminalsResult.data ?? []) : [],
    ownerPassword,
    posOwnerPassword,
    posAdminPassword,
    posPasswordUpdatedAt: secretResult.data?.pos_password_updated_at ?? null,
    posPasswordSource: secretResult.data?.pos_password_source ?? null,
    vaultSchemaReady,
    terminalsSchemaReady,
  });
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

  const input = parsed.data;
  const updates: Record<string, unknown> = {};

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

  if (input.planTier !== undefined) updates.plan_tier = input.planTier;
  if (input.monthlyPrice !== undefined) updates.monthly_price = input.monthlyPrice;
  if (input.name !== undefined) updates.name = input.name;
  if (input.ownerName !== undefined) updates.owner_name = input.ownerName;
  if (input.ownerPhone !== undefined) updates.owner_phone = input.ownerPhone || null;
  if (input.ownerEmail !== undefined) updates.owner_email = input.ownerEmail.toLowerCase();

  if (input.planExpiresAt !== undefined) {
    updates.plan_expires_at =
      input.planExpiresAt === null || input.planExpiresAt === ''
        ? null
        : dateInputTo6AmIstIso(input.planExpiresAt) ?? input.planExpiresAt;
  }

  // Update Owner Auth email/password if requested
  if (input.ownerEmail !== undefined || input.ownerPassword !== undefined) {
    const { data: ownerStaff } = await admin
      .from('restaurant_staff')
      .select('id, user_id')
      .eq('restaurant_id', restaurantId)
      .eq('role', 'owner')
      .order('id', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (ownerStaff?.user_id) {
      const authUpdates: { email?: string; password?: string; email_confirm?: boolean } = {};
      if (input.ownerEmail !== undefined && input.ownerEmail.toLowerCase() !== current.owner_email) {
        authUpdates.email = input.ownerEmail.toLowerCase();
        authUpdates.email_confirm = true;
      }
      if (input.ownerPassword !== undefined) {
        authUpdates.password = input.ownerPassword;
      }
      if (Object.keys(authUpdates).length > 0) {
        const { error: authUpdErr } = await admin.auth.admin.updateUserById(
          ownerStaff.user_id,
          authUpdates
        );
        if (authUpdErr) {
          return NextResponse.json({ error: authUpdErr.message }, { status: 400 });
        }
      }
    }

    const vaultUpsert: Record<string, unknown> = {
      restaurant_id: restaurantId,
    };
    let touchVault = false;

    if (input.ownerPassword !== undefined) {
      const encOwner = encryptVaultSecret(input.ownerPassword);
      vaultUpsert.owner_password_enc = encOwner;
      if (input.syncPosOwnerPassword !== false) {
        vaultUpsert.pos_owner_password_enc = encOwner;
        vaultUpsert.pos_password_updated_at = new Date().toISOString();
        vaultUpsert.pos_password_source = 'developer';
      }
      touchVault = true;
    }

    if (input.posOwnerPassword !== undefined) {
      vaultUpsert.pos_owner_password_enc = encryptVaultSecret(input.posOwnerPassword);
      vaultUpsert.pos_password_updated_at = new Date().toISOString();
      vaultUpsert.pos_password_source = 'developer';
      touchVault = true;
    }

    if (input.posAdminPassword !== undefined) {
      vaultUpsert.pos_admin_password_enc = encryptVaultSecret(input.posAdminPassword);
      vaultUpsert.pos_password_updated_at = new Date().toISOString();
      vaultUpsert.pos_password_source = 'developer';
      touchVault = true;
    }

    if (touchVault) {
      const { error: vaultErr } = await admin
        .from('restaurant_owner_secrets')
        .upsert(vaultUpsert, { onConflict: 'restaurant_id' });

      if (vaultErr) {
        if (isMissingVaultTableError(vaultErr)) {
          return NextResponse.json(
            {
              error:
                'Password vault table (restaurant_owner_secrets) is missing in Supabase. Run the Vault SQL migration first.',
            },
            { status: 503 }
          );
        }
        return NextResponse.json({ error: vaultErr.message }, { status: 500 });
      }
    }
  } else if (input.posOwnerPassword !== undefined || input.posAdminPassword !== undefined) {
    const vaultUpsert: Record<string, unknown> = {
      restaurant_id: restaurantId,
      pos_password_updated_at: new Date().toISOString(),
      pos_password_source: 'developer',
    };
    if (input.posOwnerPassword !== undefined) {
      vaultUpsert.pos_owner_password_enc = encryptVaultSecret(input.posOwnerPassword);
    }
    if (input.posAdminPassword !== undefined) {
      vaultUpsert.pos_admin_password_enc = encryptVaultSecret(input.posAdminPassword);
    }
    const { error: vaultErr } = await admin
      .from('restaurant_owner_secrets')
      .upsert(vaultUpsert, { onConflict: 'restaurant_id' });

    if (vaultErr) {
      if (isMissingVaultTableError(vaultErr)) {
        return NextResponse.json(
          {
            error:
              'Password vault table (restaurant_owner_secrets) is missing in Supabase. Run the Vault SQL migration first.',
          },
          { status: 503 }
        );
      }
      return NextResponse.json({ error: vaultErr.message }, { status: 500 });
    }
  }

  // Keep owner staff profile synced when owner fields change
  if (
    input.ownerName !== undefined ||
    input.ownerPhone !== undefined ||
    input.ownerEmail !== undefined
  ) {
    const staffUpdates: Record<string, unknown> = {};
    if (input.ownerName !== undefined) staffUpdates.full_name = input.ownerName;
    if (input.ownerPhone !== undefined) staffUpdates.phone = input.ownerPhone || null;
    if (input.ownerEmail !== undefined) staffUpdates.email = input.ownerEmail.toLowerCase();
    await admin
      .from('restaurant_staff')
      .update(staffUpdates)
      .eq('restaurant_id', restaurantId)
      .eq('role', 'owner');
  }

  let updated = current;
  if (Object.keys(updates).length > 0) {
    const { data: restUpdated, error: updateErr } = await admin
      .from('restaurants')
      .update(updates)
      .eq('id', restaurantId)
      .select()
      .single();

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }
    updated = restUpdated;
  }

  // Update primary outlet details if any outlet field is provided
  const outletUpdates: Record<string, unknown> = {};
  if (input.outletName !== undefined) outletUpdates.name = input.outletName;
  if (input.city !== undefined) outletUpdates.city = input.city || null;
  if (input.state !== undefined) outletUpdates.state = input.state || null;
  if (input.address !== undefined) outletUpdates.address = input.address || null;
  if (input.outletPhone !== undefined) outletUpdates.phone = input.outletPhone || null;
  if (input.gstin !== undefined) outletUpdates.gstin = input.gstin || null;
  if (input.fssaiNo !== undefined) outletUpdates.fssai_no = input.fssaiNo || null;
  if (input.invoicePrefix !== undefined) outletUpdates.invoice_prefix = input.invoicePrefix;
  if (input.defaultTaxRate !== undefined) outletUpdates.default_tax_rate = input.defaultTaxRate;
  if (input.taxInclusive !== undefined) outletUpdates.tax_inclusive = input.taxInclusive;
  if (input.receiptFooter !== undefined) outletUpdates.receipt_footer = input.receiptFooter;

  let updatedOutlet = null;
  if (Object.keys(outletUpdates).length > 0) {
    const { data: firstOutlet } = await admin
      .from('outlets')
      .select('id')
      .eq('restaurant_id', restaurantId)
      .order('id', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (firstOutlet) {
      const { data: oUpd, error: oErr } = await admin
        .from('outlets')
        .update(outletUpdates)
        .eq('id', firstOutlet.id)
        .select()
        .single();
      if (oErr) {
        return NextResponse.json({ error: oErr.message }, { status: 500 });
      }
      updatedOutlet = oUpd;
    }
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
  } else if (
    input.ownerPassword !== undefined ||
    input.posOwnerPassword !== undefined ||
    input.posAdminPassword !== undefined
  ) {
    action = 'owner_password_updated';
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
        : action === 'owner_password_updated'
          ? 'Owner password updated by Developer Admin'
          : null),
  });

  return NextResponse.json({ restaurant: updated, outlet: updatedOutlet });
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

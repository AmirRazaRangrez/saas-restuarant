import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertPlatformAdmin } from '@/lib/saas/admin-auth';
import {
  encryptVaultSecret,
  isMissingVaultTableError,
} from '@/lib/saas/developer-settings';
import { isMissingTerminalsTableError } from '@/lib/saas/desktop-terminal';
import { addDaysAt6AmIstIso, dateInputTo6AmIstIso } from '@/lib/saas/licensing';
import { seedStarterRestaurantCatalog } from '@/lib/saas/starter-seed';

const createRestaurantSchema = z.object({
  restaurantName: z.string().trim().min(2).max(100),
  ownerName: z.string().trim().min(2).max(80),
  ownerEmail: z.string().trim().email().optional().or(z.literal('')),
  ownerPassword: z
    .string()
    .trim()
    .min(6, 'Owner password must be at least 6 characters')
    .max(72)
    .optional()
    .or(z.literal('')),
  ownerPhone: z.string().trim().max(20).optional().or(z.literal('')),
  planTier: z.enum(['pos_only', 'pos_waiter_kds']),
  subscriptionStatus: z.enum(['active', 'trial']).default('active'),
  planExpiresDate: z.string().max(40).optional().or(z.literal('')),
  validityDays: z.number().int().min(0).max(3650).optional(),
  monthlyPrice: z.number().min(0).optional(),
  outletName: z.string().trim().min(2).max(100).default('Main Branch'),
  city: z.string().max(60).optional().or(z.literal('')),
  gstin: z.string().max(30).optional().or(z.literal('')),
  fssaiNo: z.string().max(30).optional().or(z.literal('')),
  taxRate: z.number().min(0).max(100).default(5),
  taxInclusive: z.boolean().default(false),
  seedDemoData: z.boolean().default(true),
});

function generatePassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 40) +
    '-' +
    Math.floor(1000 + Math.random() * 9000)
  );
}

export async function GET() {
  const adminUser = await assertPlatformAdmin();
  if (!adminUser) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const admin = createAdminClient();
  const [
    { data: restaurants, error: restErr },
    { data: outlets },
    { data: staff },
    { data: logs },
    terminalsResult,
    vaultResult,
  ] = await Promise.all([
    admin.from('restaurants').select('*').order('created_at', { ascending: false }),
    admin.from('outlets').select('*').order('id', { ascending: true }),
    admin
      .from('restaurant_staff')
      .select('id, restaurant_id, outlet_id, full_name, email, phone, role, is_active'),
    admin
      .from('service_audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50),
    admin
      .from('pos_terminals')
      .select(
        'id, restaurant_id, outlet_id, staff_id, device_id, terminal_name, machine_hostname, os_platform, app_version, bound_email, is_active, revoked_reason, last_seen_at, created_at'
      )
      .order('last_seen_at', { ascending: false }),
    admin.from('saas_developer_settings').select('id', { count: 'exact', head: true }),
  ]);

  if (restErr) {
    return NextResponse.json({ error: restErr.message }, { status: 500 });
  }

  const terminalsSchemaReady = !isMissingTerminalsTableError(terminalsResult.error);
  const vaultSchemaReady = !isMissingVaultTableError(vaultResult.error);

  return NextResponse.json({
    restaurants: restaurants ?? [],
    outlets: outlets ?? [],
    staff: staff ?? [],
    auditLogs: logs ?? [],
    terminals: terminalsSchemaReady ? (terminalsResult.data ?? []) : [],
    terminalsSchemaReady,
    vaultSchemaReady,
  });
}

export async function POST(req: Request) {
  const adminUser = await assertPlatformAdmin();
  if (!adminUser) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = await req.json();
  const parsed = createRestaurantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid payload' },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const password = input.ownerPassword?.trim() || generatePassword();
  const admin = createAdminClient();

  let createdAuthUserId: string | null = null;
  let createdRestaurantId: number | null = null;

  try {
    // Generate unique Restaurant ID upfront so email can derive cleanly when omitted
    let code = `REST-${Math.floor(10000 + Math.random() * 89999)}`;
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data: clash } = await admin
        .from('restaurants')
        .select('id')
        .eq('code', code)
        .maybeSingle();
      if (!clash) break;
      code = `REST-${Math.floor(10000 + Math.random() * 89999)}`;
    }

    const resolvedOwnerEmail =
      input.ownerEmail?.trim().toLowerCase() || `${code.toLowerCase()}@owner.dominal.in`;

    // 1. Create Auth User for restaurant owner
    const { data: authData, error: authErr } = await admin.auth.admin.createUser({
      email: resolvedOwnerEmail,
      password,
      email_confirm: true,
      app_metadata: { role: 'owner' },
    });

    if (authErr || !authData.user) {
      return NextResponse.json(
        { error: authErr?.message ?? 'Failed to create owner auth account' },
        { status: 400 }
      );
    }
    createdAuthUserId = authData.user.id;

    // 2. Create Restaurant Tenant
    const slug = slugify(input.restaurantName);
    const defaultPrice = input.planTier === 'pos_only' ? 999 : 1499;

    const planExpiresAt =
      (input.planExpiresDate?.trim() ? dateInputTo6AmIstIso(input.planExpiresDate) : null) ??
      (input.validityDays && input.validityDays > 0
        ? addDaysAt6AmIstIso(input.validityDays, Date.now())
        : null);

    const { data: restaurant, error: restErr } = await admin
      .from('restaurants')
      .insert({
        code,
        name: input.restaurantName.trim(),
        slug,
        owner_name: input.ownerName.trim(),
        owner_email: resolvedOwnerEmail,
        owner_phone: input.ownerPhone?.trim() || null,
        plan_tier: input.planTier,
        subscription_status: input.subscriptionStatus,
        plan_expires_at: planExpiresAt,
        monthly_price: input.monthlyPrice ?? defaultPrice,
      })
      .select()
      .single();

    if (restErr || !restaurant) {
      throw new Error(restErr?.message ?? 'Failed to create restaurant');
    }
    createdRestaurantId = restaurant.id;

    // 3. Create Primary Outlet
    const { data: outlet, error: outletErr } = await admin
      .from('outlets')
      .insert({
        restaurant_id: restaurant.id,
        name: input.outletName.trim() || 'Main Branch',
        code: 'MAIN-01',
        city: input.city?.trim() || null,
        phone: input.ownerPhone?.trim() || null,
        gstin: input.gstin?.trim() || null,
        fssai_no: input.fssaiNo?.trim() || null,
        default_tax_rate: input.taxRate,
        tax_inclusive: input.taxInclusive,
      })
      .select()
      .single();

    if (outletErr || !outlet) {
      throw new Error(outletErr?.message ?? 'Failed to create outlet');
    }

    // 4. Link Owner Staff record
    const { error: staffErr } = await admin.from('restaurant_staff').insert({
      restaurant_id: restaurant.id,
      outlet_id: outlet.id,
      user_id: createdAuthUserId,
      full_name: input.ownerName.trim(),
      email: resolvedOwnerEmail,
      phone: input.ownerPhone?.trim() || null,
      role: 'owner',
      pin_code: '1111',
    });

    if (staffErr) {
      throw new Error(staffErr.message);
    }

    // 5. Save encrypted Owner Password + initial POS Counter Password in server-only vault
    const encPassword = encryptVaultSecret(password);
    await admin
      .from('restaurant_owner_secrets')
      .upsert(
        {
          restaurant_id: restaurant.id,
          owner_password_enc: encPassword,
          pos_owner_password_enc: encPassword,
          pos_password_updated_at: new Date().toISOString(),
          pos_password_source: 'developer',
        },
        { onConflict: 'restaurant_id' }
      );

    // 6. Seed starter menu, stations & tables
    if (input.seedDemoData) {
      await seedStarterRestaurantCatalog(admin, restaurant.id, outlet.id);
    }

    // 7. Write service audit log
    await admin.from('service_audit_logs').insert({
      restaurant_id: restaurant.id,
      actor_user_id: adminUser.id,
      action: 'created',
      new_status: input.subscriptionStatus,
      new_plan: input.planTier,
      reason: 'Account provisioned by Developer Admin',
    });

    return NextResponse.json(
      {
        restaurant,
        outlet,
        credentials: {
          restaurantName: restaurant.name,
          code: restaurant.code,
          ownerPhone: restaurant.owner_phone,
          email: resolvedOwnerEmail,
          password,
          pinCode: '1111',
        },
      },
      { status: 201 }
    );
  } catch (err) {
    if (createdRestaurantId) {
      await admin.from('restaurants').delete().eq('id', createdRestaurantId);
    }
    if (createdAuthUserId) {
      await admin.auth.admin.deleteUser(createdAuthUserId);
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Provisioning failed' },
      { status: 500 }
    );
  }
}

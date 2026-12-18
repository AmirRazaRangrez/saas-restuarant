import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  generateDeviceSecret,
  hashDeviceSecret,
  isMissingTerminalsTableError,
  verifyAdminCredentials,
} from '@/lib/saas/desktop-terminal';

const activateSchema = z.object({
  adminEmail: z.string().email(),
  adminPassword: z.string().min(6).max(72),
  restaurantCode: z.string().min(3).max(32),
  deviceId: z.string().min(8).max(128),
  machineHostname: z.string().max(120).optional().default('Windows POS'),
  osPlatform: z.string().max(60).optional().default('win32'),
  appVersion: z.string().max(32).optional().default('1.0.0'),
  deviceMode: z.enum(['existing_staff', 'new_terminal_login']).default('new_terminal_login'),
  terminalEmail: z.string().email(),
  terminalPassword: z.string().min(6).max(72),
  terminalName: z.string().max(60).optional().default('Main POS Terminal'),
  terminalFullName: z.string().max(80).optional().default('POS Counter Terminal'),
  terminalRole: z.enum(['cashier', 'manager']).optional().default('cashier'),
  terminalPin: z.string().min(4).max(8).optional().default('1234'),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = activateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid activation payload' },
        { status: 400 }
      );
    }

    const input = parsed.data;

    // 1. Verify SaaS Platform Admin exists in Supabase Auth + platform_admins
    const adminCheck = await verifyAdminCredentials(input.adminEmail, input.adminPassword);
    if (!adminCheck.ok) {
      return NextResponse.json({ error: adminCheck.error }, { status: adminCheck.status });
    }
    const { user: adminUser, authVerifier, admin } = adminCheck;

    // 2. Confirm pos_terminals table exists in Supabase before mutating anything
    const { error: schemaCheckErr } = await admin
      .from('pos_terminals')
      .select('id', { count: 'exact', head: true });
    if (isMissingTerminalsTableError(schemaCheckErr)) {
      return NextResponse.json(
        {
          error:
            'Database table pos_terminals is missing in Supabase. Run Migration 8 SQL inside Supabase SQL Editor first.',
        },
        { status: 503 }
      );
    }

    // 3. Locate & verify Target Restaurant exists in Supabase
    const normalizedCode = input.restaurantCode.trim().toUpperCase();
    const { data: restaurant, error: restErr } = await admin
      .from('restaurants')
      .select('id, code, name, plan_tier, subscription_status, service_stopped_reason, plan_expires_at')
      .ilike('code', normalizedCode)
      .maybeSingle();

    if (restErr || !restaurant) {
      return NextResponse.json(
        {
          error: `Restaurant code "${normalizedCode}" does not exist in Supabase. Create it first in /admin.`,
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
            'This restaurant account is suspended in Supabase. Resume service in /admin first.',
        },
        { status: 403 }
      );
    }

    if (restaurant.plan_expires_at && new Date(restaurant.plan_expires_at).getTime() <= Date.now()) {
      return NextResponse.json(
        {
          error: `Subscription for ${restaurant.name} (${restaurant.code}) expired at ${new Date(restaurant.plan_expires_at).toLocaleString()}. Extend validity in /admin first.`,
        },
        { status: 403 }
      );
    }

    const { data: outlet } = await admin
      .from('outlets')
      .select('id, name')
      .eq('restaurant_id', restaurant.id)
      .eq('is_active', true)
      .order('id', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!outlet) {
      return NextResponse.json(
        { error: 'No active outlet exists in Supabase for this restaurant.' },
        { status: 400 }
      );
    }

    // 4. Resolve or provision terminal staff credentials in Supabase
    const cleanTerminalEmail = input.terminalEmail.trim().toLowerCase();
    let staffId: number | null = null;
    let staffRole = 'cashier';
    let staffName = input.terminalFullName.trim() || 'POS Counter Terminal';
    let sessionTokens: { access_token: string; refresh_token: string } | null = null;

    if (input.deviceMode === 'existing_staff') {
      const { data: staffLogin, error: staffLoginErr } =
        await authVerifier.auth.signInWithPassword({
          email: cleanTerminalEmail,
          password: input.terminalPassword,
        });

      if (staffLoginErr || !staffLogin.user || !staffLogin.session) {
        return NextResponse.json(
          { error: 'Terminal staff email or password does not match Supabase Auth.' },
          { status: 401 }
        );
      }

      const { data: staffRow } = await admin
        .from('restaurant_staff')
        .select('id, restaurant_id, role, full_name, is_active')
        .eq('user_id', staffLogin.user.id)
        .eq('restaurant_id', restaurant.id)
        .maybeSingle();

      if (!staffRow || !staffRow.is_active) {
        return NextResponse.json(
          {
            error: `Account ${cleanTerminalEmail} is not an active staff member of ${restaurant.name} (${restaurant.code}) in Supabase.`,
          },
          { status: 403 }
        );
      }

      staffId = staffRow.id;
      staffRole = staffRow.role;
      staffName = staffRow.full_name;
      sessionTokens = {
        access_token: staffLogin.session.access_token,
        refresh_token: staffLogin.session.refresh_token,
      };
    } else {
      const { data: existingStaffRows } = await admin
        .from('restaurant_staff')
        .select('id, restaurant_id, user_id, role, full_name, is_active')
        .ilike('email', cleanTerminalEmail)
        .limit(1);

      const existingStaff = existingStaffRows?.[0] ?? null;

      if (existingStaff) {
        if (existingStaff.restaurant_id !== restaurant.id) {
          return NextResponse.json(
            { error: 'This terminal email already belongs to another restaurant in Supabase.' },
            { status: 409 }
          );
        }
        if (existingStaff.role === 'owner') {
          return NextResponse.json(
            {
              error:
                'This email is the Owner account. Switch to "Use Existing Owner / Staff Login" or use a separate counter email.',
            },
            { status: 400 }
          );
        }
        if (!existingStaff.is_active) {
          return NextResponse.json(
            { error: 'This staff account is deactivated in Supabase.' },
            { status: 403 }
          );
        }
        if (existingStaff.user_id) {
          const { error: updErr } = await admin.auth.admin.updateUserById(existingStaff.user_id, {
            password: input.terminalPassword,
          });
          if (updErr) {
            return NextResponse.json({ error: updErr.message }, { status: 400 });
          }
        }
        staffId = existingStaff.id;
        staffRole = existingStaff.role;
        staffName = existingStaff.full_name;
      } else {
        const { data: createdUser, error: userCreateErr } = await admin.auth.admin.createUser({
          email: cleanTerminalEmail,
          password: input.terminalPassword,
          email_confirm: true,
          app_metadata: { role: input.terminalRole, restaurant_id: restaurant.id },
        });

        if (userCreateErr || !createdUser.user) {
          return NextResponse.json(
            { error: userCreateErr?.message ?? 'Could not create terminal user in Supabase Auth.' },
            { status: 400 }
          );
        }

        const { data: insertedStaff, error: insertStaffErr } = await admin
          .from('restaurant_staff')
          .insert({
            restaurant_id: restaurant.id,
            outlet_id: outlet.id,
            user_id: createdUser.user.id,
            full_name: staffName,
            email: cleanTerminalEmail,
            role: input.terminalRole,
            pin_code: input.terminalPin,
          })
          .select('id')
          .single();

        if (insertStaffErr || !insertedStaff) {
          await admin.auth.admin.deleteUser(createdUser.user.id);
          return NextResponse.json(
            { error: insertStaffErr?.message ?? 'Could not save staff row in Supabase.' },
            { status: 500 }
          );
        }

        staffId = insertedStaff.id;
        staffRole = input.terminalRole;
      }

      const { data: boundSessionData, error: boundSessionErr } =
        await authVerifier.auth.signInWithPassword({
          email: cleanTerminalEmail,
          password: input.terminalPassword,
        });

      if (boundSessionErr || !boundSessionData.session) {
        return NextResponse.json(
          { error: boundSessionErr?.message ?? 'Terminal created, but sign-in verification failed.' },
          { status: 500 }
        );
      }

      sessionTokens = {
        access_token: boundSessionData.session.access_token,
        refresh_token: boundSessionData.session.refresh_token,
      };
    }

    // 5. Persist desktop terminal hardware registration in Supabase pos_terminals
    const deviceSecret = generateDeviceSecret();
    const deviceSecretHash = hashDeviceSecret(deviceSecret);

    const { data: terminalRow, error: termErr } = await admin
      .from('pos_terminals')
      .upsert(
        {
          restaurant_id: restaurant.id,
          outlet_id: outlet.id,
          staff_id: staffId,
          device_id: input.deviceId.trim(),
          device_secret_hash: deviceSecretHash,
          terminal_name: input.terminalName.trim() || 'Main POS Terminal',
          machine_hostname: input.machineHostname.trim() || null,
          os_platform: input.osPlatform,
          app_version: input.appVersion,
          bound_email: cleanTerminalEmail,
          registered_by_admin_id: adminUser.id,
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
      actor_user_id: adminUser.id,
      action: 'terminal_activated',
      reason: `Registered terminal "${terminalRow.terminal_name}" (${input.machineHostname}) bound to ${cleanTerminalEmail}`,
    });

    return NextResponse.json({
      ok: true,
      restaurant: {
        id: restaurant.id,
        code: restaurant.code,
        name: restaurant.name,
        plan_tier: restaurant.plan_tier,
        plan_expires_at: restaurant.plan_expires_at,
      },
      serverNowMs: Date.now(),
      outlet,
      terminalId: terminalRow.id,
      deviceId: terminalRow.device_id,
      deviceSecret,
      terminalEmail: cleanTerminalEmail,
      staffRole,
      staffName,
      session: sessionTokens,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Terminal activation error' },
      { status: 500 }
    );
  }
}

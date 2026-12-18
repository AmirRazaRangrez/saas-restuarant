import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getSupabaseEnv, getSupabaseSecretEnv } from '@/lib/supabase/env';

const bootstrapSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  fullName: z.string().min(2).max(80),
  bootstrapSecret: z.string().optional(),
});

export async function GET() {
  const { url, isConfigured } = getSupabaseEnv();
  const { isAdminConfigured } = getSupabaseSecretEnv();

  let projectRef: string | null = null;
  if (url) {
    try {
      const host = new URL(url).hostname;
      if (host.endsWith('.supabase.co')) {
        projectRef = host.split('.')[0] ?? null;
      }
    } catch {
      projectRef = null;
    }
  }

  if (!isConfigured || !isAdminConfigured) {
    return NextResponse.json({
      configured: isConfigured,
      adminConfigured: isAdminConfigured,
      hasPlatformAdmin: false,
      projectRef,
      needsSecret: Boolean(process.env.PLATFORM_ADMIN_BOOTSTRAP_SECRET?.trim()),
    });
  }

  try {
    const admin = createAdminClient();
    const { count, error } = await admin
      .from('platform_admins')
      .select('user_id', { count: 'exact', head: true });

    if (error) {
      return NextResponse.json(
        {
          configured: true,
          adminConfigured: true,
          hasPlatformAdmin: false,
          dbError: error.message,
        },
        { status: 200 }
      );
    }

    return NextResponse.json({
      configured: true,
      adminConfigured: true,
      hasPlatformAdmin: (count ?? 0) > 0,
      needsSecret: Boolean(process.env.PLATFORM_ADMIN_BOOTSTRAP_SECRET?.trim()),
    });
  } catch (err) {
    return NextResponse.json(
      {
        configured: true,
        adminConfigured: true,
        hasPlatformAdmin: false,
        dbError: err instanceof Error ? err.message : 'Unable to reach Supabase',
      },
      { status: 200 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = bootstrapSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid input' },
        { status: 400 }
      );
    }

    const expectedSecret = process.env.PLATFORM_ADMIN_BOOTSTRAP_SECRET?.trim();
    if (expectedSecret && parsed.data.bootstrapSecret !== expectedSecret) {
      return NextResponse.json(
        { error: 'Invalid bootstrap secret' },
        { status: 403 }
      );
    }

    const admin = createAdminClient();
    const { count, error: countErr } = await admin
      .from('platform_admins')
      .select('user_id', { count: 'exact', head: true });

    if (countErr) {
      return NextResponse.json(
        { error: `Database error: ${countErr.message}. Run Supabase migrations first.` },
        { status: 500 }
      );
    }

    if ((count ?? 0) > 0) {
      return NextResponse.json(
        { error: 'Platform admin already exists. Please sign in at /login.' },
        { status: 403 }
      );
    }

    const { data: userData, error: userErr } = await admin.auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      app_metadata: { platform_admin: true },
    });

    if (userErr || !userData.user) {
      return NextResponse.json(
        { error: userErr?.message ?? 'Failed to create auth user' },
        { status: 400 }
      );
    }

    const { error: insertErr } = await admin.from('platform_admins').insert({
      user_id: userData.user.id,
      email: parsed.data.email,
      full_name: parsed.data.fullName,
    });

    if (insertErr) {
      await admin.auth.admin.deleteUser(userData.user.id);
      return NextResponse.json({ error: insertErr.message }, { status: 500 });
    }

    return NextResponse.json(
      { ok: true, email: parsed.data.email },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Bootstrap failed' },
      { status: 500 }
    );
  }
}

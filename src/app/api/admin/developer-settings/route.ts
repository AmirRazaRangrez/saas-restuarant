import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertPlatformAdmin } from '@/lib/saas/admin-auth';
import {
  encryptVaultSecret,
  getDeveloperPasswordState,
  hashSecretText,
  isMissingVaultTableError,
} from '@/lib/saas/developer-settings';

const patchDeveloperSchema = z.object({
  developerPassword: z
    .string()
    .trim()
    .min(6, 'Developer password must be at least 6 characters')
    .max(72),
});

export async function GET() {
  const adminUser = await assertPlatformAdmin();
  if (!adminUser) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const admin = createAdminClient();
  const state = await getDeveloperPasswordState(admin);

  return NextResponse.json({
    ...state,
    offlineFallbackKey: process.env.DOMINAL_OFFLINE_MASTER_KEY?.trim() || 'DOMINAL-C2B38C',
  });
}

export async function PATCH(req: Request) {
  const adminUser = await assertPlatformAdmin();
  if (!adminUser) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = await req.json();
  const parsed = patchDeveloperSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid developer password' },
      { status: 400 }
    );
  }

  const nextPass = parsed.data.developerPassword.trim();
  const admin = createAdminClient();

  const { data, error } = await admin
    .from('saas_developer_settings')
    .upsert(
      {
        id: 1,
        developer_password_enc: encryptVaultSecret(nextPass),
        developer_password_hash: hashSecretText(nextPass),
        updated_by: adminUser.id,
      },
      { onConflict: 'id' }
    )
    .select('updated_at')
    .single();

  if (error) {
    if (isMissingVaultTableError(error)) {
      return NextResponse.json(
        {
          error:
            'Table public.saas_developer_settings is missing in Supabase. Run Migration 9 SQL inside Supabase SQL Editor first.',
        },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    developerPassword: nextPass,
    updatedAt: data?.updated_at ?? new Date().toISOString(),
  });
}

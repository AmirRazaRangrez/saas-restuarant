import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  encryptVaultSecret,
  isMissingVaultTableError,
} from '@/lib/saas/developer-settings';
import { verifyDesktopDevice } from '@/lib/saas/waiter-session';

const syncPasswordSchema = z.object({
  deviceId: z.string().min(8).max(128),
  deviceSecret: z.string().min(16).max(256),
  posOwnerPassword: z.string().trim().min(1).max(72).optional(),
  posAdminPassword: z.string().trim().min(1).max(72).optional(),
  updatedAt: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = syncPasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid password sync payload.' },
        { status: 400 }
      );
    }

    const input = parsed.data;
    if (!input.posOwnerPassword && !input.posAdminPassword) {
      return NextResponse.json({ ok: true, skipped: true });
    }

    const admin = createAdminClient();
    const deviceAuth = await verifyDesktopDevice(admin, input.deviceId, input.deviceSecret);
    if (!deviceAuth.ok) {
      return NextResponse.json({ error: deviceAuth.error }, { status: deviceAuth.status });
    }

    const nowIso = new Date().toISOString();
    const upsertRow: Record<string, unknown> = {
      restaurant_id: deviceAuth.restaurant.id,
      pos_password_updated_at: nowIso,
      pos_password_source: 'client_pc',
    };

    if (input.posOwnerPassword) {
      upsertRow.pos_owner_password_enc = encryptVaultSecret(input.posOwnerPassword);
    }
    if (input.posAdminPassword) {
      upsertRow.pos_admin_password_enc = encryptVaultSecret(input.posAdminPassword);
    }

    const { error } = await admin
      .from('restaurant_owner_secrets')
      .upsert(upsertRow, { onConflict: 'restaurant_id' });

    if (error) {
      if (isMissingVaultTableError(error)) {
        return NextResponse.json(
          { error: 'Vault table restaurant_owner_secrets missing in Supabase.' },
          { status: 503 }
        );
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      posPasswordUpdatedAt: nowIso,
      posPasswordSource: 'client_pc',
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Password sync error' },
      { status: 500 }
    );
  }
}

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  timingSafeTextEqual,
  verifyDeveloperPassword,
} from '@/lib/saas/developer-settings';
import {
  addDaysAt6AmIstIso,
  dateInputTo6AmIstIso,
  verifyDominalUnlockCode,
} from '@/lib/saas/licensing';
import { verifyAdminCredentials, verifyDeviceSecretHash } from '@/lib/saas/desktop-terminal';

const unlockSchema = z.object({
  adminEmail: z.string().email().optional(),
  adminPassword: z.string().min(6).max(72).optional(),
  developerPassword: z.string().min(4).max(72).optional(),
  unlockToken: z.string().min(12).max(1024).optional(),
  masterKey: z.string().min(4).max(128).optional(),
  deviceId: z.string().min(8).max(128),
  deviceSecret: z.string().min(16).max(256),
  extendDays: z.number().int().min(1).max(3650).optional().default(30),
  expiryDate: z.string().max(40).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = unlockSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid unlock payload' },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const admin = createAdminClient();

    const { data: terminal } = await admin
      .from('pos_terminals')
      .select('id, restaurant_id, device_secret_hash, terminal_name, restaurants(code)')
      .eq('device_id', input.deviceId.trim())
      .maybeSingle();

    if (!terminal || !verifyDeviceSecretHash(input.deviceSecret, terminal.device_secret_hash)) {
      return NextResponse.json(
        { error: 'Terminal registration or secret does not match Supabase.' },
        { status: 403 }
      );
    }

    const restaurantRel = Array.isArray(terminal.restaurants)
      ? terminal.restaurants[0]
      : terminal.restaurants;
    const restaurantCode =
      (restaurantRel as { code?: string } | null)?.code ?? '';

    let actorUserId: string | null = null;
    let nextExpiry: string | null = null;
    let reasonText = '';

    if (input.unlockToken) {
      const check = verifyDominalUnlockCode({
        token: input.unlockToken,
        restaurantCode,
        deviceId: input.deviceId,
      });
      if (!check.ok) {
        return NextResponse.json({ error: check.error }, { status: 403 });
      }
      nextExpiry = check.expiresAtIso;
      reasonText = `Dominal Signed Unlock Code verified (valid until ${nextExpiry})`;
    } else if (input.developerPassword) {
      const ok = await verifyDeveloperPassword(admin, input.developerPassword);
      if (!ok) {
        return NextResponse.json(
          { error: 'Invalid Developer Password.' },
          { status: 403 }
        );
      }
      nextExpiry =
        (input.expiryDate?.trim() ? dateInputTo6AmIstIso(input.expiryDate) : null) ||
        addDaysAt6AmIstIso(input.extendDays, Date.now());
      reasonText = `Developer Password unlocked & extended subscription until ${nextExpiry}`;
    } else if (input.masterKey) {
      const envMaster = process.env.DOMINAL_OFFLINE_MASTER_KEY?.trim();
      const devMatches = await verifyDeveloperPassword(admin, input.masterKey);
      const envMatches = Boolean(envMaster && timingSafeTextEqual(input.masterKey.trim(), envMaster));
      if (!devMatches && !envMatches) {
        return NextResponse.json({ error: 'Invalid Dominal Master Password.' }, { status: 403 });
      }
      nextExpiry = addDaysAt6AmIstIso(input.extendDays, Date.now());
      reasonText = `Dominal Master Password unlocked terminal until ${nextExpiry}`;
    } else if (input.adminEmail && input.adminPassword) {
      const adminCheck = await verifyAdminCredentials(input.adminEmail, input.adminPassword);
      if (!adminCheck.ok) {
        return NextResponse.json({ error: adminCheck.error }, { status: adminCheck.status });
      }
      actorUserId = adminCheck.user.id;
      nextExpiry =
        (input.expiryDate?.trim() ? dateInputTo6AmIstIso(input.expiryDate) : null) ||
        addDaysAt6AmIstIso(input.extendDays, Date.now());
      reasonText = `Dominal Admin (${input.adminEmail}) unlocked & extended subscription until ${nextExpiry}`;
    } else {
      return NextResponse.json(
        { error: 'Provide Developer Password or a Signed Unlock Code.' },
        { status: 400 }
      );
    }

    await Promise.all([
      admin
        .from('restaurants')
        .update({
          subscription_status: 'active',
          stopped_at: null,
          service_stopped_reason: null,
          plan_expires_at: nextExpiry,
        })
        .eq('id', terminal.restaurant_id),
      admin
        .from('pos_terminals')
        .update({
          is_active: true,
          revoked_reason: null,
          last_seen_at: new Date().toISOString(),
        })
        .eq('id', terminal.id),
      admin.from('service_audit_logs').insert({
        restaurant_id: terminal.restaurant_id,
        actor_user_id: actorUserId,
        action: 'terminal_unlocked',
        new_status: 'active',
        reason: reasonText,
      }),
    ]);

    return NextResponse.json({
      ok: true,
      planExpiresAt: nextExpiry,
      serverNowMs: Date.now(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unlock failed' },
      { status: 500 }
    );
  }
}

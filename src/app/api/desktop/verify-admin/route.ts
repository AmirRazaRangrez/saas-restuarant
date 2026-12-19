import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyDeveloperPassword } from '@/lib/saas/developer-settings';
import {
  verifyAdminCredentials,
  verifyDeviceSecretHash,
} from '@/lib/saas/desktop-terminal';

const verifySchema = z.object({
  developerPassword: z.string().min(4).max(72).optional(),
  adminEmail: z.string().email().optional(),
  adminPassword: z.string().min(6).max(72).optional(),
  deviceId: z.string().optional(),
  deviceSecret: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = verifySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid credentials format' }, { status: 400 });
    }

    const admin = createAdminClient();
    let actorUserId: string | null = null;

    if (parsed.data.developerPassword) {
      const ok = await verifyDeveloperPassword(admin, parsed.data.developerPassword);
      if (!ok) {
        return NextResponse.json({ error: 'Invalid Developer Password.' }, { status: 401 });
      }
      const { data: primaryAdmin } = await admin
        .from('platform_admins')
        .select('user_id')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      actorUserId = primaryAdmin?.user_id ?? null;
    } else if (parsed.data.adminEmail && parsed.data.adminPassword) {
      const adminCheck = await verifyAdminCredentials(
        parsed.data.adminEmail,
        parsed.data.adminPassword
      );
      if (!adminCheck.ok) {
        return NextResponse.json({ error: adminCheck.error }, { status: adminCheck.status });
      }
      actorUserId = adminCheck.user.id;
    } else {
      return NextResponse.json({ error: 'Developer Password is required.' }, { status: 400 });
    }

    // Remove registered terminal row from Supabase when unbinding the PC
    if (parsed.data.deviceId) {
      const { data: existingTerm } = await admin
        .from('pos_terminals')
        .select('id, restaurant_id, terminal_name, device_secret_hash')
        .eq('device_id', parsed.data.deviceId)
        .maybeSingle();

      if (existingTerm) {
        const secretValid =
          !parsed.data.deviceSecret ||
          verifyDeviceSecretHash(parsed.data.deviceSecret, existingTerm.device_secret_hash);

        if (secretValid) {
          await admin.from('pos_terminals').delete().eq('id', existingTerm.id);
          await admin.from('service_audit_logs').insert({
            restaurant_id: existingTerm.restaurant_id,
            actor_user_id: actorUserId,
            action: 'terminal_unbound',
            reason: `Unbound Windows .exe terminal "${existingTerm.terminal_name}" via Developer Password`,
          });
        }
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Verification failed' },
      { status: 500 }
    );
  }
}

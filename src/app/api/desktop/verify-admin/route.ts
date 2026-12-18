import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  verifyAdminCredentials,
  verifyDeviceSecretHash,
} from '@/lib/saas/desktop-terminal';

const verifySchema = z.object({
  adminEmail: z.string().email(),
  adminPassword: z.string().min(6).max(72),
  deviceId: z.string().optional(),
  deviceSecret: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = verifySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid admin credentials format' }, { status: 400 });
    }

    const adminCheck = await verifyAdminCredentials(
      parsed.data.adminEmail,
      parsed.data.adminPassword
    );
    if (!adminCheck.ok) {
      return NextResponse.json({ error: adminCheck.error }, { status: adminCheck.status });
    }
    const { user: adminUser, admin } = adminCheck;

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
            actor_user_id: adminUser.id,
            action: 'terminal_unbound',
            reason: `Unbound Windows .exe terminal "${existingTerm.terminal_name}" via SaaS Admin`,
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

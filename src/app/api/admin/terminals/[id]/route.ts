import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

const patchTerminalSchema = z.object({
  isActive: z.boolean(),
  revokedReason: z.string().max(240).nullable().optional(),
});

async function assertPlatformAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return null;

  const admin = createAdminClient();
  const { data: row } = await admin
    .from('platform_admins')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle();

  return row ? user : null;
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
  const terminalId = Number(id);
  if (!Number.isInteger(terminalId) || terminalId <= 0) {
    return NextResponse.json({ error: 'Invalid terminal ID' }, { status: 400 });
  }

  const body = await req.json();
  const parsed = patchTerminalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid payload' },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: existing } = await admin
    .from('pos_terminals')
    .select('id, restaurant_id, terminal_name')
    .eq('id', terminalId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Terminal not found' }, { status: 404 });
  }

  const { data: updated, error: updErr } = await admin
    .from('pos_terminals')
    .update({
      is_active: parsed.data.isActive,
      revoked_reason: parsed.data.isActive
        ? null
        : parsed.data.revokedReason?.trim() || 'Terminal deactivated by SaaS Admin.',
    })
    .eq('id', terminalId)
    .select(
      'id, restaurant_id, outlet_id, staff_id, device_id, terminal_name, machine_hostname, os_platform, app_version, bound_email, is_active, revoked_reason, last_seen_at, created_at'
    )
    .single();

  if (updErr) {
    return NextResponse.json({ error: updErr.message }, { status: 500 });
  }

  await admin.from('service_audit_logs').insert({
    restaurant_id: existing.restaurant_id,
    actor_user_id: adminUser.id,
    action: parsed.data.isActive ? 'terminal_reactivated' : 'terminal_revoked',
    reason: `${parsed.data.isActive ? 'Reactivated' : 'Revoked'} desktop terminal "${existing.terminal_name}"`,
  });

  return NextResponse.json({ terminal: updated });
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
  const terminalId = Number(id);
  if (!Number.isInteger(terminalId) || terminalId <= 0) {
    return NextResponse.json({ error: 'Invalid terminal ID' }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: existing } = await admin
    .from('pos_terminals')
    .select('id, restaurant_id, terminal_name')
    .eq('id', terminalId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Terminal not found' }, { status: 404 });
  }

  const { error: delErr } = await admin.from('pos_terminals').delete().eq('id', terminalId);
  if (delErr) {
    return NextResponse.json({ error: delErr.message }, { status: 500 });
  }

  await admin.from('service_audit_logs').insert({
    restaurant_id: existing.restaurant_id,
    actor_user_id: adminUser.id,
    action: 'terminal_deleted',
    reason: `Removed desktop terminal "${existing.terminal_name}" from Supabase`,
  });

  return NextResponse.json({ deleted: true });
}

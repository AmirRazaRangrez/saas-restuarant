import crypto from 'node:crypto';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { getSupabaseEnv } from '@/lib/supabase/env';

export function hashDeviceSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

export function generateDeviceSecret(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function verifyDeviceSecretHash(secret: string, storedHash: string): boolean {
  const incomingHex = hashDeviceSecret(secret);
  const a = Buffer.from(incomingHex, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isMissingTerminalsTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    Boolean(err.message?.includes('pos_terminals'))
  );
}

export async function verifyAdminCredentials(email: string, password: string) {
  const { url, publishableKey, isConfigured } = getSupabaseEnv();
  if (!isConfigured) {
    return { ok: false as const, status: 500, error: 'Supabase environment variables are not configured.' };
  }

  const authVerifier = createSupabaseClient(url, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: adminAuth, error: adminErr } = await authVerifier.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });

  if (adminErr || !adminAuth.user) {
    return { ok: false as const, status: 401, error: 'Invalid SaaS Platform Admin email or password.' };
  }

  const admin = createAdminClient();
  const { data: adminRow } = await admin
    .from('platform_admins')
    .select('user_id')
    .eq('user_id', adminAuth.user.id)
    .maybeSingle();

  if (!adminRow) {
    return {
      ok: false as const,
      status: 403,
      error: 'Only a verified SaaS Platform Admin can perform this action.',
    };
  }

  return { ok: true as const, user: adminAuth.user, authVerifier, admin };
}

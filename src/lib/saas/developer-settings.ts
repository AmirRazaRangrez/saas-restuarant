import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseSecretEnv } from '@/lib/supabase/env';

function getVaultKey(): Buffer {
  const { secretKey } = getSupabaseSecretEnv();
  const seed = secretKey || process.env.DOMINAL_LICENSE_PRIVATE_KEY || 'dominal-local-fallback-key';
  return crypto.createHash('sha256').update(`${seed}|dominal-vault-v1`, 'utf8').digest();
}

export function hashSecretText(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function timingSafeTextEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function encryptVaultSecret(plaintext: string): string {
  const key = getVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptVaultSecret(payload: string | null | undefined): string | null {
  if (!payload) return null;
  const parts = payload.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const [, ivB64, tagB64, ctB64] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getVaultKey(),
      Buffer.from(ivB64, 'base64url')
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(ctB64, 'base64url')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function isMissingVaultTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    Boolean(err.message?.includes('saas_developer_settings')) ||
    Boolean(err.message?.includes('restaurant_owner_secrets'))
  );
}

export async function getDeveloperPasswordState(admin: SupabaseClient): Promise<{
  developerPassword: string;
  updatedAt: string | null;
  source: 'database' | 'env';
  schemaReady: boolean;
}> {
  const envFallback = process.env.DOMINAL_OFFLINE_MASTER_KEY?.trim() || 'DOMINAL-C2B38C';
  const { data, error } = await admin
    .from('saas_developer_settings')
    .select('developer_password_enc, updated_at')
    .eq('id', 1)
    .maybeSingle();

  if (error && isMissingVaultTableError(error)) {
    return {
      developerPassword: envFallback,
      updatedAt: null,
      source: 'env',
      schemaReady: false,
    };
  }

  const decrypted = decryptVaultSecret(
    (data as { developer_password_enc?: string } | null)?.developer_password_enc
  );

  if (decrypted) {
    return {
      developerPassword: decrypted,
      updatedAt: (data as { updated_at?: string } | null)?.updated_at ?? null,
      source: 'database',
      schemaReady: true,
    };
  }

  return {
    developerPassword: envFallback,
    updatedAt: null,
    source: 'env',
    schemaReady: !error,
  };
}

export async function verifyDeveloperPassword(
  admin: SupabaseClient,
  candidatePassword: string
): Promise<boolean> {
  const trimmed = candidatePassword.trim();
  if (!trimmed) return false;

  const { data, error } = await admin
    .from('saas_developer_settings')
    .select('developer_password_hash')
    .eq('id', 1)
    .maybeSingle();

  if (!error && data?.developer_password_hash) {
    return timingSafeTextEqual(hashSecretText(trimmed), data.developer_password_hash);
  }

  const envFallback = process.env.DOMINAL_OFFLINE_MASTER_KEY?.trim();
  if (!envFallback) return false;
  return timingSafeTextEqual(trimmed, envFallback);
}

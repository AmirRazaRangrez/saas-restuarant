import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseSecretEnv } from '@/lib/supabase/env';
import {
  isMissingTerminalsTableError,
  verifyDeviceSecretHash,
} from '@/lib/saas/desktop-terminal';

export const WAITER_RELAY_COOKIE = 'dominal_waiter_relay_session';

export interface WaiterRelaySessionPayload {
  restaurantId: number;
  restaurantCode: string;
  restaurantName: string;
  waiterName: string;
  waiterMobile: string;
  exp: number;
}

function getRelaySigningKey(): Buffer {
  const { secretKey } = getSupabaseSecretEnv();
  const seed = secretKey || process.env.DOMINAL_LICENSE_PRIVATE_KEY || 'dominal-waiter-relay-fallback';
  return crypto.createHash('sha256').update(`${seed}|waiter-relay-v1`, 'utf8').digest();
}

export function signWaiterSessionToken(
  payload: Omit<WaiterRelaySessionPayload, 'exp'>,
  ttlMs = 1000 * 60 * 60 * 24 * 14
): string {
  const fullPayload: WaiterRelaySessionPayload = {
    ...payload,
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getRelaySigningKey())
    .update(encoded, 'utf8')
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyWaiterSessionToken(
  token: string | undefined | null
): WaiterRelaySessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getRelaySigningKey())
    .update(encoded, 'utf8')
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length === 0 || sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as WaiterRelaySessionPayload;
    if (!parsed || typeof parsed.restaurantId !== 'number' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isMissingWaiterRelayTableError(
  err: { code?: string; message?: string } | null
): boolean {
  if (!err) return false;
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    Boolean(err.message?.includes('waiter_catalog_snapshots')) ||
    Boolean(err.message?.includes('waiter_relay_orders'))
  );
}

export async function verifyDesktopDevice(
  admin: SupabaseClient,
  deviceId: string,
  deviceSecret: string
) {
  const { data: terminal, error: termErr } = await admin
    .from('pos_terminals')
    .select('id, restaurant_id, outlet_id, device_id, device_secret_hash, is_active, revoked_reason')
    .eq('device_id', deviceId.trim())
    .maybeSingle();

  if (isMissingTerminalsTableError(termErr)) {
    return {
      ok: false as const,
      status: 503,
      error: 'pos_terminals table missing in Supabase.',
    };
  }
  if (termErr || !terminal) {
    return { ok: false as const, status: 404, error: 'Terminal not registered.' };
  }
  if (!verifyDeviceSecretHash(deviceSecret, terminal.device_secret_hash)) {
    return { ok: false as const, status: 401, error: 'Terminal secret mismatch.' };
  }
  if (!terminal.is_active) {
    return {
      ok: false as const,
      status: 403,
      error: terminal.revoked_reason || 'Terminal deactivated.',
    };
  }

  const { data: restaurant } = await admin
    .from('restaurants')
    .select('id, code, name, plan_tier, subscription_status, service_stopped_reason, plan_expires_at')
    .eq('id', terminal.restaurant_id)
    .maybeSingle();

  if (!restaurant) {
    return { ok: false as const, status: 404, error: 'Restaurant not found.' };
  }
  if (
    restaurant.subscription_status === 'suspended' ||
    restaurant.subscription_status === 'cancelled'
  ) {
    return {
      ok: false as const,
      status: 403,
      error: restaurant.service_stopped_reason || 'Restaurant service stopped.',
    };
  }
  if (
    restaurant.plan_expires_at &&
    new Date(restaurant.plan_expires_at).getTime() <= Date.now()
  ) {
    return { ok: false as const, status: 403, error: 'Restaurant subscription expired.' };
  }

  return { ok: true as const, terminal, restaurant };
}

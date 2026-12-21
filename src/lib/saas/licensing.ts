import crypto from 'node:crypto';

export interface SignedUnlockPayload {
  v: 1;
  c: string; // Restaurant code (e.g. REST-73241)
  d: string; // Device ID or '*' for any device of that restaurant
  e: number; // Expiry timestamp in UTC ms (normalized to 06:00 AM IST)
  t: number; // Issued timestamp in UTC ms
}

export function dateInputTo6AmIstIso(dateYmd: string): string | null {
  const clean = dateYmd.trim();
  if (!clean) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const parsed = new Date(clean);
    if (Number.isNaN(parsed.getTime())) return null;
    return parsed.toISOString();
  }
  const dt = new Date(`${clean}T06:00:00+05:30`);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

export function addDaysAt6AmIstIso(days: number, nowMs = Date.now()): string {
  const istOffsetMs = 330 * 60 * 1000;
  const futureIst = new Date(nowMs + istOffsetMs + days * 24 * 60 * 60 * 1000);
  const y = futureIst.getUTCFullYear();
  const m = String(futureIst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(futureIst.getUTCDate()).padStart(2, '0');
  return new Date(`${y}-${m}-${d}T06:00:00+05:30`).toISOString();
}

export function formatIstDateTime(value: string | Date | number): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return `${d.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  })} IST`;
}

export function signDominalUnlockCode(input: {
  restaurantCode: string;
  deviceId?: string;
  expiresAtIso: string;
}): string {
  const privB64 = process.env.DOMINAL_LICENSE_PRIVATE_KEY?.trim();
  if (!privB64) {
    throw new Error(
      'DOMINAL_LICENSE_PRIVATE_KEY is missing in environment. Run scripts/setup-dominal-licensing.mjs first.'
    );
  }

  const expiresMs = new Date(input.expiresAtIso).getTime();
  if (Number.isNaN(expiresMs)) {
    throw new Error('Invalid expiry timestamp');
  }

  const payload: SignedUnlockPayload = {
    v: 1,
    c: input.restaurantCode.trim().toUpperCase(),
    d: input.deviceId?.trim() || '*',
    e: expiresMs,
    t: Date.now(),
  };

  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const keyObj = crypto.createPrivateKey({
    key: Buffer.from(privB64, 'base64'),
    format: 'der',
    type: 'pkcs8',
  });
  const sig = crypto.sign(null, Buffer.from(payloadB64, 'utf8'), keyObj).toString('base64url');
  return `DOM1.${payloadB64}.${sig}`;
}

export function verifyDominalUnlockCode(input: {
  token: string;
  restaurantCode: string;
  deviceId: string;
  nowMs?: number;
}): { ok: true; payload: SignedUnlockPayload; expiresAtIso: string } | { ok: false; error: string } {
  const pubB64 = process.env.DOMINAL_LICENSE_PUBLIC_KEY?.trim();
  if (!pubB64) {
    return { ok: false, error: 'DOMINAL_LICENSE_PUBLIC_KEY is missing on server.' };
  }

  const parts = input.token.trim().split('.');
  if (parts.length !== 3 || parts[0].toUpperCase() !== 'DOM1') {
    return { ok: false, error: 'Invalid unlock token format (expected DOM1.<payload>.<sig>).' };
  }

  const [, payloadB64, sigB64] = parts;
  try {
    const pubKey = crypto.createPublicKey({
      key: Buffer.from(pubB64, 'base64'),
      format: 'der',
      type: 'spki',
    });
    const verified = crypto.verify(
      null,
      Buffer.from(payloadB64, 'utf8'),
      pubKey,
      Buffer.from(sigB64, 'base64url')
    );
    if (!verified) {
      return { ok: false, error: 'Unlock token signature verification failed.' };
    }

    const payload = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as SignedUnlockPayload;
    if (!payload || payload.v !== 1 || !payload.c || !payload.e) {
      return { ok: false, error: 'Unlock token payload is malformed.' };
    }
    if (payload.c.toUpperCase() !== input.restaurantCode.trim().toUpperCase()) {
      return { ok: false, error: `Token belongs to restaurant ${payload.c}, not this terminal.` };
    }
    if (payload.d && payload.d !== '*' && payload.d !== input.deviceId.trim()) {
      return { ok: false, error: 'Token is locked to a different PC Device ID.' };
    }
    const nowMs = input.nowMs ?? Date.now();
    if (payload.e <= nowMs) {
      return { ok: false, error: 'This unlock token is already expired.' };
    }

    return {
      ok: true,
      payload,
      expiresAtIso: new Date(payload.e).toISOString(),
    };
  } catch {
    return { ok: false, error: 'Failed to parse or verify unlock token.' };
  }
}

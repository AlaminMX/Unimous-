import crypto from 'crypto';
import { serverClock } from './clock';

const SERVER_SALT = process.env.UNIMOUS_SALT || 'unimous-production-salt-2026-v1-super-secret';
const BASE62_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/**
 * Generates at least 128-bit CSPRNG base62 code (~22 chars).
 * Section 7: "public_code: at least 128 bits of randomness, base62, ~22 characters."
 */
export function generatePublicCode(): string {
  const bytes = crypto.randomBytes(16); // 128 bits
  let num = BigInt('0x' + bytes.toString('hex'));
  let code = '';
  const base = BigInt(62);
  while (num > 0n) {
    const rem = Number(num % base);
    code = BASE62_CHARS[rem] + code;
    num = num / base;
  }
  // Pad if needed to ~22 chars
  while (code.length < 22) {
    const rndIdx = crypto.randomInt(0, 62);
    code = BASE62_CHARS[rndIdx] + code;
  }
  return code;
}

/**
 * Hash password securely with scrypt + salt.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt + SERVER_SALT, 64);
  return `${salt}:${derivedKey.toString('hex')}`;
}

/**
 * Verify password against stored hash.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  try {
    const [salt, key] = storedHash.split(':');
    if (!salt || !key) return false;
    const derivedKey = crypto.scryptSync(password, salt + SERVER_SALT, 64);
    const keyBuffer = Buffer.from(key, 'hex');
    return crypto.timingSafeEqual(derivedKey, keyBuffer);
  } catch {
    return false;
  }
}

/**
 * Hash IP or Device info to prevent storing plain raw PII.
 */
export function hashFingerprint(value: string): string {
  return crypto
    .createHash('sha256')
    .update(value + SERVER_SALT)
    .digest('hex')
    .slice(0, 32);
}

// In-Memory Rate Limiting tracking
interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const rateLimitMap = new Map<string, RateLimitBucket>();

export function checkRateLimit(
  key: string,
  maxAllowed: number,
  windowMs: number
): { allowed: boolean; retryAfterMs: number } {
  const now = serverClock.now();
  const bucket = rateLimitMap.get(key);

  if (!bucket || now >= bucket.resetAt) {
    rateLimitMap.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterMs: 0 };
  }

  if (bucket.count >= maxAllowed) {
    return { allowed: false, retryAfterMs: Math.max(0, bucket.resetAt - now) };
  }

  bucket.count += 1;
  return { allowed: true, retryAfterMs: 0 };
}

// Password brute-force tracker with backoff
interface LockoutEntry {
  failures: number;
  lockoutCount: number;
  lockedUntil: number;
}
const passwordLockoutMap = new Map<string, LockoutEntry>();

export function checkPasswordLockout(key: string): { locked: boolean; remainingSec: number } {
  const now = serverClock.now();
  const entry = passwordLockoutMap.get(key);
  if (!entry) return { locked: false, remainingSec: 0 };
  if (entry.lockedUntil > now) {
    return { locked: true, remainingSec: Math.ceil((entry.lockedUntil - now) / 1000) };
  }
  return { locked: false, remainingSec: 0 };
}

export function recordPasswordAttempt(key: string, success: boolean): void {
  const now = serverClock.now();
  let entry = passwordLockoutMap.get(key);
  if (!entry) {
    entry = { failures: 0, lockoutCount: 0, lockedUntil: 0 };
    passwordLockoutMap.set(key, entry);
  }

  if (success) {
    passwordLockoutMap.delete(key);
    return;
  }

  entry.failures += 1;
  // Trigger lockout after 5 failed attempts
  if (entry.failures >= 5) {
    entry.lockoutCount += 1;
    // Exponential backoff: 5m, 15m, 30m, 60m max
    const backoffMinutes = Math.min(60, 5 * Math.pow(2, entry.lockoutCount - 1));
    entry.lockedUntil = now + backoffMinutes * 60 * 1000;
    entry.failures = 0; // reset failures counter for next window
  }
}

export function resetSecurityState(): void {
  passwordLockoutMap.clear();
  rateLimitMap.clear();
}


// Realtime Session tokens
function getRealtimeSecret(): string {
  if (process.env.ADMIN_JWT_SECRET) {
    return crypto.createHmac('sha256', 'unimous-realtime-token-secret').update(process.env.ADMIN_JWT_SECRET).digest('hex');
  }
  const isProduction = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  if (isProduction) {
    return crypto.createHmac('sha256', 'unimous-realtime-token-secret').update(SERVER_SALT).digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
}
const tokenSecret = getRealtimeSecret();

export function createRealtimeToken(roomId: string, userId: string, anonNumber: number): string {
  const payload = JSON.stringify({
    roomId,
    userId,
    anonNumber,
    exp: serverClock.now() + 1000 * 60 * 60 * 4, // 4 hours
  });
  const b64 = Buffer.from(payload).toString('base64url');
  const sig = crypto.createHmac('sha256', tokenSecret).update(b64).digest('base64url');
  return `${b64}.${sig}`;
}

export function verifyRealtimeToken(token: string): { roomId: string; userId: string; anonNumber: number } | null {
  try {
    const [b64, sig] = token.split('.');
    if (!b64 || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', tokenSecret).update(b64).digest('base64url');
    if (sig !== expectedSig) return null;
    const payload = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    if (serverClock.now() > payload.exp) return null;
    return { roomId: payload.roomId, userId: payload.userId, anonNumber: payload.anonNumber };
  } catch {
    return null;
  }
}

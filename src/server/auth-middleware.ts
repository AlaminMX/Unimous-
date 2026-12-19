import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { db } from './db';
import { supabase } from './supabase';
import { Profile } from '../types/unimous';

const localSessionSecret = crypto.randomBytes(32);

export function getSessionSigningSecret(): string | Buffer {
  const secret = process.env.ADMIN_JWT_SECRET?.trim();
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1') {
    if (!secret || Buffer.byteLength(secret) < 32) {
      throw new Error('ADMIN_JWT_SECRET must contain at least 32 bytes in production.');
    }
  }
  return secret || localSessionSecret;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  return authHeader.slice(7).trim();
}

/**
 * Creates a stateless HMAC-signed token for admin console sessions.
 * Works reliably across multiple Vercel serverless instances.
 */
export function createAdminToken(role: 'SUPER_ADMIN' | 'MODERATOR', userId: string): string {
  const payload = JSON.stringify({
    userId,
    role,
    type: 'admin_session',
    exp: Date.now() + 12 * 60 * 60 * 1000, // 12 hours
  });
  const b64 = Buffer.from(payload).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSigningSecret()).update(b64).digest('base64url');
  return `adm_${b64}.${sig}`;
}

export function verifyAdminToken(token: string): { userId: string; role: string } | null {
  try {
    if (!token.startsWith('adm_')) return null;
    const raw = token.slice(4);
    const [b64, sig] = raw.split('.');
    if (!b64 || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', getSessionSigningSecret()).update(b64).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    if (Date.now() > payload.exp) return null;
    if (payload.userId === 'usr_mod_admin_002' &&
        (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1')) return null;
    return { userId: payload.userId, role: payload.role };
  } catch {
    return null;
  }
}

/**
 * Creates a persistent HMAC-signed session token for user accounts (365 days).
 * Survives page refreshes, browser restarts, and serverless cycles.
 */
export function createUserSessionToken(userId: string): string {
  const payload = JSON.stringify({
    userId,
    type: 'user_session',
    exp: Date.now() + 365 * 24 * 60 * 60 * 1000, // 1 year persistent session
  });
  const b64 = Buffer.from(payload).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSigningSecret()).update(b64).digest('base64url');
  return `usr_${b64}.${sig}`;
}

export function verifyUserSessionToken(token: string): { userId: string } | null {
  try {
    if (!token.startsWith('usr_')) return null;
    const raw = token.slice(4);
    const [b64, sig] = raw.split('.');
    if (!b64 || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', getSessionSigningSecret()).update(b64).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    if (payload.exp && Date.now() > payload.exp) return null;
    return { userId: payload.userId };
  } catch {
    return null;
  }
}

export function mapSupabaseProfile(row: any): Profile {
  return {
    id: row.id,
    email: row.email,
    display_name: row.display_name || undefined,
    full_name: row.full_name || undefined,
    username: row.username || undefined,
    email_verified_at: row.email_verified_at ? new Date(row.email_verified_at).getTime() : null,
    age_confirmed_at: row.age_confirmed_at ? new Date(row.age_confirmed_at).getTime() : null,
    status: row.status,
    trust_tier: row.trust_tier,
    plan: row.plan,
    password_room_trial_used: Number(row.password_room_trial_used || 0),
    created_at: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
    last_active_at: row.last_active_at ? new Date(row.last_active_at).getTime() : Date.now(),
    device_hash: row.device_hash || undefined,
    signup_ip_hash: row.signup_ip_hash || undefined,
    upheld_reports_count: row.upheld_reports_count ? Number(row.upheld_reports_count) : 0,
    phone_verified: Boolean(row.phone_verified),
  };
}

/**
 * Server-side guard: requireAuth()
 * Verifies Bearer token via HMAC user session, admin session, or Supabase Auth,
 * checks that account status is ACTIVE, and injects req.user.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    // 1. Check if token is an admin HMAC token
    const adminSession = verifyAdminToken(token);
    if (adminSession) {
      const adminProfile = await db.getProfileAsync(adminSession.userId);
      const adminRecord = db.getAdmin(adminSession.userId);
      if (adminProfile && adminRecord) {
        (req as any).user = adminProfile;
        (req as any).admin = adminRecord;
        (req as any).sessionToken = token;
        return next();
      }
    }

    // 2. Check if token is a persistent Unimous user session token
    const userSession = verifyUserSessionToken(token);
    if (userSession) {
      let profile = await db.getProfileAsync(userSession.userId);
      if (profile) {
        if (profile.status === 'SUSPENDED' || profile.status === 'BANNED') {
          res.status(403).json({
            error: `Account is ${profile.status.toLowerCase()}`,
            status: profile.status,
          });
          return;
        }
        (req as any).user = profile;
        (req as any).sessionToken = token;
        return next();
      }
    }

    // 3. Fallback: verify token with Supabase Auth service role client
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      res.status(401).json({ error: 'Session expired or invalid' });
      return;
    }

    let profile = await db.getProfileAsync(data.user.id);
    if (!profile) {
      const now = Date.now();
      profile = {
        id: data.user.id,
        email: data.user.email || '',
        display_name: data.user.user_metadata?.display_name || (data.user.email ? data.user.email.split('@')[0] : 'User'),
        email_verified_at: now,
        age_confirmed_at: now,
        status: 'ACTIVE',
        trust_tier: 'T1',
        plan: 'FREE',
        password_room_trial_used: 0,
        created_at: new Date(data.user.created_at).getTime() || now,
        last_active_at: now,
      };
      db.setProfile(profile);
    }

    // 4. Check account status (reject SUSPENDED or BANNED users)
    if (profile.status === 'SUSPENDED' || profile.status === 'BANNED') {
      res.status(403).json({
        error: `Account is ${profile.status.toLowerCase()}`,
        status: profile.status,
      });
      return;
    }

    (req as any).user = profile;
    (req as any).sessionToken = token;
    next();
  } catch (err) {
    console.error('[auth-middleware] Error in requireAuth:', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}

// Aliases for compatibility
export const requireVerifiedUser = requireAuth;
export const requireAuthenticatedUser = requireAuth;

export async function resolveUser(req: Request): Promise<Profile | null> {
  const token = extractBearerToken(req);
  if (!token) return null;

  const adminSession = verifyAdminToken(token);
  if (adminSession) {
    const adminProfile = await db.getProfileAsync(adminSession.userId);
    if (adminProfile) return adminProfile;
  }

  const userSession = verifyUserSessionToken(token);
  if (userSession) {
    const profile = await db.getProfileAsync(userSession.userId);
    if (profile) return profile;
  }

  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (!error && data?.user) {
      let profile = await db.getProfileAsync(data.user.id);
      if (!profile) {
        const now = Date.now();
        profile = {
          id: data.user.id,
          email: data.user.email || '',
          display_name: data.user.user_metadata?.display_name || (data.user.email ? data.user.email.split('@')[0] : 'User'),
          email_verified_at: now,
          age_confirmed_at: now,
          status: 'ACTIVE',
          trust_tier: 'T1',
          plan: 'FREE',
          password_room_trial_used: 0,
          created_at: new Date(data.user.created_at).getTime() || now,
          last_active_at: now,
        };
        db.setProfile(profile);
      }
      return profile || null;
    }
  } catch {
    return null;
  }
  return null;
}

export const resolveUserOrGuest = resolveUser;

export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await resolveUser(req);
    (req as any).user = user || null;
    next();
  } catch {
    (req as any).user = null;
    next();
  }
}

export function getSessionUser(token: string): Profile | null {
  const adminSession = verifyAdminToken(token);
  if (adminSession) {
    return db.getProfile(adminSession.userId);
  }
  return null;
}

export async function resolveParticipantKey(
  req: Request
): Promise<{ userId: string; isAuth: boolean; user: Profile | null }> {
  const user = await resolveUser(req);
  if (user) {
    if (user.status === 'SUSPENDED' || user.status === 'BANNED') {
      throw Object.assign(new Error('Account access is restricted.'), { status: 403, code: user.status });
    }
    return { userId: user.id, isAuth: true, user };
  }
  if (extractBearerToken(req)) {
    throw Object.assign(new Error('Your session expired. Sign in again to keep your room identity.'), {
      status: 401, code: 'SESSION_EXPIRED',
    });
  }

  const headerKey = req.headers['x-participant-id'] as string;
  const bodyKey = (req.body && req.body.participant_id) as string;
  const queryKey = req.query.participant_id as string;
  const rawKey = headerKey || bodyKey || queryKey;

  if (rawKey && typeof rawKey === 'string' && rawKey.trim().length > 0) {
    const cleanKey = rawKey.trim();
    const userId = cleanKey.startsWith('anon_') ? cleanKey : `anon_${cleanKey}`;
    return { userId, isAuth: false, user: null };
  }

  return { userId: `anon_${crypto.randomUUID()}`, isAuth: false, user: null };
}

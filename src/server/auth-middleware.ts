import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { db } from './db';
import { supabase } from './supabase';
import { Profile } from '../types/unimous';

const ADMIN_JWT_SECRET =
  process.env.ADMIN_JWT_SECRET ||
  process.env.UNIMOUS_SALT ||
  'unimous-admin-session-secret-2026-secure';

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
  const sig = crypto.createHmac('sha256', ADMIN_JWT_SECRET).update(b64).digest('base64url');
  return `adm_${b64}.${sig}`;
}

export function verifyAdminToken(token: string): { userId: string; role: string } | null {
  try {
    if (!token.startsWith('adm_')) return null;
    const raw = token.slice(4);
    const [b64, sig] = raw.split('.');
    if (!b64 || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', ADMIN_JWT_SECRET).update(b64).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    if (Date.now() > payload.exp) return null;
    return { userId: payload.userId, role: payload.role };
  } catch {
    return null;
  }
}

export function mapSupabaseProfile(row: any): Profile {
  return {
    id: row.id,
    email: row.email,
    display_name: row.display_name || undefined,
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
 * Verifies Supabase Bearer token via supabase.auth.getUser() (service role),
 * fetches the corresponding profile from public.profiles,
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
      const adminProfile = db.getProfile(adminSession.userId);
      const adminRecord = db.getAdmin(adminSession.userId);
      if (adminProfile && adminRecord) {
        (req as any).user = adminProfile;
        (req as any).admin = adminRecord;
        (req as any).sessionToken = token;
        return next();
      }
    }

    // 2. Verify token with Supabase Auth service role client
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      res.status(401).json({ error: 'Session expired or invalid' });
      return;
    }

    // 3. Load profile from Supabase profiles table
    let profile = db.getProfile(data.user.id);
    if (!profile) {
      const { data: profileRow } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', data.user.id)
        .maybeSingle();

      if (profileRow) {
        profile = mapSupabaseProfile(profileRow);
        db.setProfile(profile);
      } else {
        const isAgeConfirmed =
          data.user.user_metadata?.age_confirmed === 'true' ||
          data.user.user_metadata?.age_confirmed === true;
        profile = {
          id: data.user.id,
          email: data.user.email || '',
          display_name: data.user.user_metadata?.display_name || undefined,
          email_verified_at: data.user.email_confirmed_at
            ? new Date(data.user.email_confirmed_at).getTime()
            : null,
          age_confirmed_at: isAgeConfirmed ? Date.now() : null,
          status: 'ACTIVE',
          trust_tier: isAgeConfirmed ? 'T1' : 'T0',
          plan: 'FREE',
          password_room_trial_used: 0,
          created_at: new Date(data.user.created_at).getTime(),
          last_active_at: Date.now(),
        };
        db.setProfile(profile);
      }
    }

    if (!profile) {
      res.status(500).json({ error: 'Failed to initialize profile.' });
      return;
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

export async function resolveUserOrGuest(req: Request): Promise<Profile> {
  const token = extractBearerToken(req);
  if (token) {
    const adminSession = verifyAdminToken(token);
    if (adminSession) {
      const adminProfile = db.getProfile(adminSession.userId);
      if (adminProfile) return adminProfile;
    }

    try {
      const { data, error } = await supabase.auth.getUser(token);
      if (!error && data?.user) {
        let profile = db.getProfile(data.user.id);
        if (!profile) {
          const { data: profileRow } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', data.user.id)
            .maybeSingle();

          if (profileRow) {
            profile = mapSupabaseProfile(profileRow);
            db.setProfile(profile);
          } else {
            const isAgeConfirmed =
              data.user.user_metadata?.age_confirmed === 'true' ||
              data.user.user_metadata?.age_confirmed === true;
            profile = {
              id: data.user.id,
              email: data.user.email || '',
              display_name: data.user.user_metadata?.display_name || undefined,
              email_verified_at: data.user.email_confirmed_at
                ? new Date(data.user.email_confirmed_at).getTime()
                : null,
              age_confirmed_at: isAgeConfirmed ? Date.now() : null,
              status: 'ACTIVE',
              trust_tier: isAgeConfirmed ? 'T1' : 'T0',
              plan: 'FREE',
              password_room_trial_used: 0,
              created_at: new Date(data.user.created_at).getTime(),
              last_active_at: Date.now(),
            };
            db.setProfile(profile);
          }
        }
        if (profile) return profile;
      }
    } catch {
      // Fall through to guest
    }
  }

  // Fallback to guest profile
  const ip = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1';
  const ipHash = crypto.createHash('sha256').update(ip).digest('hex').slice(0, 10);
  const guestId = `usr_guest_${ipHash}`;
  let guestProfile = db.getProfile(guestId);
  if (!guestProfile) {
    guestProfile = {
      id: guestId,
      email: `guest_${ipHash.slice(0, 6)}@unimous.local`,
      display_name: 'Guest Participant',
      email_verified_at: null,
      age_confirmed_at: Date.now(),
      status: 'ACTIVE',
      trust_tier: 'T1',
      plan: 'FREE',
      password_room_trial_used: 0,
      created_at: Date.now(),
      last_active_at: Date.now(),
    };
    db.setProfile(guestProfile);
  }
  return guestProfile;
}

export async function optionalAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await resolveUserOrGuest(req);
    (req as any).user = user;
    next();
  } catch (err) {
    console.error('[auth-middleware] Error in optionalAuth:', err);
    res.status(500).json({ error: 'Something went wrong.' });
  }
}

export function getSessionUser(token: string): Profile | null {
  const adminSession = verifyAdminToken(token);
  if (adminSession) {
    return db.getProfile(adminSession.userId);
  }
  return null;
}

import { Request, Response, NextFunction } from 'express';
import { db } from './db';
import { Profile } from '../types/unimous';

// Session registry: token -> { userId, createdAt, expiresAt }
interface SessionData {
  userId: string;
  createdAt: number;
  expiresAt: number;
}

const sessionStore = new Map<string, SessionData>();
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function createSession(userId: string): string {
  const token = `unimous_sess_${crypto.randomUUID()}`;
  const now = Date.now();
  sessionStore.set(token, {
    userId,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  });
  return token;
}

export function invalidateSession(token: string): boolean {
  return sessionStore.delete(token);
}

export function getSessionUser(token: string): Profile | null {
  const session = sessionStore.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    sessionStore.delete(token);
    return null;
  }
  return db.getProfile(session.userId);
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  return authHeader.slice(7).trim();
}

/**
 * Reusable server-side guard: requireVerifiedUser()
 * Enforces:
 * 1. Valid authenticated session
 * 2. Profile exists
 * 3. Status is ACTIVE (SUSPENDED or BANNED users are rejected)
 * 4. email_verified_at is NOT null (unverified users are rejected)
 */
export function requireVerifiedUser(req: Request, res: Response, next: NextFunction): void {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const profile = getSessionUser(token);
    if (!profile) {
      res.status(401).json({ error: 'Session expired or invalid' });
      return;
    }

    // Check account status
    if (profile.status === 'SUSPENDED' || profile.status === 'BANNED') {
      res.status(403).json({
        error: `Account is ${profile.status.toLowerCase()}`,
        status: profile.status,
      });
      return;
    }

    // Check email verification
    if (!profile.email_verified_at) {
      res.status(403).json({
        error: 'Email verification required',
        code: 'EMAIL_NOT_VERIFIED',
      });
      return;
    }

    (req as any).user = profile;
    (req as any).sessionToken = token;
    next();
  } catch (err) {
    console.error('[auth-middleware] Error in requireVerifiedUser:', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}

/**
 * Guard for endpoints accessible to unverified but authenticated users
 * (e.g. check verification status, resend email, verify code)
 */
export function requireAuthenticatedUser(req: Request, res: Response, next: NextFunction): void {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const profile = getSessionUser(token);
    if (!profile) {
      res.status(401).json({ error: 'Session expired or invalid' });
      return;
    }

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
    console.error('[auth-middleware] Error in requireAuthenticatedUser:', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}

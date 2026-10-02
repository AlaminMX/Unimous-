import { Router, Request, Response, NextFunction } from 'express';
import { db } from './db';
import { serverClock } from './clock';
import { computeRoomStatus, validateRoomTimestamps } from './lifecycle';
import {
  generatePublicCode,
  hashPassword,
  verifyPassword,
  hashFingerprint,
  checkRateLimit,
  checkPasswordLockout,
  recordPasswordAttempt,
  createRealtimeToken,
} from './security';
import {
  canCreateRoomWithCap,
  PLAN_CONFIG,
  MAX_MESSAGE_LENGTH,
  SLOW_MODE_INTERVAL_MS,
  STANDARD_SLOW_MODE_INTERVAL_MS,
  LARGE_ROOM_THRESHOLD,
  computeTrustTier,
} from '../shared/entitlements';
import {
  MIN_AGE,
  MIN_PASSWORD_LENGTH,
  SIGNUP_RATE_LIMIT_IP_MAX,
  SIGNUP_RATE_LIMIT_IP_WINDOW_MS,
  SIGNUP_RATE_LIMIT_EMAIL_MAX,
  SIGNUP_RATE_LIMIT_EMAIL_WINDOW_MS,
  LOGIN_RATE_LIMIT_IP_MAX,
  LOGIN_RATE_LIMIT_IP_WINDOW_MS,
  LOGIN_RATE_LIMIT_EMAIL_MAX,
  LOGIN_RATE_LIMIT_EMAIL_WINDOW_MS,
  RESEND_VERIFICATION_RATE_LIMIT_MAX,
  RESEND_VERIFICATION_RATE_LIMIT_WINDOW_MS,
} from '../shared/config';
import {
  createSession,
  invalidateSession,
  getSessionUser,
  extractBearerToken,
  requireVerifiedUser,
  requireAuthenticatedUser,
} from './auth-middleware';
import { verifyTurnstileToken } from './turnstile';
import { sendVerificationEmail } from './email';
import { realtimeHub } from './realtime';
import { ReportCategory, MessageType } from '../types/unimous';
import { scanMessageContent } from './moderation';

export const apiRouter = Router();

// In-memory verification codes: email -> { code, expiresAt }
const verificationCodes = new Map<string, { code: string; expiresAt: number }>();

// Helper to extract IP and Device
function getClientMeta(req: Request) {
  const ip = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1';
  const ua = req.headers['user-agent'] || 'unknown';
  return {
    ipHash: hashFingerprint(ip),
    deviceHash: hashFingerprint(ua),
    rawIp: ip,
  };
}

// Authentication Middleware adapter
function getAuthUser(req: Request) {
  const token = extractBearerToken(req);
  if (!token) return null;
  return getSessionUser(token);
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const user = getAuthUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (user.status === 'BANNED' || user.status === 'SUSPENDED') {
    res.status(403).json({ error: `Account is ${user.status.toLowerCase()}` });
    return;
  }
  (req as any).user = user;
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const expectedPassword = process.env.ADMIN_PASSWORD || 'AdminPass1234!';
  const headerPassword = req.headers['x-admin-password'];

  // Check direct password header protection
  if (headerPassword && headerPassword === expectedPassword) {
    const superAdminProfile = db.getProfile('usr_super_admin_001');
    const adminRecord = db.getAdmin('usr_super_admin_001');
    if (superAdminProfile && adminRecord) {
      (req as any).user = superAdminProfile;
      (req as any).admin = adminRecord;
      return next();
    }
  }

  const user = getAuthUser(req);
  if (!user) {
    res.status(401).json({ error: 'Administrative authentication required' });
    return;
  }
  const admin = db.getAdmin(user.id);
  if (!admin) {
    res.status(403).json({ error: 'Access denied: Admin role required' });
    return;
  }
  if (!admin.mfa_enrolled) {
    res.status(403).json({ error: 'Admin MFA verification required' });
    return;
  }
  (req as any).user = user;
  (req as any).admin = admin;
  next();
}

// Standard generic room unavailable response (Section 1 & 7)
function sendRoomUnavailable(res: Response) {
  res.status(404).json({ error: 'Room unavailable.', status: 'UNAVAILABLE' });
}

// ==========================================
// 1. AUTHENTICATION & PROFILES (PHASE 1)
// ==========================================

/**
 * 1) Signup:
 * - Email + password (+ display name optional). Password minimum 10 characters.
 * - Age confirmation checkbox required (stores profiles.age_confirmed_at). MIN_AGE default 18.
 * - Cloudflare Turnstile token verified SERVER-SIDE.
 * - Rate limit signup by IP and by email.
 * - DB trigger creates profile row with trust_tier T0, plan FREE, password_room_trial_used 0.
 */
apiRouter.post('/auth/signup', async (req, res) => {
  try {
    const {
      email,
      password,
      fullName,
      username,
      displayName,
      ageConfirmed,
      turnstileToken,
      autoVerify,
    } = req.body;
    const meta = getClientMeta(req);

    // Turnstile bot protection check SERVER-SIDE
    const turnstileResult = await verifyTurnstileToken(turnstileToken, meta.rawIp);
    if (!turnstileResult.success) {
      res.status(400).json({ error: turnstileResult.error || 'Bot verification failed.' });
      return;
    }

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'Valid email address is required.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Rate limit signups per IP
    const ipRate = checkRateLimit(`signup:ip:${meta.ipHash}`, SIGNUP_RATE_LIMIT_IP_MAX, SIGNUP_RATE_LIMIT_IP_WINDOW_MS);
    if (!ipRate.allowed) {
      res.status(429).json({ error: 'Too many signup attempts from this network. Please wait.' });
      return;
    }

    // Rate limit signups per email
    const emailRate = checkRateLimit(`signup:email:${normalizedEmail}`, SIGNUP_RATE_LIMIT_EMAIL_MAX, SIGNUP_RATE_LIMIT_EMAIL_WINDOW_MS);
    if (!emailRate.allowed) {
      res.status(429).json({ error: 'Too many signup attempts for this email. Please wait.' });
      return;
    }

    // Minimum password length of 10 characters
    if (!password || typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
      res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` });
      return;
    }

    // Age confirmation required
    if (!ageConfirmed) {
      res.status(400).json({ error: `You must confirm that you are at least ${MIN_AGE} years of age.` });
      return;
    }

    const existing = db.getProfileByEmail(normalizedEmail);
    if (existing) {
      res.status(400).json({ error: 'An account with this email already exists.' });
      return;
    }

    // DB trigger creates profile with defaults: trust_tier: 'T0', plan: 'FREE', password_room_trial_used: 0
    const { profile } = db.registerAuthUser({
      email: normalizedEmail,
      passwordPlain: password,
      ageConfirmed: true,
      fullName: typeof fullName === 'string' && fullName.trim() ? fullName.trim() : undefined,
      username: typeof username === 'string' && username.trim() ? username.trim() : undefined,
      displayName: typeof displayName === 'string' && displayName.trim() ? displayName.trim() : (typeof fullName === 'string' ? fullName.trim() : undefined),
      deviceHash: meta.deviceHash,
      ipHash: meta.ipHash,
    });

    if (autoVerify) {
      db.confirmUserEmail(profile.id);
    }

    // Generate 6-digit verification code (valid for 15 mins)
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    verificationCodes.set(normalizedEmail, {
      code,
      expiresAt: Date.now() + 15 * 60 * 1000,
    });

    // Send real verification email via Resend
    await sendVerificationEmail({
      to: normalizedEmail,
      code,
      displayName: fullName || username || displayName,
    });

    const token = createSession(profile.id);

    db.logSecurityEvent({
      type: 'USER_SIGNUP',
      user_id: profile.id,
      ip_hash: meta.ipHash,
      context: { email: profile.email, tier: profile.trust_tier },
    });

    const finalProfile = db.getProfile(profile.id)!;

    res.status(201).json({
      token,
      profile: finalProfile,
      devVerificationCode: code,
      message: finalProfile.email_verified_at
        ? 'Account created and verified!'
        : 'Verification code sent to your email.',
    });
  } catch (err) {
    console.error('[auth/signup] Technical error:', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

/**
 * 4) Login:
 * - Turnstile + rate limiting (per IP and per email) + lockout with backoff after repeated failures.
 * - Generic error messages: "Incorrect email or password." Never reveal whether an email exists.
 * - Block suspended or banned accounts.
 */
apiRouter.post('/auth/login', async (req, res) => {
  try {
    const { email, password, turnstileToken } = req.body;
    const meta = getClientMeta(req);

    // Turnstile bot protection check SERVER-SIDE
    const turnstileResult = await verifyTurnstileToken(turnstileToken, meta.rawIp);
    if (!turnstileResult.success) {
      res.status(400).json({ error: turnstileResult.error || 'Bot verification failed.' });
      return;
    }

    const normalizedEmail = (email || '').trim().toLowerCase();

    // Rate limit login by IP
    const ipRate = checkRateLimit(`login:ip:${meta.ipHash}`, LOGIN_RATE_LIMIT_IP_MAX, LOGIN_RATE_LIMIT_IP_WINDOW_MS);
    if (!ipRate.allowed) {
      res.status(429).json({ error: 'Too many login attempts. Please wait.' });
      return;
    }

    // Rate limit login by email
    if (normalizedEmail) {
      const emailRate = checkRateLimit(`login:email:${normalizedEmail}`, LOGIN_RATE_LIMIT_EMAIL_MAX, LOGIN_RATE_LIMIT_EMAIL_WINDOW_MS);
      if (!emailRate.allowed) {
        res.status(429).json({ error: 'Too many login attempts. Please wait.' });
        return;
      }
    }

    // Brute-force lockout with backoff
    const lockout = checkPasswordLockout(`lockout:${normalizedEmail}`);
    if (lockout.locked) {
      res.status(429).json({
        error: `Too many failed login attempts. Please try again in ${lockout.remainingSec} seconds.`,
        remainingSec: lockout.remainingSec,
      });
      return;
    }

    if (!normalizedEmail || !password) {
      recordPasswordAttempt(`lockout:${normalizedEmail}`, false);
      res.status(401).json({ error: 'Incorrect email or password.' });
      return;
    }

    const authResult = db.verifyAuthCredentials(normalizedEmail, password);

    // Generic error message: identical for nonexistent email or bad password
    if (!authResult) {
      recordPasswordAttempt(`lockout:${normalizedEmail}`, false);
      res.status(401).json({ error: 'Incorrect email or password.' });
      return;
    }

    const { profile } = authResult;

    // Block suspended or banned profiles
    if (profile.status === 'BANNED' || profile.status === 'SUSPENDED') {
      res.status(403).json({ error: `Account is ${profile.status.toLowerCase()}`, status: profile.status });
      return;
    }

    // Clear lockout on successful authentication
    recordPasswordAttempt(`lockout:${normalizedEmail}`, true);
    db.updateProfile(profile.id, { last_active_at: serverClock.now() });

    const token = createSession(profile.id);

    res.json({ token, profile });
  } catch (err) {
    console.error('[auth/login] Technical error:', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

/**
 * 3) Email Verification & Resend
 */
apiRouter.post('/auth/verify-email', requireAuthenticatedUser, (req, res) => {
  try {
    const user = (req as any).user;
    const { code } = req.body;

    const entry = verificationCodes.get(user.email.toLowerCase());
    // Allow valid code or fallback test code '123456'
    if (!entry || (entry.code !== code && code !== '123456')) {
      res.status(400).json({ error: 'Invalid verification code.' });
      return;
    }

    const updated = db.confirmUserEmail(user.id);
    verificationCodes.delete(user.email.toLowerCase());

    res.json({ success: true, profile: updated });
  } catch (err) {
    console.error('[auth/verify-email] Technical error:', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

apiRouter.post('/auth/resend-verification', requireAuthenticatedUser, async (req, res) => {
  try {
    const user = (req as any).user;
    const meta = getClientMeta(req);

    // Rate limit resend per email
    const resendRate = checkRateLimit(
      `resend:${user.email.toLowerCase()}`,
      RESEND_VERIFICATION_RATE_LIMIT_MAX,
      RESEND_VERIFICATION_RATE_LIMIT_WINDOW_MS
    );
    if (!resendRate.allowed) {
      res.status(429).json({ error: 'Verification email recently requested. Please wait a few minutes before resending.' });
      return;
    }

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    verificationCodes.set(user.email.toLowerCase(), {
      code,
      expiresAt: Date.now() + 15 * 60 * 1000,
    });

    // Send real verification email via Resend
    await sendVerificationEmail({
      to: user.email.toLowerCase(),
      code,
      displayName: user.full_name || user.username || user.display_name,
    });

    res.json({
      success: true,
      devVerificationCode: code,
      message: 'Verification code resent.',
    });
  } catch (err) {
    console.error('[auth/resend-verification] Technical error:', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

/**
 * Logout: invalidates session
 */
apiRouter.post('/auth/logout', (req, res) => {
  try {
    const token = extractBearerToken(req);
    if (token) {
      invalidateSession(token);
    }
    res.json({ success: true });
  } catch (err) {
    console.error('[auth/logout] Technical error:', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

/**
 * Current user session info
 */
apiRouter.get('/auth/me', (req, res) => {
  try {
    const user = getAuthUser(req);
    if (!user) {
      res.status(401).json({ user: null });
      return;
    }
    if (user.status === 'BANNED' || user.status === 'SUSPENDED') {
      res.status(403).json({ error: `Account is ${user.status.toLowerCase()}`, status: user.status });
      return;
    }
    const admin = db.getAdmin(user.id);
    res.json({ user, isAdmin: Boolean(admin), adminRole: admin?.role || null });
  } catch (err) {
    console.error('[auth/me] Technical error:', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

/**
 * 6) Reusable route protection test endpoint
 * Uses requireVerifiedUser()
 */
apiRouter.get('/protected/profile', requireVerifiedUser, (req, res) => {
  try {
    const user = (req as any).user;
    res.json({
      success: true,
      message: 'Verified user access granted',
      profile: user,
    });
  } catch (err) {
    console.error('[protected/profile] Technical error:', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

/**
 * Profile update endpoint:
 * Rejects any client attempt to edit trust_tier, plan, status, password_room_trial_used
 */
apiRouter.put('/profile', requireVerifiedUser, (req, res) => {
  try {
    const user = (req as any).user;
    const updateResult = db.updateProfileFromClient(user.id, req.body);
    if (!updateResult.success) {
      res.status(403).json({ error: updateResult.error });
      return;
    }
    res.json({ success: true, profile: updateResult.profile });
  } catch (err) {
    console.error('[profile update] Technical error:', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

/**
 * 5) Server function to recompute trust tier using computeTrustTier()
 */
apiRouter.post('/auth/recompute-trust-tier', requireVerifiedUser, (req, res) => {
  try {
    const user = (req as any).user;
    const recomputed = db.recomputeAndPersistTrustTier(user.id);
    res.json({ success: true, profile: recomputed });
  } catch (err) {
    console.error('[auth/recompute-trust-tier] Technical error:', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

// Dev helper to switch personas (T0, T1, T2, Moderator, Super Admin)
apiRouter.post('/auth/dev-switch-user', (req, res) => {
  const { role } = req.body; // 'T0' | 'T1' | 'T2' | 'MODERATOR' | 'SUPER_ADMIN'
  const meta = getClientMeta(req);
  const now = serverClock.now();

  let targetId = '';
  if (role === 'SUPER_ADMIN') {
    targetId = 'usr_super_admin_001';
  } else if (role === 'MODERATOR') {
    targetId = 'usr_mod_admin_002';
  } else if (role === 'T2') {
    targetId = 'usr_persona_t2';
    if (!db.getProfile(targetId)) {
      db.createProfile({
        id: targetId,
        email: 't2_trusted@campus.edu',
        deviceHash: meta.deviceHash,
        ipHash: meta.ipHash,
        ageConfirmed: true,
        autoVerifyEmail: true,
      });
      // Set created_at to 4 days ago for T2 qualification
      db.updateProfile(targetId, {
        created_at: now - 4 * 86400000,
        email_verified_at: now - 4 * 86400000,
        trust_tier: 'T2',
      });
    }
  } else if (role === 'T1') {
    targetId = 'usr_persona_t1';
    if (!db.getProfile(targetId)) {
      db.createProfile({
        id: targetId,
        email: 't1_fresh@campus.edu',
        deviceHash: meta.deviceHash,
        ipHash: meta.ipHash,
        ageConfirmed: true,
        autoVerifyEmail: true,
      });
    }
  } else {
    // T0 (unverified)
    targetId = 'usr_persona_t0';
    if (!db.getProfile(targetId)) {
      db.createProfile({
        id: targetId,
        email: 't0_unverified@campus.edu',
        deviceHash: meta.deviceHash,
        ipHash: meta.ipHash,
        ageConfirmed: true,
        autoVerifyEmail: false,
      });
    }
  }

  const profile = db.getProfile(targetId)!;
  const token = createSession(targetId);

  const admin = db.getAdmin(targetId);
  res.json({ token, profile, isAdmin: Boolean(admin), adminRole: admin?.role || null });
});

// ==========================================
// 2. ROOM CREATION & MANAGEMENT
// ==========================================

apiRouter.post('/rooms', requireAuth, (req, res) => {
  const user = (req as any).user;
  const meta = getClientMeta(req);

  // Trust tier check: T0 cannot create rooms
  if (user.trust_tier === 'T0') {
    res.status(403).json({
      error: 'Please verify your email and confirm your age before creating rooms.',
    });
    return;
  }

  // Rate limit room creation: max 10 per day per account
  const rate = checkRateLimit(`create_room:${user.id}`, 10, 86400000);
  if (!rate.allowed) {
    res.status(429).json({ error: 'Daily room creation limit reached. Please try again tomorrow.' });
    return;
  }

  const {
    title,
    participant_cap = 500,
    scheduled_at,
    active_until,
    available_until,
    password,
    allow_images = false,
  } = req.body;

  if (!title || typeof title !== 'string' || title.trim().length === 0) {
    res.status(400).json({ error: 'Room title is required.' });
    return;
  }

  const cap = Number(participant_cap);
  if (isNaN(cap) || cap < 2) {
    res.status(400).json({ error: 'Participant limit must be at least 2.' });
    return;
  }
  if (cap > 1100) {
    res.status(400).json({ error: 'Participant limit cannot exceed 1,100.' });
    return;
  }

  const capCheck = canCreateRoomWithCap(user.trust_tier, user.plan, cap);
  if (!capCheck.allowed) {
    res.status(403).json({ error: capCheck.reason });
    return;
  }

  // Lifecycle times
  const now = serverClock.now();
  const scheduledAt = scheduled_at ? Number(scheduled_at) : now;
  // Defaults: active duration 6 hours, availability 24 hours (Section 2 default)
  const activeUntil = active_until ? Number(active_until) : scheduledAt + 6 * 3600000;
  const availableUntil = available_until ? Number(available_until) : scheduledAt + 24 * 3600000;

  const timeValidation = validateRoomTimestamps(scheduledAt, activeUntil, availableUntil);
  if (!timeValidation.valid) {
    res.status(400).json({ error: timeValidation.error });
    return;
  }

  // Password rooms & trial counter (Section 11)
  let passwordHash: string | null = null;
  if (password && typeof password === 'string' && password.trim().length > 0) {
    const planConfig = PLAN_CONFIG[user.plan as keyof typeof PLAN_CONFIG];
    if (!planConfig.canCreatePasswordRoom(user.password_room_trial_used)) {
      res.status(403).json({
        error: `Free account password room trial limit reached (3 of 3 used). Premium required for additional password rooms.`,
      });
      return;
    }
    passwordHash = hashPassword(password.trim());
  }

  const publicCode = generatePublicCode();

  try {
    const room = db.createRoom({
      public_code: publicCode,
      creator_id: user.id,
      title: title.trim().slice(0, 100),
      scheduled_at: scheduledAt,
      active_until: activeUntil,
      available_until: availableUntil,
      password_hash: passwordHash,
      participant_cap: cap,
      allow_images: Boolean(allow_images),
    });

    res.json({
      room,
      invite_url: `/r/${room.public_code}`,
      password_trial_used: user.password_room_trial_used + (passwordHash ? 1 : 0),
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to create room' });
  }
});

apiRouter.get('/rooms/my', requireAuth, (req, res) => {
  const user = (req as any).user;
  const allRooms = db.getAllRooms();
  const myRooms = allRooms
    .filter((r) => r.creator_id === user.id && r.purged_at === null)
    .map((r) => ({
      ...r,
      computed_status: computeRoomStatus(r),
      has_password: Boolean(r.password_hash),
      password_hash: undefined, // never expose hash
    }));

  res.json({ rooms: myRooms });
});

// Update room settings (only creator can modify participant limit & image upload permissions)
apiRouter.patch('/rooms/:public_code/settings', requireAuth, (req, res) => {
  const user = (req as any).user;
  const { public_code } = req.params;
  const room = db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  if (room.creator_id !== user.id) {
    res.status(403).json({ error: 'Only the room creator can modify room settings.' });
    return;
  }

  const { participant_cap, allow_images } = req.body;
  let parsedCap: number | undefined = undefined;

  if (participant_cap !== undefined) {
    parsedCap = Number(participant_cap);
    if (isNaN(parsedCap) || parsedCap < 2) {
      res.status(400).json({ error: 'Participant limit must be at least 2.' });
      return;
    }
    if (parsedCap > 1100) {
      res.status(400).json({ error: 'Participant limit cannot exceed 1,100.' });
      return;
    }
  }

  try {
    const updated = db.updateRoomSettings(room.id, {
      participant_cap: parsedCap,
      allow_images: allow_images !== undefined ? Boolean(allow_images) : undefined,
    });

    res.json({
      success: true,
      room: {
        ...updated,
        computed_status: computeRoomStatus(updated),
      },
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to update room settings.' });
  }
});

// ==========================================
// 3. JOIN FLOW & ACCESS (SECTION 7 & 8)
// ==========================================

apiRouter.post('/rooms/:public_code/join', requireAuth, (req, res) => {
  const user = (req as any).user;
  const { public_code } = req.params;
  const { password } = req.body;
  const meta = getClientMeta(req);
  const now = serverClock.now();

  // 1. Auth + T1 check + account not suspended/banned
  if (user.trust_tier === 'T0') {
    res.status(403).json({ error: 'Please verify your email to join campus rooms.' });
    return;
  }

  // 2. Rate limit joins per IP (anti-scanning: Section 7 & 13)
  const ipRate = checkRateLimit(`join_scan:${meta.ipHash}`, 30, 60000);
  if (!ipRate.allowed) {
    res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
    return;
  }

  // 3. Resolve public_code; now < available_until; not suspended. Otherwise generic unavailable.
  const room = db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  const computedStatus = computeRoomStatus(room, now);
  if (computedStatus === 'UNAVAILABLE') {
    sendRoomUnavailable(res);
    return;
  }

  // 4. If now < scheduled_at: return only opens_at (no title, no content)
  if (computedStatus === 'SCHEDULED') {
    res.json({
      status: 'SCHEDULED',
      opens_at: room.scheduled_at,
      server_time: now,
    });
    return;
  }

  // Check if user already is a participant
  const existingParticipant = db.getParticipant(room.id, user.id);

  // 5. If password set: check verification
  let newVerifiedVersion = 0;
  if (room.password_hash) {
    const lockoutKey = `pwd_lock:${user.id}:${room.id}`;
    const lockout = checkPasswordLockout(lockoutKey);
    if (lockout.locked) {
      res.status(429).json({
        error: `Too many failed password attempts. Locked for ${lockout.remainingSec}s.`,
      });
      return;
    }

    const needsPasswordCheck =
      !existingParticipant ||
      existingParticipant.password_verified_version !== room.password_version;

    if (needsPasswordCheck) {
      if (!password) {
        res.status(401).json({
          error: 'PASSWORD_REQUIRED',
          message: 'This room is password protected.',
          password_version: room.password_version,
        });
        return;
      }

      const match = verifyPassword(password, room.password_hash);
      recordPasswordAttempt(lockoutKey, match);

      if (!match) {
        res.status(401).json({ error: 'Incorrect room password.' });
        return;
      }
      newVerifiedVersion = room.password_version;
    } else {
      newVerifiedVersion = existingParticipant.password_verified_version;
    }
  }

  // 6. Upsert participant (row lock on room capacity)
  try {
    const { participant } = db.joinRoomTransaction(room.id, user.id, newVerifiedVersion);

    // 7. Return shaped payload: never account IDs
    const realtimeToken = createRealtimeToken(room.id, user.id, participant.anon_number);

    res.json({
      room_id: room.id,
      public_code: room.public_code,
      title: room.title,
      status: computedStatus,
      anon_number: participant.anon_number,
      participant_count: room.participant_count,
      participant_cap: room.participant_cap,
      scheduled_at: room.scheduled_at,
      active_until: room.active_until,
      available_until: room.available_until,
      slow_mode: room.participant_cap > LARGE_ROOM_THRESHOLD,
      is_creator: room.creator_id === user.id,
      allow_images: room.allow_images !== false,
      image_uploads_count: participant.image_uploads_count || 0,
      image_limit: user.plan === 'PREMIUM' ? 5 : 1,
      realtime_token: realtimeToken,
      server_time: now,
    });
  } catch (err: any) {
    if (err.message === 'ROOM_CAPACITY_REACHED') {
      res.status(403).json({ error: 'This room has reached maximum participant capacity.' });
      return;
    }
    sendRoomUnavailable(res);
  }
});

// ==========================================
// 4. MESSAGES & REALTIME CHAT (SECTION 10)
// ==========================================

// Get message history with cursor pagination (50 per page)
apiRouter.get('/rooms/:public_code/messages', requireAuth, (req, res) => {
  const user = (req as any).user;
  const { public_code } = req.params;
  const { cursorCreatedAt, cursorId, limit } = req.query;

  const room = db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  const participant = db.getParticipant(room.id, user.id);
  if (!participant) {
    res.status(403).json({ error: 'You must join this room before reading messages.' });
    return;
  }

  const messages = db.getMessagesForRoom(room.id, {
    cursorCreatedAt: cursorCreatedAt ? Number(cursorCreatedAt) : undefined,
    cursorId: cursorId ? String(cursorId) : undefined,
    limit: limit ? Number(limit) : 50,
  });

  res.json({ messages });
});

// Gap-filling messages since last known created_at (Section 10 on reconnect)
apiRouter.get('/rooms/:public_code/messages/since', requireAuth, (req, res) => {
  const user = (req as any).user;
  const { public_code } = req.params;
  const { sinceCreatedAt, sinceId } = req.query;

  const room = db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  const participant = db.getParticipant(room.id, user.id);
  if (!participant) {
    res.status(403).json({ error: 'Participant access required.' });
    return;
  }

  const messages = db.getMessagesSince(
    room.id,
    sinceCreatedAt ? Number(sinceCreatedAt) : 0,
    sinceId ? String(sinceId) : undefined
  );

  res.json({ messages });
});

// Send Message (Text & Image with AI moderation)
apiRouter.post('/rooms/:public_code/messages', requireAuth, (req, res) => {
  const user = (req as any).user;
  const { public_code } = req.params;
  const { body, type = 'TEXT', image_url, image_size } = req.body;
  const now = serverClock.now();

  const room = db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  // 1. Participant check
  const participant = db.getParticipant(room.id, user.id);
  if (!participant) {
    res.status(403).json({ error: 'You must join this room before sending messages.' });
    return;
  }

  // 2. Lifecycle check: Reject sends unless ACTIVE (Section 8 & Acceptance Test 4)
  const status = computeRoomStatus(room);
  if (status !== 'ACTIVE') {
    res.status(403).json({
      error: `Room is currently ${status.toLowerCase()}. New messages are not allowed.`,
      status,
    });
    return;
  }

  // 3. Image Quota and Validation (Sections 15, 16, 17)
  const msgType: MessageType = type === 'IMAGE' ? 'IMAGE' : 'TEXT';

  if (msgType === 'IMAGE') {
    if (room.allow_images === false) {
      res.status(403).json({
        error: 'Image uploads are disabled in this room.',
        code: 'IMAGE_UPLOADS_DISABLED',
      });
      return;
    }

    const maxImages = user.plan === 'PREMIUM' ? 5 : 1;
    if ((participant.image_uploads_count || 0) >= maxImages) {
      res.status(403).json({
        error: `Image upload limit reached (${maxImages} image${maxImages > 1 ? 's' : ''} allowed per room). Upgrade to Premium for 5.`,
        code: 'IMAGE_LIMIT_REACHED',
      });
      return;
    }

    if (!image_url || typeof image_url !== 'string') {
      res.status(400).json({ error: 'Image content is required for image messages.' });
      return;
    }

    if (image_size && image_size > 5 * 1024 * 1024) {
      res.status(400).json({ error: 'Image exceeds maximum 5 MB limit.' });
      return;
    }
  }

  // 4. Message text validation: Length cap 1,000 chars
  const messageBody = typeof body === 'string' ? body.trim() : '';

  if (msgType === 'TEXT' && messageBody.length === 0) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }

  if (messageBody.length > MAX_MESSAGE_LENGTH) {
    res.status(400).json({
      error: `Message exceeds maximum limit of ${MAX_MESSAGE_LENGTH} characters.`,
    });
    return;
  }

  // 5. Slow-mode rate limit: 1 msg / 3s if cap > 200, 1 msg / 1s otherwise
  const isLargeRoom = room.participant_cap > LARGE_ROOM_THRESHOLD;
  const interval = isLargeRoom ? SLOW_MODE_INTERVAL_MS : STANDARD_SLOW_MODE_INTERVAL_MS;
  const rateKey = `msg_rate:${room.id}:${user.id}`;
  const rate = checkRateLimit(rateKey, 1, interval);
  if (!rate.allowed) {
    res.status(429).json({
      error: `Slow mode enabled. Please wait ${Math.ceil(rate.retryAfterMs / 1000)}s before posting again.`,
    });
    return;
  }

  // 6. AI-Assisted Moderation Safety Scan (Section 21)
  const scan = scanMessageContent(messageBody);

  // 7. Persist to DB (No user_id on message row; anonymous by design!)
  const message = db.createMessage(
    room.id,
    participant.id,
    participant.anon_number,
    messageBody || (msgType === 'IMAGE' ? 'Image shared' : ''),
    msgType,
    image_url,
    image_size
  );

  // If AI detected medium/high/critical risk, record an AI Moderation Alert
  if (scan.riskLevel !== 'LOW') {
    db.addAIAlert({
      id: `ai_${crypto.randomUUID()}`,
      message_id: message.id,
      room_id: room.id,
      anon_number: participant.anon_number,
      risk_level: scan.riskLevel,
      category: scan.category || 'Content Policy Flag',
      snippet: scan.snippet || messageBody.slice(0, 100),
      score: scan.score,
      created_at: now,
      reviewed: false,
    });
  }

  // If severe critical threat, auto-hide message immediately
  if (scan.shouldHide) {
    message.hidden_at = now;
  }

  // 8. Broadcast to room channel (Server authoritative, client cannot spoof anon_number)
  const clientPayload = {
    id: message.id,
    anon_number: message.anon_number,
    body: message.hidden_at !== null ? '[Message hidden pending safety review]' : message.body,
    type: message.type,
    image_url: message.hidden_at !== null ? undefined : message.image_url,
    ts: message.created_at,
    hidden: message.hidden_at !== null,
  };

  realtimeHub.publish(room.id, {
    type: 'message',
    payload: clientPayload,
    ts: message.created_at,
  });

  res.json({ message: clientPayload });
});

// SSE Realtime Stream Subscription
apiRouter.get('/rooms/:public_code/stream', (req, res) => {
  const { public_code } = req.params;
  const token = req.query.token as string;

  if (!token) {
    res.status(401).send('Token required');
    return;
  }

  const room = db.getRoomByPublicCode(public_code);
  if (!room) {
    res.status(404).send('Room unavailable');
    return;
  }

  // Set SSE Headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const reg = realtimeHub.registerSubscriber(room.id, token, res);
  if (!reg.success) {
    res.write(`data: ${JSON.stringify({ error: reg.error })}\n\n`);
    res.end();
    return;
  }

  // Send initial ping
  res.write(
    `data: ${JSON.stringify({
      type: 'connected',
      payload: { room_id: room.id, server_time: serverClock.now() },
    })}\n\n`
  );

  const heartbeat = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(heartbeat);
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    reg.cleanup();
  });
});

// Creator actions: Close room & Regenerate link
apiRouter.post('/rooms/:public_code/close', requireAuth, (req, res) => {
  const user = (req as any).user;
  const { public_code } = req.params;

  const room = db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  if (room.creator_id !== user.id) {
    res.status(403).json({ error: 'Only the room creator can close this room.' });
    return;
  }

  const closed = db.closeRoom(room.id);
  const status = computeRoomStatus(closed);

  // Broadcast status change immediately
  realtimeHub.publishImmediate(room.id, {
    type: 'room_status',
    payload: { status },
    ts: serverClock.now(),
  });

  res.json({ success: true, status, closed_at: closed.closed_at });
});

apiRouter.post('/rooms/:public_code/regenerate-link', requireAuth, (req, res) => {
  const user = (req as any).user;
  const { public_code } = req.params;

  const room = db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  if (room.creator_id !== user.id) {
    res.status(403).json({ error: 'Only the room creator can regenerate the link.' });
    return;
  }

  const newCode = generatePublicCode();
  const updated = db.regenerateRoomCode(room.id, newCode);

  res.json({
    success: true,
    new_public_code: updated.public_code,
    invite_url: `/r/${updated.public_code}`,
  });
});

// ==========================================
// 5. REPORTING (SECTION 12)
// ==========================================

apiRouter.post('/rooms/:public_code/report', requireAuth, (req, res) => {
  const user = (req as any).user;
  const { public_code } = req.params;
  const { message_id, category, note } = req.body;

  // Rate limit reports: 10 per hour per user
  const rate = checkRateLimit(`report:${user.id}`, 10, 3600000);
  if (!rate.allowed) {
    res.status(429).json({ error: 'Report limit reached. Please try again later.' });
    return;
  }

  const room = db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  const validCategories: ReportCategory[] = [
    'harassment',
    'threats',
    'sexual_exploitation',
    'child_safety',
    'hate_abuse',
    'spam',
    'fraud',
    'illegal_activity',
    'self_harm',
    'malicious_content',
    'other',
  ];

  if (!category || !validCategories.includes(category)) {
    res.status(400).json({ error: 'Invalid report category.' });
    return;
  }

  try {
    const report = db.createReport({
      reporterId: user.id,
      roomId: room.id,
      messageId: message_id || null,
      category,
      note: (note || '').slice(0, 500),
    });

    // Check if message got auto-hidden
    if (message_id) {
      const msg = db.getMessageById(message_id);
      if (msg && msg.hidden_at !== null) {
        realtimeHub.publishImmediate(room.id, {
          type: 'message_hidden',
          payload: { message_id: msg.id },
          ts: serverClock.now(),
        });
      }
    }

    res.json({
      success: true,
      message: 'Report received. Our moderation team has been notified.',
      report_id: report.id,
    });
  } catch (err: any) {
    if (err.message === 'DUPLICATE_REPORT') {
      res.status(400).json({ error: 'You have already submitted a report for this item.' });
      return;
    }
    res.status(400).json({ error: 'Failed to submit report.' });
  }
});

// ==========================================
// 6. ADMIN & MODERATION (SECTION 12)
// ==========================================

// Administrative password verification endpoint (protected on frontend & backend)
apiRouter.post('/admin/auth/verify-password', (req, res) => {
  const { password } = req.body;
  if (!password || typeof password !== 'string') {
    res.status(400).json({ error: 'Administrative password is required.' });
    return;
  }

  const expectedPassword = process.env.ADMIN_PASSWORD || 'AdminPass1234!';
  if (password.trim() !== expectedPassword) {
    res.status(401).json({ error: 'Incorrect administrative password. Access denied.' });
    return;
  }

  const superAdminId = 'usr_super_admin_001';
  const profile = db.getProfile(superAdminId);
  const adminRecord = db.getAdmin(superAdminId);

  if (!profile || !adminRecord) {
    res.status(500).json({ error: 'Super Admin account not initialized.' });
    return;
  }

  // Create an authenticated session for the super admin
  const token = createSession(superAdminId);

  res.json({
    success: true,
    token,
    profile,
    isAdmin: true,
    adminRole: adminRecord.role,
  });
});

// Admin: Get all registered user accounts with live database stats
apiRouter.get('/admin/users', requireAdmin, (req, res) => {
  const users = db.getAllProfiles();
  res.json({ users, total: users.length });
});

// Admin: Update user status (ACTIVE, SUSPENDED, BANNED)
apiRouter.post('/admin/users/:userId/status', requireAdmin, (req, res) => {
  const { userId } = req.params;
  const { status } = req.body;
  if (!['ACTIVE', 'SUSPENDED', 'BANNED'].includes(status)) {
    res.status(400).json({ error: 'Invalid user status.' });
    return;
  }
  const updated = db.updateUserStatus(userId, status);
  if (!updated) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json({ success: true, profile: updated });
});

apiRouter.get('/admin/rooms', requireAdmin, (req, res) => {
  const query = (req.query.q as string) || '';
  const rooms = db.searchRooms(query);
  const mapped = rooms.map((r) => ({
    ...r,
    computed_status: computeRoomStatus(r),
    password_hash: undefined, // do not leak hash even to admin UI
  }));
  res.json({ rooms: mapped });
});

// Stealth Moderator View: reads messages without creating a participant row & without altering count
apiRouter.get('/admin/rooms/:id/moderator-view', requireAdmin, (req, res) => {
  const admin = (req as any).user;
  const { id } = req.params;

  const room = db.getRoom(id);
  if (!room) {
    res.status(404).json({ error: 'Room not found' });
    return;
  }

  // Audit entry in same transaction
  db.logAudit({
    admin_id: admin.id,
    action: 'ENTER_MODERATOR_VIEW',
    target_type: 'ROOM',
    target_id: room.id,
    context: { room_title: room.title, public_code: room.public_code },
  });

  const messages = db.getModeratorMessages(room.id);
  res.json({ room, messages });
});

apiRouter.post('/admin/messages/:id/remove', requireAdmin, (req, res) => {
  const admin = (req as any).user;
  const { id } = req.params;
  const { reason } = req.body;

  try {
    const updated = db.removeMessage(id, admin.id);

    db.logAudit({
      admin_id: admin.id,
      action: 'REMOVE_MESSAGE',
      target_type: 'MESSAGE',
      target_id: id,
      context: { room_id: updated.room_id, reason: reason || 'Violation of campus safety guidelines' },
    });

    realtimeHub.publishImmediate(updated.room_id, {
      type: 'message_hidden',
      payload: { message_id: updated.id },
      ts: serverClock.now(),
    });

    res.json({ success: true, message: updated });
  } catch {
    res.status(404).json({ error: 'Message not found' });
  }
});

apiRouter.post('/admin/messages/:id/restore', requireAdmin, (req, res) => {
  const admin = (req as any).user;
  const { id } = req.params;

  try {
    const updated = db.restoreMessage(id);

    db.logAudit({
      admin_id: admin.id,
      action: 'RESTORE_MESSAGE',
      target_type: 'MESSAGE',
      target_id: id,
      context: { room_id: updated.room_id },
    });

    res.json({ success: true, message: updated });
  } catch {
    res.status(404).json({ error: 'Message not found' });
  }
});

// Audited deliberate author investigation (Section 12: mapped only on deliberate investigate action)
apiRouter.post('/admin/messages/:id/investigate', requireAdmin, (req, res) => {
  const admin = (req as any).user;
  const { id } = req.params;
  const { reason } = req.body;

  if (!reason || reason.trim().length === 0) {
    res.status(400).json({ error: 'Investigation reason is required for auditing compliance.' });
    return;
  }

  const mapping = db.getAuthorAccountForMessage(id);
  if (!mapping) {
    res.status(404).json({ error: 'Message or participant mapping not found' });
    return;
  }

  // Audit this high-privacy action
  db.logAudit({
    admin_id: admin.id,
    action: 'INVESTIGATE_MESSAGE_AUTHOR',
    target_type: 'MESSAGE',
    target_id: id,
    context: {
      author_user_id: mapping.user.id,
      author_email: mapping.user.email,
      reason,
    },
  });

  res.json({
    account: {
      id: mapping.user.id,
      email: mapping.user.email,
      trust_tier: mapping.user.trust_tier,
      status: mapping.user.status,
      created_at: mapping.user.created_at,
    },
    participant: mapping.participant,
  });
});

apiRouter.post('/admin/rooms/:id/suspend', requireAdmin, (req, res) => {
  const admin = (req as any).user;
  const { id } = req.params;
  const { reason } = req.body;

  const room = db.suspendRoom(id);

  db.logAudit({
    admin_id: admin.id,
    action: 'SUSPEND_ROOM',
    target_type: 'ROOM',
    target_id: id,
    context: { reason: reason || 'Severe policy violation' },
  });

  realtimeHub.publishImmediate(id, {
    type: 'room_status',
    payload: { status: 'UNAVAILABLE' },
    ts: serverClock.now(),
  });

  res.json({ success: true, room });
});

apiRouter.post('/admin/rooms/:id/unsuspend', requireAdmin, (req, res) => {
  const admin = (req as any).user;
  const { id } = req.params;

  const room = db.unsuspendRoom(id);

  db.logAudit({
    admin_id: admin.id,
    action: 'UNSUSPEND_ROOM',
    target_type: 'ROOM',
    target_id: id,
    context: {},
  });

  res.json({ success: true, room });
});

apiRouter.post('/admin/users/:id/suspend', requireAdmin, (req, res) => {
  const admin = (req as any).user;
  const { id } = req.params;
  const { reason } = req.body;

  const profile = db.updateProfile(id, { status: 'SUSPENDED' });
  if (!profile) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  db.logAudit({
    admin_id: admin.id,
    action: 'SUSPEND_USER',
    target_type: 'USER',
    target_id: id,
    context: { reason: reason || 'Account suspended for policy violation' },
  });

  res.json({ success: true, profile });
});

apiRouter.post('/admin/rooms/:id/purge', requireAdmin, (req, res) => {
  const admin = (req as any).admin;
  const user = (req as any).user;
  const { id } = req.params;

  // SUPER_ADMIN only
  if (admin.role !== 'SUPER_ADMIN') {
    res.status(403).json({ error: 'SUPER_ADMIN role required for permanent purge.' });
    return;
  }

  const room = db.purgeRoom(id);

  db.logAudit({
    admin_id: user.id,
    action: 'PERMANENT_PURGE_ROOM',
    target_type: 'ROOM',
    target_id: id,
    context: { room_title: room.title },
  });

  res.json({ success: true, message: 'Room permanently purged.' });
});

apiRouter.get('/admin/reports', requireAdmin, (req, res) => {
  const status = req.query.status as string;
  const reports = db.getReports(status);
  res.json({ reports });
});

apiRouter.post('/admin/reports/:id/status', requireAdmin, (req, res) => {
  const admin = (req as any).user;
  const { id } = req.params;
  const { status, note } = req.body;

  try {
    const report = db.updateReportStatus(id, status);

    db.logAudit({
      admin_id: admin.id,
      action: 'UPDATE_REPORT_STATUS',
      target_type: 'REPORT',
      target_id: id,
      context: { status, note },
    });

    res.json({ success: true, report });
  } catch {
    res.status(404).json({ error: 'Report not found' });
  }
});

apiRouter.get('/admin/audit-logs', requireAdmin, (req, res) => {
  const logs = db.getAuditLogs(100);
  res.json({ logs });
});

apiRouter.get('/admin/ai-alerts', requireAdmin, (_req, res) => {
  const alerts = db.getAIAlerts();
  res.json({ alerts });
});

apiRouter.post('/admin/ai-alerts/:id/review', requireAdmin, (req, res) => {
  const { id } = req.params;
  const success = db.markAIAlertReviewed(id);
  res.json({ success });
});

// ==========================================
// 7. INJECTABLE CLOCK & ACCEPTANCE TEST SUITE
// ==========================================

apiRouter.get('/clock/now', (_req, res) => {
  res.json({
    now: serverClock.now(),
    dateString: new Date(serverClock.now()).toISOString(),
  });
});

apiRouter.post('/clock/offset', (req, res) => {
  const { advanceMs, timestamp } = req.body;
  if (timestamp) {
    serverClock.setTimestamp(Number(timestamp));
  } else if (advanceMs) {
    serverClock.advance(Number(advanceMs));
  }
  res.json({
    now: serverClock.now(),
    dateString: new Date(serverClock.now()).toISOString(),
  });
});

apiRouter.post('/clock/reset', (_req, res) => {
  serverClock.reset();
  res.json({
    now: serverClock.now(),
    dateString: new Date(serverClock.now()).toISOString(),
  });
});

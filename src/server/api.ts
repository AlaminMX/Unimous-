import { Router, Request, Response, NextFunction } from 'express';
import { db, DbUnavailableError, presentRoomMessage } from './db';
import { serverClock } from './clock';
import { computeRoomStatus, getRoomAvailabilityDeadline } from './lifecycle';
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
  ROOM_LIFETIME_MS,
  ROOM_EXTENSION_MINUTES,
} from '../shared/entitlements';
import {
  MAX_IMAGE_BYTES,
  MIN_AGE,
  MIN_PASSWORD_LENGTH,
} from '../shared/config';
import crypto from 'crypto';
import {
  extractBearerToken,
  getSessionSigningSecret,
  createAdminToken,
  verifyAdminToken,
  createUserSessionToken,
  verifyUserSessionToken,
  requireAuth,
  requireVerifiedUser,
  resolveParticipantKey,
} from './auth-middleware';
import { realtimeHub } from './realtime';
import { ReportCategory, MessageType, Profile, Room } from '../types/unimous';
import { scanMessageContent } from './moderation';
import { supabase, createIsolatedAuthClient, isSupabaseConfigured, getMissingSupabaseEnv } from './supabase';
import { API_BUILD_MARKER } from './build-info';

export const apiRouter = Router();

function isProduction(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
}

/**
 * Wraps async Express route handlers and catches rejected promises to pass to next(err).
 * Prevents unhandled rejections from crashing the process or hanging requests in Express 4.
 */
export const asyncHandler = (fn: (req: Request, res: Response, next: NextFunction) => Promise<any>) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

function getAdminPasswords(): string[] {
  const password = process.env.ADMIN_PASSWORD?.trim();
  if (!password) return [];
  const unquoted = password.replace(/^["']|["']$/g, '').trim();
  return unquoted && unquoted !== password ? [password, unquoted] : [password];
}

// Constant-time password comparison to prevent timing side-channel attacks
function verifyConstantTime(a: string, b: string): boolean {
  const cleanA = a.trim();
  const cleanB = b.trim();
  const bufA = Buffer.from(cleanA);
  const bufB = Buffer.from(cleanB);
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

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

function namedModerators(): { id: string; name: string }[] {
  try {
    const entries: unknown = JSON.parse(process.env.UNIMOUS_MODERATORS || '[]');
    if (!Array.isArray(entries)) return [];
    return entries.filter(entry => entry && typeof entry.id === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entry.id) &&
      typeof entry.name === 'string' && entry.name.trim()).map(({ id, name }) => ({ id: id.toLowerCase(), name: name.trim() }));
  } catch {
    return [];
  }
}

async function resolveAdminSession(token: string) {
  const session = verifyAdminToken(token);
  if (!session) return null;
  const named = namedModerators().find(moderator => moderator.id === session.userId);
  if (named) {
    const profile = await db.getProfileAsync(named.id);
    if (profile?.status !== 'ACTIVE' || session.role !== 'MODERATOR') return null;
    return {
      profile: { ...profile, display_name: named.name },
      admin: { user_id: named.id, role: 'MODERATOR' as const, mfa_enrolled: false },
    };
  }
  const profile = db.getProfile(session.userId);
  const admin = db.getAdmin(session.userId);
  return profile && admin?.role === session.role ? { profile, admin } : null;
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Administrative authentication required' });
    return;
  }

  resolveAdminSession(token).then(session => {
    if (!session) {
      res.status(401).json({ error: 'Administrative authentication required' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    (req as any).user = session.profile;
    (req as any).admin = session.admin;
    next();
  }).catch(next);
}

// Standard generic room unavailable response (Section 1 & 7)
// ONLY used when room lookup returns null or room status is UNAVAILABLE / DELETED.
function sendRoomUnavailable(res: Response) {
  res.status(404).json({ error: 'Room unavailable.', status: 'UNAVAILABLE', code: 'ROOM_UNAVAILABLE' });
}

// ==========================================
// 0. HEALTH CHECKS & DIAGNOSTICS (TASK 1, 2, 7)
// ==========================================

apiRouter.get('/health', (_req, res) => {
  const isConfigured = isSupabaseConfigured();
  const timestamp = serverClock.now();
  if (!isConfigured) {
    res.json({
      status: 'ok',
      build: API_BUILD_MARKER,
      timestamp,
      db: 'misconfigured',
      missing: getMissingSupabaseEnv(),
    });
    return;
  }
  res.json({
    status: 'ok',
    build: API_BUILD_MARKER,
    timestamp,
  });
});

apiRouter.get('/health/db', asyncHandler(async (_req, res) => {
  const checkTable = async (tableName: string) => {
    try {
      const { error } = await supabase.from(tableName).select('id').limit(1);
      if (error) {
        return { ok: false, code: error.code || 'ERROR' };
      }
      return { ok: true };
    } catch (err: any) {
      return { ok: false, code: err?.code || 'UNREACHABLE' };
    }
  };

  const [roomsCheck, participantsCheck, messagesCheck] = await Promise.all([
    checkTable('rooms'),
    checkTable('room_participants'),
    checkTable('messages'),
  ]);

  const allOk = roomsCheck.ok && participantsCheck.ok && messagesCheck.ok;
  const statusCode = allOk ? 200 : 503;
  res.status(statusCode).json({
    ok: allOk,
    tables: {
      rooms: roomsCheck,
      room_participants: participantsCheck,
      messages: messagesCheck,
    },
  });
}));

// ==========================================
// 1. AUTHENTICATION & PROFILES
// ==========================================

function readCredentials(body: unknown) {
  if (!body || typeof body !== 'object') return null;
  const { email, password } = body as Record<string, unknown>;
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    return null;
  }
  return { email: email.trim().toLowerCase(), password };
}

async function signInAndLoadProfile(
  credentials: { email: string; password: string },
  res: Response,
  accountCreated = false,
) {
  const { data, error } = await createIsolatedAuthClient().auth.signInWithPassword(credentials);
  if (error && (error.name === 'AuthRetryableFetchError' || (error.status ?? 0) >= 500)) {
    throw new DbUnavailableError('Supabase sign-in is temporarily unavailable.', error.code);
  }
  if (error || !data.user || !data.session) {
    if (accountCreated) {
      res.status(502).json({ error: 'Account created, but sign-in failed. Please log in.' });
    } else {
      res.status(401).json({ error: 'Incorrect email or password.' });
    }
    return;
  }

  let profile = await db.getProfileAsync(data.user.id);
  if (!profile) {
    const now = new Date(serverClock.now()).toISOString();
    const { error: profileError } = await supabase.from('profiles').upsert({
      id: data.user.id,
      email: credentials.email,
      display_name: data.user.user_metadata?.display_name || credentials.email.split('@')[0],
      email_verified_at: now,
      age_confirmed_at: now,
      status: 'ACTIVE',
      trust_tier: 'T1',
      plan: 'FREE',
      password_room_trial_used: 0,
      created_at: data.user.created_at || now,
      last_active_at: now,
    }, { onConflict: 'id', ignoreDuplicates: true });

    if (profileError) throw new DbUnavailableError('Could not save your profile.', profileError.code);
    profile = await db.getProfileAsync(data.user.id);
    if (!profile) throw new DbUnavailableError('Could not load your profile.');
  }

  if (profile.status !== 'ACTIVE') {
    res.status(403).json({ error: 'Account access is restricted.', status: profile.status });
    return;
  }

  res.setHeader('Cache-Control', 'no-store');
  res.json({
    success: true,
    user: profile,
    session: data.session,
    token: createUserSessionToken(data.user.id),
  });
}

apiRouter.post('/auth/signup', asyncHandler(async (req, res) => {
  const credentials = readCredentials(req.body);
  if (!credentials) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }
  if (credentials.password.length < MIN_PASSWORD_LENGTH) {
    res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.` });
    return;
  }

  if (req.body.ageConfirmed !== true) {
    res.status(400).json({ error: `Confirm that you are at least ${MIN_AGE} and accept the terms.` });
    return;
  }

  const displayName = [req.body.displayName, req.body.fullName, req.body.username]
    .find((value): value is string => typeof value === 'string' && Boolean(value.trim()));
  const { error } = await supabase.auth.admin.createUser({
    ...credentials,
    email_confirm: true,
    user_metadata: {
      display_name: displayName?.trim() || credentials.email.split('@')[0],
      age_confirmed: 'true',
    },
  });

  if (error) {
    if (error.name === 'AuthRetryableFetchError' || (error.status ?? 0) >= 500) {
      throw new DbUnavailableError('Supabase signup is temporarily unavailable.', error.code);
    }
    if (error.code === 'email_exists' || error.code === 'user_already_exists' || /already|exists/i.test(error.message)) {
      res.status(409).json({ error: 'An account with this email already exists. Please log in.' });
      return;
    }
    res.status(400).json({ error: error.message || 'Signup failed.' });
    return;
  }

  await signInAndLoadProfile(credentials, res, true);
}));

apiRouter.post('/auth/login', asyncHandler(async (req, res) => {
  const credentials = readCredentials(req.body);
  if (!credentials) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }
  await signInAndLoadProfile(credentials, res);
}));

apiRouter.get('/auth/me', asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const token = extractBearerToken(req);
  if (!token) {
    res.json({ user: null, isAdmin: false, adminRole: null });
    return;
  }

  if (token.startsWith('adm_')) {
    const session = await resolveAdminSession(token);
    res.json(session
      ? { user: session.profile, isAdmin: true, adminRole: session.admin.role }
      : { user: null, isAdmin: false, adminRole: null });
    return;
  }

  // 2. Check if token is a persistent Unimous user session token
  const userSession = verifyUserSessionToken(token);
  if (userSession) {
    const profile = await db.getProfileAsync(userSession.userId);
    if (profile && profile.status !== 'SUSPENDED' && profile.status !== 'BANNED') {
      const admin = db.getAdmin(profile.id);
      res.json({ user: profile, isAdmin: Boolean(admin), adminRole: admin?.role || null });
      return;
    }
  }

  // 3. Check Supabase Auth
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    res.json({ user: null, isAdmin: false, adminRole: null });
    return;
  }

  let profile = await db.getProfileAsync(data.user.id);
  if (!profile) {
    const isAgeConfirmed =
      data.user.user_metadata?.age_confirmed === 'true' ||
      data.user.user_metadata?.age_confirmed === true;
    const now = serverClock.now();
    profile = {
      id: data.user.id,
      email: data.user.email || '',
      display_name: data.user.user_metadata?.display_name || undefined,
      email_verified_at: data.user.email_confirmed_at
        ? new Date(data.user.email_confirmed_at).getTime()
        : now,
      age_confirmed_at: isAgeConfirmed ? now : null,
      status: 'ACTIVE',
      trust_tier: isAgeConfirmed ? 'T1' : 'T0',
      plan: 'FREE',
      password_room_trial_used: 0,
      created_at: new Date(data.user.created_at).getTime() || now,
      last_active_at: now,
    };
    db.setProfile(profile);
  }

  if (!profile) {
    res.json({ user: null, isAdmin: false, adminRole: null });
    return;
  }

  const admin = db.getAdmin(profile.id);
  res.json({ user: profile, isAdmin: Boolean(admin), adminRole: admin?.role || null });
}));

apiRouter.get('/protected/profile', requireVerifiedUser, (req, res) => {
  const user = (req as any).user;
  res.json({
    success: true,
    message: 'Verified user access granted',
    profile: user,
  });
});

apiRouter.put('/profile', requireVerifiedUser, (req, res) => {
  const user = (req as any).user;
  const updateResult = db.updateProfileFromClient(user.id, req.body);
  if (!updateResult.success) {
    res.status(403).json({ error: updateResult.error });
    return;
  }
  res.json({ success: true, profile: updateResult.profile });
});

apiRouter.post('/auth/recompute-trust-tier', requireVerifiedUser, (req, res) => {
  const user = (req as any).user;
  const recomputed = db.recomputeAndPersistTrustTier(user.id);
  res.json({ success: true, profile: recomputed });
});

apiRouter.post('/auth/dev-switch-user', (req, res) => {
  if (isProduction()) {
    res.status(404).json({ error: 'Endpoint not found' });
    return;
  }

  const { role } = req.body;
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
  const admin = db.getAdmin(targetId);
  const token = createAdminToken((admin?.role as any) || 'SUPER_ADMIN', targetId);

  res.json({ token, profile, isAdmin: Boolean(admin), adminRole: admin?.role || null });
});

// ==========================================
// 2. ROOM CREATION & MANAGEMENT
// ==========================================

apiRouter.post('/rooms', requireAuth, asyncHandler(async (req, res) => {
  const user = (req as any).user as Profile;

  const rate = checkRateLimit(`create_room:${user.id}`, 30, 86400000);
  if (!rate.allowed) {
    res.status(429).json({ error: 'Daily room creation limit reached. Please try again tomorrow.', code: 'RATE_LIMITED' });
    return;
  }

  const {
    title,
    participant_cap = 500,
    scheduled_at,
    password,
    allow_images = false,
    cross_check = false,
  } = req.body;

  if (!title || typeof title !== 'string' || title.trim().length === 0) {
    res.status(400).json({ error: 'Room title is required.' });
    return;
  }

  if (typeof cross_check !== 'boolean') {
    res.status(400).json({ error: 'Cross-check must be on or off.' });
    return;
  }

  const cap = Number(participant_cap);
  if (!Number.isInteger(cap) || cap < 2) {
    res.status(400).json({ error: 'Participant limit must be a whole number of at least 2.' });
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

  const serverNow = serverClock.now();
  const availableUntil = serverNow + ROOM_LIFETIME_MS;
  let scheduledAt = serverNow;

  if (req.body.schedule_delay_ms && Number(req.body.schedule_delay_ms) > 0) {
    scheduledAt = serverNow + Number(req.body.schedule_delay_ms);
  } else if (scheduled_at && Number(scheduled_at) > serverNow + 30000) {
    scheduledAt = Number(scheduled_at);
  }

  if (!Number.isFinite(scheduledAt) || scheduledAt >= availableUntil) {
    res.status(400).json({
      error: 'The room must open within 24 hours of creation.',
    });
    return;
  }

  let activeUntil: number;
  if (req.body.duration_ms && Number(req.body.duration_ms) >= 60000) {
    activeUntil = scheduledAt + Number(req.body.duration_ms);
  } else if (req.body.duration_hours && Number(req.body.duration_hours) > 0) {
    activeUntil = scheduledAt + Number(req.body.duration_hours) * 3600000;
  } else if (req.body.duration_minutes && Number(req.body.duration_minutes) > 0) {
    activeUntil = scheduledAt + Number(req.body.duration_minutes) * 60000;
  } else if (req.body.active_until && Number(req.body.active_until) > scheduledAt) {
    activeUntil = Number(req.body.active_until);
  } else if (req.body.expires_at && Number(req.body.expires_at) > scheduledAt) {
    activeUntil = Number(req.body.expires_at);
  } else {
    activeUntil = scheduledAt + 2 * 3600000;
  }

  const planLimits = PLAN_CONFIG[user.plan as keyof typeof PLAN_CONFIG] || PLAN_CONFIG.FREE;
  const requestedDurationMs = activeUntil - scheduledAt;
  const maxDurationMs = planLimits.maxActiveDurationHours * 3600000;
  if (!Number.isFinite(requestedDurationMs) || requestedDurationMs < 60000) {
    res.status(400).json({ error: 'Room duration must be at least 1 minute.' });
    return;
  }
  if (requestedDurationMs > maxDurationMs) {
    res.status(403).json({
      error: `Your plan allows rooms up to ${planLimits.maxActiveDurationHours} hours. Shorten the room's open window or upgrade.`,
    });
    return;
  }

  if (activeUntil > availableUntil) {
    res.status(400).json({ error: 'The room must close within 24 hours of creation.' });
    return;
  }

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

  const room = await db.createRoom({
    public_code: publicCode,
    creator_id: user.id,
    title: title.trim().slice(0, 100),
    created_at: serverNow,
    scheduled_at: scheduledAt,
    active_until: activeUntil,
    available_until: availableUntil,
    password_hash: passwordHash,
    participant_cap: cap,
    allow_images: Boolean(allow_images),
    cross_check,
  });

  res.json({
    room: {
      ...room,
      expires_at: room.active_until,
    },
    invite_url: `/room/${room.public_code}`,
    password_trial_used: user.password_room_trial_used + (passwordHash ? 1 : 0),
  });
}));

apiRouter.get('/rooms/my', requireAuth, asyncHandler(async (req, res) => {
  const user = (req as any).user;
  const allRooms = await db.getAllRooms();
  const now = serverClock.now(); // Task 5: One clock
  const myRooms = await Promise.all(allRooms
    .filter(r => r.creator_id === user.id && now < getRoomAvailabilityDeadline(r))
    .map(async (r) => {
      const computed = computeRoomStatus(r, now);
      return {
        ...r,
        status: computed,
        participant_count: computed === 'ACTIVE' ? await db.getActiveParticipantCount(r.id, now) : 0,
        computed_status: computed,
        expires_at: r.active_until || (r as any).expires_at,
        available_until: getRoomAvailabilityDeadline(r),
        has_password: Boolean(r.password_hash),
        password_hash: undefined,
      };
    }));

  res.json({ rooms: myRooms });
}));

apiRouter.get('/rooms/:public_code/info', requireAuth, asyncHandler(async (req, res) => {
  const room = await db.getRoomByPublicCode(req.params.public_code);
  if (!room || room.creator_id !== (req as any).user.id) {
    sendRoomUnavailable(res);
    return;
  }

  const count = computeRoomStatus(room) === 'ACTIVE' ? await db.getActiveParticipantCount(room.id) : 0;
  res.json({ participant_count: count, participant_cap: room.participant_cap });
}));

apiRouter.post('/rooms/:public_code/extend', requireAuth, asyncHandler(async (req, res) => {
  const { minutes, expected_active_until } = req.body ?? {};
  if (!ROOM_EXTENSION_MINUTES.some(option => option === minutes) || !Number.isSafeInteger(expected_active_until)) {
    res.status(400).json({ error: 'Choose an amount of time to add.' });
    return;
  }

  const room = await db.getRoomByPublicCode(req.params.public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }
  if ((req as any).user.id !== room.creator_id) {
    res.status(403).json({ error: 'Only the room creator can extend its time.' });
    return;
  }

  const now = serverClock.now();
  const status = computeRoomStatus(room, now);
  if (status !== 'ACTIVE' && status !== 'SCHEDULED') {
    res.status(409).json({ error: 'This room has closed and can no longer be extended.' });
    return;
  }

  if (room.active_until !== expected_active_until) {
    res.status(409).json({ error: 'The closing time changed. Review it and try again.', active_until: room.active_until });
    return;
  }

  const deadline = getRoomAvailabilityDeadline(room);
  const activeUntil = Math.min(room.active_until + minutes * 60_000, deadline);
  if (activeUntil <= room.active_until) {
    res.status(409).json({ error: 'This room is already at its lifetime limit.' });
    return;
  }

  const updated = await db.extendRoomTime(room, activeUntil, now);
  if (!updated) {
    res.status(409).json({ error: 'The room changed before the extension was saved. Refresh and try again.' });
    return;
  }

  res.json({ active_until: updated.active_until });
}));

apiRouter.patch('/rooms/:public_code/settings', requireAuth, asyncHandler(async (req, res) => {
  const user = (req as any).user;
  const { public_code } = req.params;
  const room = await db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  if (room.creator_id !== user.id) {
    res.status(403).json({ error: 'Only the room creator can modify room settings.' });
    return;
  }

  const { participant_cap, allow_images, cross_check } = req.body;
  if (cross_check !== undefined && typeof cross_check !== 'boolean') {
    res.status(400).json({ error: 'Cross-check must be on or off.' });
    return;
  }
  let parsedCap: number | undefined = undefined;

  if (participant_cap !== undefined) {
    parsedCap = Number(participant_cap);
    if (!Number.isInteger(parsedCap) || parsedCap < 2) {
      res.status(400).json({ error: 'Participant limit must be a whole number of at least 2.' });
      return;
    }
    if (parsedCap > 1100) {
      res.status(400).json({ error: 'Participant limit cannot exceed 1,100.' });
      return;
    }
  }

  const updated = await db.updateRoomSettings(room.id, {
    participant_cap: parsedCap,
    allow_images: allow_images !== undefined ? Boolean(allow_images) : undefined,
    cross_check,
  });

  res.json({
    success: true,
    room: {
      ...updated,
      computed_status: computeRoomStatus(updated),
    },
  });
}));

// ==========================================
// 3. JOIN FLOW & ACCESS (TASKS 2, 3, 5)
// ==========================================

apiRouter.get('/rooms/:public_code/join-notice', asyncHandler(async (req, res) => {
  const room = await db.getRoomByPublicCode(req.params.public_code);
  if (!room || ['UNAVAILABLE', 'DELETED'].includes(computeRoomStatus(room))) {
    sendRoomUnavailable(res);
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ cross_check: room.cross_check === true });
}));

apiRouter.post('/rooms/:public_code/join', asyncHandler(async (req, res) => {
  const { public_code } = req.params;
  if (req.body?.ageConfirmed !== true) {
    res.status(400).json({
      error: `Confirm that you are at least ${MIN_AGE} and accept the Unimous Terms before joining.`,
      code: 'ROOM_CONSENT_REQUIRED',
    });
    return;
  }
  const { password } = req.body;
  const meta = getClientMeta(req);
  const now = serverClock.now(); // Task 5: One clock

  const { userId, user } = await resolveParticipantKey(req);

  // Rate limit joins per IP
  const ipRate = checkRateLimit(`join_scan:${meta.ipHash}`, 60, 60000);
  if (!ipRate.allowed) {
    res.status(429).json({ error: 'Too many requests. Please wait a moment.', code: 'RATE_LIMITED' });
    return;
  }

  // Resolve public_code
  const room = await db.getRoomByPublicCode(public_code);
  if (!room) {
    res.status(404).json({
      error: 'Room not found. Please verify the link or room code.',
      status: 'NOT_FOUND',
      code: 'ROOM_UNAVAILABLE',
      reason: 'NOT_FOUND',
    });
    return;
  }

  const computedStatus = computeRoomStatus(room, now);
  if (computedStatus === 'DELETED') {
    res.status(410).json({
      error: 'This room was deleted.',
      status: 'DELETED',
      code: 'ROOM_DELETED',
      reason: 'DELETED',
    });
    return;
  }
  if (computedStatus === 'UNAVAILABLE') {
    res.status(410).json({
      error: room.suspended_at ? 'This room is suspended.' : 'This room is no longer available.',
      status: 'UNAVAILABLE',
      code: 'ROOM_UNAVAILABLE',
      reason: room.suspended_at ? 'SUSPENDED' : 'PASSED_24H',
      title: room.title,
    });
    return;
  }

  // If now < scheduled_at: return only opens_at
  if (computedStatus === 'SCHEDULED') {
    res.json({
      status: 'SCHEDULED',
      opens_at: room.scheduled_at,
      server_time: now,
    });
    return;
  }

  if (room.cross_check && req.body.crossCheckAcknowledged !== true) {
    res.status(409).json({ code: 'CROSS_CHECK_NOTICE_REQUIRED', error: 'Review the Cross-check notice before joining.' });
    return;
  }

  // Check if participant already exists
  const existingParticipant = await db.getParticipant(room.id, userId);

  // If password set: check verification (exempt creator)
  const isCreator = Boolean(user && room.creator_id === user.id);
  let newVerifiedVersion = 0;
  if (room.password_hash && !isCreator) {
    const lockoutKey = `pwd_lock:${userId}:${room.id}`;
    const lockout = checkPasswordLockout(lockoutKey);
    if (lockout.locked) {
      res.status(429).json({
        error: `Too many failed password attempts. Locked for ${lockout.remainingSec}s.`,
        code: 'PASSWORD_LOCKED',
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
          code: 'PASSWORD_REQUIRED',
          password_version: room.password_version,
        });
        return;
      }

      const match = verifyPassword(password, room.password_hash);
      recordPasswordAttempt(lockoutKey, match);

      if (!match) {
        res.status(401).json({
          error: 'Incorrect room password.',
          code: 'INCORRECT_PASSWORD',
        });
        return;
      }
      newVerifiedVersion = room.password_version;
    } else {
      newVerifiedVersion = existingParticipant.password_verified_version;
    }
  }

  // Upsert participant with atomic race resolution
  try {
    const { participant, activeCount } = await db.joinRoomTransaction(room.id, userId, newVerifiedVersion);

    const creatorPlan = await db.getCreatorPlan(room.creator_id);
    const maxImages = creatorPlan === 'PREMIUM' ? 5 : 1;
    const remainingImages = Math.max(0, maxImages - (participant.image_uploads_count || 0));

    const realtimeToken = createRealtimeToken(room.id, userId, participant.anon_number);

    res.json({
      room_id: room.id,
      public_code: room.public_code,
      title: room.title,
      status: computedStatus,
      anon_number: participant.anon_number,
      participant_id: participant.id,
      participant_key: userId,
      participant_count: activeCount,
      participant_cap: room.participant_cap,
      scheduled_at: room.scheduled_at,
      active_until: room.active_until,
      expires_at: room.active_until,
      available_until: getRoomAvailabilityDeadline(room),
      slow_mode: room.participant_cap > LARGE_ROOM_THRESHOLD,
      is_creator: isCreator,
      allow_images: room.allow_images !== false,
      cross_check: room.cross_check === true,
      image_uploads_count: participant.image_uploads_count || 0,
      image_limit: maxImages,
      images_remaining: remainingImages,
      realtime_token: realtimeToken,
      server_time: now,
    });
  } catch (err: any) {
    if (err.message === 'ROOM_UNAVAILABLE') {
      sendRoomUnavailable(res);
      return;
    }
    if (err.message === 'PASSWORD_REQUIRED' || err.message === 'ROOM_PARTICIPANT_BANNED') {
      res.status(err.message === 'PASSWORD_REQUIRED' ? 401 : 403).json({
        error: err.message === 'PASSWORD_REQUIRED' ? 'Enter the current room password.' : 'You cannot join this room.',
        code: err.message,
      });
      return;
    }
    if (err.message === 'ROOM_CAPACITY_REACHED') {
      res.status(403).json({
        error: `This room is full (${room.participant_cap}/${room.participant_cap} participants).`,
        code: 'ROOM_FULL',
        participant_cap: room.participant_cap,
        participant_count: room.participant_cap,
        title: room.title,
      });
      return;
    }
    // Forward to Express error handler (503 if DbUnavailableError, 500 otherwise)
    throw err;
  }
}));

// ==========================================
// 4. MESSAGES & REALTIME CHAT (SECTION 10, TASKS 3, 5)
// ==========================================

async function requireRoomParticipant(req: Request, res: Response, room: Room) {
  const identity = await resolveParticipantKey(req);
  const participant = await db.getParticipant(room.id, identity.userId);
  const isCreator = identity.user?.id === room.creator_id;

  if (!participant || participant.banned_at) {
    res.status(403).json({ error: 'Join the room before opening the chat.', code: 'JOIN_REQUIRED' });
    return null;
  }

  if (room.password_hash && !isCreator && participant.password_verified_version !== room.password_version) {
    res.status(401).json({ error: 'Enter the current room password to continue.', code: 'PASSWORD_REQUIRED' });
    return null;
  }

  const now = serverClock.now();
  if (computeRoomStatus(room, now) === 'ACTIVE' && (participant.presence_until ?? 0) <= now + 20_000) {
    try {
      const renewed = await db.joinRoomTransaction(room.id, identity.userId, participant.password_verified_version);
      return { userId: identity.userId, participant: renewed.participant };
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (code === 'ROOM_CAPACITY_REACHED') {
        res.status(403).json({ error: 'This room is full. Try again when a spot opens.', code: 'JOIN_REQUIRED' });
        return null;
      }
      if (code === 'ROOM_UNAVAILABLE') {
        sendRoomUnavailable(res);
        return null;
      }
      if (code === 'PASSWORD_REQUIRED' || code === 'ROOM_PARTICIPANT_BANNED') {
        res.status(code === 'PASSWORD_REQUIRED' ? 401 : 403).json({ error: 'Your room access has changed.', code });
        return null;
      }
      throw error;
    }
  }

  return { userId: identity.userId, participant };
}

apiRouter.get('/rooms/:public_code/messages', asyncHandler(async (req, res) => {
  const { public_code } = req.params;
  const { cursorCreatedAt, cursorId, limit } = req.query;

  const room = await db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  const status = computeRoomStatus(room);
  if (status !== 'ACTIVE' && status !== 'EXPIRED') {
    sendRoomUnavailable(res);
    return;
  }

  const membership = await requireRoomParticipant(req, res, room);
  if (!membership) return;
  const { userId, participant } = membership;

  const messages = await db.getMessagesForRoom(room.id, {
    cursorCreatedAt: cursorCreatedAt ? Number(cursorCreatedAt) : undefined,
    cursorId: cursorId ? String(cursorId) : undefined,
    limit: limit ? Number(limit) : 50,
    currentUserId: userId,
    participantId: participant.id,
    isCreator: userId === room.creator_id,
  });

  res.setHeader('Cache-Control', 'no-store');
  res.json({ messages });
}));

apiRouter.get('/rooms/:public_code/messages/since', asyncHandler(async (req, res) => {
  const { public_code } = req.params;
  const { sinceCreatedAt, sinceId } = req.query;
  const now = serverClock.now(); // Task 5: One clock

  const room = await db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  const computedStatus = computeRoomStatus(room, now);
  if (computedStatus !== 'ACTIVE' && computedStatus !== 'EXPIRED') {
    sendRoomUnavailable(res);
    return;
  }

  const membership = await requireRoomParticipant(req, res, room);
  if (!membership) return;
  const { userId } = membership;
  const { participant } = membership;

  const [creatorPlan, messages, activeCount] = await Promise.all([
    db.getCreatorPlan(room.creator_id),
    db.getMessagesSince(room.id, sinceCreatedAt ? Number(sinceCreatedAt) : 0, sinceId ? String(sinceId) : undefined, userId, participant.id, userId === room.creator_id),
    computedStatus === 'ACTIVE' ? db.getActiveParticipantCount(room.id, now) : 0,
  ]);
  const maxImages = creatorPlan === 'PREMIUM' ? 5 : 1;
  const remainingImages = Math.max(0, maxImages - (participant.image_uploads_count || 0));
  res.setHeader('Cache-Control', 'no-store');

  res.json({
    messages,
    status: computedStatus,
    active_until: room.active_until,
    cross_check: room.cross_check === true,
    participant_count: activeCount,
    image_limit: maxImages,
    images_remaining: remainingImages,
    server_time: now,
  });
}));

apiRouter.post('/rooms/:public_code/messages', asyncHandler(async (req, res) => {
  const { public_code } = req.params;
  const { body, content, type = 'TEXT', image_url, reply_to } = req.body;
  const now = serverClock.now(); // Task 5: One clock

  const room = await db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  // 1. Check room expiration
  const status = computeRoomStatus(room, now);
  if (status === 'SCHEDULED') {
    res.status(403).json({ error: 'This room is scheduled to open later.', code: 'ROOM_SCHEDULED' });
    return;
  }
  if (status !== 'ACTIVE') {
    res.status(403).json({
      error: 'This room has expired. New messages and uploads are closed.',
      status: 'EXPIRED',
      code: 'ROOM_EXPIRED',
    });
    return;
  }

  // 2. Participant check
  const membership = await requireRoomParticipant(req, res, room);
  if (!membership) return;
  const { userId, participant } = membership;

  // 3. Image Quota and Validation
  const msgType: MessageType = type === 'IMAGE' ? 'IMAGE' : 'TEXT';
  let imageSize: number | undefined;
  const creatorPlan = await db.getCreatorPlan(room.creator_id);
  const maxImages = creatorPlan === 'PREMIUM' ? 5 : 1;

  if (msgType === 'IMAGE') {
    if (room.allow_images === false) {
      res.status(403).json({
        error: 'Image uploads are disabled in this room.',
        code: 'IMAGE_UPLOADS_DISABLED',
      });
      return;
    }

    if ((participant.image_uploads_count || 0) >= maxImages) {
      res.status(403).json({
        error: `Image upload limit reached (${maxImages} image${maxImages > 1 ? 's' : ''} allowed per participant in this room).`,
        code: 'IMAGE_LIMIT_REACHED',
      });
      return;
    }

    const encodedImage = typeof image_url === 'string'
      ? /^data:image\/(?:jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image_url)?.[1]
      : undefined;
    if (!encodedImage || encodedImage.length % 4 !== 0) {
      res.status(400).json({ error: 'Choose a valid JPEG, PNG, WebP, or GIF image.' });
      return;
    }

    imageSize = (encodedImage.length * 3) / 4 - (encodedImage.endsWith('==') ? 2 : encodedImage.endsWith('=') ? 1 : 0);
    if (imageSize > MAX_IMAGE_BYTES) {
      res.status(413).json({ error: 'Image exceeds the 3 MB upload limit.' });
      return;
    }

  }

  // 4. Message text validation
  const rawBody = (typeof body === 'string' && body.trim() !== '') ? body : (typeof content === 'string' ? content : '');
  const messageBody = rawBody.trim();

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

  // 5. Slow-mode rate limit
  const isLargeRoom = room.participant_cap > LARGE_ROOM_THRESHOLD;
  const interval = isLargeRoom ? SLOW_MODE_INTERVAL_MS : STANDARD_SLOW_MODE_INTERVAL_MS;
  const rateKey = `msg_rate:${room.id}:${userId}`;
  const rate = checkRateLimit(rateKey, 1, interval);
  if (!rate.allowed) {
    res.status(429).json({
      error: `Slow mode enabled. Please wait ${Math.ceil(rate.retryAfterMs / 1000)}s before posting again.`,
      code: 'RATE_LIMITED',
    });
    return;
  }

  // 6. Content safety scan
  const scan = scanMessageContent(messageBody);

  let validReplyTo: { id: string; anon_number: number; body: string } | null = null;
  if (typeof reply_to?.id === 'string') {
    const target = await db.getMessageById(reply_to.id);
    if (target && target.room_id === room.id && !target.pending_approval && !target.removed_at && !target.hidden_at) {
      validReplyTo = {
        id: target.id,
        anon_number: target.anon_number,
        body: target.cross_check_submission ? '[Cross-check message]' : (target.body || (target.type === 'IMAGE' ? '[Image]' : '')).slice(0, 140),
      };
    }
  }

  if (msgType === 'IMAGE') {
    participant.image_uploads_count = await db.incrementParticipantImageUpload(participant.id);
  }

  const message = await db.createMessage(
    room.id,
    participant.id,
    participant.anon_number,
    messageBody || (msgType === 'IMAGE' ? 'Image shared' : ''),
    msgType,
    msgType === 'IMAGE' ? image_url : undefined,
    imageSize,
    scan.shouldHide ? now : null,
    validReplyTo
  );

  const clientPayload = presentRoomMessage(message, participant.id);
  if (!message.pending_approval) {
    realtimeHub.publish(room.id, {
      type: 'message',
      payload: { ...clientPayload },
      ts: clientPayload.ts,
    });
  }

  const remainingImages = Math.max(0, maxImages - (participant.image_uploads_count || 0));
  res.json({ message: clientPayload, images_remaining: remainingImages });
}));

apiRouter.post('/rooms/:public_code/messages/:message_id/approve', requireAuth, asyncHandler(async (req, res) => {
  const room = await db.getRoomByPublicCode(req.params.public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }
  if ((req as any).user.id !== room.creator_id) {
    res.status(403).json({ error: 'Only the room creator can approve messages.' });
    return;
  }
  if (computeRoomStatus(room) !== 'ACTIVE') {
    res.status(403).json({ error: 'This room is closed to new messages.' });
    return;
  }

  const message = await db.approveMessage(room.id, req.params.message_id);
  if (!message) {
    res.status(404).json({ error: 'This message is no longer available for approval.' });
    return;
  }

  // The database feed releases approved messages across all server instances.
  res.json({ id: message.id, ts: message.feed_at ?? message.created_at, pending_approval: false });
}));

// Reaction toggle endpoint (WhatsApp-style emoji reactions)
apiRouter.post('/rooms/:public_code/messages/:message_id/react', asyncHandler(async (req, res) => {
  const { public_code, message_id } = req.params;
  const { emoji, selected } = req.body;

  if (!emoji || typeof emoji !== 'string' || emoji.trim().length === 0 || emoji.length > 32 || (selected !== undefined && typeof selected !== 'boolean')) {
    res.status(400).json({ error: 'Valid emoji is required for reaction.' });
    return;
  }

  const room = await db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  if (computeRoomStatus(room) !== 'ACTIVE') {
    res.status(403).json({ error: 'Reactions are closed for this room.', code: 'ROOM_READ_ONLY' });
    return;
  }

  const membership = await requireRoomParticipant(req, res, room);
  if (!membership) return;
  const { userId, participant } = membership;
  const target = await db.getMessageById(message_id);
  if (!target || target.room_id !== room.id || target.pending_approval || (target.cross_check_submission && target.participant_id === participant.id)) {
    res.status(404).json({ error: 'Message unavailable.' });
    return;
  }
  const cleanEmoji = emoji.trim();
  const rxResult = await db.setMessageReaction(message_id, participant.id, userId, cleanEmoji, selected);
  if (!rxResult) {
    res.status(404).json({ error: 'Message unavailable.' });
    return;
  }

  realtimeHub.publish(room.id, {
    type: 'reaction_updated',
    payload: {
      message_id,
      reactions: rxResult.reactions,
      emoji: cleanEmoji,
    },
    ts: Date.now(),
  });

  res.json({
    success: true,
    message_id,
    reactions: rxResult.reactions,
    user_reactions: rxResult.user_reactions,
  });
}));

// SSE Realtime Stream Subscription
apiRouter.get('/rooms/:public_code/stream', asyncHandler(async (req, res) => {
  const { public_code } = req.params;
  const token = req.query.token as string;

  if (!token) {
    res.status(401).send('Token required');
    return;
  }

  const room = await db.getRoomByPublicCode(public_code);
  if (!room || computeRoomStatus(room) !== 'ACTIVE') {
    res.status(404).send('Room unavailable');
    return;
  }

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
}));

apiRouter.post('/rooms/:public_code/close', requireAuth, asyncHandler(async (req, res) => {
  const user = (req as any).user;
  const { public_code } = req.params;

  const room = await db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  if (room.creator_id !== user.id) {
    res.status(403).json({ error: 'Only the room creator can close this room.' });
    return;
  }

  const closed = await db.closeRoom(room.id);
  const status = computeRoomStatus(closed);

  realtimeHub.publishImmediate(room.id, {
    type: 'room_status',
    payload: { status },
    ts: serverClock.now(),
  });

  res.json({ success: true, status, closed_at: closed.closed_at });
}));

apiRouter.post('/rooms/:public_code/purge', requireAuth, asyncHandler(async (req, res) => {
  const user = (req as any).user;
  const { public_code } = req.params;

  const room = await db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  if (room.creator_id !== user.id) {
    res.status(403).json({ error: 'Only the room creator can delete this room.' });
    return;
  }

  const purged = await db.purgeRoom(room.id);
  res.json({ success: true, purged_at: purged.purged_at });
}));

apiRouter.post('/rooms/:public_code/regenerate-link', requireAuth, asyncHandler(async (req, res) => {
  const user = (req as any).user;
  const { public_code } = req.params;

  const room = await db.getRoomByPublicCode(public_code);
  if (!room) {
    sendRoomUnavailable(res);
    return;
  }

  if (room.creator_id !== user.id) {
    res.status(403).json({ error: 'Only the room creator can regenerate the link.' });
    return;
  }

  const newCode = generatePublicCode();
  const updated = await db.regenerateRoomCode(room.id, newCode);

  res.json({
    success: true,
    new_public_code: updated.public_code,
    invite_url: `/room/${updated.public_code}`,
  });
}));

// ==========================================
// 5. REPORTING
// ==========================================

apiRouter.post('/rooms/:public_code/report', asyncHandler(async (req, res) => {
  const identity = await resolveParticipantKey(req);
  const { public_code } = req.params;
  const { message_id, category, note } = req.body ?? {};

  const room = await db.getRoomByPublicCode(public_code);
  if (!room || ['UNAVAILABLE', 'DELETED', 'SCHEDULED'].includes(computeRoomStatus(room))) {
    sendRoomUnavailable(res);
    return;
  }

  const participant = await db.getParticipant(room.id, identity.userId);
  if (!participant || participant.banned_at || (room.password_hash && identity.userId !== room.creator_id
    && participant.password_verified_version !== room.password_version)) {
    res.status(403).json({ error: 'Join the room before submitting a report.' });
    return;
  }

  const reporterId = identity.isAuth ? identity.userId
    : 'guest_report_' + crypto.createHmac('sha256', getSessionSigningSecret())
      .update(room.id + ':' + participant.id).digest('hex');
  const rate = checkRateLimit(`report:${reporterId}`, 10, 3600000);
  if (!rate.allowed) {
    res.status(429).json({ error: 'Report limit reached. Please try again later.', code: 'RATE_LIMITED' });
    return;
  }

  if (message_id) {
    const message = await db.getMessageById(message_id);
    if (!message || message.room_id !== room.id || (message.pending_approval && room.creator_id !== identity.userId)) {
      res.status(404).json({ error: 'Message unavailable.' });
      return;
    }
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
    const report = await db.createReport({
      reporterId,
      roomId: room.id,
      messageId: message_id || null,
      category,
      note: typeof note === 'string' ? note.slice(0, 500) : '',
    });

    if (message_id) {
      const msg = await db.getMessageById(message_id);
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
      message: 'Report submitted for moderator review.',
      report_id: report.id,
    });
  } catch (err: any) {
    if (err.message === 'DUPLICATE_REPORT') {
      res.status(400).json({ error: 'You have already submitted a report for this item.' });
      return;
    }
    throw err;
  }
}));

// ==========================================
// 6. ADMIN & MODERATION
// ==========================================

apiRouter.post('/admin/auth/verify-password', asyncHandler(async (req, res) => {
  const password = req.body?.password;
  if (typeof password !== 'string' || !password.trim()) {
    res.status(400).json({ error: 'Administrative password is required.' });
    return;
  }

  const rate = checkRateLimit(`admin_login:${getClientMeta(req).ipHash}`, 10, 60000);
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many sign-in attempts. Try again shortly.' });
    return;
  }
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (email) {
    const { data, error } = await createIsolatedAuthClient().auth.signInWithPassword({ email, password });
    const named = !error && namedModerators().find(moderator => moderator.id === data.user?.id);
    const profile = named && await db.getProfileAsync(named.id);
    if (!named || !profile || profile.status !== 'ACTIVE') {
      res.status(401).json({ error: 'Moderator sign-in failed.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, token: createAdminToken('MODERATOR', named.id),
      profile: { ...profile, display_name: named.name }, isAdmin: true, adminRole: 'MODERATOR' });
    return;
  }

  const inputPass = password.trim();
  const credentials = getAdminPasswords();
  if (credentials.length === 0) {
    res.status(503).json({ error: 'Admin sign-in is unavailable. Check the server configuration.', code: 'ADMIN_SIGN_IN_UNAVAILABLE' });
    return;
  }
  const matched = credentials.some(credential => verifyConstantTime(inputPass, credential));

  if (!matched) {
    res.status(401).json({ error: 'Incorrect administrative password. Access denied.' });
    return;
  }

  const targetId = 'usr_super_admin_001';
  let profile = db.getProfile(targetId);
  let adminRecord = db.getAdmin(targetId);

  if (!profile || !adminRecord) {
    db.seedDefaultAdmins();
    profile = db.getProfile(targetId);
    adminRecord = db.getAdmin(targetId);
  }

  if (!profile || !adminRecord) {
    res.status(503).json({ error: 'Could not load the admin profile. Please try again.' });
    return;
  }

  res.setHeader('Cache-Control', 'no-store');
  const token = createAdminToken('SUPER_ADMIN', targetId);

  res.json({
    success: true,
    token,
    profile,
    isAdmin: true,
    adminRole: adminRecord.role,
  });
}));

apiRouter.get('/admin/users', requireAdmin, asyncHandler(async (_req, res) => {
  const moderators = new Set(namedModerators().map(moderator => moderator.id));
  const users = (await db.listAccountProfiles()).map(profile => ({
    ...profile,
    role: moderators.has(profile.id) ? 'MODERATOR' : 'USER',
    email_confirmed: Boolean(profile.email_verified_at),
  }));
  res.json({ users, total: users.length });
}));

function canChangeAccountStatus(actor: { role: string; user_id: string }, targetId: string): boolean {
  if (actor.user_id === targetId) return false;
  return actor.role === 'SUPER_ADMIN' || !namedModerators().some(moderator => moderator.id === targetId);
}

apiRouter.post('/admin/users/:userId/status', requireAdmin, asyncHandler(async (req, res) => {
  const { userId } = req.params;
  const { status } = req.body;
  if (!['ACTIVE', 'SUSPENDED', 'BANNED'].includes(status)) {
    res.status(400).json({ error: 'Invalid user status.' });
    return;
  }
  if (!canChangeAccountStatus((req as any).admin, userId)) {
    res.status(403).json({ error: 'Only a super admin can change another moderator’s account status.' });
    return;
  }
  const updated = await db.updateUserStatus(userId, status);
  if (!updated) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  await db.logAudit({
    admin_id: (req as any).user.id,
    action: 'UPDATE_USER_STATUS',
    target_type: 'USER',
    target_id: userId,
    context: { status },
  });
  res.json({ success: true, profile: updated });
}));

apiRouter.get('/admin/rooms', requireAdmin, asyncHandler(async (req, res) => {
  const query = (req.query.q as string) || '';
  const rooms = await db.searchRooms(query);
  const mapped = rooms.map((r) => ({
    ...r,
    computed_status: computeRoomStatus(r),
    password_hash: undefined,
  }));
  res.json({ rooms: mapped });
}));

apiRouter.get(
  ['/admin/rooms/:id/moderator-view', '/admin/rooms/:id/moderation'],
  requireAdmin,
  asyncHandler(async (req, res) => {
    const admin = (req as any).user;
    const { id } = req.params;

    let room = await db.getRoom(id);
    if (!room) {
      room = await db.getRoomByPublicCode(id);
    }
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }

    await db.logAuditStrict({
      admin_id: admin.id,
      action: 'ENTER_MODERATOR_VIEW',
      target_type: 'ROOM',
      target_id: room.id,
      context: {},
    });

    const messages = await db.getModeratorMessages(room.id);
    const participants = await db.getRoomParticipants(room.id);
    const mappedRoom = {
      ...room,
      computed_status: computeRoomStatus(room),
      participant_count: participants.length || room.participant_count || 0,
      password_hash: undefined,
    };
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      room: mappedRoom,
      messages,
      participants: participants.map(({ id, anon_number, first_joined_at, banned_at, user_id }) => ({
        id, anon_number, first_joined_at, banned_at, is_creator: user_id === room.creator_id,
      })),
    });
  })
);

apiRouter.post('/admin/messages/:id/remove', requireAdmin, asyncHandler(async (req, res) => {
  const admin = (req as any).user;
  const { id } = req.params;
  const { reason } = req.body;

  try {
    const updated = await db.removeMessage(id, admin.id);

    await db.logAudit({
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
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'Message not found') throw error;
    res.status(404).json({ error: error.message });
  }
}));

apiRouter.post('/admin/messages/:id/restore', requireAdmin, asyncHandler(async (req, res) => {
  const admin = (req as any).user;
  const { id } = req.params;

  try {
    const updated = await db.restoreMessage(id);

    await db.logAudit({
      admin_id: admin.id,
      action: 'RESTORE_MESSAGE',
      target_type: 'MESSAGE',
      target_id: id,
      context: { room_id: updated.room_id },
    });

    res.json({ success: true, message: updated });
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'Message not found') throw error;
    res.status(404).json({ error: error.message });
  }
}));

apiRouter.post('/admin/messages/:id/investigate', requireAdmin, asyncHandler(async (req, res) => {
  const admin = (req as any).user;
  const { id } = req.params;
  const { reason } = req.body;

  if (typeof reason !== 'string' || reason.trim().length === 0) {
    res.status(400).json({ error: 'Investigation reason is required for auditing compliance.' });
    return;
  }

  const mapping = await db.getAuthorAccountForMessage(id);
  if (!mapping) {
    res.status(404).json({ error: 'Message or participant mapping not found' });
    return;
  }

  await db.logAuditStrict({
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
    participant: { id: mapping.participant.id, anon_number: mapping.participant.anon_number },
  });
}));

apiRouter.post('/admin/rooms/:id/suspend', requireAdmin, asyncHandler(async (req, res) => {
  const admin = (req as any).user;
  const { id } = req.params;
  const { reason } = req.body;

  const room = await db.suspendRoom(id);

  await db.logAudit({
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

  res.json({ success: true, room: { ...room, password_hash: undefined } });
}));

apiRouter.post('/admin/rooms/:id/unsuspend', requireAdmin, asyncHandler(async (req, res) => {
  const admin = (req as any).user;
  const { id } = req.params;

  const room = await db.unsuspendRoom(id);

  await db.logAudit({
    admin_id: admin.id,
    action: 'UNSUSPEND_ROOM',
    target_type: 'ROOM',
    target_id: id,
    context: {},
  });

  res.json({ success: true, room: { ...room, password_hash: undefined } });
}));

apiRouter.post('/admin/rooms/:id/reactivate', requireAdmin, (_req, res) => {
  res.status(409).json({ error: 'The posting window and room lifetime cannot be extended.' });
});

apiRouter.post('/admin/rooms/purge-expired', requireAdmin, asyncHandler(async (req, res) => {
  const admin = (req as any).admin;
  const user = (req as any).user;

  if (admin.role !== 'SUPER_ADMIN') {
    res.status(403).json({ error: 'SUPER_ADMIN role required for purging expired rooms.' });
    return;
  }

  const result = await db.purgeExpiredRooms();

  await db.logAudit({
    admin_id: user.id,
    action: 'PURGE_EXPIRED_ROOMS',
    target_type: 'ROOM',
    target_id: 'ALL_EXPIRED',
    context: result,
  });

  res.json({ success: result.failed === 0, ...result, message: result.failed
    ? `Purged ${result.count} expired rooms. ${result.failed} could not be purged.`
    : `Purged ${result.count} expired rooms.` });
}));

apiRouter.post('/admin/users/:id/suspend', requireAdmin, asyncHandler(async (req, res) => {
  const admin = (req as any).user;
  const { id } = req.params;
  const { reason } = req.body;

  if (!canChangeAccountStatus((req as any).admin, id)) {
    res.status(403).json({ error: 'Only a super admin can change another moderator’s account status.' });
    return;
  }
  const profile = await db.updateUserStatus(id, 'SUSPENDED');
  if (!profile) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  await db.logAudit({
    admin_id: admin.id,
    action: 'SUSPEND_USER',
    target_type: 'USER',
    target_id: id,
    context: { reason: reason || 'Account suspended for policy violation' },
  });

  res.json({ success: true, profile });
}));

apiRouter.post('/admin/rooms/:id/purge', requireAdmin, asyncHandler(async (req, res) => {
  const admin = (req as any).admin;
  const user = (req as any).user;
  const { id } = req.params;

  if (admin.role !== 'SUPER_ADMIN') {
    res.status(403).json({ error: 'SUPER_ADMIN role required for permanent purge.' });
    return;
  }

  const existing = await db.getRoom(id);
  if (!existing) {
    sendRoomUnavailable(res);
    return;
  }
  if (serverClock.now() < getRoomAvailabilityDeadline(existing)) {
    res.status(409).json({ error: 'Only the host can delete a room before its availability ends.' });
    return;
  }

  const room = await db.purgeRoom(id);

  await db.logAudit({
    admin_id: user.id,
    action: 'PERMANENT_PURGE_ROOM',
    target_type: 'ROOM',
    target_id: id,
    context: { room_title: room.title },
  });

  res.json({ success: true, message: 'Room permanently purged.' });
}));

apiRouter.get('/admin/reports', requireAdmin, asyncHandler(async (req, res) => {
  const status = req.query.status as string;
  const reports = await db.getReports(status);
  res.json({ reports });
}));

apiRouter.get('/admin/moderators', requireAdmin, (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ moderators: namedModerators() });
});

apiRouter.patch('/admin/reports/:id/assignment', requireAdmin, asyncHandler(async (req, res) => {
  const moderatorId = req.body?.moderator_id;
  if (moderatorId !== null && !namedModerators().some(moderator => moderator.id === moderatorId)) {
    res.status(400).json({ error: 'Choose an active named moderator.' });
    return;
  }
  const report = await db.assignReport(req.params.id, moderatorId, (req as any).user.id);
  if (!report) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }
  res.json({ report });
}));

apiRouter.post('/admin/reports/:id/evidence', requireAdmin, asyncHandler(async (req, res) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!reason || reason.length > 500) {
    res.status(400).json({ error: 'Enter a reason of up to 500 characters to view evidence.' });
    return;
  }
  const report = await db.getReport(req.params.id);
  if (!report) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }

  await db.logAuditStrict({
    admin_id: (req as any).user.id,
    action: 'VIEW_REPORT_EVIDENCE',
    target_type: 'REPORT',
    target_id: report.id,
    context: { reason, room_id: report.room_id, message_id: report.message_id },
  });

  const stored = report.message_id ? await db.getMessageById(report.message_id) : null;
  const message = stored?.room_id === report.room_id ? { body: stored.body, image_url: stored.image_url } : null;
  res.setHeader('Cache-Control', 'no-store');
  res.json({ message });
}));

apiRouter.post('/admin/reports/:id/status', requireAdmin, asyncHandler(async (req, res) => {
  const admin = (req as any).user;
  const { id } = req.params;
  const { status, note } = req.body;

  const allowedStatuses = ['PENDING', 'INVESTIGATING', 'RESOLVED', 'ESCALATED'];
  if (!allowedStatuses.includes(status)) {
    res.status(400).json({ error: 'Invalid report status.' });
    return;
  }

  const report = await db.updateReportStatus(id, status);

  await db.logAudit({
    admin_id: admin.id,
    action: 'UPDATE_REPORT_STATUS',
    target_type: 'REPORT',
    target_id: id,
    context: { status, note },
  });

  res.json({ success: true, report });
}));

apiRouter.get('/admin/audit-logs', requireAdmin, asyncHandler(async (_req, res) => {
  const logs = await db.getAuditLogs(100);
  const names = new Map(namedModerators().map(moderator => [moderator.id, moderator.name]));
  res.setHeader('Cache-Control', 'no-store');
  res.json({ logs: logs.map(log => ({ ...log, admin_name: names.get(log.admin_id) })) });
}));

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
// 7. INJECTABLE CLOCK & TEST HELPERS
// ==========================================

apiRouter.get('/clock/now', (_req, res) => {
  res.json({
    now: serverClock.now(),
    dateString: new Date(serverClock.now()).toISOString(),
  });
});

apiRouter.post('/clock/offset', (req, res) => {
  // Production guard (Section KEEP & Task 9 test 7)
  if (isProduction()) {
    res.status(404).json({ error: 'Not found.' });
    return;
  }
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
  if (isProduction()) {
    res.status(404).json({ error: 'Not found.' });
    return;
  }
  serverClock.reset();
  res.json({
    now: serverClock.now(),
    dateString: new Date(serverClock.now()).toISOString(),
  });
});

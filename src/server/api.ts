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
import crypto from 'crypto';
import {
  extractBearerToken,
  createAdminToken,
  verifyAdminToken,
  requireAuth,
  requireVerifiedUser,
  requireAuthenticatedUser,
  optionalAuth,
  mapSupabaseProfile,
} from './auth-middleware';
import { realtimeHub } from './realtime';
import { ReportCategory, MessageType, Profile } from '../types/unimous';
import { scanMessageContent } from './moderation';
import { supabase } from './supabase';

export const apiRouter = Router();

const IS_PRODUCTION = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';

// Strict admin password loader: min 12 chars, env-only in production
function getAdminPassword(): string | null {
  const pass = process.env.ADMIN_PASSWORD;
  if (IS_PRODUCTION) {
    if (!pass || pass.length < 12) {
      return null;
    }
    return pass;
  }
  return pass && pass.length >= 12 ? pass : 'DevAdminPass1234!';
}

// Constant-time password comparison to prevent timing side-channel attacks
function verifyConstantTime(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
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

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const expectedPassword = getAdminPassword();
  const headerPassword = req.headers['x-admin-password'];

  // 1. Direct admin password header check
  if (headerPassword && typeof headerPassword === 'string' && expectedPassword) {
    if (verifyConstantTime(headerPassword.trim(), expectedPassword)) {
      const superAdminProfile = db.getProfile('usr_super_admin_001');
      const adminRecord = db.getAdmin('usr_super_admin_001');
      if (superAdminProfile && adminRecord) {
        (req as any).user = superAdminProfile;
        (req as any).admin = adminRecord;
        return next();
      }
    }
  }

  // 2. Bearer token check (stateless admin token or admin profile)
  const token = extractBearerToken(req);
  if (token) {
    const adminSession = verifyAdminToken(token);
    if (adminSession) {
      const profile = db.getProfile(adminSession.userId);
      const admin = db.getAdmin(adminSession.userId);
      if (profile && admin) {
        (req as any).user = profile;
        (req as any).admin = admin;
        return next();
      }
    }
  }

  res.status(401).json({ error: 'Administrative authentication required' });
}

// Standard generic room unavailable response (Section 1 & 7)
function sendRoomUnavailable(res: Response) {
  res.status(404).json({ error: 'Room unavailable.', status: 'UNAVAILABLE' });
}

// ==========================================
// 1. AUTHENTICATION & PROFILES
// ==========================================

/**
 * Robust Signup Endpoint with Supabase auto-confirmation
 */
apiRouter.post('/auth/signup', async (req, res) => {
  try {
    const { email, password, displayName, fullName, username, ageConfirmed } = req.body;
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.` });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const finalDisplayName = displayName || fullName || username || cleanEmail.split('@')[0];

    // 1. Create user in Supabase with email_confirm: true via Service Role
    let userId: string | null = null;

    const { data: createData, error: createError } = await supabase.auth.admin.createUser({
      email: cleanEmail,
      password: password,
      email_confirm: true,
      user_metadata: {
        display_name: finalDisplayName,
        age_confirmed: 'true',
      },
    });

    if (createError) {
      if (createError.message?.toLowerCase().includes('already') || createError.message?.toLowerCase().includes('exists')) {
        const { data: listData } = await supabase.auth.admin.listUsers();
        const existing = listData?.users?.find((u) => u.email?.toLowerCase() === cleanEmail);
        if (existing) {
          userId = existing.id;
          await supabase.auth.admin.updateUserById(existing.id, {
            password,
            email_confirm: true,
            user_metadata: {
              ...existing.user_metadata,
              display_name: finalDisplayName || existing.user_metadata?.display_name,
              age_confirmed: 'true',
            },
          });
        } else {
          res.status(400).json({ error: createError.message });
          return;
        }
      } else {
        res.status(400).json({ error: createError.message || 'Signup failed.' });
        return;
      }
    } else {
      userId = createData.user?.id || null;
    }

    // 2. Generate session token
    const { data: signData } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password: password,
    });

    const now = Date.now();
    const finalUserId = userId || signData?.user?.id || `usr_${crypto.randomUUID()}`;

    const profile: Profile = {
      id: finalUserId,
      email: cleanEmail,
      display_name: finalDisplayName,
      email_verified_at: now,
      age_confirmed_at: now,
      status: 'ACTIVE',
      trust_tier: 'T1',
      plan: 'FREE',
      password_room_trial_used: 0,
      created_at: now,
      last_active_at: now,
    };

    db.setProfile(profile);

    try {
      await supabase.from('profiles').upsert({
        id: finalUserId,
        email: cleanEmail,
        display_name: finalDisplayName,
        email_verified_at: new Date(now).toISOString(),
        age_confirmed_at: new Date(now).toISOString(),
        status: 'ACTIVE',
        trust_tier: 'T1',
        plan: 'FREE',
        password_room_trial_used: 0,
        created_at: new Date(now).toISOString(),
        last_active_at: new Date(now).toISOString(),
      });
    } catch {
      // ignore
    }

    res.json({
      success: true,
      user: profile,
      session: signData?.session || null,
      token: signData?.session?.access_token || '',
    });
  } catch (err: any) {
    console.error('[auth/signup] Error:', err);
    res.status(500).json({ error: err.message || 'Signup failed. Please try again.' });
  }
});

/**
 * Robust Login Endpoint with Supabase auto-confirmation fallback
 */
apiRouter.post('/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();

    // 1. Attempt login
    let { data: signData, error: signError } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password: password,
    });

    // If unconfirmed in Supabase, auto-confirm via service role and retry immediately
    if (
      signError &&
      (signError.message?.toLowerCase().includes('confirm') ||
        signError.message?.toLowerCase().includes('not confirmed'))
    ) {
      const { data: listData } = await supabase.auth.admin.listUsers();
      const existing = listData?.users?.find((u) => u.email?.toLowerCase() === cleanEmail);
      if (existing) {
        await supabase.auth.admin.updateUserById(existing.id, { email_confirm: true });
        const retry = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: password,
        });
        signData = retry.data;
        signError = retry.error;
      }
    }

    if (signError || !signData?.user) {
      res.status(401).json({ error: 'Incorrect email or password.' });
      return;
    }

    const userId = signData.user.id;
    let profile = db.getProfile(userId);
    if (!profile) {
      const { data: profileRow } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (profileRow) {
        profile = mapSupabaseProfile(profileRow);
      } else {
        const now = Date.now();
        profile = {
          id: userId,
          email: cleanEmail,
          display_name: signData.user.user_metadata?.display_name || undefined,
          email_verified_at: now,
          age_confirmed_at: now,
          status: 'ACTIVE',
          trust_tier: 'T1',
          plan: 'FREE',
          password_room_trial_used: 0,
          created_at: new Date(signData.user.created_at).getTime() || now,
          last_active_at: now,
        };
      }
      db.setProfile(profile);
    }

    res.json({
      success: true,
      user: profile,
      session: signData.session,
      token: signData.session?.access_token || '',
    });
  } catch (err: any) {
    console.error('[auth/login] Error:', err);
    res.status(500).json({ error: 'Incorrect email or password.' });
  }
});

/**
 * Current user session info
 */
apiRouter.get('/auth/me', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      res.json({ user: null, isAdmin: false, adminRole: null });
      return;
    }

    // 1. Check if token is an admin HMAC token
    const adminSession = verifyAdminToken(token);
    if (adminSession) {
      const adminProfile = db.getProfile(adminSession.userId);
      const adminRecord = db.getAdmin(adminSession.userId);
      if (adminProfile && adminRecord) {
        res.json({ user: adminProfile, isAdmin: true, adminRole: adminRecord.role });
        return;
      }
    }

    // 2. Check Supabase Auth
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      res.json({ user: null, isAdmin: false, adminRole: null });
      return;
    }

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
      res.json({ user: null, isAdmin: false, adminRole: null });
      return;
    }

    const admin = db.getAdmin(profile.id);
    res.json({ user: profile, isAdmin: Boolean(admin), adminRole: admin?.role || null });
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
  if (IS_PRODUCTION) {
    res.status(404).json({ error: 'Endpoint not found' });
    return;
  }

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
  const admin = db.getAdmin(targetId);
  const token = createAdminToken((admin?.role as any) || 'SUPER_ADMIN', targetId);

  res.json({ token, profile, isAdmin: Boolean(admin), adminRole: admin?.role || null });
});

// ==========================================
// 2. ROOM CREATION & MANAGEMENT
// ==========================================

apiRouter.post('/rooms', async (req, res) => {
  const token = extractBearerToken(req);
  const meta = getClientMeta(req);
  let user: Profile | null = null;

  if (token) {
    const adminSession = verifyAdminToken(token);
    if (adminSession) {
      user = db.getProfile(adminSession.userId);
    } else {
      try {
        const { data } = await supabase.auth.getUser(token);
        if (data?.user) {
          user = db.getProfile(data.user.id);
          if (!user) {
            const { data: profileRow } = await supabase
              .from('profiles')
              .select('*')
              .eq('id', data.user.id)
              .maybeSingle();

            if (profileRow) {
              user = mapSupabaseProfile(profileRow);
              db.setProfile(user);
            } else {
              const isAgeConfirmed =
                data.user.user_metadata?.age_confirmed === 'true' ||
                data.user.user_metadata?.age_confirmed === true;
              user = {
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
              db.setProfile(user);
            }
          }
        }
      } catch {
        // Continue to guest fallback
      }
    }
  }

  // If unauthenticated / guest, assign or create guest profile in database for persistence & admin view
  if (!user) {
    const guestId = `usr_guest_${meta.ipHash.slice(0, 10)}`;
    let guestProfile = db.getProfile(guestId);
    if (!guestProfile) {
      guestProfile = {
        id: guestId,
        email: `guest_${meta.ipHash.slice(0, 8)}@unimous.local`,
        display_name: 'Guest Host',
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
    user = guestProfile;
  }

  // Rate limit room creation: max 30 per day per account/IP
  const rate = checkRateLimit(`create_room:${user.id}`, 30, 86400000);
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
  let scheduledAt = scheduled_at ? Number(scheduled_at) : now;
  if (scheduledAt < now) {
    scheduledAt = now;
  }
  let activeUntil = active_until ? Number(active_until) : scheduledAt + 6 * 3600000;
  if (activeUntil <= now || activeUntil <= scheduledAt) {
    activeUntil = Math.max(now, scheduledAt) + 6 * 3600000;
  }
  let availableUntil = available_until ? Number(available_until) : activeUntil + 24 * 3600000;
  if (availableUntil <= activeUntil) {
    availableUntil = activeUntil + 24 * 3600000;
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

apiRouter.post('/rooms/:public_code/join', optionalAuth, (req, res) => {
  const user = (req as any).user;
  const { public_code } = req.params;
  const { password } = req.body;
  const meta = getClientMeta(req);
  const now = serverClock.now();

  // Rate limit joins per IP (anti-scanning: Section 7 & 13)
  const ipRate = checkRateLimit(`join_scan:${meta.ipHash}`, 60, 60000);
  if (!ipRate.allowed) {
    res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
    return;
  }

  // Resolve public_code; now < available_until; not suspended. Otherwise generic unavailable.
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

  // If now < scheduled_at: return only opens_at (no title, no content)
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

  // If password set: check verification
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

  // Upsert participant (row lock on room capacity)
  try {
    const { participant } = db.joinRoomTransaction(room.id, user.id, newVerifiedVersion);

    // Return shaped payload: never account IDs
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
apiRouter.get('/rooms/:public_code/messages', optionalAuth, (req, res) => {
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
apiRouter.get('/rooms/:public_code/messages/since', optionalAuth, (req, res) => {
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
apiRouter.post('/rooms/:public_code/messages', optionalAuth, (req, res) => {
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

  const expectedPassword = getAdminPassword();
  if (!expectedPassword) {
    res.status(500).json({ error: 'Administrative password is not configured on the server.' });
    return;
  }

  if (!verifyConstantTime(password.trim(), expectedPassword)) {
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

  // Create a stateless HMAC-signed token for the super admin
  const token = createAdminToken('SUPER_ADMIN', superAdminId);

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

import crypto from 'crypto';
import {
  Profile,
  Room,
  RoomParticipant,
  Message,
  MessageType,
  Report,
  Admin,
  AuditLog,
  SecurityEvent,
  ClientMessage,
  ReportCategory,
  AIModerationAlert,
} from '../types/unimous';
import { serverClock } from './clock';
import { computeTrustTier, AUTO_HIDE_REPORT_THRESHOLD } from '../shared/entitlements';
import { hashPassword, verifyPassword } from './security';

interface AuthUserRecord {
  id: string;
  email: string;
  password_hash: string;
  email_confirmed_at: number | null;
  raw_user_meta_data?: Record<string, any>;
}

/**
 * In-memory relational database engine with real table constraints,
 * row locks, append-only logs, and atomic transactional behaviors.
 */
class Database {
  private authUsers = new Map<string, AuthUserRecord>(); // Simulated auth.users table
  private profiles = new Map<string, Profile>();
  private rooms = new Map<string, Room>(); // key: id
  private roomCodeIndex = new Map<string, string>(); // public_code -> room_id
  private roomParticipants = new Map<string, RoomParticipant>(); // key: id
  private roomUserParticipantIndex = new Map<string, string>(); // `${room_id}:${user_id}` -> participant_id
  private roomAnonNumberIndex = new Map<string, string>(); // `${room_id}:${anon_number}` -> participant_id
  private messages = new Map<string, Message>(); // key: id
  private reports = new Map<string, Report>(); // key: id
  private reporterReportIndex = new Set<string>(); // `${reporter_id}:${room_id}:${message_id || 'ROOM'}`
  private admins = new Map<string, Admin>(); // key: user_id
  private auditLogs: AuditLog[] = []; // Append-only array
  private securityEvents: SecurityEvent[] = [];
  private aiAlerts = new Map<string, AIModerationAlert>();

  constructor() {
    this.seedDefaultAdmins();
  }

  private seedDefaultAdmins() {
    // Seed default moderator and super admin accounts for initial setup
    const superAdminId = 'usr_super_admin_001';
    const modAdminId = 'usr_mod_admin_002';

    const defaultAdminHash = hashPassword('AdminPass1234!');
    const defaultModHash = hashPassword('ModPass1234!');

    this.authUsers.set(superAdminId, {
      id: superAdminId,
      email: 'admin@unimous.app',
      password_hash: defaultAdminHash,
      email_confirmed_at: Date.now() - 30 * 86400000,
    });

    this.profiles.set(superAdminId, {
      id: superAdminId,
      email: 'admin@unimous.app',
      email_verified_at: Date.now() - 30 * 86400000,
      age_confirmed_at: Date.now() - 30 * 86400000,
      status: 'ACTIVE',
      trust_tier: 'PREMIUM',
      plan: 'PREMIUM',
      password_room_trial_used: 0,
      created_at: Date.now() - 30 * 86400000,
      last_active_at: Date.now(),
      device_hash: 'seed_device_admin',
      signup_ip_hash: 'seed_ip_admin',
    });

    this.admins.set(superAdminId, {
      user_id: superAdminId,
      role: 'SUPER_ADMIN',
      mfa_enrolled: true,
    });

    this.authUsers.set(modAdminId, {
      id: modAdminId,
      email: 'moderator@unimous.app',
      password_hash: defaultModHash,
      email_confirmed_at: Date.now() - 10 * 86400000,
    });

    this.profiles.set(modAdminId, {
      id: modAdminId,
      email: 'moderator@unimous.app',
      email_verified_at: Date.now() - 10 * 86400000,
      age_confirmed_at: Date.now() - 10 * 86400000,
      status: 'ACTIVE',
      trust_tier: 'T2',
      plan: 'FREE',
      password_room_trial_used: 0,
      created_at: Date.now() - 10 * 86400000,
      last_active_at: Date.now(),
      device_hash: 'seed_device_mod',
      signup_ip_hash: 'seed_ip_mod',
    });

    this.admins.set(modAdminId, {
      user_id: modAdminId,
      role: 'MODERATOR',
      mfa_enrolled: true,
    });
  }

  // --- AUTH.USERS & TRIGGER SIMULATION ---
  /**
   * Registers a user in auth.users and triggers the security definer profile creation.
   * Requirement 2:
   * "A DB trigger (security definer) on auth.users insert creates the profiles row with
   * trust_tier T0, plan FREE, password_room_trial_used 0. The client never creates or edits this row."
   */
  public registerAuthUser(params: {
    email: string;
    passwordPlain: string;
    ageConfirmed: boolean;
    fullName?: string;
    username?: string;
    displayName?: string;
    deviceHash: string;
    ipHash: string;
  }): { authUser: AuthUserRecord; profile: Profile } {
    const normalizedEmail = params.email.trim().toLowerCase();
    const existing = this.getProfileByEmail(normalizedEmail);
    if (existing) {
      throw new Error('User already exists');
    }

    const userId = `usr_${crypto.randomUUID()}`;
    const passwordHash = hashPassword(params.passwordPlain);
    const now = serverClock.now();

    const authUser: AuthUserRecord = {
      id: userId,
      email: normalizedEmail,
      password_hash: passwordHash,
      email_confirmed_at: null,
      raw_user_meta_data: {
        full_name: params.fullName || null,
        username: params.username || null,
        display_name: params.displayName || params.fullName || params.username || null,
        age_confirmed: params.ageConfirmed,
        device_hash: params.deviceHash,
        signup_ip_hash: params.ipHash,
      },
    };
    this.authUsers.set(userId, authUser);

    // TRIGGER on auth.users INSERT:
    // profile row created with trust_tier T0, plan FREE, password_room_trial_used 0
    const profile: Profile = {
      id: userId,
      email: normalizedEmail,
      email_verified_at: null, // Unverified at signup
      age_confirmed_at: params.ageConfirmed ? now : null,
      status: 'ACTIVE',
      trust_tier: 'T0', // Strict default T0
      plan: 'FREE', // Strict default FREE
      password_room_trial_used: 0, // Strict default 0
      created_at: now,
      last_active_at: now,
      device_hash: params.deviceHash,
      signup_ip_hash: params.ipHash,
      full_name: params.fullName || null,
      username: params.username || null,
      display_name: params.displayName || params.fullName || params.username || null,
    };

    this.profiles.set(userId, profile);
    return { authUser, profile: { ...profile } };
  }

  /**
   * Returns all registered user profiles with live statistics for the Admin Dashboard.
   */
  public getAllProfiles(): (Profile & {
    role: string;
    rooms_count: number;
    messages_count: number;
    email_confirmed: boolean;
  })[] {
    const list: any[] = [];
    for (const profile of this.profiles.values()) {
      const admin = this.admins.get(profile.id);
      const role = admin ? admin.role : 'USER';

      // Count created rooms
      let roomsCount = 0;
      for (const room of this.rooms.values()) {
        if (room.creator_id === profile.id) {
          roomsCount++;
        }
      }

      // Count messages sent across rooms
      let messagesCount = 0;
      for (const msg of this.messages.values()) {
        const part = this.roomParticipants.get(msg.participant_id);
        if (part && part.user_id === profile.id) {
          messagesCount++;
        }
      }

      list.push({
        ...profile,
        role,
        rooms_count: roomsCount,
        messages_count: messagesCount,
        email_confirmed: !!profile.email_verified_at,
      });
    }

    return list.sort((a, b) => b.created_at - a.created_at);
  }

  /**
   * Updates user account status (ACTIVE, SUSPENDED, BANNED).
   */
  public updateUserStatus(userId: string, status: import('../types/unimous').UserStatus): Profile | null {
    const profile = this.profiles.get(userId);
    if (!profile) return null;
    profile.status = status;
    return { ...profile };
  }

  /**
   * Authenticates user against auth.users password hash.
   */
  public verifyAuthCredentials(
    email: string,
    passwordPlain: string
  ): { user: AuthUserRecord; profile: Profile } | null {
    const normalizedEmail = email.trim().toLowerCase();
    for (const authUser of this.authUsers.values()) {
      if (authUser.email.toLowerCase() === normalizedEmail) {
        const isValid = verifyPassword(passwordPlain, authUser.password_hash);
        if (isValid) {
          const profile = this.getProfile(authUser.id);
          if (profile) {
            return { user: authUser, profile };
          }
        }
        return null;
      }
    }
    return null;
  }

  // --- PROFILES ---
  public getProfile(userId: string): Profile | null {
    const profile = this.profiles.get(userId);
    if (!profile) return null;
    return { ...profile };
  }

  public getProfileByEmail(email: string): Profile | null {
    const normalized = email.trim().toLowerCase();
    for (const p of this.profiles.values()) {
      if (p.email.toLowerCase() === normalized) {
        return this.getProfile(p.id);
      }
    }
    return null;
  }

  /**
   * Server function to recompute trust_tier using computeTrustTier() from Phase 0 and write it.
   * Requirement 5:
   * "Add a server function that recomputes trust_tier using computeTrustTier() from Phase 0 and writes it. The client cannot write trust_tier."
   */
  public recomputeAndPersistTrustTier(userId: string): Profile | null {
    const profile = this.profiles.get(userId);
    if (!profile) return null;

    const newTier = computeTrustTier({
      email_verified_at: profile.email_verified_at,
      age_confirmed_at: profile.age_confirmed_at,
      created_at: profile.created_at,
      plan: profile.plan,
      phone_verified: profile.phone_verified,
      now: serverClock.now(),
    });

    profile.trust_tier = newTier;
    return { ...profile };
  }

  /**
   * Confirms email address and triggers trust tier recomputation on the server.
   */
  public confirmUserEmail(userId: string): Profile | null {
    const profile = this.profiles.get(userId);
    if (!profile) return null;

    const now = serverClock.now();
    profile.email_verified_at = now;

    const authUser = this.authUsers.get(userId);
    if (authUser) {
      authUser.email_confirmed_at = now;
    }

    return this.recomputeAndPersistTrustTier(userId);
  }

  /**
   * Safe client-facing profile update.
   * Disallows client from updating trust_tier, plan, status, or password_room_trial_used.
   */
  public updateProfileFromClient(
    userId: string,
    updates: Record<string, any>
  ): { success: boolean; profile?: Profile; error?: string } {
    const forbidden = ['trust_tier', 'plan', 'status', 'password_room_trial_used', 'id', 'email', 'created_at', 'signup_ip_hash'];
    for (const key of forbidden) {
      if (key in updates) {
        return {
          success: false,
          error: `Client is not authorized to update field: ${key}`,
        };
      }
    }

    const profile = this.profiles.get(userId);
    if (!profile) {
      return { success: false, error: 'Profile not found' };
    }

    if (updates.display_name !== undefined) {
      (profile as any).display_name = updates.display_name;
    }
    profile.last_active_at = serverClock.now();

    return { success: true, profile: { ...profile } };
  }

  public createProfile(data: {
    id?: string;
    email: string;
    deviceHash: string;
    ipHash: string;
    ageConfirmed: boolean;
    autoVerifyEmail?: boolean;
  }): Profile {
    const id = data.id || `usr_${crypto.randomUUID()}`;
    const now = serverClock.now();
    const profile: Profile = {
      id,
      email: data.email.trim().toLowerCase(),
      email_verified_at: data.autoVerifyEmail ? now : null,
      age_confirmed_at: data.ageConfirmed ? now : null,
      status: 'ACTIVE',
      trust_tier: 'T0',
      plan: 'FREE',
      password_room_trial_used: 0,
      created_at: now,
      last_active_at: now,
      device_hash: data.deviceHash,
      signup_ip_hash: data.ipHash,
    };
    this.profiles.set(id, profile);
    if (data.autoVerifyEmail) {
      this.recomputeAndPersistTrustTier(id);
    }
    return { ...this.profiles.get(id)! };
  }

  public updateProfile(
    userId: string,
    updates: Partial<Omit<Profile, 'id'>>
  ): Profile | null {
    const profile = this.profiles.get(userId);
    if (!profile) return null;

    Object.assign(profile, updates);
    return this.recomputeAndPersistTrustTier(userId);
  }

  // --- ROOMS ---
  public getRoom(id: string): Room | null {
    const r = this.rooms.get(id);
    return r ? { ...r } : null;
  }

  public getRoomByPublicCode(publicCode: string): Room | null {
    const roomId = this.roomCodeIndex.get(publicCode);
    if (!roomId) return null;
    return this.getRoom(roomId);
  }

  public createRoom(roomData: {
    public_code: string;
    creator_id: string;
    title: string;
    scheduled_at: number;
    active_until: number;
    available_until: number;
    password_hash: string | null;
    participant_cap: number;
    allow_images?: boolean;
  }): Room {
    // Constraints Check
    if (roomData.active_until <= roomData.scheduled_at) {
      throw new Error('CHECK active_until > scheduled_at failed.');
    }
    if (roomData.active_until > roomData.available_until) {
      throw new Error('CHECK active_until <= available_until failed.');
    }
    if (roomData.participant_cap < 2) {
      throw new Error('CHECK participant_cap >= 2 failed.');
    }
    if (this.roomCodeIndex.has(roomData.public_code)) {
      throw new Error('UNIQUE public_code violation.');
    }

    const id = crypto.randomUUID();
    const room: Room = {
      id,
      public_code: roomData.public_code,
      creator_id: roomData.creator_id,
      title: roomData.title,
      scheduled_at: roomData.scheduled_at,
      active_until: roomData.active_until,
      available_until: roomData.available_until,
      closed_at: null,
      suspended_at: null,
      password_hash: roomData.password_hash,
      password_version: roomData.password_hash ? 1 : 0,
      participant_cap: roomData.participant_cap,
      participant_count: 0,
      allow_images: roomData.allow_images !== undefined ? roomData.allow_images : true,
      created_at: serverClock.now(),
      purged_at: null,
    };

    this.rooms.set(id, room);
    this.roomCodeIndex.set(room.public_code, id);

    // If password was set, atomically increment trial counter for creator
    if (roomData.password_hash) {
      const creator = this.profiles.get(roomData.creator_id);
      if (creator) {
        creator.password_room_trial_used += 1;
      }
    }

    return { ...room };
  }

  public updateRoomSettings(
    roomId: string,
    updates: { participant_cap?: number; allow_images?: boolean }
  ): Room {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    if (updates.participant_cap !== undefined) {
      if (updates.participant_cap < 2) throw new Error('Participant limit must be at least 2');
      if (updates.participant_cap > 1100) throw new Error('Participant limit cannot exceed 1,100');
      room.participant_cap = updates.participant_cap;
    }
    if (updates.allow_images !== undefined) {
      room.allow_images = updates.allow_images;
    }
    return { ...room };
  }

  public regenerateRoomCode(roomId: string, newCode: string): Room {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    if (this.roomCodeIndex.has(newCode)) {
      throw new Error('Unique code collision');
    }
    // Old link immediately becomes unavailable
    this.roomCodeIndex.delete(room.public_code);
    room.public_code = newCode;
    this.roomCodeIndex.set(newCode, roomId);
    return { ...room };
  }

  public updateRoomPassword(roomId: string, newPasswordHash: string): Room {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    room.password_hash = newPasswordHash;
    room.password_version += 1; // Section 11: increments password_version, requires participants to re-verify
    return { ...room };
  }

  public closeRoom(roomId: string): Room {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    if (!room.closed_at) {
      room.closed_at = serverClock.now();
    }
    return { ...room };
  }

  public suspendRoom(roomId: string): Room {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    room.suspended_at = serverClock.now();
    return { ...room };
  }

  public unsuspendRoom(roomId: string): Room {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    room.suspended_at = null;
    return { ...room };
  }

  public purgeRoom(roomId: string): Room {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    room.purged_at = serverClock.now();
    // Delete content messages
    for (const [msgId, msg] of this.messages.entries()) {
      if (msg.room_id === roomId) {
        this.messages.delete(msgId);
      }
    }
    return { ...room };
  }

  // --- PARTICIPANTS ---
  public getParticipant(roomId: string, userId: string): RoomParticipant | null {
    const participantId = this.roomUserParticipantIndex.get(`${roomId}:${userId}`);
    if (!participantId) return null;
    const p = this.roomParticipants.get(participantId);
    return p ? { ...p } : null;
  }

  /**
   * Section 7 & 9: Atomic Join flow & Assign identity.
   * If existing row: return it.
   * If new: atomically check participant_count < participant_cap (row lock) and assign identity.
   * Random integer in [100, 99999], retry on collision.
   * UNIQUE(room_id, user_id)
   * UNIQUE(room_id, anon_number)
   */
  public joinRoomTransaction(
    roomId: string,
    userId: string,
    passwordVerifiedVersion: number = 0
  ): { participant: RoomParticipant; isNew: boolean } {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');

    const userKey = `${roomId}:${userId}`;
    const existingPartId = this.roomUserParticipantIndex.get(userKey);
    if (existingPartId) {
      const existing = this.roomParticipants.get(existingPartId)!;
      if (passwordVerifiedVersion > existing.password_verified_version) {
        existing.password_verified_version = passwordVerifiedVersion;
      }
      return { participant: { ...existing }, isNew: false };
    }

    // Atomic Capacity Check (Row lock simulation)
    if (room.participant_count >= room.participant_cap) {
      throw new Error('ROOM_CAPACITY_REACHED');
    }

    // Assign anonymous identity [100, 99999]
    let anonNumber = 0;
    let attempts = 0;
    while (attempts < 100) {
      const candidate = crypto.randomInt(100, 100000);
      const anonKey = `${roomId}:${candidate}`;
      if (!this.roomAnonNumberIndex.has(anonKey)) {
        anonNumber = candidate;
        break;
      }
      attempts++;
    }
    if (anonNumber === 0) {
      throw new Error('Failed to generate unique anon number');
    }

    const participantId = `part_${crypto.randomUUID()}`;
    const now = serverClock.now();
    const newParticipant: RoomParticipant = {
      id: participantId,
      room_id: roomId,
      user_id: userId,
      anon_number: anonNumber,
      password_verified_version: passwordVerifiedVersion,
      first_joined_at: now,
      banned_at: null,
      image_uploads_count: 0,
    };

    // Store & index
    this.roomParticipants.set(participantId, newParticipant);
    this.roomUserParticipantIndex.set(userKey, participantId);
    this.roomAnonNumberIndex.set(`${roomId}:${anonNumber}`, participantId);

    // Atomically increment room participant count
    room.participant_count += 1;

    return { participant: { ...newParticipant }, isNew: true };
  }

  // --- MESSAGES ---
  public createMessage(
    roomId: string,
    participantId: string,
    anonNumber: number,
    body: string,
    type: MessageType = 'TEXT',
    imageUrl?: string,
    imageSize?: number
  ): Message {
    const id = `msg_${crypto.randomUUID()}`;
    const now = serverClock.now();
    const message: Message = {
      id,
      room_id: roomId,
      participant_id: participantId,
      anon_number: anonNumber,
      body,
      type,
      image_url: imageUrl,
      image_size: imageSize,
      created_at: now,
      removed_at: null,
      removed_by: null,
      hidden_at: null,
      report_count: 0,
    };

    if (type === 'IMAGE') {
      const p = this.roomParticipants.get(participantId);
      if (p) {
        p.image_uploads_count = (p.image_uploads_count || 0) + 1;
      }
    }

    this.messages.set(id, message);
    return { ...message };
  }

  public getMessagesForRoom(
    roomId: string,
    options: {
      cursorCreatedAt?: number;
      cursorId?: string;
      limit?: number;
      includeRemoved?: boolean;
    } = {}
  ): ClientMessage[] {
    const limit = options.limit || 50;
    const roomMessages: Message[] = [];

    for (const msg of this.messages.values()) {
      if (msg.room_id !== roomId) continue;
      if (!options.includeRemoved && msg.removed_at !== null) continue;
      roomMessages.push(msg);
    }

    // Sort by created_at DESC, id DESC for cursor pagination
    roomMessages.sort((a, b) => {
      if (b.created_at !== a.created_at) return b.created_at - a.created_at;
      return b.id.localeCompare(a.id);
    });

    let filtered = roomMessages;
    if (options.cursorCreatedAt !== undefined && options.cursorId !== undefined) {
      filtered = roomMessages.filter(
        (m) =>
          m.created_at < options.cursorCreatedAt! ||
          (m.created_at === options.cursorCreatedAt! && m.id.localeCompare(options.cursorId!) < 0)
      );
    }

    const page = filtered.slice(0, limit);

    // Return in chronological order (created_at ASC) for client rendering
    return page.reverse().map((m) => ({
      id: m.id,
      anon_number: m.anon_number,
      body: m.hidden_at !== null ? '[Message hidden pending review]' : m.body,
      type: m.type,
      image_url: m.hidden_at !== null ? undefined : m.image_url,
      ts: m.created_at,
      hidden: m.hidden_at !== null,
    }));
  }

  public getMessagesSince(roomId: string, sinceCreatedAt: number, sinceId?: string): ClientMessage[] {
    const msgs: Message[] = [];
    for (const m of this.messages.values()) {
      if (m.room_id !== roomId) continue;
      if (m.removed_at !== null) continue;
      if (m.created_at > sinceCreatedAt || (m.created_at === sinceCreatedAt && sinceId && m.id > sinceId)) {
        msgs.push(m);
      }
    }
    msgs.sort((a, b) => a.created_at - b.created_at);
    return msgs.map((m) => ({
      id: m.id,
      anon_number: m.anon_number,
      body: m.hidden_at !== null ? '[Message hidden pending review]' : m.body,
      ts: m.created_at,
      hidden: m.hidden_at !== null,
    }));
  }

  public getMessageById(messageId: string): Message | null {
    const m = this.messages.get(messageId);
    return m ? { ...m } : null;
  }

  public removeMessage(messageId: string, adminId: string): Message {
    const m = this.messages.get(messageId);
    if (!m) throw new Error('Message not found');
    m.removed_at = serverClock.now();
    m.removed_by = adminId;
    return { ...m };
  }

  public restoreMessage(messageId: string): Message {
    const m = this.messages.get(messageId);
    if (!m) throw new Error('Message not found');
    m.removed_at = null;
    m.removed_by = null;
    m.hidden_at = null;
    return { ...m };
  }

  // --- REPORTS ---
  public createReport(data: {
    reporterId: string;
    roomId: string;
    messageId: string | null;
    category: ReportCategory;
    note: string;
  }): Report {
    // Unique check
    const reportKey = `${data.reporterId}:${data.roomId}:${data.messageId || 'ROOM'}`;
    if (this.reporterReportIndex.has(reportKey)) {
      throw new Error('DUPLICATE_REPORT');
    }

    const reportId = `rep_${crypto.randomUUID()}`;
    const report: Report = {
      id: reportId,
      reporter_id: data.reporterId,
      room_id: data.roomId,
      message_id: data.messageId,
      category: data.category,
      note: data.note,
      status: 'PENDING',
      created_at: serverClock.now(),
    };

    this.reports.set(reportId, report);
    this.reporterReportIndex.add(reportKey);

    // Large-room safeguard: Auto-hide message if N distinct T1+ reports received
    if (data.messageId) {
      const msg = this.messages.get(data.messageId);
      if (msg) {
        msg.report_count += 1;
        if (msg.report_count >= AUTO_HIDE_REPORT_THRESHOLD && msg.hidden_at === null) {
          msg.hidden_at = serverClock.now();
        }
      }
    }

    return { ...report };
  }

  public getReports(status?: string): Report[] {
    const list: Report[] = [];
    for (const r of this.reports.values()) {
      if (!status || r.status === status) {
        list.push({ ...r });
      }
    }
    return list.sort((a, b) => b.created_at - a.created_at);
  }

  public updateReportStatus(reportId: string, status: Report['status']): Report {
    const r = this.reports.get(reportId);
    if (!r) throw new Error('Report not found');
    r.status = status;
    return { ...r };
  }

  // --- ADMIN & AUDIT LOGS ---
  public getAdmin(userId: string): Admin | null {
    const a = this.admins.get(userId);
    return a ? { ...a } : null;
  }

  public logAudit(log: Omit<AuditLog, 'id' | 'created_at'>): AuditLog {
    const entry: AuditLog = {
      id: `aud_${crypto.randomUUID()}`,
      created_at: serverClock.now(),
      ...log,
    };
    // Append-only: array has no edit/delete functions
    this.auditLogs.push(entry);
    return { ...entry };
  }

  public getAuditLogs(limit = 100): AuditLog[] {
    return this.auditLogs.slice(-limit).reverse();
  }

  public logSecurityEvent(event: Omit<SecurityEvent, 'id' | 'created_at'>): void {
    this.securityEvents.push({
      id: `sec_${crypto.randomUUID()}`,
      created_at: serverClock.now(),
      ...event,
    });
  }

  // For Moderator Investigation (Audited Mapping)
  public getAuthorAccountForMessage(messageId: string): { user: Profile; participant: RoomParticipant } | null {
    const msg = this.messages.get(messageId);
    if (!msg) return null;
    const part = this.roomParticipants.get(msg.participant_id);
    if (!part) return null;
    const user = this.profiles.get(part.user_id);
    if (!user) return null;
    return { user: { ...user }, participant: { ...part } };
  }

  // Moderator stealth read (invisible to participants)
  public getModeratorMessages(roomId: string): Message[] {
    const list: Message[] = [];
    for (const m of this.messages.values()) {
      if (m.room_id === roomId) {
        list.push({ ...m });
      }
    }
    return list.sort((a, b) => a.created_at - b.created_at);
  }

  // Search rooms for admin
  public searchRooms(query: string): Room[] {
    const q = query.toLowerCase().trim();
    const result: Room[] = [];
    for (const r of this.rooms.values()) {
      if (
        r.public_code.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.creator_id.toLowerCase().includes(q)
      ) {
        result.push({ ...r });
      }
    }
    return result;
  }

  public getAllRooms(): Room[] {
    return Array.from(this.rooms.values()).map((r) => ({ ...r }));
  }

  // --- AI MODERATION ALERTS ---
  public addAIAlert(alert: AIModerationAlert): void {
    this.aiAlerts.set(alert.id, alert);
  }

  public getAIAlerts(): AIModerationAlert[] {
    return Array.from(this.aiAlerts.values()).sort((a, b) => b.created_at - a.created_at);
  }

  public markAIAlertReviewed(alertId: string): boolean {
    const alert = this.aiAlerts.get(alertId);
    if (!alert) return false;
    alert.reviewed = true;
    return true;
  }

  // For testing reset
  public clearAll(): void {
    this.profiles.clear();
    this.rooms.clear();
    this.roomCodeIndex.clear();
    this.roomParticipants.clear();
    this.roomUserParticipantIndex.clear();
    this.roomAnonNumberIndex.clear();
    this.messages.clear();
    this.reports.clear();
    this.reporterReportIndex.clear();
    this.admins.clear();
    this.auditLogs = [];
    this.securityEvents = [];
    this.seedDefaultAdmins();
  }
}

export const db = new Database();

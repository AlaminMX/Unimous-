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
import { supabase } from './supabase';

interface AuthUserRecord {
  id: string;
  email: string;
  password_hash: string;
  email_confirmed_at: number | null;
  raw_user_meta_data?: Record<string, any>;
}

function mapRoomRow(row: any): Room {
  return {
    id: row.id,
    public_code: row.public_code,
    creator_id: row.creator_id,
    title: row.title,
    scheduled_at: Number(row.scheduled_at),
    active_until: Number(row.active_until),
    available_until: Number(row.available_until),
    closed_at: row.closed_at !== null && row.closed_at !== undefined ? Number(row.closed_at) : null,
    suspended_at: row.suspended_at !== null && row.suspended_at !== undefined ? Number(row.suspended_at) : null,
    password_hash: row.password_hash || null,
    password_version: Number(row.password_version || 0),
    participant_cap: Number(row.participant_cap || 500),
    participant_count: Number(row.participant_count || 0),
    allow_images: row.allow_images !== false,
    created_at: Number(row.created_at),
    purged_at: row.purged_at !== null && row.purged_at !== undefined ? Number(row.purged_at) : null,
  };
}

function mapParticipantRow(row: any): RoomParticipant {
  return {
    id: row.id,
    room_id: row.room_id,
    user_id: row.user_id,
    anon_number: Number(row.anon_number),
    password_verified_version: Number(row.password_verified_version || 0),
    first_joined_at: Number(row.first_joined_at),
    banned_at: row.banned_at !== null && row.banned_at !== undefined ? Number(row.banned_at) : null,
    image_uploads_count: Number(row.image_uploads_count || 0),
  };
}

function mapMessageRow(row: any): Message {
  return {
    id: row.id,
    room_id: row.room_id,
    participant_id: row.participant_id,
    anon_number: Number(row.anon_number),
    body: row.body,
    type: (row.type || 'TEXT') as MessageType,
    image_url: row.image_url || undefined,
    image_size: row.image_size ? Number(row.image_size) : undefined,
    created_at: Number(row.created_at),
    removed_at: row.removed_at !== null && row.removed_at !== undefined ? Number(row.removed_at) : null,
    removed_by: row.removed_by || null,
    hidden_at: row.hidden_at !== null && row.hidden_at !== undefined ? Number(row.hidden_at) : null,
    report_count: Number(row.report_count || 0),
  };
}

function mapProfileRow(row: any): Profile {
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
 * Supabase-backed relational database engine for Rooms, RoomParticipants, and Messages
 * with in-memory retention for audits, reports, admins, and moderation alerts.
 */
class Database {
  private authUsers = new Map<string, AuthUserRecord>();
  private profiles = new Map<string, Profile>();
  private rooms = new Map<string, Room>();
  private roomCodeIndex = new Map<string, string>();
  private roomParticipants = new Map<string, RoomParticipant>();
  private roomUserParticipantIndex = new Map<string, string>();
  private roomAnonNumberIndex = new Map<string, string>();
  private messages = new Map<string, Message>();
  private reports = new Map<string, Report>();
  private reporterReportIndex = new Set<string>();
  private admins = new Map<string, Admin>();
  private auditLogs: AuditLog[] = [];
  private securityEvents: SecurityEvent[] = [];
  private aiAlerts = new Map<string, AIModerationAlert>();

  constructor() {
    this.seedDefaultAdmins();
  }

  private seedDefaultAdmins() {
    const superAdminId = 'usr_super_admin_001';
    const modAdminId = 'usr_mod_admin_002';
    const now = Date.now();

    this.profiles.set(superAdminId, {
      id: superAdminId,
      email: 'admin@unimous.app',
      display_name: 'Super Admin',
      email_verified_at: now - 30 * 86400000,
      age_confirmed_at: now - 30 * 86400000,
      status: 'ACTIVE',
      trust_tier: 'PREMIUM',
      plan: 'PREMIUM',
      password_room_trial_used: 0,
      created_at: now - 30 * 86400000,
      last_active_at: now,
      device_hash: 'seed_device_admin',
      signup_ip_hash: 'seed_ip_admin',
    });

    this.admins.set(superAdminId, {
      user_id: superAdminId,
      role: 'SUPER_ADMIN',
      mfa_enrolled: true,
    });

    this.profiles.set(modAdminId, {
      id: modAdminId,
      email: 'moderator@unimous.app',
      display_name: 'Staff Moderator',
      email_verified_at: now - 10 * 86400000,
      age_confirmed_at: now - 10 * 86400000,
      status: 'ACTIVE',
      trust_tier: 'T2',
      plan: 'FREE',
      password_room_trial_used: 0,
      created_at: now - 10 * 86400000,
      last_active_at: now,
      device_hash: 'seed_device_mod',
      signup_ip_hash: 'seed_ip_mod',
    });

    this.admins.set(modAdminId, {
      user_id: modAdminId,
      role: 'MODERATOR',
      mfa_enrolled: true,
    });
  }

  // --- PROFILES (BRIDGE / READ-THROUGH) ---
  public setProfile(profile: Profile): void {
    this.profiles.set(profile.id, { ...profile });
  }

  public getProfile(userId: string): Profile | null {
    const profile = this.profiles.get(userId);
    if (!profile) return null;
    return { ...profile };
  }

  public async getProfileAsync(userId: string): Promise<Profile | null> {
    const cached = this.profiles.get(userId);
    if (cached) return { ...cached };

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (!error && data) {
        const profile = mapProfileRow(data);
        this.profiles.set(profile.id, profile);
        return { ...profile };
      }
    } catch {
      // ignore
    }
    return null;
  }

  public async getCreatorPlan(creatorId: string): Promise<'FREE' | 'PREMIUM'> {
    const profile = await this.getProfileAsync(creatorId);
    if (!profile) return 'FREE';
    return (profile.plan === 'PREMIUM' || profile.trust_tier === 'PREMIUM') ? 'PREMIUM' : 'FREE';
  }

  public async incrementParticipantImageUpload(participantId: string): Promise<number> {
    const memParticipant = this.roomParticipants.get(participantId);
    let newCount = (memParticipant?.image_uploads_count || 0) + 1;
    try {
      const { data } = await supabase
        .from('room_participants')
        .select('image_uploads_count')
        .eq('id', participantId)
        .maybeSingle();
      if (data) {
        newCount = Number(data.image_uploads_count || 0) + 1;
      }
      await supabase
        .from('room_participants')
        .update({ image_uploads_count: newCount })
        .eq('id', participantId);
    } catch {
      // fallback
    }
    if (memParticipant) {
      memParticipant.image_uploads_count = newCount;
    }
    return newCount;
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

      let roomsCount = 0;
      for (const room of this.rooms.values()) {
        if (room.creator_id === profile.id) {
          roomsCount++;
        }
      }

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

  public updateUserStatus(userId: string, status: import('../types/unimous').UserStatus): Profile | null {
    const profile = this.profiles.get(userId);
    if (!profile) return null;
    profile.status = status;
    return { ...profile };
  }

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
      email_verified_at: data.autoVerifyEmail ? now : now,
      age_confirmed_at: now,
      status: 'ACTIVE',
      trust_tier: 'T1',
      plan: 'FREE',
      password_room_trial_used: 0,
      created_at: now,
      last_active_at: now,
      device_hash: data.deviceHash,
      signup_ip_hash: data.ipHash,
    };
    this.profiles.set(id, profile);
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

  // ==========================================
  // ROOMS (ASYNC & SUPABASE PERSISTED)
  // ==========================================

  public async getRoom(id: string): Promise<Room | null> {
    const clean = id.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean);
    try {
      if (isUuid) {
        const { data, error } = await supabase
          .from('rooms')
          .select('*')
          .eq('id', clean)
          .maybeSingle();

        if (!error && data) {
          const room = mapRoomRow(data);
          this.rooms.set(room.id, room);
          this.roomCodeIndex.set(room.public_code, room.id);
          return room;
        }
      }
    } catch {
      // fallback to in-memory
    }
    const r = this.rooms.get(clean);
    return r ? { ...r } : null;
  }

  public async getRoomByPublicCode(publicCode: string): Promise<Room | null> {
    const clean = publicCode.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean);
    try {
      const query = supabase.from('rooms').select('*');
      const { data, error } = isUuid
        ? await query.or(`public_code.eq.${clean},id.eq.${clean}`).maybeSingle()
        : await query.eq('public_code', clean).maybeSingle();

      if (!error && data) {
        const room = mapRoomRow(data);
        this.rooms.set(room.id, room);
        this.roomCodeIndex.set(room.public_code, room.id);
        return room;
      }
    } catch {
      // fallback to in-memory
    }
    const roomId = this.roomCodeIndex.get(clean) || (this.rooms.has(clean) ? clean : null);
    if (!roomId) return null;
    return this.getRoom(roomId);
  }

  public async createRoom(roomData: {
    public_code: string;
    creator_id: string;
    title: string;
    scheduled_at: number;
    active_until: number;
    available_until: number;
    password_hash: string | null;
    participant_cap: number;
    allow_images?: boolean;
  }): Promise<Room> {
    if (roomData.active_until <= roomData.scheduled_at) {
      throw new Error('CHECK active_until > scheduled_at failed.');
    }
    if (roomData.active_until > roomData.available_until) {
      throw new Error('CHECK active_until <= available_until failed.');
    }
    if (roomData.participant_cap < 2) {
      throw new Error('CHECK participant_cap >= 2 failed.');
    }

    const id = crypto.randomUUID();
    const now = serverClock.now();
    const allowImages = roomData.allow_images !== undefined ? roomData.allow_images : true;

    const row = {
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
      allow_images: allowImages,
      created_at: now,
      purged_at: null,
    };

    try {
      const { data, error } = await supabase
        .from('rooms')
        .insert(row)
        .select('*')
        .single();

      if (error) {
        if (error.code === '23505' || error.message?.includes('duplicate key')) {
          throw new Error('UNIQUE public_code violation.');
        }
        console.error('[db.createRoom] Supabase insert FAILED:', error.code, error.message, error.details, error.hint);
        throw new Error(`Room could not be saved (${error.code || 'db'}): ${error.message}`);
      } else if (data) {
        const room = mapRoomRow(data);
        this.rooms.set(id, room);
        this.roomCodeIndex.set(room.public_code, id);

        if (roomData.password_hash) {
          const creator = this.profiles.get(roomData.creator_id);
          if (creator) {
            creator.password_room_trial_used += 1;
          }
        }
        return room;
      }
    } catch (err: any) {
      // Never fake a successful create: serverless instances do not share memory,
      // so a room that only exists in memory is a dead link for everyone else.
      throw err instanceof Error ? err : new Error('Room could not be saved.');
    }

    throw new Error('Room could not be saved: database returned no data.');
  }

  public async updateRoomSettings(
    roomId: string,
    updates: { participant_cap?: number; allow_images?: boolean }
  ): Promise<Room> {
    if (updates.participant_cap !== undefined) {
      if (updates.participant_cap < 2) throw new Error('Participant limit must be at least 2');
      if (updates.participant_cap > 1100) throw new Error('Participant limit cannot exceed 1,100');
    }

    const payload: any = {};
    if (updates.participant_cap !== undefined) payload.participant_cap = updates.participant_cap;
    if (updates.allow_images !== undefined) payload.allow_images = updates.allow_images;

    try {
      const { data, error } = await supabase
        .from('rooms')
        .update(payload)
        .eq('id', roomId)
        .select('*')
        .single();

      if (!error && data) {
        const room = mapRoomRow(data);
        this.rooms.set(room.id, room);
        return room;
      }
    } catch {
      // fallback
    }

    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    if (updates.participant_cap !== undefined) room.participant_cap = updates.participant_cap;
    if (updates.allow_images !== undefined) room.allow_images = updates.allow_images;
    return { ...room };
  }

  public async regenerateRoomCode(roomId: string, newCode: string): Promise<Room> {
    try {
      const { data, error } = await supabase
        .from('rooms')
        .update({ public_code: newCode })
        .eq('id', roomId)
        .select('*')
        .single();

      if (!error && data) {
        const room = mapRoomRow(data);
        this.rooms.set(room.id, room);
        this.roomCodeIndex.set(newCode, roomId);
        return room;
      }
    } catch {
      // fallback
    }

    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    this.roomCodeIndex.delete(room.public_code);
    room.public_code = newCode;
    this.roomCodeIndex.set(newCode, roomId);
    return { ...room };
  }

  public async updateRoomPassword(roomId: string, newPasswordHash: string): Promise<Room> {
    const existing = await this.getRoom(roomId);
    if (!existing) throw new Error('Room not found');
    const newVersion = (existing.password_version || 0) + 1;

    try {
      const { data, error } = await supabase
        .from('rooms')
        .update({
          password_hash: newPasswordHash,
          password_version: newVersion,
        })
        .eq('id', roomId)
        .select('*')
        .single();

      if (!error && data) {
        const room = mapRoomRow(data);
        this.rooms.set(room.id, room);
        return room;
      }
    } catch {
      // fallback
    }

    existing.password_hash = newPasswordHash;
    existing.password_version = newVersion;
    this.rooms.set(roomId, existing);
    return { ...existing };
  }

  public async closeRoom(roomId: string): Promise<Room> {
    const now = serverClock.now();
    try {
      const { data, error } = await supabase
        .from('rooms')
        .update({ closed_at: now })
        .eq('id', roomId)
        .select('*')
        .single();

      if (!error && data) {
        const room = mapRoomRow(data);
        this.rooms.set(room.id, room);
        return room;
      }
    } catch {
      // fallback
    }

    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    if (!room.closed_at) room.closed_at = now;
    return { ...room };
  }

  public async suspendRoom(roomId: string): Promise<Room> {
    const now = serverClock.now();
    try {
      const { data, error } = await supabase
        .from('rooms')
        .update({ suspended_at: now })
        .eq('id', roomId)
        .select('*')
        .single();

      if (!error && data) {
        const room = mapRoomRow(data);
        this.rooms.set(room.id, room);
        return room;
      }
    } catch {
      // fallback
    }

    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    room.suspended_at = now;
    return { ...room };
  }

  public async unsuspendRoom(roomId: string): Promise<Room> {
    try {
      const { data, error } = await supabase
        .from('rooms')
        .update({ suspended_at: null })
        .eq('id', roomId)
        .select('*')
        .single();

      if (!error && data) {
        const room = mapRoomRow(data);
        this.rooms.set(room.id, room);
        return room;
      }
    } catch {
      // fallback
    }

    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    room.suspended_at = null;
    return { ...room };
  }

  public async purgeRoom(roomId: string): Promise<Room> {
    const now = serverClock.now();
    try {
      await supabase.from('messages').delete().eq('room_id', roomId);
      const { data, error } = await supabase
        .from('rooms')
        .update({ purged_at: now })
        .eq('id', roomId)
        .select('*')
        .single();

      if (!error && data) {
        const room = mapRoomRow(data);
        this.rooms.set(room.id, room);
        return room;
      }
    } catch {
      // fallback
    }

    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Room not found');
    room.purged_at = now;
    for (const [msgId, msg] of this.messages.entries()) {
      if (msg.room_id === roomId) {
        this.messages.delete(msgId);
      }
    }
    return { ...room };
  }

  public async getAllRooms(): Promise<Room[]> {
    const roomMap = new Map<string, Room>();
    for (const [id, r] of this.rooms.entries()) {
      roomMap.set(id, { ...r });
    }

    try {
      const { data, error } = await supabase
        .from('rooms')
        .select('*')
        .order('created_at', { ascending: false });

      if (!error && data) {
        for (const row of data) {
          const room = mapRoomRow(row);
          roomMap.set(room.id, room);
          this.rooms.set(room.id, room);
          this.roomCodeIndex.set(room.public_code, room.id);
        }
      }
    } catch {
      // fallback
    }
    return Array.from(roomMap.values()).sort((a, b) => b.created_at - a.created_at);
  }

  public async searchRooms(query: string): Promise<Room[]> {
    const q = query.toLowerCase().trim();
    try {
      const { data, error } = await supabase
        .from('rooms')
        .select('*')
        .or(`public_code.ilike.%${q}%,title.ilike.%${q}%,creator_id.ilike.%${q}%`)
        .order('created_at', { ascending: false });

      if (!error && data) {
        return data.map(mapRoomRow);
      }
    } catch {
      // fallback
    }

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

  // ==========================================
  // PARTICIPANTS (ASYNC & SUPABASE PERSISTED)
  // ==========================================

  public async getParticipant(roomId: string, userId: string): Promise<RoomParticipant | null> {
    try {
      const { data, error } = await supabase
        .from('room_participants')
        .select('*')
        .eq('room_id', roomId)
        .eq('user_id', userId)
        .maybeSingle();

      if (!error && data) {
        return mapParticipantRow(data);
      }
    } catch {
      // fallback
    }

    const participantId = this.roomUserParticipantIndex.get(`${roomId}:${userId}`);
    if (!participantId) return null;
    const p = this.roomParticipants.get(participantId);
    return p ? { ...p } : null;
  }

  public async joinRoomTransaction(
    roomId: string,
    userId: string,
    passwordVerifiedVersion: number = 0
  ): Promise<{ participant: RoomParticipant; isNew: boolean }> {
    // 1. Check if user already is a participant (in Supabase or local index)
    try {
      const { data: existingData, error: existingError } = await supabase
        .from('room_participants')
        .select('*')
        .eq('room_id', roomId)
        .eq('user_id', userId)
        .maybeSingle();

      if (!existingError && existingData) {
        let participant = mapParticipantRow(existingData);
        if (passwordVerifiedVersion > participant.password_verified_version) {
          await supabase
            .from('room_participants')
            .update({ password_verified_version: passwordVerifiedVersion })
            .eq('id', participant.id);
          participant.password_verified_version = passwordVerifiedVersion;
        }
        return { participant, isNew: false };
      }
    } catch {
      // continue to local check
    }

    const userKey = `${roomId}:${userId}`;
    const existingPartId = this.roomUserParticipantIndex.get(userKey);
    if (existingPartId) {
      const existing = this.roomParticipants.get(existingPartId)!;
      if (passwordVerifiedVersion > existing.password_verified_version) {
        existing.password_verified_version = passwordVerifiedVersion;
      }
      return { participant: { ...existing }, isNew: false };
    }

    // 2. Fetch room to verify capacity
    const room = await this.getRoom(roomId);
    if (!room) throw new Error('Room not found');

    // Count current participants in Supabase
    let currentCount = room.participant_count;
    try {
      const { count, error: countError } = await supabase
        .from('room_participants')
        .select('id', { count: 'exact', head: true })
        .eq('room_id', roomId);

      if (!countError && count !== null) {
        currentCount = count;
      }
    } catch {
      // fallback to room.participant_count
    }

    let memoryCount = 0;
    for (const p of this.roomParticipants.values()) {
      if (p.room_id === roomId) {
        memoryCount++;
      }
    }
    if (currentCount < memoryCount) {
      currentCount = memoryCount;
    }

    if (currentCount >= room.participant_cap) {
      throw new Error('ROOM_CAPACITY_REACHED');
    }

    // 3. Assign unique anon number with retry loop
    let attempts = 0;
    const now = serverClock.now();

    while (attempts < 20) {
      const candidate = crypto.randomInt(100, 100000);
      const participantId = `part_${crypto.randomUUID()}`;
      const participantRow = {
        id: participantId,
        room_id: roomId,
        user_id: userId,
        anon_number: candidate,
        password_verified_version: passwordVerifiedVersion,
        first_joined_at: now,
        banned_at: null,
        image_uploads_count: 0,
      };

      try {
        const { data: insertData, error: insertError } = await supabase
          .from('room_participants')
          .insert(participantRow)
          .select('*')
          .single();

        if (!insertError && insertData) {
          const participant = mapParticipantRow(insertData);
          const newCount = currentCount + 1;
          await supabase
            .from('rooms')
            .update({ participant_count: newCount })
            .eq('id', roomId);

          const memRoom = this.rooms.get(roomId);
          if (memRoom) memRoom.participant_count = newCount;
          this.roomParticipants.set(participant.id, participant);
          this.roomUserParticipantIndex.set(`${roomId}:${userId}`, participant.id);
          this.roomAnonNumberIndex.set(`${roomId}:${participant.anon_number}`, participant.id);

          return { participant, isNew: true };
        } else if (insertError) {
          // If error is duplicate anon_number, retry; if duplicate user_id, retrieve existing
          if (insertError.code === '23505' || insertError.message?.includes('uq_room_anon')) {
            attempts++;
            continue;
          } else if (insertError.message?.includes('uq_room_user')) {
            const { data: recheck } = await supabase
              .from('room_participants')
              .select('*')
              .eq('room_id', roomId)
              .eq('user_id', userId)
              .single();
            if (recheck) {
              return { participant: mapParticipantRow(recheck), isNew: false };
            }
          }
        }
      } catch {
        // continue
      }
      attempts++;
    }

    // In-memory fallback
    let anonNumber = crypto.randomInt(100, 100000);
    const participantId = `part_${crypto.randomUUID()}`;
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

    this.roomParticipants.set(participantId, newParticipant);
    this.roomUserParticipantIndex.set(userKey, participantId);
    this.roomAnonNumberIndex.set(`${roomId}:${anonNumber}`, participantId);
    const memRoom = this.rooms.get(roomId);
    if (memRoom) {
      memRoom.participant_count = (memRoom.participant_count || 0) + 1;
    }

    return { participant: { ...newParticipant }, isNew: true };
  }

  // ==========================================
  // MESSAGES (ASYNC & SUPABASE PERSISTED)
  // ==========================================

  public async createMessage(
    roomId: string,
    participantId: string,
    anonNumber: number,
    body: string,
    type: MessageType = 'TEXT',
    imageUrl?: string,
    imageSize?: number,
    hiddenAt: number | null = null
  ): Promise<Message> {
    const id = `msg_${crypto.randomUUID()}`;
    const now = serverClock.now();
    const row = {
      id,
      room_id: roomId,
      participant_id: participantId,
      anon_number: anonNumber,
      body,
      type,
      image_url: imageUrl || null,
      image_size: imageSize || null,
      created_at: now,
      removed_at: null,
      removed_by: null,
      hidden_at: hiddenAt,
      report_count: 0,
    };

    try {
      const { data, error } = await supabase
        .from('messages')
        .insert(row)
        .select('*')
        .single();

      if (error || !data) {
        console.error('[db.createMessage] Supabase insert FAILED:', error?.code, error?.message);
        throw new Error('Message could not be saved. Please try again.');
      }
      const msg = mapMessageRow(data);
      this.messages.set(id, msg);
      return msg;
    } catch (err: any) {
      // Never pretend a message was sent: other serverless instances cannot see this one's memory.
      throw err instanceof Error ? err : new Error('Message could not be saved. Please try again.');
    }
  }

  public async getMessagesForRoom(
    roomId: string,
    options: {
      cursorCreatedAt?: number;
      cursorId?: string;
      limit?: number;
      includeRemoved?: boolean;
    } = {}
  ): Promise<ClientMessage[]> {
    const limit = options.limit || 50;
    const msgMap = new Map<string, Message>();

    // 1. In-memory messages for this room
    for (const m of this.messages.values()) {
      if (m.room_id === roomId) {
        if (!options.includeRemoved && m.removed_at !== null) continue;
        msgMap.set(m.id, { ...m });
      }
    }

    // 2. Supabase messages (source of truth when reachable; memory is only a fallback if the query fails)
    const dbMap = new Map<string, Message>();
    let dbOk = false;
    try {
      let query = supabase
        .from('messages')
        .select('*')
        .eq('room_id', roomId);

      if (!options.includeRemoved) {
        query = query.is('removed_at', null);
      }

      if (options.cursorCreatedAt !== undefined) {
        query = query.lt('created_at', options.cursorCreatedAt);
      }

      query = query.order('created_at', { ascending: false }).limit(limit);

      const { data, error } = await query;
      if (!error && data) {
        dbOk = true;
        for (const row of data) {
          const m = mapMessageRow(row);
          dbMap.set(m.id, m);
          this.messages.set(m.id, m);
        }
      }
    } catch {
      // fallback
    }

    const roomMessages = Array.from((dbOk ? dbMap : msgMap).values());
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

  public async getMessagesSince(roomId: string, sinceCreatedAt: number, sinceId?: string): Promise<ClientMessage[]> {
    const msgMap = new Map<string, Message>();

    for (const m of this.messages.values()) {
      if (m.room_id !== roomId) continue;
      if (m.removed_at !== null) continue;
      if (m.created_at > sinceCreatedAt || (m.created_at === sinceCreatedAt && sinceId && m.id > sinceId)) {
        msgMap.set(m.id, { ...m });
      }
    }

    const dbMap = new Map<string, Message>();
    let dbOk = false;
    try {
      let query = supabase
        .from('messages')
        .select('*')
        .eq('room_id', roomId)
        .is('removed_at', null)
        .gt('created_at', sinceCreatedAt)
        .order('created_at', { ascending: true });

      const { data, error } = await query;
      if (!error && data) {
        dbOk = true;
        for (const row of data) {
          const m = mapMessageRow(row);
          dbMap.set(m.id, m);
          this.messages.set(m.id, m);
        }
      }
    } catch {
      // fallback
    }

    // Supabase is the source of truth when reachable, so removals/hides done on another instance show up here.
    const msgs = Array.from((dbOk ? dbMap : msgMap).values());
    msgs.sort((a, b) => a.created_at - b.created_at);
    return msgs.map((m) => ({
      id: m.id,
      anon_number: m.anon_number,
      body: m.hidden_at !== null ? '[Message hidden pending review]' : m.body,
      type: m.type,
      image_url: m.hidden_at !== null ? undefined : m.image_url,
      ts: m.created_at,
      hidden: m.hidden_at !== null,
    }));
  }

  public async getMessageById(messageId: string): Promise<Message | null> {
    try {
      const { data, error } = await supabase
        .from('messages')
        .select('*')
        .eq('id', messageId)
        .maybeSingle();

      if (!error && data) {
        return mapMessageRow(data);
      }
    } catch {
      // fallback
    }
    const m = this.messages.get(messageId);
    return m ? { ...m } : null;
  }

  public async removeMessage(messageId: string, adminId: string): Promise<Message> {
    const now = serverClock.now();
    try {
      const { data, error } = await supabase
        .from('messages')
        .update({ removed_at: now, removed_by: adminId })
        .eq('id', messageId)
        .select('*')
        .single();

      if (!error && data) {
        const m = mapMessageRow(data);
        this.messages.set(messageId, m);
        return m;
      }
    } catch {
      // fallback
    }

    const m = this.messages.get(messageId);
    if (!m) throw new Error('Message not found');
    m.removed_at = now;
    m.removed_by = adminId;
    return { ...m };
  }

  public async restoreMessage(messageId: string): Promise<Message> {
    try {
      const { data, error } = await supabase
        .from('messages')
        .update({ removed_at: null, removed_by: null, hidden_at: null })
        .eq('id', messageId)
        .select('*')
        .single();

      if (!error && data) {
        const m = mapMessageRow(data);
        this.messages.set(messageId, m);
        return m;
      }
    } catch {
      // fallback
    }

    const m = this.messages.get(messageId);
    if (!m) throw new Error('Message not found');
    m.removed_at = null;
    m.removed_by = null;
    m.hidden_at = null;
    return { ...m };
  }

  public async getModeratorMessages(roomId: string): Promise<Message[]> {
    try {
      const { data, error } = await supabase
        .from('messages')
        .select('*')
        .eq('room_id', roomId)
        .order('created_at', { ascending: true });

      if (!error && data) {
        return data.map(mapMessageRow);
      }
    } catch {
      // fallback
    }

    const list: Message[] = [];
    for (const m of this.messages.values()) {
      if (m.room_id === roomId) {
        list.push({ ...m });
      }
    }
    return list.sort((a, b) => a.created_at - b.created_at);
  }

  public async getAuthorAccountForMessage(messageId: string): Promise<{ user: Profile; participant: RoomParticipant } | null> {
    const msg = await this.getMessageById(messageId);
    if (!msg) return null;
    try {
      const { data: partData } = await supabase
        .from('room_participants')
        .select('*')
        .eq('id', msg.participant_id)
        .maybeSingle();

      if (partData) {
        const participant = mapParticipantRow(partData);
        let user = this.profiles.get(participant.user_id);
        if (!user) {
          const { data: profileRow } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', participant.user_id)
            .maybeSingle();
          if (profileRow) {
            user = profileRow;
          }
        }
        if (user) {
          return { user: { ...user }, participant };
        }
      }
    } catch {
      // fallback
    }

    const part = this.roomParticipants.get(msg.participant_id);
    if (!part) return null;
    const user = this.profiles.get(part.user_id);
    if (!user) return null;
    return { user: { ...user }, participant: { ...part } };
  }

  // ==========================================
  // REPORTS (SUPABASE PERSISTED)
  // ==========================================

  private mapReportRow(row: any): Report {
    return {
      id: row.id,
      reporter_id: row.reporter_id,
      room_id: row.room_id,
      message_id: row.message_id ?? null,
      category: row.category,
      note: row.note || '',
      status: row.status,
      created_at: Number(row.created_at),
    };
  }

  public async createReport(data: {
    reporterId: string;
    roomId: string;
    messageId: string | null;
    category: ReportCategory;
    note: string;
  }): Promise<Report> {
    const report: Report = {
      id: `rep_${crypto.randomUUID()}`,
      reporter_id: data.reporterId,
      room_id: data.roomId,
      message_id: data.messageId,
      category: data.category,
      note: data.note,
      status: 'PENDING',
      created_at: serverClock.now(),
    };

    // A unique index on (reporter_id, room_id, message_id-or-ROOM) enforces one report per target.
    const { error } = await supabase.from('reports').insert(report);
    if (error) {
      if (error.code === '23505' || error.message?.includes('duplicate key')) {
        throw new Error('DUPLICATE_REPORT');
      }
      console.error('[db.createReport] Supabase insert FAILED:', error.code, error.message);
      throw new Error('REPORT_SAVE_FAILED');
    }

    if (data.messageId) {
      // Count from the table (shared by every server instance), never from a per-instance counter.
      const { count, error: countError } = await supabase
        .from('reports')
        .select('id', { count: 'exact', head: true })
        .eq('message_id', data.messageId);

      if (countError || count === null) {
        console.error('[db.createReport] report count FAILED:', countError?.message);
      } else {
        await supabase.from('messages').update({ report_count: count }).eq('id', data.messageId);
        if (count >= AUTO_HIDE_REPORT_THRESHOLD) {
          await supabase
            .from('messages')
            .update({ hidden_at: serverClock.now() })
            .eq('id', data.messageId)
            .is('hidden_at', null);
        }
      }
    }

    return { ...report };
  }

  public async getReports(status?: string): Promise<Report[]> {
    let query = supabase.from('reports').select('*').order('created_at', { ascending: false }).limit(500);
    if (status) {
      query = query.eq('status', status);
    }
    const { data, error } = await query;
    if (error) {
      console.error('[db.getReports] FAILED:', error.code, error.message);
      throw new Error('Could not load reports.');
    }
    return (data || []).map((row) => this.mapReportRow(row));
  }

  public async updateReportStatus(reportId: string, status: Report['status']): Promise<Report> {
    const { data, error } = await supabase
      .from('reports')
      .update({ status })
      .eq('id', reportId)
      .select('*')
      .maybeSingle();
    if (error) {
      console.error('[db.updateReportStatus] FAILED:', error.code, error.message);
      throw new Error('Could not update report.');
    }
    if (!data) throw new Error('Report not found');
    return this.mapReportRow(data);
  }

  // ==========================================
  // ADMIN & AUDIT LOGS (IN-MEMORY)
  // ==========================================

  public getAdmin(userId: string): Admin | null {
    const a = this.admins.get(userId);
    return a ? { ...a } : null;
  }

  private async insertAudit(log: Omit<AuditLog, 'id' | 'created_at'>): Promise<AuditLog> {
    const entry: AuditLog = {
      id: `aud_${crypto.randomUUID()}`,
      created_at: serverClock.now(),
      ...log,
    };
    const { error } = await supabase.from('audit_logs').insert({
      id: entry.id,
      admin_id: entry.admin_id,
      action: entry.action,
      target_type: entry.target_type,
      target_id: entry.target_id,
      context: entry.context ?? {},
      created_at: entry.created_at,
    });
    if (error) {
      console.error('[db.audit] insert FAILED:', error.code, error.message, JSON.stringify(entry));
      throw new Error('Audit log could not be saved.');
    }
    return { ...entry };
  }

  /** Fail-closed audit write: throws if the entry could not be saved (use before sensitive actions). */
  public async logAuditStrict(log: Omit<AuditLog, 'id' | 'created_at'>): Promise<AuditLog> {
    return this.insertAudit(log);
  }

  /** Best-effort audit write: never throws; a failure is logged loudly (full entry) in server logs. */
  public async logAudit(log: Omit<AuditLog, 'id' | 'created_at'>): Promise<AuditLog> {
    try {
      return await this.insertAudit(log);
    } catch {
      return { id: 'unsaved', created_at: serverClock.now(), ...log };
    }
  }

  public async getAuditLogs(limit = 100): Promise<AuditLog[]> {
    const { data, error } = await supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) {
      console.error('[db.getAuditLogs] FAILED:', error.code, error.message);
      throw new Error('Could not load audit logs.');
    }
    return (data || []).map((row) => ({
      id: row.id,
      admin_id: row.admin_id,
      action: row.action,
      target_type: row.target_type,
      target_id: row.target_id,
      context: row.context || {},
      created_at: Number(row.created_at),
    }));
  }

  public logSecurityEvent(event: Omit<SecurityEvent, 'id' | 'created_at'>): void {
    this.securityEvents.push({
      id: `sec_${crypto.randomUUID()}`,
      created_at: serverClock.now(),
      ...event,
    });
  }

  // ==========================================
  // AI MODERATION ALERTS (IN-MEMORY)
  // ==========================================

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

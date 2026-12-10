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
import { supabase } from './supabase';
import { DbUnavailableError } from './db-error';
import { getRoomAvailabilityDeadline } from './lifecycle';

export { DbUnavailableError };

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_CODE_REGEX = /^[0-9A-Za-z]{22,64}$/;

/**
 * Validates public room code format (at least 22-64 base62 alphanumeric or standard UUID).
 * Rejects invalid characters to prevent PostgREST .or() filter injection.
 */
export function isValidPublicCode(code: string): boolean {
  if (!code || typeof code !== 'string') return false;
  const clean = code.trim();
  return PUBLIC_CODE_REGEX.test(clean) || UUID_REGEX.test(clean);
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
    cross_check: row.cross_check === true,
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

const REPLY_META_REGEX = /^<!--unimous-reply:(\{.*?\})-->/;

function parseMessageBody(rawBody: string): { cleanBody: string; replyTo: { id: string; anon_number: number; body: string } | null } {
  if (!rawBody || typeof rawBody !== 'string') {
    return { cleanBody: '', replyTo: null };
  }
  const match = rawBody.match(REPLY_META_REGEX);
  if (match && match[1]) {
    try {
      const parsed = JSON.parse(match[1]);
      const cleanBody = rawBody.slice(match[0].length);
      return { cleanBody, replyTo: parsed };
    } catch {
      return { cleanBody: rawBody, replyTo: null };
    }
  }
  return { cleanBody: rawBody, replyTo: null };
}

export function encodeMessageBody(body: string, replyTo?: { id: string; anon_number: number; body: string } | null): string {
  if (!replyTo) return body;
  const meta = JSON.stringify({
    id: replyTo.id,
    anon_number: replyTo.anon_number,
    body: (replyTo.body || '').slice(0, 140),
  });
  return `<!--unimous-reply:${meta}-->${body}`;
}

function mapMessageRow(row: any): Message {
  const parsed = parseMessageBody(row.body || '');
  return {
    id: row.id,
    room_id: row.room_id,
    participant_id: row.participant_id,
    anon_number: Number(row.anon_number),
    body: parsed.cleanBody,
    type: (row.type || 'TEXT') as MessageType,
    image_url: row.image_url || undefined,
    image_size: row.image_size ? Number(row.image_size) : undefined,
    pending_approval: row.pending_approval === true,
    feed_at: Number(row.feed_at ?? row.created_at),
    created_at: Number(row.created_at),
    removed_at: row.removed_at !== null && row.removed_at !== undefined ? Number(row.removed_at) : null,
    removed_by: row.removed_by || null,
    hidden_at: row.hidden_at !== null && row.hidden_at !== undefined ? Number(row.hidden_at) : null,
    report_count: Number(row.report_count || 0),
    reply_to: parsed.replyTo,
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
 * with write-through cache and in-memory retention for audits, reports, admins, and moderation alerts.
 */
class Database {
  private profiles = new Map<string, Profile>();
  private rooms = new Map<string, Room>();
  private roomCodeIndex = new Map<string, string>();
  private roomParticipants = new Map<string, RoomParticipant>();
  private roomUserParticipantIndex = new Map<string, string>();
  private roomAnonNumberIndex = new Map<string, string>();
  private messages = new Map<string, Message>();
  private admins = new Map<string, Admin>();
  private auditLogs: AuditLog[] = [];
  private securityEvents: SecurityEvent[] = [];
  private aiAlerts = new Map<string, AIModerationAlert>();

  constructor() {
    this.seedDefaultAdmins();
  }

  public seedDefaultAdmins() {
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
    let profile = this.profiles.get(userId);
    if (!profile && (userId === 'usr_super_admin_001' || userId === 'usr_mod_admin_002')) {
      this.seedDefaultAdmins();
      profile = this.profiles.get(userId);
    }
    if (!profile) return null;
    return { ...profile };
  }

  public async getProfileAsync(userId: string): Promise<Profile | null> {
    const cached = this.getProfile(userId);
    if (!UUID_REGEX.test(userId)) return cached;

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error) {
        console.error('[db.getProfileAsync] table: profiles', error.code, error.message);
        throw new DbUnavailableError(error.message, error.code);
      }

      if (data) {
        const persisted = mapProfileRow(data);
        const profile = cached ? { ...cached, status: persisted.status } : persisted;
        this.profiles.set(profile.id, profile);
        return { ...profile };
      }
    } catch (err: any) {
      if (err instanceof DbUnavailableError) throw err;
      console.error('[db.getProfileAsync] table: profiles', err?.code, err?.message);
      throw new DbUnavailableError(err?.message || 'Database error fetching profile', err?.code);
    }
    return null;
  }

  public async getCreatorPlan(creatorId: string): Promise<'FREE' | 'PREMIUM'> {
    const profile = await this.getProfileAsync(creatorId);
    if (!profile) return 'FREE';
    return (profile.plan === 'PREMIUM' || profile.trust_tier === 'PREMIUM') ? 'PREMIUM' : 'FREE';
  }

  public async incrementParticipantImageUpload(participantId: string): Promise<number> {
    let newCount = 1;
    try {
      const { data, error } = await supabase
        .from('room_participants')
        .select('image_uploads_count')
        .eq('id', participantId)
        .maybeSingle();

      if (error) {
        console.error('[db.incrementParticipantImageUpload] table: room_participants', error.code, error.message);
        throw new DbUnavailableError(error.message, error.code);
      }

      if (data) {
        newCount = Number(data.image_uploads_count || 0) + 1;
      }

      const { error: updateError } = await supabase
        .from('room_participants')
        .update({ image_uploads_count: newCount })
        .eq('id', participantId);

      if (updateError) {
        console.error('[db.incrementParticipantImageUpload.update] table: room_participants', updateError.code, updateError.message);
        throw new DbUnavailableError(updateError.message, updateError.code);
      }
    } catch (err: any) {
      if (err instanceof DbUnavailableError) throw err;
      console.error('[db.incrementParticipantImageUpload] table: room_participants', err?.code, err?.message);
      throw new DbUnavailableError(err?.message || 'Database error updating upload count', err?.code);
    }

    const memParticipant = this.roomParticipants.get(participantId);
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

  public async updateUserStatus(userId: string, status: Profile['status']): Promise<Profile | null> {
    if (!UUID_REGEX.test(userId)) return null;
    const { data, error } = await supabase
      .from('profiles')
      .update({ status })
      .eq('id', userId)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new DbUnavailableError('Could not update account status.', error.code);
    }
    if (!data) return null;

    const profile = mapProfileRow(data);
    this.setProfile(profile);
    return profile;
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
    if (!id || typeof id !== 'string') return null;
    const clean = id.trim();
    if (!UUID_REGEX.test(clean)) {
      return null;
    }

    const { data, error } = await supabase
      .from('rooms')
      .select('*')
      .eq('id', clean)
      .maybeSingle();

    if (error) {
      console.error('[db.getRoom] table: rooms', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    if (!data) {
      return null;
    }

    const room = mapRoomRow(data);
    this.rooms.set(room.id, room);
    this.roomCodeIndex.set(room.public_code, room.id);
    return room;
  }

  public async getRoomByPublicCode(publicCode: string): Promise<Room | null> {
    if (!publicCode || typeof publicCode !== 'string') return null;
    const clean = publicCode.trim();
    if (!isValidPublicCode(clean)) {
      return null;
    }

    const isUuid = UUID_REGEX.test(clean);
    const query = supabase.from('rooms').select('*');
    const { data, error } = isUuid
      ? await query.or(`public_code.eq.${clean},id.eq.${clean}`).maybeSingle()
      : await query.eq('public_code', clean).maybeSingle();

    if (error) {
      console.error('[db.getRoomByPublicCode] table: rooms', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    if (!data) {
      return null;
    }

    const room = mapRoomRow(data);
    this.rooms.set(room.id, room);
    this.roomCodeIndex.set(room.public_code, room.id);
    return room;
  }

  public async createRoom(roomData: {
    public_code: string;
    creator_id: string;
    title: string;
    scheduled_at: number;
    created_at?: number;
    active_until: number;
    available_until: number;
    password_hash: string | null;
    participant_cap: number;
    allow_images?: boolean;
    cross_check?: boolean;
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
    const now = roomData.created_at ?? serverClock.now();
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
      cross_check: roomData.cross_check ?? false,
      created_at: now,
      purged_at: null,
    };

    const { data, error } = await supabase
      .from('rooms')
      .insert(row)
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505' || error.message?.includes('duplicate key')) {
        throw new Error('UNIQUE public_code violation.');
      }
      console.error('[db.createRoom] table: rooms', error.code, error.message);
      throw new DbUnavailableError(`Room could not be saved (${error.code || 'db'}): ${error.message}`, error.code);
    }

    if (!data) {
      console.error('[db.createRoom] table: rooms', 'NO_DATA', 'Database returned no data after insert');
      throw new DbUnavailableError('Room could not be saved: database returned no data.', 'NO_DATA');
    }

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

  public async updateRoomSettings(
    roomId: string,
    updates: { participant_cap?: number; allow_images?: boolean; cross_check?: boolean }
  ): Promise<Room> {
    if (updates.participant_cap !== undefined) {
      if (updates.participant_cap < 2) throw new Error('Participant limit must be at least 2');
      if (updates.participant_cap > 1100) throw new Error('Participant limit cannot exceed 1,100');
    }

    const payload: any = {};
    if (updates.participant_cap !== undefined) payload.participant_cap = updates.participant_cap;
    if (updates.allow_images !== undefined) payload.allow_images = updates.allow_images;
    if (updates.cross_check !== undefined) payload.cross_check = updates.cross_check;

    const { data, error } = await supabase
      .from('rooms')
      .update(payload)
      .eq('id', roomId)
      .select('*')
      .single();

    if (error) {
      console.error('[db.updateRoomSettings] table: rooms', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    if (!data) {
      throw new Error('Room not found');
    }

    const room = mapRoomRow(data);
    this.rooms.set(room.id, room);
    return room;
  }

  public async extendRoomTime(room: Room, activeUntil: number, now: number): Promise<Room | null> {
    const { data, error } = await supabase.from('rooms')
      .update({ active_until: activeUntil })
      .eq('id', room.id)
      .eq('creator_id', room.creator_id)
      .eq('active_until', room.active_until)
      .gt('active_until', now)
      .gte('available_until', activeUntil)
      .is('closed_at', null)
      .is('purged_at', null)
      .is('suspended_at', null)
      .select('*')
      .maybeSingle();

    if (error) throw new DbUnavailableError('Could not extend the room. Try again.', error.code);
    if (!data) return null;
    const updated = mapRoomRow(data);
    this.rooms.set(updated.id, updated);
    return updated;
  }

  public async regenerateRoomCode(roomId: string, newCode: string): Promise<Room> {
    const { data, error } = await supabase
      .from('rooms')
      .update({ public_code: newCode })
      .eq('id', roomId)
      .select('*')
      .single();

    if (error) {
      console.error('[db.regenerateRoomCode] table: rooms', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    if (!data) {
      throw new Error('Room not found');
    }

    const room = mapRoomRow(data);
    this.rooms.set(room.id, room);
    this.roomCodeIndex.set(newCode, roomId);
    return room;
  }

  public async updateRoomPassword(roomId: string, newPasswordHash: string): Promise<Room> {
    const existing = await this.getRoom(roomId);
    if (!existing) throw new Error('Room not found');
    const newVersion = (existing.password_version || 0) + 1;

    const { data, error } = await supabase
      .from('rooms')
      .update({
        password_hash: newPasswordHash,
        password_version: newVersion,
      })
      .eq('id', roomId)
      .select('*')
      .single();

    if (error) {
      console.error('[db.updateRoomPassword] table: rooms', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    if (!data) {
      throw new Error('Room not found');
    }

    const room = mapRoomRow(data);
    this.rooms.set(room.id, room);
    return room;
  }

  public async closeRoom(roomId: string): Promise<Room> {
    const now = serverClock.now();
    const { data, error } = await supabase
      .from('rooms')
      .update({ closed_at: now })
      .eq('id', roomId)
      .select('*')
      .single();

    if (error) {
      console.error('[db.closeRoom] table: rooms', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    if (!data) {
      throw new Error('Room not found');
    }

    const room = mapRoomRow(data);
    this.rooms.set(room.id, room);
    return room;
  }

  public async suspendRoom(roomId: string): Promise<Room> {
    const now = serverClock.now();
    const { data, error } = await supabase
      .from('rooms')
      .update({ suspended_at: now })
      .eq('id', roomId)
      .select('*')
      .single();

    if (error) {
      console.error('[db.suspendRoom] table: rooms', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    if (!data) {
      throw new Error('Room not found');
    }

    const room = mapRoomRow(data);
    this.rooms.set(room.id, room);
    return room;
  }

  public async unsuspendRoom(roomId: string): Promise<Room> {
    const { data, error } = await supabase
      .from('rooms')
      .update({ suspended_at: null })
      .eq('id', roomId)
      .select('*')
      .single();

    if (error) {
      console.error('[db.unsuspendRoom] table: rooms', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    if (!data) {
      throw new Error('Room not found');
    }

    const room = mapRoomRow(data);
    this.rooms.set(room.id, room);
    return room;
  }

  public async purgeRoom(roomId: string): Promise<Room> {
    const { data, error } = await supabase
      .rpc('purge_room', { target_room_id: roomId, purge_time: serverClock.now() })
      .maybeSingle();

    if (error) {
      console.error('[db.purgeRoom] table: rooms', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    if (!data) {
      throw new Error('Room not found');
    }

    const room = mapRoomRow(data);
    this.rooms.set(room.id, room);
    for (const [msgId, msg] of this.messages.entries()) {
      if (msg.room_id === roomId) {
        this.messages.delete(msgId);
      }
    }
    return room;
  }

  public async purgeExpiredRooms(): Promise<{ count: number }> {
    const now = serverClock.now();
    const rooms = await this.getAllRooms();
    let count = 0;
    for (const r of rooms) {
      if (r.purged_at === null && now >= getRoomAvailabilityDeadline(r)) {
        try {
          await this.purgeRoom(r.id);
          count++;
        } catch {
          // ignore
        }
      }
    }
    return { count };
  }

  public async getAllRooms(): Promise<Room[]> {
    const { data, error } = await supabase
      .from('rooms')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[db.getAllRooms] table: rooms', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    const list: Room[] = [];
    if (data) {
      for (const row of data) {
        const room = mapRoomRow(row);
        list.push(room);
        this.rooms.set(room.id, room);
        this.roomCodeIndex.set(room.public_code, room.id);
      }
    }
    return list;
  }

  public async searchRooms(query: string): Promise<Room[]> {
    const sanitized = query.replace(/[,()%]/g, '').trim();
    if (!sanitized) {
      return this.getAllRooms();
    }
    const q = sanitized.toLowerCase();
    const { data, error } = await supabase
      .from('rooms')
      .select('*')
      .or(`public_code.ilike.%${q}%,title.ilike.%${q}%,creator_id.ilike.%${q}%`)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[db.searchRooms] table: rooms', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    return (data || []).map(mapRoomRow);
  }

  // ==========================================
  // PARTICIPANTS (ASYNC & SUPABASE PERSISTED)
  // ==========================================

  public async getParticipant(roomId: string, userId: string): Promise<RoomParticipant | null> {
    const { data, error } = await supabase
      .from('room_participants')
      .select('*')
      .eq('room_id', roomId)
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      console.error('[db.getParticipant] table: room_participants', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    if (!data) {
      return null;
    }

    const participant = mapParticipantRow(data);
    this.roomParticipants.set(participant.id, participant);
    this.roomUserParticipantIndex.set(`${roomId}:${userId}`, participant.id);
    return participant;
  }

  public async getRoomParticipants(roomId: string): Promise<RoomParticipant[]> {
    const { data, error } = await supabase
      .from('room_participants')
      .select('*')
      .eq('room_id', roomId)
      .order('anon_number', { ascending: true });

    if (error) {
      console.error('[db.getRoomParticipants] table: room_participants', error.code, error.message);
      return [];
    }

    return (data || []).map(mapParticipantRow);
  }

  public async joinRoomTransaction(
    roomId: string,
    userId: string,
    passwordVerifiedVersion: number = 0
  ): Promise<{ participant: RoomParticipant; isNew: boolean }> {
    // 1. Check if user already is a participant
    const { data: existingData, error: existingError } = await supabase
      .from('room_participants')
      .select('*')
      .eq('room_id', roomId)
      .eq('user_id', userId)
      .maybeSingle();

    if (existingError) {
      console.error('[db.joinRoomTransaction.checkParticipant] table: room_participants', existingError.code, existingError.message);
      throw new DbUnavailableError(existingError.message, existingError.code);
    }

    if (existingData) {
      let participant = mapParticipantRow(existingData);
      if (passwordVerifiedVersion > participant.password_verified_version) {
        const { error: updateVerError } = await supabase
          .from('room_participants')
          .update({ password_verified_version: passwordVerifiedVersion })
          .eq('id', participant.id);

        if (updateVerError) {
          console.error('[db.joinRoomTransaction.updateVersion] table: room_participants', updateVerError.code, updateVerError.message);
        } else {
          participant.password_verified_version = passwordVerifiedVersion;
        }
      }
      this.roomParticipants.set(participant.id, participant);
      this.roomUserParticipantIndex.set(`${roomId}:${userId}`, participant.id);
      return { participant, isNew: false };
    }

    // 2. Fetch room to verify capacity
    const room = await this.getRoom(roomId);
    if (!room) {
      throw new Error('Room not found');
    }

    // Count current participants in Supabase
    const { count, error: countError } = await supabase
      .from('room_participants')
      .select('id', { count: 'exact', head: true })
      .eq('room_id', roomId);

    if (countError) {
      console.error('[db.joinRoomTransaction.count] table: room_participants', countError.code, countError.message);
      throw new DbUnavailableError(countError.message, countError.code);
    }

    const currentCount = count ?? 0;
    const isRoomExpired = Number(room.active_until) <= serverClock.now() || room.closed_at !== null;
    if (currentCount >= room.participant_cap && !isRoomExpired) {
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

      const { data: insertData, error: insertError } = await supabase
        .from('room_participants')
        .insert(participantRow)
        .select('*')
        .single();

      if (!insertError && insertData) {
        const participant = mapParticipantRow(insertData);

        // Compute participant_count from exact DB count after insert instead of currentCount + 1
        const { count: exactCount, error: exactCountError } = await supabase
          .from('room_participants')
          .select('id', { count: 'exact', head: true })
          .eq('room_id', roomId);

        if (exactCountError) {
          console.error('[db.joinRoomTransaction.exactCount] table: room_participants', exactCountError.code, exactCountError.message);
        }

        const newCount = exactCount ?? (currentCount + 1);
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
      }

      if (insertError) {
        if (insertError.code === '23505') {
          // FIRST re-select by (room_id, user_id) to resolve concurrent join race
          const { data: recheckData, error: recheckError } = await supabase
            .from('room_participants')
            .select('*')
            .eq('room_id', roomId)
            .eq('user_id', userId)
            .maybeSingle();

          if (recheckError) {
            console.error('[db.joinRoomTransaction.recheck] table: room_participants', recheckError.code, recheckError.message);
            throw new DbUnavailableError(recheckError.message, recheckError.code);
          }

          if (recheckData) {
            const existingPart = mapParticipantRow(recheckData);
            this.roomParticipants.set(existingPart.id, existingPart);
            this.roomUserParticipantIndex.set(`${roomId}:${userId}`, existingPart.id);
            return { participant: existingPart, isNew: false };
          }

          // Only if no row exists treat it as an anon_number collision and retry
          attempts++;
          continue;
        }

        console.error('[db.joinRoomTransaction.insert] table: room_participants', insertError.code, insertError.message);
        throw new DbUnavailableError(insertError.message, insertError.code);
      }

      attempts++;
    }

    // Fail closed: never return phantom in-memory participant
    console.error('[db.joinRoomTransaction] table: room_participants', 'ANON_ALLOCATION_FAILED', 'Failed to allocate unique anon number after 20 attempts');
    throw new DbUnavailableError('Could not allocate unique anonymous number. Please try again.', 'ANON_ALLOCATION_FAILED');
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
    hiddenAt: number | null = null,
    replyTo?: { id: string; anon_number: number; body: string } | null
  ): Promise<Message> {
    const id = `msg_${crypto.randomUUID()}`;
    const now = serverClock.now();
    const encodedBody = encodeMessageBody(body, replyTo);
    const row = {
      id,
      room_id: roomId,
      participant_id: participantId,
      anon_number: anonNumber,
      body: encodedBody,
      type,
      image_url: imageUrl || null,
      image_size: imageSize || null,
      created_at: now,
      removed_at: null,
      removed_by: null,
      hidden_at: hiddenAt,
      report_count: 0,
    };

    const { data, error } = await supabase
      .from('messages')
      .insert(row)
      .select('*')
      .single();

    if (error || !data) {
      console.error('[db.createMessage] table: messages', error?.code, error?.message);
      throw new DbUnavailableError('Message could not be saved. Please try again.', error?.code);
    }

    const msg = mapMessageRow(data);
    this.messages.set(id, msg);
    return msg;
  }

  public async setMessageReaction(messageId: string, participantId: string, userId: string, emoji: string, selected?: boolean) {
    const { error } = await supabase.rpc('set_message_reaction', {
      target_id: messageId, actor_id: participantId, reaction_emoji: emoji, selected: selected ?? null,
    });
    if (error?.code === 'P0002') return null;
    if (error) throw new DbUnavailableError('Could not save the reaction.', error.code);
    const reactions = await this.getReactionSummaries([messageId], userId);
    return reactions.get(messageId) ?? { reactions: {}, user_reactions: [] };
  }

  private async getReactionSummaries(messageIds: string[], userId?: string) {
    type Summary = { reactions: Record<string, number>; user_reactions: string[] };
    const summaries = new Map<string, Summary>();
    // Batch IDs to keep RPC results under the Data API row limit.
    for (let offset = 0; offset < messageIds.length; offset += 100) {
      const { data, error } = await supabase.rpc('get_message_reactions', {
        target_ids: messageIds.slice(offset, offset + 100), viewer_id: userId ?? null,
      });
      if (error) throw new DbUnavailableError('Could not load reactions.', error.code);
      for (const row of data ?? []) {
        summaries.set(row.message_id, { reactions: row.reactions, user_reactions: row.user_reactions });
      }
    }
    return summaries;
  }

  public async approveMessage(roomId: string, messageId: string): Promise<Message | null> {
    const message = await this.getMessageById(messageId);
    if (!message || message.room_id !== roomId || message.removed_at !== null || message.hidden_at !== null) return null;
    if (!message.pending_approval) return message;

    const { data, error } = await supabase.from('messages')
      .update({
        pending_approval: false,
        feed_at: Math.max(serverClock.now(), (message.feed_at ?? message.created_at) + 1),
      })
      .eq('room_id', roomId)
      .eq('id', messageId)
      .eq('pending_approval', true)
      .is('removed_at', null)
      .is('hidden_at', null)
      .select('*')
      .maybeSingle();

    if (error) throw new DbUnavailableError('Could not approve the message. Try again.', error.code);
    if (data) return mapMessageRow(data);

    const current = await this.getMessageById(messageId);
    return current && !current.pending_approval && current.removed_at === null && current.hidden_at === null
      ? current
      : null;
  }

  public async getMessagesForRoom(
    roomId: string,
    options: {
      cursorCreatedAt?: number;
      cursorId?: string;
      limit?: number;
      includeRemoved?: boolean;
      currentUserId?: string;
      participantId: string;
      isCreator: boolean;
    }
  ): Promise<ClientMessage[]> {
    const limit = options.limit || 50;

    let query = supabase
      .from('messages')
      .select('*')
      .eq('room_id', roomId);

    if (!options.isCreator) {
      query = query.or(`pending_approval.eq.false,participant_id.eq.${options.participantId}`);
    }

    if (!options.includeRemoved) {
      query = query.is('removed_at', null);
    }

    if (options.cursorCreatedAt !== undefined) {
      query = query.lt('feed_at', options.cursorCreatedAt);
    }

    query = query.order('feed_at', { ascending: false }).order('id', { ascending: false }).limit(limit);

    const { data, error } = await query;
    if (error) {
      console.error('[db.getMessagesForRoom] table: messages', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    const roomMessages: Message[] = (data || []).map(mapMessageRow);
    roomMessages.sort((a, b) => {
      if (b.feed_at !== a.feed_at) return (b.feed_at ?? b.created_at) - (a.feed_at ?? a.created_at);
      return b.id.localeCompare(a.id);
    });

    let filtered = roomMessages;
    if (options.cursorCreatedAt !== undefined && options.cursorId !== undefined) {
      filtered = roomMessages.filter(
        (m) =>
          (m.feed_at ?? m.created_at) < options.cursorCreatedAt! ||
          ((m.feed_at ?? m.created_at) === options.cursorCreatedAt! && m.id.localeCompare(options.cursorId!) < 0)
      );
    }

    const page = filtered.slice(0, limit);
    const summaries = await this.getReactionSummaries(page.filter(m => m.hidden_at === null && m.removed_at === null).map(m => m.id), options.currentUserId);
    return page.reverse().map((m) => {
      const rx = summaries.get(m.id);
      return {
        id: m.id,
        anon_number: m.anon_number,
        body: m.hidden_at !== null ? '[Message hidden pending review]' : m.body,
        type: m.type,
        image_url: m.hidden_at !== null ? undefined : m.image_url,
        ts: m.feed_at ?? m.created_at,
        pending_approval: m.pending_approval,
        hidden: m.hidden_at !== null,
        reply_to: m.reply_to || null,
        reactions: rx?.reactions ?? {},
        user_reactions: rx?.user_reactions ?? [],
      };
    });
  }

  public async getMessagesSince(roomId: string, sinceCreatedAt: number, sinceId: string | undefined, currentUserId: string, participantId: string, isCreator: boolean): Promise<ClientMessage[]> {
    let query = supabase
      .from('messages')
      .select('*')
      .eq('room_id', roomId)
      .is('removed_at', null)
      .gte('feed_at', sinceCreatedAt)
      .order('feed_at', { ascending: true })
      .order('id', { ascending: true });

    if (!isCreator) query = query.or(`pending_approval.eq.false,participant_id.eq.${participantId}`);
    const { data, error } = await query;
    if (error) {
      console.error('[db.getMessagesSince] table: messages', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    // Include the boundary timestamp because two messages can share the same millisecond.
    const msgs: Message[] = (data || []).map(mapMessageRow).filter(message => message.id !== sinceId || (message.feed_at ?? message.created_at) > sinceCreatedAt);

    const summaries = await this.getReactionSummaries(msgs.filter(m => m.hidden_at === null).map(m => m.id), currentUserId);
    return msgs.map((m) => {
      const rx = summaries.get(m.id);
      return {
        id: m.id,
        anon_number: m.anon_number,
        body: m.hidden_at !== null ? '[Message hidden pending review]' : m.body,
        type: m.type,
        image_url: m.hidden_at !== null ? undefined : m.image_url,
        ts: m.feed_at ?? m.created_at,
        pending_approval: m.pending_approval,
        hidden: m.hidden_at !== null,
        reply_to: m.reply_to || null,
        reactions: rx?.reactions ?? {},
        user_reactions: rx?.user_reactions ?? [],
      };
    });
  }

  public async getMessageById(messageId: string): Promise<Message | null> {
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('id', messageId)
      .maybeSingle();

    if (error) {
      console.error('[db.getMessageById] table: messages', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    if (!data) return null;
    return mapMessageRow(data);
  }

  public async removeMessage(messageId: string, adminId: string): Promise<Message> {
    const now = serverClock.now();
    const { data, error } = await supabase
      .from('messages')
      .update({ removed_at: now, removed_by: adminId })
      .eq('id', messageId)
      .eq('pending_approval', false)
      .select('*')
      .single();

    if (error) {
      console.error('[db.removeMessage] table: messages', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    if (!data) throw new Error('Message not found');
    const m = mapMessageRow(data);
    this.messages.set(messageId, m);
    return m;
  }

  public async restoreMessage(messageId: string): Promise<Message> {
    const { data, error } = await supabase
      .from('messages')
      .update({ removed_at: null, removed_by: null, hidden_at: null })
      .eq('id', messageId)
      .eq('pending_approval', false)
      .select('*')
      .single();

    if (error) {
      console.error('[db.restoreMessage] table: messages', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    if (!data) throw new Error('Message not found');
    const m = mapMessageRow(data);
    this.messages.set(messageId, m);
    return m;
  }

  public async getModeratorMessages(roomId: string): Promise<Message[]> {
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('room_id', roomId)
      .eq('pending_approval', false)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('[db.getModeratorMessages] table: messages', error.code, error.message);
      throw new DbUnavailableError(error.message, error.code);
    }

    return (data || []).map(mapMessageRow);
  }

  public async getAuthorAccountForMessage(messageId: string): Promise<{ user: Profile; participant: RoomParticipant } | null> {
    const msg = await this.getMessageById(messageId);
    if (!msg || msg.pending_approval) return null;

    const { data: partData, error: partError } = await supabase
      .from('room_participants')
      .select('*')
      .eq('id', msg.participant_id)
      .maybeSingle();

    if (partError) {
      console.error('[db.getAuthorAccountForMessage.participant] table: room_participants', partError.code, partError.message);
      throw new DbUnavailableError(partError.message, partError.code);
    }

    if (!partData) return null;
    const participant = mapParticipantRow(partData);

    let user = this.profiles.get(participant.user_id);
    if (!user) {
      const { data: profileRow, error: profError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', participant.user_id)
        .maybeSingle();

      if (profError) {
        console.error('[db.getAuthorAccountForMessage.profile] table: profiles', profError.code, profError.message);
        throw new DbUnavailableError(profError.message, profError.code);
      }

      if (profileRow) {
        user = mapProfileRow(profileRow);
      }
    }

    if (!user) return null;
    return { user: { ...user }, participant };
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

    const { error } = await supabase.from('reports').insert(report);
    if (error) {
      if (error.code === '23505' || error.message?.includes('duplicate key')) {
        throw new Error('DUPLICATE_REPORT');
      }
      console.error('[db.createReport] table: reports', error.code, error.message);
      throw new DbUnavailableError('Could not save report', error.code);
    }

    if (data.messageId) {
      const { count, error: countError } = await supabase
        .from('reports')
        .select('id', { count: 'exact', head: true })
        .eq('message_id', data.messageId);

      if (countError || count === null) {
        console.error('[db.createReport.count] table: reports', countError?.code, countError?.message);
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
      console.error('[db.getReports] table: reports', error.code, error.message);
      throw new DbUnavailableError('Could not load reports.', error.code);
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
      console.error('[db.updateReportStatus] table: reports', error.code, error.message);
      throw new DbUnavailableError('Could not update report.', error.code);
    }
    if (!data) throw new Error('Report not found');
    return this.mapReportRow(data);
  }

  // ==========================================
  // ADMIN & AUDIT LOGS (IN-MEMORY + SUPABASE)
  // ==========================================

  public setAdmin(admin: Admin): void {
    this.admins.set(admin.user_id, { ...admin });
  }

  public getAdmin(userId: string): Admin | null {
    let a = this.admins.get(userId);
    if (!a && (userId === 'usr_super_admin_001' || userId === 'usr_mod_admin_002')) {
      this.seedDefaultAdmins();
      a = this.admins.get(userId);
    }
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
      console.error('[db.insertAudit] table: audit_logs', error.code, error.message);
      throw new DbUnavailableError('Audit log could not be saved.', error.code);
    }
    return { ...entry };
  }

  public async logAuditStrict(log: Omit<AuditLog, 'id' | 'created_at'>): Promise<AuditLog> {
    return this.insertAudit(log);
  }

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
      console.error('[db.getAuditLogs] table: audit_logs', error.code, error.message);
      throw new DbUnavailableError('Could not load audit logs.', error.code);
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
    this.admins.clear();
    this.auditLogs = [];
    this.securityEvents = [];
    this.seedDefaultAdmins();
  }
}

export const db = new Database();

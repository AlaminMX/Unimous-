export type UserStatus = 'ACTIVE' | 'SUSPENDED' | 'BANNED';
export type TrustTier = 'T0' | 'T1' | 'T2' | 'PREMIUM';
export type PlanType = 'FREE' | 'PREMIUM';
export type AdminRole = 'MODERATOR' | 'SUPER_ADMIN';

export type RoomComputedStatus = 'SCHEDULED' | 'ACTIVE' | 'READ_ONLY' | 'UNAVAILABLE' | 'EXPIRED' | 'DELETED';

export interface Profile {
  id: string; // Auth user id
  email: string;
  email_verified_at: number | null;
  age_confirmed_at: number | null;
  status: UserStatus;
  trust_tier: TrustTier;
  plan: PlanType;
  password_room_trial_used: number; // default 0, up to 3 for Free
  created_at: number;
  last_active_at: number;
  device_hash?: string;
  signup_ip_hash?: string;
  phone_verified?: boolean;
  upheld_reports_count?: number;
  full_name?: string | null;
  username?: string | null;
  display_name?: string | null;
  role?: string;
  rooms_count?: number;
  messages_count?: number;
}

export interface Room {
  id: string; // UUID
  public_code: string; // ~22 chars base62 CSPRNG
  creator_id: string;
  title: string;
  scheduled_at: number;
  active_until: number;
  available_until: number;
  closed_at: number | null;
  suspended_at: number | null;
  password_hash: string | null;
  password_version: number;
  participant_cap: number;
  participant_count: number;
  allow_images?: boolean;
  cross_check?: boolean;
  created_at: number;
  purged_at: number | null;
  computed_status?: 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'UNAVAILABLE' | string;
  status?: string;
}

export interface RoomParticipant {
  id: string;
  room_id: string;
  user_id: string;
  anon_number: number; // e.g. [100, 99999]
  password_verified_version: number;
  first_joined_at: number;
  presence_until?: number | null;
  banned_at: number | null;
  image_uploads_count: number;
}

export type MessageType = 'TEXT' | 'IMAGE';

export interface Message {
  id: string;
  room_id: string;
  participant_id: string;
  anon_number: number;
  body: string;
  type: MessageType;
  image_url?: string;
  image_size?: number;
  pending_approval?: boolean;
  cross_check_submission?: boolean;
  feed_at?: number;
  created_at: number;
  removed_at: number | null;
  removed_by: string | null;
  hidden_at: number | null;
  report_count: number;
  reply_to?: {
    id: string;
    anon_number: number;
    body: string;
  } | null;
  reactions?: Record<string, number>;
}

export type ReportCategory =
  | 'harassment'
  | 'threats'
  | 'sexual_exploitation'
  | 'child_safety'
  | 'hate_abuse'
  | 'spam'
  | 'fraud'
  | 'illegal_activity'
  | 'self_harm'
  | 'malicious_content'
  | 'other';

export type ReportStatus = 'PENDING' | 'INVESTIGATING' | 'RESOLVED' | 'ESCALATED';

export interface Report {
  id: string;
  reporter_id: string;
  assigned_moderator_id?: string | null;
  room_id: string;
  message_id: string | null;
  category: ReportCategory;
  note: string;
  status: ReportStatus;
  created_at: number;
}

export interface Admin {
  user_id: string;
  role: AdminRole;
  mfa_enrolled: boolean;
}

export interface AuditLog {
  id: string;
  admin_id: string;
  admin_name?: string;
  action: string;
  target_type: 'ROOM' | 'MESSAGE' | 'USER' | 'REPORT' | 'SESSION';
  target_id: string;
  context: Record<string, unknown>;
  created_at: number;
}

export interface SecurityEvent {
  id: string;
  type: string;
  user_id: string | null;
  ip_hash: string;
  context: Record<string, unknown>;
  created_at: number;
}

// Client-safe shapes (never leak user_id, email, or reporter)
export interface ClientMessage {
  id: string;
  anon_number: number;
  body: string;
  type?: MessageType;
  image_url?: string;
  ts: number;
  feed_ts?: number;
  own_cross_check?: boolean;
  hidden: boolean;
  pending_approval?: boolean;
  reply_to?: {
    id: string;
    anon_number: number;
    body: string;
  } | null;
  reactions?: Record<string, number>;
  user_reactions?: string[];
}

export interface ClientRoomJoinResponse {
  room_id: string;
  public_code: string;
  title: string;
  status: RoomComputedStatus;
  anon_number: number;
  participant_count: number;
  participant_cap: number;
  scheduled_at: number;
  active_until: number;
  available_until: number;
  slow_mode: boolean; // true if > 200 participants
  is_creator: boolean;
  allow_images?: boolean;
  cross_check?: boolean;
  image_uploads_count: number;
  image_limit: number;
  images_remaining?: number;
  expires_at?: number;
  participant_key?: string;
  realtime_token: string;
  server_time: number;
}

export interface ClientScheduledRoomResponse {
  status: 'SCHEDULED';
  opens_at: number;
  server_time: number;
}

export type AIRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface AIModerationAlert {
  id: string;
  message_id: string;
  room_id: string;
  anon_number: number;
  risk_level: AIRiskLevel;
  category: string;
  snippet: string;
  score: number;
  created_at: number;
  reviewed: boolean;
}

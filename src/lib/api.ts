import {
  Profile,
  Room,
  ClientMessage,
  ClientRoomJoinResponse,
  ClientScheduledRoomResponse,
  ReportCategory,
  AuditLog,
  Report,
} from '../types/unimous';
import { supabaseClient } from './supabaseClient';

export class ApiError extends Error {
  public status: number;
  public code?: string;
  public data: any;
  public retryable: boolean;

  constructor(message: string, status: number, data: any = {}, retryable: boolean = false, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    this.retryable = retryable;
    this.code = code || data?.code;
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

const ADMIN_TOKEN_KEY = 'unimous_admin_token';
const ADMIN_PASS_KEY = 'unimous_admin_password';
const USER_TOKEN_KEY = 'unimous_user_token';

export async function getAccessToken(): Promise<string | null> {
  const adminToken = localStorage.getItem(ADMIN_TOKEN_KEY);
  if (adminToken) return adminToken;

  const userToken = localStorage.getItem(USER_TOKEN_KEY);
  if (userToken) return userToken;

  if (supabaseClient) {
    try {
      const { data } = await supabaseClient.auth.getSession();
      return data?.session?.access_token || null;
    } catch {
      return null;
    }
  }
  return null;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(USER_TOKEN_KEY) || localStorage.getItem(ADMIN_TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(USER_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(USER_TOKEN_KEY);
    localStorage.removeItem(ADMIN_TOKEN_KEY);
  }
}

export function getOrCreateParticipantKey(publicCode: string): string {
  const storageKey = `unimous_anon_part_${publicCode}`;
  let key = localStorage.getItem(storageKey);
  if (!key) {
    key = `anon_${Math.random().toString(36).substring(2)}${Date.now().toString(36)}`;
    localStorage.setItem(storageKey, key);
  }
  return key;
}

export function getStoredAdminPassword(): string | null {
  return sessionStorage.getItem(ADMIN_PASS_KEY);
}

export function setStoredAdminPassword(password: string | null): void {
  if (password) {
    sessionStorage.setItem(ADMIN_PASS_KEY, password);
  } else {
    sessionStorage.removeItem(ADMIN_PASS_KEY);
  }
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = await getAccessToken();
  const adminPass = getStoredAdminPassword();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (adminPass) {
    try {
      headers.set('x-admin-password', encodeURIComponent(adminPass));
    } catch {
      // ignore
    }
  }

  let res: Response;
  try {
    res = await fetch(endpoint, {
      ...options,
      headers,
    });
  } catch (err: any) {
    throw new ApiError(
      err?.message || 'Network connection failed. Please check your internet.',
      0,
      {},
      true,
      'NETWORK_ERROR'
    );
  }

  // If a room endpoint returned 401 while sending an old/invalid token, retry without token so anonymous access works seamlessly
  if (res.status === 401 && token && endpoint.includes('/rooms/') && (endpoint.includes('/join') || endpoint.includes('/messages'))) {
    headers.delete('Authorization');
    try {
      res = await fetch(endpoint, {
        ...options,
        headers,
      });
    } catch (err: any) {
      throw new ApiError(
        err?.message || 'Network connection failed. Please check your internet.',
        0,
        {},
        true,
        'NETWORK_ERROR'
      );
    }
  }

  let data: any = {};
  let isJson = false;
  try {
    data = await res.json();
    isJson = true;
  } catch {
    data = {};
    isJson = false;
  }

  if (!res.ok) {
    const isRetryable =
      res.status === 503 ||
      res.status === 429 ||
      data?.retryable === true ||
      (!isJson && res.status >= 500);

    const errorMessage = data.error || 'Something went wrong. Please try again.';
    throw new ApiError(errorMessage, res.status, data, isRetryable, data.code);
  }

  return data as T;
}

export const unimousApi = {
  // Auth via backend API + Supabase
  async signup(params: {
    email: string;
    password: string;
    fullName?: string;
    username?: string;
    displayName?: string;
    ageConfirmed: boolean;
    turnstileToken?: string;
  }) {
    const cleanEmail = params.email.trim().toLowerCase();
    const displayName = params.displayName || params.fullName || params.username || '';

    const res = await request<{
      success: boolean;
      user: Profile;
      token: string;
      session: any;
    }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: cleanEmail,
        password: params.password,
        displayName,
        ageConfirmed: params.ageConfirmed,
      }),
    });

    if (res.token) {
      localStorage.setItem(USER_TOKEN_KEY, res.token);
      if (supabaseClient && res.session?.access_token) {
        try {
          await supabaseClient.auth.setSession({
            access_token: res.session.access_token,
            refresh_token: res.session.refresh_token || '',
          });
        } catch {
          // ignore
        }
      }
    }

    return {
      success: true,
      user: res.user,
      session: res.session,
      profile: res.user,
      token: res.token || '',
    };
  },

  async login(params: { email: string; password: string; turnstileToken?: string }) {
    const cleanEmail = params.email.trim().toLowerCase();
    const res = await request<{
      success: boolean;
      user: Profile;
      token: string;
      session: any;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: cleanEmail,
        password: params.password,
      }),
    });

    if (res.token) {
      localStorage.setItem(USER_TOKEN_KEY, res.token);
      if (supabaseClient && res.session?.access_token) {
        try {
          await supabaseClient.auth.setSession({
            access_token: res.session.access_token,
            refresh_token: res.session.refresh_token || '',
          });
        } catch {
          // ignore
        }
      }
    }

    return {
      success: true,
      user: res.user,
      session: res.session,
      profile: res.user,
      token: res.token || '',
    };
  },

  async logout() {
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    localStorage.removeItem(USER_TOKEN_KEY);
    sessionStorage.removeItem(ADMIN_PASS_KEY);
    if (supabaseClient) {
      try {
        await supabaseClient.auth.signOut();
      } catch {
        // ignore
      }
    }
  },

  async getMe() {
    const token = await getAccessToken();
    if (!token) {
      return { user: null, isAdmin: false, adminRole: null };
    }
    try {
      return await request<{ user: Profile | null; isAdmin: boolean; adminRole: string | null }>('/api/auth/me');
    } catch {
      return { user: null, isAdmin: false, adminRole: null };
    }
  },

  async getProtectedProfile() {
    return request<{ success: boolean; message: string; profile: Profile }>('/api/protected/profile');
  },

  async updateProfile(updates: Record<string, any>) {
    return request<{ success: boolean; profile: Profile }>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },

  async recomputeTrustTier() {
    return request<{ success: boolean; profile: Profile }>('/api/auth/recompute-trust-tier', {
      method: 'POST',
    });
  },

  async devSwitchUser(role: 'T0' | 'T1' | 'T2' | 'MODERATOR' | 'SUPER_ADMIN') {
    const data = await request<{
      token: string;
      profile: Profile;
      isAdmin: boolean;
      adminRole: string | null;
    }>('/api/auth/dev-switch-user', {
      method: 'POST',
      body: JSON.stringify({ role }),
    });
    if (data.token) {
      localStorage.setItem(ADMIN_TOKEN_KEY, data.token);
    }
    return data;
  },

  // Rooms
  async createRoom(params: {
    title: string;
    participant_cap: number;
    scheduled_at?: string | number;
    active_until?: string | number;
    available_until?: string | number;
    duration_ms?: number;
    duration_hours?: number;
    schedule_delay_ms?: number;
    password?: string;
    allow_images?: boolean;
  }) {
    return request<{ success: boolean; room: Room; invite_url: string }>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async getMyRooms() {
    return request<{ rooms: Room[] }>('/api/rooms/my');
  },

  async getRoomInfo(publicCode: string, password?: string, deviceHash?: string, ipHash?: string) {
    return request<any>(`/api/rooms/${publicCode}/info`);
  },

  async joinRoom(publicCode: string, password?: string) {
    const partKey = getOrCreateParticipantKey(publicCode);
    return request<ClientRoomJoinResponse>(`/api/rooms/${publicCode}/join`, {
      method: 'POST',
      headers: {
        'x-participant-id': partKey,
      },
      body: JSON.stringify({ password, participant_id: partKey }),
    });
  },

  async getMessages(publicCode: string, beforeTs?: number, beforeId?: string, limit?: number) {
    const params = new URLSearchParams();
    if (beforeTs !== undefined) params.set('beforeTs', String(beforeTs));
    if (beforeId !== undefined) params.set('beforeId', beforeId);
    if (limit !== undefined) params.set('limit', String(limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    const partKey = getOrCreateParticipantKey(publicCode);
    return request<{ messages: ClientMessage[]; slow_mode_interval_ms: number }>(
      `/api/rooms/${publicCode}/messages${qs}`,
      {
        headers: {
          'x-participant-id': partKey,
        },
      }
    );
  },

  async getMessagesSince(publicCode: string, sinceCreatedAt: number, sinceId?: string) {
    const params = new URLSearchParams();
    if (sinceCreatedAt !== undefined) params.set('sinceCreatedAt', String(sinceCreatedAt));
    if (sinceId !== undefined) params.set('sinceId', sinceId);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const partKey = getOrCreateParticipantKey(publicCode);
    return request<{
      messages: ClientMessage[];
      status?: import('../types/unimous').RoomComputedStatus;
      participant_count?: number;
      image_limit?: number;
      images_remaining?: number;
      server_time?: number;
    }>(`/api/rooms/${publicCode}/messages/since${qs}`, {
      headers: {
        'x-participant-id': partKey,
      },
    });
  },

  async sendMessage(
    publicCode: string,
    content: string,
    typeOrOptions: 'TEXT' | 'IMAGE' | { type?: string; imageUrl?: string; imageSize?: number; replyTo?: { id: string; anon_number: number; body: string } | null } = 'TEXT',
    imageUrl?: string,
    replyToOption?: { id: string; anon_number: number; body: string } | null
  ) {
    let type: 'TEXT' | 'IMAGE' = 'TEXT';
    let imgUrl: string | undefined = imageUrl;
    let replyTo: { id: string; anon_number: number; body: string } | null = replyToOption || null;

    if (typeof typeOrOptions === 'object' && typeOrOptions !== null) {
      type = (typeOrOptions.type as 'TEXT' | 'IMAGE') || 'TEXT';
      imgUrl = typeOrOptions.imageUrl;
      if (typeOrOptions.replyTo !== undefined) {
        replyTo = typeOrOptions.replyTo;
      }
    } else if (typeof typeOrOptions === 'string') {
      type = typeOrOptions;
    }

    const partKey = getOrCreateParticipantKey(publicCode);

    return request<{ success: boolean; message: ClientMessage; images_remaining?: number }>(
      `/api/rooms/${publicCode}/messages`,
      {
        method: 'POST',
        headers: {
          'x-participant-id': partKey,
        },
        body: JSON.stringify({
          content,
          body: content,
          type,
          image_url: imgUrl,
          participant_id: partKey,
          reply_to: replyTo,
        }),
      }
    );
  },

  async reactToMessage(publicCode: string, messageId: string, emoji: string) {
    const partKey = getOrCreateParticipantKey(publicCode);
    return request<{
      success: boolean;
      message_id: string;
      reactions: Record<string, number>;
      user_reactions: string[];
    }>(`/api/rooms/${publicCode}/messages/${messageId}/react`, {
      method: 'POST',
      headers: {
        'x-participant-id': partKey,
      },
      body: JSON.stringify({ emoji }),
    });
  },

  async closeRoom(publicCode: string) {
    return request<{ success: boolean; status: string }>(`/api/rooms/${publicCode}/close`, {
      method: 'POST',
    });
  },

  async purgeRoom(publicCode: string) {
    return request<{ success: boolean; purged_at: number }>(`/api/rooms/${publicCode}/purge`, {
      method: 'POST',
    });
  },

  async regenerateRoomLink(publicCode: string) {
    return request<{ success: boolean; new_code: string; new_url: string }>(
      `/api/rooms/${publicCode}/regenerate-link`,
      { method: 'POST' }
    );
  },

  async updateRoomSettings(
    publicCode: string,
    settings: {
      title?: string;
      allow_images?: boolean;
      password?: string;
      remove_password?: boolean;
      participant_cap?: number;
    }
  ) {
    return request<{ success: boolean; room: Room }>(`/api/rooms/${publicCode}/settings`, {
      method: 'PATCH',
      body: JSON.stringify(settings),
    });
  },

  // Moderation / Reports
  async report(
    publicCode: string,
    categoryOrParams: ReportCategory | { message_id?: string | null; category: ReportCategory; note?: string },
    messageId?: string,
    note?: string
  ) {
    let payload: { category: ReportCategory; message_id?: string | null; note?: string };
    if (typeof categoryOrParams === 'object' && categoryOrParams !== null) {
      payload = {
        category: categoryOrParams.category,
        message_id: categoryOrParams.message_id,
        note: categoryOrParams.note,
      };
    } else {
      payload = {
        category: categoryOrParams,
        message_id: messageId,
        note,
      };
    }

    return request<{ success: boolean; message: string; report_id: string }>(
      `/api/rooms/${publicCode}/report`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  // Admin Console Endpoints
  async verifyAdminPassword(password: string) {
    const res = await request<{
      success: boolean;
      token: string;
      profile: Profile;
      isAdmin: boolean;
      adminRole: string;
    }>('/api/admin/auth/verify-password', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
    if (res.token) {
      localStorage.setItem(ADMIN_TOKEN_KEY, res.token);
    }
    setStoredAdminPassword(password.trim());
    return res;
  },

  async adminGetRooms() {
    return request<{ rooms: Room[] }>('/api/admin/rooms');
  },

  async adminSearchRooms(query?: string) {
    const q = query ? `?q=${encodeURIComponent(query)}` : '';
    return request<{ rooms: Room[] }>(`/api/admin/rooms${q}`);
  },

  async adminModeratorView(roomId: string) {
    return request<any>(`/api/admin/rooms/${roomId}/moderator-view`);
  },

  async adminRemoveMessage(messageId: string, reason?: string) {
    return request<{ success: boolean }>(`/api/admin/messages/${messageId}/remove`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  async adminRestoreMessage(messageId: string) {
    return request<{ success: boolean }>(`/api/admin/messages/${messageId}/restore`, {
      method: 'POST',
    });
  },

  async adminInvestigateAuthor(messageId: string, reason: string) {
    return request<{ account: Profile; participant: any }>(`/api/admin/messages/${messageId}/investigate`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  async adminSuspendRoom(roomId: string, reason?: string) {
    return request<{ success: boolean; room: Room }>(`/api/admin/rooms/${roomId}/suspend`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  async adminUnsuspendRoom(roomId: string) {
    return request<{ success: boolean; room: Room }>(`/api/admin/rooms/${roomId}/unsuspend`, {
      method: 'POST',
    });
  },

  async adminPurgeRoom(roomId: string) {
    return request<{ success: boolean; message: string }>(`/api/admin/rooms/${roomId}/purge`, {
      method: 'POST',
    });
  },

  async adminReactivateRoom(roomId: string) {
    return request<{ success: boolean; room: Room }>(`/api/admin/rooms/${roomId}/reactivate`, {
      method: 'POST',
    });
  },

  async adminPurgeExpiredRooms() {
    return request<{ success: boolean; count: number; message: string }>('/api/admin/rooms/purge-expired', {
      method: 'POST',
    });
  },

  async adminGetReports(status?: string) {
    const q = status ? `?status=${encodeURIComponent(status)}` : '';
    return request<{ reports: Report[] }>(`/api/admin/reports${q}`);
  },

  async adminUpdateReportStatus(reportId: string, status: string, note?: string) {
    return request<{ success: boolean; report: Report }>(`/api/admin/reports/${reportId}/status`, {
      method: 'POST',
      body: JSON.stringify({ status, note }),
    });
  },

  async adminGetAIAlerts() {
    return request<{ alerts: any[] }>('/api/admin/ai-alerts');
  },

  async adminReviewAIAlert(alertId: string) {
    return request<{ success: boolean }>(`/api/admin/ai-alerts/${alertId}/review`, {
      method: 'POST',
    });
  },

  async adminGetAuditLogs() {
    return request<{ logs: AuditLog[] }>('/api/admin/audit-logs');
  },

  async adminGetUsers() {
    return request<{ users: any[]; total: number }>('/api/admin/users');
  },

  async adminUpdateUserStatus(userId: string, status: string) {
    return request<{ success: boolean; profile: Profile }>(`/api/admin/users/${userId}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
  },

  // Clock
  async getClock() {
    return request<{ now: number; dateString: string }>('/api/clock/now');
  },

  async advanceClock(advanceMs: number) {
    return request<{ now: number; dateString: string }>('/api/clock/offset', {
      method: 'POST',
      body: JSON.stringify({ advanceMs }),
    });
  },

  async setClockTimestamp(timestamp: number) {
    return request<{ now: number; dateString: string }>('/api/clock/offset', {
      method: 'POST',
      body: JSON.stringify({ timestamp }),
    });
  },

  async resetClock() {
    return request<{ now: number; dateString: string }>('/api/clock/reset', {
      method: 'POST',
    });
  },
};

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

const TOKEN_KEY = 'unimous_auth_token';
const ADMIN_PASS_KEY = 'unimous_admin_password';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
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
  const token = getStoredToken();
  const adminPass = getStoredAdminPassword();
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (adminPass) {
    headers.set('x-admin-password', adminPass);
  }

  const res = await fetch(endpoint, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(data.error || 'Something went wrong. Please try again.');
  }

  return data as T;
}

export const unimousApi = {
  // Auth
  async signup(params: {
    email: string;
    password: string;
    fullName?: string;
    username?: string;
    displayName?: string;
    ageConfirmed: boolean;
    turnstileToken?: string;
    autoVerify?: boolean;
  }) {
    const data = await request<{
      token: string;
      profile: Profile;
      devVerificationCode?: string;
      message: string;
    }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    setStoredToken(data.token);
    return data;
  },

  async login(params: { email: string; password?: string; turnstileToken?: string }) {
    const data = await request<{ token: string; profile: Profile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    setStoredToken(data.token);
    return data;
  },

  async getMe() {
    return request<{ user: Profile | null; isAdmin: boolean; adminRole: string | null }>('/api/auth/me');
  },

  async verifyEmail(code: string) {
    return request<{ success: boolean; profile: Profile }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  },

  async resendVerification() {
    return request<{ success: boolean; devVerificationCode?: string; message: string }>(
      '/api/auth/resend-verification',
      { method: 'POST' }
    );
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
    setStoredToken(data.token);
    return data;
  },

  async logout() {
    try {
      await request('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout
    } finally {
      setStoredToken(null);
    }
  },

  // Rooms
  async createRoom(params: {
    title: string;
    participant_cap: number;
    scheduled_at?: number;
    active_until?: number;
    available_until?: number;
    password?: string;
    allow_images?: boolean;
  }) {
    return request<{ room: Room; invite_url: string; password_trial_used: number }>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async updateRoomSettings(
    publicCode: string,
    settings: { participant_cap?: number; allow_images?: boolean }
  ) {
    return request<{ success: boolean; room: Room }>(
      `/api/rooms/${encodeURIComponent(publicCode)}/settings`,
      {
        method: 'PATCH',
        body: JSON.stringify(settings),
      }
    );
  },

  async getMyRooms() {
    return request<{ rooms: (Room & { computed_status: string; has_password: boolean })[] }>('/api/rooms/my');
  },

  async joinRoom(publicCode: string, password?: string) {
    return request<ClientRoomJoinResponse | ClientScheduledRoomResponse>(
      `/api/rooms/${encodeURIComponent(publicCode)}/join`,
      {
        method: 'POST',
        body: JSON.stringify({ password }),
      }
    );
  },

  async getMessages(publicCode: string, cursorCreatedAt?: number, cursorId?: string, limit = 50) {
    const q = new URLSearchParams();
    if (cursorCreatedAt) q.set('cursorCreatedAt', String(cursorCreatedAt));
    if (cursorId) q.set('cursorId', cursorId);
    if (limit) q.set('limit', String(limit));
    return request<{ messages: ClientMessage[] }>(
      `/api/rooms/${encodeURIComponent(publicCode)}/messages?${q.toString()}`
    );
  },

  async getMessagesSince(publicCode: string, sinceCreatedAt: number, sinceId?: string) {
    const q = new URLSearchParams({ sinceCreatedAt: String(sinceCreatedAt) });
    if (sinceId) q.set('sinceId', sinceId);
    return request<{ messages: ClientMessage[] }>(
      `/api/rooms/${encodeURIComponent(publicCode)}/messages/since?${q.toString()}`
    );
  },

  async sendMessage(
    publicCode: string,
    body: string,
    options?: { type?: 'TEXT' | 'IMAGE'; imageUrl?: string; imageSize?: number }
  ) {
    return request<{ message: ClientMessage }>(`/api/rooms/${encodeURIComponent(publicCode)}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        body,
        type: options?.type || 'TEXT',
        image_url: options?.imageUrl,
        image_size: options?.imageSize,
      }),
    });
  },

  async closeRoom(publicCode: string) {
    return request<{ success: boolean; status: string; closed_at: number }>(
      `/api/rooms/${encodeURIComponent(publicCode)}/close`,
      { method: 'POST' }
    );
  },

  async regenerateLink(publicCode: string) {
    return request<{ success: boolean; new_public_code: string; invite_url: string }>(
      `/api/rooms/${encodeURIComponent(publicCode)}/regenerate-link`,
      { method: 'POST' }
    );
  },

  // Reporting
  async report(publicCode: string, params: { message_id?: string | null; category: ReportCategory; note: string }) {
    return request<{ success: boolean; message: string; report_id: string }>(
      `/api/rooms/${encodeURIComponent(publicCode)}/report`,
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    );
  },

  // Admin
  async verifyAdminPassword(password: string) {
    const data = await request<{
      success: boolean;
      token: string;
      profile: Profile;
      isAdmin: boolean;
      adminRole: string;
    }>('/api/admin/auth/verify-password', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
    setStoredAdminPassword(password);
    setStoredToken(data.token);
    return data;
  },

  async adminSearchRooms(query = '') {
    return request<{ rooms: (Room & { computed_status: string })[] }>(
      `/api/admin/rooms?q=${encodeURIComponent(query)}`
    );
  },

  async adminModeratorView(roomId: string) {
    return request<{ room: Room; messages: any[] }>(`/api/admin/rooms/${roomId}/moderator-view`);
  },

  async adminRemoveMessage(messageId: string, reason?: string) {
    return request<{ success: boolean; message: any }>(`/api/admin/messages/${messageId}/remove`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  async adminRestoreMessage(messageId: string) {
    return request<{ success: boolean; message: any }>(`/api/admin/messages/${messageId}/restore`, {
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

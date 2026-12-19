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
const LEGACY_ADMIN_PASS_KEY = 'unimous_admin_password';
const USER_TOKEN_KEY = 'unimous_user_token';

// Some Safari sessions deny storage access. Keep the current tab usable in that case.
const temporaryStorage = new Map<string, string | null>();

function readStoredValue(key: string): string | null {
  if (temporaryStorage.has(key)) return temporaryStorage.get(key) ?? null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStoredValue(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    temporaryStorage.delete(key);
  } catch {
    temporaryStorage.set(key, value);
  }
}

function clearLegacyPassword(): void {
  try {
    sessionStorage.removeItem(LEGACY_ADMIN_PASS_KEY);
  } catch {
    // The browser blocked session storage.
  }
}

export function getAccessToken(): string | null {
  clearLegacyPassword();
  return readStoredValue(ADMIN_TOKEN_KEY) || readStoredValue(USER_TOKEN_KEY);
}

export function getStoredToken(): string | null {
  return readStoredValue(USER_TOKEN_KEY) || readStoredValue(ADMIN_TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    writeStoredValue(USER_TOKEN_KEY, token);
  } else {
    writeStoredValue(USER_TOKEN_KEY, null);
    writeStoredValue(ADMIN_TOKEN_KEY, null);
  }
}

export function getOrCreateParticipantKey(publicCode: string): string {
  const storageKey = `unimous_anon_part_${publicCode}`;
  let key = readStoredValue(storageKey);
  if (!key) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    key = `anon_${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`;
    writeStoredValue(storageKey, key);
  }
  return key;
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  authMode: 'session' | 'credentials' | 'restore' = 'session',
): Promise<T> {
  const token = authMode === 'credentials' ? null : getAccessToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const controller = new AbortController();
  const { signal } = controller;
  const callerSignal = options.signal;
  const cancel = () => controller.abort();
  if (callerSignal?.aborted) cancel();
  else callerSignal?.addEventListener('abort', cancel, { once: true });

  let timedOut = false;
  const timer = setTimeout(() => {
    if (!signal.aborted) {
      timedOut = true;
      cancel();
    }
  }, authMode === 'session' ? 30000 : 15000);
  let res: Response;
  let data: any;
  let isJson = false;
  try {
    res = await fetch(endpoint, { ...options, headers, signal });
    try {
      data = await res.json();
      isJson = true;
    } catch (error) {
      if (signal.aborted) throw error;
    }
  } catch {
    const message = timedOut
      ? endpoint === '/api/auth/signup'
        ? 'Signup timed out. Try signing in before creating the account again.'
        : 'The request timed out. Please try again.'
      : typeof navigator !== 'undefined' && navigator.onLine === false
        ? 'Your device appears to be offline. Reconnect and try again.'
        : 'Unimous did not respond. Refresh the page and try again.';
    throw new ApiError(message, 0, {}, true, timedOut ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR');
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener('abort', cancel);
  }

  if (!res.ok) {
    const isRetryable =
      res.status === 503 ||
      res.status === 429 ||
      data?.retryable === true ||
      (!isJson && res.status >= 500);

    const errorMessage = data?.error || 'Something went wrong. Please try again.';
    throw new ApiError(errorMessage, res.status, data ?? {}, isRetryable, data?.code);
  }

  if (!isJson) {
    throw new ApiError('Unimous returned an unexpected response. Refresh the page and try again.', 502, {}, true);
  }
  return data as T;
}

interface AuthResponse {
  success: boolean;
  user: Profile;
  token: string;
  session: unknown;
}

async function authenticate(mode: 'signup' | 'login', credentials: Record<string, unknown>) {
  const result = await request<AuthResponse>(
    `/api/auth/${mode}`,
    { method: 'POST', body: JSON.stringify(credentials) },
    'credentials',
  );
  if (!result.success || !result.token || !result.user?.id) {
    throw new ApiError('Unimous did not return a valid session. Please try signing in.', 502);
  }

  writeStoredValue(ADMIN_TOKEN_KEY, null);
  writeStoredValue(USER_TOKEN_KEY, result.token);
  return { ...result, profile: result.user };
}

export const unimousApi = {
  signup(params: {
    email: string;
    password: string;
    fullName?: string;
    username?: string;
    displayName?: string;
    ageConfirmed: boolean;
    turnstileToken?: string;
  }) {
    return authenticate('signup', {
      email: params.email.trim().toLowerCase(),
      password: params.password,
      displayName: params.displayName || params.fullName || params.username || '',
      ageConfirmed: params.ageConfirmed,
    });
  },

  login(params: { email: string; password: string; turnstileToken?: string }) {
    return authenticate('login', {
      email: params.email.trim().toLowerCase(),
      password: params.password,
    });
  },

  async logout() {
    setStoredToken(null);
    clearLegacyPassword();
  },

  async getMe() {
    if (!getAccessToken()) return { user: null, isAdmin: false, adminRole: null };
    return request<{ user: Profile | null; isAdmin: boolean; adminRole: string | null }>(
      '/api/auth/me',
      {},
      'restore',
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
    if (data.token) {
      writeStoredValue(ADMIN_TOKEN_KEY, data.token);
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
    cross_check?: boolean;
  }) {
    return request<{ success: boolean; room: Room; invite_url: string }>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async getMyRooms() {
    return request<{ rooms: Room[] }>('/api/rooms/my');
  },

  async getRoomInfo(publicCode: string) {
    return request<{ participant_count: number; participant_cap: number }>(`/api/rooms/${publicCode}/info`);
  },

  getRoomJoinNotice(publicCode: string) {
    return request<{ cross_check: boolean }>(`/api/rooms/${encodeURIComponent(publicCode)}/join-notice`);
  },

  async joinRoom(publicCode: string, ageConfirmed: boolean, password?: string, crossCheckAcknowledged = false) {
    const partKey = getOrCreateParticipantKey(publicCode);
    return request<ClientRoomJoinResponse>(`/api/rooms/${publicCode}/join`, {
      method: 'POST',
      headers: {
        'x-participant-id': partKey,
      },
      body: JSON.stringify({ ageConfirmed, crossCheckAcknowledged, password, participant_id: partKey }),
    });
  },

  async getMessages(publicCode: string, beforeTs?: number, beforeId?: string, limit?: number) {
    const params = new URLSearchParams();
    if (beforeTs !== undefined) params.set('cursorCreatedAt', String(beforeTs));
    if (beforeId !== undefined) params.set('cursorId', beforeId);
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
      active_until?: number;
      cross_check?: boolean;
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

  async reactToMessage(publicCode: string, messageId: string, emoji: string, selected: boolean) {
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
      body: JSON.stringify({ emoji, selected }),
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
    return request<{ success: boolean; new_public_code: string; invite_url: string }>(
      `/api/rooms/${publicCode}/regenerate-link`,
      { method: 'POST' }
    );
  },

  approveMessage(publicCode: string, messageId: string) {
    return request<Pick<ClientMessage, 'id' | 'ts' | 'pending_approval'>>(
      `/api/rooms/${publicCode}/messages/${encodeURIComponent(messageId)}/approve`,
      { method: 'POST' },
    );
  },

  extendRoomTime(publicCode: string, minutes: number, activeUntil: number) {
    return request<{ active_until: number }>(`/api/rooms/${publicCode}/extend`, {
      method: 'POST',
      body: JSON.stringify({ minutes, expected_active_until: activeUntil }),
    });
  },

  async updateRoomSettings(
    publicCode: string,
    settings: {
      title?: string;
      allow_images?: boolean;
      cross_check?: boolean;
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
        headers: { 'x-participant-id': getOrCreateParticipantKey(publicCode) },
        body: JSON.stringify(payload),
      }
    );
  },

  // Admin Console Endpoints
  async verifyAdminPassword(password: string, email?: string) {
    const res = await request<{
      success: boolean;
      token: string;
      profile: Profile;
      isAdmin: boolean;
      adminRole: string;
    }>('/api/admin/auth/verify-password', {
      method: 'POST',
      body: JSON.stringify({ password, email }),
    }, 'credentials');
    if (!res.success || !res.isAdmin || !res.token || !res.profile?.id || !res.adminRole) {
      throw new ApiError('Unimous did not return a valid admin session. Please try again.', 502);
    }
    writeStoredValue(USER_TOKEN_KEY, null);
    writeStoredValue(ADMIN_TOKEN_KEY, res.token);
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

  async adminPurgeExpiredRooms() {
    return request<{ success: boolean; count: number; failed: number; message: string }>('/api/admin/rooms/purge-expired', {
      method: 'POST',
    });
  },

  async adminGetReports(status?: string) {
    const q = status ? `?status=${encodeURIComponent(status)}` : '';
    return request<{ reports: Report[] }>(`/api/admin/reports${q}`);
  },

  async adminGetModerators() {
    return request<{ moderators: { id: string; name: string }[] }>('/api/admin/moderators');
  },

  async adminAssignReport(reportId: string, moderatorId: string | null) {
    return request<{ report: Report }>(`/api/admin/reports/${encodeURIComponent(reportId)}/assignment`, {
      method: 'PATCH',
      body: JSON.stringify({ moderator_id: moderatorId }),
    });
  },

  async adminGetReportEvidence(reportId: string, reason: string) {
    return request<{ message: { body: string; image_url?: string | null } | null }>(
      `/api/admin/reports/${encodeURIComponent(reportId)}/evidence`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    );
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

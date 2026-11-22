import { Room, RoomComputedStatus } from '../types/unimous';
import { serverClock } from './clock';
import { ROOM_LIFETIME_MS } from '../shared/entitlements';

export function getRoomAvailabilityDeadline(room: Pick<Room, 'created_at' | 'available_until'>): number {
  const createdAt = Number(room.created_at);
  const recordedDeadline = Number(room.available_until);
  const lifetimeDeadline = Number.isFinite(createdAt) && createdAt > 0
    ? createdAt + ROOM_LIFETIME_MS : Infinity;
  return Number.isFinite(recordedDeadline) && recordedDeadline > 0
    ? Math.min(lifetimeDeadline, recordedDeadline) : lifetimeDeadline;
}

/**
 * Computes deterministic room status at read time.
 * Evaluates strictly in the order:
 * 1. purged -> DELETED
 * 2. suspended -> UNAVAILABLE
 * 3. now >= available_until -> UNAVAILABLE
 * 4. closed -> EXPIRED
 * 5. now >= active_until -> EXPIRED
 * 6. now < scheduled_at -> SCHEDULED
 * 7. else ACTIVE
 */
export function computeRoomStatus(room: Room, currentTime?: number): RoomComputedStatus {
  const now = currentTime ?? serverClock.now();

  const activeUntil = Number(room.active_until || (room as any).expires_at);
  if (!Number.isFinite(activeUntil)) {
    console.error('[computeRoomStatus] Non-finite active_until detected:', room.active_until, 'room:', room.id);
    return 'UNAVAILABLE';
  }

  // 1. Purged rooms are DELETED
  if (room.purged_at !== null && room.purged_at !== undefined) {
    return 'DELETED';
  }

  // 2. Suspended rooms are UNAVAILABLE
  if (room.suspended_at !== null && room.suspended_at !== undefined) {
    return 'UNAVAILABLE';
  }

  // 3. Past available_until -> UNAVAILABLE
  const availableUntil = getRoomAvailabilityDeadline(room);
  if (Number.isFinite(availableUntil) && now >= availableUntil) {
    return 'UNAVAILABLE';
  }

  // 4. Closed rooms are EXPIRED
  if (room.closed_at !== null && room.closed_at !== undefined) {
    return 'EXPIRED';
  }

  // 5. Past active_until -> EXPIRED
  if (now >= activeUntil) {
    return 'EXPIRED';
  }

  // 6. Before scheduled_at -> SCHEDULED
  const scheduledAt = Number(room.scheduled_at);
  if (Number.isFinite(scheduledAt) && now < scheduledAt) {
    return 'SCHEDULED';
  }

  return 'ACTIVE';
}

/**
 * Validates room lifecycle timing constraints before room creation or update.
 */
export function validateRoomTimestamps(
  scheduledAt: number,
  activeUntil: number,
  availableUntil: number
): { valid: boolean; error?: string } {
  if (activeUntil <= scheduledAt) {
    return { valid: false, error: 'Active duration must end after scheduled start time.' };
  }
  if (activeUntil > availableUntil) {
    return { valid: false, error: 'Active duration cannot exceed room availability cutoff.' };
  }
  return { valid: true };
}

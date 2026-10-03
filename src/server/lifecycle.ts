import { Room, RoomComputedStatus } from '../types/unimous';
import { serverClock } from './clock';

/**
 * Computes deterministic room status at read time.
 */
export function computeRoomStatus(room: Room, currentTime?: number): RoomComputedStatus {
  const now = currentTime ?? serverClock.now();

  if (room.purged_at !== null) {
    return 'DELETED';
  }

  if (room.suspended_at !== null) {
    return 'UNAVAILABLE';
  }

  if (room.closed_at !== null) {
    return 'EXPIRED';
  }

  const expiresAt = Number(room.active_until || (room as any).expires_at || room.available_until);
  if (now >= expiresAt) {
    return 'EXPIRED';
  }

  if (room.scheduled_at && now < Number(room.scheduled_at)) {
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

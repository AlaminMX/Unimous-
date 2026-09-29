import { Room, RoomComputedStatus } from '../types/unimous';
import { serverClock } from './clock';

/**
 * Computes deterministic room status at read time.
 */
export function computeRoomStatus(room: Room, currentTime?: number): RoomComputedStatus {
  const now = currentTime ?? serverClock.now();

  if (room.purged_at !== null) {
    return 'UNAVAILABLE';
  }

  if (room.suspended_at !== null) {
    return 'UNAVAILABLE';
  }

  if (now >= room.available_until) {
    return 'UNAVAILABLE';
  }

  if (room.closed_at !== null || now >= room.active_until) {
    return 'READ_ONLY';
  }

  if (now >= room.scheduled_at) {
    return 'ACTIVE';
  }

  return 'SCHEDULED';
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

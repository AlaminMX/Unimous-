import { PlanType, TrustTier } from '../types/unimous';

export interface PlanConfig {
  maxParticipants: number;
  canCreatePasswordRoom: (used: number) => boolean;
  maxActiveDurationHours: number;
  maxAvailabilityDurationHours: number;
}

export const PLAN_CONFIG: Record<PlanType, PlanConfig> = {
  FREE: {
    maxParticipants: 1100,
    canCreatePasswordRoom: (used: number) => used < 3,
    maxActiveDurationHours: 24,
    maxAvailabilityDurationHours: 24, // proposed available_until = scheduled_at + 24h
  },
  PREMIUM: {
    maxParticipants: 5000,
    canCreatePasswordRoom: (_used: number) => true,
    maxActiveDurationHours: 72,
    maxAvailabilityDurationHours: 168, // 7 days
  },
};

export const TRUST_TIER_CONFIG = {
  T0: {
    description: 'Signed up, age unconfirmed',
    canJoin: false,
    canChat: false,
    canReport: false,
    maxCreateCap: 0,
  },
  T1: {
    description: 'Age confirmed (18+)',
    canJoin: true,
    canChat: true,
    canReport: true,
    maxCreateCap: 1100,
  },
  T2: {
    description: 'T1 + account age >= 3 days + no upheld reports',
    canJoin: true,
    canChat: true,
    canReport: true,
    maxCreateCap: 1100,
  },
  PREMIUM: {
    description: 'Paid plan entitlement',
    canJoin: true,
    canChat: true,
    canReport: true,
    maxCreateCap: 5000,
  },
};

export const MAX_SCHEDULE_AHEAD_DAYS = 7; // a room can be scheduled at most 7 days in advance
export const LARGE_ROOM_THRESHOLD = 200;
export const SLOW_MODE_INTERVAL_MS = 3000; // 1 msg / 3s
export const STANDARD_SLOW_MODE_INTERVAL_MS = 1000; // 1 msg / 1s
export const AUTO_HIDE_REPORT_THRESHOLD = 5; // 5 distinct T1+ reports
export const MAX_MESSAGE_LENGTH = 1000;
export const PASSWORD_ROOM_TRIAL_LIMIT = 3;

export function getEffectiveMaxParticipants(tier: TrustTier, plan: PlanType): number {
  if (plan === 'PREMIUM') return PLAN_CONFIG.PREMIUM.maxParticipants;
  return TRUST_TIER_CONFIG[tier].maxCreateCap;
}

export function canCreateRoomWithCap(tier: TrustTier, plan: PlanType, cap: number): { allowed: boolean; reason?: string } {
  if (cap < 2) {
    return { allowed: false, reason: 'Participant cap must be at least 2.' };
  }
  const max = getEffectiveMaxParticipants(tier, plan);
  if (cap > max) {
    return {
      allowed: false,
      reason: `Your trust tier (${tier}) allows up to ${max} participants. Upgrade or build trust to host up to 1,100!`,
    };
  }
  return { allowed: true };
}

export function computeTrustTier(profile: {
  email_verified_at?: number | null;
  age_confirmed_at: number | null;
  created_at: number;
  upheld_reports_count?: number;
  phone_verified?: boolean;
  plan: PlanType;
  now?: number;
}): TrustTier {
  if (profile.plan === 'PREMIUM') return 'PREMIUM';
  if (!profile.age_confirmed_at) return 'T0';
  
  const now = profile.now || Date.now();
  const accountAgeDays = (now - profile.created_at) / (1000 * 60 * 60 * 24);
  const upheldReports = profile.upheld_reports_count || 0;

  if (accountAgeDays >= 3 && upheldReports === 0) {
    return 'T2';
  }
  if (profile.phone_verified && upheldReports === 0) {
    return 'T2';
  }
  return 'T1';
      }
      

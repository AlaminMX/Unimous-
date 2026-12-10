/**
 * Unimous v1 — Configuration
 */

// TODO: (undecided) Minimum age requirement constant
export const MIN_AGE = 18;

// Password constraints
export const MIN_PASSWORD_LENGTH = 10;

// Rate limiting thresholds
export const SIGNUP_RATE_LIMIT_IP_MAX = 5;
export const SIGNUP_RATE_LIMIT_IP_WINDOW_MS = 60 * 60 * 1000; // 1 hour
export const SIGNUP_RATE_LIMIT_EMAIL_MAX = 3;
export const SIGNUP_RATE_LIMIT_EMAIL_WINDOW_MS = 60 * 60 * 1000; // 1 hour

export const LOGIN_RATE_LIMIT_IP_MAX = 10;
export const LOGIN_RATE_LIMIT_IP_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const LOGIN_RATE_LIMIT_EMAIL_MAX = 5;
export const LOGIN_RATE_LIMIT_EMAIL_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export const LOGIN_LOCKOUT_ATTEMPTS = 5;
export const LOGIN_LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes

export const RESEND_VERIFICATION_RATE_LIMIT_MAX = 2;
export const RESEND_VERIFICATION_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
export const RESEND_VERIFICATION_COOLDOWN_SEC = 60; // 60 seconds UI cooldown

// Base64 adds roughly a third to the file size. Leave room for message JSON on Vercel.
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
export const IMAGE_MESSAGE_BODY_LIMIT = '4.25mb';

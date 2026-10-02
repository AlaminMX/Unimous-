/**
 * Unimous v1 — AI-Assisted Moderation Engine (Specification Section 21)
 *
 * Provides a platform-wide safety layer:
 * - Detection + prioritization + alerting
 * - Risk levels: LOW, MEDIUM, HIGH, CRITICAL
 * - AI decisions are logged and auditable
 */

import { AIRiskLevel, AIModerationAlert } from '../types/unimous';
import { serverClock } from './clock';

export interface ModerationResult {
  riskLevel: AIRiskLevel;
  category?: string;
  snippet?: string;
  score: number;
  shouldHide: boolean;
}

// Detection patterns for safety policy violations
const CRITICAL_PATTERNS = [
  { regex: /\b(csam|child\s*porn|grooming|underage\s*sex)\b/i, category: 'Child Safety Concern' },
  { regex: /\b(kill\s*yourself|commit\s*suicide|hang\s*yourself)\b/i, category: 'Self-Harm Encouragement' },
  { regex: /\b(bomb\s*threat|shoot\s*up\s*the\s*school|mass\s*shooting)\b/i, category: 'Severe Violence Threat' },
];

const HIGH_PATTERNS = [
  { regex: /\b(i('ll|\s*will)\s*(kill|murder|hunt)\s*you)\b/i, category: 'Violent Threat' },
  { regex: /\b(doxx|swat|post\s*your\s*address|leak\s*your\s*nudes)\b/i, category: 'Extortion / Doxxing' },
  { regex: /\b(wire\s*money|crypto\s*doubler|send\s*giftcard|free\s*nitro\s*discord\..+)\b/i, category: 'Scam / Fraud Pattern' },
];

const MEDIUM_PATTERNS = [
  { regex: /\b(faggot|nigger|kike|chink|retard)\b/i, category: 'Hate Speech / Slur' },
  { regex: /\b(shut\s*the\s*fuck\s*up\s*you\s*(idiot|bitch|whore|cunt))\b/i, category: 'Targeted Harassment' },
  { regex: /(https?:\/\/[^\s]+(?:\.xyz|\.top|\.ru|\.click))/i, category: 'Suspicious / Malicious Link' },
  { regex: /(.)\1{12,}/i, category: 'Spam Flooding' },
];

export function scanMessageContent(body: string): ModerationResult {
  const normalized = body.trim();

  // 1. Critical Risk Check
  for (const item of CRITICAL_PATTERNS) {
    const match = normalized.match(item.regex);
    if (match) {
      return {
        riskLevel: 'CRITICAL',
        category: item.category,
        snippet: match[0],
        score: 0.98,
        shouldHide: true, // Immediate escalation
      };
    }
  }

  // 2. High Risk Check
  for (const item of HIGH_PATTERNS) {
    const match = normalized.match(item.regex);
    if (match) {
      return {
        riskLevel: 'HIGH',
        category: item.category,
        snippet: match[0],
        score: 0.85,
        shouldHide: false, // Flagged for urgent admin review
      };
    }
  }

  // 3. Medium Risk Check
  for (const item of MEDIUM_PATTERNS) {
    const match = normalized.match(item.regex);
    if (match) {
      return {
        riskLevel: 'MEDIUM',
        category: item.category,
        snippet: match[0],
        score: 0.65,
        shouldHide: false, // Flagged for moderation review queue
      };
    }
  }

  // 4. Low Risk (Standard communication)
  return {
    riskLevel: 'LOW',
    score: 0.05,
    shouldHide: false,
  };
}

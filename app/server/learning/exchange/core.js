// Small shared helpers of the exchange routes. No route is defined here.
import { bandOf, gateOn } from '../../age.js';
import { exchangeGate } from '../../community.js';

export const LANGS = new Set(['en', 'hi', 'es', 'fr', 'de', 'ja', 'ko', 'ar', 'ta', 'te', 'bn', 'mr', 'kn', 'gu', 'ml', 'pa']);
export const GOALS = ['work', 'study', 'travel', 'confidence', 'daily'];
export const CALL_PREFS = ['voice', 'video', 'either'];
export const HINTS_PREFS = ['off', 'private', 'end'];
export const bad = (res, code = 'BAD_REQUEST', status = 400) => res.status(status).json({ error: code });

/**
 * { ok: true } or { ok: false, why } with why = NO_COMMUNITY_PROFILE | NOT_ADULT | SUSPENDED | CALLS_OFF (CALLS_OFF = the person switched calls off in the community profile).
 * Built on community.js: the same rules as the call search, so a person who cannot be matched for a call cannot be matched here either.
 */
export function eligibility(mobile) {
  const why = exchangeGate(mobile);
  if (!why) return { ok: true };
  if (why === 'PROFILE_INCOMPLETE') return { ok: false, why: gateOn() && bandOf(mobile) !== '18+' ? 'NOT_ADULT' : 'NO_COMMUNITY_PROFILE' };
  if (why === 'BANNED' || why === 'SUSPENDED') return { ok: false, why: 'SUSPENDED' };
  return { ok: false, why };
}
/** Public id errors are generic on purpose: a blocked, hidden, paused, suspended, disabled or unknown person all look the same. */
export const notAvailable = (res) => res.status(409).json({ error: 'NOT_AVAILABLE' });
export const iso = (ms) => (ms ? new Date(ms).toISOString() : null);

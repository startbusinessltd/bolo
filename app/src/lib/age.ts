// Age gate (FEAT-007), app side: what the server says about the learner's age, kept in the store, and where that sends the app.
// The server decides everything (band, consent, what is blocked); the app only remembers it and shows the right screen.
// When the server sends no `age` (an older server, or the AGE_GATE switch off) the gate is off and nothing here changes the app.
import { useStore, type AgeBand } from './store';

/** Version of the parent-consent wording the app shows. Sent with the consent code; the server answers 409 CONSENT_TEXT_OLD when it expects a newer one. */
export const CONSENT_VERSION = '2026-12-v2';   // v2: names lesson transcripts, the AI provider (Groq, USA) and the parent's withdrawal page

/** The youngest age the server lets in (its MIN_AGE, 13..18), as it said with a refusal. Kept for this browser session; 13 until told. */
const MIN_AGE_KEY = 'bolo-age-min';
export function noteMinAge(v: unknown) {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 13 || v > 18) return;
  try { sessionStorage.setItem(MIN_AGE_KEY, String(v)); } catch { /* storage unavailable */ }
}
export function minAge(): number {
  try { const n = Number(sessionStorage.getItem(MIN_AGE_KEY)); return Number.isInteger(n) && n >= 13 && n <= 18 ? n : 13; } catch { return 13; }
}

/** The `age` field of `/api/me` (and of the age / consent answers), exactly as the contract promises it. */
export interface AgeInfo {
  /** the server still needs the birth month and year */
  needed: boolean;
  band: '' | '13-17' | '18+';
  consent: 'not_needed' | 'required' | 'given';
  consentAt?: number;
}

/** The 403 codes the server's guard answers with while the account may not use the app yet. */
export type AgeBlock = 'CONSENT_REQUIRED' | 'AGE_REQUIRED' | 'AGE_BLOCKED';
export const AGE_BLOCKS: readonly AgeBlock[] = ['CONSENT_REQUIRED', 'AGE_REQUIRED', 'AGE_BLOCKED'];

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The value as an AgeInfo, or null when it is missing or not of the promised shape. */
export function tidyAge(v: unknown): AgeInfo | null {
  if (!isObj(v) || typeof v.needed !== 'boolean') return null;
  const band = v.band === '13-17' || v.band === '18+' ? v.band : '';
  const consent = v.consent === 'required' || v.consent === 'given' ? v.consent : 'not_needed';
  return { needed: v.needed, band, consent, ...(typeof v.consentAt === 'number' && Number.isFinite(v.consentAt) ? { consentAt: v.consentAt } : {}) };
}

type AgeFields = { ageGate: boolean; ageBand: AgeBand; ageNeeded: boolean; consentNeeded: boolean };
/** Write only what changed (no needless re-render or store event). */
function put(next: AgeFields) {
  const s = useStore.getState();
  if (s.ageGate === next.ageGate && s.ageBand === next.ageBand && s.ageNeeded === next.ageNeeded && s.consentNeeded === next.consentNeeded) return;
  s.set(next);
}

/** The gate is off (no `age` from the server, or a 404 from an age route): every age field back to its default. */
export const ageOff = () => put({ ageGate: false, ageBand: '', ageNeeded: false, consentNeeded: false });

/**
 * Copy the `age` of a `/api/me` answer into the store. Absent (or not of the promised shape) = the gate is off and
 * the app behaves as it always did.
 */
export function applyAge(raw: unknown) {
  const info = tidyAge(raw);
  if (!info) { ageOff(); return; }
  put({ ageGate: true, ageBand: info.band, ageNeeded: info.needed, consentNeeded: info.consent === 'required' });
}

/** The server refused a call with one of the age codes: remember why, so the app moves to the screen that fixes it. */
export function applyAgeBlock(code: string) {
  // CONSENT_REQUIRED is only ever answered for a 13-17 account without consent
  if (code === 'CONSENT_REQUIRED') put({ ageGate: true, ageBand: '13-17', ageNeeded: false, consentNeeded: true });
  else if (code === 'AGE_REQUIRED') put({ ageGate: true, ageBand: '', ageNeeded: true, consentNeeded: false });
  else if (code === 'AGE_BLOCKED') put({ ageGate: true, ageBand: 'under13', ageNeeded: false, consentNeeded: false });
}

/** The under-13 answer to the age question: the server refused the account and erases it. */
export const applyRefused = () => put({ ageGate: true, ageBand: 'under13', ageNeeded: false, consentNeeded: false });

/**
 * Where the age gate sends a signed-in learner, or null when it lets them through. Always null while the gate is
 * off, so with an older server or the switch off routing is exactly as before.
 * '/age': the birth month and year are still needed, or the account was refused (under 13).
 * '/consent': a 13-17 account waits for a parent's consent.
 */
export function ageRoute(s: { ageGate: boolean; ageBand: AgeBand; ageNeeded: boolean; consentNeeded: boolean }): '/age' | '/consent' | null {
  if (!s.ageGate) return null;
  if (s.ageBand === 'under13' || s.ageNeeded) return '/age';
  if (s.consentNeeded) return '/consent';
  return null;
}

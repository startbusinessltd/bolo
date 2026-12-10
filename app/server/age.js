// FEAT-007: the age rules (docs/features/FEAT-007-PLAN.md). Pure rules over the users record; imports only auth.js.
//
// Stored in the users record (users.json, never the cloud document):
//   users[m].age     = { band: 'under13'|'13-17'|'18+', y, m, at, by: 'self'|'admin' }   birth year and month only, never the day
//   users[m].consent = { parentMobileHash, at, version, relation, parentBirthYear, method } written by consent.js (M2)
//
// MIN_AGE (13..18, default 13): the youngest age that may use Bolo. Every account below it is in the band 'under13' (the name is
// kept for the app and the stored data; it means "under the minimum age"): refused and erased. MIN_AGE=18 = adults only: there is
// no 13-17 band at all, so the parent-consent flow is never shown, and an account stored as 13-17 earlier is refused too.
// (The older AGE_MIN_YEARS is still read when MIN_AGE is not set.)
//
// D1: the limits are settings and the band is worked out again on every read, so a teen becomes an adult on their own. It only ever
//     moves up: the stored band is a floor. 'under13' is sticky: such an account is being erased (an unfinished erase stays blocked).
// D3: a birthday counts from the first day of the month AFTER the birth month (India time), so the band can change up to one month
//     late, never early.
// Every setting is read at call time: a restart with the new value is all it takes.
import { userRecord, flushUsers, allUsers } from './auth.js';

const truthy = (v) => ['1', 'on', 'true', 'yes'].includes(String(v ?? '').trim().toLowerCase());
const envInt = (n, def, lo, hi) => { const raw = String(process.env[n] ?? '').trim(); const v = Number(raw); return raw !== '' && Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : def; };

/**
 * The switch. AGE_GATE=1 on, AGE_GATE=0 off. Not set: ON in production (NODE_ENV=production), because a single
 * "I am 18 or older" tick proves nothing; off in development and tests (the app then behaves as before, age routes 404).
 */
export const gateOn = () => {
  const v = String(process.env.AGE_GATE ?? '').trim();
  return v ? truthy(v) : process.env.NODE_ENV === 'production';
};
/** All FEAT-007 settings, with their defaults and sane bounds. */
export function ageSettings() {
  const minYears = String(process.env.MIN_AGE ?? '').trim() !== '' ? envInt('MIN_AGE', 13, 13, 18) : envInt('AGE_MIN_YEARS', 13, 1, 30);
  const adultYears = Math.max(minYears, envInt('AGE_ADULT_YEARS', 18, 1, 30));
  return {
    gate: gateOn(),
    minYears,
    adultYears,
    // ON unless AGE_REQUIRE_KNOWN=0: the age must be answered before the app can be used (DPDP: no child data before we know)
    requireKnown: String(process.env.AGE_REQUIRE_KNOWN ?? '').trim() === '' ? true : truthy(process.env.AGE_REQUIRE_KNOWN),
    // How a parent proves who they are. Only 'otp' (SMS code to the parent's phone + declaration + birth year) exists today.
    // HOOK: a future 'digilocker' (verified adult identity) would be checked in consent.js where PARENT_VERIFY is read.
    parentVerify: String(process.env.PARENT_VERIFY || 'otp').trim().toLowerCase() || 'otp',
    // v2 (2026-12): the text names lesson transcripts, the AI provider (Groq, USA) and the parent's withdrawal page
    consentVersion: String(process.env.AGE_CONSENT_VERSION || '2026-12-v2').trim().slice(0, 40) || '2026-12-v2',
    parentMaxChildren: envInt('AGE_PARENT_MAX_CHILDREN', 5, 1, 50),
  };
}

export const BANDS = ['under13', '13-17', '18+'];
const RANK = { under13: 0, '13-17': 1, '18+': 2 };
const IST_MS = 5.5 * 3600000;
/** The current India year and month (1-12). */
export function istMonth(now = Date.now()) { const d = new Date(now + IST_MS); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 }; }

/** Full years for someone born in month `m` of year `y` (D3: the birthday counts from the next month). */
export function yearsOld(y, m, now = Date.now()) {
  const t = istMonth(now);
  return t.y - y - (t.m <= m ? 1 : 0);
}
/** The band for a birth year and month, with the current settings. */
export function bandFor(y, m, now = Date.now()) {
  const { minYears, adultYears } = ageSettings();
  const n = yearsOld(y, m, now);
  return n < minYears ? 'under13' : n < adultYears ? '13-17' : '18+';
}
/** False when MIN_AGE leaves no room for teens (MIN_AGE=18): then nobody may be 13-17. */
export function teensAllowed() {
  const { minYears, adultYears } = ageSettings();
  return minYears < adultYears;
}

/** A birth year and month a person could have: integers, month 1-12, not in the future, at most 120 years ago. */
export function validBirth(y, m, now = Date.now()) {
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return false;
  const t = istMonth(now);
  if (y > t.y || (y === t.y && m > t.m)) return false;
  return y >= t.y - 120;
}

/** The band of an account right now: '' when never answered. Never lower than the stored band; 'under13' stays 'under13'. */
export function bandOf(mobile, now = Date.now()) {
  const a = userRecord(mobile)?.age;
  if (!a || !BANDS.includes(a.band)) return '';
  if (a.band === 'under13') return 'under13';
  const fresh = Number.isInteger(a.y) && Number.isInteger(a.m) ? bandFor(a.y, a.m, now) : a.band;
  const band = RANK[fresh] > RANK[a.band] ? fresh : a.band;
  return band === '13-17' && !teensAllowed() ? 'under13' : band;            // MIN_AGE raised to 18: a stored teen is refused now
}

/** Whether a parent's consent is on record for this account. */
export const hasConsent = (mobile) => { const c = userRecord(mobile)?.consent; return !!(c && typeof c === 'object' && c.at); };

/**
 * AgeInfo for /api/me and the age routes: { needed, band: ''|'13-17'|'18+'|'under13', consent: 'not_needed'|'required'|'given', consentAt? }.
 * needed = the question has not been answered yet. 'under13' appears only while an under-13 erase has not finished (send POST /api/me/age again).
 */
export function getAgeInfo(mobile, now = Date.now()) {
  const band = bandOf(mobile, now);
  const out = { needed: band === '', band, consent: 'not_needed' };
  if (band === '13-17') {
    const c = userRecord(mobile)?.consent;
    if (hasConsent(mobile)) { out.consent = 'given'; out.consentAt = c.at; } else out.consent = 'required';
  }
  return out;
}

/** Minor safe mode applies: the switch is on and the account is 13-17 now. */
export const isMinor = (mobile) => gateOn() && !!mobile && bandOf(mobile) === '13-17';
/** 13-17 and no parent consent yet (the switch is not looked at). */
export const needsConsent = (mobile) => bandOf(mobile) === '13-17' && !hasConsent(mobile);

/**
 * Why the guard refuses this account on a guarded route, or null. Only meaningful with the switch on.
 * 'AGE_BLOCKED' (under13, erase not finished) | 'CONSENT_REQUIRED' (13-17, no consent) | 'AGE_REQUIRED' (no band and AGE_REQUIRE_KNOWN=1).
 */
export function guardCode(mobile) {
  const band = bandOf(mobile);
  if (band === 'under13') return 'AGE_BLOCKED';
  if (band === '13-17' && !hasConsent(mobile)) return 'CONSENT_REQUIRED';
  // an unanswered age only blocks while the switch is on (AGE_REQUIRE_KNOWN defaults on, AGE_GATE=0 must still mean "no age rules")
  if (band === '' && gateOn() && ageSettings().requireKnown) return 'AGE_REQUIRED';
  return null;
}

/**
 * Stores the answer (once). Returns { ok: true, band } | { ok: false, error: 'BAD_DATE'|'ALREADY_SET'|'NO_USER' }.
 * The record is on disk before it answers: an under-13 answer survives a crash, so the account stays blocked until its erase finishes.
 * Throws only when users.json could not be written (the change is undone first).
 */
export async function setAge(mobile, y, m, by = 'self', now = Date.now()) {
  const u = userRecord(mobile);
  if (!u) return { ok: false, error: 'NO_USER' };
  if (!validBirth(y, m, now)) return { ok: false, error: 'BAD_DATE' };
  if (u.age && BANDS.includes(u.age.band)) return { ok: false, error: 'ALREADY_SET' };
  const before = u.age;
  const band = bandFor(y, m, now);
  u.age = { band, y, m, at: new Date(now).toISOString(), by: by === 'admin' ? 'admin' : 'self' };
  try { await flushUsers(); } catch (e) { if (before === undefined) delete u.age; else u.age = before; throw e; }
  return { ok: true, band };
}

/** Admin reset: the age answer and any consent go, so the app asks again. false when there is no such account. */
export async function resetAge(mobile) {
  const u = userRecord(mobile);
  if (!u) return false;
  delete u.age; delete u.consent;
  await flushUsers();
  return true;
}

/** For consent.js (M2): writes the parent's consent (the parent number only as a keyed fingerprint), then saves users.json. */
export async function recordConsent(mobile, parentMobileHash, version = ageSettings().consentVersion, now = Date.now(), proof = {}) {
  const u = userRecord(mobile);
  if (!u) return false;
  u.consent = { parentMobileHash: String(parentMobileHash), at: new Date(now).toISOString(), version: String(version),
    // what the parent declared on the consent screen (relation + own birth year) and how the consent was checked
    relation: proof.relation === 'parent_or_guardian' ? 'parent_or_guardian' : 'unknown',
    ...(Number.isInteger(proof.parentBirthYear) ? { parentBirthYear: proof.parentBirthYear } : {}),
    method: typeof proof.method === 'string' ? proof.method.slice(0, 40) : 'otp' };
  await flushUsers();
  return true;
}
/** For the parent page (parent.js): the accounts a parent fingerprint has consented for. */
export function childrenOfParent(parentMobileHash) {
  return Object.entries(allUsers()).filter(([, u]) => u?.consent?.parentMobileHash === parentMobileHash).map(([mobile, u]) => ({ mobile, at: u.consent.at }));
}
/** For consent.js (M2): how many accounts a parent fingerprint has already consented for (AGE_PARENT_MAX_CHILDREN). */
export function parentChildCount(parentMobileHash) {
  let n = 0;
  for (const u of Object.values(allUsers())) if (u?.consent?.parentMobileHash === parentMobileHash) n++;
  return n;
}

/** Admin counts only, never a list: { gate, counts: { '18+', '13-17', unknown }, consent: { given, pending } }. */
export function ageCounts() {
  const counts = { '18+': 0, '13-17': 0, unknown: 0 };
  const consent = { given: 0, pending: 0 };
  for (const mobile of Object.keys(allUsers())) {
    const band = bandOf(mobile);
    if (band === '18+') counts['18+']++;
    else if (band === '13-17') { counts['13-17']++; if (hasConsent(mobile)) consent.given++; else consent.pending++; }
    else if (band === '') counts.unknown++;
    // 'under13' (an erase that has not finished) is not counted: the contract has no bucket for it
  }
  return { gate: gateOn(), counts, consent };
}

/** For the data export: { band, birthYear, birthMonth, answeredAt, setBy } or null. */
export function exportAge(mobile) {
  const a = userRecord(mobile)?.age;
  if (!a || !BANDS.includes(a.band)) return null;
  return { band: bandOf(mobile), birthYear: a.y ?? null, birthMonth: a.m ?? null, answeredAt: a.at || null, setBy: a.by || 'self' };
}
/** For the data export: { at, version, relation, parentBirthYear, method, parentNumber } or null. The parent's number itself is never kept. */
export function exportConsent(mobile) {
  const c = userRecord(mobile)?.consent;
  if (!c || typeof c !== 'object' || !c.at) return null;
  return { at: c.at, version: c.version || '', relation: c.relation || 'unknown', parentBirthYear: c.parentBirthYear ?? null, method: c.method || 'otp', parentNumber: 'kept only as a one-way fingerprint' };
}

// DPDP consent log: what each account agreed to, for which purpose, to which version of the notice, and when.
//
// Stored in the users record (users.json, never the cloud document), newest last:
//   users[m].consents = [{ purpose: 'service'|'memory'|'analytics'|'vision', granted: true|false, version, at, source }]
// Because it lives in the users record it goes with the account: account deletion removes it (account.js removeUser +
// users.json.bak scrub), and the data export lists it (account.js). Nothing else keeps a copy.
//
// Purposes:
//   service    required: "I have read the Privacy Notice and agree to Bolo using my data to run the service".
//              Withdrawing it means "stop using my data at all": the answer tells the app to delete the account (useDelete: true).
//   memory     optional: Kai remembers things about the learner (server/memory.js). OFF unless granted.
//   analytics  optional: anonymous usage counting (server/events.js). OFF unless granted.
//   vision     optional: photos scanned with the camera go to an outside AI (Cloudflare). Asked on the camera screen, with its own version
//              (VISION_CONSENT_VERSION) so that changed camera wording asks again without asking everyone to re-accept the whole notice.
// An account with no record for a purpose has NOT consented to it (older accounts too).
//
//   GET  /api/consents   signed in -> { version, needed, consents: { service, memory, analytics }, history: [...] }
//   POST /api/consents   signed in, { purpose, granted } or { consents: { service?, memory?, analytics? } }
//                        -> the same shape as GET, plus useDelete: true when 'service' was withdrawn
//
// Other modules react to a change (memory clears its facts, events stops counting) through onConsentChange().
import { flushUsers, limit, requireAuth, userRecord } from './auth.js';

/** The version of the Privacy Notice text a consent is given to. Change it when the notice changes in a way people must agree to again. */
export const CONSENT_VERSION = String(process.env.PRIVACY_NOTICE_VERSION || '2026-12-v1').trim().slice(0, 40) || '2026-12-v1';
export const PURPOSES = ['service', 'memory', 'analytics', 'vision'];
/** The version of the camera consent wording (src/locales/vision.ts 'vision.consent.*'). Change it when that wording changes in substance. */
export const VISION_CONSENT_VERSION = '2026-12-camera-1';
const versionOf = (purpose) => (purpose === 'vision' ? VISION_CONSENT_VERSION : CONSENT_VERSION);
const SOURCES = ['signup', 'login', 'sheet', 'settings', 'camera'];
const MAX_HISTORY = 60;                       // per account; the oldest rows go first (the newest per purpose always stays)

const rows = (mobile) => { const c = userRecord(mobile)?.consents; return Array.isArray(c) ? c : []; };

/** The newest record for one purpose, or null when the account never answered it. */
export function latestConsent(mobile, purpose) {
  const list = rows(mobile);
  for (let i = list.length - 1; i >= 0; i--) if (list[i]?.purpose === purpose) return list[i];
  return null;
}
/** True only when the newest answer for this purpose is a yes. No answer = no. */
export const consented = (mobile, purpose) => latestConsent(mobile, purpose)?.granted === true;

/** True only for a yes to the camera wording of today. */
export function visionConsented(mobile) {
  const c = latestConsent(mobile, 'vision');
  return c?.granted === true && c.version === VISION_CONSENT_VERSION;
}

/** { service, memory, analytics, vision } as booleans. */
export function consentFlags(mobile) {
  return Object.fromEntries(PURPOSES.map((p) => [p, consented(mobile, p)]));
}
/** The GET answer. `needed` = the required 'service' consent is missing or was given to an older notice version. */
export function consentState(mobile) {
  const s = latestConsent(mobile, 'service');
  return { version: CONSENT_VERSION, needed: !(s?.granted === true && s.version === CONSENT_VERSION), consents: consentFlags(mobile), history: exportConsents(mobile) };
}

// ---------------------------------------------------------------- change hooks
// `var` on purpose: events.js and memory.js register at load time, and in an import cycle (auth.js <-> events.js) they can run
// before this file's body has; a `var` is already there (undefined) then, a `const` would throw.
// eslint-disable-next-line no-var
var hooks;
/** fn(mobile, purpose, granted) runs after a change was saved (awaited; a failing hook is logged, never undoes the record). */
export function onConsentChange(fn) { (hooks ||= []).push(fn); }

/**
 * Saves answers. entries = [{ purpose, granted }]. Unknown purposes are ignored. A row is written even when the answer did not
 * change (it is the proof of when it was given again). Returns the purposes whose yes/no changed. Throws when users.json could
 * not be written (the rows are taken back first). `effects: false` skips the hooks (a caller that already did the work itself).
 */
export async function recordConsents(mobile, entries, { source = 'settings', effects = true, now = Date.now() } = {}) {
  const u = userRecord(mobile);
  if (!u) return null;
  const clean = (Array.isArray(entries) ? entries : []).filter((e) => e && PURPOSES.includes(e.purpose) && typeof e.granted === 'boolean');
  if (!clean.length) return [];
  const before = Array.isArray(u.consents) ? u.consents : undefined;
  const was = consentFlags(mobile);
  const at = new Date(now).toISOString();
  const add = clean.map((e) => ({ purpose: e.purpose, granted: e.granted, version: versionOf(e.purpose), at, source: SOURCES.includes(source) ? source : 'settings' }));
  u.consents = trim([...(before || []), ...add]);
  try { await flushUsers(); } catch (e) { if (before === undefined) delete u.consents; else u.consents = before; throw e; }
  const changed = [...new Set(clean.filter((e) => was[e.purpose] !== e.granted).map((e) => e.purpose))];
  if (effects) {
    for (const p of changed) for (const fn of hooks || []) {
      try { await fn(mobile, p, consented(mobile, p)); } catch (e) { console.error(`consent hook ${p} failed`, e?.message); }
    }
  }
  return changed;
}
/** Keeps at most MAX_HISTORY rows, but never drops the newest row of a purpose. */
function trim(list) {
  if (list.length <= MAX_HISTORY) return list;
  const keep = new Set(PURPOSES.map((p) => { for (let i = list.length - 1; i >= 0; i--) if (list[i].purpose === p) return i; return -1; }));
  let drop = list.length - MAX_HISTORY;
  return list.filter((_, i) => { if (drop > 0 && !keep.has(i)) { drop--; return false; } return true; });
}

/**
 * The choices sent with sign-in (POST /api/auth/otp/verify { consents: { service, memory, analytics } }), as entries.
 * The required one counts only as a yes. An optional box left unticked is written as a "no" for a NEW account only:
 * for an account that exists, an empty box is not a withdrawal (what they chose in Privacy stays). null when nothing usable was sent.
 */
export function signInEntries(raw, isNew) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = [];
  if (raw.service === true) out.push({ purpose: 'service', granted: true });
  for (const p of ['memory', 'analytics']) {
    if (raw[p] === true) out.push({ purpose: p, granted: true });
    else if (raw[p] === false && isNew) out.push({ purpose: p, granted: false });
  }
  return out.length ? out : null;
}

/** For the data export: every row, oldest first (a copy). */
export function exportConsents(mobile) {
  return rows(mobile).map((r) => ({ purpose: r.purpose, granted: r.granted, version: r.version, at: r.at, source: r.source || '' }));
}

// ---------------------------------------------------------------- routes
export function mountConsents(app) {
  const auth = requireAuth(true);
  const noStore = (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); };
  app.get('/api/consents', auth, noStore, limit('consentsread', 60), (req, res) => res.json(consentState(req.user.mobile)));
  app.post('/api/consents', auth, noStore, limit('consentswrite', 20), async (req, res) => {
    const b = req.body || {};
    let entries;
    if (b.consents && typeof b.consents === 'object' && !Array.isArray(b.consents)) {
      entries = PURPOSES.filter((p) => typeof b.consents[p] === 'boolean').map((p) => ({ purpose: p, granted: b.consents[p] }));
    } else entries = [{ purpose: b.purpose, granted: b.granted }];
    if (!entries.length || entries.some((e) => !PURPOSES.includes(e.purpose) || typeof e.granted !== 'boolean')) return res.status(400).json({ error: 'BAD_REQUEST' });
    const source = SOURCES.includes(b.source) ? b.source : 'settings';
    try {
      if ((await recordConsents(req.user.mobile, entries, { source })) === null) return res.status(401).json({ error: 'SIGN_IN' });
    } catch (e) { console.error('consents: users.json was not written', e.message); return res.status(500).json({ error: 'SERVER' }); }
    // Withdrawing the service consent: Bolo cannot run without using the data, so the app offers account deletion (POST /api/account/delete).
    const useDelete = entries.some((e) => e.purpose === 'service' && e.granted === false);
    res.json({ ...consentState(req.user.mobile), ...(useDelete ? { useDelete: true } : {}) });
  });
}

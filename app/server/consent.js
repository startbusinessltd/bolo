// FEAT-007 milestone M2: a parent's consent for a 13-17 account, by an OTP sent to the parent's own phone
// (docs/features/FEAT-007-PLAN.md, section 3).
//
//   POST /api/me/consent/send    signed in, 13-17, no consent yet. { parentMobile, declared: true, parentBirthYear } -> { ok, resendIn, devCode? }
//        declared = the parent ticked "I am this child's parent or legal guardian and I am 18 or older"; parentBirthYear = their own
//        birth year (4 digits; refused when that makes them under 18 this year)
//        400 BAD_NUMBER | SAME_NUMBER | DECLARATION_REQUIRED | BAD_YEAR | PARENT_TOO_YOUNG, 409 NOT_NEEDED | PARENT_LIMIT, 429 TOO_MANY { retryIn }, 502/503 SMS_FAILED (nothing is kept)
//        limits: per child 30 s between codes, 3 per 15 min, 6 per day; per parent number 5 per day; per IP 30 per hour
//   POST /api/me/consent/verify  same. { code, textVersion } -> { age: AgeInfo }
//        400 EXPIRED | WRONG_CODE, 409 NOT_NEEDED | CONSENT_TEXT_OLD | PARENT_LIMIT, 429 TOO_MANY (10 per 15 min, or 5 wrong tries)
//
// With AGE_GATE off every /api/me/consent/* path answers 404 NOT_FOUND (as if it did not exist).
// Codes: 6 digits, 5 minutes, 5 tries, kept in memory only (a restart just means "send again") and only as a keyed HMAC.
// The parent's number is never written anywhere: the consent record holds fingerprint('parent:' + number) (age.js recordConsent),
// and the in-memory counters use the same fingerprint. OTP_TEST_MOBILE / OTP_TEST_CODE work for a parent number too (nothing is sent).
// Every code sent writes one anonymous `consent_sms` event (no person, no number), so the SMS cost can be counted.
// BOLO_TEST_CONSENT_TTL_MS (tests only, ignored in production) shortens the 5 minutes.
import crypto from 'node:crypto';
import { deliverCode, fingerprint, national, otpTestCode, requireAuth } from './auth.js';
import { ageSettings, gateOn, getAgeInfo, istMonth, needsConsent, parentChildCount, recordConsent } from './age.js';
import { track } from './events.js';

const PROD = process.env.NODE_ENV === 'production';
const RESEND_S = 30;
const MIN = 60 * 1000;
const WINDOW_MS = 15 * MIN;
const DAY_MS = 24 * 60 * MIN;
const HOUR_MS = 60 * MIN;
const CHILD_WINDOW_MAX = 3;      // per child per 15 minutes
const CHILD_DAY_MAX = 6;         // per child per day
const PARENT_DAY_MAX = 5;        // per parent number per day
const IP_MAX = 30;               // per IP per hour
const MAX_TRIES = 5;
const VERIFY_MAX = 10;           // verify calls per child per 15 minutes
/** The life of a code: 5 minutes, or BOLO_TEST_CONSENT_TTL_MS outside production (tests only). */
const ttlMs = () => { const t = Number(process.env.BOLO_TEST_CONSENT_TTL_MS); return !PROD && Number.isInteger(t) && t > 0 ? t : 5 * MIN; };

// ---------------------------------------------------------------- memory only
const pending = new Map();       // child mobile -> { hash, parentHash, exp, tries, parentBirthYear }
const childSends = new Map();    // child mobile -> [timestamps] (last day)
const parentSends = new Map();   // parent fingerprint -> [timestamps] (last day)
const ipSends = new Map();       // ip -> [timestamps] (last hour)
const verifies = new Map();      // child mobile -> [timestamps] (last 15 minutes)
setInterval(() => {
  const now = Date.now();
  for (const [k, e] of pending) if (e.exp < now) pending.delete(k);
  const prune = (m, ms) => { for (const [k, a] of m) { const b = a.filter((t) => now - t < ms); if (b.length) m.set(k, b); else m.delete(k); } };
  prune(childSends, DAY_MS); prune(parentSends, DAY_MS); prune(ipSends, HOUR_MS); prune(verifies, WINDOW_MS);
}, 60000).unref();

/** The parent must be at least this old (their own birth year, India time). */
const ADULT_PARENT = 18;
/** A 4-digit birth year a living adult could have, else null. */
const parentYear = (v) => { const y = typeof v === 'number' ? v : typeof v === 'string' && /^\d{4}$/.test(v.trim()) ? Number(v.trim()) : NaN; return Number.isInteger(y) && y >= istMonth().y - 120 && y <= istMonth().y ? y : null; };
/**
 * How the parent is checked: PARENT_VERIFY (age.js ageSettings().parentVerify). Only 'otp' exists: an SMS code to the parent's own phone
 * plus the declaration and birth year above.
 * HOOK for a verified-identity check (for example PARENT_VERIFY=digilocker, a DigiLocker age/identity token of the parent): it would be
 * asked for in /send, checked in /verify before recordConsent, and its method name stored in the consent record. Not built: no vendor.
 * Any other value is treated as 'otp' (with one warning in the log), so a typo can never switch parent consent off.
 */
let warned = false;
function verifyMethod() {
  const m = ageSettings().parentVerify;
  if (m !== 'otp' && !warned) { warned = true; console.warn(`consent: PARENT_VERIFY=${m} is not built yet, using otp`); }
  return 'otp';
}
const codeHash = (child, parentHash, code) => fingerprint(`consent-code:${child}:${parentHash}:${code}`);
const safeEq = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const recent = (m, k, ms, now) => (m.get(k) || []).filter((t) => now - t < ms);
const tooMany = (res, ms) => res.status(429).json({ error: 'TOO_MANY', retryIn: Math.max(1, Math.ceil(ms / 1000)) });
/** Removes one timestamp that was reserved for a send that then failed. */
const unreserve = (m, k, t) => { const a = m.get(k); if (!a) return; const i = a.lastIndexOf(t); if (i >= 0) a.splice(i, 1); if (!a.length) m.delete(k); };
const digits = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '').slice(0, 32).replace(/\D/g, '');

/** Account deletion: forgets this account's pending code and its counters (memory only, synchronous, safe to call twice). */
// consent codes sent today (India time), for the admin card; memory only, resets on restart
const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
let smsDay = ''; let smsToday = 0;
export const consentSmsToday = () => (smsDay === istToday() ? smsToday : 0);

export async function eraseConsent(mobile) {
  if (typeof mobile !== 'string' || !mobile) return;
  pending.delete(mobile);
  childSends.delete(mobile);
  verifies.delete(mobile);
  // per-parent and per-IP counters are keyed by the parent's fingerprint / the IP, not by this account: they protect the parent
  // from repeated texts and stay (memory only, gone within a day).
}

export function mountConsent(app) {
  const on = (_req, res, next) => (gateOn() ? next() : res.status(404).json({ error: 'NOT_FOUND' }));
  const auth = requireAuth(true);
  const noStore = (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); };

  app.post('/api/me/consent/send', on, auth, noStore, async (req, res) => {
    const child = req.user.mobile;
    if (!needsConsent(child)) return res.status(409).json({ error: 'NOT_NEEDED' });
    const parent = national(req.body?.parentMobile);
    if (!parent) return res.status(400).json({ error: 'BAD_NUMBER' });
    if (parent === child) return res.status(400).json({ error: 'SAME_NUMBER' });
    // the parent's own declaration, checked before any SMS is paid for
    if (req.body?.declared !== true) return res.status(400).json({ error: 'DECLARATION_REQUIRED' });
    const parentBirthYear = parentYear(req.body?.parentBirthYear);
    if (parentBirthYear === null) return res.status(400).json({ error: 'BAD_YEAR' });
    if (istMonth().y - parentBirthYear < ADULT_PARENT) return res.status(400).json({ error: 'PARENT_TOO_YOUNG' });
    verifyMethod();
    const parentHash = fingerprint(`parent:${parent}`);
    if (parentChildCount(parentHash) >= ageSettings().parentMaxChildren) return res.status(409).json({ error: 'PARENT_LIMIT' });

    const now = Date.now();
    const cs = recent(childSends, child, DAY_MS, now);
    const last = cs.length ? cs[cs.length - 1] : 0;
    if (last && now - last < RESEND_S * 1000) return tooMany(res, RESEND_S * 1000 - (now - last));
    const inWindow = cs.filter((t) => now - t < WINDOW_MS);
    if (inWindow.length >= CHILD_WINDOW_MAX) return tooMany(res, WINDOW_MS - (now - inWindow[0]));
    if (cs.length >= CHILD_DAY_MAX) return tooMany(res, DAY_MS - (now - cs[0]));
    const ps = recent(parentSends, parentHash, DAY_MS, now);
    if (ps.length >= PARENT_DAY_MAX) return tooMany(res, DAY_MS - (now - ps[0]));
    const ip = req.ip || 'x';
    const is = recent(ipSends, ip, HOUR_MS, now);
    if (is.length >= IP_MAX) return tooMany(res, HOUR_MS - (now - is[0]));

    // reserve the slot before the SMS call, so two sends at the same moment cannot both pass; undone if the SMS fails
    childSends.set(child, [...cs, now]); parentSends.set(parentHash, [...ps, now]); ipSends.set(ip, [...is, now]);
    const code = otpTestCode(parent) || String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    let sent;
    try { sent = await deliverCode(parent, code, 'consent'); } catch { sent = { ok: false, status: 502, error: 'SMS_FAILED' }; }
    if (!sent.ok) {
      unreserve(childSends, child, now); unreserve(parentSends, parentHash, now); unreserve(ipSends, ip, now);
      return res.status(sent.status || 502).json({ error: sent.error || 'SMS_FAILED' });
    }
    // one live code per child: a new code replaces the one before it (and its tries)
    pending.set(child, { hash: codeHash(child, parentHash, code), parentHash, exp: now + ttlMs(), tries: 0, parentBirthYear });
    { const d = istToday(); if (d !== smsDay) { smsDay = d; smsToday = 0; } smsToday++; }
    track('consent_sms', { ok: true });                                 // anonymous: no person, no number (SMS cost)
    res.json({ ok: true, resendIn: RESEND_S, ...(sent.devCode ? { devCode: sent.devCode } : {}) });
  });

  app.post('/api/me/consent/verify', on, auth, noStore, async (req, res) => {
    const child = req.user.mobile;
    const now = Date.now();
    const vs = recent(verifies, child, WINDOW_MS, now);
    if (vs.length >= VERIFY_MAX) return tooMany(res, WINDOW_MS - (now - vs[0]));
    vs.push(now); verifies.set(child, vs);

    if (!needsConsent(child)) return res.status(409).json({ error: 'NOT_NEEDED' });
    const textVersion = typeof req.body?.textVersion === 'string' ? req.body.textVersion.trim().slice(0, 60) : '';
    const { consentVersion, parentMaxChildren } = ageSettings();
    if (textVersion !== consentVersion) return res.status(409).json({ error: 'CONSENT_TEXT_OLD' });
    const e = pending.get(child);
    if (!e || e.exp <= now) { if (e) pending.delete(child); return res.status(400).json({ error: 'EXPIRED' }); }
    if (e.tries >= MAX_TRIES) {
      const last = (childSends.get(child) || []).at(-1) || 0;
      return tooMany(res, RESEND_S * 1000 - (now - last));      // this code is dead: ask for a new one
    }
    e.tries++;
    const code = digits(req.body?.code);
    if (code.length !== 6 || !safeEq(e.hash, codeHash(child, e.parentHash, code))) return res.status(400).json({ error: 'WRONG_CODE' });
    if (parentChildCount(e.parentHash) >= parentMaxChildren) { pending.delete(child); return res.status(409).json({ error: 'PARENT_LIMIT' }); }
    pending.delete(child);                                      // one use only
    try {
      const proof = { relation: 'parent_or_guardian', parentBirthYear: e.parentBirthYear, method: `${verifyMethod()}+declaration` };
      if (!(await recordConsent(child, e.parentHash, consentVersion, Date.now(), proof))) return res.status(401).json({ error: 'SIGN_IN' });
    } catch (err) {
      console.error('consent: users.json was not written', err.message);
      if (!pending.has(child)) pending.set(child, e);           // the code stays usable for a retry
      return res.status(500).json({ error: 'SERVER' });
    }
    res.json({ age: getAgeInfo(child) });
  });

  // any other /api/me/consent/* path: the same answer as a path no route answers
  app.all(/^\/api\/me\/consent(\/.*)?$/i, (_req, res) => res.status(404).json({ error: 'NOT_FOUND' }));
}

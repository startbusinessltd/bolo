// Sign-in for Bolo: Indian mobile number + 6-digit SMS code (Fast2SMS DLT route, the same BSoft sender and template
// the other BSoft apps use). Accounts live in a small JSON file; sessions are signed tokens (no session table).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA, jsonStore } from './store.js';
import { recordLogin, recordUse } from './admin.js';
import { track } from './events.js';
import { consentFlags, recordConsents, signInEntries } from './consentlog.js';
import { opsAlert } from './ops.js';

const PROD = process.env.NODE_ENV === 'production';
const SECRET_FILE = path.join(DATA, '.secret');

function loadSecret() {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  let kept = null;
  try { kept = fs.readFileSync(SECRET_FILE, 'utf8').trim(); } catch (e) {
    if (e.code !== 'ENOENT') { console.error(`SECRET FILE UNREADABLE: ${SECRET_FILE} (${e.code || e.message}). Not starting.`); throw e; }
  }
  // a cut-short secret would sign tokens anyone can forge; a silent new one would sign every account out
  if (kept !== null && kept.length < 32) { console.error(`SECRET FILE DAMAGED: ${SECRET_FILE} is too short. Restore it, or delete it (that signs every account out). Not starting.`); throw new Error('.secret is damaged'); }
  if (kept) return kept;
  const s = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_FILE, s, { mode: 0o600 });
  return s;
}
const SECRET = loadSecret();
export const AUTH_REQUIRED = (process.env.AUTH_REQUIRED || (PROD ? 'true' : 'false')) === 'true';

const SMS = {
  key: (process.env.FAST2SMS_API_KEY || '').trim(),
  sender: process.env.FAST2SMS_SENDER_ID || 'BSOFT',
  message: process.env.FAST2SMS_DLT_MESSAGE_ID || '230863',
  variables: process.env.FAST2SMS_VARIABLES || '{otp}|5',
  url: process.env.FAST2SMS_URL || 'https://www.fast2sms.com/dev/bulkV2',
};
const TEST_MOBILE = (process.env.OTP_TEST_MOBILE || '').trim();     // one demo number with a fixed code (store review, smoke tests)
const TEST_CODE = (process.env.OTP_TEST_CODE || '').trim();
const TTL_MS = 5 * 60 * 1000;
const RESEND_S = 30;
const MAX_SENDS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_TRIES = 5;
const IP_MAX = 30;
const IP_WINDOW_MS = 60 * 60 * 1000;
const TOKEN_DAYS = 180;

// ---------------------------------------------------------------- users (store.js: atomic, a damaged file is never overwritten)
const userDb = jsonStore('users.json', {});
const users = userDb.data;
const saveUsers = () => userDb.flush();                    // an account change is answered only once it is on disk

// ---------------------------------------------------------------- helpers
const mask = (m) => `${m.slice(0, 2)}xxxxxx${m.slice(-2)}`;
export function national(input) {
  // a string (or a plain number); an array or an object is not a phone number
  const raw = typeof input === 'string' ? input : typeof input === 'number' && Number.isFinite(input) ? String(input) : '';
  let d = raw.slice(0, 32).replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}
const hmac = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
/** A one-way fingerprint of `s` keyed with the server secret (hex). The same input gives the same answer; without the secret it cannot be reversed or guessed. */
export const fingerprint = (s) => crypto.createHmac('sha256', SECRET).update(`fp:${s}`).digest('hex');
const safeEq = (a, b) => { const x = Buffer.from(a); const y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function sign(mobile) {
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ m: mobile, v: users[mobile]?.v || 0, iat: now, exp: now + TOKEN_DAYS * 86400 })).toString('base64url');
  return `${body}.${hmac(body)}`;
}
export function verifyToken(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig || !safeEq(sig, hmac(body))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    const u = users[p.m];
    if (!u || p.exp < Date.now() / 1000 || (u.v || 0) !== p.v) return null;
    // a token from before the account was (re)created is dead: a deleted account's old tokens must not wake up when the same number signs up again
    if (u.createdAt && p.iat < Math.floor(Date.parse(u.createdAt) / 1000)) return null;
    return { mobile: p.m, name: u.name || '' };
  } catch { return null; }
}

// ---------------------------------------------------------------- account events
// Other modules (community.js) react to a sign-out or a new real name without auth.js importing them.
const hooks = { signout: [], name: [] };
/** Subscribe to 'signout' (mobile) or 'name' (mobile, name). */
export function onAuth(event, fn) { hooks[event].push(fn); }
function emit(event, ...args) { for (const fn of hooks[event]) { try { fn(...args); } catch (e) { console.error(`auth ${event} hook failed`, e.message); } } }

// ---------------------------------------------------------------- codes (memory only; a restart just means "send again")
// mobile -> { sentAt, sends: [timestamps], list: [{ sid, hash, exp, tries }] }
// A code asked for with { bind: true } gets a random `sid` that only the asking client knows. It can be checked only
// with that sid and has its own 5 tries, so somebody else guessing codes for the number, or asking for a new code,
// cannot void it. A code asked for without bind (older apps) behaves as before: the newest one, 5 tries per number.
const codes = new Map();
const ipSends = new Map();    // ip -> [timestamps]
setInterval(() => {
  const now = Date.now();
  for (const [k, c] of codes) if (c.list.every((e) => e.exp < now) && c.sends.every((t) => now - t > WINDOW_MS)) codes.delete(k);
  for (const [k, a] of ipSends) if (a.every((t) => now - t > IP_WINDOW_MS)) ipSends.delete(k);
}, 60000).unref();

async function sendSms(mobile, code, kind = 'login') {
  // FEAT-007: a parent-consent code may use its own DLT template (FAST2SMS_CONSENT_MESSAGE_ID); until it is approved, the sign-in one
  const message = kind === 'consent' ? ((process.env.FAST2SMS_CONSENT_MESSAGE_ID || '').trim() || SMS.message) : SMS.message;
  const q = new URLSearchParams({ authorization: SMS.key, flash: '0', numbers: mobile, route: 'dlt', sender_id: SMS.sender, message, variables_values: SMS.variables.replace('{otp}', code).replace('{minutes}', '5') });
  try {
    // the key travels in the query string (Fast2SMS has no header form on this route), so the URL is never logged
    const r = await fetch(`${SMS.url}?${q}`, { headers: { 'cache-control': 'no-cache', Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
    const body = (await r.text()).replace(/\s/g, '');
    const ok = r.ok && body.includes('"return":true');
    console.log(`${kind === 'login' ? 'otp' : kind} sms ${ok ? 'sent' : 'FAILED'} to=${mask(mobile)} status=${r.status}${ok ? '' : ` body=${body.slice(0, 120)}`}`);
    return ok;
  } catch (e) { console.log(`${kind === 'login' ? 'otp' : kind} sms FAILED to=${mask(mobile)} ${e.name}`); return false; }
}

// Global SMS cap (cost protection): at most SMS_DAILY_CAP real OTP / consent texts per India day for the whole app (default 500, 0 = off).
// Counted in sms-usage.json (so a restart does not reset it). The dev mode (no Fast2SMS key) and the fixed-code demo number send nothing and are not counted.
// At 80% and at 100% one ops alert per day. The per-number and per-IP limits stay as they are.
const smsDb = jsonStore('sms-usage.json', {});                // { day, n, a80, a100 }
const smsDay = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
export const smsCap = () => { const raw = String(process.env.SMS_DAILY_CAP ?? '').trim(); const v = Number(raw); return raw !== '' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 500; };
/** Today's count against the cap (for tests and the admin). */
export function smsToday() { const d = smsDay(); if (smsDb.data.day !== d) return { day: d, n: 0, cap: smsCap() }; return { day: d, n: smsDb.data.n || 0, cap: smsCap() }; }
/** Reserves one SMS of today's cap. false = the cap is reached (nothing reserved). */
function takeSms() {
  const cap = smsCap(); const d = smsDay();
  if (smsDb.data.day !== d) { smsDb.data.day = d; smsDb.data.n = 0; smsDb.data.a80 = false; smsDb.data.a100 = false; }
  if (!cap) return true;
  const n = smsDb.data.n || 0;
  if (n >= cap) {
    if (!smsDb.data.a100) { smsDb.data.a100 = true; smsDb.save(); void opsAlert('sms-cap', `SMS cap reached: ${cap} sign-in texts were sent today (SMS_DAILY_CAP). New sign-in codes are refused until midnight India time.`, { bypassCap: true }); }
    return false;
  }
  smsDb.data.n = n + 1; smsDb.save();
  if (smsDb.data.n >= Math.ceil(cap * 0.8) && !smsDb.data.a80) { smsDb.data.a80 = true; void opsAlert('sms-cap-80', `SMS cap warning: ${smsDb.data.n} of ${cap} sign-in texts used today (80%). At the cap new codes are refused until midnight India time.`, { bypassCap: true }); }
  return true;
}

/** The fixed code of the one demo number (OTP_TEST_MOBILE + OTP_TEST_CODE), or '' for any other number. Nothing is ever sent to it. */
export const otpTestCode = (mobile) => (TEST_MOBILE && TEST_CODE && mobile === TEST_MOBILE ? TEST_CODE : '');

/**
 * Sends a 6-digit code by SMS, the one way every code leaves this server. `kind`: 'login' (sign-in) | 'consent' (FEAT-007 parent consent).
 * The demo number with its own fixed code: nothing is sent. With FAST2SMS_API_KEY: a real SMS. Without it, outside production: nothing is
 * sent and the code comes back as `devCode` (and is logged). In production without a key: refused.
 * Returns { ok: true, devCode? } | { ok: false, status: 502 | 503, error: 'SMS_FAILED' } | { ok: false, status: 429, error: 'SMS_BUSY' } (the global daily cap).
 */
export async function deliverCode(mobile, code, kind = 'login') {
  if (otpTestCode(mobile) && code === otpTestCode(mobile)) return { ok: true };              // fixed code, nothing is sent
  if (SMS.key && !takeSms()) return { ok: false, status: 429, error: 'SMS_BUSY' };
  if (SMS.key) return (await sendSms(mobile, code, kind)) ? { ok: true } : { ok: false, status: 502, error: 'SMS_FAILED' };
  if (!PROD) { console.log(`${kind === 'login' ? 'otp' : `${kind} code`} DEV code for ${mask(mobile)}: ${code}`); return { ok: true, devCode: code }; }
  return { ok: false, status: 503, error: 'SMS_FAILED' };
}

/** Express guard. `always` = even when AUTH_REQUIRED is off (the account endpoints themselves). */
export function requireAuth(always = false) {
  return (req, res, next) => {
    const h = req.headers.authorization || '';
    const user = h.startsWith('Bearer ') ? verifyToken(h.slice(7)) : null;
    if (user) { req.user = user; recordUse(user.mobile); return next(); }
    if (!always && !AUTH_REQUIRED) return next();
    res.status(401).json({ error: 'SIGN_IN' });
  };
}

/** Simple per-account (or per-IP) limiter for the costly endpoints. */
export function limit(name, max, windowMs = 60000) {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (a.every((t) => now - t > windowMs)) hits.delete(k); }, windowMs).unref();
  return (req, res, next) => {
    const k = `${name}:${req.user?.mobile || req.ip}`;
    const now = Date.now();
    const a = (hits.get(k) || []).filter((t) => now - t < windowMs);
    if (a.length >= max) return res.status(429).json({ error: 'TOO_MANY', retryIn: Math.ceil((windowMs - (now - a[0])) / 1000) });
    a.push(now); hits.set(k, a); next();
  };
}

export function mountAuth(app) {
  app.post('/api/auth/otp/send', async (req, res) => {
    const mobile = national(req.body.mobile);
    if (!mobile) return res.status(400).json({ error: 'BAD_NUMBER' });
    const now = Date.now();
    const c = codes.get(mobile) || { sends: [], list: [] };
    c.sends = c.sends.filter((t) => now - t < WINDOW_MS);
    const wait = c.sentAt ? RESEND_S - Math.floor((now - c.sentAt) / 1000) : 0;
    if (wait > 0) return res.status(429).json({ error: 'TOO_MANY', retryIn: wait });
    if (c.sends.length >= MAX_SENDS) return res.status(429).json({ error: 'TOO_MANY', retryIn: Math.ceil((WINDOW_MS - (now - c.sends[0])) / 1000) });
    const ip = req.ip || 'x';
    const ips = (ipSends.get(ip) || []).filter((t) => now - t < IP_WINDOW_MS);
    if (ips.length >= IP_MAX) return res.status(429).json({ error: 'TOO_MANY', retryIn: 600 });

    const code = otpTestCode(mobile) || String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    const sent = await deliverCode(mobile, code, 'login');
    if (!sent.ok) return res.status(sent.status).json({ error: sent.error });
    const devCode = sent.devCode;

    const sid = req.body.bind === true ? crypto.randomBytes(12).toString('base64url') : '';
    // bound codes stay valid next to each other until they expire (at most MAX_SENDS exist); an unbound one replaces the unbound one before it
    c.list = [...c.list.filter((e) => e.exp > now && e.sid), { sid, hash: hmac(`${mobile}:${code}`), exp: now + TTL_MS, tries: 0 }];
    c.sentAt = now; c.sends.push(now);
    codes.set(mobile, c); ips.push(now); ipSends.set(ip, ips);
    res.json({ ok: true, resendIn: RESEND_S, ...(sid ? { sid } : {}), ...(devCode ? { devCode } : {}) });
  });

  app.post('/api/auth/otp/verify', async (req, res) => {
    const mobile = national(req.body.mobile);
    const given = req.body.code;
    const code = (typeof given === 'string' ? given : typeof given === 'number' && Number.isFinite(given) ? String(given) : '').slice(0, 32).replace(/\D/g, '');
    const sid = typeof req.body.sid === 'string' ? req.body.sid.slice(0, 64) : '';
    if (!mobile) return res.status(400).json({ error: 'BAD_NUMBER' });
    const c = codes.get(mobile);
    const live = (c?.list || []).filter((x) => x.exp > Date.now());
    const e = sid ? live.find((x) => x.sid && safeEq(x.sid, sid)) : live.filter((x) => !x.sid).pop();
    if (!e) return res.status(400).json({ error: 'EXPIRED' });
    if (e.tries >= MAX_TRIES) return res.status(429).json({ error: 'TOO_MANY', retryIn: RESEND_S });
    e.tries++;
    if (code.length !== 6 || !safeEq(e.hash, hmac(`${mobile}:${code}`))) return res.status(400).json({ error: 'WRONG_CODE' });
    c.list = [];                                            // one use only: every pending code of the number ends with the sign-in
    const isNew = !users[mobile];
    const now = new Date().toISOString();
    users[mobile] = { name: '', v: 0, createdAt: now, ...users[mobile], lastLoginAt: now };
    // DPDP: the tick-boxes of the sign-in screen ({ consents: { service, memory, analytics } }), saved with the account (consentlog.js)
    // (a returning account that ticked an optional box gets memory / analytics switched on by the hooks there)
    const choices = signInEntries(req.body.consents, isNew);
    if (choices) {
      try { await recordConsents(mobile, choices, { source: isNew ? 'signup' : 'login' }); }
      catch (e) { console.error('sign-in: consent not saved', e.message); }
    }
    await saveUsers();
    recordLogin(mobile, isNew);
    if (isNew) track('signup', {}, { mobile });
    console.log(`sign-in ${mask(mobile)}${isNew ? ' (new)' : ''}`);
    res.json({ token: sign(mobile), user: { mobile, name: users[mobile].name || '', isNew }, consents: consentFlags(mobile) });
  });

  app.post('/api/auth/profile', requireAuth(true), limit('authprofile', 10), async (req, res) => {
    if (req.body.name !== undefined && typeof req.body.name !== 'string') return res.status(400).json({ error: 'BAD_REQUEST' });
    const name = (req.body.name || '').slice(0, 200).replace(/[<>{}\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (name) { users[req.user.mobile].name = name; await saveUsers(); emit('name', req.user.mobile, name); }
    res.json({ ok: true });
  });

  app.post('/api/auth/signout', requireAuth(true), async (req, res) => {
    users[req.user.mobile].v = (users[req.user.mobile].v || 0) + 1;       // every token of this account stops working
    emit('signout', req.user.mobile);                                     // its signaling sockets are closed right away
    await saveUsers();
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth(true), limit('authme', 120), (req, res) => res.json({ user: req.user }));
}

// ---------------------------------------------------------------- account deletion / export
export const hasUser = (mobile) => Object.hasOwn(users, mobile);
/** Removes the account record at once (memory): every token of it stops working. Write it with `await flushUsers()`. */
export function removeUser(mobile) {
  delete users[mobile];
  userDb.scrubBak((v) => { delete v[mobile]; });
}
export const flushUsers = () => userDb.flush();
/** What the account record holds, without anything that signs a session. */
export function exportUser(mobile) {
  const u = users[mobile];
  return u ? { mobile, name: u.name || '', createdAt: u.createdAt || null, lastLoginAt: u.lastLoginAt || null } : null;
}

/** The live account record (the same object users.json is written from), or null. Change it, then `await flushUsers()`. */
export const userRecord = (mobile) => (typeof mobile === 'string' && Object.hasOwn(users, mobile) ? users[mobile] : null);
export const allUsers = () => users;
export const authInfo = () => ({ required: AUTH_REQUIRED, sms: !!SMS.key, users: Object.keys(users).length });

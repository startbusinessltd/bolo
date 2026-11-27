// Sign-in for Bolo: Indian mobile number + 6-digit SMS code (Fast2SMS DLT route, the same BSoft sender and template
// the other BSoft apps use). Accounts live in a small JSON file; sessions are signed tokens (no session table).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PROD = process.env.NODE_ENV === 'production';
const DATA = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(DATA, { recursive: true });
const USERS_FILE = path.join(DATA, 'users.json');
const SECRET_FILE = path.join(DATA, '.secret');

function loadSecret() {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  try { return fs.readFileSync(SECRET_FILE, 'utf8').trim(); } catch { /* first run */ }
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

// ---------------------------------------------------------------- users (tiny JSON store, written atomically)
let users = {};
try { users = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')); } catch { users = {}; }
let saving = Promise.resolve();
function saveUsers() {
  saving = saving.then(async () => {
    const tmp = `${USERS_FILE}.tmp`;
    await fs.promises.writeFile(tmp, JSON.stringify(users), { mode: 0o600 });
    await fs.promises.rename(tmp, USERS_FILE);
  }).catch((e) => console.error('users save failed', e.message));
  return saving;
}

// ---------------------------------------------------------------- helpers
const mask = (m) => `${m.slice(0, 2)}xxxxxx${m.slice(-2)}`;
export function national(input) {
  let d = String(input || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}
const hmac = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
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
const codes = new Map();      // mobile -> { hash, exp, tries, sentAt, sends: [timestamps] }
const ipSends = new Map();    // ip -> [timestamps]
setInterval(() => {
  const now = Date.now();
  for (const [k, c] of codes) if ((c.exp || 0) < now && c.sends.every((t) => now - t > WINDOW_MS)) codes.delete(k);
  for (const [k, a] of ipSends) if (a.every((t) => now - t > IP_WINDOW_MS)) ipSends.delete(k);
}, 60000).unref();

async function sendSms(mobile, code) {
  const q = new URLSearchParams({ authorization: SMS.key, flash: '0', numbers: mobile, route: 'dlt', sender_id: SMS.sender, message: SMS.message, variables_values: SMS.variables.replace('{otp}', code).replace('{minutes}', '5') });
  try {
    // the key travels in the query string (Fast2SMS has no header form on this route), so the URL is never logged
    const r = await fetch(`${SMS.url}?${q}`, { headers: { 'cache-control': 'no-cache', Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
    const body = (await r.text()).replace(/\s/g, '');
    const ok = r.ok && body.includes('"return":true');
    console.log(`otp sms ${ok ? 'sent' : 'FAILED'} to=${mask(mobile)} status=${r.status}${ok ? '' : ` body=${body.slice(0, 120)}`}`);
    return ok;
  } catch (e) { console.log(`otp sms FAILED to=${mask(mobile)} ${e.name}`); return false; }
}

/** Express guard. `always` = even when AUTH_REQUIRED is off (the account endpoints themselves). */
export function requireAuth(always = false) {
  return (req, res, next) => {
    const h = req.headers.authorization || '';
    const user = h.startsWith('Bearer ') ? verifyToken(h.slice(7)) : null;
    if (user) { req.user = user; return next(); }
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
    const mobile = national(req.body?.mobile);
    if (!mobile) return res.status(400).json({ error: 'BAD_NUMBER' });
    const now = Date.now();
    const c = codes.get(mobile) || { sends: [] };
    c.sends = c.sends.filter((t) => now - t < WINDOW_MS);
    const wait = c.sentAt ? RESEND_S - Math.floor((now - c.sentAt) / 1000) : 0;
    if (wait > 0) return res.status(429).json({ error: 'TOO_MANY', retryIn: wait });
    if (c.sends.length >= MAX_SENDS) return res.status(429).json({ error: 'TOO_MANY', retryIn: Math.ceil((WINDOW_MS - (now - c.sends[0])) / 1000) });
    const ip = req.ip || 'x';
    const ips = (ipSends.get(ip) || []).filter((t) => now - t < IP_WINDOW_MS);
    if (ips.length >= IP_MAX) return res.status(429).json({ error: 'TOO_MANY', retryIn: 600 });

    const isTest = !!TEST_MOBILE && !!TEST_CODE && mobile === TEST_MOBILE;
    const code = isTest ? TEST_CODE : String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    let devCode;
    if (isTest) { /* fixed code, nothing is sent */ }
    else if (SMS.key) { if (!(await sendSms(mobile, code))) return res.status(502).json({ error: 'SMS_FAILED' }); }
    else if (!PROD) { devCode = code; console.log(`otp DEV code for ${mask(mobile)}: ${code}`); }
    else return res.status(503).json({ error: 'SMS_FAILED' });

    c.hash = hmac(`${mobile}:${code}`); c.exp = now + TTL_MS; c.tries = 0; c.sentAt = now; c.sends.push(now);
    codes.set(mobile, c); ips.push(now); ipSends.set(ip, ips);
    res.json({ ok: true, resendIn: RESEND_S, ...(devCode ? { devCode } : {}) });
  });

  app.post('/api/auth/otp/verify', async (req, res) => {
    const mobile = national(req.body?.mobile);
    const code = String(req.body?.code || '').replace(/\D/g, '');
    if (!mobile) return res.status(400).json({ error: 'BAD_NUMBER' });
    const c = codes.get(mobile);
    if (!c || !c.hash || c.exp < Date.now()) return res.status(400).json({ error: 'EXPIRED' });
    if (c.tries >= MAX_TRIES) { c.hash = null; return res.status(429).json({ error: 'TOO_MANY', retryIn: RESEND_S }); }
    c.tries++;
    if (code.length !== 6 || !safeEq(c.hash, hmac(`${mobile}:${code}`))) return res.status(400).json({ error: 'WRONG_CODE' });
    c.hash = null;                                          // one use only
    const isNew = !users[mobile];
    const now = new Date().toISOString();
    users[mobile] = { name: '', v: 0, createdAt: now, ...users[mobile], lastLoginAt: now };
    await saveUsers();
    console.log(`sign-in ${mask(mobile)}${isNew ? ' (new)' : ''}`);
    res.json({ token: sign(mobile), user: { mobile, name: users[mobile].name || '', isNew } });
  });

  app.post('/api/auth/profile', requireAuth(true), async (req, res) => {
    const name = String(req.body?.name || '').replace(/[<>{}\\]/g, '').trim().slice(0, 40);
    if (name) { users[req.user.mobile].name = name; await saveUsers(); emit('name', req.user.mobile, name); }
    res.json({ ok: true });
  });

  app.post('/api/auth/signout', requireAuth(true), async (req, res) => {
    users[req.user.mobile].v = (users[req.user.mobile].v || 0) + 1;       // every token of this account stops working
    emit('signout', req.user.mobile);                                     // its signaling sockets are closed right away
    await saveUsers();
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth(true), (req, res) => res.json({ user: req.user }));
}

export const authInfo = () => ({ required: AUTH_REQUIRED, sms: !!SMS.key, users: Object.keys(users).length });

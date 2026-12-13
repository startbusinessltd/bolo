// Bolo admin: the one admin page (adminui.js) and its data routes. Who signed in and who used the app, per India day.
// Page: GET /api/admin (asks for the admin key, kept in the browser). Every data route needs the header X-Admin-Key.
// Safety: a wrong key is counted per IP (10 in 15 minutes, then 429); in production a key under 16 characters switches the admin off;
// every sign-in to the admin and every wrong key is written (hashed IP prefix only, never the key) to admin-access.jsonl.
// Events live in data/activity.json: { logins: [{m, at, isNew}], days: {'YYYY-MM-DD': [mobiles that used the app]} }, 90 days kept.
// Account deletion removes the number from it at once: eraseActivity(), called from server/erase.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PAGE } from './adminui.js';
import { healthExtra, opsConfigured } from './ops.js';
import { budgetStop, usageHistory } from './usage.js';
import { productSummary } from './events.js';
import { voiceSpeed } from './voice-stream.js';
import { DATA, jsonStore } from './store.js';
import { mountLearningAdmin } from './learning/admin/index.js';        // Adaptive Learning admin (M11): the routes load on their first request

const FILE = path.join(DATA, 'activity.json');
const KEEP_DAYS = 90;
const ADMIN_KEY = (process.env.ADMIN_KEY || '').trim();

// activity.json is a jsonStore like every other data file (store.js): a file that exists but cannot be read or parsed
// stops the start (a copy is kept, nothing is overwritten), a good file is copied to activity.json.bak at start, and a
// wanted stop (SIGTERM / SIGINT) writes it like the rest. Writes are atomic and one after the other.
const actStore = jsonStore('activity.json', { logins: [], days: {} });
const act = actStore.data;
if (!Array.isArray(act.logins)) act.logins = [];
if (!act.days || typeof act.days !== 'object' || Array.isArray(act.days)) act.days = {};

/** India date of a moment, e.g. 2026-11-30. */
export const istDay = (t = Date.now()) => new Date(t + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

let dirty = false;
function prune() {
  const cut = Date.now() - KEEP_DAYS * 86400000;
  act.logins = act.logins.filter((e) => Date.parse(e.at) >= cut);
  const cutDay = istDay(cut);
  for (const d of Object.keys(act.days)) if (d < cutDay) delete act.days[d];
}
/** tmp + fsync + rename, like store.js (used for the leftover copies eraseActivity cleans). */
async function writeAtomic(file, text) {
  const tmp = `${file}.tmp`;
  const fh = await fs.promises.open(tmp, 'w', 0o600);
  try { await fh.writeFile(text); await fh.sync(); } finally { await fh.close(); }
  for (let i = 0; ; i++) {
    try { return await fs.promises.rename(tmp, file); } catch (e) {
      if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      await new Promise((r) => setTimeout(r, 25 * (i + 1)));
    }
  }
}
/**
 * Writes activity.json now (old entries pruned first). Throws when the write failed. The 30 s timer, an account deletion
 * and the shutdown all go through the store's one write chain, so two writes never overlap; the text is taken when the
 * write starts, so it always holds the latest memory.
 */
export async function flushActivity() {
  dirty = false;
  prune();
  try { await actStore.flush(); } catch (e) { dirty = true; throw e; }
}
setInterval(() => {
  if (!dirty) return;
  flushActivity().catch((e) => console.error('activity save failed', e.message));
}, 30000).unref();

const caches = [];          // the admin page caches (filled by mountAdmin): emptied when an account is erased

/**
 * Account deletion: every sign-in and every "used the app" day of this number leaves activity.json. Memory changes at once
 * (before the first await), then the file is written at once (not on the 30 s timer) and any leftover temp or backup copy
 * of it is cleaned. The admin's daily numbers are counted from what is left, so the deleted person simply disappears from
 * the history. Throws when the file could not be written (the delete route then answers 500 and can be repeated). Idempotent.
 */
export async function eraseActivity(mobile) {
  if (typeof mobile !== 'string' || !mobile) return { logins: 0, days: 0 };
  const before = act.logins.length;
  act.logins = act.logins.filter((e) => e?.m !== mobile);
  let days = 0;
  for (const d of Object.keys(act.days)) {
    const list = act.days[d];
    if (!Array.isArray(list) || !list.includes(mobile)) continue;
    act.days[d] = list.filter((m) => m !== mobile); days++;
  }
  for (const c of caches) c.clear();
  await flushActivity();
  // copies of the file that may exist next to it: a copy made by hand or by a tool (.bak), a temp left by a crash (.tmp, .tmp-exit)
  for (const ext of ['.bak', '.tmp-exit']) {
    const f = `${FILE}${ext}`;
    try {
      const v = JSON.parse(await fs.promises.readFile(f, 'utf8'));
      if (Array.isArray(v?.logins)) v.logins = v.logins.filter((e) => e?.m !== mobile);
      if (v?.days && typeof v.days === 'object') for (const d of Object.keys(v.days)) if (Array.isArray(v.days[d])) v.days[d] = v.days[d].filter((m) => m !== mobile);
      await writeAtomic(f, JSON.stringify(v));
    } catch (e) {
      if (e.code === 'ENOENT') continue;
      try { await fs.promises.unlink(f); } catch (u) { if (u.code !== 'ENOENT') throw u; }       // unreadable copy: it goes
    }
  }
  return { logins: before - act.logins.length, days };
}

export function recordLogin(mobile, isNew) {
  act.logins.push({ m: mobile, at: new Date().toISOString(), isNew: !!isNew });
  recordUse(mobile);
  dirty = true;
}

export function recordUse(mobile) {
  if (!mobile) return;
  const d = istDay();
  const list = act.days[d] || (act.days[d] = []);
  if (!list.includes(mobile)) { list.push(mobile); dirty = true; }
}

const PROD = process.env.NODE_ENV === 'production';
export const KEY_MIN = 16;
const WEAK = PROD && ADMIN_KEY.length > 0 && ADMIN_KEY.length < KEY_MIN;
if (WEAK) console.warn(`ADMIN_KEY is shorter than ${KEY_MIN} characters: the admin panel is switched off in production until a longer key is set.`);
const FAIL_MAX = Number(process.env.ADMIN_FAIL_MAX) > 0 ? Number(process.env.ADMIN_FAIL_MAX) : 10;
const FAIL_WINDOW_MS = 15 * 60 * 1000;
const CACHE_MS = 10000;

export const keyOk = (k) => {
  if (!ADMIN_KEY || WEAK || !k) return false;
  const a = Buffer.from(String(k)); const b = Buffer.from(ADMIN_KEY);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// ---------------------------------------------------------------- files: newest part only, access log
/** The last complete lines of a file, reading at most `kb` KB from its end (a big log is never read whole). */
export async function tailLines(file, kb = 512) {
  let fh;
  try { fh = await fs.promises.open(file, 'r'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  try {
    const { size } = await fh.stat();
    const len = Math.min(size, kb * 1024);
    const buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, size - len);
    const lines = buf.toString('utf8').split('\n');
    if (size > len) lines.shift();                       // the first line is probably cut
    return lines.filter((l) => l.trim());
  } finally { await fh.close(); }
}
/** JSON objects from lines; a bad line is skipped. */
export const parseLines = (lines) => lines.map((l) => { try { const v = JSON.parse(l); return v && typeof v === 'object' ? v : null; } catch { return null; } }).filter(Boolean);

const ACCESS = path.join(DATA, 'admin-access.jsonl');
const ACCESS_MAX = 512 * 1024;
let accessBusy = Promise.resolve();
const ipTag = (ip) => crypto.createHash('sha256').update(`bolo-admin-ip:${ip}`).digest('hex').slice(0, 8);
/** One line per admin sign-in or wrong key: time, result and a short hash of the IP. Never the key, never the IP itself. */
function accessLog(req, ok, kind) {
  const line = `${JSON.stringify({ at: new Date().toISOString(), ok, kind, who: ipTag(req.ip || '') })}\n`;
  accessBusy = accessBusy.then(async () => {
    try { if ((await fs.promises.stat(ACCESS)).size >= ACCESS_MAX) await fs.promises.rename(ACCESS, `${ACCESS}.1`); } catch { /* no file yet */ }
    await fs.promises.appendFile(ACCESS, line, { mode: 0o600 });
  }).catch((e) => console.error('admin access log failed', e.message));
}

// wrong keys per IP; a right key never clears them
const fails = new Map();
setInterval(() => { const now = Date.now(); for (const [k, a] of fails) if (a.every((t) => now - t > FAIL_WINDOW_MS)) fails.delete(k); }, 60000).unref();

/** Express guard for every admin data route: key set and strong enough, not locked out, key right. */
export function adminGate(req, res, next) {
  if (!ADMIN_KEY) return res.status(401).json({ error: 'BAD_KEY' });
  if (WEAK) return res.status(503).json({ error: 'KEY_WEAK' });
  const ip = req.ip || '';
  const now = Date.now();
  const recent = (fails.get(ip) || []).filter((t) => now - t < FAIL_WINDOW_MS);
  if (recent.length >= FAIL_MAX) return res.status(429).json({ error: 'TOO_MANY', retryIn: Math.ceil((FAIL_WINDOW_MS - (now - recent[0])) / 1000) });
  const sent = req.headers['x-admin-key'];
  if (keyOk(sent)) return next();
  if (sent) { recent.push(now); fails.set(ip, recent); accessLog(req, false, 'wrong_key'); }
  res.status(401).json({ error: 'BAD_KEY' });
}

export const maskMobile = (m) => (typeof m === 'string' && m.length >= 7 ? `${m.slice(0, 2)}xxxx${m.slice(-4)}` : 'xxxx');
export const intIn = (v, def, min, max) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };

/**
 * getUsers: the accounts. sysInfo(): { ai, stt, voice, sms, community } for the System page.
 * statusOf(mobile): { banned, pausedUntil } or null, for the status badge in the People list.
 */
export function mountAdmin(app, getUsers, sysInfo = async () => ({}), statusOf = () => null) {
  // First start with this module: seed each existing account's last sign-in, so the page is not empty on day one.
  if (!act.logins.length && !act.seeded) {
    for (const [m, u] of Object.entries(getUsers())) {
      if (u.lastLoginAt) act.logins.push({ m, at: u.lastLoginAt, isNew: u.createdAt === u.lastLoginAt });
    }
    act.logins.sort((a, b) => a.at.localeCompare(b.at));
    act.seeded = true; dirty = true;
  }
  app.use('/api/admin', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Robots-Tag', 'noindex'); next(); });

  app.get('/api/admin', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    res.end(PAGE);
  });
  // The sign-in screen asks this first: is there a key at all, and is it long enough. Nothing else is revealed.
  app.get('/api/admin/ping', (_req, res) => res.json(WEAK ? { configured: true, weak: true } : { configured: !!ADMIN_KEY }));
  // The sign-in itself: checks the key (through the guard) and writes the "signed in" line of the access log.
  app.post('/api/admin/login', adminGate, (req, res) => { accessLog(req, true, 'signin'); res.json({ ok: true }); });
  mountLearningAdmin(app, { adminGate, maskMobile });

  app.get('/api/admin/access', adminGate, async (req, res) => {
    await accessBusy;   // a sign-in that was just answered must already be in the list
    const n = intIn(req.query.limit, 100, 1, 200);
    const rows = parseLines(await tailLines(ACCESS, 64)).reverse().slice(0, n)
      .map((r) => ({ at: String(r.at || ''), ok: r.ok === true, kind: String(r.kind || ''), who: String(r.who || '').slice(0, 8) }));
    res.json({ rows });
  });

  // The per-day numbers and the people list are built at most once every 10 s per range, however many admins refresh.
  const cache = new Map(); caches.push(cache);
  function build(days) {
    const hit = cache.get(days);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit;
    const users = getUsers();
    const list = [];
    for (let i = 0; i < days; i++) list.push(istDay(Date.now() - i * 86400000));
    const row = new Map(list.map((d) => [d, { signIns: 0, newUsers: 0, set: new Set(), used: (act.days[d] || []).length }]));
    const perUser = new Map();
    let inRangeN = 0; let newN = 0;
    const recent = [];
    for (const e of act.logins) {
      const r = row.get(istDay(Date.parse(e.at)));
      if (!r) continue;
      r.signIns++; r.set.add(e.m); if (e.isNew) { r.newUsers++; newN++; }
      inRangeN++; perUser.set(e.m, (perUser.get(e.m) || 0) + 1); recent.push(e);
    }
    const seen = {};
    for (const d of Object.keys(act.days)) for (const m of act.days[d]) if (!seen[m] || seen[m] < d) seen[m] = d;
    const people = Object.entries(users).map(([m, u]) => ({
      mobile: m, name: u.name || '', createdAt: u.createdAt || null, lastLoginAt: u.lastLoginAt || null, lastUsedDay: seen[m] || null, signIns: perUser.get(m) || 0,
    }));
    const usedInRange = new Set(); for (const d of list) for (const m of act.days[d] || []) usedInRange.add(m);
    const daily = list.map((d) => { const r = row.get(d); return { day: d, signIns: r.signIns, newUsers: r.newUsers, people: r.set.size, used: r.used }; });
    const out = { at: Date.now(), today: list[0], daily, people, users, inRangeN, newN, usedPeople: usedInRange.size, recent: recent.slice(-200).reverse() };
    cache.set(days, out);
    if (cache.size > 8) cache.delete(cache.keys().next().value);
    return out;
  }
  const SORTS = {
    login: (p) => String(p.lastLoginAt || ''), name: (p) => p.name.toLowerCase(), joined: (p) => String(p.createdAt || ''),
    used: (p) => String(p.lastUsedDay || ''), signins: (p) => p.signIns,
  };

  // GET /api/admin/stats?days=7&limit=50&offset=0&search=&sort=login&dir=desc
  // days 1-90; the people list is paged (limit 1-200, default 50) and searchable (name or number); totals and daily are for everybody.
  app.get('/api/admin/stats', adminGate, (req, res) => {
    const days = intIn(req.query.days, 7, 1, KEEP_DAYS);
    const lim = intIn(req.query.limit, 50, 1, 200);
    const off = intIn(req.query.offset, 0, 0, 1e7);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase().slice(0, 40) : '';
    const sort = typeof req.query.sort === 'string' && Object.hasOwn(SORTS, req.query.sort) ? req.query.sort : 'login';
    const dir = req.query.dir === 'asc' ? 1 : -1;
    const b = build(days);
    let people = b.people;
    if (search) people = people.filter((p) => p.name.toLowerCase().includes(search) || p.mobile.includes(search));
    const key = SORTS[sort];
    people = [...people].sort((x, y) => { const a = key(x); const c = key(y); return (a < c ? -1 : a > c ? 1 : 0) * dir; });
    const page = people.slice(off, off + lim).map((p) => {
      const st = statusOf(p.mobile) || {};
      return { mobile: maskMobile(p.mobile), name: p.name, createdAt: p.createdAt, lastLoginAt: p.lastLoginAt, lastUsedDay: p.lastUsedDay, signIns: p.signIns, banned: st.banned === true, pausedUntil: st.pausedUntil || 0 };
    });
    res.json({
      today: b.today, days,
      totals: {
        accounts: b.people.length,
        signInsToday: b.daily[0].signIns, newToday: b.daily[0].newUsers, usedToday: b.daily[0].used,
        signIns: b.inRangeN, newUsers: b.newN, usedPeople: b.usedPeople,
      },
      daily: b.daily, people: page, peopleTotal: people.length, offset: off, limit: lim,
      recent: b.recent.map((e) => ({ mobile: maskMobile(e.m), name: b.users[e.m]?.name || '', at: e.at, isNew: e.isNew })),
    });
  });

  // GET /api/admin/growth?days=14|30|90[&compare=1]: counts only, per India day, oldest first, for the growth chart. Built in one pass with sets by day.
  //   accounts = accounts that still exist and were created by the end of that day (deleted accounts are not in the user list); newAccounts = created that day;
  //   signIns / firstSignIns (isNew) / returningSignIns / people (different people who signed in); dau = people who used the app (the "used" list plus anyone who signed in);
  //   mau30 = different people active in the 30 days ending that day. activityFrom = the first day we have any activity for (earlier days are unknown, not zero).
  //   retention: of the accounts created in the range, D1 = active the next day, D7 = active on any of the next 7 days; only complete, tracked windows are measured.
  //   compare=1 adds prev = the same length of days just before (only when the 90 kept days cover both, otherwise prev is null).
  const gcache = new Map(); caches.push(gcache);
  const nextDay = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  function growth(days, compare) {
    const ck = `${days}${compare ? 'c' : ''}`;
    const hit = gcache.get(ck);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.out;
    const users = getUsers();
    const today = istDay();
    const span = compare && days * 2 <= KEEP_DAYS ? days * 2 : days;
    const W = []; for (let i = -(span - 1) - 29; i <= 0; i++) W.push(nextDay(today, i));
    const wFrom = W[0]; const spanFrom = W[29]; const last = W.length - 1; const mainFrom = W[last - days + 1];
    const idx = new Map(W.map((d, i) => [d, i]));
    const sets = W.map(() => new Set());
    for (const d of Object.keys(act.days)) { const i = idx.get(d); if (i !== undefined && Array.isArray(act.days[d])) for (const m of act.days[d]) sets[i].add(m); }
    const row = W.map(() => ({ signIns: 0, first: 0, people: new Set(), created: 0 }));
    let minAt = ''; let minMs = Infinity;
    for (const e of act.logins) {
      const ms = Date.parse(e.at); if (Number.isNaN(ms)) continue;
      if (ms < minMs) { minMs = ms; minAt = e.at; }
      const i = idx.get(istDay(ms)); if (i === undefined) continue;
      const r = row[i]; r.signIns++; if (e.isNew) r.first++; r.people.add(e.m); sets[i].add(e.m);
    }
    let activityFrom = Number.isFinite(minMs) ? istDay(minMs) : null;
    for (const d of Object.keys(act.days)) if (act.days[d]?.length && (!activityFrom || d < activityFrom)) activityFrom = d;
    let base = 0; const cohort = new Map();
    for (const [m, u] of Object.entries(users)) {
      const ms = Date.parse(u.createdAt);
      if (Number.isNaN(ms)) { base++; continue; }
      let d = istDay(ms); if (d > today) d = today;
      if (d < spanFrom) { base++; continue; }
      row[idx.get(d)].created++;
      if (d >= mainFrom) { const l = cohort.get(d); if (l) l.push(m); else cohort.set(d, [m]); }
    }
    const cnt = new Map(); const mau = new Array(W.length).fill(0);
    for (let j = 0; j < W.length; j++) {
      for (const m of sets[j]) cnt.set(m, (cnt.get(m) || 0) + 1);
      if (j >= 30) for (const m of sets[j - 30]) { const c = cnt.get(m) - 1; if (c) cnt.set(m, c); else cnt.delete(m); }
      mau[j] = cnt.size;
    }
    let acc = base; for (let j = 0; j < 29; j++) acc += row[j].created;
    const all = [];
    for (let j = 29; j < W.length; j++) {
      const r = row[j]; acc += r.created;
      all.push({ day: W[j], accounts: acc, newAccounts: r.created, signIns: r.signIns, firstSignIns: r.first, returningSignIns: r.signIns - r.first, people: r.people.size, dau: sets[j].size, mau30: mau[j] });
    }
    const cur = all.slice(all.length - days);
    const ret = { d1: { measured: 0, returned: 0 }, d7: { measured: 0, returned: 0 }, cohorts: [] };
    for (const d of cur.map((x) => x.day)) {
      const list = cohort.get(d) || []; const j = idx.get(d);
      const tracked = !!activityFrom && j + 1 <= last && W[j + 1] >= activityFrom;
      const d1Measurable = tracked && j + 1 <= last - 1; const d7Measurable = tracked && j + 7 <= last - 1;
      let d1Returned = 0; let d7Returned = 0;
      if (d1Measurable) for (const m of list) { if (sets[j + 1].has(m)) d1Returned++; }
      if (d7Measurable) for (const m of list) { for (let k = 1; k <= 7; k++) if (sets[j + k].has(m)) { d7Returned++; break; } }
      if (d1Measurable) { ret.d1.measured += list.length; ret.d1.returned += d1Returned; }
      if (d7Measurable) { ret.d7.measured += list.length; ret.d7.returned += d7Returned; }
      ret.cohorts.push({ day: d, size: list.length, d1Returned, d7Returned, d1Measurable, d7Measurable });
    }
    const out = { from: cur[0].day, to: cur[cur.length - 1].day, days: cur, activityFrom, retention: ret, generatedAt: new Date().toISOString() };
    if (compare) { const pv = all.slice(0, all.length - days); out.prev = pv.length === days ? { from: pv[0].day, to: pv[pv.length - 1].day, days: pv } : null; }
    gcache.set(ck, { at: Date.now(), out });
    if (gcache.size > 8) gcache.delete(gcache.keys().next().value);
    return out;
  }
  app.get('/api/admin/growth', adminGate, (req, res) => {
    const q = req.query.days;
    if (q !== undefined && !(typeof q === 'string' && /^\d{1,4}$/.test(q) && Number(q) >= 1)) return res.status(400).json({ error: 'BAD_DAYS' });
    const days = q === undefined ? 14 : Math.min(KEEP_DAYS, Number(q));
    res.json(growth(days, req.query.compare === '1'));
  });

  // GET /api/admin/ai-usage?days=7|30|90: AI uses per India day (chat, stt, tts, other), totals, today against the daily budget.
  // Counts, plus an ESTIMATED cost when the price table (AI_COST_*_INR) is set; no account ids. Built at most once every 10 s per range.
  const ucache = new Map();
  app.get('/api/admin/ai-usage', adminGate, (req, res) => {
    const q = req.query.days;
    if (q !== undefined && !(typeof q === 'string' && ['7', '30', '90'].includes(q))) return res.status(400).json({ error: 'BAD_DAYS' });
    const days = q === undefined ? 7 : Number(q);
    const hit = ucache.get(days);
    if (hit && Date.now() - hit.at < CACHE_MS) return res.json({ ...hit.out, stop: budgetStop() });
    const out = usageHistory(days);
    ucache.set(days, { at: Date.now(), out });
    res.json(out);
  });

  // GET /api/admin/voice-speed?days=1..30 (default 7), FEAT-001: p50 / p95 per voice phase from the voice_turn events. Milliseconds and counts only. Cached 10 s.
  const vcache = new Map();
  app.get('/api/admin/voice-speed', adminGate, async (req, res) => {
    const q = req.query.days;
    if (q !== undefined && !(typeof q === 'string' && /^\d{1,2}$/.test(q) && Number(q) >= 1 && Number(q) <= 30)) return res.status(400).json({ error: 'BAD_DAYS' });
    const days = q === undefined ? 7 : Number(q);
    const hit = vcache.get(days);
    if (hit && Date.now() - hit.at < CACHE_MS) return res.json(hit.out);
    const out = await voiceSpeed(days, path.join(DATA, 'events'));
    vcache.set(days, { at: Date.now(), out });
    res.json(out);
  });

  // GET /api/admin/product?days=14|30|90: the Product page numbers (onboarding funnel, activation, minutes spoken, talks, calls, quizzes, AI cost estimate).
  // Counts only, per India day and in total, from the event totals (server/events.js). Built at most once every 10 s per range.
  const pcache = new Map();
  app.get('/api/admin/product', adminGate, async (req, res) => {
    const q = req.query.days;
    if (q !== undefined && !(typeof q === 'string' && /^\d{1,4}$/.test(q) && Number(q) >= 1)) return res.status(400).json({ error: 'BAD_DAYS' });
    const days = q === undefined ? 14 : Math.min(KEEP_DAYS, Number(q));
    const hit = pcache.get(days);
    if (hit && Date.now() - hit.at < CACHE_MS) return res.json(await hit.p);
    const p = productSummary(days);
    pcache.set(days, { at: Date.now(), p });
    if (pcache.size > 8) pcache.delete(pcache.keys().next().value);
    try { res.json(await p); } catch (e) { pcache.delete(days); throw e; }
  });

  // GET /api/admin/system: on / off flags and counts only. Never a key, a number or a name.
  app.get('/api/admin/system', adminGate, async (_req, res) => {
    const s = await sysInfo();
    const files = [];
    try {
      for (const f of await fs.promises.readdir(DATA, { withFileTypes: true })) {
        if (!f.isFile() || !/^[\w-]+\.jsonl?$/.test(f.name)) continue;
        try { files.push({ name: f.name, kb: Math.round((await fs.promises.stat(path.join(DATA, f.name))).size / 102.4) / 10 }); } catch { /* gone */ }
      }
    } catch { /* no folder */ }
    files.sort((a, b) => b.kb - a.kb);
    const x = await healthExtra();
    res.json({
      disk: x.disk, lastBackupAt: x.lastBackupAt, turn: x.turn, version: x.version, opsAlerts: opsConfigured(),
      ai: s.ai === true, stt: s.stt === true, voice: s.voice === true, sms: s.sms === true,
      alerts: /^https?:\/\//i.test((process.env.MOD_WEBHOOK_URL || '').trim()),
      uptimeSeconds: Math.round(process.uptime()), queue: s.community?.queue || 0, calls: s.community?.calls || 0,
      accounts: Object.keys(getUsers()).length, files: files.slice(0, 16), serverTime: new Date().toISOString(), env: process.env.NODE_ENV || 'development',
    });
  });
}

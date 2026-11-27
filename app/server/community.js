// Community for Bolo: public profiles, blocks, reports, and the WebSocket matchmaking + WebRTC signaling server.
// Privacy rule for this whole file: an account is keyed by mobile number on the server, but another user only ever
// receives uid, username, avatar, lang and level. Mobile numbers and real names stay in the JSON files.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { limit, onAuth, requireAuth, verifyToken } from './auth.js';

const DATA = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(DATA, { recursive: true });
const num = (name, def) => { const v = Number(process.env[name]); return Number.isFinite(v) && v > 0 ? v : def; };

/** Tiny JSON store, written atomically (tmp + rename); saves that pile up while one is waiting are merged. */
export function jsonStore(name, initial) {
  const file = path.join(DATA, name);
  let data = initial;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
  let saving = Promise.resolve();
  let queued = false;
  const save = () => {
    if (queued) return saving;
    queued = true;
    saving = saving.then(async () => {
      queued = false;
      const tmp = `${file}.tmp`;
      await fs.promises.writeFile(tmp, JSON.stringify(data), { mode: 0o600 });
      await fs.promises.rename(tmp, file);
    }).catch((e) => console.error(`${name} save failed`, e.message));
    return saving;
  };
  return { data, save };
}

// ---------------------------------------------------------------- profiles
export const GENDERS = ['male', 'female', 'other', 'na'];
export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const REASONS = ['harassment', 'inappropriate', 'spam', 'underage', 'personal_info', 'other'];
const WEEK_MS = 7 * 86400000;
const SUSPEND_MS = 24 * 3600000;

const db = jsonStore('community.json', {});       // mobile -> profile
const profiles = db.data;
const byUid = new Map();
const byName = new Map();
for (const [m, p] of Object.entries(profiles)) { byUid.set(p.uid, m); if (p.username) byName.set(p.username.toLowerCase(), m); }

export const peekProfile = (mobile) => profiles[mobile] || null;
export function profileOf(mobile) {
  let p = profiles[mobile];
  if (!p) {
    let uid;
    do { uid = `u${crypto.randomBytes(9).toString('base64url')}`; } while (byUid.has(uid));
    p = profiles[mobile] = { uid, username: '', gender: '', adult: false, avatar: '', level: 'B1', learnLang: 'en', interests: [], privacy: { showLevel: true, allowCalls: true, onLeaderboard: true }, blocked: [], reports: [], suspendedUntil: 0, createdAt: Date.now() };
    byUid.set(uid, mobile);
    db.save();
  }
  return p;
}
const callReady = (p) => !!p.username && !p.usernameReview && p.adult === true && GENDERS.includes(p.gender);
const suspended = (p, now = Date.now()) => (p.suspendedUntil || 0) > now;
/** Why this account may not search or be matched right now (an error code), or null. */
const gate = (p, now = Date.now()) => (!callReady(p) ? 'PROFILE_INCOMPLETE' : suspended(p, now) ? 'SUSPENDED' : !p.privacy.allowCalls ? 'CALLS_OFF' : null);
export function meOf(mobile) {
  const p = profileOf(mobile);
  return { uid: p.uid, username: p.username, gender: p.gender, adult: p.adult === true, avatar: p.avatar, level: p.level, learnLang: p.learnLang, interests: p.interests, privacy: { ...p.privacy }, callReady: callReady(p), needsUsername: p.usernameReview === true, suspendedUntil: suspended(p) ? p.suspendedUntil : 0 };
}
const publicUser = (p) => ({ uid: p.uid, username: p.username, avatar: p.avatar });

// ---------------------------------------------------------------- usernames
const realParts = (real) => {
  const low = String(real || '').toLowerCase();
  const parts = low.split(/[^a-z0-9]+/).filter((x) => x.length >= 3);
  const joined = low.replace(/[^a-z0-9]/g, '');
  if (joined.length >= 3) parts.push(joined);
  return parts;
};
/** true when the name obeys the format rules and does not give away the real name. */
export function usernameOk(name, real = '') {
  if (typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{2,15}$/.test(name) || /\d{5,}/.test(name)) return false;
  const low = name.toLowerCase();
  return !realParts(real).some((part) => low.includes(part));
}
const ADJ = ['Talk', 'Chat', 'Sunny', 'Brave', 'Happy', 'Calm', 'Swift', 'Bright', 'Lucky', 'Kind', 'Bold', 'Cool', 'Smart', 'Jolly', 'Merry', 'Witty', 'Eager', 'Fresh'];
const NOUN = ['Star', 'Tiger', 'Panda', 'Falcon', 'River', 'Comet', 'Mango', 'Lotus', 'Kite', 'Rider', 'Voice', 'Spark', 'Owl', 'Lion', 'Wave', 'Peak', 'Robin', 'Maple'];
const pick = (a) => a[crypto.randomInt(a.length)];
export function suggestNames(real = '', n = 6) {
  const out = new Set();
  for (let i = 0; i < 400 && out.size < n; i++) {
    const name = `${pick(ADJ)}${pick(NOUN)}${crypto.randomInt(10, 100)}`;
    if (usernameOk(name, real) && !byName.has(name.toLowerCase())) out.add(name);
  }
  return [...out];
}

// ---------------------------------------------------------------- call log (who really talked to whom)
const callDb = jsonStore('calls.json', []);          // the last 500, so reports still work after a restart
const calls = new Map((Array.isArray(callDb.data) ? callDb.data : []).map((c) => [c.id, c]));
function logCall(c) {
  calls.set(c.id, c);
  while (calls.size > 5000) calls.delete(calls.keys().next().value);
  callDb.data.length = 0;
  callDb.data.push(...[...calls.values()].slice(-500));
  callDb.save();
}
const sharedCall = (callId, m1, m2) => {
  const c = typeof callId === 'string' ? calls.get(callId) : null;
  return c && ((c.a === m1 && c.b === m2) || (c.a === m2 && c.b === m1)) ? c : null;
};
/** A finished call as one of its two participants may see it: the server-measured length. null for anyone else. */
export function callFor(callId, mobile) {
  const c = typeof callId === 'string' ? calls.get(callId) : null;
  return c && c.start && c.end && (c.a === mobile || c.b === mobile) ? { id: c.id, seconds: c.seconds || 0 } : null;
}

// ---------------------------------------------------------------- matching (pure, unit-testable)
export const MATCH = {
  levelRelaxMs: num('MATCH_LEVEL_RELAX_MS', 12000),      // after this long in the queue any level is fine
  recentRelaxMs: num('MATCH_RELAX_MS', 30000),           // after this long a recent partner is allowed again
  recentWindowMs: 30 * 60000,
  recentKeep: 5,
};
const prefOk = (a, b) => a.pref === 'any'
  || (a.pref === 'same' && !!a.gender && a.gender === b.gender)
  || (a.pref === 'opposite' && ((a.gender === 'male' && b.gender === 'female') || (a.gender === 'female' && b.gender === 'male')));
function accepts(a, b, now, o) {
  if (!prefOk(a, b)) return false;
  if ((a.blocked || []).includes(b.uid)) return false;
  if ((a.skip || []).includes(b.id)) return false;                    // said no to each other in this search
  const waited = now - a.since;
  if (waited < o.levelRelaxMs && Math.abs(LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level)) > 1) return false;
  if (waited < o.recentRelaxMs && (a.recent || []).slice(-o.recentKeep).some((r) => r.peer === b.id && now - r.at < o.recentWindowMs)) return false;
  return true;
}
/**
 * Can these two waiting users be put in a call? Both directions must hold.
 * A side is { id, uid, lang, mode, level, gender, pref, since, blocked: uid[], recent: {peer: id, at}[], skip?: id[] }.
 */
export function compatible(a, b, now = Date.now(), o = MATCH) {
  if (!a || !b || a.id === b.id) return false;
  if (a.lang !== b.lang || a.mode !== b.mode) return false;
  return accepts(a, b, now, o) && accepts(b, a, now, o);
}

// ---------------------------------------------------------------- signaling state
const ACCEPT_MS = num('MATCH_ACCEPT_MS', 15000);
const CALL_MAX_MS = num('CALL_MAX_MS', 30 * 60000);
const AUTH_MS = 5000;
const MAX_FRAME = 16 * 1024;
const FIND_MAX = num('FIND_MAX', 30);
const FIND_WINDOW_MS = 10 * 60000;
const MAX_SOCKS = 2;           // signed-in sockets one account may hold (a reconnect replaces the oldest idle one)
const TOPICS = ['Describe your favourite festival and why you love it.', 'Talk about a movie you watched recently.', 'Describe your perfect weekend.', 'What food from your city should everyone try?', 'Talk about a person who inspires you.', 'Describe your daily routine from morning to night.', 'What would you do with one free day and no phone?', 'Talk about a place you want to visit and why.', 'Describe your first day at school, college or work.', 'What is one skill you want to learn this year?'];

const socks = new Map();       // mobile -> Set of the signed-in sockets of that account, oldest first
const live = new Map();        // mobile -> the one socket of that account that is queued, matched or in a call
const queue = [];              // entries: { conn, mobile, lang, level, pref, mode, since, skip }
const recent = new Map();      // mobile -> [{ peer: mobile, at }]
const finds = new Map();       // mobile -> [timestamps]
const matches = new Map();     // callId -> { id, a, b, ea, eb, acc, startAt, timer }

const send = (conn, obj) => { if (conn.ws.readyState === 1) conn.ws.send(JSON.stringify(obj)); };
const fail = (conn, code) => send(conn, { t: 'error', code });
const sideOf = (e) => { const p = profileOf(e.mobile); return { id: e.mobile, uid: p.uid, lang: e.lang, mode: e.mode, level: e.level, gender: p.gender, pref: e.pref, since: e.since, blocked: p.blocked, recent: recent.get(e.mobile) || [], skip: e.skip }; };
const waitingFor = (e) => queue.filter((x) => x !== e && x.lang === e.lang && x.mode === e.mode).length;
function unqueue(conn) { const i = queue.findIndex((e) => e.conn === conn); if (i >= 0) queue.splice(i, 1); }
function idle(conn) {
  conn.state = 'idle'; conn.match = null; conn.entry = null;
  if (live.get(conn.mobile) === conn) live.delete(conn.mobile);
}
function requeue(conn, entry, skip) {
  if (skip && !entry.skip.includes(skip)) entry.skip.push(skip);
  conn.state = 'queued'; conn.match = null; conn.entry = entry;
  queue.push(entry);
}
function remember(m1, m2, now) {
  const a = (recent.get(m1) || []).filter((r) => r.peer !== m2 && now - r.at < MATCH.recentWindowMs);
  a.push({ peer: m2, at: now });
  recent.set(m1, a.slice(-MATCH.recentKeep));
}

function tryMatch() {
  const now = Date.now();
  queue.sort((x, y) => x.since - y.since);                  // the longest wait is served first
  for (let i = 0; i < queue.length; i++) {
    const a = queue[i];
    const va = sideOf(a);
    for (let j = i + 1; j < queue.length; j++) {
      const b = queue[j];
      if (!compatible(va, sideOf(b), now)) continue;
      queue.splice(j, 1); queue.splice(i, 1); i--;
      pair(a, b, now);
      break;
    }
  }
}

function pair(ea, eb, now) {
  const id = crypto.randomBytes(12).toString('base64url');
  const m = { id, a: ea.conn, b: eb.conn, ea, eb, acc: new Set(), startAt: 0, timer: null };
  matches.set(id, m);
  remember(ea.mobile, eb.mobile, now); remember(eb.mobile, ea.mobile, now);
  logCall({ id, a: ea.mobile, b: eb.mobile, at: now, start: 0, seconds: 0, lang: ea.lang, mode: ea.mode });
  for (const [c, other] of [[m.a, eb], [m.b, ea]]) {
    c.state = 'matched'; c.match = m;
    const p = profileOf(other.mobile);
    send(c, { t: 'matched', callId: id, peer: { uid: p.uid, username: p.username, avatar: p.avatar, lang: other.lang, level: p.privacy.showLevel ? other.level : '' }, expires: Math.round(ACCEPT_MS / 1000) });
  }
  m.timer = setTimeout(() => unmatch(m, null, false), ACCEPT_MS);
}

/** A match that never became a call. `by` said no (null = the 15 s ran out); `again` puts `by` back in the queue too. */
function unmatch(m, by, again) {
  clearTimeout(m.timer); matches.delete(m.id);
  for (const [c, e, other] of [[m.a, m.ea, m.eb], [m.b, m.eb, m.ea]]) {
    const leaver = by ? c === by : !m.acc.has(c);
    if (!leaver) { requeue(c, e, other.mobile); send(c, { t: 'declined' }); }
    else if (by && again) { requeue(c, e, other.mobile); send(c, { t: 'queued', waiting: waitingFor(e) }); }
    else { idle(c); if (!by) send(c, { t: 'ended', callId: m.id, reason: 'timeout', seconds: 0 }); }
  }
  tryMatch();
}

function startCall(m) {
  clearTimeout(m.timer);
  m.startAt = Date.now();
  const log = calls.get(m.id); if (log) { log.start = m.startAt; logCall(log); }
  const topic = m.ea.mode === 'challenge' ? pick(TOPICS) : undefined;
  for (const c of [m.a, m.b]) { c.state = 'call'; send(c, { t: 'start', callId: m.id, initiator: c === m.a, ...(topic ? { topic } : {}) }); }
  m.timer = setTimeout(() => endCall(m, null, 'timeout'), CALL_MAX_MS);
}

function endCall(m, by, why) {
  clearTimeout(m.timer); matches.delete(m.id);
  const seconds = Math.max(0, Math.round((Date.now() - m.startAt) / 1000));
  const log = calls.get(m.id); if (log) { log.seconds = seconds; log.end = why; logCall(log); }
  for (const c of [m.a, m.b]) {
    send(c, { t: 'ended', callId: m.id, reason: why === 'timeout' ? 'timeout' : c === by ? 'you' : why === 'drop' ? 'drop' : 'peer', seconds });
    idle(c);
  }
}

function find(conn, f, now = Date.now()) {
  if (verifyToken(conn.token)?.mobile !== conn.mobile) { fail(conn, 'AUTH'); return kick(conn, 4001, 'auth'); }       // signed out or expired since `auth`
  if (conn.state !== 'idle') return fail(conn, 'BAD_STATE');
  const lang = typeof f.lang === 'string' && /^[a-z]{2,3}$/.test(f.lang) ? f.lang : null;
  const level = LEVELS.includes(f.level) ? f.level : null;
  const pref = ['any', 'opposite', 'same'].includes(f.pref) ? f.pref : null;
  const mode = ['talk', 'challenge'].includes(f.mode) ? f.mode : null;
  if (!lang || !level || !pref || !mode) return fail(conn, 'BAD_STATE');
  const other = live.get(conn.mobile);
  if (other && other !== conn) return fail(conn, 'BUSY');
  const p = profileOf(conn.mobile);
  const why = gate(p, now);
  if (why) return fail(conn, why);
  if (pref === 'opposite' && p.gender !== 'male' && p.gender !== 'female') return fail(conn, 'PREF_NEEDS_GENDER');
  const hits = (finds.get(conn.mobile) || []).filter((t) => now - t < FIND_WINDOW_MS);
  if (hits.length >= FIND_MAX) return fail(conn, 'RATE_LIMIT');
  hits.push(now); finds.set(conn.mobile, hits);
  const entry = { conn, mobile: conn.mobile, lang, level, pref, mode, since: now, skip: [] };
  conn.params = { lang, level, pref, mode };
  conn.state = 'queued'; conn.entry = entry;
  live.set(conn.mobile, conn);
  queue.push(entry);
  send(conn, { t: 'queued', waiting: waitingFor(entry) });
  tryMatch();
}

function onFrame(conn, raw, isBinary) {
  if (conn.state === 'gone') return undefined;             // kicked; the close is on its way
  if (isBinary) return conn.ws.close(1003, 'text only');
  const now = Date.now();
  if (now - conn.tick > 10000) { conn.tick = now; conn.frames = 0; }
  if (++conn.frames > 400) return conn.ws.close(1008, 'too many frames');
  let f = null;
  try { f = JSON.parse(raw.toString('utf8')); } catch { /* handled below */ }
  if (!f || typeof f !== 'object' || Array.isArray(f) || typeof f.t !== 'string') return fail(conn, conn.state === 'new' ? 'AUTH' : 'BAD_STATE');

  if (conn.state === 'new') {
    const user = f.t === 'auth' && typeof f.token === 'string' && f.token.length < 1000 ? verifyToken(f.token) : null;
    if (!user) { fail(conn, 'AUTH'); return conn.ws.close(4001, 'auth'); }
    const mine = socks.get(user.mobile) || new Set();
    if (mine.size >= MAX_SOCKS) {
      const old = [...mine].find((c) => c.state === 'idle');
      if (!old) { fail(conn, 'BUSY'); return conn.ws.close(4002, 'too many sockets'); }
      kick(old, 4002, 'replaced');
    }
    clearTimeout(conn.authTimer); conn.authed();
    conn.mobile = user.mobile; conn.token = f.token; conn.state = 'idle';
    mine.add(conn); socks.set(user.mobile, mine);
    const p = profileOf(user.mobile);
    return send(conn, { t: 'ready', uid: p.uid, username: p.username });
  }
  const m = conn.match;
  switch (f.t) {
    case 'ping': return send(conn, { t: 'pong' });
    case 'find': return find(conn, f, now);
    case 'cancel':
      if (conn.state === 'queued') { unqueue(conn); return idle(conn); }
      if (conn.state === 'matched') return unmatch(m, conn, false);
      return conn.state === 'idle' ? undefined : fail(conn, 'BAD_STATE');
    case 'accept':
      if (conn.state !== 'matched') return fail(conn, 'BAD_STATE');
      m.acc.add(conn);
      if (m.acc.size === 2) startCall(m);
      return undefined;
    case 'reject':
      if (conn.state !== 'matched') return fail(conn, 'BAD_STATE');
      return unmatch(m, conn, true);
    case 'signal': {
      // relayed only to the current call peer, and only between `start` and `ended`; late ICE after a hang-up is dropped
      if (conn.state !== 'call' || f.data === undefined || f.data === null) return undefined;
      return send(m.a === conn ? m.b : m.a, { t: 'signal', data: f.data });
    }
    case 'end':
      if (conn.state === 'call') return endCall(m, conn, 'end');
      if (conn.state === 'matched') return unmatch(m, conn, false);
      return fail(conn, 'BAD_STATE');
    case 'next': {
      if (conn.state === 'matched') return unmatch(m, conn, true);
      if (conn.state === 'call') endCall(m, conn, 'end');
      if (conn.state !== 'idle' || !conn.params) return fail(conn, 'BAD_STATE');
      return find(conn, conn.params, now);
    }
    default: return fail(conn, 'BAD_STATE');
  }
}

function onClose(conn) {
  if (conn.state === 'gone') return;
  clearTimeout(conn.authTimer); conn.authed();
  if (conn.state === 'queued') unqueue(conn);
  else if (conn.state === 'matched') { const m = conn.match; conn.state = 'gone'; unmatch(m, conn, false); }
  else if (conn.state === 'call') endCall(conn.match, conn, 'drop');
  if (conn.mobile) {
    idle(conn);
    const mine = socks.get(conn.mobile);
    if (mine) { mine.delete(conn); if (!mine.size) socks.delete(conn.mobile); }
  }
  conn.state = 'gone';
}
/** Close a socket from the server side; its queue entry, match or call is cleaned up now, not when the close lands. */
function kick(conn, code, reason) { onClose(conn); conn.ws.close(code, reason); }

/** Take an account that may no longer be matched out of the queue or a pending match (a running call is left to finish). */
function dropFromQueue(mobile, code) {
  const c = live.get(mobile);
  if (!c) return;
  if (c.state === 'queued') { unqueue(c); idle(c); }
  else if (c.state === 'matched') unmatch(c.match, c, false);          // the peer gets `declined` and keeps searching
  else return;
  fail(c, code);
}

// sign-out: every signaling socket of the account is closed; a call ends for the peer with reason `drop`
onAuth('signout', (mobile) => { for (const c of [...(socks.get(mobile) || [])]) { fail(c, 'AUTH'); kick(c, 4001, 'signed out'); } });
// a real name saved after the username: the username must be chosen again when it now gives the name away
onAuth('name', (mobile, name) => {
  const p = profiles[mobile];
  if (!p || !p.username) return;
  const review = !usernameOk(p.username, name);
  if (review === (p.usernameReview === true)) return;
  if (review) p.usernameReview = true; else delete p.usernameReview;
  db.save();
  if (review) dropFromQueue(mobile, 'PROFILE_INCOMPLETE');
});

export const communityInfo = () => ({ queue: queue.length, calls: [...matches.values()].filter((m) => m.startAt).length });

// ---------------------------------------------------------------- mount: HTTP routes + the /api/ws upgrade
export function mountCommunity(app, server) {
  const auth = requireAuth(true);                           // a community profile always belongs to a signed-in account
  const bad = (res, code = 'BAD_REQUEST', status = 400) => res.status(status).json({ error: code });

  app.get('/api/me', auth, limit('meget', 120), (req, res) => res.json(meOf(req.user.mobile)));

  app.post('/api/me', auth, limit('me', 30), (req, res) => {
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const mobile = req.user.mobile;
    const p = profileOf(mobile);
    const next = {};
    if (b.username !== undefined) {
      if (!usernameOk(b.username, req.user.name)) return bad(res, 'BAD_USERNAME');
      const owner = byName.get(b.username.toLowerCase());
      if (owner && owner !== mobile) return bad(res, 'USERNAME_TAKEN', 409);
      next.username = b.username;
    }
    if (b.gender !== undefined) { if (!GENDERS.includes(b.gender)) return bad(res); next.gender = b.gender; }
    if (b.adult !== undefined) { if (typeof b.adult !== 'boolean') return bad(res); next.adult = b.adult; }
    if (b.avatar !== undefined) { if (typeof b.avatar !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(b.avatar)) return bad(res); next.avatar = b.avatar; }
    if (b.level !== undefined) { if (!LEVELS.includes(b.level)) return bad(res); next.level = b.level; }
    if (b.learnLang !== undefined) { if (typeof b.learnLang !== 'string' || !/^[a-z]{2,3}$/.test(b.learnLang)) return bad(res); next.learnLang = b.learnLang; }
    if (b.interests !== undefined) {
      if (!Array.isArray(b.interests)) return bad(res);
      next.interests = [...new Set(b.interests.filter((x) => typeof x === 'string').map((x) => x.replace(/[<>{}\\]/g, '').trim().slice(0, 32)).filter(Boolean))].slice(0, 12);
    }
    if (b.privacy !== undefined) {
      if (!b.privacy || typeof b.privacy !== 'object') return bad(res);
      next.privacy = { ...p.privacy };
      for (const k of ['showLevel', 'allowCalls', 'onLeaderboard']) if (b.privacy[k] !== undefined) { if (typeof b.privacy[k] !== 'boolean') return bad(res); next.privacy[k] = b.privacy[k]; }
    }
    if (next.username !== undefined && next.username !== p.username) {
      if (p.username) byName.delete(p.username.toLowerCase());
      byName.set(next.username.toLowerCase(), mobile);
    }
    Object.assign(p, next);
    if (next.username !== undefined) delete p.usernameReview;          // it was just checked against the real name
    db.save();
    const why = gate(p);
    if (why) dropFromQueue(mobile, why);                               // no longer call-ready: out of the queue / pending match
    res.json(meOf(mobile));
  });

  app.get('/api/username/suggest', auth, limit('suggest', 30), (req, res) => res.json({ names: suggestNames(req.user.name) }));

  app.get('/api/blocks', auth, (req, res) => {
    const p = profileOf(req.user.mobile);
    res.json({ blocked: p.blocked.map((uid) => profiles[byUid.get(uid)]).filter(Boolean).map(publicUser) });
  });
  const target = (req) => { const m = typeof req.body?.uid === 'string' ? byUid.get(req.body.uid) : null; return m && m !== req.user.mobile ? m : null; };
  const block = (p, uid) => { if (!p.blocked.includes(uid)) { p.blocked.push(uid); if (p.blocked.length > 500) p.blocked.shift(); } };
  app.post('/api/blocks', auth, limit('blocks', 30), (req, res) => {
    const m = target(req);
    if (!m) return bad(res, 'NO_USER', 404);
    block(profileOf(req.user.mobile), profiles[m].uid); db.save();
    res.json({ ok: true });
  });
  app.post('/api/blocks/remove', auth, limit('blocks', 30), (req, res) => {
    const p = profileOf(req.user.mobile);
    p.blocked = p.blocked.filter((u) => u !== req.body?.uid); db.save();
    res.json({ ok: true });
  });

  app.post('/api/reports', auth, limit('reports', 10, 3600000), async (req, res) => {
    const { callId, reason } = req.body || {};
    if (!REASONS.includes(reason)) return bad(res);
    const m = target(req);
    const call = m ? sharedCall(callId, req.user.mobile, m) : null;
    if (!call) return bad(res, 'NO_CALL', 404);
    const now = Date.now();
    const me = profileOf(req.user.mobile);
    const them = profiles[m];
    block(me, them.uid);
    them.reports = (them.reports || []).filter((r) => now - r.at < WEEK_MS && r.by !== me.uid);
    them.reports.push({ by: me.uid, at: now, reason });
    const willSuspend = them.reports.length >= 3 && !suspended(them, now);       // 3 distinct reporters in 7 days
    if (willSuspend) them.suspendedUntil = now + SUSPEND_MS;
    db.save();
    // the review file is server-side only; it is the one place the two mobile numbers are written together
    const line = { at: new Date(now).toISOString(), callId, reason, callSeconds: call.seconds || 0, reporter: { mobile: req.user.mobile, uid: me.uid, username: me.username }, reported: { mobile: m, uid: them.uid, username: them.username }, suspended: willSuspend };
    try { await fs.promises.appendFile(path.join(DATA, 'reports.jsonl'), `${JSON.stringify(line)}\n`, { mode: 0o600 }); } catch (e) { console.error('report append failed', e.message); }
    if (willSuspend) dropFromQueue(m, 'SUSPENDED');
    res.json({ ok: true });
  });

  app.post('/api/calls/feedback', auth, limit('feedback', 30), (req, res) => {
    const { callId, rating } = req.body || {};
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return bad(res);
    const c = typeof callId === 'string' ? calls.get(callId) : null;
    const who = c && c.start ? (c.a === req.user.mobile ? 'a' : c.b === req.user.mobile ? 'b' : null) : null;
    if (!who) return bad(res, 'NO_CALL', 404);
    c.fb = { ...(c.fb || {}), [who]: rating };
    logCall(c);
    res.json({ ok: true });
  });

  app.get('/api/rtc/config', auth, (req, res) => {
    const iceServers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
    const urls = (process.env.TURN_URLS || '').split(',').map((x) => x.trim()).filter(Boolean);
    const secret = process.env.TURN_SECRET || '';
    if (urls.length && secret) {
      const username = `${Math.floor(Date.now() / 1000) + 3600}:${profileOf(req.user.mobile).uid}`;       // coturn use-auth-secret
      iceServers.push({ urls, username, credential: crypto.createHmac('sha1', secret).update(username).digest('base64') });
    }
    res.json({ iceServers });
  });

  if (!server) return;
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME, perMessageDeflate: false });
  const waitingAuth = new Map();          // ip -> sockets that have not signed in yet
  server.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try { pathname = new URL(req.url, 'http://x').pathname; } catch { /* not ours */ }
    const fwd = app.get('trust proxy') ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() : '';
    const ip = fwd || socket.remoteAddress || 'x';
    if (pathname !== '/api/ws' || wss.clients.size >= 5000 || (waitingAuth.get(ip) || 0) >= 20) return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => {
      waitingAuth.set(ip, (waitingAuth.get(ip) || 0) + 1);
      let counted = true;
      const conn = { ws, mobile: null, token: '', state: 'new', match: null, entry: null, params: null, frames: 0, tick: Date.now(), authTimer: null,
        authed: () => { if (!counted) return; counted = false; const n = (waitingAuth.get(ip) || 1) - 1; if (n > 0) waitingAuth.set(ip, n); else waitingAuth.delete(ip); } };
      conn.authTimer = setTimeout(() => { fail(conn, 'AUTH'); ws.close(4001, 'auth timeout'); }, AUTH_MS);
      ws.alive = true;
      ws.on('pong', () => { ws.alive = true; });
      ws.on('message', (raw, isBinary) => { try { onFrame(conn, raw, isBinary); } catch (e) { console.error('ws frame failed', e.message); } });
      ws.on('close', () => { try { onClose(conn); } catch (e) { console.error('ws close failed', e.message); } });
      ws.on('error', () => { /* an oversized or broken frame: ws closes the socket itself */ });
    });
  });
  // dead sockets (phone lost network) are found by ping/pong, so the peer is told within about 40 s
  setInterval(() => { for (const ws of wss.clients) { if (ws.alive === false) { ws.terminate(); continue; } ws.alive = false; try { ws.ping(); } catch { /* closing */ } } }, 20000).unref();
  // the waiting-time relaxations need the queue to be looked at again even when nobody new arrives
  setInterval(() => { if (queue.length > 1) tryMatch(); }, 1000).unref();
  setInterval(() => { const now = Date.now(); for (const [k, a] of finds) if (a.every((t) => now - t > FIND_WINDOW_MS)) finds.delete(k); for (const [k, a] of recent) if (a.every((r) => now - r.at > MATCH.recentWindowMs)) recent.delete(k); }, 60000).unref();
}

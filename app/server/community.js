// Community for Bolo: public profiles, blocks, reports, and the WebSocket matchmaking + WebRTC signaling server.
// Privacy rule for this whole file: an account is keyed by mobile number on the server, but another user only ever
// receives uid, username, avatar, lang and level. Mobile numbers and real names stay in the JSON files.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { limit, onAuth, requireAuth, verifyToken } from './auth.js';
import { wsOriginOk } from './security.js';
import { DATA, jsonStore } from './store.js';
import { alertMod, alertName, modDb, safetyFlags, safetyKey } from './modcore.js';
import { usageOf } from './usage.js';
import { planOf } from './billing.js';
import { forgetEvents, track } from './events.js';
import { bandOf, gateOn, isMinor } from './age.js';
import { learnerLangs } from './applang.js';

const num = (name, def) => { const v = Number(process.env[name]); return Number.isFinite(v) && v > 0 ? v : def; };

// ---------------------------------------------------------------- profiles
export const GENDERS = ['male', 'female', 'other', 'na'];
export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export const AVATARS = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];       // the ids of AVATARS in src/lib/data.ts: keep the two lists the same
const REASONS = ['harassment', 'inappropriate', 'spam', 'underage', 'personal_info', 'other'];
const WEEK_MS = 7 * 86400000;
const SUSPEND_MS = 24 * 3600000;
const SUSPEND_LONG_MS = 7 * 86400000;           // 2nd strike and later
const BLOCKS_MAX = 500;
const NAME_HOLD_MS = 14 * 86400000;               // a username its owner left cannot be taken by someone else for this long

const db = jsonStore('community.json', {});       // mobile -> profile
const profiles = db.data;
const byUid = new Map();
const byName = new Map();                         // nameKey -> mobile of the account that has the name now
const held = new Map();                           // nameKey -> { mobile, until }: a name its owner renamed away from

export const peekProfile = (mobile) => profiles[mobile] || null;
export function profileOf(mobile) {
  let p = profiles[mobile];
  if (!p) {
    let uid;
    do { uid = `u${crypto.randomBytes(9).toString('base64url')}`; } while (byUid.has(uid));
    p = profiles[mobile] = { uid, username: '', gender: '', adult: false, avatar: '', level: '', learnLang: 'en', interests: [], privacy: { showLevel: true, allowCalls: true, onLeaderboard: false }, blocked: [], reports: [], suspendedUntil: 0, strikes: 0, createdAt: Date.now() };
    // the same number comes back after an account with a ban or 2+ strikes was deleted: the record kept for that (no number, no name) applies again
    const flag = safetyFlags[safetyKey(mobile)];
    if (flag) { if (flag.banned === true) p.banned = true; if (Number.isInteger(flag.strikes) && flag.strikes > 0) p.strikes = flag.strikes; }
    byUid.set(uid, mobile);
    db.save();
  }
  return p;
}
/**
 * Old enough to meet strangers. FEAT-007 (D6-D8), with AGE_GATE on: only the server's stored band '18+' counts; a minor, and an
 * account that has not answered the age question yet, may not (the tick a client sends is never looked at). Off: the old tick.
 */
const adultOk = (p, mobile) => (gateOn() ? !!mobile && bandOf(mobile) === '18+' : p.adult === true);
const callReady = (p, mobile) => !!p.username && !p.usernameReview && adultOk(p, mobile) && GENDERS.includes(p.gender);
const suspended = (p, now = Date.now()) => (p.suspendedUntil || 0) > now;
/** Why this account may not search or be matched right now (an error code), or null. */
const gate = (p, mobile, now = Date.now()) => (!callReady(p, mobile) ? 'PROFILE_INCOMPLETE' : p.banned === true ? 'BANNED' : suspended(p, now) ? 'SUSPENDED' : !p.privacy.allowCalls ? 'CALLS_OFF' : null);
export function meOf(mobile) {
  const p = profileOf(mobile);
  return { uid: p.uid, username: p.username, gender: p.gender, adult: p.adult === true, avatar: avatarOf(p), level: levelOf(p), learnLang: p.learnLang, interests: p.interests, privacy: { ...p.privacy }, callReady: callReady(p, mobile) && p.banned !== true && !suspended(p), needsUsername: p.usernameReview === true, suspendedUntil: suspended(p) ? p.suspendedUntil : 0, plan: planOf(mobile), ...(p.banned === true ? { banned: true } : {}) };
}
/** The CEFR level saved on the profile, or '' when it was never measured (a new profile has none; nothing is guessed). */
const levelOf = (p) => (LEVELS.includes(p.level) ? p.level : '');
/** What another user may be sent as an avatar: an id from the catalog, or '' (free text stored by an older server never goes out). */
export const avatarOf = (p) => (AVATARS.includes(p.avatar) ? p.avatar : '');
const publicUser = (p) => ({ uid: p.uid, username: p.username, avatar: avatarOf(p) });

// ---------------------------------------------------------------- usernames
const realParts = (real) => {
  const low = (typeof real === 'string' ? real : '').toLowerCase();
  const parts = low.split(/[^a-z0-9]+/).filter((x) => x.length >= 3);
  const joined = low.replace(/[^a-z0-9]/g, '');
  if (joined.length >= 3) parts.push(joined);
  return parts;
};
// Every word check reads the name the way a person does: without underscores, and with digits as the letters they
// stand in for ("Adm1n", "B0lo_Support", "Chi_rag"). 1 is read both as i and as l.
const flat = (name) => name.toLowerCase().replace(/_/g, '');
const LEET = { 0: 'o', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' };
const unleet = (s, one) => s.replace(/[0134578]/g, (d) => (d === '1' ? one : LEET[d]));
const readings = (name) => { const f = flat(name); return [f, unleet(f, 'i'), unleet(f, 'l')]; };
/** One key for names that look the same on a phone screen: case, underscores, l / I / 1, O / 0, Z / 2, S / 5, B / 8. */
export const nameKey = (name) => flat(name).replace(/[i1]/g, 'l').replace(/0/g, 'o').replace(/2/g, 'z').replace(/5/g, 's').replace(/8/g, 'b');
// Names that would pass for staff, and abuse. Matched anywhere in the name: usernames are picked from the server's own
// suggestions (none of which contain these), so being strict costs honest users nothing.
const RESERVED = ['admin', 'moderator', 'support', 'official', 'bolo', 'bsoft', 'staff', 'system', 'helpdesk', 'helpline', 'customercare', 'security', 'police'];
// Left out on purpose because they sit inside ordinary names and words: "shit" (Harshit, Akshita, Kshitij), "rape" (grape), "cock" (peacock), "randi" (Brandi).
const RUDE = ['fuck', 'bitch', 'cunt', 'dick', 'pussy', 'porn', 'sex', 'nude', 'rapist', 'slut', 'whore', 'bastard', 'asshole', 'nigger', 'nigga', 'faggot', 'penis', 'vagina', 'boobs', 'horny', 'madarchod', 'madarchot', 'behenchod', 'bhenchod', 'benchod', 'bhosdi', 'bhosad', 'chutiya', 'chutia', 'gandu', 'gaand', 'lauda', 'lavda', 'lawda', 'harami', 'kutiya',
  // 5-letter cuts of the words above (public names keep at most 5 letters)
  'chuti', 'bhosd', 'madarc', 'bhenc', 'nigg', 'haram', 'kutiy', 'rapis', 'basta', 'whor', 'faggo', 'vagin'];
const BANNED = [...RESERVED, ...RUDE];
/** true when the name obeys the format rules, is not a staff or abusive name, and does not give away the real name. */
export function usernameOk(name, real = '') {
  if (typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{2,15}$/.test(name)) return false;
  if (/\d{5,}/.test(flat(name))) return false;                       // 5+ digits in a row, with or without underscores between them
  const seen = readings(name);
  const has = (word) => seen.some((s) => s.includes(word));
  return !BANNED.some(has) && !realParts(real).some(has);
}
/** May `mobile` have this name now? Not when another account has a look-alike, or left one less than 14 days ago. */
function nameFree(name, mobile, now = Date.now()) {
  const k = nameKey(name);
  const owner = byName.get(k);
  if (owner && owner !== mobile) return false;
  const h = held.get(k);
  return !(h && h.mobile !== mobile && h.until > now);
}
/** `mobile` stops using its username: the name is kept for it for 14 days, then anyone may take it. */
function releaseName(mobile, p, now = Date.now()) {
  const k = nameKey(p.username);
  if (byName.get(k) !== mobile) return;
  // two accounts of an older server may hold look-alikes of each other: the name then stays with the other one
  const twin = Object.keys(profiles).find((m) => m !== mobile && profiles[m].username && nameKey(profiles[m].username) === k);
  if (twin) { byName.set(k, twin); return; }
  byName.delete(k);
  const until = now + NAME_HOLD_MS;
  p.oldNames = [...(p.oldNames || []).filter((h) => h.until > now && h.k !== k), { k, until }].slice(-5);
  held.set(k, { mobile, until });
}
for (const [m, p] of Object.entries(profiles)) {
  byUid.set(p.uid, m);
  if (p.username && !byName.has(nameKey(p.username))) byName.set(nameKey(p.username), m);
  for (const h of p.oldNames || []) if (h.until > Date.now()) held.set(h.k, { mobile: m, until: h.until });
}
// Public names are short: at most 5 letters, then a number (Tiger21, Mango7). Older, longer names stay valid.
const WORDS = ['Tiger', 'Panda', 'Mango', 'Lotus', 'Kite', 'Owl', 'Lion', 'Wave', 'Peak', 'Robin', 'Star', 'Comet', 'River', 'Spark', 'Sunny',
  'Brave', 'Happy', 'Lucky', 'Swift', 'Cloud', 'Coral', 'Pearl', 'Ruby', 'Zebra', 'Koala', 'Otter', 'Hawk', 'Eagle', 'Bunny', 'Moon', 'Leaf',
  'Rose', 'Jazz', 'Ninja', 'Rocky', 'Maple', 'Cedar', 'Daisy', 'Ember', 'Frost', 'Honey', 'Jolly', 'Kiwi', 'Lemon', 'Melon', 'Olive', 'Pixel',
  'Quill', 'Rain', 'Sky', 'Teal', 'Vivid', 'Wren', 'Zest', 'Bolt', 'Chirp', 'Dash', 'Echo', 'Fern', 'Glow'];
const pick = (a) => a[crypto.randomInt(a.length)];
export const SHORT_NAME = /^[A-Za-z]{2,5}[0-9]{1,3}$/;
/** "tiger cub" -> "Tiger"; letters only, at most 5. '' when nothing usable is left. */
export const shortBase = (w) => { const l = String(w || '').replace(/[^A-Za-z]/g, '').slice(0, 5); return l.length >= 2 ? l[0].toUpperCase() + l.slice(1).toLowerCase() : ''; };
/**
 * Free short names. `base` (a word the learner said or their own first name) gives Base + number; without it, a word from WORDS.
 * `ownName` = the learner asked for their own first name: the real-name check is skipped for it (adults only, see the save route).
 */
export function suggestNames(real = '', n = 6, mobile = '', { base = '', ownName = false } = {}) {
  const out = new Set();
  const b = shortBase(base);
  for (let i = 0; i < 400 && out.size < n; i++) {
    const name = `${b || pick(WORDS)}${crypto.randomInt(1, 1000)}`;
    if (SHORT_NAME.test(name) && usernameOk(name, ownName ? '' : real) && nameFree(name, mobile)) out.add(name);
  }
  return [...out];
}

// ---------------------------------------------------------------- call log (who really talked to whom)
// One row per match, on disk as well as in memory, so a call can be reported, rated and credited after a restart.
// A running call writes its length so far every 10 s: a call cut by a crash or a restart is credited up to there.
const CALLS_KEEP = 5000;
const CALL_BEAT_MS = 10000;
const callDb = jsonStore('calls.json', []);
const rows = callDb.data;
for (let i = rows.length - 1; i >= 0; i--) if (!rows[i] || typeof rows[i] !== 'object' || typeof rows[i].id !== 'string') rows.splice(i, 1);       // not a row
const cutShort = rows.filter((c) => c.start && !c.end);
for (const c of cutShort) c.end = 'restart';                // was running when the process stopped: closed with the last length written
const calls = new Map(rows.map((c) => [c.id, c]));
if (cutShort.length) { console.log(`call log: ${cutShort.length} call(s) were cut by the last stop; closed with the length saved so far`); callDb.save(); }
/** Add a row, or save a change to one. Over 5000 rows the matches nobody accepted go first, then the oldest rows. */
function logCall(c) {
  if (!calls.has(c.id)) {
    calls.set(c.id, c); rows.push(c);
    if (rows.length > CALLS_KEEP) {
      let drop = rows.length - (CALLS_KEEP - 250);
      const kept = [];
      for (const r of rows) { if (drop > 0 && !r.start && !matches.has(r.id)) { drop--; calls.delete(r.id); } else kept.push(r); }
      while (kept.length > CALLS_KEEP) calls.delete(kept.shift().id);
      rows.length = 0; rows.push(...kept);
    }
  }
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
  // '' = the level was never measured: such a learner matches as "any level" and is never filtered out by level
  if (a.level && b.level && waited < o.levelRelaxMs && Math.abs(LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level)) > 1) return false;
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
const PROBE_MS = 1500;         // an older socket of the account must answer a ping this fast when a newer one needs its place
const LATE_MS = 3000;          // an `end` that crossed with the server ending the same call or match: ignored, not an error
const TOPICS = ['Describe your favourite festival and why you love it.', 'Talk about a movie you watched recently.', 'Describe your perfect weekend.', 'What food from your city should everyone try?', 'Talk about a person who inspires you.', 'Describe your daily routine from morning to night.', 'What would you do with one free day and no phone?', 'Talk about a place you want to visit and why.', 'Describe your first day at school, college or work.', 'What is one skill you want to learn this year?'];
// The same topics for the app in Hindi (same order): each of the two people reads the topic in their own app language.
const TOPICS_HI = ['अपने पसंदीदा त्योहार के बारे में बताइए और वह आपको क्यों पसंद है।', 'हाल में देखी किसी फ़िल्म के बारे में बात कीजिए।', 'आपका सबसे अच्छा वीकेंड कैसा होगा, बताइए।', 'आपके शहर का कौन सा खाना सबको चखना चाहिए?', 'किसी ऐसे व्यक्ति के बारे में बताइए जिससे आपको प्रेरणा मिलती है।', 'सुबह से रात तक की अपनी दिनचर्या बताइए।', 'अगर एक दिन ख़ाली हो और फ़ोन न हो, तो आप क्या करेंगे?', 'किसी ऐसी जगह के बारे में बताइए जहाँ आप जाना चाहते हैं, और क्यों।', 'स्कूल, कॉलेज या नौकरी के अपने पहले दिन के बारे में बताइए।', 'इस साल आप कौन सा एक हुनर सीखना चाहते हैं?'];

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
  track('call_matched', { side: 'a' }, { mobile: ea.mobile }); track('call_matched', { side: 'b' }, { mobile: eb.mobile });      // product events: one per person, side a = the call itself
  for (const [c, other] of [[m.a, eb], [m.b, ea]]) {
    c.state = 'matched'; c.match = m;
    const p = profileOf(other.mobile);
    send(c, { t: 'matched', callId: id, peer: { uid: p.uid, username: p.username, avatar: avatarOf(p), lang: other.lang, level: p.privacy.showLevel ? other.level : '' }, expires: Math.round(ACCEPT_MS / 1000) });
  }
  m.timer = setTimeout(() => unmatch(m, null, false), ACCEPT_MS);
}

/** A match that never became a call. `by` said no (null = the 15 s ran out); `again` puts `by` back in the queue too. */
function unmatch(m, by, again) {
  clearTimeout(m.timer); matches.delete(m.id);
  const now = Date.now();
  for (const [c, e, other] of [[m.a, m.ea, m.eb], [m.b, m.eb, m.ea]]) {
    c.endedAt = now;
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
  track('call_started', { side: 'a' }, { mobile: m.ea.mobile }); track('call_started', { side: 'b' }, { mobile: m.eb.mobile });
  const log = calls.get(m.id); if (log) { log.start = m.startAt; logCall(log); }
  const topic = m.ea.mode === 'challenge' ? pick(TOPICS) : undefined;
  const topicFor = (c) => (c.ui === 'hi' ? TOPICS_HI[TOPICS.indexOf(topic)] : topic);
  // exchange switch on: `start` also says whether captions exist on this server and, for an exchange call, carries the invitation, topic and plan
  const extra = X ? { features: { captions: X.captionsOn() === true }, ...(m.x ? { exchange: m.x } : {}) } : {};
  for (const c of [m.a, m.b]) { c.state = 'call'; send(c, { t: 'start', callId: m.id, initiator: c === m.a, ...(topic ? { topic: topicFor(c) } : {}), ...extra }); }
  m.timer = setTimeout(() => endCall(m, null, 'timeout'), CALL_MAX_MS);
  // the length so far goes to the call log every 10 s, so a crash or restart loses at most the last 10 s of a call
  m.beat = setInterval(() => { const row = calls.get(m.id); if (row && !row.end) { row.seconds = Math.max(0, Math.round((Date.now() - m.startAt) / 1000)); callDb.save(); } }, CALL_BEAT_MS);
  m.beat.unref();
}

function endCall(m, by, why) {
  clearTimeout(m.timer); clearInterval(m.beat); matches.delete(m.id);
  const now = Date.now();
  const seconds = Math.max(0, Math.round((now - m.startAt) / 1000));
  const log = calls.get(m.id); if (log) { log.seconds = seconds; log.end = why; logCall(log); }
  track('call_ended', { seconds, side: 'a' }, { mobile: m.ea.mobile }); track('call_ended', { seconds, side: 'b' }, { mobile: m.eb.mobile });
  for (const c of [m.a, m.b]) {
    send(c, { t: 'ended', callId: m.id, reason: why === 'timeout' ? 'timeout' : c === by ? 'you' : why === 'drop' ? 'drop' : 'peer', seconds });
    idle(c); c.endedAt = now;
  }
  if (m.x && X) Promise.resolve().then(() => X.ended(m.id, seconds, why)).catch((e) => console.error('exchange: call end not saved', e?.code || e?.message));
}

/** Is this socket still there? It must answer a ping within PROBE_MS. */
function probe(conn) {
  return new Promise((done) => {
    if (conn.state === 'gone' || conn.ws.readyState !== 1) return done(false);
    const pong = () => { clearTimeout(timer); done(true); };
    const timer = setTimeout(() => { conn.ws.off('pong', pong); done(false); }, PROBE_MS);
    conn.ws.once('pong', pong);
    try { conn.ws.ping(); } catch { clearTimeout(timer); conn.ws.off('pong', pong); done(false); }
  });
}
/**
 * A newer socket of the same account needs to know whether an older one is alive (the phone changed network: the old
 * connection never closed, it just went silent). A dead one is closed now, with its queue entry, match or call,
 * instead of holding the account's one live slot until the 20 s ping round finds it. Resolves true when it is alive.
 */
async function dropIfDead(old) {
  const alive = await probe(old);
  if (!alive && old.state !== 'gone') { kick(old, 4002, 'stale'); try { old.ws.terminate(); } catch { /* gone */ } }
  return alive;
}

function find(conn, f, now = Date.now()) {
  if (verifyToken(conn.token)?.mobile !== conn.mobile) { fail(conn, 'AUTH'); return kick(conn, 4001, 'auth'); }       // signed out or expired since `auth`
  if (conn.state !== 'idle') return fail(conn, 'BAD_STATE');
  learnerLangs(conn.mobile, { uiLang: f.uiLang }).then((l) => { conn.ui = l.ui; });   // the app language of the topic shown when the call starts
  const lang = typeof f.lang === 'string' && /^[a-z]{2,3}$/.test(f.lang) ? f.lang : null;
  const level = f.level === '' || LEVELS.includes(f.level) ? f.level : null;                // '' = not measured: any level
  const pref = ['any', 'opposite', 'same'].includes(f.pref) ? f.pref : null;
  const mode = ['talk', 'challenge'].includes(f.mode) ? f.mode : null;
  if (!lang || level === null || !pref || !mode) return fail(conn, 'BAD_STATE');
  const other = live.get(conn.mobile);
  if (other && other !== conn) {
    // BUSY only when the other socket really is there; a dead one is replaced and this search goes ahead
    if (conn.probing) return undefined;
    conn.probing = true;
    dropIfDead(other).then((alive) => {
      conn.probing = false;
      if (conn.state !== 'idle') return;
      if (alive) fail(conn, 'BUSY'); else find(conn, f);
    }).catch((e) => { conn.probing = false; console.error('ws probe failed', e.message); });
    return undefined;
  }
  const p = profileOf(conn.mobile);
  const why = gate(p, conn.mobile, now);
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
    // a reconnect: an older socket of this account that is queued, matched or in a call is checked at once
    for (const c of mine) if (c.state !== 'idle') dropIfDead(c).catch((e) => console.error('ws probe failed', e.message));
    mine.add(conn); socks.set(user.mobile, mine);
    const p = profileOf(user.mobile);
    return send(conn, { t: 'ready', uid: p.uid, username: p.username });
  }
  const m = conn.match;
  // the call or match of this socket was just ended from the other side (the peer hung up at the same moment, a block,
  // the accept window): an `end` that was already on its way is not the client's mistake
  const late = now - (conn.endedAt || 0) < LATE_MS;
  switch (f.t) {
    case 'ping': return send(conn, { t: 'pong' });
    case 'find': return find(conn, f, now);
    case 'cancel':
      if (conn.state === 'queued') { unqueue(conn); return idle(conn); }
      if (conn.state === 'matched') return unmatch(m, conn, false);
      if (conn.state === 'xwait') return leaveX(conn);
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
      if (conn.state === 'xwait') return leaveX(conn);
      return late ? undefined : fail(conn, 'BAD_STATE');
    case 'next': {
      if (conn.state === 'matched') return unmatch(m, conn, true);
      if (conn.state === 'call') endCall(m, conn, 'end');
      if (conn.state !== 'idle' || !conn.params) return fail(conn, 'BAD_STATE');
      return find(conn, conn.params, now);
    }
    // Human Language Exchange (M9). With the exchange switch off these answer BAD_STATE, exactly like any unknown frame.
    case 'xjoin': return joinExchange(conn, f);
    case 'xstate': return xstate(conn, f);
    case 'sharehint': return sharehint(conn, f);
    case 'captions': captionsFrame(conn, f); return undefined;
    default: return fail(conn, 'BAD_STATE');
  }
}

function onClose(conn) {
  if (conn.state === 'gone') return;
  clearTimeout(conn.authTimer); conn.authed();
  if (conn.state === 'queued') unqueue(conn);
  else if (conn.state === 'matched') { const m = conn.match; conn.state = 'gone'; unmatch(m, conn, false); }
  else if (conn.state === 'call') endCall(conn.match, conn, 'drop');
  else if (conn.state === 'xwait' || conn.state === 'xstart') { if (xwaiting.get(conn.mobile) === conn) xwaiting.delete(conn.mobile); if (X && conn.xinv) X.leave(conn.mobile, conn.xinv).catch(() => {}); }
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
  else if (c.state === 'xwait') leaveX(c);                              // waiting for an exchange partner
  else return;
  fail(c, code);
}

/** A person who may no longer take part (paused or banned): out of the queue, a pending match cancelled, a running call ended; the socket is told why. */
function stopActivity(mobile, code) {
  const c = live.get(mobile);
  if (!c) return;
  if (c.state === 'call') { endCall(c.match, c, 'end'); fail(c, code); }
  else dropFromQueue(mobile, code);
}

/**
 * `mobile` blocked or reported `peer`: whatever the two have going right now stops. A pending match is cancelled
 * (`ended` reason `you` here, `declined` there and the other side keeps searching); a running call ends for both.
 */
function separate(mobile, peer) {
  const c = live.get(mobile); const m = c?.match;
  if (!m || (m.a === c ? m.b : m.a).mobile !== peer) return;
  if (c.state === 'matched') { unmatch(m, c, false); send(c, { t: 'ended', callId: m.id, reason: 'you', seconds: 0 }); }
  else if (c.state === 'call') endCall(m, c, 'end');
}

// sign-out: every signaling socket of the account is closed; a call ends for the peer with reason `drop`
onAuth('signout', (mobile) => { for (const c of [...(socks.get(mobile) || [])]) { fail(c, 'AUTH'); kick(c, 4001, 'signed out'); } });
// a real name saved after the username: the username must be chosen again when it now gives the name away
onAuth('name', (mobile, name) => {
  const p = profiles[mobile];
  if (!p || !p.username) return;
  const review = !usernameOk(p.username, p.ownName ? '' : name);   // a name the learner built from their own first name on purpose stays
  if (review === (p.usernameReview === true)) return;
  if (review) p.usernameReview = true; else delete p.usernameReview;
  db.save();
  if (review) dropFromQueue(mobile, 'PROFILE_INCOMPLETE');
});

// ---------------------------------------------------------------- FEAT-007: minor safe mode
/** A minor's public identity goes: the username is released (held 14 days, like any rename) and the leaderboard is off. true when something changed. */
function hideMinor(mobile, p, now = Date.now()) {
  let changed = false;
  if (p.username) { releaseName(mobile, p, now); p.username = ''; delete p.usernameReview; changed = true; }
  if (!p.privacy || p.privacy.onLeaderboard !== false) { p.privacy = { showLevel: true, allowCalls: true, ...(p.privacy || {}), onLeaderboard: false }; changed = true; }
  return changed;
}
/**
 * Called by ageroutes.js once an age answer is stored. When the account is now a minor (13-17, AGE_GATE on): its username is released,
 * the leaderboard is switched off, it leaves the call queue (a pending match or running call ends), and its earlier raw product events
 * are deleted (the same "stop and forget" as the events opt-out). Any other band: nothing. Never throws.
 */
export async function onAgeSet(mobile, band) {
  if (!gateOn() || band !== '13-17' || !mobile) return;
  try {
    const p = profiles[mobile];
    if (p && hideMinor(mobile, p)) await db.flush();
    stopActivity(mobile, 'PROFILE_INCOMPLETE');
  } catch (e) { console.error('age: the minor profile was not cleaned', e.message); }
  try { await forgetEvents(mobile); } catch (e) { console.error('age: the earlier events of a minor were not deleted', e.message); }
}

// ---------------------------------------------------------------- account deletion / export
const REPORTS = path.join(DATA, 'reports.jsonl');
let reportsBusy = Promise.resolve();
/** Everything that touches reports.jsonl runs one after the other (an append never meets a rewrite). */
const onReports = (fn) => { const run = reportsBusy.then(fn, fn); reportsBusy = run.catch(() => {}); return run; };
const GONE = 'deleted';

/** In reports.jsonl the account's mobile, uid and username become "deleted"; the report text and the other person stay. */
async function anonymiseReports(mobile) {
  await onReports(async () => {
    let raw;
    try { raw = await fs.promises.readFile(REPORTS, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
    let changed = false;
    const out = raw.split('\n').map((l) => {
      if (!l.trim()) return l;
      let r;
      try { r = JSON.parse(l); } catch { return l; }
      for (const side of ['reporter', 'reported']) if (r?.[side]?.mobile === mobile) { r[side] = { mobile: GONE, uid: GONE, username: GONE }; changed = true; }
      return JSON.stringify(r);
    });
    if (!changed) return;
    const tmp = `${REPORTS}.tmp`;
    await fs.promises.writeFile(tmp, out.join('\n'), { mode: 0o600 });
    await fs.promises.rename(tmp, REPORTS);
  });
}

/**
 * Deletes everything of this account that community.js keeps. The in-memory part runs at once (so nothing can bring the
 * account back before the disk write), the promise resolves when it is on disk. Idempotent.
 */
export async function eraseCommunity(mobile) {
  for (const c of [...(socks.get(mobile) || [])]) { fail(c, 'AUTH'); kick(c, 4001, 'account deleted'); }       // queue entry, pending match and running call end here
  const p = profiles[mobile];
  const uid = p?.uid;
  for (const fn of beforeErase) { try { fn(mobile, uid); } catch (e) { console.error('exchange: erase hook failed', e?.message); } }       // M9: the uid is read here, before the profile goes
  if (p) {
    // a banned person, or one with 2+ strikes, must not get a clean start by deleting the account: a tiny record keyed by a hash of the number (no number, no name) is kept
    if (p.banned === true || (p.strikes || 0) >= 2) safetyFlags[safetyKey(mobile)] = { banned: p.banned === true, strikes: p.strikes || 0, at: new Date().toISOString() };
    delete profiles[mobile]; byUid.delete(uid);
    const k = p.username ? nameKey(p.username) : '';
    if (k && byName.get(k) === mobile) byName.delete(k);
    for (const [name, h] of held) if (h.mobile === mobile) held.delete(name);
    for (const o of Object.values(profiles)) if (Array.isArray(o.blocked)) o.blocked = o.blocked.filter((u) => u !== uid);       // nobody keeps a block on a person who no longer exists
  }
  recent.delete(mobile); finds.delete(mobile); live.delete(mobile); socks.delete(mobile);
  for (const [m, a] of recent) recent.set(m, a.filter((r) => r.peer !== mobile));
  for (const r of rows) { if (r.a === mobile) r.a = GONE; if (r.b === mobile) r.b = GONE; }                        // the call log keeps lengths and ratings, not who
  db.scrubBak((v) => { delete v[mobile]; if (uid) for (const o of Object.values(v)) if (Array.isArray(o?.blocked)) o.blocked = o.blocked.filter((u) => u !== uid); });
  callDb.scrubBak((v) => { if (Array.isArray(v)) for (const r of v) { if (r.a === mobile) r.a = GONE; if (r.b === mobile) r.b = GONE; } });
  await db.flush();
  await callDb.flush();
  await modDb.flush();
  await anonymiseReports(mobile);
}

/** The community data of one account for the export: its own profile, block list (as public names), and its call history without the other person. */
export function exportCommunity(mobile) {
  const p = profiles[mobile];
  if (!p) return null;
  const { reports, oldNames, blocked, needsReview, suspendedAt, ...profile } = p;
  return {
    profile,
    moderation: { suspendedUntil: suspended(p) ? p.suspendedUntil : 0, banned: p.banned === true, strikes: p.strikes || 0 },
    blocked: (blocked || []).map((uid) => profiles[byUid.get(uid)]).filter(Boolean).map(publicUser),
    calls: rows.filter((c) => c.a === mobile || c.b === mobile).map((c) => ({ id: c.id, at: c.at, start: c.start, seconds: c.seconds || 0, lang: c.lang, mode: c.mode, end: c.end || null, yourRating: c.fb?.[c.a === mobile ? 'a' : 'b'] ?? null })),
  };
}

// ---------------------------------------------------------------- what moderation.js (the admin tools) may do
export const modFind = (uid) => { const mobile = typeof uid === 'string' ? byUid.get(uid) : null; return mobile && profiles[mobile] ? { mobile, p: profiles[mobile] } : null; };
export const modProfiles = () => Object.entries(profiles);
export const modSuspended = suspended;
export const modFlush = () => db.flush();
/** Take back the report entries that count toward an automatic suspension (a dismissed report no longer counts). `entries` = [{ by: reporter uid, at: ms }]. */
export function modUncount(p, entries) {
  if (!Array.isArray(p.reports) || !entries.length) return;
  p.reports = p.reports.filter((r) => !entries.some((e) => e.by === r.by && e.at === r.at));
}
/** An admin pause, ban or lift. Ends whatever the person has going now. `kind`: 'suspend_24h' | 'suspend_7d' | 'ban' | 'lift' | 'clear_review'. */
export function modApply(mobile, p, kind, now = Date.now()) {
  if (kind === 'suspend_24h' || kind === 'suspend_7d') {
    p.strikes = (p.strikes || 0) + 1; p.suspendedAt = now; p.suspendedUntil = now + (kind === 'suspend_24h' ? SUSPEND_MS : SUSPEND_LONG_MS); delete p.needsReview;
    stopActivity(mobile, 'SUSPENDED');
  } else if (kind === 'ban') {
    p.banned = true; delete p.needsReview;
    stopActivity(mobile, 'BANNED');
  } else if (kind === 'lift') {
    p.suspendedUntil = 0; delete p.banned; delete p.needsReview;
    delete safetyFlags[safetyKey(mobile)];                        // the kept record of an earlier deletion goes too
    modDb.save();
  } else if (kind === 'clear_review') delete p.needsReview;
}

// ---------------------------------------------------------------- Human Language Exchange (M9): hooks
// server/learning/exchange registers its functions with setExchangeHooks() when the exchange switch is on and MySQL is there. Until then X is null and
// every frame and route below behaves exactly as before (the new frames answer BAD_STATE like any unknown frame). Nothing here reads MySQL.
//   X.join(mobile, invitationId) -> { state, inv }     X.leave(mobile, invitationId)      X.begin(invitationId, callId) -> { plan, topicCode } | null
//   X.ended(callId, seconds, why)   X.failed(invitationId)   X.onBlock(mobile, peer)   X.onReport(info)   X.talk(callId, mobile, numbers)
//   X.captionsOn() -> bool   X.captionsActive(callId, [mobile, mobile])
let X = null;
export function setExchangeHooks(h) { X = h && typeof h === 'object' ? h : null; }
const beforeErase = [];
/** fn(mobile, uid) runs at the start of an account deletion, while the uid still exists (the exchange eraser needs it to anonymise cases). */
export const beforeCommunityErase = (fn) => { if (typeof fn === 'function') beforeErase.push(fn); };
const xwaiting = new Map();    // mobile -> the socket that sent xjoin and waits for the partner

/** Why this account may not take part in an exchange now: the same codes as the call search (PROFILE_INCOMPLETE, BANNED, SUSPENDED, CALLS_OFF), or null. */
export const exchangeGate = (mobile) => { const p = profiles[mobile]; return p ? gate(p, mobile) : 'PROFILE_INCOMPLETE'; };
/** true when either of the two blocked the other (never says which). */
export function blockedEitherWay(m1, m2) {
  const a = profiles[m1]; const b = profiles[m2];
  return !!a && !!b && (a.blocked.includes(b.uid) || b.blocked.includes(a.uid));
}
/** Every mobile that the person blocked or that blocked the person. For the server only; never sent to anybody. */
export function blockedMobiles(mobile) {
  const p = profiles[mobile]; const out = new Set();
  if (!p) return out;
  for (const uid of p.blocked) { const m = byUid.get(uid); if (m) out.add(m); }
  for (const [m, o] of Object.entries(profiles)) if (m !== mobile && Array.isArray(o.blocked) && o.blocked.includes(p.uid)) out.add(m);
  return out;
}
export const mobileOfUid = (uid) => (typeof uid === 'string' ? byUid.get(uid) || null : null);
/** What another person may see of an account: uid, nickname, avatar, level (only when the owner shows it). null when there is no such profile. */
export const publicOf = (mobile) => { const p = profiles[mobile]; return p ? { uid: p.uid, username: p.username, avatar: avatarOf(p), level: p.privacy?.showLevel ? levelOf(p) : '', showLevel: p.privacy?.showLevel !== false } : null; };
export const isOnline = (mobile) => socks.has(mobile);
/** The call-log row (a running or finished call), or null. */
export const callRow = (callId) => (typeof callId === 'string' ? calls.get(callId) || null : null);
/** A RUNNING call of this person: { id, side: 'a'|'b', peer: mobile, cap: {a, b}, tr: {a, b}, x } or null (for anyone else, for a finished call). */
export function liveCall(callId, mobile) {
  const m = typeof callId === 'string' ? matches.get(callId) : null;
  if (!m || !m.startAt) return null;
  const side = m.a.mobile === mobile ? 'a' : m.b.mobile === mobile ? 'b' : null;
  return side ? { id: m.id, side, peer: (side === 'a' ? m.b : m.a).mobile, cap: { ...m.cap }, tr: { ...m.tr }, x: m.x || null } : null;
}
/** Send one frame to one person of a running call. true when it was written. */
export function sendCall(callId, mobile, frame) {
  const m = matches.get(callId);
  const c = m && [m.a, m.b].find((x) => x.mobile === mobile);
  if (!c || c.ws.readyState !== 1) return false;
  send(c, frame);
  return true;
}
/** A caption problem is told as captions_state.why, never as an error frame (an error frame ends the call on the phone). */
export function captionsWhy(callId, why) { const m = matches.get(callId); if (m && m.startAt) captionsState(m, why); }
/** An invitation was closed (declined, cancelled, blocked): a person waiting in it is told and let go. */
export function xRelease(invitationId) {
  for (const c of [...xwaiting.values()]) {
    if (c.xinv !== invitationId || c.state !== 'xwait') continue;
    xwaiting.delete(c.mobile); c.xinv = 0; idle(c);
    send(c, { t: 'xjoin_state', invitationId, state: 'expired' });
  }
}

/** A socket stops waiting (cancel, end, a pause or ban): its join is taken back in the database, no penalty. */
function leaveX(conn) {
  const id = conn.xinv;
  if (xwaiting.get(conn.mobile) === conn) xwaiting.delete(conn.mobile);
  conn.xinv = 0; idle(conn);
  if (X && id) X.leave(conn.mobile, id).catch(() => {});
}

/** xjoin: this person is ready for an invitation that both sides accepted. A call starts only when BOTH sent xjoin inside the 10 minute window. */
function joinExchange(conn, f) {
  if (!X) return fail(conn, 'BAD_STATE');
  if (conn.state !== 'idle' || conn.xbusy) return fail(conn, 'BAD_STATE');
  const id = f.invitationId;
  if (!Number.isSafeInteger(id) || id < 1) return fail(conn, 'BAD_STATE');
  const why = exchangeGate(conn.mobile);
  if (why) return fail(conn, why);
  const other = live.get(conn.mobile);
  if (other && other !== conn) return fail(conn, 'BUSY');
  const mobile = conn.mobile;
  conn.xbusy = true;
  X.join(mobile, id).then((r) => {
    conn.xbusy = false;
    const joined = r.state === 'waiting' || r.state === 'both';
    if (!joined) {
      if (conn.state !== 'idle') return undefined;
      return r.state === 'none' ? fail(conn, 'BAD_STATE') : send(conn, { t: 'xjoin_state', invitationId: id, state: r.state === 'not_ready' ? 'not_ready' : 'expired' });
    }
    // closed or changed while the database was answering: the join is taken back
    if (conn.state !== 'idle' || (live.get(mobile) && live.get(mobile) !== conn)) { X.leave(mobile, id).catch(() => {}); return undefined; }
    conn.state = 'xwait'; conn.xinv = id; live.set(mobile, conn); xwaiting.set(mobile, conn);
    const peer = xwaiting.get(r.inv.a === mobile ? r.inv.b : r.inv.a);
    if (peer && peer !== conn && peer.xinv === id && peer.state === 'xwait') return beginExchange(r.inv.a === mobile ? conn : peer, r.inv.a === mobile ? peer : conn, r.inv);
    return send(conn, { t: 'xjoin_state', invitationId: id, state: 'waiting' });
  }).catch((e) => { conn.xbusy = false; console.error('exchange: xjoin failed', e?.code || e?.message); if (conn.state === 'idle') fail(conn, 'BAD_STATE'); });
  return undefined;
}

/** Both sides joined: the call row and session are written, then the normal call start (with the plan). connA = the person who invited. */
async function beginExchange(connA, connB, inv) {
  const pair = [connA, connB];
  for (const c of pair) c.state = 'xstart';
  const callId = crypto.randomBytes(12).toString('base64url');
  let r = null; let broke = false;
  try { r = await X.begin(inv.id, callId); } catch (e) { broke = true; console.error('exchange: could not start', e?.code || e?.message); }
  const alive = pair.every((c) => c.state === 'xstart');
  if (!r || !alive) {
    for (const c of pair) {
      if (c.state !== 'xstart') continue;
      if (xwaiting.get(c.mobile) === c) xwaiting.delete(c.mobile);
      c.xinv = 0; idle(c);
      if (broke) { fail(c, 'BAD_STATE'); X.leave(c.mobile, inv.id).catch(() => {}); } else send(c, { t: 'xjoin_state', invitationId: inv.id, state: 'expired' });
    }
    if (r) X.failed(inv.id).catch(() => {});          // it was written as started but a socket went away first
    return;
  }
  const now = Date.now();
  const m = { id: callId, a: connA, b: connB, ea: { mobile: connA.mobile, mode: 'exchange' }, eb: { mobile: connB.mobile, mode: 'exchange' }, acc: new Set(pair), startAt: 0, timer: null,
    x: { invitationId: inv.id, topicCode: r.topicCode || null, plan: r.plan }, cap: { a: 0, b: 0 }, tr: { a: '', b: '' }, hintsOk: { a: false, b: false }, pend: { a: [], b: [] } };
  matches.set(callId, m);
  logCall({ id: callId, a: connA.mobile, b: connB.mobile, at: now, start: 0, seconds: 0, lang: inv.langPair?.bTeaches || '', mode: 'exchange', x: inv.id });
  for (const c of pair) { if (xwaiting.get(c.mobile) === c) xwaiting.delete(c.mobile); c.xinv = 0; c.state = 'matched'; c.match = m; send(c, { t: 'xjoin_state', invitationId: inv.id, state: 'both_joined' }); }
  startCall(m);
}

const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
/** The exchange frame that carries the phone's numbers and consents. Every field is checked; the answer is xstate_ok. */
function xstate(conn, f) {
  if (!X) return fail(conn, 'BAD_STATE');
  const m = conn.match;
  if (conn.state !== 'call' || !m || !m.x || f.callId !== m.id) return fail(conn, 'BAD_STATE');
  const side = m.a === conn ? 'a' : 'b';
  const d = f.data && typeof f.data === 'object' && !Array.isArray(f.data) ? f.data : {};
  if (f.event === 'segment') { if (!intIn(d.index, 0, 8)) return fail(conn, 'BAD_STATE'); }
  else if (f.event === 'consent_captions') { if (captionsFrame(conn, { on: d.on, translateTo: d.translateTo }) !== true) return undefined; }
  else if (f.event === 'consent_hints') {
    if (typeof d.on !== 'boolean') return fail(conn, 'BAD_STATE');
    m.hintsOk[side] = d.on; if (!d.on) m.pend[side] = [];
    flushHints(m);
  } else if (f.event === 'talk') {
    // numbers only, measured on the phone with the VAD; the server keeps the larger value of a counter inside one call
    if (!intIn(d.talkMs, 0, CALL_MAX_MS) || !intIn(d.turns, 0, 5000) || (d.hintsUsed !== undefined && !intIn(d.hintsUsed, 0, 500)) || (d.wordsSaved !== undefined && !intIn(d.wordsSaved, 0, 500))) return fail(conn, 'BAD_STATE');
    X.talk(m.id, conn.mobile, { talkMs: d.talkMs, turns: d.turns, hintsUsed: d.hintsUsed || 0, wordsSaved: d.wordsSaved || 0 }).catch((e) => console.error('exchange: numbers not saved', e?.code || e?.message));
  } else return fail(conn, 'BAD_STATE');
  send(conn, { t: 'xstate_ok', callId: m.id, event: f.event });
  return undefined;
}

/** sharehint: this person agrees to share hints with the partner (and gives one). Delivered only after BOTH sides did; until then it stays here, in memory. */
function sharehint(conn, f) {
  if (!X) return fail(conn, 'BAD_STATE');
  const m = conn.match;
  if (conn.state !== 'call' || !m || !m.x || f.callId !== m.id) return fail(conn, 'BAD_STATE');
  const hint = typeof f.hint === 'string' ? f.hint.replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim().slice(0, 200) : '';
  if (!hint) return fail(conn, 'BAD_STATE');
  const side = m.a === conn ? 'a' : 'b';
  m.hintsOk[side] = true;
  m.pend[side] = [...m.pend[side], hint].slice(-5);
  const both = flushHints(m);
  send(conn, { t: 'xstate_ok', callId: m.id, event: 'sharehint', ...(both ? {} : { waiting: true }) });
  return undefined;
}
/** When both sides agreed, every waiting hint goes to the other side. */
function flushHints(m) {
  if (!m.hintsOk.a || !m.hintsOk.b) return false;
  for (const [from, to] of [['a', m.b], ['b', m.a]]) { for (const text of m.pend[from]) send(to, { t: 'hint', callId: m.id, text }); m.pend[from] = []; }
  return true;
}

/**
 * captions / consent_captions: this person says yes or no to live captions in this call (and the language they want them in). Captions are active
 * only while BOTH said yes. Returns true when the frame was accepted. A problem is always told as captions_state.why, never as an error frame.
 */
function captionsFrame(conn, f) {
  if (!X) return fail(conn, 'BAD_STATE');
  const m = conn.match;
  if (conn.state !== 'call' || !m || typeof f.on !== 'boolean') return fail(conn, 'BAD_STATE');
  const tr = f.translateTo === undefined || f.translateTo === '' || f.translateTo === null ? '' : typeof f.translateTo === 'string' && /^[a-z]{2,3}$/.test(f.translateTo) ? f.translateTo : null;
  if (tr === null) return fail(conn, 'BAD_STATE');
  if (X.captionsOn() !== true) { send(conn, { t: 'captions_state', you: false, peer: false, active: false, why: 'off_server' }); return false; }
  const side = m.a === conn ? 'a' : 'b';
  m.cap[side] = f.on ? Date.now() : 0; m.tr[side] = f.on ? tr : '';
  const log = calls.get(m.id); if (log) { log.cap = { a: m.cap.a, b: m.cap.b }; callDb.save(); }        // the consent time of each side is kept on the call row (no new table)
  captionsState(m);
  if (m.cap.a && m.cap.b) Promise.resolve().then(() => X.captionsActive(m.id, [m.a.mobile, m.b.mobile])).catch(() => {});
  return true;
}
function captionsState(m, why = '') {
  for (const [c, me, you] of [[m.a, 'a', 'b'], [m.b, 'b', 'a']]) {
    const y = !!m.cap[me]; const p = !!m.cap[you];
    const active = y && p && !why;
    send(c, { t: 'captions_state', you: y, peer: p, active, why: why || (active ? '' : !y && !p ? 'off' : y ? 'waiting_peer' : 'peer_asked') });
  }
}

export const communityInfo = () => ({ queue: queue.length, calls: [...matches.values()].filter((m) => m.startAt).length });

// ---------------------------------------------------------------- mount: HTTP routes + the /api/ws upgrade
export function mountCommunity(app, server) {
  const auth = requireAuth(true);                           // a community profile always belongs to a signed-in account
  const bad = (res, code = 'BAD_REQUEST', status = 400) => res.status(status).json({ error: code });

  // GET /api/me?usage=1 adds today's AI use ({ chat, stt, tts, other, limitChat, ... }); without it the answer is unchanged
  app.get('/api/me', auth, limit('meget', 120), (req, res) => res.json(req.query.usage === '1' ? { ...meOf(req.user.mobile), usage: usageOf(req.user.mobile) } : meOf(req.user.mobile)));

  app.post('/api/me', auth, limit('me', 30), async (req, res) => {
    const b = req.body;
    const mobile = req.user.mobile;
    const p = profileOf(mobile);
    const now = Date.now();
    const next = {};
    // FEAT-007: a minor (13-17, AGE_GATE on) has no public name and is never on the leaderboard. Dropped, not refused: the app's sync retries.
    const minor = isMinor(mobile);
    if (minor) b.username = undefined;
    // the name the account already has (and that is not under review) is not a change: the app sends it with every profile save
    if (b.username !== undefined && !(b.username === p.username && p.username && !p.usernameReview)) {
      // ownName: an adult chose a name made from their own first name (offered as an option, never the default)
      const own = b.ownName === true && !minor;
      if (!usernameOk(b.username, own ? '' : req.user.name)) return bad(res, 'BAD_USERNAME');
      // taken = somebody else has it or a look-alike of it (TaIkStar / Ta1kStar / Talk_Star), or left it under 14 days ago
      if (!nameFree(b.username, mobile, now)) return bad(res, 'USERNAME_TAKEN', 409);
      next.username = b.username;
      next.ownName = own;
    }
    if (b.gender !== undefined) { if (!GENDERS.includes(b.gender)) return bad(res); next.gender = b.gender; }
    if (b.adult !== undefined) { if (typeof b.adult !== 'boolean') return bad(res); next.adult = b.adult; }
    if (b.avatar !== undefined) { if (!AVATARS.includes(b.avatar)) return bad(res); next.avatar = b.avatar; }      // an id from the catalog, never free text
    if (b.level !== undefined) { if (b.level !== '' && !LEVELS.includes(b.level)) return bad(res); next.level = b.level; }      // '' = not measured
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
    if (minor && next.privacy) next.privacy.onLeaderboard = false;
    if (next.username !== undefined && next.username !== p.username) {
      if (p.username) releaseName(mobile, p, now);
      byName.set(nameKey(next.username), mobile);
    }
    Object.assign(p, next);
    if (next.username !== undefined) delete p.usernameReview;          // it was just checked against the real name
    if (minor) hideMinor(mobile, p, now);                              // a name or leaderboard place kept from before goes too
    const why = gate(p, mobile);
    if (why) dropFromQueue(mobile, why);                               // no longer call-ready: out of the queue / pending match
    // searching for the opposite gender needs a gender of male or female: a search that was valid when it started is not any more
    else if (live.get(mobile)?.entry?.pref === 'opposite' && p.gender !== 'male' && p.gender !== 'female') dropFromQueue(mobile, 'PREF_NEEDS_GENDER');
    await db.flush();                                                  // answered only once the change is on disk
    res.json(meOf(mobile));
  });

  // ?base=Tiger -> Tiger + numbers (a nickname the learner said); ?own=1 -> their own first name + numbers (not for a minor)
  app.get('/api/username/suggest', auth, limit('suggest', 30), (req, res) => {
    const own = req.query.own === '1' && !isMinor(req.user.mobile);
    const base = own ? String(req.user.name || '').trim().split(/\s+/)[0] : typeof req.query.base === 'string' ? req.query.base.slice(0, 40) : '';
    if ((own || req.query.base) && !shortBase(base)) return res.json({ names: [] });
    // the whole word is checked before it is cut to 5 letters ("chutiya" must not slip through as "Chuti")
    const whole = String(base).replace(/[^A-Za-z]/g, '');
    if (whole && !usernameOk(`${whole.slice(0, 15)}1`.padStart(3, 'X'), own ? '' : req.user.name)) return res.json({ names: [] });
    res.json({ names: suggestNames(req.user.name, 6, req.user.mobile, { base, ownName: own }) });
  });

  app.get('/api/blocks', auth, limit('blocksget', 60), (req, res) => {
    const p = profileOf(req.user.mobile);
    res.json({ blocked: p.blocked.map((uid) => profiles[byUid.get(uid)]).filter(Boolean).map(publicUser) });
  });
  const target = (req) => { const m = typeof req.body.uid === 'string' ? byUid.get(req.body.uid) : null; return m && m !== req.user.mobile ? m : null; };
  /** false when the list is full: nobody is ever dropped from it to make room. */
  const block = (p, uid) => { if (p.blocked.includes(uid)) return true; if (p.blocked.length >= BLOCKS_MAX) return false; p.blocked.push(uid); return true; };
  app.post('/api/blocks', auth, limit('blocks', 30), async (req, res) => {
    const m = target(req);
    if (!m) return bad(res, 'NO_USER', 404);
    if (!block(profileOf(req.user.mobile), profiles[m].uid)) return bad(res, 'BLOCK_LIST_FULL');
    separate(req.user.mobile, m);                                      // a pending match or running call between the two ends now
    if (X) await X.onBlock(req.user.mobile, m).catch((e) => console.error('exchange: block not applied', e?.code || e?.message));       // open exchange invitations between the two close
    await db.flush();
    res.json({ ok: true });
  });
  app.post('/api/blocks/remove', auth, limit('blocks', 30), async (req, res) => {
    const p = profileOf(req.user.mobile);
    const kept = p.blocked.filter((u) => u !== req.body.uid);
    if (kept.length !== p.blocked.length) { p.blocked = kept; await db.flush(); }
    res.json({ ok: true });
  });

  app.post('/api/reports', auth, limit('reports', 10, 3600000), async (req, res) => {
    const { callId, reason } = req.body;
    if (!REASONS.includes(reason)) return bad(res);
    const m = target(req);
    const call = m ? sharedCall(callId, req.user.mobile, m) : null;
    if (!call) return bad(res, 'NO_CALL', 404);
    const now = Date.now();
    const me = profileOf(req.user.mobile);
    const them = profiles[m];
    block(me, them.uid);                                               // a full block list does not stop the report
    separate(req.user.mobile, m);
    // A report counts toward a suspension once per reporter in 7 days, and only about a match from the last 7 days.
    // A repeat (the same person again, about an old or a new call) is filed for review and changes nothing else: it
    // keeps the date of the first report, so it ages out. Reports that already led to a suspension are not used twice.
    const reports = (them.reports || []).filter((r) => now - r.at < WEEK_MS);
    const counted = !reports.some((r) => r.by === me.uid) && now - (call.at || call.start || 0) < WEEK_MS;
    if (counted) reports.push({ by: me.uid, at: now, reason });
    them.reports = reports;
    // an under-age report is never left to the 3-reporter rule: the person is put on a 24 h hold at once and a human decides
    let alertText = '';
    if (counted && reason === 'underage' && them.banned !== true) {
      if (!suspended(them, now)) { them.strikes = (them.strikes || 0) + 1; them.suspendedAt = now; }
      them.suspendedUntil = Math.max(them.suspendedUntil || 0, now + SUSPEND_MS);       // never shortens a longer pause
      them.needsReview = true;
      alertText = `Under-age report: ${alertName(them.username)} is on a 24 hour hold until a person reviews it (${reports.length} report(s) in 7 days).`;
      stopActivity(m, 'SUSPENDED');
    }
    const lastSuspension = them.suspendedAt || (them.suspendedUntil ? them.suspendedUntil - SUSPEND_MS : 0);       // when the last suspension began
    const willSuspend = counted && them.banned !== true && !suspended(them, now) && reports.filter((r) => r.at > lastSuspension).length >= 3;       // 3 distinct reporters in 7 days
    if (willSuspend) {
      them.strikes = (them.strikes || 0) + 1;                          // 1st = 24 h, 2nd and later = 7 days; an automatic step is never a permanent ban
      them.suspendedAt = now;
      them.suspendedUntil = now + (them.strikes === 1 ? SUSPEND_MS : SUSPEND_LONG_MS);
      alertText = `Automatic pause: ${alertName(them.username)} was reported by 3 different people in 7 days (strike ${them.strikes}, ${them.strikes === 1 ? '24 hours' : '7 days'}).`;
      if (them.strikes >= 3) { them.needsReview = true; alertText += ' This is the 3rd strike or more: it needs a person to review it.'; }
      stopActivity(m, 'SUSPENDED');
    }
    if (alertText) alertMod(them.uid, alertText);
    // the review file is server-side only; it is the one place the two mobile numbers are written together
    const line = { id: crypto.randomBytes(6).toString('hex'), at: new Date(now).toISOString(), callId, reason, callSeconds: call.seconds || 0, reporter: { mobile: req.user.mobile, uid: me.uid, username: me.username }, reported: { mobile: m, uid: them.uid, username: them.username }, counted, suspended: willSuspend };
    try { await onReports(() => fs.promises.appendFile(REPORTS, `${JSON.stringify(line)}\n`, { mode: 0o600 })); } catch (e) { console.error('report append failed', e.message); }
    // M9: a report about an exchange call also opens a case (the call row says whether it was one); never changes the answer to the reporter
    if (X) await X.onReport({ reportId: line.id, callId, exchange: !!call.x, invitationId: call.x || 0, reporter: { mobile: req.user.mobile, uid: me.uid }, reported: { mobile: m, uid: them.uid }, reason, callSeconds: call.seconds || 0, callAt: call.at || call.start || 0, counted, note: typeof req.body.note === 'string' ? req.body.note.slice(0, 300) : '' }).catch((e) => console.error('exchange: case not opened', e?.code || e?.message));
    await db.flush();
    res.json({ ok: true });
  });

  app.post('/api/calls/feedback', auth, limit('feedback', 30), async (req, res) => {
    const { callId, rating } = req.body;
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return bad(res);
    const c = typeof callId === 'string' ? calls.get(callId) : null;
    const who = c && c.start ? (c.a === req.user.mobile ? 'a' : c.b === req.user.mobile ? 'b' : null) : null;
    if (!who) return bad(res, 'NO_CALL', 404);
    c.fb = { ...(c.fb || {}), [who]: rating };
    await callDb.flush();
    res.json({ ok: true });
  });

  app.get('/api/rtc/config', auth, limit('rtc', 60), (req, res) => {
    const iceServers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
    const urls = (process.env.TURN_URLS || '').split(',').map((x) => x.trim()).filter(Boolean);
    const secret = process.env.TURN_SECRET || '';
    if (urls.length && secret) {
      const username = `${Math.floor(Date.now() / 1000) + 3600}:${profileOf(req.user.mobile).uid}`;       // coturn use-auth-secret
      iceServers.push({ urls, username, credential: crypto.createHmac('sha1', secret).update(username).digest('base64') });
    }
    res.json({ iceServers });
  });

  /** A wanted stop of the server: every running call is closed in the call log (reason `drop` for both sides) so it can still be credited. */
  const shutdown = () => { for (const m of [...matches.values()]) if (m.startAt) endCall(m, null, 'drop'); };
  if (!server) return { shutdown };
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME, perMessageDeflate: false });
  const waitingAuth = new Map();          // ip -> sockets that have not signed in yet
  let closing = false;                    // the server is stopping: no new sockets
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => { /* a client that went away mid-handshake */ });
    let pathname = ''; let ip = 'x';
    try {
      pathname = new URL(req.url, 'http://x').pathname;
      const fwd = app.get('trust proxy') ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() : '';
      ip = fwd || socket.remoteAddress || 'x';
    } catch { /* not ours */ }
    if (pathname === '/api/ws' && !wsOriginOk(req)) { try { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); } catch { /* gone */ } return socket.destroy(); }
    if (closing || pathname !== '/api/ws' || wss.clients.size >= 5000 || (waitingAuth.get(ip) || 0) >= 20) return socket.destroy();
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
  setInterval(() => { const now = Date.now(); for (const [k, a] of finds) if (a.every((t) => now - t > FIND_WINDOW_MS)) finds.delete(k); for (const [k, a] of recent) if (a.every((r) => now - r.at > MATCH.recentWindowMs)) recent.delete(k); for (const [k, h] of held) if (h.until <= now) held.delete(k); }, 60000).unref();
  /** A wanted stop, after shutdown(): no new sockets; every open one is closed politely (1001, the app reconnects). force: cut the ones still open. */
  const close = (force = false) => {
    closing = true;
    for (const ws of wss.clients) { try { if (force) ws.terminate(); else ws.close(1001, 'server stopping'); } catch { /* already closing */ } }
  };
  return { shutdown, close };
}

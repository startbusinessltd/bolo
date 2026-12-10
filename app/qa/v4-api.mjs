// Bolo v4 API test: community profiles, signaling + matchmaking, moderation, privacy, progress, plan, voices.
// No framework: plain checks, one PASS/FAIL line each, exit code 1 when anything failed.
//
//   1. start a throwaway API (dev mode: no SMS key and NODE_ENV != production, so OTP codes come back as devCode):
//        PORT=18987 DATA_DIR=<temp dir> AUTH_REQUIRED=true MATCH_RELAX_MS=2500 QUIZ_MIN_MS_PER_Q=20 node server/index.js
//   2. MATCH_RELAX_MS=2500 QUIZ_MIN_MS_PER_Q=20 node qa/v4-api.mjs http://127.0.0.1:18987
//      Add --long for one real 61 s call that must earn 3 XP from the server's call log.
//      With HEALTH_KEY set to the server's value the operator view of /api/health is checked too.
//
// QUIZ_MIN_MS_PER_Q (the least time per question before a game ticket earns, 2 s in production) must be the same for
// the server and this script, like MATCH_RELAX_MS. With the 2 s default the script still works, only much slower.
// MATCH_RELAX_MS (the "recent partner" wait, 30 s in production) should be the same for the server and this script;
// the script reads it from its own environment (or --relax=2500). It works with the 30 s default too, only slower.
// Each run signs in 5 new accounts, and the server allows 30 OTP sends per IP per hour: restart it after 6 runs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import WebSocket from 'ws';

const BASE = (process.argv[2] || '').replace(/\/$/, '');
if (!/^https?:\/\//.test(BASE)) { console.error('usage: node qa/v4-api.mjs http://127.0.0.1:18987 [--relax=2500]'); process.exit(2); }
const WS_URL = `${BASE.replace(/^http/, 'ws')}/api/ws`;
const RELAX = Number((process.argv.find((a) => a.startsWith('--relax=')) || '').slice(8) || process.env.MATCH_RELAX_MS || 30000);
const MIN_Q = Number.isFinite(Number(process.env.QUIZ_MIN_MS_PER_Q || NaN)) ? Number(process.env.QUIZ_MIN_MS_PER_Q) : 2000;      // same rule as server/progress.js
const LONG = process.argv.includes('--long');

let passed = 0; let failed = 0;
function check(name, ok, detail = '') {
  if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}${detail ? `  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
  return !!ok;
}
const same = (a, b) => { try { assert.deepStrictEqual(a, b); return true; } catch { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const section = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- 4 accounts, distinct mobiles and real names
const mobiles = new Set();
while (mobiles.size < 4) mobiles.add(`9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`);
const NAMES = ['Zubeida Qureshi', 'Farhanuddin Xavier', 'Ottilie Kraznov', 'Maheshwaran Pillai'];
const users = [...mobiles].map((mobile, i) => ({ key: 'ABCD'[i], mobile, name: NAMES[i], token: '', uid: '', username: '', seen: [] }));
const [A, B, C, D] = users;
// a 5th account for the checks that end with its sign-out; it picks its username before it has a real name
const E = { key: 'E', mobile: '', name: 'Quillon Vexley', token: '', uid: '', username: '', seen: [] };
do { E.mobile = `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`; } while (mobiles.has(E.mobile));

async function http(user, method, url, body) {
  const headers = {};
  if (user?.token) headers.Authorization = `Bearer ${user.token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(`${BASE}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  if (user) user.seen.push(text);                          // everything a user receives is scanned for leaks at the end
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json: json || {}, text };
}
const get = (u, url) => http(u, 'GET', url);
const post = (u, url, body = {}) => http(u, 'POST', url, body);
/** POST a body exactly as given (for malformed and oversized JSON). */
async function raw(user, url, body) {
  const r = await fetch(`${BASE}${url}`, { method: 'POST', headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' }, body });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json: json || {}, text };
}

class Sock {
  constructor(user) {
    this.user = user; this.frames = []; this.waiters = []; this.closed = false; this.code = 0;
    this.ws = new WebSocket(WS_URL);
    this.ws.on('message', (raw) => { const text = raw.toString(); if (user) user.seen.push(text); let f; try { f = JSON.parse(text); } catch { f = { t: '?' }; } this.frames.push(f); this.pump(); });
    this.ws.on('close', (code) => { this.closed = true; this.code = code; this.pump(); });
    this.ws.on('error', () => {});
    this.open = new Promise((r) => { this.ws.once('open', r); this.ws.once('close', r); });
  }
  pump() { for (const w of [...this.waiters]) w(); }
  send(o) { if (this.ws.readyState === 1) this.ws.send(typeof o === 'string' ? o : JSON.stringify(o)); }
  /** Take the first frame of type `t` (other frames stay queued); null after `ms` or when the socket closed. */
  async wait(t, ms = 4000) {
    const end = Date.now() + ms;
    for (;;) {
      const i = this.frames.findIndex((f) => f.t === t);
      if (i >= 0) return this.frames.splice(i, 1)[0];
      const left = end - Date.now();
      if (left <= 0 || this.closed) return null;
      await new Promise((r) => { const w = () => { clearTimeout(tm); const k = this.waiters.indexOf(w); if (k >= 0) this.waiters.splice(k, 1); r(); }; const tm = setTimeout(w, left); this.waiters.push(w); });
    }
  }
  async none(t, ms) { await sleep(ms); return !this.frames.some((f) => f.t === t); }
  async waitClose(ms) { const end = Date.now() + ms; while (!this.closed && Date.now() < end) await sleep(50); return this.closed; }
  drain() { this.frames.length = 0; }
  close() { try { this.ws.close(); } catch { /* gone */ } }
}
async function connect(user) {
  const s = new Sock(user);
  await s.open;
  s.send({ t: 'auth', token: user.token });
  s.ready = await s.wait('ready');
  return s;
}
const AV = { A: 'a1', B: 'a2', C: 'a3', D: 'a4', E: 'a5' };      // avatar ids from the catalog (AVATARS); anything else is 400 now
const FIND = { t: 'find', lang: 'en', level: 'B1', pref: 'any', mode: 'talk' };
/** Two users search and must be matched with each other; returns the callId (or null). */
async function matchPair(s1, s2, extra = {}, ms = 4000) {
  s1.drain(); s2.drain();
  s1.send({ ...FIND, ...extra }); s2.send({ ...FIND, ...extra });
  const [m1, m2] = await Promise.all([s1.wait('matched', ms), s2.wait('matched', ms)]);
  return m1 && m2 && m1.callId === m2.callId && m1.peer.uid === s2.user.uid && m2.peer.uid === s1.user.uid ? { callId: m1.callId, m1, m2 } : null;
}

async function main() {
  // ------------------------------------------------------------------ pure matcher (imported, no server needed)
  section('matcher unit checks');
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-qa-unit-'));      // the import must not touch real data
  const { compatible, usernameOk } = await import(pathToFileURL(path.resolve(import.meta.dirname, '../server/community.js')).href);
  const o = { levelRelaxMs: 12000, recentRelaxMs: 30000, recentWindowMs: 30 * 60000, recentKeep: 5 };
  const now = 1e12;
  const side = (id, over = {}) => ({ id, uid: `u${id}`, lang: 'en', mode: 'talk', level: 'B1', gender: 'male', pref: 'any', since: now, blocked: [], recent: [], ...over });
  check('matcher: two plain users match', compatible(side(1), side(2), now, o));
  check('matcher: never the same account', !compatible(side(1), side(1), now, o));
  check('matcher: different lang never', !compatible(side(1), side(2, { lang: 'hi' }), now, o));
  check('matcher: different mode never', !compatible(side(1), side(2, { mode: 'challenge' }), now, o));
  check('matcher: level within one band', compatible(side(1, { level: 'A2' }), side(2, { level: 'B1' }), now, o));
  check('matcher: level two bands apart refused', !compatible(side(1, { level: 'A1' }), side(2, { level: 'B1' }), now, o));
  check('matcher: any level after both waited 12 s', compatible(side(1, { level: 'A1', since: now - 12000 }), side(2, { level: 'C2', since: now - 12000 }), now, o));
  check('matcher: a side with no measured level ("") matches every level at once, both ways', compatible(side(1, { level: '' }), side(2, { level: 'C2' }), now, o) && compatible(side(1, { level: 'A1' }), side(2, { level: '' }), now, o) && compatible(side(1, { level: '' }), side(2, { level: '' }), now, o));
  check('matcher: ...and is still held to language, mode, preference and blocks', !compatible(side(1, { level: '', lang: 'hi' }), side(2), now, o) && !compatible(side(1, { level: '', blocked: ['u2'] }), side(2), now, o) && !compatible(side(1, { level: '', pref: 'opposite' }), side(2), now, o));
  check('matcher: level relax needs both sides', !compatible(side(1, { level: 'A1', since: now - 12000 }), side(2, { level: 'C2' }), now, o));
  check('matcher: male+opposite never with male', !compatible(side(1, { pref: 'opposite' }), side(2), now - 0, o) && !compatible(side(1, { pref: 'opposite', since: now - 600000 }), side(2, { since: now - 600000 }), now, o));
  check('matcher: male+opposite with female', compatible(side(1, { pref: 'opposite' }), side(2, { gender: 'female' }), now, o));
  check('matcher: opposite never with other/na', !compatible(side(1, { pref: 'opposite' }), side(2, { gender: 'other' }), now, o) && !compatible(side(1, { pref: 'opposite' }), side(2, { gender: 'na' }), now, o));
  check('matcher: pref must hold in both directions', !compatible(side(1), side(2, { gender: 'female', pref: 'same' }), now, o));
  check('matcher: same matches same gender', compatible(side(1, { gender: 'female', pref: 'same' }), side(2, { gender: 'female', pref: 'same' }), now, o));
  check('matcher: blocked either way, even after a long wait', !compatible(side(1, { blocked: ['u2'], since: now - 3600000 }), side(2, { since: now - 3600000 }), now, o) && !compatible(side(1, { since: now - 3600000 }), side(2, { blocked: ['u1'], since: now - 3600000 }), now, o));
  check('matcher: recent partner refused', !compatible(side(1, { recent: [{ peer: 2, at: now - 60000 }] }), side(2), now, o));
  check('matcher: recent partner ok after both waited 30 s', compatible(side(1, { recent: [{ peer: 2, at: now - 60000 }], since: now - 30000 }), side(2, { recent: [{ peer: 1, at: now - 60000 }], since: now - 30000 }), now, o));
  check('matcher: partner from over 30 min ago is fine', compatible(side(1, { recent: [{ peer: 2, at: now - 31 * 60000 }] }), side(2), now, o));
  check('matcher: only the last 5 partners count', compatible(side(1, { recent: [2, 3, 4, 5, 6, 7].map((peer) => ({ peer, at: now - 1000 })) }), side(2), now, o));
  check('username rules (pure)', usernameOk('TalkStar27') && !usernameOk('ab') && !usernameOk('9lives') && !usernameOk('a'.repeat(17)) && !usernameOk('Star12345') && !usernameOk('has space') && !usernameOk('Zubeida_1', 'Zubeida Qureshi') && !usernameOk('xQURESHIx', 'Zubeida Qureshi'));

  // ------------------------------------------------------------------ progress rules with a clock and a call log of our own
  section('progress unit checks (imported): tickets, replayed ids, call XP');
  {
    const { recordEvent, startGame, progressOf } = await import(pathToFileURL(path.resolve(import.meta.dirname, '../server/progress.js')).href);
    const t0 = Date.now(); const m = '9000000001';
    const quiz5 = (id, ticket, over = {}) => ({ id, kind: 'quiz', gameId: 'grammar', skill: 'grammar', correct: 5, total: 5, ticket, ...over });
    const k1 = startGame(m, 'grammar', 'easy', t0);
    const early = recordEvent(m, quiz5('u1', k1), t0 + 5 * MIN_Q - 1);
    check(`unit: a result sooner than ${MIN_Q} ms x 5 questions earns nothing (NO_TICKET), stats kept`, early.gained === 0 && early.reason === 'NO_TICKET' && early.medal === null && early.progress.stats.quizzes === 1 && same(early.progress.medals, { bronze: 0, silver: 0, gold: 0, platinum: 0 }), early);
    const onTime = recordEvent(m, quiz5('u2', k1), t0 + 5 * MIN_Q);
    check('unit: the same ticket at the minimum time earns 20 XP + gold', onTime.gained === 20 && onTime.medal === 'gold' && onTime.reason === undefined, onTime);
    check('unit: a used ticket earns nothing', recordEvent(m, quiz5('u3', k1), t0 + 60000).reason === 'NO_TICKET');
    const k2 = startGame(m, 'grammar', 'easy', t0);
    check('unit: a ticket older than 2 h earns nothing', recordEvent(m, quiz5('u4', k2), t0 + 2 * 3600000 + 1).reason === 'NO_TICKET');
    const k3 = startGame(m, 'grammar', 'easy', t0);
    check('unit: ...and still earns at exactly 2 h', recordEvent(m, quiz5('u5', k3), t0 + 2 * 3600000).gained === 20);
    const first = Array.from({ length: 6 }, () => startGame(m, 'grammar', 'easy', t0));
    check('unit: 5 open tickets per account, the oldest is dropped', recordEvent(m, quiz5('u6', first[0]), t0 + 60000).reason === 'NO_TICKET' && recordEvent(m, quiz5('u7', first[1]), t0 + 60000).gained === 20);
    // an id that earned is refused long after 200 newer ids (bug 11)
    const before = progressOf(m, t0);
    for (let i = 0; i < 260; i++) recordEvent(m, { id: `fill-${i}`, kind: 'vocab', words: 0 }, t0 + 61000);
    const replay = recordEvent(m, quiz5('u2', first[2]), t0 + 62000);
    const later = recordEvent(m, quiz5('u2', first[3]), t0 + 29 * 86400000);
    const after = progressOf(m, t0);
    check('unit: an id that earned is refused after 260 newer ids, and 29 days later', replay.gained === 0 && replay.medal === null && later.gained === 0 && later.medal === null && after.xp === before.xp && same(after.medals, before.medals) && after.stats.quizzes === before.stats.quizzes, { replay: replay.gained, later: later.gained });
    // call XP comes from the call log (here: a stand-in for community.js callFor)
    const mc = '9000000002';
    const log = { k1: 120, k2: 59, k3: 60, k4: 3000, k5: 60, k6: 60, k7: 600 };
    const lookup = (id, mobile) => (mobile === mc && log[id] !== undefined ? { id, seconds: log[id] } : null);
    const call = (ev) => recordEvent(mc, { kind: 'call', ...ev }, t0, lookup);
    const c1 = call({ id: 'c-k1', seconds: 99999 });
    check('unit: call 120 s in the log -> 6 XP, whatever seconds the client claims', c1.gained === 6 && c1.progress.stats.calls === 1 && c1.progress.stats.callSeconds === 120, c1);
    const c1b = call({ id: 'another-id', callId: 'k1' });
    check('unit: the same call under another event id is not counted twice', c1b.gained === 0 && c1b.progress.stats.calls === 1 && c1b.progress.stats.callSeconds === 120, c1b);
    const cx = call({ id: 'c-nope' }); const cy = recordEvent(m, { id: 'c-k1', kind: 'call' }, t0, lookup);
    check('unit: unknown call, or a call of other people -> 0 XP, NO_CALL, nothing recorded', cx.gained === 0 && cx.reason === 'NO_CALL' && cx.progress.stats.calls === 1 && cy.reason === 'NO_CALL' && cy.progress.stats.calls === 0, { cx: cx.reason, cy: cy.reason });
    const six = ['k2', 'k3', 'k4', 'k5', 'k6', 'k7'].map((k) => call({ id: `c-${k}` }));
    const got = six.map((r) => r.gained);
    check('unit: the answer says why: `capped: ["calls"]` only for the call the 5-a-day rule withheld (not for the 59 s one)', six[0].capped === undefined && six[1].capped === undefined && same(six[5].capped, ['calls']) && six[5].due === undefined, six.map((r) => r.capped));
    // the daily medal limit and the daily word limit name themselves too
    const mm = '9000000003'; let lastMedal = null;
    for (let i = 0; i < 13; i++) { const k = startGame(mm, 'grammar', 'easy', t0 + i * 60000); lastMedal = recordEvent(mm, quiz5(`med-${i}`, k), t0 + i * 60000 + 5 * MIN_Q + 1); if (i === 11) check('unit: the 12th medal of the day is still given, nothing is called capped', lastMedal.medal === 'gold' && lastMedal.capped === undefined, lastMedal); }
    check('unit: the 13th medal score of the day -> medal null, `capped: ["medals"]`, `medalDue: "gold"`, XP still paid', lastMedal.medal === null && same(lastMedal.capped, ['medals']) && lastMedal.medalDue === 'gold' && lastMedal.gained === 20, lastMedal);
    const wv = recordEvent('9000000004', { id: 'w-1', kind: 'vocab', words: 25 }, t0);
    check('unit: 25 words in a day -> 40 XP for the 20 rewarded ones, `capped: ["words"]`', wv.gained === 40 && same(wv.capped, ['words']) && wv.due === undefined, wv);
    check('unit: call 59 s -> 0, 60 s -> 3, 50 min -> 60 (20 min cap), then 3, 3, and the 6th rewarded call of the day -> 0', same(got, [0, 3, 60, 3, 3, 0]), got);
  }

  // ------------------------------------------------------------------ sign-in
  section('sign-in (OTP, dev codes)');
  const health = await get(null, '/api/health');
  check('health answers, sign-in required', health.status === 200 && health.json.auth === true, health.json);
  check('public health is exactly {ok, llm, stt, mithi, auth, sms}: no counters', same(Object.keys(health.json).sort(), ['auth', 'llm', 'mithi', 'ok', 'sms', 'stt']) && Object.values(health.json).every((v) => typeof v === 'boolean'), health.json);
  const hWrong = await fetch(`${BASE}/api/health`, { headers: { 'X-Health-Key': 'not-the-key' } }).then((r) => r.json());
  check('health with a wrong X-Health-Key shows no counters', !('community' in hWrong) && !('tts' in hWrong), hWrong);
  if (process.env.HEALTH_KEY) {
    const hOps = await fetch(`${BASE}/api/health`, { headers: { 'X-Health-Key': process.env.HEALTH_KEY } }).then((r) => r.json());
    check('health with the right X-Health-Key adds tts and community {queue, calls}', !!hOps.tts && typeof hOps.tts === 'object' && typeof hOps.community?.queue === 'number' && typeof hOps.community?.calls === 'number', hOps);
  }
  for (const u of users) {
    const s = await post(null, '/api/auth/otp/send', { mobile: u.mobile });
    if (!s.json.devCode) { check(`OTP dev code for account ${u.key}`, false, s.json); console.log('\nThe server must run in dev mode without an SMS key (and under its 30/hour OTP limit). Stopping.'); process.exit(1); }
    const v = await post(null, '/api/auth/otp/verify', { mobile: u.mobile, code: s.json.devCode });
    u.token = v.json.token || '';
    u.seen.push(v.text);
    await post(u, '/api/auth/profile', { name: u.name });
  }
  check('4 dev accounts signed in', users.every((u) => u.token));
  {
    const s = await post(null, '/api/auth/otp/send', { mobile: E.mobile });
    E.token = (await post(null, '/api/auth/otp/verify', { mobile: E.mobile, code: s.json.devCode })).json.token || '';
    check('5th account signed in (no real name yet)', !!E.token);
  }

  section('unauthenticated HTTP');
  for (const p of ['/api/me', '/api/username/suggest', '/api/blocks', '/api/rtc/config', '/api/progress', '/api/leaderboard', '/api/plan', '/api/voices']) {
    const r = await get(null, p);
    check(`401 without a token: GET ${p}`, r.status === 401, r.status);
  }
  const noTok = await post(null, '/api/progress/event', { id: 'x', kind: 'session', seconds: 60 });
  check('401 without a token: POST /api/progress/event', noTok.status === 401, noTok.status);
  const badTok = await http({ token: 'abc.def', seen: [] }, 'GET', '/api/me');
  check('401 with a forged token', badTok.status === 401, badTok.status);

  section('error answers are JSON codes');
  const mal = await raw(A, '/api/me', '{"username": ');
  check('malformed JSON -> 400 {error: BAD_JSON}, nothing else', mal.status === 400 && same(mal.json, { error: 'BAD_JSON' }), mal.text.slice(0, 120));
  const huge = await raw(A, '/api/me', JSON.stringify({ interests: ['x'.repeat(3 * 1024 * 1024)] }));
  check('3 MB body -> 413 {error: TOO_LARGE}, nothing else', huge.status === 413 && same(huge.json, { error: 'TOO_LARGE' }), huge.text.slice(0, 120));
  check('...and neither answer names a file or a stack frame', ![mal.text, huge.text].some((t) => /node_modules|[A-Z]:\\|\/server\/|\bat \w/.test(t)));

  // sockets that never sign in are started now, so their 5 s runs while the profile checks go on
  const silent = new Sock(null); const silentAt = Date.now();
  let silentMs = 0; silent.ws.on('close', () => { silentMs = Date.now() - silentAt; });

  // ------------------------------------------------------------------ profile + usernames
  section('community profile and usernames');
  const me0 = await get(A, '/api/me');
  check('GET /api/me shape, new account not call-ready', me0.status === 200 && same(Object.keys(me0.json).sort(), ['adult', 'avatar', 'callReady', 'gender', 'interests', 'learnLang', 'level', 'needsUsername', 'plan', 'privacy', 'suspendedUntil', 'uid', 'username'].sort()) && me0.json.callReady === false && me0.json.needsUsername === false && me0.json.username === '' && me0.json.level === '' && typeof me0.json.uid === 'string' && me0.json.uid.length >= 8, me0.json);
  const sug = await get(A, '/api/username/suggest');
  const names = sug.json.names || [];
  check('suggest gives 6 valid, distinct names', names.length === 6 && new Set(names).size === 6 && names.every((n) => /^[A-Za-z][A-Za-z0-9_]{2,15}$/.test(n) && !/\d{5,}/.test(n)), names);
  const setA = await post(A, '/api/me', { username: names[0] });
  check('set username', setA.status === 200 && setA.json.username === names[0], setA.json);
  const dup = await post(B, '/api/me', { username: names[0].toUpperCase() });
  check('duplicate username (other case) -> 409 USERNAME_TAKEN', dup.status === 409 && dup.json.error === 'USERNAME_TAKEN', dup.json);
  for (const bad of ['ab', '1abcd', 'has space', 'abc123456', 'waytoolongusername17', 'Farhanuddin_1', 'xXAVIERx', '']) {
    const r = await post(B, '/api/me', { username: bad });
    check(`invalid username "${bad}" -> 400 BAD_USERNAME`, r.status === 400 && r.json.error === 'BAD_USERNAME', r.json);
  }
  const again = await post(A, '/api/me', { username: names[0] });
  check('re-saving your own username is fine', again.status === 200, again.json);
  for (const u of [B, C, D]) { const s = await get(u, '/api/username/suggest'); const r = await post(u, '/api/me', { username: (s.json.names || [])[0] }); if (r.status !== 200) check(`username for ${u.key}`, false, r.json); }
  for (const u of users) { const m = await get(u, '/api/me'); u.uid = m.json.uid; u.username = m.json.username; }
  check('every account has its own uid and username', new Set(users.map((u) => u.uid)).size === 4 && new Set(users.map((u) => u.username.toLowerCase())).size === 4 && users.every((u) => u.username));
  { const lv = await post(A, '/api/me', { level: '' }); check('level "" (not measured) is accepted and returned as ""', lv.status === 200 && lv.json.level === '', lv.json); }
  check('bad field values -> 400', (await post(A, '/api/me', { gender: 'robot' })).status === 400 && (await post(A, '/api/me', { adult: 'yes' })).status === 400 && (await post(A, '/api/me', { level: 'Z9' })).status === 400);

  section('signaling: sign-in rules');
  let sa = await connect(A);
  check('auth frame -> ready {uid, username}', sa.ready && sa.ready.uid === A.uid && sa.ready.username === A.username && same(Object.keys(sa.ready).sort(), ['t', 'uid', 'username']), sa.ready);
  sa.send(FIND);
  const inc = await sa.wait('error');
  check('find with incomplete profile -> PROFILE_INCOMPLETE', inc?.code === 'PROFILE_INCOMPLETE', inc);
  const early = new Sock(null); await early.open; early.send(FIND);
  const e1 = await early.wait('error');
  check('find before auth -> AUTH and the socket is closed', e1?.code === 'AUTH' && await early.waitClose(2000), e1);
  const forged = new Sock(null); await forged.open; forged.send({ t: 'auth', token: `${A.token.slice(0, -3)}xyz` });
  const e2 = await forged.wait('error');
  check('forged token -> AUTH and the socket is closed', e2?.code === 'AUTH' && await forged.waitClose(2000), e2);
  const wrongPath = new Sock(null); await wrongPath.open;
  const other = new WebSocket(`${BASE.replace(/^http/, 'ws')}/api/other`); other.on('error', () => {});
  const otherClosed = await new Promise((r) => { other.on('open', () => r(false)); other.on('close', () => r(true)); setTimeout(() => r(false), 3000); });
  check('upgrade on another path is refused', otherClosed);
  wrongPath.close();

  const g = [[A, 'male'], [B, 'female'], [C, 'male'], [D, 'other']];
  for (const [u, gender] of g) { const r = await post(u, '/api/me', { gender, adult: true, avatar: AV[u.key], level: 'B1', learnLang: 'en', interests: ['cricket', 'movies'] }); if (!r.json.callReady) check(`profile for ${u.key}`, false, r.json); }
  check('username + gender + 18+ -> callReady', (await get(A, '/api/me')).json.callReady === true);

  const sb = await connect(B); let sc = await connect(C); const sd = await connect(D);
  sa.send('this is not json');
  check('non-JSON frame -> error, socket stays', (await sa.wait('error'))?.code === 'BAD_STATE' && !sa.closed);
  sa.send({ t: 'ping' });
  check('ping -> pong', !!(await sa.wait('pong')));
  sa.send({ t: 'accept' });
  check('accept with no match -> BAD_STATE', (await sa.wait('error'))?.code === 'BAD_STATE');
  sa.send({ ...FIND, level: 'Z9' });
  check('find with a bad level -> BAD_STATE', (await sa.wait('error'))?.code === 'BAD_STATE');
  const big = await connect(D);
  big.send({ t: 'signal', data: 'x'.repeat(20000) });
  check('frame over 16 KB closes that socket', await big.waitClose(3000), big.code);

  // ------------------------------------------------------------------ a full call
  section('match -> accept -> start -> signal -> end');
  sa.drain(); sb.drain();
  sa.send(FIND);
  const q1 = await sa.wait('queued');
  check('first searcher is queued', q1 && q1.waiting === 0, q1);
  sb.send(FIND);
  const [ma, mb] = await Promise.all([sa.wait('matched'), sb.wait('matched')]);
  check('two compatible users get matched (same callId, 15 s to accept)', !!ma && !!mb && ma.callId === mb.callId && ma.expires === 15 && mb.expires === 15, { ma, mb });
  const callAB = ma?.callId;
  check('matched.peer is exactly {uid, username, avatar, lang, level} of the other user', ma && mb && same(Object.keys(ma.peer).sort(), ['avatar', 'lang', 'level', 'uid', 'username']) && same(ma.peer, { uid: B.uid, username: B.username, avatar: AV.B, lang: 'en', level: 'B1' }) && same(mb.peer, { uid: A.uid, username: A.username, avatar: AV.A, lang: 'en', level: 'B1' }), { ma, mb });
  sa.send({ t: 'signal', data: { early: true } });
  check('signal before start is not relayed', await sb.none('signal', 500));
  sa.send({ t: 'accept' });
  check('no start until both accepted', await sa.none('start', 400) && await sb.none('start', 10));
  sb.send({ t: 'accept' });
  const [st1, st2] = await Promise.all([sa.wait('start'), sb.wait('start')]);
  check('both accept -> both get start with exactly one initiator', !!st1 && !!st2 && st1.callId === callAB && st2.callId === callAB && st1.initiator !== st2.initiator && typeof st1.initiator === 'boolean' && typeof st2.initiator === 'boolean', { st1, st2 });
  const offer = { type: 'offer', sdp: 'v=0 fake-offer' }; const answer = { type: 'answer', sdp: 'v=0 fake-answer' };
  sa.send({ t: 'signal', data: offer });
  const r1 = await sb.wait('signal');
  sb.send({ t: 'signal', data: answer });
  const r2 = await sa.wait('signal');
  check('signal is relayed both ways, unchanged', same(r1, { t: 'signal', data: offer }) && same(r2, { t: 'signal', data: answer }), { r1, r2 });
  sc.send({ t: 'signal', data: { intruder: true } });
  check('a third user cannot inject a signal', await sa.none('signal', 400) && await sb.none('signal', 10) && await sc.none('error', 10));
  sb.send(FIND);
  check('find during a call -> BAD_STATE', (await sb.wait('error'))?.code === 'BAD_STATE');
  await sleep(1100);
  sa.send({ t: 'end' });
  const [en1, en2] = await Promise.all([sa.wait('ended'), sb.wait('ended')]);
  check('end -> both get ended (you / peer) with the call length', en1?.reason === 'you' && en2?.reason === 'peer' && en1.callId === callAB && en2.callId === callAB && en1.seconds === en2.seconds && en1.seconds >= 1, { en1, en2 });
  sa.send({ t: 'signal', data: { late: true } });
  check('signal after ended is not relayed', await sb.none('signal', 400));
  check('call feedback 1..5 from a participant', (await post(A, '/api/calls/feedback', { callId: callAB, rating: 5 })).json.ok === true);
  const fb2 = await post(C, '/api/calls/feedback', { callId: callAB, rating: 4 });
  check('feedback from someone who was not in the call -> 404 NO_CALL', fb2.status === 404 && fb2.json.error === 'NO_CALL', fb2.json);
  check('feedback rating out of range -> 400', (await post(A, '/api/calls/feedback', { callId: callAB, rating: 9 })).status === 400);
  const ice = await get(A, '/api/rtc/config');
  check('rtc config lists a STUN server', Array.isArray(ice.json.iceServers) && JSON.stringify(ice.json.iceServers).includes('stun:'), ice.json);

  check('socket that never signs in is closed after about 5 s', await silent.waitClose(7000) && silentMs >= 4000 && silentMs <= 6500, `${silentMs} ms`);

  // ------------------------------------------------------------------ one live search per account
  section('BUSY, re-match guard, reject');
  sa.drain(); sa.send(FIND); await sa.wait('queued');
  const sa2 = await connect(A);
  sa2.send(FIND);
  check('second socket of the same account -> BUSY', (await sa2.wait('error'))?.code === 'BUSY');
  sa2.close();
  check('the first socket is still searching', await sa.none('error', 200) && !sa.closed);
  sb.drain(); sb.send(FIND);
  check('same pair is not re-matched right after their call', await sa.none('matched', 1500) && await sb.none('matched', 10));
  const [rm1, rm2] = await Promise.all([sa.wait('matched', RELAX + 3000), sb.wait('matched', RELAX + 3000)]);
  check(`...but they are once both have waited ${RELAX} ms`, !!rm1 && !!rm2 && rm1.callId === rm2.callId && rm1.callId !== callAB, { rm1, rm2 });
  sa.drain(); sb.drain();
  sa.send({ t: 'reject' });
  const [dec, rq] = await Promise.all([sb.wait('declined'), sa.wait('queued')]);
  check('reject -> the other side gets declined, both are back in the queue', !!dec && !!rq, { dec, rq });
  check('a pair that said no is not matched again in the same search', await sa.none('matched', 1500) && await sb.none('matched', 10));
  sb.send({ t: 'accept' });
  check('accept after a decline -> BAD_STATE (no call exists)', (await sb.wait('error'))?.code === 'BAD_STATE');
  sa.send({ t: 'cancel' }); sb.send({ t: 'cancel' }); await sleep(200);

  // ------------------------------------------------------------------ gender preference
  section('gender preference');
  sa.drain(); sb.drain(); sc.drain(); sd.drain();
  sd.send({ ...FIND, pref: 'opposite' });
  check('opposite with gender "other" -> PREF_NEEDS_GENDER', (await sd.wait('error'))?.code === 'PREF_NEEDS_GENDER');
  sc.send({ ...FIND, pref: 'opposite' }); await sc.wait('queued');
  sa.send(FIND); await sa.wait('queued');
  check('male + opposite is never matched with a male', await sc.none('matched', 1500) && await sa.none('matched', 10));
  sb.send(FIND);
  const [mc, mb2] = await Promise.all([sc.wait('matched'), sb.wait('matched')]);
  check('male + opposite is matched with the female', mc?.peer.uid === B.uid && mb2?.peer.uid === C.uid && mc.callId === mb2.callId, { mc, mb2 });
  check('the waiting male is still unmatched', await sa.none('matched', 300));
  sa.send({ t: 'cancel' });
  sc.send({ t: 'accept' }); sb.send({ t: 'accept' });
  await Promise.all([sc.wait('start'), sb.wait('start')]);
  sb.drain();
  sc.ws.terminate();                                              // the phone lost its network
  const dropped = await sb.wait('ended');
  check('dropped socket -> the peer gets ended with reason drop', dropped?.reason === 'drop' && dropped.callId === mc?.callId, dropped);

  // ------------------------------------------------------------------ challenge mode, reports, blocks
  section('challenge topic, reports, blocks');
  const ad = await matchPair(sa, sd, { mode: 'challenge' });
  check('challenge mode: A and D matched', !!ad);
  const callAD = ad?.callId;
  sa.send({ t: 'accept' }); sd.send({ t: 'accept' });
  const [t1, t2] = await Promise.all([sa.wait('start'), sd.wait('start')]);
  check('challenge start carries the same topic for both', typeof t1?.topic === 'string' && t1.topic.length > 5 && t1.topic === t2?.topic, { t1, t2 });
  sd.send({ t: 'end' }); await Promise.all([sa.wait('ended'), sd.wait('ended')]);

  const rep0 = await post(A, '/api/reports', { uid: D.uid, callId: 'not-a-call', reason: 'spam' });
  check('report with an unknown callId -> 404 NO_CALL', rep0.status === 404 && rep0.json.error === 'NO_CALL', rep0.json);
  const rep1 = await post(B, '/api/reports', { uid: D.uid, callId: callAD, reason: 'spam' });
  check('report using a call the reporter was not in -> 404 NO_CALL', rep1.status === 404 && rep1.json.error === 'NO_CALL', rep1.json);
  const rep2 = await post(A, '/api/reports', { uid: B.uid, callId: callAD, reason: 'spam' });
  check('report naming a user who was not in that call -> 404 NO_CALL', rep2.status === 404 && rep2.json.error === 'NO_CALL', rep2.json);
  check('report with an unknown reason -> 400', (await post(A, '/api/reports', { uid: D.uid, callId: callAD, reason: 'because' })).status === 400);
  const rep3 = await post(A, '/api/reports', { uid: D.uid, callId: callAD, reason: 'harassment' });
  check('report after a shared call -> ok', rep3.status === 200 && rep3.json.ok === true, rep3.json);
  const bl = await get(A, '/api/blocks');
  check('reporting also blocks; block list is [{uid, username, avatar}]', same(bl.json.blocked, [{ uid: D.uid, username: D.username, avatar: AV.D }]), bl.json);
  sa.drain(); sd.drain(); sa.send(FIND); sd.send(FIND);
  check(`blocked users are never matched (waited ${RELAX + 1500} ms, past the re-match relaxation)`, await sa.none('matched', RELAX + 1500) && await sd.none('matched', 10));
  sa.send({ t: 'cancel' }); sd.send({ t: 'cancel' }); await sleep(200);
  await post(B, '/api/blocks', { uid: A.uid });
  const bl2 = await get(B, '/api/blocks');
  await post(B, '/api/blocks/remove', { uid: A.uid });
  check('block and unblock by uid', same(bl2.json.blocked, [{ uid: A.uid, username: A.username, avatar: AV.A }]) && same((await get(B, '/api/blocks')).json.blocked, []));
  check('blocking an unknown uid -> 404', (await post(B, '/api/blocks', { uid: 'unobody' })).status === 404);
  if (process.env.QA_DATA_DIR) {
    const lines = fs.readFileSync(path.join(process.env.QA_DATA_DIR, 'reports.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    check('report was appended to DATA_DIR/reports.jsonl', lines.length === 1 && lines[0].reason === 'harassment' && lines[0].callId === callAD && lines[0].reported.uid === D.uid, lines);
  }

  // ------------------------------------------------------------------ 3 reporters -> suspended
  section('suspension after 3 distinct reporters');
  const bd = await matchPair(sb, sd);
  check('B and D matched', !!bd);
  sb.send({ t: 'cancel' }); await sd.wait('declined'); sd.send({ t: 'cancel' }); await sleep(150);
  check('second report -> ok', (await post(B, '/api/reports', { uid: D.uid, callId: bd?.callId, reason: 'inappropriate' })).json.ok === true);
  check('a repeat report by the same user does not count twice', (await post(B, '/api/reports', { uid: D.uid, callId: bd?.callId, reason: 'spam' })).json.ok === true && (await get(D, '/api/me')).json.suspendedUntil === 0);
  sd.drain(); sd.send(FIND);
  check('2 reports: still allowed to search', !!(await sd.wait('queued')) && await sd.none('error', 200));
  sd.send({ t: 'cancel' }); await sleep(150);
  sc = await connect(C);
  const cd = await matchPair(sc, sd);
  check('C and D matched', !!cd);
  sc.send({ t: 'cancel' }); await sd.wait('declined');           // D is back in the queue when the third report lands
  sd.drain();
  check('third report -> ok', (await post(C, '/api/reports', { uid: D.uid, callId: cd?.callId, reason: 'underage' })).json.ok === true);
  check('suspended user is removed from the queue with SUSPENDED', (await sd.wait('error'))?.code === 'SUSPENDED');
  const meD = await get(D, '/api/me');
  check('3 reports -> suspendedUntil is about 24 h ahead', meD.json.suspendedUntil > Date.now() + 23 * 3600000 && meD.json.suspendedUntil < Date.now() + 25 * 3600000, meD.json.suspendedUntil);
  sd.send(FIND);
  check('3 reports -> find answers SUSPENDED', (await sd.wait('error'))?.code === 'SUSPENDED');

  await post(B, '/api/me', { privacy: { allowCalls: false } });
  sb.drain(); sb.send(FIND);
  check('privacy.allowCalls false -> CALLS_OFF', (await sb.wait('error'))?.code === 'CALLS_OFF');
  const pv = await post(B, '/api/me', { privacy: { allowCalls: true, onLeaderboard: false } });
  check('privacy is merged field by field', same(pv.json.privacy, { showLevel: true, allowCalls: true, onLeaderboard: false }), pv.json.privacy);

  // ------------------------------------------------------------------ the queue follows the profile; sign-out reaches the sockets
  section('profile changes while searching, username review');
  sb.drain(); sb.send(FIND); await sb.wait('queued');
  await post(B, '/api/me', { privacy: { allowCalls: false } });
  check('calls switched off while queued -> the socket gets error CALLS_OFF', (await sb.wait('error'))?.code === 'CALLS_OFF');
  await post(B, '/api/me', { privacy: { allowCalls: true } });
  sb.send(FIND);
  check('...and the account really left the queue (a new find is queued, not BAD_STATE)', !!(await sb.wait('queued')) && await sb.none('error', 150));
  sb.send({ t: 'cancel' }); await sleep(100);

  const sugE = (await get(E, '/api/username/suggest')).json.names || [];
  await post(E, '/api/me', { username: 'Quillon_Vex', gender: 'other', adult: true, avatar: AV.E, level: 'B1', learnLang: 'en' });
  const meE = (await get(E, '/api/me')).json; E.uid = meE.uid; E.username = meE.username;
  check('account E is call-ready with a username chosen before its real name', meE.callReady === true && meE.username === 'Quillon_Vex' && meE.needsUsername === false, meE);
  const se = await connect(E);
  se.send(FIND); await se.wait('queued');
  await post(E, '/api/auth/profile', { name: E.name });
  check('real name saved later that the username gives away -> the queued socket gets PROFILE_INCOMPLETE', (await se.wait('error'))?.code === 'PROFILE_INCOMPLETE');
  const rv = (await get(E, '/api/me')).json;
  check('...GET /api/me: needsUsername true, callReady false, username not changed silently', rv.needsUsername === true && rv.callReady === false && rv.username === 'Quillon_Vex', rv);
  se.send(FIND);
  check('...find -> PROFILE_INCOMPLETE until a new username is picked', (await se.wait('error'))?.code === 'PROFILE_INCOMPLETE');
  check('...the old username cannot be saved again -> 400 BAD_USERNAME', (await post(E, '/api/me', { username: 'Quillon_Vex' })).json.error === 'BAD_USERNAME');
  const fixE = await post(E, '/api/me', { username: sugE[0] });
  check('...a new username clears it', fixE.json.needsUsername === false && fixE.json.callReady === true && fixE.json.username === sugE[0] && !!sugE[0], fixE.json);
  E.username = sugE[0];

  const ae = await matchPair(sa, se);
  check('A and E matched (accept pending)', !!ae);
  sa.drain(); se.drain();
  await post(E, '/api/me', { adult: false });
  const [decA, errE] = await Promise.all([sa.wait('declined'), se.wait('error')]);
  check('18+ switched off during a pending match -> the peer gets declined, the account PROFILE_INCOMPLETE', !!decA && errE?.code === 'PROFILE_INCOMPLETE', { decA, errE });
  se.send({ t: 'accept' });
  check('...and its match is gone (accept -> BAD_STATE)', (await se.wait('error'))?.code === 'BAD_STATE');
  sa.send({ t: 'cancel' }); await sleep(100);
  await post(E, '/api/me', { adult: true });

  section(`a real call for the call-XP checks (${LONG ? '61 s, --long' : 'short; --long makes it 61 s'})`);
  const ce = await matchPair(sc, se);
  sc.send({ t: 'accept' }); se.send({ t: 'accept' });
  await Promise.all([sc.wait('start'), se.wait('start')]);
  await sleep(LONG ? 61000 : 1100);
  se.send({ t: 'end' });
  const [enC] = await Promise.all([sc.wait('ended'), se.wait('ended')]);
  const callCE = ce?.callId; const secCE = enC?.seconds ?? -1;
  check('C and E talked; the server measured the call', !!ce && secCE >= (LONG ? 61 : 1) && secCE <= (LONG ? 64 : 4), enC);

  section('at most 2 signed-in sockets per account');
  const a2 = await connect(A);
  check('a 2nd socket of the account is fine', !!a2.ready && !sa.closed);
  const a3 = await connect(A);
  check('a 3rd socket closes the oldest idle one (4002)', !!a3.ready && await sa.waitClose(2000) && sa.code === 4002 && !a2.closed, sa.code);
  a2.send(FIND); await a2.wait('queued');
  const a4 = await connect(A);
  check('...never the one that is searching', !!a4.ready && await a3.waitClose(2000) && a3.code === 4002 && !a2.closed && await a2.none('error', 200), a3.code);
  a2.send({ t: 'cancel' }); await sleep(100);
  a4.close(); sa = a2;

  section('sign-out closes the sockets of the account');
  const be = await matchPair(sb, se);
  sb.send({ t: 'accept' }); se.send({ t: 'accept' });
  await Promise.all([sb.wait('start'), se.wait('start')]);
  sb.drain();
  const out = await post(E, '/api/auth/signout');
  const dropB = await sb.wait('ended');
  check('sign-out during a call: the peer gets ended with reason drop', !!be && out.json.ok === true && dropB?.reason === 'drop' && dropB.callId === be?.callId, dropB);
  check('...the signed-out socket is closed by the server (4001)', await se.waitClose(2000) && se.code === 4001, se.code);
  const se2 = new Sock(null); await se2.open; se2.send({ t: 'auth', token: E.token });
  check('...and the token is refused over HTTP and on a new socket', (await get(E, '/api/me')).status === 401 && (await se2.wait('error'))?.code === 'AUTH' && await se2.waitClose(2000));

  // ------------------------------------------------------------------ progress
  section('progress: XP, caps, medals (every quiz and game result needs a ticket)');
  let n = 0;
  const run = `${Date.now().toString(36)}`;
  const ev = async (u, body, id = `${run}-${++n}`) => (await post(u, '/api/progress/event', { id, ...body })).json;
  const ticketFor = async (u, gameId, difficulty) => (await post(u, '/api/progress/start', { gameId, difficulty })).json.ticket;
  /** A whole game: start (ticket), wait the least plausible time, report the result. */
  const play = async (u, body) => { const ticket = await ticketFor(u, body.gameId, body.difficulty); await sleep(MIN_Q * body.total + 40); return ev(u, { ...body, ticket }); };
  const p0 = (await get(A, '/api/progress')).json;
  check('new account starts at 0 XP, level 1', p0.xp === 0 && p0.level === 1 && p0.into === 0 && p0.need === 500 && p0.streak === 0 && p0.todayXp === 0 && Array.isArray(p0.week) && p0.week.length === 7 && same(p0.medals, { bronze: 0, silver: 0, gold: 0, platinum: 0 }), p0);
  const s1 = await ev(A, { kind: 'session', seconds: 600 }, `${run}-first`);
  check('session 10 min = 5 x 10 + 10 = 60 XP', s1.gained === 60 && s1.progress.xp === 60 && s1.progress.streak === 1 && s1.medal === null && same(s1.newBadges, []), s1);
  const s1b = await ev(A, { kind: 'session', seconds: 600 }, `${run}-first`);
  check('the same event id again earns nothing and changes nothing', s1b.gained === 0 && s1b.progress.xp === 60 && s1b.progress.stats.sessions === 1, s1b);
  const tk = await post(A, '/api/progress/start', { gameId: 'grammar', difficulty: 'hard' });
  check('POST /api/progress/start -> exactly { ticket }', tk.status === 200 && same(Object.keys(tk.json), ['ticket']) && typeof tk.json.ticket === 'string' && tk.json.ticket.length >= 12, tk.json);
  const quiz = async (name, body, xp, medal) => { const r = await play(A, body); check(`${name} -> ${xp} XP, medal ${medal}`, r.gained === xp && r.medal === medal && r.reason === undefined, { gained: r.gained, medal: r.medal, reason: r.reason }); };
  await quiz('quiz hard 5/5', { kind: 'quiz', gameId: 'grammar', difficulty: 'hard', correct: 5, total: 5, skill: 'grammar' }, 45, 'platinum');
  await quiz('quiz medium 9/10 (90 %)', { kind: 'quiz', gameId: 'vocab', difficulty: 'medium', correct: 9, total: 10, skill: 'vocabulary' }, 54, 'gold');
  await quiz('game easy 4/5 (80 %)', { kind: 'game', gameId: 'word-race', difficulty: 'easy', correct: 4, total: 5 }, 16, 'silver');
  await quiz('quiz medium 3/5 (60 %)', { kind: 'quiz', gameId: 'grammar', difficulty: 'medium', correct: 3, total: 5, skill: 'grammar' }, 18, 'bronze');
  await quiz('quiz medium 2/5 (40 %)', { kind: 'quiz', gameId: 'grammar', difficulty: 'medium', correct: 2, total: 5, skill: 'grammar' }, 12, null);
  await quiz('quiz 4/4 (fewer than 5 questions)', { kind: 'quiz', gameId: 'grammar', difficulty: 'medium', correct: 4, total: 4 }, 24, null);
  await quiz('quiz easy 5/5', { kind: 'quiz', gameId: 'grammar', difficulty: 'easy', correct: 5, total: 5 }, 20, 'gold');
  check('vocab 25 words -> 40 XP (20 rewarded a day)', (await ev(A, { kind: 'vocab', words: 25 })).gained === 40);
  check('more vocab the same day -> 0 XP', (await ev(A, { kind: 'vocab', words: 5 })).gained === 0);

  // call XP: only from the server's call log (callAB is the A-B call above; its length was in the `ended` frame)
  const secAB = en1?.seconds ?? -1;
  const cOut = await ev(C, { kind: 'call', seconds: 600 }, `c-${callAB}`);
  check('call event for a call the account was not in -> 0 XP, NO_CALL, nothing recorded', cOut.gained === 0 && cOut.reason === 'NO_CALL' && cOut.progress.stats.calls === 0 && cOut.progress.stats.callSeconds === 0, cOut);
  const cA = await ev(A, { kind: 'call', seconds: 3000 }, `c-${callAB}`);
  check('own call, client claims 3000 s: the server uses its own length (under 60 s -> 0 XP), call counted once', cA.gained === 0 && cA.reason === undefined && cA.progress.stats.calls === 1 && cA.progress.stats.callSeconds === secAB && secAB >= 1 && secAB < 60, { gained: cA.gained, stats: cA.progress?.stats, secAB });
  const cA2 = await ev(A, { kind: 'call', callId: callAB, seconds: 3000 });
  check('the same call again under another event id (callId field) -> nothing changes', cA2.gained === 0 && cA2.progress.stats.calls === 1 && cA2.progress.stats.callSeconds === secAB, cA2.progress?.stats);
  const cBad = [await ev(A, { kind: 'call', seconds: 600 }), await ev(A, { kind: 'call', callId: 'not-a-call', seconds: 600 }), await ev(A, { kind: 'call', seconds: 600 }, 'c-not-a-call'), await ev(A, { kind: 'call', callId: rm1?.callId, seconds: 600 })];
  check('call event with no callId, an unknown callId, or a match that never became a call -> 0 XP, NO_CALL', cBad.every((r) => r.gained === 0 && r.reason === 'NO_CALL' && r.progress.stats.calls === 1), cBad.map((r) => [r.gained, r.reason]));
  const cC = await ev(C, { kind: 'call', seconds: 1 }, `c-${callCE}`);
  check(`the C-E call of ${secCE} s -> ${LONG ? 3 : 0} XP for C, server seconds in the stats`, cC.gained === (LONG ? 3 : 0) && cC.reason === undefined && cC.progress.stats.calls === 1 && cC.progress.stats.callSeconds === secCE, { gained: cC.gained, stats: cC.progress?.stats });

  const c1 = await ev(A, { kind: 'session', seconds: 5000 });
  check('session of 5000 s counts 30 min -> 160 XP', c1.gained === 160 && c1.progress.xp === 449, [c1.gained, c1.progress?.xp]);
  const c2 = await ev(A, { kind: 'session', seconds: 1800 });
  check('daily cap: only 151 XP left of 600', c2.gained === 151 && c2.progress.todayXp === 600, c2.gained);
  check('...and the answer says so: `capped: ["xp"]`, `due: 160`; an uncapped answer has neither field', same(c2.capped, ['xp']) && c2.due === 160 && c1.capped === undefined && c1.due === undefined, { c1: c1.capped, c2: c2.capped, due: c2.due });
  const c3 = await ev(A, { kind: 'session', seconds: 1800 });
  check('daily cap reached -> 0 XP', c3.gained === 0 && c3.progress.xp === 600 && c3.progress.todayXp === 600, c3.gained);
  check('...also named: `capped: ["xp"]`, `due: 160`', same(c3.capped, ['xp']) && c3.due === 160, c3);
  check('event without id or with unknown kind -> 400', (await post(A, '/api/progress/event', { kind: 'session', seconds: 60 })).status === 400 && (await post(A, '/api/progress/event', { id: 'zz', kind: 'cheat' })).status === 400);
  const pa = (await get(A, '/api/progress')).json;
  check('level from XP (500 per level)', pa.xp === 600 && pa.level === 2 && pa.into === 100 && pa.need === 500, pa);
  check('medal counts', same(pa.medals, { bronze: 1, silver: 1, gold: 2, platinum: 1 }), pa.medals);
  check('stats: sessions, words, quizzes, calls, bySkill', pa.stats.sessions === 4 && pa.stats.words === 30 && pa.stats.quizzes === 7 && pa.stats.quizCorrect === 32 && pa.stats.quizTotal === 39 && pa.stats.calls === 1 && pa.stats.callSeconds === secAB && same(pa.stats.bySkill, { grammar: { correct: 10, total: 15 }, vocabulary: { correct: 9, total: 10 } }), pa.stats);
  check('week[6] is today, streak 1', pa.week[6] === 600 && pa.week.slice(0, 6).every((x) => x === 0) && pa.streak === 1, pa.week);
  check('3 weekly challenges with progress', pa.weekly.length === 3 && same(pa.weekly.map((w) => [w.id, w.goal, w.done]), [['speak30', 30, 30], ['medals3', 3, 3], ['words20', 20, 20]]) && pa.weekly.every((w) => typeof w.title === 'string'), pa.weekly);
  check('badge "speaking" after 60 min spoken, with a date', pa.badges.length === 1 && pa.badges[0].id === 'speaking' && pa.badges[0].at > 0, pa.badges);

  section('game tickets and strict numbers (account C)');
  const q5 = { kind: 'quiz', gameId: 'grammar', skill: 'grammar', difficulty: 'easy', correct: 5, total: 5 };
  const nt = await ev(C, q5);
  check('result without a ticket -> gained 0, reason NO_TICKET, no medal; kept in the stats', nt.gained === 0 && nt.reason === 'NO_TICKET' && nt.medal === null && same(nt.newBadges, []) && nt.progress.xp === cC.progress.xp && nt.progress.stats.quizzes === 1 && nt.progress.stats.quizCorrect === 5 && same(nt.progress.medals, { bronze: 0, silver: 0, gold: 0, platinum: 0 }) && nt.progress.weekly[1].done === 0, nt);
  check('a made-up ticket -> NO_TICKET', (await ev(C, { ...q5, ticket: 'made-up-ticket-0000' })).reason === 'NO_TICKET');
  const tOther = await ticketFor(C, 'rapid', 'easy');
  await sleep(MIN_Q * 5 + 40);
  check('a ticket of another game -> NO_TICKET', (await ev(C, { ...q5, ticket: tOther })).reason === 'NO_TICKET');
  const tA = await ticketFor(A, 'grammar', 'easy');
  await sleep(MIN_Q * 5 + 40);
  check('a ticket of another account -> NO_TICKET', (await ev(C, { ...q5, ticket: tA })).reason === 'NO_TICKET');
  const tFast = await ticketFor(C, 'grammar', 'easy');
  const fast = await ev(C, { ...q5, correct: 10, total: 30, ticket: tFast });
  check(`30 answers reported right after the start (under ${MIN_Q} ms each) -> NO_TICKET`, fast.gained === 0 && fast.reason === 'NO_TICKET' && fast.medal === null, fast);
  await sleep(MIN_Q * 30 + 40);
  const slow = await ev(C, { ...q5, correct: 10, total: 30, ticket: tFast });
  check('...the same ticket after a plausible time -> 40 XP', slow.gained === 40 && slow.reason === undefined && slow.medal === null, slow);
  check('...and a ticket works once', (await ev(C, { ...q5, correct: 10, total: 30, ticket: tFast })).reason === 'NO_TICKET');
  const tEasy = await ticketFor(C, 'grammar', 'easy');
  await sleep(MIN_Q * 5 + 40);
  const asHard = await ev(C, { ...q5, difficulty: 'hard', ticket: tEasy });
  check('XP and medal use the difficulty the game was started with (easy 5/5: 20 XP, gold - not 45, platinum)', asHard.gained === 20 && asHard.medal === 'gold', asHard);
  for (const [name, body] of [['unknown difficulty', { difficulty: 'impossible' }], ['inherited key as difficulty', { difficulty: 'constructor' }], ['total 31', { correct: 5, total: 31 }], ['correct above total', { correct: 9, total: 5 }], ['negative correct', { correct: -1 }], ['fraction', { correct: 2.5 }], ['string numbers', { correct: '5', total: '5' }], ['array number', { total: [5] }], ['null total', { total: null }], ['no total', { total: undefined }]]) {
    const r = await post(C, '/api/progress/event', { id: `${run}-bad-${++n}`, ...q5, ...body });
    check(`quiz with ${name} -> 400 BAD_REQUEST`, r.status === 400 && r.json.error === 'BAD_REQUEST', r.json);
  }
  check('session / vocab with a string, array or negative number -> 400', (await post(C, '/api/progress/event', { id: `${run}-b1`, kind: 'session', seconds: '600' })).status === 400 && (await post(C, '/api/progress/event', { id: `${run}-b2`, kind: 'session', seconds: [600] })).status === 400 && (await post(C, '/api/progress/event', { id: `${run}-b3`, kind: 'session', seconds: -5 })).status === 400 && (await post(C, '/api/progress/event', { id: `${run}-b4`, kind: 'vocab', words: '9' })).status === 400);
  for (const body of [{ gameId: 'grammar', difficulty: 'impossible' }, { gameId: 'grammar' }, { difficulty: 'easy' }, { gameId: 'has space', difficulty: 'easy' }, { gameId: ['grammar'], difficulty: 'easy' }, []]) {
    const r = await post(C, '/api/progress/start', body);
    if (r.status !== 400 || r.json.error !== 'BAD_REQUEST') check(`start ${JSON.stringify(body)} -> 400`, false, r.json);
  }
  check('progress/start with a bad gameId or difficulty -> 400 BAD_REQUEST', true);
  const pcBefore = (await get(C, '/api/progress')).json;
  check('rejected and unticketed results earned nothing: C has 60 XP and 1 medal', pcBefore.xp - cC.progress.xp === 60 && same(pcBefore.medals, { bronze: 0, silver: 0, gold: 1, platinum: 0 }) && pcBefore.stats.quizzes === 8, { xp: pcBefore.xp, medals: pcBefore.medals, quizzes: pcBefore.stats.quizzes });
  const medals = [];
  for (let i = 0; i < 13; i++) medals.push((await play(C, q5)));
  const pc = (await get(C, '/api/progress')).json;
  check('at most 12 medal-earning results a day: results 2-12 win gold, 13 and 14 earn XP only', medals.slice(0, 11).every((r) => r.medal === 'gold' && r.gained === 20) && medals.slice(11).every((r) => r.medal === null && r.gained === 20) && pc.medals.gold === 12, medals.map((r) => r.medal));
  check('badge "grammar" after 10 ticketed grammar results of 80 %+ (the unticketed ones did not count)', same(pc.badges.map((b) => b.id), ['grammar']) && medals[8].newBadges.includes('grammar') && !medals[7].newBadges.includes('grammar'), pc.badges);

  section('leaderboard, import');
  await ev(B, { kind: 'session', seconds: 600 });
  // the leaderboard is opt-in (privacy.onLeaderboard starts false): a new account is not listed until it switches it on
  const lb0 = (await get(A, '/api/leaderboard?range=week')).json;
  check('a new account is not on the leaderboard until it opts in', !lb0.top.some((r) => r.uid === A.uid) && lb0.me === null, lb0);
  await post(A, '/api/me', { privacy: { onLeaderboard: true } });
  const lbA = (await get(A, '/api/leaderboard?range=week')).json;
  const rowKeys = ['avatar', 'level', 'rank', 'uid', 'username', 'xp'];
  check('leaderboard rows are exactly {rank, uid, username, avatar, xp, level}', lbA.top.length >= 1 && lbA.top.every((r) => same(Object.keys(r).sort(), rowKeys)), lbA.top[0]);
  const rowA = lbA.top.find((r) => r.uid === A.uid);
  check('leaderboard shows my username and weekly XP; me is my row', same(rowA, { rank: rowA?.rank, uid: A.uid, username: A.username, avatar: AV.A, xp: 600, level: 2 }) && same(lbA.me, rowA), lbA);
  check('a user with onLeaderboard off is not listed', !lbA.top.some((r) => r.uid === B.uid) && (await get(B, '/api/leaderboard')).json.me === null);
  await post(B, '/api/me', { privacy: { onLeaderboard: true } });
  const lbB = (await get(B, '/api/leaderboard?range=all')).json;
  check('...and is listed after switching it on (ranked by XP)', same(lbB.top.filter((r) => [A.uid, B.uid].includes(r.uid)).map((r) => [r.uid, r.xp]), [[A.uid, 600], [B.uid, 60]]) && lbB.me?.uid === B.uid && lbB.top.every((r, i) => r.rank === i + 1), lbB);
  check('import with a string or negative number -> 400, and it does not use up the one import', (await post(B, '/api/progress/import', { xp: '50000', streak: 5 })).status === 400 && (await post(B, '/api/progress/import', { xp: 100, streak: -1 })).status === 400 && (await post(B, '/api/progress/import', { xp: [100] })).status === 400);
  const im1 = (await post(B, '/api/progress/import', { xp: 50000, streak: 9999 })).json;
  check('import: XP capped at 5000, streak capped at 30', im1.xp === 5060 && im1.streak === 30 && im1.todayXp === 60, { xp: im1.xp, streak: im1.streak });
  const im2 = (await post(B, '/api/progress/import', { xp: 100, streak: 9 })).json;
  check('import works once per account', im2.xp === 5060 && im2.streak === 30, { xp: im2.xp, streak: im2.streak });
  check('imported XP does not count on the weekly board', (await get(B, '/api/leaderboard?range=week')).json.me?.xp === 60);

  section('7-day plan (no LLM key here: the template)');
  const pl1 = (await get(A, '/api/plan')).json.plan;
  const kinds = ['talk', 'vocab', 'quiz', 'scenario', 'assessment'];
  check('first GET creates a 7-day plan', pl1 && pl1.week === 1 && pl1.createdAt > 0 && typeof pl1.focus === 'string' && pl1.focus && pl1.days.length === 7 && pl1.days.every((d, i) => d.day === i + 1 && d.title && kinds.includes(d.kind) && d.ref && d.minutes >= 3 && d.minutes <= 30 && d.done === false), pl1);
  check('day 1 introduce yourself ... day 7 weekly speaking assessment', /introduce yourself/i.test(pl1.days[0].title) && pl1.days[6].kind === 'assessment' && /assessment/i.test(pl1.days[6].title), [pl1.days[0], pl1.days[6]]);
  check('GET again returns the same plan', same((await get(A, '/api/plan')).json.plan, pl1));
  const pl2 = (await post(A, '/api/plan/done', { day: 2 })).json.plan;
  check('plan/done marks only that day', same(pl2.days.map((d) => d.done), [false, true, false, false, false, false, false]) && pl2.createdAt === pl1.createdAt, pl2.days);
  check('plan/done with a bad day -> 400', (await post(A, '/api/plan/done', { day: 9 })).status === 400);
  const loose = [[3], '3', 3.5, null, true, { n: 3 }];
  const looseSt = []; for (const day of loose) looseSt.push((await post(A, '/api/plan/done', { day })).status);
  check('plan/done day as array, string, fraction, null, boolean or object -> 400, day 3 stays open', looseSt.every((x) => x === 400) && (await get(A, '/api/plan')).json.plan.days[2].done === false, looseSt);
  const pl3 = (await post(A, '/api/plan/refresh', { profile: { level: 'B1', learnLang: 'en', goals: ['career'], interests: ['cricket'] } })).json.plan;
  check('refresh: new week, focus = weakest skill (grammar 67 % vs vocabulary 90 %)', pl3.week === 2 && pl3.focus === 'grammar' && pl3.days.length === 7 && pl3.days.every((d) => !d.done) && pl3.days.some((d) => d.kind === 'quiz' && d.ref === 'grammar'), pl3);
  check('refresh uses goals and interests from the profile', pl3.days.some((d) => d.ref === 'job-interview') && pl3.days.some((d) => /cricket/i.test(d.title)), pl3.days);

  section('voices, tutor fallback');
  const vo = (await get(A, '/api/voices')).json.voices || [];
  const styles = ['professional', 'friendly', 'calm', 'energetic', 'mentor', 'conversational'];
  check('18 voices, 8 cloned, full shape', vo.length === 18 && vo.filter((v) => v.cloned).length === 8 && new Set(vo.map((v) => v.id)).size === 18 && vo.every((v) => v.id && v.name && ['male', 'female'].includes(v.gender) && v.accent && v.personality && styles.includes(v.style) && Array.isArray(v.langs) && v.langs.includes('en') && v.langs.includes('hi') && typeof v.cloned === 'boolean' && v.sample && !/british|american/i.test(v.accent)), vo[0]);
  const chat = (await post(A, '/api/chat', { messages: [{ role: 'user', content: 'What is the difference between say and tell?' }], profile: { learnLang: 'en', level: 'B1', correctionMode: 'summary', interests: ['cricket'] } })).json;
  check('chat without an LLM key: spoken fallback, correction null, teach null', chat.degraded === true && typeof chat.reply === 'string' && chat.reply.length > 10 && chat.correction === null && chat.teach === null && chat.suggestions.length === 3, chat);
  check('chat survives a malformed body', (await post(A, '/api/chat', { messages: 'nope', profile: 7 })).status === 200);

  section('no invented scores (no LLM key here)');
  const talk = [{ role: 'assistant', content: 'How was your day?' }, { role: 'user', content: 'It was a long day and I went to the market with my brother' }];
  const an1 = await post(A, '/api/analyze', { transcript: [{ role: 'user', content: 'yes it was good' }], seconds: 300 });
  check('analyze with under 8 learner words -> exactly { tooShort, wpm, userWords }', an1.status === 200 && same(an1.json, { tooShort: true, wpm: an1.json.wpm, userWords: 4 }) && typeof an1.json.wpm === 'number', an1.json);
  const an2 = await post(A, '/api/analyze', { transcript: talk, seconds: 19 });
  check('analyze with under 20 seconds -> { tooShort, wpm: 0, userWords }', same(an2.json, { tooShort: true, wpm: 0, userWords: 14 }), an2.json);
  const an3 = await post(A, '/api/analyze', { transcript: talk, seconds: 60 });
  check('analyze when the model fails -> 200, exactly { degraded, wpm, userWords }: no scores, no summary', an3.status === 200 && same(an3.json, { degraded: true, wpm: 27, userWords: 14 }), an3.json);
  const as1 = await post(A, '/api/assess', { transcript: talk, profile: { learnLang: 'en' } });
  check('assess when the model fails -> 200, exactly { degraded: true }: no level, no skills', as1.status === 200 && same(as1.json, { degraded: true }), as1.json);
  check('analyze / assess survive a malformed body', (await post(A, '/api/analyze', { transcript: 'nope', seconds: 'x' })).json.tooShort === true && same((await post(A, '/api/assess', { transcript: 7 })).json, { degraded: true }));

  section('read limits');
  let st = 0; let i = 0;
  for (; i < 130; i++) { st = (await get(D, '/api/me')).status; if (st === 429) break; }
  check('GET /api/me is limited to 120 a minute', st === 429 && i <= 120 && i >= 100, { i, st });
  for (st = 0, i = 0; i < 130; i++) { st = (await get(D, '/api/progress')).status; if (st === 429) break; }
  check('GET /api/progress is limited to 120 a minute', st === 429 && i <= 120 && i >= 100, { i, st });

  // ------------------------------------------------------------------ privacy scan
  section('privacy: nothing a user received names another user');
  for (const s of [sa, sb, sc, sd]) s.close();
  await sleep(200);
  for (const u of users) {
    const corpus = u.seen.join('\n').toLowerCase();
    const leaks = [];
    for (const v of [...users, E]) {
      if (v === u) continue;
      if (corpus.includes(v.mobile)) leaks.push(`mobile of ${v.key}`);
      for (const part of [v.name, ...v.name.split(' ')]) if (corpus.includes(part.toLowerCase())) leaks.push(`name "${part}" of ${v.key}`);
    }
    const sawPeers = users.filter((v) => v !== u && corpus.includes(v.uid.toLowerCase())).length;
    check(`account ${u.key}: ${u.seen.length} frames and bodies scanned (saw ${sawPeers} other users by uid), no other mobile or real name`, leaks.length === 0 && u.seen.length >= 10 && sawPeers >= 1, leaks);
  }
}

main().catch((e) => { failed++; console.log(`FAIL  script crashed -> ${e.stack || e}`); }).finally(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});

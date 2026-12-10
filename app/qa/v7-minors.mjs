// Bolo v7 QA: FEAT-007 milestone M3, minor safe mode on the server (docs/features/FEAT-007-PLAN.md, D6-D8).
// Plain Node. Starts its OWN throwaway server on port 8877 (only that port) with a fresh temp DATA_DIR, its own AUTH_SECRET, NODE_ENV='',
// the stub tutor (BOLO_TEST_LLM=stub) and no SMS key (codes come back as devCode; nothing is ever texted). It stops what it started.
//   node qa/v7-minors.mjs
//   BOLO_QA_APP=<folder>  runs the server of another copy of the app folder (the default is the app folder this file is in)
//
// Needs the two FEAT-007 M3 hooks wired in the server (index.js: setEventGuard; ageroutes.js: onAgeSet after an age answer).
// Covers, with AGE_GATE=1: calls are for the band 18+ only (a forged adult tick never unlocks a minor; no band yet = refused, D8);
// a minor's username is released and the leaderboard switched off when the age is answered, and a later profile save drops both
// silently; the leaderboard hides a minor even when the profile says onLeaderboard:true; POST /api/events and the server's own
// events record nothing for a minor and the earlier raw events are deleted on becoming a minor; the minor tutor line.
// Then AGE_GATE=0: everything as before (the same accounts get calls, a username, the leaderboard and events again).
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const APP = process.env.BOLO_QA_APP ? path.resolve(process.env.BOLO_QA_APP) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8877;
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = `minors-qa-${crypto.randomBytes(12).toString('hex')}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-minors-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`); } return !!ok; };
const info = (s) => console.log(`INFO  ${s}`);
const section = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- server
let srv = null; let allOut = '';
async function start(extra = {}) {
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'], env: {
    ...process.env, PORT: String(PORT), DATA_DIR: DATA, TTS_CACHE_DIR: path.join(DATA, 'tts-cache'), AUTH_REQUIRED: 'true', AUTH_SECRET: SECRET, ADMIN_KEY: 'minors-qa-admin-key-0123456789',
    NODE_ENV: '', BOLO_TEST_LLM: 'stub', EVENTS_ENABLED: '1', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '',
    FAST2SMS_API_KEY: '', OTP_TEST_MOBILE: '', OTP_TEST_CODE: '', MOD_WEBHOOK_URL: '', MITHI_URL: 'http://127.0.0.1:9', MITHI_FALLBACK_URL: '', DB_MODE: 'json',
    AGE_GATE: '0', AGE_MIN_YEARS: '', AGE_ADULT_YEARS: '', AGE_REQUIRE_KNOWN: '0', BOLO_TEST_ERASE_FAIL: '', VOICE_STREAMING: '0',
    QUIZ_MIN_MS_PER_Q: '0', MATCH_RELAX_MS: '300', MATCH_ACCEPT_MS: '2500', FIND_MAX: '1000', ...extra } });
  const s = { child, out: '', exited: false };
  child.stdout.on('data', (d) => { s.out += d; allOut += d; }); child.stderr.on('data', (d) => { s.out += d; allOut += d; });
  child.on('exit', () => { s.exited = true; });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* not yet */ } if (s.exited) break; await sleep(150); }
  if (s.exited) throw new Error(`server did not start:\n${s.out.slice(-1500)}`);
  srv = s;
}
async function stop() {
  if (!srv || srv.exited) return;
  const gone = new Promise((r) => srv.child.once('exit', r));
  srv.child.kill();
  await Promise.race([gone, sleep(5000)]);
  await sleep(200);
}
async function restart(extra) { await stop(); await start(extra); }

async function call(token, method, url, body) {
  const h = {}; if (token) h.Authorization = `Bearer ${token}`; if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(BASE + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  const raw = await r.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* not json */ }
  return { status: r.status, json, raw };
}
// DPDP opt-in (server/consentlog.js): these accounts ticked every sign-up box, so events and AI memory are on
const CONSENTS = { service: true, memory: true, analytics: true };
async function signIn(mobile) {
  const s = await call('', 'POST', '/api/auth/otp/send', { mobile });
  if (!s.json.devCode) throw new Error(`no devCode (status ${s.status})`);
  const v = await call('', 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode, consents: CONSENTS });
  if (!v.json.token) throw new Error(`sign-in failed ${v.status}`);
  return v.json.token;
}
const age = (tok, year, month) => call(tok, 'POST', '/api/me/age', { year, month });
const me = async (tok) => (await call(tok, 'GET', '/api/me')).json;

// ---------------------------------------------------------------- signaling (as qa/v6-moderation.mjs)
class Sock {
  constructor(token) {
    this.frames = []; this.closed = false;
    this.ws = new WebSocket(`${BASE.replace('http', 'ws')}/api/ws`);
    this.ws.on('message', (raw) => { try { this.frames.push(JSON.parse(raw.toString())); } catch { /* ignore */ } });
    this.ws.on('close', () => { this.closed = true; }); this.ws.on('error', () => {});
    this.ws.once('open', () => this.send({ t: 'auth', token }));
  }
  send(o) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  async wait(t, ms = 4000) { const end = Date.now() + ms; for (;;) { const f = this.frames.find((x) => (typeof t === 'function' ? t(x) : x.t === t)); if (f) return f; if (Date.now() > end) return null; await sleep(20); } }
  close() { try { this.ws.close(); } catch { /* closed */ } }
}
const FIND = { t: 'find', lang: 'en', level: '', pref: 'any', mode: 'talk' };
/** One search: the first answer ({ t: 'queued' } or { t: 'error', code }); the search is cancelled and the socket closed. */
async function tryFind(token) {
  const s = new Sock(token);
  if (!await s.wait('ready')) { s.close(); return { t: 'no-ready', frames: s.frames }; }
  s.send(FIND);
  const f = await s.wait((x) => x.t === 'queued' || x.t === 'error' || x.t === 'matched');
  s.send({ t: 'cancel' }); await sleep(60); s.close(); await sleep(60);
  return f || { t: 'nothing' };
}

// ---------------------------------------------------------------- events on disk
const hashOf = (mobile) => crypto.createHmac('sha256', SECRET).update(`fp:events:${mobile}`).digest('hex').slice(0, 16);
function eventLines(mobile) {
  const dir = path.join(DATA, 'events'); const needle = `"uidHash":"${hashOf(mobile)}"`;
  let n = 0;
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (f.endsWith('.jsonl')) for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) if (l.includes(needle)) n++;
  return n;
}
/** Waits until the background writer has written (about 1 s), then counts. */
const linesAfter = async (mobile, ms = 1800) => { await sleep(ms); return eventLines(mobile); };

// ---------------------------------------------------------------- data files by hand (the server is stopped)
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const writeJson = (f, v) => fs.writeFileSync(path.join(DATA, f), JSON.stringify(v));
/** A parent's consent, written by hand (M2 builds the real flow). */
function giveConsent(...mobiles) {
  const users = readJson('users.json');
  for (const m of mobiles) users[m].consent = { parentMobileHash: crypto.createHmac('sha256', 'x').update(`parent${m}`).digest('hex'), at: new Date().toISOString(), version: '2026-12-v2' };
  writeJson('users.json', users);
}

// ---------------------------------------------------------------- dates (India month, D3)
const IST = new Date(Date.now() + 5.5 * 3600000);
const Y0 = IST.getUTCFullYear(); const M0 = IST.getUTCMonth() + 1;
const monthsAgo = (n) => { const t = Y0 * 12 + (M0 - 1) - n; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; };
const teen = monthsAgo(15 * 12 + 3);

// ---------------------------------------------------------------- accounts (made-up numbers; nothing is ever texted)
const tail = String(Date.now()).slice(-6);
const mob = (p, s) => `${p}${tail}${s}`;
const M = { a: mob('98', '11'), b: mob('97', '22'), k: mob('96', '33'), n: mob('95', '44'), q: mob('94', '55') };
const T = {};
const rnd = crypto.randomBytes(3).toString('hex').replace(/\d/g, 'q');
const NAME = { a: `Ammu_${rnd}`, b: `Bobo_${rnd}`, k: `Kiki_${rnd}`, n: `Nono_${rnd}`, q: `Qiqi_${rnd}` };
const UID = {};
let sid = 0;
const session = () => `qa${tail}x${++sid}`.replace(/[^A-Za-z0-9]/g, '').padEnd(8, 'z');
const sendEvents = (tok) => call(tok, 'POST', '/api/events', { session: session(), app: 'qa', platform: 'web', events: [{ name: 'app_opened', props: {} }, { name: 'first_talk_started', props: {} }] });
const talk = (tok, id) => call(tok, 'POST', '/api/progress/event', { id, kind: 'session', seconds: 120 });       // credited -> XP and a server-side talk_ended event
const board = async (tok) => (await call(tok, 'GET', '/api/leaderboard?range=all')).json;
const onBoard = (b, uid) => !!(b.top || []).some((r) => r.uid === uid);

try {
  info(`app folder ${APP}; data folder ${DATA}; India month ${Y0}-${M0}`);

  // ================================================================ set-up with the switch off (as today)
  section('set-up (AGE_GATE=0): profiles, XP, leaderboard and events as today');
  await start({ AGE_GATE: '0' });
  for (const k of Object.keys(M)) T[k] = await signIn(M[k]);
  for (const k of Object.keys(M)) {
    const r = await call(T[k], 'POST', '/api/me', { username: NAME[k], gender: k === 'b' ? 'male' : 'female', adult: true, avatar: 'a1', level: 'B1', learnLang: 'en', privacy: { onLeaderboard: true } });
    UID[k] = r.json.uid;
    check(`off: ${k.toUpperCase()} saves a username, adult tick and onLeaderboard (callReady)`, r.status === 200 && r.json.username === NAME[k] && r.json.callReady === true && r.json.privacy?.onLeaderboard === true && !('age' in r.json), r.json);
  }
  for (const k of ['a', 'k']) await talk(T[k], `talk-${k}-1-${tail}`);
  let b = await board(T.a);
  check('off: K is on the leaderboard', onBoard(b, UID.k), b);
  for (const k of ['a', 'k']) await sendEvents(T[k]);
  check('off: K has raw events on disk (phone and server)', await linesAfter(M.k) >= 3, eventLines(M.k));
  let f = await tryFind(T.n);
  check('off: N (adult tick) may search', f.t === 'queued', f);

  // ================================================================ switch on
  section('AGE_GATE=1: calls are for 18+ only (D6-D8)');
  await restart({ AGE_GATE: '1' });
  check('on: A answers 1990-05 -> 18+', (await age(T.a, 1990, 5)).json.age?.band === '18+');
  check('on: B answers 1988-02 -> 18+', (await age(T.b, 1988, 2)).json.age?.band === '18+');
  f = await tryFind(T.a);
  check('18+ with a profile -> may search (queued)', f.t === 'queued', f);
  f = await tryFind(T.n);
  check('no band yet (D8), old adult tick true -> refused PROFILE_INCOMPLETE', f.t === 'error' && f.code === 'PROFILE_INCOMPLETE', f);
  let r = await call(T.n, 'POST', '/api/me', { adult: true });
  check('no band yet: POST /api/me adult:true -> callReady false', r.status === 200 && r.json.callReady === false, r.json);
  f = await tryFind(T.n);
  check('no band yet + forged adult -> still refused PROFILE_INCOMPLETE', f.t === 'error' && f.code === 'PROFILE_INCOMPLETE', f);
  {
    const sa = new Sock(T.a); const sb = new Sock(T.b);
    await sa.wait('ready'); await sb.wait('ready');
    sa.send(FIND); await sa.wait('queued'); sb.send(FIND);
    const ma = await sa.wait('matched'); const mb = await sb.wait('matched');
    check('two 18+ accounts are matched with each other', !!ma && !!mb && ma.callId === mb.callId, { a: sa.frames, b: sb.frames });
    sa.send({ t: 'cancel' }); sb.send({ t: 'cancel' }); await sleep(100); sa.close(); sb.close(); await sleep(100);
  }

  section('becoming a minor: username released, leaderboard off, earlier events deleted');
  const kBefore = eventLines(M.k);
  info(`K raw events before the answer: ${kBefore}`);
  r = await age(T.k, teen.y, teen.m);
  check(`K answers ${teen.y}-${teen.m} -> 13-17, consent required`, r.status === 200 && r.json.age?.band === '13-17' && r.json.age.consent === 'required', r.json);
  r = await call(T.k, 'GET', '/api/me');
  check('K: username released (empty) and onLeaderboard false', r.json.username === '' && r.json.privacy?.onLeaderboard === false && r.json.callReady === false, r.json);
  check('K: every earlier raw event is deleted', kBefore > 0 && await linesAfter(M.k, 500) === 0, eventLines(M.k));
  check('A keeps its raw events', eventLines(M.a) >= 3, eventLines(M.a));
  r = await age(T.q, teen.y, teen.m);
  check('Q answers -> 13-17', r.json.age?.band === '13-17', r.json);
  f = await tryFind(T.q);
  check('Q (13-17, no consent) -> find refused PROFILE_INCOMPLETE', f.t === 'error' && f.code === 'PROFILE_INCOMPLETE', f);
  r = await sendEvents(T.q);
  check('Q (consent pending): POST /api/events -> dropped, nothing kept', r.status === 200 && r.json.dropped === true && !r.json.accepted, r.json);
  check('Q: no raw events on disk', await linesAfter(M.q) === 0, eventLines(M.q));
  r = await call(T.a, 'POST', '/api/me', { username: NAME.k });
  check('K\'s old name is held (another account cannot take it at once)', r.status === 409 && r.json.error === 'USERNAME_TAKEN', r);

  // a parent's consent for K and Q (written by hand; M2 builds the real flow)
  await stop(); giveConsent(M.k, M.q); await start({ AGE_GATE: '1' });

  section('minor with consent: safe mode');
  r = await call(T.k, 'POST', '/api/me', { username: `Kayo_${rnd}`, gender: 'female', adult: true, privacy: { onLeaderboard: true, showLevel: false } });
  check('K saves username + adult:true + onLeaderboard:true -> 200, the name and the leaderboard are dropped silently', r.status === 200 && r.json.username === '' && r.json.privacy?.onLeaderboard === false && r.json.privacy.showLevel === false && r.json.adult === false && r.json.callReady === false, r.json);
  r = await call(T.k, 'POST', '/api/me', { privacy: { onLeaderboard: true } });
  check('K privacy-only save onLeaderboard:true -> still false', r.status === 200 && r.json.privacy?.onLeaderboard === false, r.json);
  r = await call(T.q, 'POST', '/api/me', { adult: true, gender: 'female' });
  check('Q (minor with consent) forged adult:true -> adult false, callReady false', r.status === 200 && r.json.adult === false && r.json.callReady === false, r.json);
  check('Q: the username saved before is gone after a profile save', r.json.username === '', r.json);
  f = await tryFind(T.q);
  check('Q forged-adult minor -> WebSocket find refused PROFILE_INCOMPLETE', f.t === 'error' && f.code === 'PROFILE_INCOMPLETE', f);
  f = await tryFind(T.k);
  check('K minor -> WebSocket find refused PROFILE_INCOMPLETE', f.t === 'error' && f.code === 'PROFILE_INCOMPLETE', f);

  section('events: nothing for a minor');
  r = await sendEvents(T.k);
  check('K: POST /api/events -> 200 dropped, nothing accepted', r.status === 200 && r.json.ok === true && r.json.dropped === true && !r.json.accepted, r.json);
  r = await talk(T.k, `talk-k-2-${tail}`);
  check('K: a tutor session is still credited (progress works)', r.status === 200 && r.json.gained > 0, r.json);
  r = await sendEvents(T.a);
  check('A (18+): POST /api/events still accepted', r.status === 200 && r.json.accepted === 2, r.json);
  await talk(T.a, `talk-a-2-${tail}`);
  check('K: no raw event written (phone or server track())', await linesAfter(M.k) === 0, eventLines(M.k));
  check('A: new raw events written', eventLines(M.a) >= 6, eventLines(M.a));

  section('the tutor line');
  r = await call(T.k, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'Hi' }] });
  check('K (13-17) stub tutor reply has [[minor]]', r.status === 200 && typeof r.json.reply === 'string' && r.json.reply.includes('[[minor]]'), r.json);
  r = await call(T.a, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'Hi' }] });
  check('A (18+) stub tutor reply has no [[minor]]', r.status === 200 && typeof r.json.reply === 'string' && !r.json.reply.includes('[[minor]]'), r.json);

  section('leaderboard hides a minor even with onLeaderboard:true');
  await stop();
  const com = readJson('community.json');
  com[M.k].username = `Kaka_${rnd}`; com[M.k].privacy.onLeaderboard = true;
  writeJson('community.json', com);
  await start({ AGE_GATE: '1' });
  b = await board(T.a);
  check('the board lists A (18+, onLeaderboard)', onBoard(b, UID.a), b);
  check('the board does not list K (13-17) though the file says onLeaderboard:true with a username', !onBoard(b, UID.k) && !JSON.stringify(b).includes(`Kaka_${rnd}`), b);
  b = await board(T.k);
  check('K asks: K has no rank (me null)', b.me === null && !onBoard(b, UID.k), b);
  r = await call(T.k, 'POST', '/api/me', { level: 'B1' });
  check('K saves anything -> the stale username and leaderboard place are cleaned too', r.status === 200 && r.json.username === '' && r.json.privacy?.onLeaderboard === false, r.json);

  // ================================================================ switch off again: as today
  section('AGE_GATE=0 again: everything as today');
  await restart({ AGE_GATE: '0' });
  f = await tryFind(T.n);
  check('off: N (no band, adult tick) may search again', f.t === 'queued', f);
  r = await call(T.k, 'POST', '/api/me', { username: `Kumu_${rnd}`, adult: true, privacy: { onLeaderboard: true } });
  check('off: K (stored 13-17) may save a username and onLeaderboard again', r.status === 200 && r.json.username === `Kumu_${rnd}` && r.json.privacy?.onLeaderboard === true && r.json.callReady === true && !('age' in r.json), r.json);
  f = await tryFind(T.k);
  check('off: K may search (the old tick decides)', f.t === 'queued', f);
  b = await board(T.a);
  check('off: K is back on the leaderboard', onBoard(b, UID.k), b);
  r = await sendEvents(T.k);
  check('off: K POST /api/events accepted', r.status === 200 && r.json.accepted === 2, r.json);
  check('off: K raw events written again', await linesAfter(M.k) >= 2, eventLines(M.k));
  r = await call(T.k, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'Hi' }] });
  check('off: K tutor reply has no [[minor]]', r.status === 200 && !r.json.reply.includes('[[minor]]'), r.json);

  section('logs');
  check('the server log never printed a full number', !Object.values(M).some((m) => allOut.includes(m)), Object.values(M).filter((m) => allOut.includes(m)));
  check('no "not cleaned" / "not deleted" error in the log', !/minor profile was not cleaned|events of a minor were not deleted/.test(allOut), allOut.slice(-800));
} catch (e) {
  check('test ran to the end', false, e.stack || e.message);
} finally {
  await stop();
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* temp folder */ }
}
console.log(`\n${passed} passed, ${failed} failed`);
if (fails.length) console.log(`FAILED:\n - ${fails.join('\n - ')}`);
process.exit(failed ? 1 : 0);

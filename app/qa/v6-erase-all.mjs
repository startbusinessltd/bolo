// Bolo v6 QA: "Delete my account" must leave NOTHING of the person in the data folder (defect N1: the number stayed in activity.json).
// Plain Node. Starts its OWN throwaway server on port 8820 (QA_PORT overrides; use 8820-8824) with a fresh temp DATA_DIR, and stops it.
//   node qa/v6-erase-all.mjs
//
// How: two accounts A and B (and C, who switched analytics off) sign in for real (dev OTP), A fills every store the API reaches
// (name, call profile, blocks, progress, quiz, plan, saved learner data, AI usage via a chat call, product events, admin sign-in
// log), the 30 s activity write is awaited, the server is restarted (so every store also has its .bak copy), then A and C are
// deleted. The test then WALKS THE WHOLE DATA FOLDER (every file, every sub-folder, .bak, .tmp, .jsonl, rotated logs, events/)
// and fails if A's or C's phone number, uid, username, real name or keyed event hash is anywhere. Because it walks the folder,
// a store added later is covered without changing this test. It searches again 35 s later (after the activity timer) too.
// B must be untouched (except that B's block of A is gone: A no longer exists), and A's old token must answer 401.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.QA_PORT || 8820);
if (PORT < 8820 || PORT > 8824) throw new Error('use a port from 8820 to 8824');
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = `erase-qa-${crypto.randomBytes(12).toString('hex')}`;
const KEY = 'erase-qa-admin-key-0123456789';
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-erase-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`); } return !!ok; };
const info = (s) => console.log(`INFO  ${s}`);
const section = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- server
let srv = null;
async function start() {
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'], env: {
    ...process.env, PORT: String(PORT), DATA_DIR: DATA, TTS_CACHE_DIR: path.join(DATA, 'tts-cache'), AUTH_REQUIRED: 'true', AUTH_SECRET: SECRET, ADMIN_KEY: KEY,
    NODE_ENV: '', EVENTS_ENABLED: '1', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '', FAST2SMS_API_KEY: '', MOD_WEBHOOK_URL: '' } });
  const s = { child, out: '', exited: false };
  child.stdout.on('data', (d) => { s.out += d; }); child.stderr.on('data', (d) => { s.out += d; });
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
}

async function call(token, method, url, body, headers = {}) {
  const h = { ...headers }; if (token) h.Authorization = `Bearer ${token}`; if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(BASE + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  const raw = await r.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* not json */ }
  return { status: r.status, json, raw };
}
async function signIn(mobile) {
  const s = await call('', 'POST', '/api/auth/otp/send', { mobile });
  if (!s.json.devCode) throw new Error(`no devCode (status ${s.status})`);
  // DPDP opt-in: these people ticked every box at sign-up (analytics and memory are off without it, and the consent rows must be erased too)
  const v = await call('', 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode, consents: { service: true, memory: true, analytics: true } });
  if (!v.json.token) throw new Error(`sign-in failed ${v.status}`);
  return v.json.token;
}

// ---------------------------------------------------------------- the folder search
/** Every file under `dir` (recursively), with its text. Binary files are read as latin1 so a number in them is still found. */
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f, out); else if (e.isFile()) out.push(f);
  }
  return out;
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** needles: { label: string }. A digit needle must not be part of a longer number; a word needle is matched without case. */
function search(needles) {
  const hits = [];
  const files = walk(DATA);
  for (const f of files) {
    const text = fs.readFileSync(f).toString('latin1');
    for (const [label, n] of Object.entries(needles)) {
      if (!n) continue;
      const re = /^\d+$/.test(n) ? new RegExp(`(?<!\\d)${esc(n)}(?!\\d)`) : new RegExp(esc(n), 'i');
      if (re.test(text)) hits.push(`${label} in ${path.relative(DATA, f)}`);
    }
  }
  return { hits, files: files.length };
}
const hashOf = (mobile) => crypto.createHmac('sha256', SECRET).update(`fp:events:${mobile}`).digest('hex').slice(0, 16);
const fileHas = (rel, s) => { try { return fs.readFileSync(path.join(DATA, rel), 'utf8').includes(s); } catch { return false; } };
async function waitFor(what, fn, ms) {
  const t = Date.now();
  while (Date.now() - t < ms) { if (await fn()) return true; await sleep(500); }
  info(`gave up waiting for ${what}`);
  return false;
}

// ---------------------------------------------------------------- run
const tail = String(Date.now()).slice(-6);
const mobA = `97${tail}31`; const mobB = `96${tail}42`; const mobC = `95${tail}53`;
const rnd = crypto.randomBytes(3).toString('hex').replace(/\d/g, 'q');
const userA = `Zorba_${rnd}A`; const userB = `Yalta_${rnd}B`; const userC = `Xenon_${rnd}C`;
const nameA = 'Quillon Faraday'; const nameC = 'Ottoline Brack';
const savedA = { v: 7, onboarded: true, name: nameA, learnLang: 'hi', explainLang: 'en', goals: ['travel'], memory: [`my username is ${userA}`],
  sessions: [{ id: 's1', date: 1_700_000_000_000, seconds: 60, companionId: 'maya', topic: 'family', kind: 'chat', xp: 5, transcript: [{ role: 'user', content: `I am ${nameA}` }] }] };
const savedB = { v: 7, onboarded: true, name: 'Bea', learnLang: 'es', explainLang: 'en', goals: ['work'] };

try {
  info(`data folder ${DATA}`);
  await start();

  section('three real sign-ins (dev OTP)');
  const tokA = await signIn(mobA); const tokB = await signIn(mobB); const tokC = await signIn(mobC);
  check('A, B and C signed in', !!(tokA && tokB && tokC));

  section('A fills every store the API reaches');
  check('A real name', (await call(tokA, 'POST', '/api/auth/profile', { name: nameA })).status === 200);
  const profile = (u) => ({ username: u, gender: 'na', adult: true, avatar: 'a3', level: 'B1', learnLang: 'hi', interests: ['cricket'], privacy: { onLeaderboard: true, allowCalls: true, showLevel: true } });
  let r = await call(tokA, 'POST', '/api/me', profile(userA));
  check('A call profile (username)', r.status === 200 && r.json.username === userA, r.json);
  const uidA = r.json.uid;
  r = await call(tokB, 'POST', '/api/me', profile(userB));
  check('B call profile', r.status === 200 && r.json.username === userB, r.json);
  const uidB = r.json.uid;
  check('C call profile', (await call(tokC, 'POST', '/api/me', profile(userC))).status === 200);
  const uidC = (await call(tokC, 'GET', '/api/me')).json.uid;
  check('A blocks B', (await call(tokA, 'POST', '/api/blocks', { uid: uidB })).status === 200);
  check('B blocks A', (await call(tokB, 'POST', '/api/blocks', { uid: uidA })).status === 200);
  check('C blocks B (and B C)', (await call(tokC, 'POST', '/api/blocks', { uid: uidB })).status === 200 && (await call(tokB, 'POST', '/api/blocks', { uid: uidC })).status === 200);
  r = await call(tokA, 'POST', '/api/progress/start', { gameId: 'quiz_basic', difficulty: 'easy' });
  const ticket = r.json.ticket;
  r = await call(tokA, 'POST', '/api/progress/event', { id: `ev-${tail}`, kind: 'quiz', total: 5, correct: 4, seconds: 60, words: 20, ...(ticket ? { ticket } : {}) });
  check('A quiz / progress', r.status === 200, r.json);
  check('A session progress', (await call(tokA, 'POST', '/api/progress/event', { id: `ev2-${tail}`, kind: 'session', seconds: 120, words: 40 })).status === 200);
  r = await call(tokA, 'POST', '/api/plan/refresh', { profile: { goals: ['travel'], level: 'B1' } });
  info(`A plan: ${r.status}`);
  check('A saved learner data', (await call(tokA, 'PUT', '/api/me/data', { baseRev: 0, data: savedA })).status === 200);
  check('B saved learner data', (await call(tokB, 'PUT', '/api/me/data', { baseRev: 0, data: savedB })).status === 200);
  check('B progress', (await call(tokB, 'POST', '/api/progress/event', { id: `evb-${tail}`, kind: 'session', seconds: 90, words: 30 })).status === 200);
  r = await call(tokA, 'POST', '/api/chat', { messages: [{ role: 'user', content: `Hello, I am ${nameA}` }], profile: { name: nameA } });
  info(`A chat: ${r.status} (a degraded answer is fine: it is counted in usage.json)`);
  r = await call(tokA, 'POST', '/api/events', { session: `sess${tail}ab`, app: '1.3.0', platform: 'android', events: [{ name: 'app_opened' }, { name: 'onboarding_step', props: { step: 'goal' } }, { name: 'first_talk_started' }] });
  check('A product events accepted', r.status === 200 && r.json.accepted >= 1, r.json);
  check('B product events accepted', (await call(tokB, 'POST', '/api/events', { events: [{ name: 'app_opened' }] })).json.accepted === 1);
  r = await call(tokC, 'POST', '/api/events/optout', { optOut: true });
  check('C switched analytics off (events-optout.json keeps its hash)', r.status === 200 && r.json.optOut === true, r.json);
  const progB = (await call(tokB, 'GET', '/api/progress')).json;
  const dataB = (await call(tokB, 'GET', '/api/me/data')).json;

  section('the data reaches the disk (activity.json is written every 30 s)');
  check('activity.json holds A (the N1 file)', await waitFor('activity.json', () => fileHas('activity.json', mobA) && fileHas('activity.json', mobB), 40000));
  check('raw events hold A\'s hash', await waitFor('events', () => search({ h: hashOf(mobA) }).hits.length > 0, 10000));
  check('usage.json holds A', await waitFor('usage', () => fileHas('usage.json', mobA), 10000));

  section('restart: every store now also has its .bak copy from the start');
  await stop(); await start();
  fs.copyFileSync(path.join(DATA, 'activity.json'), path.join(DATA, 'activity.json.bak'));         // a copy of the activity file made by hand or a tool
  const bakFiles = walk(DATA).filter((f) => f.endsWith('.bak')).map((f) => path.basename(f));
  info(`.bak copies: ${bakFiles.join(', ')}`);
  check('users.json.bak exists (the walk covers backups)', bakFiles.includes('users.json.bak'));

  const needles = (m, uid, u, n) => ({ [`mobile ${m}`]: m, [`uid ${uid}`]: uid, [`username ${u}`]: u, ...(n ? { [`name ${n}`]: n } : {}), [`event hash ${hashOf(m)}`]: hashOf(m) });
  const goneA = needles(mobA, uidA, userA, nameA); const goneC = needles(mobC, uidC, userC, nameC);
  let s = search(goneA);
  check('before delete: the folder search finds A (mobile, uid, username, name, hash)', ['mobile', 'uid', 'username', 'name', 'event hash'].every((k) => s.hits.some((h) => h.startsWith(k))), s.hits);
  info(`before delete A is in: ${[...new Set(s.hits.map((h) => h.split(' in ')[1]))].join(', ')}`);
  check('before delete: C\'s hash is in events-optout.json', search({ h: hashOf(mobC) }).hits.some((h) => h.includes('events-optout')));

  section('delete A and C');
  r = await call(tokA, 'POST', '/api/account/delete');
  check('A delete -> 200 ok', r.status === 200 && r.json.ok === true, r);
  r = await call(tokC, 'POST', '/api/account/delete');
  check('C delete -> 200 ok', r.status === 200 && r.json.ok === true, r);
  check('second delete of A -> 401 (idempotent, token dead)', (await call(tokA, 'POST', '/api/account/delete')).status === 401);
  check('A\'s old token -> 401 on /api/me', (await call(tokA, 'GET', '/api/me')).status === 401);
  check('A\'s old token -> 401 on /api/me/data', (await call(tokA, 'GET', '/api/me/data')).status === 401);

  section('search EVERY file in the data folder for A and C');
  s = search({ ...goneA, ...goneC });
  info(`${s.files} files searched`);
  check('right after delete: nothing of A or C anywhere', s.hits.length === 0, s.hits);
  info('waiting 35 s for the activity timer and other background writes');
  await sleep(35000);
  s = search({ ...goneA, ...goneC });
  check('35 s later: still nothing of A or C anywhere', s.hits.length === 0, s.hits);

  section('B is untouched');
  r = await call(tokB, 'GET', '/api/me/data');
  check('B saved data unchanged', r.status === 200 && JSON.stringify(r.json) === JSON.stringify(dataB) && r.json.data?.name === 'Bea', r.json);
  r = await call(tokB, 'GET', '/api/me');
  check('B profile unchanged', r.status === 200 && r.json.username === userB && r.json.uid === uidB, r.json);
  check('B progress unchanged', JSON.stringify((await call(tokB, 'GET', '/api/progress')).json) === JSON.stringify(progB));
  r = await call(tokB, 'GET', '/api/blocks');
  check('B\'s blocks: A and C are gone (they no longer exist)', r.status === 200 && Array.isArray(r.json.blocked) && r.json.blocked.length === 0, r.json);
  check('activity.json still holds B', fileHas('activity.json', mobB));
  check('B\'s events still on disk', search({ h: hashOf(mobB) }).hits.some((h) => h.includes('events')));
  r = await call('', 'GET', '/api/admin/stats?days=7', undefined, { 'X-Admin-Key': KEY });
  check('admin: 1 account left, A and C not in the people list or sign-ins', r.status === 200 && r.json.totals.accounts === 1 && r.json.people.length === 1 && r.json.recent.every((e) => e.mobile.endsWith(mobB.slice(-4))), r.json.totals);
  check('admin: today\'s numbers counted from what is left (1 sign-in, 1 user)', r.json.totals.signInsToday === 1 && r.json.totals.usedToday === 1, r.json.totals);
  r = await call('', 'GET', '/api/admin/growth?days=14', undefined, { 'X-Admin-Key': KEY });
  check('admin growth answers after the erase', r.status === 200 && Array.isArray(r.json.days));
  check('server log never printed a full number', ![mobA, mobB, mobC].some((m) => srv.out.includes(m)));
} catch (e) {
  check('test ran to the end', false, e.stack || e.message);
} finally {
  await stop();
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* temp folder */ }
}
console.log(`\n${passed} passed, ${failed} failed`);
if (fails.length) console.log(`FAILED:\n - ${fails.join('\n - ')}`);
process.exit(failed ? 1 : 0);

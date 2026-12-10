// Bolo v7 QA: FEAT-007 milestone M1, the age gate on the server (docs/features/FEAT-007-PLAN.md).
// Plain Node. Starts its OWN throwaway server on port 8875 (only that port) with a fresh temp DATA_DIR, its own AUTH_SECRET, NODE_ENV='',
// the stub tutor (BOLO_TEST_LLM=stub) and no SMS key (codes come back as devCode; nothing is ever texted). It stops what it started.
//   node qa/v7-age.mjs
//
// Covers: switch off (404s, /api/me keys unchanged, the old adult tick); switch on: bands and birthday borders (D3), bad dates, 409 on a
// second answer, a forged band / adult ignored, under-13 erase (token dies, the number is nowhere under DATA_DIR), a forced erase failure
// then a retry, the band survives a restart, switch off and on keeps the answers, admin counts (no number in them), admin reset asks again,
// AGE_REQUIRE_KNOWN=1 -> 403 AGE_REQUIRED, the guard (13-17 without consent: 403 CONSENT_REQUIRED on guarded routes, allowed elsewhere),
// the minor tutor line on /api/chat and /api/chat/stream, and the age in the data export.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8875;
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = `age-qa-${crypto.randomBytes(12).toString('hex')}`;
const KEY = 'age-qa-admin-key-0123456789';
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-age-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`); } return !!ok; };
const info = (s) => console.log(`INFO  ${s}`);
const section = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- server
let srv = null; let allOut = '';
async function start(extra = {}) {
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'], env: {
    ...process.env, PORT: String(PORT), DATA_DIR: DATA, TTS_CACHE_DIR: path.join(DATA, 'tts-cache'), AUTH_REQUIRED: 'true', AUTH_SECRET: SECRET, ADMIN_KEY: KEY,
    NODE_ENV: '', BOLO_TEST_LLM: 'stub', EVENTS_ENABLED: '1', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '',
    FAST2SMS_API_KEY: '', OTP_TEST_MOBILE: '', OTP_TEST_CODE: '', MOD_WEBHOOK_URL: '', MITHI_URL: 'http://127.0.0.1:9', MITHI_FALLBACK_URL: '', DB_MODE: 'json',
    AGE_GATE: '0', AGE_MIN_YEARS: '', AGE_ADULT_YEARS: '', AGE_REQUIRE_KNOWN: '0', BOLO_TEST_ERASE_FAIL: '', VOICE_STREAMING: '0', ...extra } });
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

async function call(token, method, url, body, headers = {}) {
  const h = { ...headers }; if (token) h.Authorization = `Bearer ${token}`; if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(BASE + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  const raw = await r.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* not json */ }
  return { status: r.status, json, raw };
}
const admin = (method, url, body) => call('', method, url, body, { 'X-Admin-Key': KEY });
async function signIn(mobile) {
  const s = await call('', 'POST', '/api/auth/otp/send', { mobile });
  if (!s.json.devCode) throw new Error(`no devCode (status ${s.status})`);
  const v = await call('', 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode });
  if (!v.json.token) throw new Error(`sign-in failed ${v.status}`);
  return v.json.token;
}
const age = (tok, year, month, extra = {}) => call(tok, 'POST', '/api/me/age', { year, month, ...extra });

// ---------------------------------------------------------------- dates (India month, D3)
const IST = new Date(Date.now() + 5.5 * 3600000);
const Y0 = IST.getUTCFullYear(); const M0 = IST.getUTCMonth() + 1;
/** The birth year and month `n` months before this India month. */
const monthsAgo = (n) => { const t = Y0 * 12 + (M0 - 1) - n; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; };

// ---------------------------------------------------------------- the folder search (as qa/v6-erase-all.mjs)
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) walk(f, out); else if (e.isFile()) out.push(f); }
  return out;
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function search(needles) {
  const hits = [];
  for (const f of walk(DATA)) {
    let text;
    try { text = fs.readFileSync(f).toString('latin1'); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }   // a .tmp of an atomic save can be renamed away between the listing and the read
    for (const [label, n] of Object.entries(needles)) {
      if (!n) continue;
      const re = /^\d+$/.test(n) ? new RegExp(`(?<!\\d)${esc(n)}(?!\\d)`) : new RegExp(esc(n), 'i');
      if (re.test(text)) hits.push(`${label} in ${path.relative(DATA, f)}`);
    }
  }
  return hits;
}

// ---------------------------------------------------------------- accounts (made-up numbers; nothing is ever texted)
const tail = String(Date.now()).slice(-6);
const mob = (p, s) => `${p}${tail}${s}`;
const M = { off: mob('99', '01'), a: mob('98', '12'), b: mob('97', '23'), c: mob('96', '34'), d: mob('95', '45'), e: mob('94', '56'), f: mob('93', '67'), u: mob('92', '78'), g: mob('91', '89'), h: mob('90', '90') };
const T = {};
const rnd = crypto.randomBytes(3).toString('hex').replace(/\d/g, 'q');
const ME_KEYS = ['adult', 'avatar', 'callReady', 'gender', 'interests', 'learnLang', 'level', 'needsUsername', 'plan', 'privacy', 'suspendedUntil', 'uid', 'username'].join(',');
const keysOf = (o) => Object.keys(o).sort().join(',');
const TENDIGIT = /(?<!\d)[6-9]\d{9}(?!\d)/;

try {
  info(`data folder ${DATA}; India month ${Y0}-${M0}`);

  // ================================================================ switch off
  section('switch off (AGE_GATE=0): nothing changes');
  await start({ AGE_GATE: '0' });
  T.off = await signIn(M.off);
  let r = await call(T.off, 'GET', '/api/me');
  check('off: GET /api/me answers the same keys as before (no age field)', r.status === 200 && keysOf(r.json) === ME_KEYS, keysOf(r.json));
  const offKeys = keysOf(r.json);
  r = await call(T.off, 'POST', '/api/me', { username: `Offa_${rnd}`, gender: 'female', adult: true });
  check('off: the old adult tick works (adult true, callReady true)', r.status === 200 && r.json.adult === true && r.json.callReady === true && !('age' in r.json), r.json);
  r = await call(T.off, 'POST', '/api/me', { adult: false });
  check('off: unticking works too', r.status === 200 && r.json.adult === false && r.json.callReady === false, r.json);
  check('off: POST /api/me keys unchanged', keysOf(r.json) === ME_KEYS, keysOf(r.json));
  r = await age(T.off, 1990, 5);
  check('off: POST /api/me/age -> 404 NOT_FOUND', r.status === 404 && r.json.error === 'NOT_FOUND', r);
  check('off: POST /api/me/age without sign-in -> 404', (await call('', 'POST', '/api/me/age', { year: 1990, month: 5 })).status === 404);
  check('off: GET /api/admin/age -> 404', (await admin('GET', '/api/admin/age')).status === 404);
  check('off: POST /api/admin/age/reset -> 404', (await admin('POST', '/api/admin/age/reset', { mobile: M.off })).status === 404);
  check('off: POST /api/me/consent/send -> 404', (await call(T.off, 'POST', '/api/me/consent/send', { parentMobile: M.a })).status === 404);
  r = await call(T.off, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'Hello' }] });
  check('off: /api/chat works as before, no minor line', r.status === 200 && typeof r.json.reply === 'string' && !r.json.reply.includes('[[minor]]'), r.json);

  // ================================================================ switch on
  section('switch on: bands and birthday borders');
  await restart({ AGE_GATE: '1' });
  for (const k of ['a', 'b', 'c', 'd', 'e', 'f', 'u', 'g']) T[k] = await signIn(M[k]);
  check('8 accounts signed in', Object.keys(T).length === 9);
  r = await call(T.u, 'GET', '/api/me');
  check('on: GET /api/me has age {needed:true, band:"", consent:"not_needed"} and only that one extra key', r.status === 200 && r.json.age?.needed === true && r.json.age.band === '' && r.json.age.consent === 'not_needed' && keysOf(r.json) === [...ME_KEYS.split(','), 'age'].sort().join(','), r.json);
  r = await call(T.off, 'GET', '/api/me');
  check('on: an old account is asked (needed) and its old adult tick no longer counts', r.json.age?.needed === true && r.json.adult === false && r.json.callReady === false, r.json);

  const a18 = monthsAgo(18 * 12 + 1); const b17 = monthsAgo(18 * 12); const c13 = monthsAgo(13 * 12 + 1); const d12 = monthsAgo(13 * 12);
  r = await age(T.a, a18.y, a18.m);
  check(`born ${a18.y}-${a18.m} (18 since the 1st of this month) -> 18+`, r.status === 200 && r.json.age?.band === '18+' && r.json.age.needed === false && r.json.age.consent === 'not_needed', r.json);
  r = await age(T.b, b17.y, b17.m);
  check(`born ${b17.y}-${b17.m} (18 only from next month, D3) -> 13-17, consent required`, r.status === 200 && r.json.age?.band === '13-17' && r.json.age.consent === 'required', r.json);
  r = await age(T.c, c13.y, c13.m);
  check(`born ${c13.y}-${c13.m} (13 since this month) -> 13-17`, r.status === 200 && r.json.age?.band === '13-17', r.json);

  section('bad dates and the 5 per hour limit');
  const fut = monthsAgo(-1);
  const bad = [['month 13', 2000, 13], ['month 0', 2000, 0], [`next month ${fut.y}-${fut.m}`, fut.y, fut.m], ['year as text', '2000', 5], ['year 1800', 1800, 5]];
  for (const [label, y, m] of bad) { r = await age(T.g, y, m); check(`bad date (${label}) -> 400 BAD_DATE`, r.status === 400 && r.json.error === 'BAD_DATE', r); }
  r = await age(T.g, 1990, 5);
  check('6th answer in an hour -> 429', r.status === 429, r);
  r = await call(T.g, 'GET', '/api/me');
  check('after bad dates the account is still unanswered', r.json.age?.needed === true, r.json.age);

  section('a second answer, forged band / adult');
  r = await age(T.e, 1990, 6);
  check('E answers 1990-06 -> 18+', r.status === 200 && r.json.age?.band === '18+', r.json);
  r = await age(T.e, 2015, 1);
  check('E answers again (younger) -> 409 ALREADY_SET, band unchanged', r.status === 409 && r.json.error === 'ALREADY_SET', r);
  check('E is still 18+', (await call(T.e, 'GET', '/api/me')).json.age?.band === '18+');
  const f15 = monthsAgo(15 * 12 + 2);
  r = await age(T.f, f15.y, f15.m, { band: '18+', adult: true, age: { band: '18+' } });
  check('a forged band in the body is ignored (15 years old -> 13-17)', r.status === 200 && r.json.age?.band === '13-17', r.json);
  r = await call(T.u, 'POST', '/api/me', { username: `Uvwx_${rnd}`, gender: 'male', adult: true });
  check('unanswered + forged adult:true -> adult false, callReady false', r.status === 200 && r.json.adult === false && r.json.callReady === false && r.json.age?.needed === true, r.json);
  r = await call(T.a, 'POST', '/api/me', { username: `Adam_${rnd}`, gender: 'female', adult: false });
  check('18+ sends adult:false -> the band wins (adult true, callReady true)', r.status === 200 && r.json.adult === true && r.json.callReady === true && r.json.age?.band === '18+', r.json);
  r = await call(T.a, 'GET', '/api/me');
  check('18+ GET /api/me: adult and callReady from the band', r.json.adult === true && r.json.callReady === true, r.json);

  section('guard: 13-17 without consent');
  const blocked = [['POST', '/api/chat', { messages: [] }], ['POST', '/api/chat/stream', {}], ['GET', '/api/chat/stream'], ['POST', '/api/stt', {}], ['POST', '/api/tts', { text: 'hi' }],
    ['POST', '/api/assess', {}], ['POST', '/api/analyze', {}], ['POST', '/api/explain', {}], ['POST', '/api/generate', {}], ['POST', '/api/plan/refresh', {}], ['POST', '/api/plan/done', { day: 1 }],
    ['POST', '/api/progress/start', {}], ['POST', '/api/progress/event', {}], ['PUT', '/api/me/data', { baseRev: 0, data: {} }], ['POST', '/api/me', { username: 'x' }],
    ['GET', '/api/blocks'], ['POST', '/api/blocks', { uid: 'x' }], ['POST', '/api/blocks/remove', { uid: 'x' }], ['POST', '/api/reports', {}], ['POST', '/api/calls/feedback', {}],
    ['GET', '/api/rtc/config'], ['GET', '/api/course/today'], ['POST', '/api/course/done', {}], ['POST', '/API/Chat/', { messages: [] }]];
  for (const [m, u, b] of blocked) { r = await call(T.b, m, u, b); check(`13-17 no consent: ${m} ${u} -> 403 CONSENT_REQUIRED`, r.status === 403 && r.json.error === 'CONSENT_REQUIRED', r); }
  const allowed = [['GET', '/api/me'], ['GET', '/api/auth/me'], ['GET', '/api/health'], ['POST', '/api/log', { kind: 'qa', message: 'age test' }], ['GET', '/api/events/optout'],
    ['POST', '/api/events/optout', { optOut: false }], ['GET', '/api/account/export'], ['GET', '/api/progress'], ['GET', '/api/plan'], ['GET', '/api/me/data'], ['GET', '/api/voices'],
    ['POST', '/api/me/age', { year: 1990, month: 1 }], ['POST', '/api/me/consent/send', { parentMobile: M.a }]];
  for (const [m, u, b] of allowed) { r = await call(T.b, m, u, b); check(`13-17 no consent: ${m} ${u} is not refused by the guard (${r.status})`, r.status !== 403 && r.status !== 401 && r.status < 500, r); }
  r = await call(T.b, 'GET', '/api/me');
  check('13-17: /api/me adult false, callReady false, consent required', r.json.adult === false && r.json.callReady === false && r.json.age?.consent === 'required', r.json);
  r = await call(T.u, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'Hi' }] });
  check('unanswered (AGE_REQUIRE_KNOWN off) may still use the tutor', r.status === 200 && !r.json.reply.includes('[[minor]]'), r.json);
  r = await call(T.a, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'Hi' }] });
  check('18+ tutor: no minor line', r.status === 200 && typeof r.json.reply === 'string' && !r.json.reply.includes('[[minor]]'), r.json);
  r = await call(T.a, 'GET', '/api/account/export');
  check('export (18+): age {band, birthYear, birthMonth, answeredAt, setBy}, no parentConsent', r.status === 200 && r.json.age?.band === '18+' && r.json.age.birthYear === a18.y && r.json.age.birthMonth === a18.m && typeof r.json.age.answeredAt === 'string' && r.json.age.setBy === 'self' && !('parentConsent' in r.json), r.json.age);
  r = await call(T.u, 'GET', '/api/account/export');
  check('export (unanswered): no age field', r.status === 200 && !('age' in r.json) && !('parentConsent' in r.json));

  section('under 13: refused and erased');
  r = await call(T.d, 'GET', '/api/me');
  const uidD = r.json.uid;
  check('D (12) made a profile first', typeof uidD === 'string' && uidD.length > 3);
  check('D\'s number is in the data folder before', search({ m: M.d }).length > 0);
  r = await age(T.d, d12.y, d12.m);
  check(`born ${d12.y}-${d12.m} (13 only from next month) -> { band: under13, erased: true }`, r.status === 200 && r.json.band === 'under13' && r.json.erased === true, r);
  check('D\'s token is dead (GET /api/me 401)', (await call(T.d, 'GET', '/api/me')).status === 401);
  check('D\'s token is dead (POST /api/me/age 401)', (await age(T.d, 1990, 1)).status === 401);
  let hits = search({ [`mobile ${M.d}`]: M.d, [`uid ${uidD}`]: uidD });
  check('nothing of D (number, uid) in any file under DATA_DIR', hits.length === 0, hits);

  section('admin');
  r = await admin('GET', '/api/admin/age');
  check('admin counts: 18+ 2, 13-17 3, unknown 3; consent given 0, pending 3', r.status === 200 && r.json.gate === true && r.json.counts?.['18+'] === 2 && r.json.counts['13-17'] === 3 && r.json.counts.unknown === 3 && r.json.consent?.given === 0 && r.json.consent.pending === 3, r.json);
  check('admin counts contain no 10-digit number', !TENDIGIT.test(r.raw), r.raw);
  check('admin counts without the key -> 401', (await call('', 'GET', '/api/admin/age')).status === 401);
  check('admin reset without the key -> 401', (await call('', 'POST', '/api/admin/age/reset', { mobile: M.e })).status === 401);
  check('admin reset, bad number -> 400', (await admin('POST', '/api/admin/age/reset', { mobile: '12345' })).status === 400);
  check('admin reset, unknown number -> 404', (await admin('POST', '/api/admin/age/reset', { mobile: mob('89', '99') })).status === 404);
  r = await admin('POST', '/api/admin/age/reset', { mobile: M.e });
  check('admin reset E -> ok', r.status === 200 && r.json.ok === true, r);
  r = await call(T.e, 'GET', '/api/me');
  check('after the reset E is asked again (needed, band "")', r.json.age?.needed === true && r.json.age.band === '', r.json.age);
  r = await age(T.e, 1985, 3);
  check('E answers again -> 200 18+', r.status === 200 && r.json.age?.band === '18+', r.json);
  const audit = fs.readFileSync(path.join(DATA, 'moderation-actions.jsonl'), 'utf8');
  check('audit log has the reset with the number masked', audit.includes('age_reset') && audit.includes(`${M.e.slice(0, 2)}xxxx${M.e.slice(-4)}`) && !audit.includes(M.e), audit);

  section('delete is allowed for 13-17 without consent');
  r = await call(T.c, 'POST', '/api/account/delete');
  check('C (13-17) deletes the account -> 200', r.status === 200 && r.json.ok === true, r);
  check('C\'s token is dead', (await call(T.c, 'GET', '/api/me')).status === 401);

  // ================================================================ forced erase failure, restart
  section('under 13 with a failing erase, then a retry (BOLO_TEST_ERASE_FAIL=progress)');
  await restart({ AGE_GATE: '1', BOLO_TEST_ERASE_FAIL: 'progress' });
  check('restart: A is still 18+ (the band survives a restart)', (await call(T.a, 'GET', '/api/me')).json.age?.band === '18+');
  check('restart: B is still 13-17', (await call(T.b, 'GET', '/api/me')).json.age?.band === '13-17');
  T.h = await signIn(M.h);
  r = await call(T.h, 'POST', '/api/progress/event', { id: `evh-${tail}`, kind: 'session', seconds: 60, words: 10 });
  info(`H progress: ${r.status}`);
  r = await age(T.h, Y0 - 9, 1);
  check('H (9) -> 500 SERVER (the erase failed)', r.status === 500 && r.json.error === 'SERVER', r);
  r = await call(T.h, 'GET', '/api/me');
  check('H is still signed in and stored as under13', r.status === 200 && r.json.age?.band === 'under13' && r.json.adult === false && r.json.callReady === false, r.json);
  r = await call(T.h, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'Hi' }] });
  check('H on a guarded route -> 403 AGE_BLOCKED', r.status === 403 && r.json.error === 'AGE_BLOCKED', r);
  r = await age(T.h, 1980, 1);
  check('H sends again (even with an adult date) -> the erase runs: { band: under13, erased: true }', r.status === 200 && r.json.band === 'under13' && r.json.erased === true, r);
  check('H\'s token is dead', (await call(T.h, 'GET', '/api/me')).status === 401);
  hits = search({ [`mobile ${M.h}`]: M.h });
  check('nothing of H in any file under DATA_DIR', hits.length === 0, hits);

  // ================================================================ switch off and on keeps the answers
  section('switch off, then on again: the answers are kept');
  await stop();
  const usersFile = path.join(DATA, 'users.json');
  const users = JSON.parse(fs.readFileSync(usersFile, 'utf8'));
  check('users.json keeps only year and month (no day) for A', users[M.a]?.age && keysOf(users[M.a].age) === 'at,band,by,m,y', users[M.a]?.age);
  // a parent's consent for B, written by hand (milestone M2 builds the real flow)
  users[M.b].consent = { parentMobileHash: crypto.createHmac('sha256', 'x').update('parent').digest('hex'), at: new Date().toISOString(), version: '2026-12-v2' };
  fs.writeFileSync(usersFile, JSON.stringify(users));
  await start({ AGE_GATE: '0' });
  r = await call(T.a, 'GET', '/api/me');
  check('off again: /api/me has no age and the same keys as before', r.status === 200 && keysOf(r.json) === offKeys && keysOf(r.json) === ME_KEYS, keysOf(r.json));
  check('off again: POST /api/me/age -> 404', (await age(T.a, 1990, 1)).status === 404);
  r = await call(T.b, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'Hi' }] });
  check('off again: B (13-17) is not guarded and gets no minor line', r.status === 200 && !r.json.reply.includes('[[minor]]'), r.json);

  await restart({ AGE_GATE: '1', AGE_REQUIRE_KNOWN: '1', VOICE_STREAMING: '1' });
  r = await call(T.a, 'GET', '/api/me');
  check('on again: A is still 18+', r.json.age?.band === '18+', r.json.age);
  r = await call(T.b, 'GET', '/api/me');
  check('on again: B is 13-17 with consent given', r.json.age?.band === '13-17' && r.json.age.consent === 'given' && typeof r.json.age.consentAt === 'string', r.json.age);

  section('13-17 with consent: the minor tutor line');
  r = await call(T.b, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'Hi' }] });
  check('B /api/chat -> 200 with the minor line in the prompt', r.status === 200 && r.json.reply.includes('[[minor]]'), r.json);
  r = await call(T.b, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'Hi' }], minor: false, age: { band: '18+' } });
  check('B cannot switch the minor line off from the body', r.status === 200 && r.json.reply.includes('[[minor]]'), r.json);
  r = await call(T.b, 'POST', '/api/chat/stream', { messages: [{ role: 'user', content: 'Hi' }] });
  check('B /api/chat/stream -> the minor line too', r.status === 200 && r.raw.includes('event: done') && r.raw.includes('[[minor]]'), r.raw.slice(0, 300));
  r = await call(T.a, 'POST', '/api/chat/stream', { messages: [{ role: 'user', content: 'Hi' }] });
  check('A (18+) /api/chat/stream -> no minor line', r.status === 200 && r.raw.includes('event: done') && !r.raw.includes('[[minor]]'), r.raw.slice(0, 300));
  r = await call(T.b, 'POST', '/api/me', { username: `Bree_${rnd}`, gender: 'female', adult: true });
  check('B (13-17) forged adult:true -> adult false, callReady false', r.status === 200 && r.json.adult === false && r.json.callReady === false, r.json);
  r = await call(T.b, 'GET', '/api/account/export');
  check('export (13-17): parentConsent {at, version, parentNumber: fingerprint note}, no parent number', r.status === 200 && r.json.parentConsent?.version === '2026-12-v2' && r.json.parentConsent.parentNumber === 'kept only as a one-way fingerprint' && !('parentMobileHash' in r.json.parentConsent) && r.json.age?.band === '13-17', r.json.parentConsent);

  section('AGE_REQUIRE_KNOWN=1');
  r = await call(T.u, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'Hi' }] });
  check('unanswered -> /api/chat 403 AGE_REQUIRED', r.status === 403 && r.json.error === 'AGE_REQUIRED', r);
  check('unanswered -> PUT /api/me/data 403 AGE_REQUIRED', (await call(T.u, 'PUT', '/api/me/data', { baseRev: 0, data: {} })).json.error === 'AGE_REQUIRED');
  check('unanswered -> GET /api/me still 200', (await call(T.u, 'GET', '/api/me')).status === 200);
  r = await call(T.a, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'Hi' }] });
  check('18+ -> /api/chat 200', r.status === 200, r);
  r = await age(T.u, 1999, 9);
  check('unanswered answers -> 18+, then the tutor works', r.status === 200 && r.json.age?.band === '18+' && (await call(T.u, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'Hi' }] })).status === 200, r.json);

  section('logs');
  check('the server log never printed a full number', !Object.values(M).some((m) => allOut.includes(m)), Object.values(M).filter((m) => allOut.includes(m)));
} catch (e) {
  check('test ran to the end', false, e.stack || e.message);
} finally {
  await stop();
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* temp folder */ }
}
console.log(`\n${passed} passed, ${failed} failed`);
if (fails.length) console.log(`FAILED:\n - ${fails.join('\n - ')}`);
process.exit(failed ? 1 : 0);

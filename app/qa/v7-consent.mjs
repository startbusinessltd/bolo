// Bolo v7 QA: FEAT-007 milestone M2, a parent's consent by OTP on the server (docs/features/FEAT-007-PLAN.md, section 3).
// Plain Node. Starts its OWN throwaway server on port 8876 (only that port) with a fresh temp DATA_DIR, its own AUTH_SECRET, NODE_ENV='',
// AGE_GATE=1, the stub tutor and no SMS key (codes come back as devCode; nothing is ever texted). It stops what it started.
//   node qa/v7-consent.mjs          (takes about 2 minutes: the 3-per-15-minutes check needs three codes 30 s apart)
//
// Covers: the guard before and after consent, allowed routes, NOT_NEEDED, BAD_NUMBER, SAME_NUMBER, the 30 s resend gap, 3 per 15 minutes,
// 5 per parent per day, CONSENT_TEXT_OLD, WRONG_CODE x5 then 429, EXPIRED (BOLO_TEST_CONSENT_TTL_MS), the demo number as the parent,
// the anonymous consent_sms event, account delete forgets the pending code and counters, PARENT_LIMIT at send and at verify
// (AGE_PARENT_MAX_CHILDREN=1), SMS failure (fake key + dead FAST2SMS_URL) -> 502 and nothing kept, the export, no parent number in any file,
// delete leaves no fingerprint, and the switch off -> 404.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8876;
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = `consent-qa-${crypto.randomBytes(12).toString('hex')}`;
const KEY = 'consent-qa-admin-key-0123456789';
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-consent-'));
const TTL = 3000;
const VERSION = '2026-12-v2';
const TEST_CODE = '246810';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`); } return !!ok; };
const info = (s) => console.log(`INFO  ${s}`);
const section = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- accounts and parents (made-up numbers; nothing is ever texted)
const tail = String(Date.now()).slice(-6);
const mob = (p, s) => `${p}${tail}${s}`;
const M = { a: mob('99', '01'), u: mob('98', '02'), b: mob('97', '03'), w: mob('96', '04'), e: mob('95', '05'), k: mob('94', '06'), t: mob('93', '07'), r: mob('92', '08'), s: mob('91', '09'),
  p1: mob('90', '11'), p2: mob('90', '12'), p3: mob('90', '13'), p4: mob('90', '14'), p5: mob('90', '15'), p6: mob('90', '16'), q: mob('89', '17'), v1: mob('88', '18'), v2: mob('87', '19') };
const X = { 1: mob('79', '21'), 2: mob('78', '22'), 3: mob('77', '23'), 4: mob('76', '24'), 5: mob('75', '25'), 6: mob('74', '26'), 7: mob('73', '27'), test: mob('72', '28') };
const T = {};

// ---------------------------------------------------------------- server
let srv = null; let allOut = '';
async function start(extra = {}) {
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'], env: {
    ...process.env, PORT: String(PORT), DATA_DIR: DATA, TTS_CACHE_DIR: path.join(DATA, 'tts-cache'), AUTH_REQUIRED: 'true', AUTH_SECRET: SECRET, ADMIN_KEY: KEY,
    NODE_ENV: '', BOLO_TEST_LLM: 'stub', EVENTS_ENABLED: '1', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '',
    FAST2SMS_API_KEY: '', FAST2SMS_URL: 'http://127.0.0.1:9/never', OTP_TEST_MOBILE: X.test, OTP_TEST_CODE: TEST_CODE, MOD_WEBHOOK_URL: '', MITHI_URL: 'http://127.0.0.1:9', MITHI_FALLBACK_URL: '',
    DB_MODE: 'json', AGE_GATE: '1', AGE_MIN_YEARS: '', AGE_ADULT_YEARS: '', AGE_REQUIRE_KNOWN: '0', AGE_CONSENT_VERSION: VERSION, AGE_PARENT_MAX_CHILDREN: '',
    BOLO_TEST_CONSENT_TTL_MS: String(TTL), BOLO_TEST_ERASE_FAIL: '', VOICE_STREAMING: '0', COURSE_AI: '', ...extra } });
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
async function signIn(mobile) {
  const s = await call('', 'POST', '/api/auth/otp/send', { mobile });
  if (!s.json.devCode) throw new Error(`no devCode for sign-in (status ${s.status} ${s.raw.slice(0, 100)})`);
  const v = await call('', 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode });
  if (!v.json.token) throw new Error(`sign-in failed ${v.status}`);
  return v.json.token;
}
const IST = new Date(Date.now() + 5.5 * 3600000);
const Y0 = IST.getUTCFullYear(); const M0 = IST.getUTCMonth() + 1;
const monthsAgo = (n) => { const t = Y0 * 12 + (M0 - 1) - n; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; };
const TEEN = monthsAgo(15 * 12 + 2);
/** A signed-in 13-17 account without consent. */
async function teen(mobile) {
  const tok = await signIn(mobile);
  const r = await call(tok, 'POST', '/api/me/age', { year: TEEN.y, month: TEEN.m });
  if (r.json.age?.band !== '13-17') throw new Error(`teen setup failed ${r.status} ${r.raw.slice(0, 100)}`);
  return tok;
}
const send = (tok, parentMobile) => call(tok, 'POST', '/api/me/consent/send', { parentMobile, declared: true, parentBirthYear: 1980 });   // DPDP v2: the parent's declaration and birth year
const verify = (tok, code, textVersion = VERSION) => call(tok, 'POST', '/api/me/consent/verify', { code, textVersion });
const wrong = (c) => String((Number(c) + 1) % 1000000).padStart(6, '0');

// ---------------------------------------------------------------- the folder search (as qa/v7-age.mjs)
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) walk(f, out); else if (e.isFile()) out.push(f); }
  return out;
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function search(needles) {
  const hits = [];
  for (const f of walk(DATA)) {
    const text = fs.readFileSync(f).toString('latin1');
    for (const [label, n] of Object.entries(needles)) {
      if (!n) continue;
      const re = /^\d+$/.test(n) ? new RegExp(`(?<!\\d)${esc(n)}(?!\\d)`) : new RegExp(esc(n), 'i');
      if (re.test(text)) hits.push(`${label} in ${path.relative(DATA, f)}`);
    }
  }
  return hits;
}
const readUsers = () => JSON.parse(fs.readFileSync(path.join(DATA, 'users.json'), 'utf8'));

const BLOCKED = [['POST', '/api/chat', { messages: [{ role: 'user', content: 'Hi' }] }], ['POST', '/api/chat/stream', { messages: [{ role: 'user', content: 'Hi' }] }],
  ['POST', '/api/stt', {}], ['POST', '/api/tts', { text: 'hi' }], ['POST', '/api/assess', {}], ['POST', '/api/analyze', {}], ['POST', '/api/explain', {}], ['POST', '/api/generate', {}],
  ['POST', '/api/plan/refresh', {}], ['POST', '/api/progress/event', {}], ['PUT', '/api/me/data', { baseRev: 0, data: {} }], ['POST', '/api/me', { gender: 'female' }],
  ['GET', '/api/blocks'], ['POST', '/api/reports', {}], ['POST', '/api/calls/feedback', {}], ['GET', '/api/rtc/config'], ['POST', '/api/course/lesson', {}]];
const ALLOWED = [['GET', '/api/me'], ['GET', '/api/auth/me'], ['GET', '/api/health'], ['GET', '/api/progress'], ['GET', '/api/me/data'], ['GET', '/api/events/optout']];

try {
  info(`data folder ${DATA}; India month ${Y0}-${M0}; code life ${TTL} ms`);

  // ================================================================ run 1: AGE_GATE=1, defaults
  section('setup');
  await start();
  T.k = await teen(M.k);
  const tK = Date.now();
  let r = await send(T.k, X[4]);
  check('K: first code -> 200 { ok, resendIn: 30, devCode }', r.status === 200 && r.json.ok === true && r.json.resendIn === 30 && /^\d{6}$/.test(r.json.devCode || ''), r);
  T.a = await signIn(M.a);
  r = await call(T.a, 'POST', '/api/me/age', { year: 1990, month: 4 });
  check('A is 18+', r.json.age?.band === '18+', r.json);
  T.u = await signIn(M.u);
  for (const k of ['b', 'w', 'e', 't', 'r', 's', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6']) T[k] = await teen(M[k]);
  const tR = Date.now();                                        // R signs in again later: the sign-in code has its own 30 s gap
  check('14 teen/adult accounts ready', Object.keys(T).length === 15);

  section('the guard before consent');
  for (const [m, u, b] of BLOCKED) { r = await call(T.b, m, u, b); check(`before: ${m} ${u} -> 403 CONSENT_REQUIRED`, r.status === 403 && r.json.error === 'CONSENT_REQUIRED', r); }
  for (const [m, u] of ALLOWED) { r = await call(T.b, m, u); check(`before: ${m} ${u} -> 200`, r.status === 200, r); }
  r = await call(T.b, 'GET', '/api/account/export');
  check('before: GET /api/account/export -> 200, no parentConsent yet', r.status === 200 && !('parentConsent' in r.json), r.json);
  r = await call(T.b, 'GET', '/api/me');
  check('before: /api/me age.consent = required', r.json.age?.consent === 'required', r.json.age);

  section('who may ask, and bad numbers');
  r = await send(T.a, X[1]);
  check('18+ -> send 409 NOT_NEEDED', r.status === 409 && r.json.error === 'NOT_NEEDED', r);
  r = await verify(T.a, '123456');
  check('18+ -> verify 409 NOT_NEEDED', r.status === 409 && r.json.error === 'NOT_NEEDED', r);
  r = await send(T.u, X[1]);
  check('no age answer -> send 409 NOT_NEEDED', r.status === 409 && r.json.error === 'NOT_NEEDED', r);
  check('not signed in -> send 401', (await send('', X[1])).status === 401);
  check('not signed in -> verify 401', (await verify('', '123456')).status === 401);
  for (const [label, n] of [['5 digits', '12345'], ['starts with 5', `5${tail}123`], ['letters', 'abcdefghij'], ['an array', [X[1]]], ['missing', undefined]]) {
    r = await send(T.b, n);
    check(`parent number ${label} -> 400 BAD_NUMBER`, r.status === 400 && r.json.error === 'BAD_NUMBER', r);
  }
  r = await send(T.b, M.b);
  check('parent number = the child\'s own -> 400 SAME_NUMBER', r.status === 400 && r.json.error === 'SAME_NUMBER', r);
  r = await send(T.b, `+91 ${M.b.slice(0, 5)} ${M.b.slice(5)}`);
  check('the child\'s own number written as +91 xxxxx xxxxx -> 400 SAME_NUMBER', r.status === 400 && r.json.error === 'SAME_NUMBER', r);
  r = await verify(T.b, '123456');
  check('verify with no code sent -> 400 EXPIRED', r.status === 400 && r.json.error === 'EXPIRED', r);

  section('B: send, resend gap, old text, then consent');
  r = await send(T.b, `+91${X[1]}`);
  check('B -> send to the parent (+91 form) 200 with devCode', r.status === 200 && /^\d{6}$/.test(r.json.devCode || ''), r);
  const codeB = r.json.devCode;
  r = await send(T.b, X[1]);
  check('B: a second code at once -> 429 TOO_MANY, retryIn about 30', r.status === 429 && r.json.error === 'TOO_MANY' && r.json.retryIn >= 25 && r.json.retryIn <= 30, r);
  r = await verify(T.b, codeB, '2025-01-old');
  check('B: right code with an old textVersion -> 409 CONSENT_TEXT_OLD', r.status === 409 && r.json.error === 'CONSENT_TEXT_OLD', r);
  r = await call(T.b, 'POST', '/api/me/consent/verify', { code: codeB });
  check('B: no textVersion -> 409 CONSENT_TEXT_OLD', r.status === 409 && r.json.error === 'CONSENT_TEXT_OLD', r);
  r = await verify(T.b, codeB);
  check('B: right code + current text -> 200 { age: consent given }', r.status === 200 && r.json.age?.band === '13-17' && r.json.age.consent === 'given' && typeof r.json.age.consentAt === 'string', r);
  r = await verify(T.b, codeB);
  check('B: the same code again -> 409 NOT_NEEDED', r.status === 409 && r.json.error === 'NOT_NEEDED', r);
  r = await send(T.b, X[2]);
  check('B: send after consent -> 409 NOT_NEEDED', r.status === 409 && r.json.error === 'NOT_NEEDED', r);

  section('the guard after consent');
  for (const [m, u, b] of BLOCKED) { r = await call(T.b, m, u, b); check(`after: ${m} ${u} is no longer CONSENT_REQUIRED (${r.status} ${r.json.error || ''})`, r.json.error !== 'CONSENT_REQUIRED' && r.status !== 401, r); }
  for (const [m, u] of ALLOWED) { r = await call(T.b, m, u); check(`after: ${m} ${u} -> 200`, r.status === 200, r); }
  r = await call(T.b, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'Hi' }] });
  check('after: /api/chat -> 200 with the minor tutor line', r.status === 200 && String(r.json.reply).includes('[[minor]]'), r.json);
  r = await call(T.b, 'GET', '/api/me');
  check('after: /api/me age.consent = given', r.json.age?.consent === 'given', r.json.age);

  section('stored consent and the export');
  const usersNow = readUsers();
  const cB = usersNow[M.b]?.consent;
  // consent v2 also keeps the proof: who said they are the parent, their birth year, and how it was checked
  check('users.json: B.consent = { parentMobileHash (64 hex), at, version, relation, parentBirthYear, method }', cB && /^[0-9a-f]{64}$/.test(cB.parentMobileHash) && typeof cB.at === 'string' && cB.version === VERSION && cB.relation === 'parent_or_guardian' && cB.parentBirthYear === 1980 && cB.method === 'otp+declaration' && Object.keys(cB).sort().join(',') === 'at,method,parentBirthYear,parentMobileHash,relation,version', cB);
  const hashB = cB?.parentMobileHash || 'none';
  r = await call(T.b, 'GET', '/api/account/export');
  check('export: parentConsent { at, version, parentNumber: fingerprint note }', r.status === 200 && r.json.parentConsent?.version === VERSION && r.json.parentConsent.parentNumber === 'kept only as a one-way fingerprint', r.json.parentConsent);
  check('export: no parent number and no fingerprint in it', !r.raw.includes(X[1]) && !r.raw.includes(hashB), r.raw.slice(0, 300));

  section('W: five wrong codes kill the code');
  r = await send(T.w, X[2]);
  const codeW = r.json.devCode;
  check('W -> code sent', r.status === 200 && !!codeW, r);
  for (let i = 1; i <= 5; i++) { r = await verify(T.w, wrong(codeW)); check(`W: wrong code #${i} -> 400 WRONG_CODE`, r.status === 400 && r.json.error === 'WRONG_CODE', r); }
  r = await verify(T.w, codeW);
  check('W: the right code after 5 wrong tries -> 429 TOO_MANY', r.status === 429 && r.json.error === 'TOO_MANY' && r.json.retryIn >= 1, r);
  check('W: still no consent', (await call(T.w, 'GET', '/api/me')).json.age?.consent === 'required');
  r = await verify(T.w, '12345');
  check('W: a short code on a dead code -> 429 (no more tries)', r.status === 429, r);
  for (let i = 0; i < 3; i++) await verify(T.w, codeW);
  r = await verify(T.w, codeW);
  check('W: 11th verify in 15 minutes -> 429 (10 per 15 min)', r.status === 429 && r.json.error === 'TOO_MANY' && r.json.retryIn > 60, r);

  section('E: the code expires');
  r = await send(T.e, X[3]);
  const codeE = r.json.devCode;
  check('E -> code sent', r.status === 200 && !!codeE, r);
  await sleep(TTL + 600);
  r = await verify(T.e, codeE);
  check(`E: right code after ${TTL} ms -> 400 EXPIRED`, r.status === 400 && r.json.error === 'EXPIRED', r);
  check('E: still no consent', (await call(T.e, 'GET', '/api/me')).json.age?.consent === 'required');

  section('the demo number as the parent (OTP_TEST_MOBILE / OTP_TEST_CODE)');
  r = await send(T.t, X.test);
  check('T -> send to the demo number: 200, no devCode (fixed code, nothing sent)', r.status === 200 && r.json.ok === true && !('devCode' in r.json), r);
  r = await verify(T.t, TEST_CODE);
  check('T: the fixed code -> consent given', r.status === 200 && r.json.age?.consent === 'given', r);

  section('5 codes per parent number per day');
  for (const k of ['p1', 'p2', 'p3', 'p4', 'p5']) { r = await send(T[k], X[5]); check(`${k.toUpperCase()} -> parent X5 code ${k.slice(1)} of 5: 200`, r.status === 200, r); }
  r = await send(T.p6, X[5]);
  check('P6 -> parent X5, 6th code today -> 429 TOO_MANY (long retryIn)', r.status === 429 && r.json.error === 'TOO_MANY' && r.json.retryIn > 3600, r);
  r = await send(T.p6, X[6]);
  check('P6 -> another parent still works', r.status === 200, r);

  section('account delete forgets the pending code and counters');
  r = await send(T.r, X[6]);
  const codeR = r.json.devCode;
  check('R -> code sent', r.status === 200 && !!codeR, r);
  r = await call(T.r, 'POST', '/api/account/delete');
  check('R deletes the account -> 200', r.status === 200 && r.json.ok === true, r);
  await sleep(Math.max(0, tR + 31000 - Date.now()));
  T.r = await teen(M.r);
  r = await verify(T.r, codeR);
  check('R signs up again (13-17): the old code -> 400 EXPIRED', r.status === 400 && r.json.error === 'EXPIRED', r);
  r = await send(T.r, X[7]);
  check('R: a new code at once -> 200 (the 30 s gap was forgotten)', r.status === 200, r);

  section('K: 3 codes per 15 minutes (codes 30 s apart)');
  await sleep(Math.max(0, tK + 31000 - Date.now()));
  r = await send(T.k, X[4]);
  check('K: 2nd code after 31 s -> 200', r.status === 200, r);
  await sleep(Math.max(0, tK + 62000 - Date.now()));
  r = await send(T.k, X[4]);
  check('K: 3rd code after 62 s -> 200', r.status === 200, r);
  const codeK = r.json.devCode;
  await sleep(Math.max(0, tK + 93000 - Date.now()));
  r = await send(T.k, X[4]);
  check('K: 4th code within 15 minutes -> 429 TOO_MANY, retryIn = the rest of the 15 minutes', r.status === 429 && r.json.error === 'TOO_MANY' && r.json.retryIn > 600 && r.json.retryIn <= 900, r);
  r = await verify(T.k, codeK);
  check('K: the 3rd code, 31 s later, has expired (3 s life in this test) -> 400 EXPIRED', r.status === 400 && r.json.error === 'EXPIRED', r);

  // ================================================================ run 2: one child per parent
  section('AGE_PARENT_MAX_CHILDREN=1');
  await restart({ AGE_PARENT_MAX_CHILDREN: '1' });
  check('restart: B still has consent', (await call(T.b, 'GET', '/api/me')).json.age?.consent === 'given');
  T.q = await teen(M.q);
  r = await send(T.q, X[1]);
  check('Q -> parent X1 (already consented for B) -> 409 PARENT_LIMIT', r.status === 409 && r.json.error === 'PARENT_LIMIT', r);
  r = await send(T.q, `0${X.test}`);
  check('Q -> the demo parent (consented for T, written with a 0) -> 409 PARENT_LIMIT', r.status === 409 && r.json.error === 'PARENT_LIMIT', r);
  T.v1 = await teen(M.v1); T.v2 = await teen(M.v2);
  const s1 = await send(T.v1, X[7]); const s2 = await send(T.v2, X[7]);
  check('V1 and V2 both get a code for the new parent X7', s1.status === 200 && s2.status === 200, [s1, s2]);
  r = await verify(T.v1, s1.json.devCode);
  check('V1 verifies -> consent given', r.status === 200 && r.json.age?.consent === 'given', r);
  r = await verify(T.v2, s2.json.devCode);
  check('V2 verifies afterwards -> 409 PARENT_LIMIT (checked again at verify)', r.status === 409 && r.json.error === 'PARENT_LIMIT', r);
  check('V2: still no consent', (await call(T.v2, 'GET', '/api/me')).json.age?.consent === 'required');

  section('account delete leaves no fingerprint');
  r = await call(T.b, 'POST', '/api/account/delete');
  check('B deletes the account -> 200', r.status === 200 && r.json.ok === true, r);
  let hits = search({ [`child ${M.b}`]: M.b, 'parent fingerprint': hashB });
  check('nothing of B (number, parent fingerprint) in any file under DATA_DIR', hits.length === 0, hits);

  // ================================================================ run 3: SMS fails
  section('SMS failure (fake FAST2SMS key, dead FAST2SMS_URL)');
  await restart({ FAST2SMS_API_KEY: 'qa-fake-key-not-real', FAST2SMS_URL: 'http://127.0.0.1:9/dead' });
  r = await send(T.s, X[2]);
  check('S -> send -> 502 SMS_FAILED', r.status === 502 && r.json.error === 'SMS_FAILED', r);
  r = await send(T.s, X[2]);
  check('S -> send again at once -> 502 again (not 429: the failed send was not counted)', r.status === 502 && r.json.error === 'SMS_FAILED', r);
  r = await verify(T.s, '123456');
  check('S -> verify -> 400 EXPIRED (no code was kept)', r.status === 400 && r.json.error === 'EXPIRED', r);
  check('S: still no consent', (await call(T.s, 'GET', '/api/me')).json.age?.consent === 'required');

  // ================================================================ run 4: switch off
  section('switch off (AGE_GATE=0)');
  await restart({ AGE_GATE: '0' });
  r = await send(T.s, X[2]);
  check('off: send (signed in) -> 404 NOT_FOUND', r.status === 404 && r.json.error === 'NOT_FOUND', r);
  r = await verify(T.s, '123456');
  check('off: verify (signed in) -> 404 NOT_FOUND', r.status === 404 && r.json.error === 'NOT_FOUND', r);
  check('off: send (not signed in) -> 404', (await send('', X[2])).status === 404);
  check('off: verify (not signed in) -> 404', (await verify('', '123456')).status === 404);
  await stop();

  section('no parent number anywhere');
  hits = search(Object.fromEntries(Object.entries(X).map(([k, v]) => [`parent ${k}`, v])));
  check('no parent number in any file under DATA_DIR', hits.length === 0, hits);
  const users = readUsers();
  const withConsent = Object.values(users).filter((u) => u.consent).length;
  check('users.json: consent kept for T, V1 (B is deleted)', withConsent === 2 && !!users[M.t]?.consent && !!users[M.v1]?.consent && !users[M.b], withConsent);
  const logged = [...Object.values(X), ...Object.values(M)].filter((m) => allOut.includes(m));
  check('the server log never printed a full number (child or parent)', logged.length === 0, logged);

  section('the anonymous consent_sms event');
  const evDir = path.join(DATA, 'events');
  const lines = fs.existsSync(evDir) ? fs.readdirSync(evDir).filter((f) => f.endsWith('.jsonl')).flatMap((f) => fs.readFileSync(path.join(evDir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))) : [];
  const sms = lines.filter((e) => e.name === 'consent_sms');
  const specHas = fs.readFileSync(path.join(APP, 'server', 'events.js'), 'utf8').includes('consent_sms');
  if (!specHas) info(`SKIP  consent_sms events: server/events.js SPEC has no consent_sms entry yet (track() rejects it); ${sms.length} written`);
  else {
    // codes that were really sent: K x3, B, W, E, T, P1-P5, P6 (X6), R (old + new), V1, V2 = 17
    check('one consent_sms event per code sent (17)', sms.length === 17, sms.length);
    check('consent_sms events are anonymous (no uidHash, props only { ok: true })', sms.length > 0 && sms.every((e) => e.uidHash === '' && JSON.stringify(e.props) === '{"ok":true}'), sms.slice(0, 2));
  }
} catch (e) {
  check('test ran to the end', false, e.stack || e.message);
} finally {
  await stop();
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* temp folder */ }
}
console.log(`\n${passed} passed, ${failed} failed`);
if (fails.length) console.log(`FAILED:\n - ${fails.join('\n - ')}`);
process.exit(failed ? 1 : 0);

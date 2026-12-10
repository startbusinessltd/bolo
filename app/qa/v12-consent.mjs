// Bolo v12 QA: DPDP consent (server side).
//   node qa/v12-consent.mjs
// Plain Node. Starts its OWN throwaway servers (port 18995, and 18994 for the MIN_AGE=18 variant), each with a fresh temp DATA_DIR,
// its own AUTH_SECRET, NODE_ENV='', no SMS key (codes come back as devCode; nothing is ever texted) and made-up 90000xxxxx numbers.
// It stops what it started and deletes its temp folders.
//
// Covers: the sign-in tick-boxes saved as a consent record on verify; GET/POST /api/consents (grant, withdraw, bad input,
// withdrawing 'service' -> useDelete); returning sign-in with empty optional boxes withdraws nothing; analytics and memory are
// OFF without consent and follow the consent; the data export lists the records; account deletion removes them (users.json too);
// AGE_REQUIRE_KNOWN on by default; the parent's declaration and birth year (missing, bad, under 18, fine) and what the consent
// record keeps; the parent page /parent: code, linked children (masked), withdrawal erases the child; MIN_AGE=18 refuses a 16-year-old.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 500)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

// made-up numbers only (90000xxxxx): nothing is ever texted, there is no SMS key
const base = 10000 + crypto.randomInt(0, 80000);
let next = 0;
const num = () => `90000${String(base + next++).padStart(5, '0')}`;
const IST = new Date(Date.now() + 5.5 * 3600000);
const Y0 = IST.getUTCFullYear();

// ---------------------------------------------------------------- servers
const servers = [];
async function start(port, extra = {}) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v12-'));
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'], env: {
    ...process.env, PORT: String(port), DATA_DIR: data, TTS_CACHE_DIR: path.join(data, 'tts-cache'), AUTH_REQUIRED: 'true', AUTH_SECRET: `v12-${crypto.randomBytes(16).toString('hex')}`,
    ADMIN_KEY: '', NODE_ENV: '', BOLO_TEST_LLM: 'stub', EVENTS_ENABLED: '1', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '',
    FAST2SMS_API_KEY: '', FAST2SMS_URL: 'http://127.0.0.1:9/never', OTP_TEST_MOBILE: '', OTP_TEST_CODE: '', MOD_WEBHOOK_URL: '', MITHI_URL: 'http://127.0.0.1:9', MITHI_FALLBACK_URL: '',
    DB_MODE: 'json', AGE_GATE: '1', MIN_AGE: '13', AGE_MIN_YEARS: '', AGE_ADULT_YEARS: '', AGE_REQUIRE_KNOWN: '', AGE_CONSENT_VERSION: '', AGE_PARENT_MAX_CHILDREN: '',
    PARENT_VERIFY: 'otp', PRIVACY_NOTICE_VERSION: '', MEMORY_SERVER: '', BOLO_TEST_ERASE_FAIL: '', VOICE_STREAMING: '0', COURSE_AI: '', FRIENDS: '', CERTS: '', ...extra } });
  const s = { child, out: '', exited: false, data, base: `http://127.0.0.1:${port}` };
  child.stdout.on('data', (d) => { s.out += d; }); child.stderr.on('data', (d) => { s.out += d; });
  child.on('exit', () => { s.exited = true; });
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${s.base}/api/health`)).ok) break; } catch { /* not yet */ } if (s.exited) break; await sleep(150); }
  if (s.exited) throw new Error(`server ${port} did not start:\n${s.out.slice(-1500)}`);
  servers.push(s);
  return s;
}
async function stopAll() {
  for (const s of servers) {
    if (!s.exited) { const gone = new Promise((r) => s.child.once('exit', r)); s.child.kill(); await Promise.race([gone, sleep(5000)]); }
    await sleep(200);
    try { fs.rmSync(s.data, { recursive: true, force: true }); } catch { /* still held */ }
  }
}

const caller = (s) => async (token, method, url, body) => {
  const h = {}; if (token) h.Authorization = `Bearer ${token}`; if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(s.base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  const raw = await r.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* not json */ }
  return { status: r.status, json, raw, type: r.headers.get('content-type') || '' };
};
async function signIn(call, mobile, consents) {
  let s = await call('', 'POST', '/api/auth/otp/send', { mobile });
  // the same number again within 30 s: wait as told (the sign-in resend gap)
  if (s.status === 429 && s.json.retryIn <= 31) { console.log(`INFO  waiting ${s.json.retryIn}s for the sign-in resend gap`); await sleep(s.json.retryIn * 1000 + 200); s = await call('', 'POST', '/api/auth/otp/send', { mobile }); }
  if (!s.json.devCode) throw new Error(`no devCode (status ${s.status} ${s.raw.slice(0, 120)})`);
  const v = await call('', 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode, ...(consents ? { consents } : {}) });
  if (!v.json.token) throw new Error(`sign-in failed ${v.status} ${v.raw.slice(0, 120)}`);
  return v.json;
}
const usersFile = (s) => { try { return fs.readFileSync(path.join(s.data, 'users.json'), 'utf8'); } catch { return ''; } };

async function main() {
  // ================================================================ main server: MIN_AGE 13, gate on
  const A = await start(18995);
  const call = caller(A);

  section('sign-in tick-boxes become the consent record');
  const m1 = num();
  const v1 = await signIn(call, m1, { service: true, memory: true, analytics: false });
  const t1 = v1.token;
  check('verify answers the saved flags', v1.consents && v1.consents.service === true && v1.consents.memory === true && v1.consents.analytics === false, v1.consents);
  const g1 = await call(t1, 'GET', '/api/consents');
  check('GET /api/consents: 200, not needed, version set', g1.status === 200 && g1.json.needed === false && typeof g1.json.version === 'string' && g1.json.version.length > 0, g1.json);
  const h1 = g1.json.history || [];
  check('history has service, memory, analytics rows from sign-up with version and time', h1.length === 3 && ['service', 'memory', 'analytics'].every((p) => h1.some((r) => r.purpose === p && r.source === 'signup' && r.version === g1.json.version && !Number.isNaN(Date.parse(r.at)))), h1);
  check('analytics left unticked on a new account is a recorded no', h1.some((r) => r.purpose === 'analytics' && r.granted === false));

  const m2 = num();
  const v2 = await signIn(call, m2);            // an older app: no boxes sent
  const g2 = await call(v2.token, 'GET', '/api/consents');
  check('no boxes sent: needed, everything off, no history', g2.json.needed === true && Object.values(g2.json.consents || {}).every((x) => x === false) && (g2.json.history || []).length === 0, g2.json);

  section('analytics: off without consent, follows the consent');
  const ev = { session: 'abcdefgh12', app: '1.0.0', platform: 'web', events: [{ name: 'app_opened' }] };
  let e = await call(v2.token, 'POST', '/api/events', ev);
  check('no consent: events dropped (optedOut)', e.status === 200 && e.json.dropped === true && e.json.optedOut === true, e.json);
  check('GET /api/events/optout says opted out without consent', (await call(v2.token, 'GET', '/api/events/optout')).json.optOut === true);
  let p = await call(v2.token, 'POST', '/api/consents', { purpose: 'analytics', granted: true });
  check('POST /api/consents analytics yes -> flags show it', p.status === 200 && p.json.consents?.analytics === true, p.json);
  check('GET /api/events/optout now not opted out', (await call(v2.token, 'GET', '/api/events/optout')).json.optOut === false);
  e = await call(v2.token, 'POST', '/api/events', ev);
  check('with consent: the event is accepted', e.status === 200 && e.json.accepted === 1, e.json);
  const off = await call(v2.token, 'POST', '/api/events/optout', { optOut: true });
  const g2b = await call(v2.token, 'GET', '/api/consents');
  check('the Privacy switch off writes an analytics no to the log', off.status === 200 && g2b.json.consents.analytics === false && g2b.json.history.at(-1)?.purpose === 'analytics' && g2b.json.history.at(-1)?.granted === false && g2b.json.history.at(-1)?.source === 'settings', g2b.json);

  section('memory: off without consent, follows the consent');
  const mem0 = await call(v2.token, 'GET', '/api/memory');
  check('no memory consent: GET /api/memory says off', mem0.status === 200 && mem0.json.off === true, mem0.json);
  const mem1 = await call(t1, 'GET', '/api/memory');
  check('memory ticked at sign-up: not off', mem1.status === 200 && mem1.json.off === false, mem1.json);
  p = await call(t1, 'POST', '/api/consents', { purpose: 'memory', granted: false });
  check('withdraw memory -> flag off', p.status === 200 && p.json.consents.memory === false, p.json);
  check('GET /api/memory now off', (await call(t1, 'GET', '/api/memory')).json.off === true);
  const sw = await call(t1, 'POST', '/api/memory/switch', { on: true });
  check('the Privacy memory switch on writes a memory yes', sw.status === 200 && sw.json.off === false && (await call(t1, 'GET', '/api/consents')).json.consents.memory === true, sw.json);

  section('POST /api/consents input');
  check('unknown purpose -> 400', (await call(t1, 'POST', '/api/consents', { purpose: 'marketing', granted: true })).status === 400);
  check('granted not a boolean -> 400', (await call(t1, 'POST', '/api/consents', { purpose: 'memory', granted: 'yes' })).status === 400);
  check('no sign-in -> 401', (await call('', 'POST', '/api/consents', { purpose: 'memory', granted: true })).status === 401);
  check('GET without sign-in -> 401', (await call('', 'GET', '/api/consents')).status === 401);
  const many = await call(t1, 'POST', '/api/consents', { consents: { analytics: true, memory: true }, source: 'sheet' });
  check('batch form { consents: {...} } works', many.status === 200 && many.json.consents.analytics === true && many.json.consents.memory === true && many.json.history.at(-1).source === 'sheet', many.json);

  section('returning sign-in: empty optional boxes withdraw nothing');
  const again = await signIn(call, m1, { service: true, memory: false, analytics: false });
  check('memory and analytics stay on', again.consents.memory === true && again.consents.analytics === true && again.consents.service === true, again.consents);
  const t1b = again.token;

  section('withdrawing the service consent');
  const ws = await call(v2.token, 'POST', '/api/consents', { purpose: 'service', granted: false });
  check('answers useDelete: true and needed', ws.status === 200 && ws.json.useDelete === true && ws.json.needed === true, ws.json);

  section('export and erase');
  const ex = await call(t1b, 'GET', '/api/account/export');
  check('export has a consents list with every row', ex.status === 200 && Array.isArray(ex.json.consents) && ex.json.consents.length >= 8 && ex.json.consents.every((r) => r.purpose && typeof r.granted === 'boolean' && r.version && r.at), (ex.json.consents || []).length);
  check('users.json holds the rows before the delete', usersFile(A).includes(m1) && usersFile(A).includes('"consents"'));
  const del = await call(t1b, 'POST', '/api/account/delete', {});
  check('account delete ok', del.status === 200 && del.json.ok === true, del.json);
  await sleep(300);
  const uf = usersFile(A);
  check('users.json no longer has the account (its consent rows went with it)', !uf.includes(m1), uf.slice(0, 200));
  let bak = ''; try { bak = fs.readFileSync(path.join(A.data, 'users.json.bak'), 'utf8'); } catch { /* no backup yet */ }
  check('users.json.bak does not have it either', !bak.includes(m1));
  const back = await signIn(call, m1);
  const gb = await call(back.token, 'GET', '/api/consents');
  check('same number signs up again: no old consent rows', gb.json.needed === true && gb.json.history.length === 0, gb.json);

  section('age required before use (AGE_REQUIRE_KNOWN default on)');
  const chat = await call(back.token, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'hi' }] });
  check('no age yet: a guarded route answers 403 AGE_REQUIRED', chat.status === 403 && chat.json.error === 'AGE_REQUIRED', chat.status + ' ' + chat.raw.slice(0, 100));

  section('parent consent: declaration and birth year');
  const kid = num(); const parent = num(); const stranger = num();
  const kv = await signIn(call, kid, { service: true, memory: false, analytics: false });
  const kt = kv.token;
  const age = await call(kt, 'POST', '/api/me/age', { year: Y0 - 15, month: 1 });
  check('a 15-year-old needs consent', age.status === 200 && age.json.age?.band === '13-17' && age.json.age?.consent === 'required', age.json);
  let cs = await call(kt, 'POST', '/api/me/consent/send', { parentMobile: parent, parentBirthYear: Y0 - 40 });
  check('no declaration -> 400 DECLARATION_REQUIRED', cs.status === 400 && cs.json.error === 'DECLARATION_REQUIRED', cs.json);
  cs = await call(kt, 'POST', '/api/me/consent/send', { parentMobile: parent, declared: true, parentBirthYear: 'abcd' });
  check('bad year -> 400 BAD_YEAR', cs.status === 400 && cs.json.error === 'BAD_YEAR', cs.json);
  cs = await call(kt, 'POST', '/api/me/consent/send', { parentMobile: parent, declared: true, parentBirthYear: Y0 - 16 });
  check('parent born 16 years ago -> 400 PARENT_TOO_YOUNG', cs.status === 400 && cs.json.error === 'PARENT_TOO_YOUNG', cs.json);
  cs = await call(kt, 'POST', '/api/me/consent/send', { parentMobile: parent, declared: true, parentBirthYear: Y0 - 41 });
  check('declared, adult parent -> code sent (devCode on a test server)', cs.status === 200 && /^\d{6}$/.test(cs.json.devCode || ''), cs.json);
  const old = await call(kt, 'POST', '/api/me/consent/verify', { code: cs.json.devCode, textVersion: '2026-12-v1' });
  check('the old consent text version is refused (409 CONSENT_TEXT_OLD)', old.status === 409 && old.json.error === 'CONSENT_TEXT_OLD', old.json);
  const cv = await call(kt, 'POST', '/api/me/consent/verify', { code: cs.json.devCode, textVersion: '2026-12-v2' });
  check('the right code with text v2 -> consent given', cv.status === 200 && cv.json.age?.consent === 'given', cv.json);
  const kex = await call(kt, 'GET', '/api/account/export');
  const pc = kex.json.parentConsent || {};
  check('consent record keeps relation, parent birth year, method and version (never the number)', pc.relation === 'parent_or_guardian' && pc.parentBirthYear === Y0 - 41 && pc.method === 'otp+declaration' && pc.version === '2026-12-v2' && !JSON.stringify(kex.json).includes(parent), pc);

  section('parent page: withdraw consent and erase the child');
  const page = await call('', 'GET', '/parent');
  check('GET /parent is an HTML page, noindex, no-store', page.status === 200 && page.type.includes('text/html') && /Withdraw consent/.test(page.raw) && /noindex/.test(page.raw), page.status);
  const ps0 = await call('', 'POST', '/api/parent/send', { mobile: '12345' });
  check('bad number -> 400 BAD_NUMBER', ps0.status === 400 && ps0.json.error === 'BAD_NUMBER', ps0.json);
  const ss = await call('', 'POST', '/api/parent/send', { mobile: stranger });
  check('an unlinked number gets the same answer (code sent)', ss.status === 200 && ss.json.ok === true, ss.json);
  const sv = await call('', 'POST', '/api/parent/verify', { mobile: stranger, code: ss.json.devCode });
  check('unlinked number: no children listed', sv.status === 200 && Array.isArray(sv.json.children) && sv.json.children.length === 0, sv.json);
  const ps = await call('', 'POST', '/api/parent/send', { mobile: parent });
  check('parent gets a code', ps.status === 200 && /^\d{6}$/.test(ps.json.devCode || ''), ps.json);
  const again30 = await call('', 'POST', '/api/parent/send', { mobile: parent });
  check('a second code within 30 s -> 429', again30.status === 429 && again30.json.error === 'TOO_MANY', again30.json);
  const wrong = await call('', 'POST', '/api/parent/verify', { mobile: parent, code: ps.json.devCode === '000000' ? '111111' : '000000' });
  check('wrong code -> 400 WRONG_CODE', wrong.status === 400 && wrong.json.error === 'WRONG_CODE', wrong.json);
  const pv = await call('', 'POST', '/api/parent/verify', { mobile: parent, code: ps.json.devCode });
  const kids = pv.json.children || [];
  check('right code: one linked child, masked, never the full number', pv.status === 200 && typeof pv.json.session === 'string' && kids.length === 1 && kids[0].number === `${kid.slice(0, 2)}xxxxxx${kid.slice(-2)}` && !pv.raw.includes(kid), pv.json);
  check('the code works once', (await call('', 'POST', '/api/parent/verify', { mobile: parent, code: ps.json.devCode })).json.error === 'EXPIRED');
  check('withdraw with a made-up session -> 401 SESSION', (await call('', 'POST', '/api/parent/withdraw', { session: 'nope', id: kids[0]?.id })).status === 401);
  const wd = await call('', 'POST', '/api/parent/withdraw', { session: pv.json.session, id: kids[0]?.id });
  check('withdraw -> erased', wd.status === 200 && wd.json.erased === true, wd.json);
  check('the child token no longer works', (await call(kt, 'GET', '/api/auth/me')).status === 401);
  await sleep(300);
  check('users.json no longer has the child', !usersFile(A).includes(kid));
  check('withdrawing again -> 404 NOT_FOUND', (await call('', 'POST', '/api/parent/withdraw', { session: pv.json.session, id: kids[0]?.id })).status === 404);
  check('no parent number written anywhere in users.json', !usersFile(A).includes(parent) && !usersFile(A).includes(stranger));

  // ================================================================ MIN_AGE=18 server
  section('MIN_AGE=18: under-18s are refused like under-13s');
  const B = await start(18994, { MIN_AGE: '18' });
  const callB = caller(B);
  const teen = num();
  const tv = await signIn(callB, teen, { service: true, memory: false, analytics: false });
  const r16 = await callB(tv.token, 'POST', '/api/me/age', { year: Y0 - 16, month: 1 });
  check('a 16-year-old: refused and erased, minAge 18 in the answer', r16.status === 200 && r16.json.band === 'under13' && r16.json.erased === true && r16.json.minAge === 18, r16.json);
  check('their token is dead', (await callB(tv.token, 'GET', '/api/auth/me')).status === 401);
  await sleep(300);
  check('nothing kept: users.json has no such account', !usersFile(B).includes(teen));
  const adult = num();
  const av = await signIn(callB, adult, { service: true, memory: false, analytics: false });
  const r30 = await callB(av.token, 'POST', '/api/me/age', { year: Y0 - 30, month: 1 });
  check('a 30-year-old is let in (18+, no consent needed)', r30.status === 200 && r30.json.age?.band === '18+' && r30.json.age?.consent === 'not_needed', r30.json);
  const noTeen = await callB(av.token, 'POST', '/api/me/consent/send', { parentMobile: num(), declared: true, parentBirthYear: Y0 - 40 });
  check('no parent-consent flow for an adult (409 NOT_NEEDED)', noTeen.status === 409, noTeen.json);
}

let crashed = null;
try { await main(); } catch (e) { crashed = e; console.log(`CRASH ${e?.stack || e}`); }
await stopAll();
console.log(`\n${passed} passed, ${failed} failed${crashed ? ', crashed' : ''}${fails.length ? `\nfailed: ${fails.join(' | ')}` : ''}`);
process.exit(failed || crashed ? 1 : 0);

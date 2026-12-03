// Bolo v6 QA: moderation tools (escalating suspensions, under-age fast track, review queue, admin actions, alerts, ban-evasion record).
// Plain Node, fetch only (the `ws` package that the server already uses carries the real match / call sockets).
//
// Start your own API first (own data folder, never the real one), with a webhook listener port the test will open:
//   PORT=8899 DATA_DIR=<fresh folder> ADMIN_KEY=test-admin-key MOD_WEBHOOK_URL=http://127.0.0.1:8898/hook PUBLIC_URL=http://pub.test node server/index.js
// Then:   DATA_DIR=<the same folder> node qa/v6-moderation.mjs
//   BOLO_URL (default http://127.0.0.1:8899)   ADMIN_KEY (default test-admin-key)   DATA_DIR (the server's folder: enables the audit-log / file checks)
//   QA_WEBHOOK_PORT (default 8898)   QA_EXPECT_ALERTS=1 makes a missing alert a failure (otherwise the alert checks are skipped when none arrives)
// The script also starts two small throwaway servers of its own (ports 8897 and 8896) for the "no ADMIN_KEY" and the seeded-data checks.
//
// What is real here: sign-in (dev OTP), profiles, real WebSocket matches that become calls, real POST /api/reports, the admin routes.
// What is simulated: nothing, except that "7 days" and "24 hours" are checked from the suspendedUntil the server reports (the clock is not moved).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import WebSocket from 'ws';

const BASE = (process.env.BOLO_URL || 'http://127.0.0.1:8899').replace(/\/$/, '');
const KEY = process.env.ADMIN_KEY || 'test-admin-key';
const DATA = process.env.DATA_DIR || '';
const HOOK_PORT = Number(process.env.QA_WEBHOOK_PORT || 8898);
const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`); } return !!ok; };
const info = (s) => console.log(`INFO  ${s}`);
const section = (s) => console.log(`\n== ${s}`);

async function call(base, token, method, url, body, headers = {}) {
  const h = { ...headers }; if (token) h.Authorization = `Bearer ${token}`; if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const raw = await r.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* not json */ }
  return { status: r.status, json, raw, headers: r.headers };
}
const api = (token, method, url, body) => call(BASE, token, method, url, body);
const adm = (method, url, body, key = KEY) => call(BASE, '', method, url, body, key === null ? {} : { 'X-Admin-Key': key });

async function signIn(mobile) {
  let s;
  for (let i = 0; i < 3; i++) { s = await api('', 'POST', '/api/auth/otp/send', { mobile }); if (s.status !== 429) break; await sleep(((s.json.retryIn || 30) + 1) * 1000); }
  if (!s.json.devCode) throw new Error(`no devCode for ${mobile} (status ${s.status}); is the API in dev mode?`);
  const v = await api('', 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode });
  if (!v.json.token) throw new Error(`sign-in failed ${v.status}`);
  return v.json.token;
}

const run = Date.now() % 1000000;
let seq = 0;
const mk = () => String(9000000000 + (run * 37 + seq++ * 101) % 999999999).replace(/^(\d)/, '9');
const rnd = () => Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 4).padEnd(4, 'q');
async function account(tag) {
  const mobile = mk();
  const token = await signIn(mobile);
  const username = `Qa${tag}${rnd()}`;
  const m = await api(token, 'POST', '/api/me', { username, gender: 'male', adult: true, avatar: 'a1', level: 'B1', learnLang: 'en' });
  if (m.status !== 200) throw new Error(`profile ${tag}: ${m.status} ${m.raw}`);
  return { tag, mobile, token, username, uid: m.json.uid };
}

class Sock {
  constructor(user) {
    this.frames = []; this.closed = false;
    this.ws = new WebSocket(BASE.replace('http', 'ws') + '/api/ws');
    this.ws.on('message', (raw) => { try { this.frames.push(JSON.parse(raw.toString())); } catch { /* ignore */ } });
    this.ws.on('close', () => { this.closed = true; }); this.ws.on('error', () => {});
    this.ws.once('open', () => this.send({ t: 'auth', token: user.token }));
  }
  send(o) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  async wait(t, ms = 4000, from = 0) { const end = Date.now() + ms; for (;;) { const f = this.frames.slice(from).find((x) => (typeof t === 'function' ? t(x) : x.t === t)); if (f) return f; if (Date.now() > end) return null; await sleep(20); } }
  close() { try { this.ws.close(); } catch { /* closed */ } }
}
const FIND = { t: 'find', lang: 'en', level: 'B1', pref: 'any', mode: 'talk' };

/** A real match between two accounts. accept:true makes it a running call. Returns { a, b, callId } (sockets stay open). */
async function meet(A, B, accept = false) {
  const a = new Sock(A); const b = new Sock(B);
  await a.wait('ready'); await b.wait('ready');
  a.send(FIND); await a.wait('queued'); b.send(FIND);
  const ma = await a.wait('matched'); const mb = await b.wait('matched');
  if (!ma || !mb) { a.close(); b.close(); throw new Error(`no match between ${A.tag} and ${B.tag}: ${JSON.stringify(a.frames)} / ${JSON.stringify(b.frames)}`); }
  if (accept) { a.send({ t: 'accept' }); b.send({ t: 'accept' }); await a.wait('start'); await b.wait('start'); }
  return { a, b, callId: ma.callId };
}
const report = (R, T, callId, reason = 'spam') => api(R.token, 'POST', '/api/reports', { uid: T.uid, callId, reason });
/** R meets T in a call and reports T. */
async function meetAndReport(R, T, reason = 'spam') {
  const { a, b, callId } = await meet(R, T);
  const r = await report(R, T, callId, reason);
  a.close(); b.close();
  if (r.status !== 200) throw new Error(`report ${R.tag}->${T.tag}: ${r.status} ${r.raw}`);
  return callId;
}
const meOf = async (U) => (await api(U.token, 'GET', '/api/me')).json;
const caseOf = async (U, status = 'all') => (await adm('GET', `/api/admin/mod/queue?status=${status}`)).json.cases?.find((c) => c.uid === U.uid);
const act = (U, action, extra = {}) => adm('POST', '/api/admin/mod/action', { uid: U.uid, action, ...extra });
const hoursLeft = (t) => (t - Date.now()) / 3600000;
const maskOf = (m) => `${m.slice(0, 2)}xxxx${m.slice(-4)}`;
async function tryFind(U) { const s = new Sock(U); await s.wait('ready'); s.send(FIND); const f = await s.wait((x) => x.t === 'queued' || x.t === 'error'); s.send({ t: 'cancel' }); await sleep(50); s.close(); return f; }

// ---------------------------------------------------------------- the webhook listener (the "chat tool")
const alerts = [];
const hook = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { try { alerts.push(JSON.parse(b).text); } catch { alerts.push(`BAD ${b}`); } res.end('ok'); }); });
let hookUp = true;
await new Promise((r) => { hook.once('error', () => { hookUp = false; r(); }); hook.listen(HOOK_PORT, '127.0.0.1', r); });
const alertsFor = async (name, wait = 1500) => { const end = Date.now() + wait; for (;;) { const l = alerts.filter((t) => t.includes(name)); if (l.length || Date.now() > end) return l; await sleep(50); } };

// ---------------------------------------------------------------- throwaway servers
function spawnServer(port, data, env) {
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, env: { ...process.env, PORT: String(port), DATA_DIR: data, TTS_CACHE_DIR: path.join(data, 'tts'), GROQ_API_KEY: '', OPENROUTER_API_KEY: '', NODE_ENV: '', MOD_WEBHOOK_URL: '', ...env }, stdio: 'ignore' });
  return child;
}
async function waitUp(port) { for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${port}/api/health`); return true; } catch { await sleep(200); } } return false; }
const temp = (t) => fs.mkdtempSync(path.join(os.tmpdir(), `bolo-qa6mod-${t}-`));
const kids = [];

try {
  // ============================================================ 1. the key
  section('admin key');
  let r = await adm('GET', '/api/admin/mod/queue', undefined, null);
  check('queue without a key: 401 BAD_KEY', r.status === 401 && r.json.error === 'BAD_KEY', r.raw);
  r = await adm('GET', '/api/admin/mod/queue', undefined, 'wrong-key');
  check('queue with a wrong key: 401 BAD_KEY', r.status === 401 && r.json.error === 'BAD_KEY', r.raw);
  r = await adm('POST', '/api/admin/mod/action', { uid: 'x', action: 'lift' }, 'wrong-key');
  check('action with a wrong key: 401', r.status === 401, r.raw);
  r = await adm('GET', '/api/admin/mod/queue');
  check('queue with the key: 200, cases + counts', r.status === 200 && Array.isArray(r.json.cases) && r.json.counts && ['open', 'needsReview', 'suspended', 'banned'].every((k) => typeof r.json.counts[k] === 'number'), r.raw);
  r = await adm('GET', '/api/admin/mod/queue?status=bogus');
  check('queue with a bad status: 400', r.status === 400, r.raw);

  const noKeyData = temp('nokey');
  const noKey = spawnServer(8897, noKeyData, { ADMIN_KEY: '' }); kids.push(noKey);
  if (check('server without ADMIN_KEY starts', await waitUp(8897))) {
    const a = await call('http://127.0.0.1:8897', '', 'GET', '/api/admin/mod/queue', undefined, { 'X-Admin-Key': KEY });
    const b = await call('http://127.0.0.1:8897', '', 'GET', '/api/admin/mod/queue', undefined, { 'X-Admin-Key': '' });
    const c = await call('http://127.0.0.1:8897', '', 'POST', '/api/admin/mod/action', { uid: 'x', action: 'lift' }, { 'X-Admin-Key': KEY });
    check('ADMIN_KEY not set: every admin route refuses, whatever key is sent', a.status === 401 && b.status === 401 && c.status === 401, [a.status, b.status, c.status]);
  }

  // ============================================================ 2. accounts
  section('set up accounts (real sign-in, profiles)');
  const T = await account('T'); const U = await account('U'); const D = await account('D'); const X = await account('X');
  const R = []; for (let i = 1; i <= 9; i++) R.push(await account(`R${i}`));
  check('14 accounts have complete profiles', [T, U, D, X, ...R].every((a) => a.uid && a.username));

  // ============================================================ 3. report -> queue
  section('a report appears in the queue, grouped by person, numbers masked');
  const call1 = await meetAndReport(R[0], T);
  let q = await adm('GET', '/api/admin/mod/queue?status=open');
  let ct = q.json.cases?.find((c) => c.uid === T.uid);
  check('T has a case with 1 open report', !!ct && ct.openReports === 1 && ct.totalReports === 1 && ct.reasons.spam === 1, ct);
  check('the case shows the masked number, never the full one', ct?.mobileMasked === maskOf(T.mobile) && !q.raw.includes(T.mobile) && !q.raw.includes(R[0].mobile), ct?.mobileMasked);
  check('report row: id (8+ hex), time, reason, call length, reporter username, counted, status open', ct?.reports[0] && /^[0-9a-f]{8,}$/.test(ct.reports[0].id) && ct.reports[0].reason === 'spam' && typeof ct.reports[0].callSeconds === 'number' && ct.reports[0].reporterUsername === R[0].username && ct.reports[0].counted === true && ct.reports[0].status === 'open' && !Number.isNaN(Date.parse(ct.reports[0].at)), ct?.reports[0]);
  check('case has username, avatar, strikes 0, not banned, not paused', ct?.username === T.username && ct.avatar === 'a1' && ct.strikes === 0 && ct.banned === false && ct.suspendedUntil === 0 && ct.needsReview === false, ct);
  check('counts.open is at least 1', q.json.counts.open >= 1, q.json.counts);
  const dup = await report(R[0], T, call1, 'spam');
  check('same reporter again about the same call is accepted but adds a second report row, not a second count', dup.status === 200);
  ct = await caseOf(T);
  check('the repeat is on file as not counted', ct?.totalReports === 2 && ct.reports.filter((x) => x.counted).length === 1, ct?.reports);

  // ============================================================ 4. under-age fast track
  section('under-age fast track');
  const callU = await meetAndReport(R[0], U, 'underage');
  let me = await meOf(U);
  check('one under-age report puts U on a hold of about 24 h at once', me.suspendedUntil > 0 && Math.abs(hoursLeft(me.suspendedUntil) - 24) < 0.1, me);
  let cu = await caseOf(U, 'open');
  check('the case is flagged needsReview with strikes 1', cu?.needsReview === true && cu.strikes === 1 && cu.reasons.underage === 1, cu);
  q = await adm('GET', '/api/admin/mod/queue?status=open');
  check('under-age / needs-review cases come first in the list', q.json.cases[0]?.uid === U.uid, q.json.cases.map((c) => c.username));
  check('counts show needsReview and suspended', q.json.counts.needsReview >= 1 && q.json.counts.suspended >= 1, q.json.counts);
  let f = await tryFind(U);
  check('U cannot start a call while on hold (SUSPENDED)', f?.t === 'error' && f.code === 'SUSPENDED', f);
  me = await meOf(U);
  check('/api/me of a held person still works and has no banned field', me.uid === U.uid && !('banned' in me), me);
  check('an under-age report that is not counted (same reporter again) does not extend or re-strike', (await report(R[0], U, callU, 'underage')).status === 200 && (await caseOf(U)).strikes === 1 && Math.abs(hoursLeft((await meOf(U)).suspendedUntil) - 24) < 0.1);
  // alerts
  if (hookUp) {
    const al = await alertsFor(U.username);
    if (al.length || process.env.QA_EXPECT_ALERTS === '1') {
      check('an alert reached the webhook for the under-age report', al.length === 1 && /under-age/i.test(al[0]), al);
      check('the alert has the link when PUBLIC_URL is set, and no mobile number', al.length === 1 && al[0].includes('/api/admin#/reports') && !/\d{10}/.test(al[0]) && !al[0].includes(U.mobile), al);
      check('at most one alert per person per hour (the repeat did not send a second)', (await alertsFor(U.username, 300)).length === 1);
    } else info('no webhook alert arrived: start the server with MOD_WEBHOOK_URL=http://127.0.0.1:' + HOOK_PORT + '/hook to check alerts (skipped)');
  } else info(`webhook port ${HOOK_PORT} was busy: alert checks skipped`);

  // ============================================================ 5. escalation 24h -> 7d -> 7d + review
  section('escalation: 3 reporters');
  await meetAndReport(R[1], T); await meetAndReport(R[2], T);
  me = await meOf(T);
  check('3 different reporters: 1st suspension = 24 hours', me.suspendedUntil > 0 && Math.abs(hoursLeft(me.suspendedUntil) - 24) < 0.1, me);
  ct = await caseOf(T);
  check('strikes is 1, not flagged for review, not banned', ct.strikes === 1 && ct.needsReview === false && ct.banned === false, ct);
  f = await tryFind(T);
  check('a suspended person cannot start a call', f?.t === 'error' && f.code === 'SUSPENDED', f);
  check('reading features keep working while suspended', (await api(T.token, 'GET', '/api/blocks')).status === 200 && (await api(T.token, 'GET', '/api/me')).status === 200);
  if (hookUp && alerts.some((t) => t.includes(T.username))) check('an alert was sent for the automatic suspension', /Automatic pause/.test(alerts.find((t) => t.includes(T.username))));
  r = await act(T, 'lift');
  check('lift: ok, pause gone, strikes stay 1', r.status === 200 && r.json.ok && r.json.case.suspendedUntil === 0 && r.json.case.strikes === 1, r.raw);
  for (const i of [3, 4, 5]) await meetAndReport(R[i], T);
  me = await meOf(T); ct = await caseOf(T);
  check('2nd suspension = 7 days, strikes 2', me.suspendedUntil > 0 && Math.abs(hoursLeft(me.suspendedUntil) - 168) < 0.2 && ct.strikes === 2 && ct.needsReview === false, [me, ct?.strikes]);
  await act(T, 'lift');
  for (const i of [6, 7, 8]) await meetAndReport(R[i], T);
  me = await meOf(T); ct = await caseOf(T);
  check('3rd suspension = 7 days again, strikes 3, flagged needsReview', me.suspendedUntil > 0 && Math.abs(hoursLeft(me.suspendedUntil) - 168) < 0.2 && ct.strikes === 3 && ct.needsReview === true, [me, ct?.strikes, ct?.needsReview]);
  check('an automatic step never bans', ct.banned === false && !('banned' in me), [ct.banned, me]);
  if (hookUp && alerts.some((t) => t.includes(T.username))) check('the 1-per-person-per-hour rule: T got one alert only, though 3 suspensions happened', alerts.filter((t) => t.includes(T.username)).length === 1, alerts.filter((t) => t.includes(T.username)));

  // ============================================================ 6. bad requests
  section('bad bodies and unknown people');
  r = await act({ uid: 'uDoesNotExist12345' }, 'lift');
  check('unknown uid: 404 NO_USER', r.status === 404 && r.json.error === 'NO_USER', r.raw);
  for (const [label, body] of [['no uid', { action: 'ban' }], ['uid not a string', { uid: 5, action: 'ban' }], ['unknown action', { uid: T.uid, action: 'explode' }], ['no action', { uid: T.uid }], ['note too long', { uid: T.uid, action: 'dismiss', note: 'x'.repeat(301) }], ['note not a string', { uid: T.uid, action: 'dismiss', note: 5 }], ['reportIds not an array', { uid: T.uid, action: 'dismiss', reportIds: 'abc' }], ['reportIds with a number', { uid: T.uid, action: 'dismiss', reportIds: [1] }]]) {
    r = await adm('POST', '/api/admin/mod/action', body);
    check(`bad body (${label}): 400`, r.status === 400, r.raw);
  }
  r = await call(BASE, '', 'POST', '/api/admin/mod/action', undefined, { 'X-Admin-Key': KEY });
  check('empty body: 400', r.status === 400, r.raw);

  // ============================================================ 7. dismiss
  section('dismiss: a dismissed report no longer counts');
  await meetAndReport(R[0], D); await meetAndReport(R[1], D);
  let cd = await caseOf(D, 'open');
  check('D has 2 open reports', cd?.openReports === 2, cd);
  r = await act(D, 'dismiss', { note: 'two friends fell out' });
  check('dismiss: ok, both reports dismissed, none open', r.status === 200 && r.json.case.openReports === 0 && r.json.case.reports.every((x) => x.status === 'dismissed'), r.raw);
  check('the dismissed case is gone from the open list but is in "all"', !(await caseOf(D, 'open')) && !!(await caseOf(D, 'all')));
  await meetAndReport(R[2], D);
  me = await meOf(D);
  check('a 3rd report after the dismissal does NOT suspend (the two dismissed ones no longer count)', me.suspendedUntil === 0, me);
  r = await act(D, 'suspend_24h', { note: 'manual pause' });
  me = await meOf(D);
  check('admin Pause 24 h: suspended ~24 h, strikes 1, remaining open report is actioned', r.status === 200 && Math.abs(hoursLeft(me.suspendedUntil) - 24) < 0.1 && r.json.case.strikes === 1 && r.json.case.reports.some((x) => x.status === 'actioned'), r.raw);
  r = await act(D, 'suspend_7d');
  me = await meOf(D);
  check('admin Pause 7 days: ~7 days and strikes 2', Math.abs(hoursLeft(me.suspendedUntil) - 168) < 0.2 && r.json.case.strikes === 2, r.raw);
  await act(D, 'lift');
  check('lift clears the pause', (await meOf(D)).suspendedUntil === 0);

  // ============================================================ 8. ban / lift with a running call
  section('ban and lift');
  await act(U, 'lift');
  me = await meOf(U);
  check('lift on the under-age hold: pause and needsReview gone', me.suspendedUntil === 0 && (await caseOf(U)).needsReview === false);
  const live = await meet(R[8], U, true);
  const mark = live.b.frames.length;
  r = await act(U, 'ban', { note: 'confirmed adult content' });
  check('ban: ok, case banned, needsReview cleared, reports actioned', r.status === 200 && r.json.case.banned === true && r.json.case.needsReview === false && r.json.case.reports.every((x) => x.status === 'actioned'), r.raw);
  const endedB = await live.b.wait('ended', 3000, mark); const endedA = await live.a.wait('ended', 3000);
  check('ban ends the running call for both people', !!endedB && !!endedA, [live.b.frames.slice(mark), live.a.frames.slice(-3)]);
  check('the banned person was told BANNED', !!(await live.b.wait((x) => x.t === 'error' && x.code === 'BANNED', 1500, mark)), live.b.frames.slice(mark));
  live.a.close(); live.b.close();
  me = await meOf(U);
  check('/api/me of a banned account shows banned:true', me.banned === true, me);
  me = await meOf(T);
  check('/api/me of a normal account has no banned field', !('banned' in me) && Object.keys(me).length <= 12, Object.keys(me));
  f = await tryFind(U);
  check('a banned person cannot search: BANNED (before SUSPENDED)', f?.t === 'error' && f.code === 'BANNED', f);
  check('reading features keep working when banned', (await api(U.token, 'GET', '/api/blocks')).status === 200 && (await api(U.token, 'GET', '/api/me')).status === 200);
  q = await adm('GET', '/api/admin/mod/queue?status=all');
  check('counts.banned counts them; they are listed under All', q.json.counts.banned >= 1 && q.json.cases.some((c) => c.uid === U.uid && c.banned), q.json.counts);
  // a banned person is not matchable: a partner searching alone stays alone
  const partner = new Sock(R[7]); await partner.wait('ready'); partner.send(FIND); await partner.wait('queued');
  const bs = new Sock(U); await bs.wait('ready'); bs.send(FIND); const bf = await bs.wait('error', 1500);
  await sleep(300);
  check('the banned person is never matched to a waiting partner', bf?.code === 'BANNED' && !partner.frames.some((x) => x.t === 'matched'), partner.frames);
  partner.send({ t: 'cancel' }); partner.close(); bs.close();
  r = await act(U, 'lift');
  me = await meOf(U);
  check('lift: ban removed, /api/me has no banned field again', r.json.case.banned === false && !('banned' in me), [r.raw, me]);
  f = await tryFind(U);
  check('after lift the person can search again', f?.t === 'queued', f);

  // ============================================================ 9. alert on an admin ban
  section('admin ban alert');
  await act(X, 'ban', { note: 'test ban' });
  if (hookUp) {
    const al = await alertsFor(X.username);
    if (al.length || process.env.QA_EXPECT_ALERTS === '1') check('an alert was sent for an admin ban, without any number', al.length === 1 && /ban/i.test(al[0]) && !/\d{10}/.test(al[0]), al);
    else info('no webhook alert for the admin ban (webhook not configured on the server): skipped');
  }
  await act(X, 'lift');

  // ============================================================ 10. delete + re-register keeps the ban
  section('ban evasion: delete the account and register again');
  await act(U, 'ban', { note: 'second ban, then deletes' });
  const exp = await api(U.token, 'GET', '/api/account/export');
  check('the data export has the person\'s own status in plain words', exp.json.moderation && exp.json.moderation.banned === true && exp.json.moderation.strikes === 1 && exp.json.moderation.suspendedUntil === 0, exp.json.moderation);
  check('the export does not contain safetyFlags, needsReview or other people\'s numbers', !/safetyFlags|needsReview|suspendedAt/.test(exp.raw) && !exp.raw.includes(R[0].mobile), '');
  const del = await api(U.token, 'POST', '/api/account/delete', {});
  check('account deleted', del.status === 200, del.raw);
  if (DATA) {
    const mod = fs.readFileSync(path.join(DATA, 'moderation.json'), 'utf8');
    const flags = JSON.parse(mod).safetyFlags;
    const ks = Object.keys(flags);
    check('a safety record was kept: a 64-hex key, and only banned / strikes / at inside', ks.length >= 1 && ks.every((k) => /^[0-9a-f]{64}$/.test(k)) && Object.values(flags).every((v) => Object.keys(v).sort().join() === 'at,banned,strikes'), flags);
    check('moderation.json holds no mobile number and no username', !mod.includes(U.mobile) && !mod.includes(U.username) && !mod.includes(T.mobile), '');
  } else info('DATA_DIR not given: file checks skipped');
  const token2 = await signIn(U.mobile);
  const again = (await api(token2, 'GET', '/api/me')).json;
  check('registering the same number again: a new uid, but still banned', again.uid && again.uid !== U.uid && again.banned === true, again);
  const U2 = { ...U, token: token2, uid: again.uid };
  await api(token2, 'POST', '/api/me', { username: `Qa${'U2'}${rnd()}`, gender: 'male', adult: true, avatar: 'a2', level: 'B1' });
  f = await tryFind(U2);
  check('the new account cannot search (BANNED)', f?.t === 'error' && f.code === 'BANNED', f);
  const exp2 = await api(token2, 'GET', '/api/account/export');
  check('the new account\'s export says banned too', exp2.json.moderation?.banned === true, exp2.json.moderation);
  r = await act(U2, 'lift');
  check('lift by the new uid clears the ban and the safety record', r.status === 200 && r.json.case.banned === false, r.raw);
  if (DATA) check('the safety record is gone from moderation.json after the lift', Object.keys(JSON.parse(fs.readFileSync(path.join(DATA, 'moderation.json'), 'utf8')).safetyFlags).length === 0);
  await api(token2, 'POST', '/api/account/delete', {});
  const token3 = await signIn(U.mobile);
  check('after the lift, delete + register again is a clean start', !('banned' in (await api(token3, 'GET', '/api/me')).json));
  await api(token3, 'POST', '/api/account/delete', {});

  // ============================================================ 11. audit log
  section('audit log');
  if (DATA) {
    await sleep(300);
    const log = fs.readFileSync(path.join(DATA, 'moderation-actions.jsonl'), 'utf8');
    const rows = log.trim().split('\n').map((l) => JSON.parse(l));
    const kinds = new Set(rows.map((x) => x.action));
    check('the log has dismiss, suspend_24h, suspend_7d, ban and lift', ['dismiss', 'suspend_24h', 'suspend_7d', 'ban', 'lift'].every((k) => kinds.has(k)), [...kinds]);
    check('every row has time, uid, username, note and reportIds', rows.every((x) => x.at && x.uid && typeof x.username === 'string' && typeof x.note === 'string' && Array.isArray(x.reportIds)), rows[0]);
    check('the log never holds a mobile number', ![T, U, D, X, ...R].some((a) => log.includes(a.mobile)), '');
    check('the dismiss row carries its note and the report ids', rows.some((x) => x.action === 'dismiss' && x.note === 'two friends fell out' && x.reportIds.length === 2));
  } else info('DATA_DIR not given: audit log checks skipped');

  // ============================================================ 12. the page (one admin app)
  section('the page');
  const page = await call(BASE, '', 'GET', '/api/admin');
  const csp = page.headers.get('content-security-policy') || '';
  check('GET /api/admin: 200 html', page.status === 200 && /text\/html/.test(page.headers.get('content-type')) && page.raw.includes('<!doctype html>'), page.status);
  check('the page has the CSP, no-store and noindex headers', csp === "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" && /no-store/.test(page.headers.get('cache-control') || '') && /noindex/.test(page.headers.get('x-robots-tag') || ''), [csp, page.headers.get('cache-control')]);
  const red = await fetch(BASE + '/api/admin/moderation', { redirect: 'manual' });
  check('GET /api/admin/moderation redirects to /api/admin#/reports', red.status === 302 && red.headers.get('location') === '/api/admin#/reports', [red.status, red.headers.get('location')]);
  check('page has the five routes, the actions, the theme key and a 60 s refresh', /PAGES = { overview:.*reports:.*people:.*activity:.*system:/.test(page.raw) && ['Dismiss', 'Pause 24 h', 'Pause 7 days', 'Ban', 'Lift', 'boloAdminTheme', 'boloAdminKey', '60000', 'prefers-color-scheme', 'prefers-reduced-motion'].every((x) => page.raw.includes(x)));
  check('page has no external script, style, font or image and no document.write', !/<script[^>]+src=|<link[^>]+href="https?:|@import|url\(https?:|<img[^>]+src="https?:|document\.write/i.test(page.raw));
  check('page never builds HTML from text: no innerHTML / outerHTML / insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(page.raw));
  check('page is under 150 KB and has no TODO', page.raw.length < 150000 && !/TODO|FIXME/.test(page.raw), page.raw.length);
  check('the key is only sent in the X-Admin-Key header (no key in a URL)', page.raw.includes("'X-Admin-Key'") && !/[?&]key=|[?&]admin_?key=/i.test(page.raw));
  // the page's own DOM builder: text and attributes are never parsed as HTML
  const fakeDoc = (() => { const mk = (t) => ({ t, kids: [], attrs: {}, appendChild(c) { this.kids.push(c); return c; }, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener() {} }); return { createElement: mk, createTextNode: (x) => ({ text: x }) }; })();
  const hSrc = page.raw.match(/function setAttrs[\s\S]*?function h\(tag[^\n]*\n/);
  const build = new Function('document', `${hSrc[0]}; return h;`)(fakeDoc);
  const evil = '<script>alert(1)</script>"\'&';
  const node = build('b', { title: evil }, evil);
  check('the page DOM helper puts hostile text in a text node and an attribute value, never as markup', node.kids[0].text === evil && node.attrs.title === evil && node.kids.length === 1, node);

  // ============================================================ 12b. the new admin routes
  section('ping, system, audit, access log, paging, CORS');
  const pg = await call(BASE, '', 'GET', '/api/admin/ping');
  check('GET /api/admin/ping: { configured: true } and nothing else, no key needed', pg.status === 200 && JSON.stringify(pg.json) === '{"configured":true}', pg.raw);
  const pg2 = await call('http://127.0.0.1:8897', '', 'GET', '/api/admin/ping');
  check('ping on a server without ADMIN_KEY: { configured: false }', pg2.json.configured === false, pg2.raw);
  let sy = await adm('GET', '/api/admin/system', undefined, null);
  check('/api/admin/system without the key: 401', sy.status === 401, sy.raw);
  sy = await adm('GET', '/api/admin/system');
  check('/api/admin/system: flags, uptime, queue, calls, accounts, file sizes, time, env', sy.status === 200 && ['ai', 'stt', 'voice', 'sms', 'alerts'].every((k) => typeof sy.json[k] === 'boolean') && ['uptimeSeconds', 'queue', 'calls', 'accounts'].every((k) => Number.isFinite(sy.json[k])) && Array.isArray(sy.json.files) && sy.json.files.every((f) => /^[\w-]+\.jsonl?$/.test(f.name) && typeof f.kb === 'number') && typeof sy.json.serverTime === 'string' && typeof sy.json.env === 'string', sy.raw.slice(0, 300));
  check('/api/admin/system holds no secret, number or name', !sy.raw.includes(KEY) && !sy.raw.includes(T.mobile) && !sy.raw.includes(T.username) && !/\d{10}/.test(sy.raw) && !/sk-|gsk_|Bearer|secret/i.test(sy.raw), Object.keys(sy.json));
  const au = await adm('GET', '/api/admin/mod/audit?limit=200');
  check('/api/admin/mod/audit needs the key', (await adm('GET', '/api/admin/mod/audit', undefined, null)).status === 401);
  check('/api/admin/mod/audit: newest first, rows with at, action, username, note; no numbers', au.status === 200 && Array.isArray(au.json.rows) && au.json.rows.every((x) => x.at && x.action && typeof x.username === 'string' && typeof x.note === 'string') && au.json.rows.every((x, i, a) => i === 0 || a[i - 1].at >= x.at) && !/\d{10}/.test(au.raw), au.raw.slice(0, 300));
  check('the audit endpoint lists the actions taken above', au.json.rows.length >= 5, au.json.rows.length);
  const au2 = await adm('GET', '/api/admin/mod/audit?limit=2');
  check('audit limit is honoured', au2.json.rows.length <= 2);
  // stats: paged, searchable, capped, masked
  const st = await adm('GET', '/api/admin/stats?days=7&limit=1000&offset=0');
  check('/api/admin/stats: old fields kept, limit capped at 200, totals returned, numbers masked', st.status === 200 && st.json.totals && Array.isArray(st.json.daily) && Array.isArray(st.json.people) && st.json.people.length <= 200 && st.json.limit === 200 && typeof st.json.peopleTotal === 'number' && Array.isArray(st.json.recent) && !/"mobile":"\d{10}"/.test(st.raw), st.raw.slice(0, 200));
  const st1 = await adm('GET', '/api/admin/stats?days=7&limit=1&offset=1');
  check('stats paging: limit 1 and offset 1 give one row, total unchanged', st1.json.people.length === 1 && st1.json.peopleTotal === st.json.peopleTotal && st1.json.offset === 1, st1.raw.slice(0, 200));
  const stS = await adm('GET', '/api/admin/stats?days=7&search=zzzznomatch');
  check('stats search: no match gives no rows and total 0', stS.json.people.length === 0 && stS.json.peopleTotal === 0);
  const stBad = await adm('GET', '/api/admin/stats?days=-5&limit=abc&offset=-9&sort=__proto__');
  check('stats ignores bad paging numbers and sort names', stBad.status === 200 && stBad.json.days === 1 && stBad.json.limit === 50 && stBad.json.offset === 0, stBad.raw.slice(0, 120));
  const qa = await adm('GET', '/api/admin/mod/queue?status=all&limit=1000');
  check('queue: limit capped at 200, total and counts.all returned, old fields kept', qa.json.limit === 200 && typeof qa.json.total === 'number' && qa.json.counts.all >= 1 && Array.isArray(qa.json.cases), qa.raw.slice(0, 160));
  const q1 = await adm('GET', '/api/admin/mod/queue?status=all&limit=1&offset=1');
  check('queue paging: limit 1 offset 1', q1.json.cases.length <= 1 && q1.json.offset === 1);
  const qs = await adm('GET', `/api/admin/mod/queue?status=all&search=${encodeURIComponent(T.username.slice(0, 5).toLowerCase())}`);
  check('queue search by username part finds the case', qs.json.cases.some((c) => c.uid === T.uid), qs.raw.slice(0, 160));
  const qu = await adm('GET', `/api/admin/mod/queue?status=all&uid=${encodeURIComponent(T.uid)}`);
  check('queue by uid returns exactly that case', qu.json.cases.length === 1 && qu.json.cases[0].uid === T.uid);
  for (const f of ['review', 'paused', 'banned', 'attention']) { const x = await adm('GET', `/api/admin/mod/queue?status=${f}`); if (x.status !== 200 || !Array.isArray(x.json.cases)) check(`queue filter ${f}`, false, x.raw); }
  // an action sent twice with the same requestId is done once
  {
    const V = await account('V'); const W = await account('W'); await meetAndReport(W, V, 'spam');
    const rid = `qa-req-${run}`;
    const a1 = await act(V, 'suspend_24h', { requestId: rid }); const a2 = await act(V, 'suspend_24h', { requestId: rid });
    const cs = await caseOf(V);
    check('an action sent twice with the same requestId is done once (strikes 1, same answer)', a1.status === 200 && a2.status === 200 && cs.strikes === 1 && JSON.stringify(a1.json) === JSON.stringify(a2.json), [cs.strikes]);
    check('a bad requestId is refused', (await act(V, 'dismiss', { requestId: 5 })).status === 400);
  }
  // admin access log
  check('/api/admin/access needs the key', (await adm('GET', '/api/admin/access', undefined, null)).status === 401);
  const lg = await adm('POST', '/api/admin/login', {});
  const ac2 = await adm('GET', '/api/admin/access?limit=50');
  check('POST /api/admin/login with the right key: ok, and the access log gains a signed-in row', lg.status === 200 && ac2.json.rows.some((x) => x.kind === 'signin' && x.ok === true), ac2.raw.slice(0, 200));
  check('the access log has the wrong-key rows from above, a short hash and no key or IP', ac2.json.rows.some((x) => x.ok === false && x.kind === 'wrong_key') && ac2.json.rows.every((x) => /^[0-9a-f]{8}$/.test(x.who)) && !ac2.raw.includes(KEY) && !ac2.raw.includes('127.0.0.1'), ac2.raw.slice(0, 200));
  if (DATA) { const raw = fs.readFileSync(path.join(DATA, 'admin-access.jsonl'), 'utf8'); check('admin-access.jsonl never holds the key, an IP or the wrong key text', !raw.includes(KEY) && !raw.includes('127.0.0.1') && !raw.includes('wrong-key'), raw.slice(0, 200)); }
  // CORS: the admin routes are not callable from another origin
  const pre = await fetch(BASE + '/api/admin/stats', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'x-admin-key' } });
  const pre2 = await fetch(BASE + '/api/admin/stats', { method: 'OPTIONS', headers: { Origin: 'https://localhost', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'x-admin-key' } });
  check('a browser preflight for the admin routes is refused, even from an allowed app origin', pre.status === 403 && pre2.status === 403 && !pre.headers.get('access-control-allow-origin') && !pre2.headers.get('access-control-allow-origin') && !pre2.headers.get('access-control-allow-headers'), [pre.status, pre2.status]);
  const xo = await fetch(BASE + '/api/admin/stats', { headers: { Origin: 'https://localhost', 'X-Admin-Key': KEY } });
  check('an admin answer to a cross-origin request carries no Access-Control-Allow-Origin', !xo.headers.get('access-control-allow-origin'));
  check('admin answers are no-store', /no-store/.test(xo.headers.get('cache-control') || '') && /no-store/.test(sy.headers.get('cache-control') || ''));
  const apiPre = await fetch(BASE + '/api/me', { method: 'OPTIONS', headers: { Origin: 'https://localhost', 'Access-Control-Request-Method': 'GET' } });
  check('the app API still answers its own origin (CORS unchanged for /api/me, no admin header allowed)', apiPre.status === 204 && apiPre.headers.get('access-control-allow-origin') === 'https://localhost' && !/x-admin-key/i.test(apiPre.headers.get('access-control-allow-headers') || ''), apiPre.status);

  // ============================================================ 12c. wrong-key limit and weak key in production (throwaway servers)
  section('wrong-key limit and production key rules');
  const bfData = temp('bf');
  const bfSrv = spawnServer(8895, bfData, { ADMIN_KEY: 'brute-force-test-key-123', ADMIN_FAIL_MAX: '3' }); kids.push(bfSrv);
  if (check('wrong-key test server starts', await waitUp(8895))) {
    const B = 'http://127.0.0.1:8895'; const codes = [];
    for (let i = 0; i < 3; i++) codes.push((await call(B, '', 'GET', '/api/admin/system', undefined, { 'X-Admin-Key': `wrong-${i}` })).status);
    const blocked = await call(B, '', 'GET', '/api/admin/system', undefined, { 'X-Admin-Key': 'wrong-again' });
    const rightWhileBlocked = await call(B, '', 'POST', '/api/admin/login', {}, { 'X-Admin-Key': 'brute-force-test-key-123' });
    check('3 wrong keys are 401, the 4th is 429 TOO_MANY with retryIn', codes.every((c) => c === 401) && blocked.status === 429 && blocked.json.error === 'TOO_MANY' && blocked.json.retryIn > 0 && blocked.json.retryIn <= 900, [codes, blocked.raw]);
    check('even the right key is refused while the wrong-key limit is hit (no guessing at speed)', rightWhileBlocked.status === 429, rightWhileBlocked.raw);
    await sleep(300);
    const lines = fs.existsSync(path.join(bfData, 'admin-access.jsonl')) ? fs.readFileSync(path.join(bfData, 'admin-access.jsonl'), 'utf8') : '';
    check('the wrong keys were logged with a hash, and the key text never appears in the log', lines.split('\n').filter(Boolean).length === 3 && !lines.includes('wrong-') && !lines.includes('brute-force'), lines);
    const ping = await call(B, '', 'GET', '/api/admin/ping');
    check('ping still answers while blocked (it reveals nothing)', ping.status === 200 && ping.json.configured === true);
  }
  const prod = { NODE_ENV: 'production', AUTH_SECRET: 'x'.repeat(40), FAST2SMS_API_KEY: 'qa-not-real', TRUST_PROXY: '1', CORS_ORIGINS: '' };
  const weakData = temp('weak');
  const weak = spawnServer(8894, weakData, { ...prod, ADMIN_KEY: 'short-key' }); kids.push(weak);
  if (check('production server with a short ADMIN_KEY still starts (only the admin is off)', await waitUp(8894))) {
    const B = 'http://127.0.0.1:8894';
    const p = await call(B, '', 'GET', '/api/admin/ping');
    const s1 = await call(B, '', 'GET', '/api/admin/stats', undefined, { 'X-Admin-Key': 'short-key' });
    const s2 = await call(B, '', 'GET', '/api/admin/mod/queue', undefined, { 'X-Admin-Key': 'short-key' });
    const s3 = await call(B, '', 'POST', '/api/admin/login', {}, { 'X-Admin-Key': 'short-key' });
    check('weak key in production: ping says { configured: true, weak: true }', p.json.configured === true && p.json.weak === true, p.raw);
    check('weak key in production: every admin route refuses with 503 KEY_WEAK, even with that key', [s1, s2, s3].every((x) => x.status === 503 && x.json.error === 'KEY_WEAK'), [s1.status, s2.status, s3.status]);
  }
  const strongData = temp('strong');
  const strong = spawnServer(8893, strongData, { ...prod, ADMIN_KEY: 'a-long-enough-key-1234' }); kids.push(strong);
  if (check('production server with a 16+ character key starts', await waitUp(8893))) {
    const B = 'http://127.0.0.1:8893';
    const p = await call(B, '', 'GET', '/api/admin/ping');
    const s1 = await call(B, '', 'GET', '/api/admin/stats', undefined, { 'X-Admin-Key': 'a-long-enough-key-1234' });
    check('strong key in production: ping { configured: true } and the admin works', JSON.stringify(p.json) === '{"configured":true}' && s1.status === 200, [p.raw, s1.status]);
  }

  // ============================================================ 13. seeded data: odd names, old lines without an id, bad lines
  section('seeded data (own throwaway server)');
  const seedData = temp('seed');
  const sm = '9876543210'; const sr = '9123456780';
  const prof = (uid, username) => ({ uid, username, gender: 'male', adult: true, avatar: 'a3', level: 'B1', learnLang: 'en', interests: [], privacy: { showLevel: true, allowCalls: true, onLeaderboard: false }, blocked: [], reports: [], suspendedUntil: 0, createdAt: Date.now() });
  fs.writeFileSync(path.join(seedData, 'community.json'), JSON.stringify({ [sm]: prof('uSeedEvil000000', '<script>alert(1)</script>'), [sr]: prof('uSeedRep0000000', 'Reporter_One') }));
  const oldLine = JSON.stringify({ at: new Date(Date.now() - 3600000).toISOString(), callId: 'c1', reason: 'inappropriate', callSeconds: 61, reporter: { mobile: sr, uid: 'uSeedRep0000000', username: 'Reporter_One' }, reported: { mobile: sm, uid: 'uSeedEvil000000', username: '<script>alert(1)</script>' }, counted: true, suspended: false });
  fs.writeFileSync(path.join(seedData, 'reports.jsonl'), `not json at all\n${oldLine}\n{"half":\n\n[]\n`);
  const seed = spawnServer(8896, seedData, { ADMIN_KEY: KEY }); kids.push(seed);
  if (check('seeded server starts', await waitUp(8896))) {
    const S = 'http://127.0.0.1:8896';
    const q1 = await call(S, '', 'GET', '/api/admin/mod/queue?status=all', undefined, { 'X-Admin-Key': KEY });
    const q2 = await call(S, '', 'GET', '/api/admin/mod/queue?status=all', undefined, { 'X-Admin-Key': KEY });
    const c1 = q1.json.cases?.[0];
    check('a line without an id gets a stable derived id (12 hex); bad lines are skipped', q1.json.cases?.length === 1 && /^[0-9a-f]{12}$/.test(c1.reports[0].id) && c1.reports[0].id === q2.json.cases[0].reports[0].id, q1.raw);
    check('a username with <script> comes out as plain JSON text, number masked 98xxxx3210', c1.username === '<script>alert(1)</script>' && c1.mobileMasked === '98xxxx3210' && !q1.raw.includes(sm), c1);
    const d1 = await call(S, '', 'POST', '/api/admin/mod/action', { uid: 'uSeedEvil000000', action: 'dismiss', reportIds: [c1.reports[0].id] }, { 'X-Admin-Key': KEY });
    check('dismiss works on an old line by its derived id', d1.status === 200 && d1.json.case.reports[0].status === 'dismissed', d1.raw);
    const mod = JSON.parse(fs.readFileSync(path.join(seedData, 'moderation.json'), 'utf8'));
    check('the decision is stored in moderation.json under that id', mod.reviewed[c1.reports[0].id]?.status === 'dismissed' && mod.reviewed[c1.reports[0].id].by === 'admin', mod.reviewed);
  }
} catch (e) {
  failed++; fails.push(`CRASH ${e.message}`); console.log(`FAIL  crashed: ${e.stack}`);
} finally {
  for (const k of kids) { try { k.kill(); } catch { /* gone */ } }
  hook.close();
}
console.log(`\n${passed} passed, ${failed} failed`);
if (fails.length) console.log(`FAILED:\n - ${fails.join('\n - ')}`);
process.exit(failed ? 1 : 0);

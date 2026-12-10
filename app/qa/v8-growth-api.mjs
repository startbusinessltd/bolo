// Phase 4 growth, server side: FEAT-030 certificate, FEAT-031 IELTS band, FEAT-032 friends / shared streak / quest.
// Run: node qa/v8-growth-api.mjs
// Part 1 starts the API on port 8953 (fresh temp data, AGE_GATE=1, CERTS/TRACKS/FRIENDS on, BOLO_TEST_LLM=stub, no SMS key:
// codes come back as devCode and nothing is sent; test numbers 90000xxxxx only).
// Part 2 starts it on 8954 with the switches off (every route 404, nothing else changes).
// Part 3 loads the modules in this process with a fake clock (shared streak over days, quest, invite expiry).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v8api-'));
const YEAR = new Date().getFullYear();
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 500)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);

const kids = [];
async function startApi(port, dataDir, extra) {
  const p = spawn(process.execPath, ['server/index.js'], { cwd: APP, stdio: ['ignore', 'ignore', 'pipe'], env: {
    ...process.env, PORT: String(port), DATA_DIR: dataDir, TTS_CACHE_DIR: path.join(dataDir, 'tts-cache'), AGE_GATE: '1', AGE_REQUIRE_KNOWN: '0',
    NODE_ENV: '', BOLO_TEST_LLM: 'stub', DB_MODE: 'json', MOD_WEBHOOK_URL: '', FAST2SMS_API_KEY: '', OTP_TEST_MOBILE: '', OTP_TEST_CODE: '',
    GROQ_API_KEY: 'demo-not-real', OPENROUTER_API_KEY: '', MITHI_URL: 'http://127.0.0.1:9', MITHI_FALLBACK_URL: '', VOICE_STREAMING: '0',
    PUBLIC_URL: 'https://bolo.example.test', CERTS: '', TRACKS: '', FRIENDS: '', ...extra } });
  let err = ''; p.stderr.on('data', (d) => { err += d; }); p.errText = () => err;
  kids.push(p);
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).status < 500) return p; } catch { /* not yet */ } await sleep(250); }
  throw new Error(`API on ${port} did not start (port busy? wait and retry): ${err.slice(0, 400)}`);
}
async function stop(p) { if (!p || p.exitCode !== null) return; const gone = new Promise((r) => p.once('exit', r)); p.kill(); await Promise.race([gone, sleep(5000)]); }

let API = '';
const json = async (r) => { try { return await r.json(); } catch { return null; } };
const call = (tok, url, body, method) => fetch(`${API}${url}`, { method: method || (body === undefined ? 'GET' : 'POST'), headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
let nextMobile = 9000011001;
async function signIn(mobile = String(nextMobile++)) {
  const s = await json(await call('', '/api/auth/otp/send', { mobile }));
  const v = await json(await call('', '/api/auth/otp/verify', { mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }));
  if (!v?.token) throw new Error('no token ' + JSON.stringify(v));
  return { token: v.token, mobile };
}
async function setAge(a, years) { const r = await call(a.token, '/api/me/age', { year: YEAR - years, month: 1 }); if (!r.ok) throw new Error('age ' + r.status); }
async function adult(username) { const a = await signIn(); await setAge(a, 30); if (username) { const r = await call(a.token, '/api/me', { username, avatar: 'a2' }); if (!r.ok) throw new Error('username ' + r.status + JSON.stringify(await json(r))); } return a; }
async function teenWithConsent(parentMobile) {
  const a = await signIn(); await setAge(a, 15);
  const s = await json(await call(a.token, '/api/me/consent/send', { parentMobile, declared: true, parentBirthYear: 1980 }));
  const v = await json(await call(a.token, '/api/me/consent/verify', { code: s?.devCode, textVersion: '2026-12-v2' }));
  if (v?.age?.consent !== 'given') throw new Error('consent ' + JSON.stringify(v));
  return a;
}
const answers = (marker = '') => [
  { role: 'assistant', content: 'Tell me about yourself.' }, { role: 'user', content: `I am a student from Pune and I like cricket ${marker}` },
  { role: 'assistant', content: 'What do you do on weekends?' }, { role: 'user', content: 'I play with my friends and watch movies' },
  { role: 'assistant', content: 'Where would you like to travel?' }, { role: 'user', content: 'I want to visit Japan one day' },
];
const words = (n, marker = '') => [{ role: 'assistant', content: 'Describe your home town.' }, { role: 'user', content: `${marker} ${Array.from({ length: n }, (_, i) => `word${i}`).join(' ')}` }];

try {
  // ============================================================ part 1
  const data1 = path.join(tmp, 'd1'); fs.mkdirSync(data1);
  await startApi(8953, data1, { CERTS: '1', TRACKS: '1', FRIENDS: '1' });
  API = 'http://127.0.0.1:8953';

  section('switch answer');
  check('GET /api/growth: all on', JSON.stringify(await json(await call('', '/api/growth'))) === JSON.stringify({ certs: true, tracks: true, friends: true }));

  section('FEAT-030 certificate');
  const A = await adult('RiverStone');
  let r = await call(A.token, '/api/cert/issue', {});
  check('no level check yet: 409 NO_LEVEL', r.status === 409 && (await json(r))?.error === 'NO_LEVEL', r.status);
  r = await call(A.token, '/api/assess', { transcript: answers('[[level:B2]]'), profile: { learnLang: 'en', goals: [] } });
  const lv = await json(r);
  check('assess answers B2 (stub)', lv?.level === 'B2', lv);
  r = await call(A.token, '/api/cert/issue', { level: 'C2', score: 160 });
  const c1 = (await json(r))?.cert;
  check('issued from the server\'s own result (body level ignored): B2', c1?.level === 'B2', c1);
  check('Bolo score inside the B2 band 85-109 (101 for these skills)', c1?.score === 101, c1?.score);
  check('ID is 8 safe characters, URL uses PUBLIC_URL', /^[A-HJ-NP-Z2-9]{8}$/.test(c1?.id || '') && c1?.url === `https://bolo.example.test/c/${c1?.id}`, c1);
  const again = (await json(await call(A.token, '/api/cert/issue', {})))?.cert;
  check('issuing again for the same level check gives the same certificate', again?.id === c1?.id);
  const got = await json(await call(A.token, '/api/cert'));
  check('GET /api/cert returns it, canIssue false', got?.cert?.id === c1.id && got.canIssue === false, got);
  const pub = await json(await call('', `/api/cert/check/${c1.id.slice(0, 4)}-${c1.id.slice(4).toLowerCase()}`));
  check('public check works without sign-in, dash and lower case accepted', pub?.level === 'B2' && pub.score === 101 && pub.newer === false, pub);
  check('public check holds no name, number or account id', !JSON.stringify(pub).includes(A.mobile) && !('name' in pub) && !('m' in pub), pub);
  const html = await (await fetch(`${API}/c/${c1.id}`)).text();
  check('check page: level, honest note, noindex, no number', html.includes('>B2<') && html.includes('not an official exam') && html.includes('noindex') && !html.includes(A.mobile));
  check('unknown ID: 404 page', (await fetch(`${API}/c/ABCDEFGH`)).status === 404);
  await call(A.token, '/api/assess', { transcript: answers('[[level:C1]]').slice(0, 4), profile: { learnLang: 'en' } });
  check('a level check with only 2 answers is not certificate material', (await json(await call(A.token, '/api/cert')))?.canIssue === false);
  await call(A.token, '/api/assess', { transcript: answers('[[level:B1]]'), profile: { learnLang: 'hi' } });
  const c2 = (await json(await call(A.token, '/api/cert/issue', {})))?.cert;
  check('a new level check gives a new certificate (B1, Hindi, 60-84)', c2 && c2.id !== c1.id && c2.level === 'B1' && c2.lang === 'hi' && c2.score >= 60 && c2.score <= 84, c2);
  check('the old one says a newer certificate exists', (await json(await call('', `/api/cert/check/${c1.id}`)))?.newer === true);
  const T0 = await signIn(); await setAge(T0, 15);
  check('13-17 without consent: certificate 403 CONSENT_REQUIRED', (await call(T0.token, '/api/cert/issue', {})).status === 403);

  section('FEAT-031 IELTS band');
  r = await call(A.token, '/api/track/band', { transcript: words(30) });
  check('fewer than 60 words: 400 TOO_SHORT', r.status === 400 && (await json(r))?.error === 'TOO_SHORT');
  const band = async (m) => json(await call(A.token, '/api/track/band', { transcript: words(70, m) }));
  let b = await band('[[band:6,6.5,6,6]]');
  check('mean 6.125 -> band 6.0, range 5.5-6.5', b?.band === 6 && b.low === 5.5 && b.high === 6.5 && b.tips?.length === 3, b);
  b = await band('[[band:6,6.5,6.5,6]]'); check('mean 6.25 -> 6.5', b?.band === 6.5, b);
  b = await band('[[band:7,7,7,6]]'); check('mean 6.75 -> 7.0', b?.band === 7, b);
  b = await band('[[band:5.3,5,5,5]]'); check('a criterion is rounded to a half band (5.3 -> 5.5)', b?.criteria?.fluency === 5.5 && b.band === 5, b);
  b = await band('[[band:10,6,6,6]]'); check('a criterion out of 1-9: degraded, no band', b?.degraded === true && !('band' in b), b);
  b = await band('[[bandfail]]'); check('AI failure: degraded, no band', b?.degraded === true, b);
  check('13-17 without consent: band 403', (await call(T0.token, '/api/track/band', { transcript: words(70) })).status === 403);
  check('signed out: 401', (await call('', '/api/track/band', { transcript: words(70) })).status === 401);

  section('FEAT-032 friends');
  const B = await adult('MoonRiver7');
  const inv = await json(await call(A.token, '/api/friends/invite', {}));
  check('invite: 10-character code and a /f/ link', /^[A-HJ-NP-Z2-9]{10}$/.test(inv?.code || '') && inv.url === `https://bolo.example.test/f/${inv.code}`, inv);
  check('tapping Invite again gives the same link', (await json(await call(A.token, '/api/friends/invite', {})))?.code === inv.code);
  const pv = await json(await call(B.token, `/api/friends/invite/${inv.code}`));
  check('preview shows the inviter\'s public name and avatar only', pv?.from?.name === 'RiverStone' && pv.from.avatar === 'a2' && pv.already === false && !JSON.stringify(pv).includes(A.mobile), pv);
  check('own invite: 400 SELF', (await call(A.token, '/api/friends/accept', { code: inv.code })).status === 400);
  check('unknown code: 404', (await call(B.token, '/api/friends/accept', { code: 'ABCDEFGHJK' })).status === 404);
  r = await call(B.token, '/api/friends/accept', { code: inv.code });
  const acc = await json(r);
  check('accept: friends now', r.ok && acc?.friends?.length === 1 && acc.friends[0].name === 'RiverStone', acc);
  check('accepting twice is harmless', (await json(await call(B.token, '/api/friends/accept', { code: inv.code })))?.already === true);
  await call(A.token, '/api/progress/event', { kind: 'session', id: 'v8-s-a1', seconds: 120 });
  let fl = await json(await call(B.token, '/api/friends'));
  let f = fl?.friends?.[0];
  check('only A practised today: shared streak 0, todayThem true', f?.shared?.streak === 0 && f.shared.todayThem === true && f.shared.todayMe === false, f);
  await call(B.token, '/api/progress/event', { kind: 'session', id: 'v8-s-b1', seconds: 120 });
  fl = await json(await call(A.token, '/api/friends'));
  f = fl?.friends?.[0];
  check('both practised today: shared streak 1', f?.shared?.streak === 1 && f.shared.todayMe && f.shared.todayThem, f);
  check('weekly quest: 1 of 4 days together, XP of both counted', f?.quest?.days === 1 && f.quest.daysGoal === 4 && f.quest.xp === 40 && f.quest.xpGoal === 300 && f.quest.done === false, f?.quest);
  check('friend row: name, avatar, own streak, week XP; no number anywhere', f?.name === 'MoonRiver7' && f.streak === 1 && f.weekXp === 20 && !JSON.stringify(fl).includes(B.mobile) && !JSON.stringify(fl).includes(A.mobile), f);

  section('FEAT-032 blocks and removal');
  const C = await adult('SunnyHill');
  const invC = await json(await call(C.token, '/api/friends/invite', {}));
  await call(A.token, '/api/friends/accept', { code: invC.code });
  check('A has two friends', (await json(await call(A.token, '/api/friends')))?.friends?.length === 2);
  const cUid = (await json(await call(C.token, '/api/me')))?.uid;
  await call(C.token, '/api/blocks', { uid: (await json(await call(A.token, '/api/me')))?.uid });
  check('C blocks A: the pair is gone for A', (await json(await call(A.token, '/api/friends')))?.friends?.every((x) => x.id !== cUid));
  check('the old link of the blocker is cancelled (404)', (await call(A.token, '/api/friends/accept', { code: invC.code })).status === 404);
  const invC2 = await json(await call(C.token, '/api/friends/invite', {}));
  check('blocked person cannot accept a new link either: 403 BLOCKED', (await json(await call(A.token, '/api/friends/accept', { code: invC2.code })))?.error === 'BLOCKED');
  const bUid = (await json(await call(B.token, '/api/me')))?.uid;
  await call(A.token, '/api/friends/remove', { id: bUid });
  check('remove: B gone for both', (await json(await call(A.token, '/api/friends')))?.friends?.length === 0 && (await json(await call(B.token, '/api/friends')))?.friends?.length === 0);
  check('remove cancels the remover\'s open links: B cannot re-accept the old one (404)', (await call(B.token, '/api/friends/accept', { code: inv.code })).status === 404);
  const invA2 = await json(await call(A.token, '/api/friends/invite', {}));
  const pvB = await json(await call(B.token, `/api/friends/invite/${invA2.code}`));
  check('removed person sees a new link from the remover as refused, no name', pvB?.problem === 'REMOVED' && pvB.from.name === '', pvB);
  r = await call(B.token, '/api/friends/accept', { code: invA2.code });
  check('removed person cannot come back on their own: 403 REMOVED', r.status === 403 && (await json(r))?.error === 'REMOVED');
  const invB2 = await json(await call(B.token, '/api/friends/invite', {}));
  r = await call(A.token, '/api/friends/accept', { code: invB2.code });
  check('the remover may bring them back (accepts the other\'s link)', r.ok && (await json(r))?.friends?.length === 1);
  await call(A.token, '/api/friends/remove', { id: bUid });

  section('FEAT-032 age not answered (AGE_GATE on)');
  const U = await signIn();
  const uCalls = await Promise.all([call(U.token, '/api/friends'), call(U.token, '/api/friends/invite', {}), call(U.token, `/api/friends/invite/${invA2.code}`), call(U.token, '/api/friends/accept', { code: invA2.code })]);
  const uBodies = await Promise.all(uCalls.map(json));
  check('unknown age: list, invite, preview and accept all 403 FRIENDS_AGE', uCalls.every((x) => x.status === 403) && uBodies.every((x) => x?.error === 'FRIENDS_AGE'), uBodies);
  check('unknown age never sees the inviter\'s name', !uBodies.some((x) => JSON.stringify(x).includes('RiverStone')));
  check('the adult\'s friends list is unchanged (no pair made)', (await json(await call(A.token, '/api/friends')))?.friends?.length === 0);

  section('FEAT-032 minors (AGE_GATE on)');
  const P = await adult(); const T = await teenWithConsent(P.mobile); const T2 = await teenWithConsent(String(nextMobile + 500));
  const invAdult = await json(await call(A.token, '/api/friends/invite', {}));
  const pvT = await json(await call(T.token, `/api/friends/invite/${invAdult.code}`));
  check('teen sees an adult stranger\'s invite as refused and learns nothing', pvT?.problem === 'FRIENDS_AGE' && pvT.from.name === '', pvT);
  check('teen cannot accept an adult stranger: 403 FRIENDS_AGE', (await json(await call(T.token, '/api/friends/accept', { code: invAdult.code })))?.error === 'FRIENDS_AGE');
  const invT = await json(await call(T.token, '/api/friends/invite', {}));
  check('adult stranger cannot accept a teen: 403 FRIENDS_AGE', (await json(await call(A.token, '/api/friends/accept', { code: invT.code })))?.error === 'FRIENDS_AGE');
  r = await call(T2.token, '/api/friends/accept', { code: invT.code });
  check('two teens with consent may be friends', r.ok, await json(r));
  r = await call(P.token, '/api/friends/accept', { code: invT.code });
  const pl = await json(r);
  check('the teen\'s own consenting parent may be friends', r.ok && pl?.friends?.length === 1, pl);
  check('a teen has no public name for friends', pl?.friends?.[0]?.name === '', pl?.friends?.[0]);
  check('teen without consent: friends 403 CONSENT_REQUIRED', (await json(await call(T0.token, '/api/friends')))?.error === 'CONSENT_REQUIRED');

  section('erase and export');
  const exp = await json(await call(A.token, '/api/account/export'));
  check('data export lists certificates and friends', exp?.certificates?.certificates?.length === 2 && Array.isArray(exp?.friends?.invites), { c: exp?.certificates, f: exp?.friends });
  r = await call(A.token, '/api/account/delete', {});
  check('account deleted', r.ok, r.status);
  check('its certificate check is gone (404)', (await call('', `/api/cert/check/${c2.id}`)).status === 404);
  const files = ['certs.json', 'friends.json'].map((n) => fs.existsSync(path.join(data1, n)) ? fs.readFileSync(path.join(data1, n), 'utf8') : '');
  check('certs.json and friends.json no longer hold the number', files.every((t) => !t.includes(A.mobile)), files.map((t) => t.length));
  check('its invite link is gone', (await call(B.token, `/api/friends/invite/${invAdult.code}`)).status >= 404);
  for (const k of kids.splice(0)) await stop(k);

  // ============================================================ part 2
  section('switches off');
  const data2 = path.join(tmp, 'd2'); fs.mkdirSync(data2);
  const api2 = await startApi(8954, data2, { FRIENDS: '1', AGE_GATE: '0' });   // FRIENDS=1 without the age gate must stay off
  API = 'http://127.0.0.1:8954';
  const Z = await signIn();
  check('GET /api/growth: all off', JSON.stringify(await json(await call('', '/api/growth'))) === JSON.stringify({ certs: false, tracks: false, friends: false }));
  const offs = await Promise.all([['/api/cert/issue', {}], ['/api/cert'], ['/api/track/band', { transcript: words(70) }], ['/api/friends'], ['/api/friends/invite', {}]].map(([u, bd]) => call(Z.token, u, bd).then((x) => x.status)));
  check('every growth route answers 404', offs.every((s) => s === 404), offs);
  check('/c/ and /f/ pages 404', (await fetch(`${API}/c/ABCDEFGH`)).status === 404 && (await fetch(`${API}/f/ABCDEFGHJK`)).status === 404);
  check('FRIENDS=1 with AGE_GATE off: friends stay off, one clear log line', /FRIENDS=1 is set but AGE_GATE is off/.test(api2.errText()), api2.errText().slice(0, 300));
  for (const k of kids.splice(0)) await stop(k);

  // ============================================================ part 3
  section('shared streak over days (fake clock, in process)');
  process.env.DATA_DIR = path.join(tmp, 'd3'); fs.mkdirSync(process.env.DATA_DIR);
  process.env.AGE_GATE = '0'; process.env.FRIENDS = '1';
  const { allUsers } = await import('../server/auth.js');
  const { profileOf: makeProfile } = await import('../server/community.js');
  const profileOf = (m) => { allUsers()[m] ||= { mobile: m, name: '', createdAt: Date.now() }; return makeProfile(m); };
  const { recordEvent } = await import('../server/progress.js');
  const fr = await import('../server/growth/friends.js');
  const DAYMS = 86400000;
  const mon = Date.parse('2026-11-30T06:00:00Z');                   // a Monday, 11:30 India time
  const x = '9000019001', y = '9000019002';
  profileOf(x); profileOf(y);
  const { code } = fr.makeInvite(x, mon);
  check('accept in process', fr.acceptInvite(y, code, mon).ok === true);
  let n = 0;
  const practise = (m, t, secs = 300) => recordEvent(m, { kind: 'session', id: `v8-f-${n++}`, seconds: secs }, t);
  for (let d = 0; d < 3; d++) { practise(x, mon + d * DAYMS); practise(y, mon + d * DAYMS + 3600000); }
  let me = fr.friendsOf(x, mon + 2 * DAYMS + 7200000)[0];
  check('three days both: shared streak 3', me?.shared?.streak === 3 && me.shared.best === 3, me?.shared);
  check('quest after 3 days: 3 of 4 days, not done', me?.quest?.days === 3 && me.quest.done === false, me?.quest);
  practise(x, mon + 3 * DAYMS);
  me = fr.friendsOf(y, mon + 3 * DAYMS + 7200000)[0];
  check('day 4 only one practised so far: streak still 3 (alive from yesterday)', me?.shared?.streak === 3 && me.shared.todayThem && !me.shared.todayMe, me?.shared);
  practise(y, mon + 3 * DAYMS + 9000000, 1800);
  me = fr.friendsOf(x, mon + 3 * DAYMS + 10000000)[0];
  check('day 4 both: streak 4; quest done (4 days, 300+ XP)', me?.shared?.streak === 4 && me.quest.done === true && me.questsDone === 1, { s: me?.shared, q: me?.quest });
  me = fr.friendsOf(x, mon + 6 * DAYMS)[0];
  check('two missed days break the shared streak (best kept)', me?.shared?.streak === 0 && me.shared.best === 4, me?.shared);
  practise(x, mon + 7 * DAYMS); practise(y, mon + 7 * DAYMS);
  me = fr.friendsOf(x, mon + 7 * DAYMS + 1000)[0];
  check('next Monday: new streak 1, new quest week starts at 1 day', me?.shared?.streak === 1 && me.quest.days === 1 && me.quest.done === false && me.questsDone === 1, { s: me?.shared, q: me?.quest });
  const old = fr.makeInvite(x, mon).code;
  check('an invite expires after 7 days', fr.acceptInvite('9000019003', old, mon + 8 * DAYMS).error === 'EXPIRED');
  check('the shared-streak days only count since they became friends', (() => { const z = '9000019004'; profileOf(z); practise(z, mon + 7 * DAYMS - 3 * DAYMS); const c = fr.makeInvite(z, mon + 7 * DAYMS).code; fr.acceptInvite(x, c, mon + 7 * DAYMS + 2000); const row = fr.friendsOf(z, mon + 7 * DAYMS + 3000)[0]; return row && row.shared.best === 0 && row.quest.days === 0; })());
  const w = '9000019011', v = '9000019012'; profileOf(w); profileOf(v);
  const { peekProfile } = await import('../server/community.js');
  peekProfile(v).banned = true;
  check('a banned account cannot accept: UNAVAILABLE', fr.acceptInvite(v, fr.makeInvite(w, mon).code, mon).error === 'UNAVAILABLE');
  check('…and cannot be added by others', fr.acceptInvite(w, fr.makeInvite(v, mon).code, mon).error === 'UNAVAILABLE');
  delete peekProfile(v).banned; peekProfile(v).suspendedUntil = Date.now() + DAYMS;
  check('a suspended account cannot accept: UNAVAILABLE', fr.acceptInvite(v, fr.makeInvite(w, Date.now()).code, Date.now()).error === 'UNAVAILABLE');
  peekProfile(v).suspendedUntil = 0;
  check('after the suspension ends it works', fr.acceptInvite(v, fr.makeInvite(w, Date.now()).code, Date.now()).ok === true);
} catch (e) {
  failed++; console.log('FAIL  run stopped:', e.stack || e.message);
} finally {
  for (const k of kids) await stop(k);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 300).unref();
}

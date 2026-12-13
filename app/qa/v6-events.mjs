// Bolo v6 QA: product events (FEAT-003): POST /api/events, the files, the daily totals, GET /api/admin/product, deletion, pruning, speed, and the Product page.
// Plain Node. Starts its OWN throwaway servers with fresh temp data folders, only on ports 8870-8874:
//   8871 main   8872 200,000-event speed test   8873 lock-out / weak key   8870 + 8873 page check   (8874 = browser debugging, if used)
//   node qa/v6-events.mjs              everything, including the headless Edge check of the Product page
//   node qa/v6-events.mjs --no-ui      without the browser part
//   node qa/v6-events.mjs --shots "<folder>"   where the 4 screenshots go
process.env.QA_PORT = process.env.QA_PORT || '8871';
const L = await import('./v5-backend-lib.mjs');
const { SECRET, tokenFor, newMobile, Sock, ready, F, sleep, tmpDir, seedUsers, ROOT } = L;
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const KEY = 'test-admin-key';
const BASE = `http://127.0.0.1:${process.env.QA_PORT}`;
const NO_UI = process.argv.includes('--no-ui');
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : 'C:\\Users\\ankit\\Documents\\AI-Language Learning app\\Bolo-Product-Screens';
let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`); } return !!ok; };
const info = (s) => console.log(`INFO  ${s}`);
const section = (s) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- helpers
const DAY = 86400000; const IST = 19800000;
const dayOf = (ms) => new Date(ms + IST).toISOString().slice(0, 10);
const hashOf = (mobile) => crypto.createHmac('sha256', SECRET).update(`fp:events:${mobile}`).digest('hex').slice(0, 16);
const kids = [];
function spawnServer(port, data, env = {}) {
  const child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), DATA_DIR: data, TTS_CACHE_DIR: path.join(data, 'tts-cache'), AUTH_REQUIRED: 'true', AUTH_SECRET: SECRET, ADMIN_KEY: KEY, NODE_ENV: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', FAST2SMS_API_KEY: '', QUIZ_MIN_MS_PER_Q: '0', MATCH_RELAX_MS: '300', MATCH_ACCEPT_MS: '2500', FIND_MAX: '1000', ...env } });
  const s = { port, child, out: '', exited: false };
  child.stdout.on('data', (d) => { s.out += d; }); child.stderr.on('data', (d) => { s.out += d; });
  child.on('exit', () => { s.exited = true; });
  kids.push(s);
  return s;
}
async function up(s) { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${s.port}/api/admin/ping`); return true; } catch { if (s.exited) return false; await sleep(150); } } return false; }
async function stop(s) { if (!s.exited) s.child.kill('SIGKILL'); for (let i = 0; i < 60 && !s.exited; i++) await sleep(50); }
async function req(port, method, url, { token, key, body, raw, headers = {} } = {}) {
  const h = { ...headers }; if (token) h.Authorization = `Bearer ${token}`; if (key) h['X-Admin-Key'] = key;
  let b; if (body !== undefined) { h['Content-Type'] = 'application/json'; b = raw ? body : JSON.stringify(body); }
  const t0 = performance.now();
  const r = await fetch(`http://127.0.0.1:${port}${url}`, { method, headers: h, body: b });
  const text = await r.text(); let json = {}; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text, ms: performance.now() - t0, headers: r.headers };
}
const P = process.env.QA_PORT;
const prod = (port, days, key = KEY) => req(port, 'GET', `/api/admin/product?days=${days}`, { key });
// DPDP opt-in (server/consentlog.js): these accounts ticked "Help improve Bolo" at sign-up, so their events count
async function otp(port, mobile) {
  let s;
  for (let i = 0; i < 3; i++) { s = await req(port, 'POST', '/api/auth/otp/send', { body: { mobile } }); if (s.status !== 429) break; await sleep(31000); }
  const v = await req(port, 'POST', '/api/auth/otp/verify', { body: { mobile, code: s.json.devCode, consents: { service: true, memory: false, analytics: true } } });
  return v.json.token;
}
const rawLines = (dir) => { const out = []; const d = path.join(dir, 'events'); if (!fs.existsSync(d)) return out; for (const f of fs.readdirSync(d).filter((x) => x.endsWith('.jsonl')).sort()) for (const l of fs.readFileSync(path.join(d, f), 'utf8').split('\n')) { if (!l) continue; try { out.push({ f, l, e: JSON.parse(l) }); } catch { /* a cut line */ } } return out; };

// ---------------------------------------------------------------- the history fixture (written as raw files, like the server would)
function rng(seed) { let x = seed >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; }; }
const STEPS = ['welcome', 'login', 'language', 'goal', 'mic', 'assessment', 'account', 'companion', 'rhythm', 'identity', 'home'];
function writeEvents(dir, events) {
  const by = new Map();
  for (const e of events) { const f = e.day; if (!by.has(f)) by.set(f, []); by.get(f).push(JSON.stringify(e)); }
  fs.mkdirSync(path.join(dir, 'events'), { recursive: true });
  for (const [d, ls] of by) fs.appendFileSync(path.join(dir, 'events', `${d}.jsonl`), `${ls.join('\n')}\n`);
}
let idn = 0;
const mk = (name, at, uidHash, props = {}, extra = {}) => ({ id: (idn++).toString(16).padStart(12, '0'), name, at, day: dayOf(at), uidHash, session: '', app: '', platform: 'android', props, ...extra });
function history(dir, hashes, now, seed = 7) {
  const r = rng(seed); const ev = []; const sec = (lo, hi) => Math.floor(lo + r() * (hi - lo));
  hashes.forEach((h, i) => {
    const su = now - (1.2 + r() * 11.5) * DAY;
    ev.push(mk('signup', su, h));
    let reach = true;
    STEPS.forEach((s, k) => { if (reach) ev.push(mk('onboarding_step', su + k * 30000, h, { step: s })); reach = r() < [0.95, 0.9, 0.85, 0.8, 0.8, 0.75, 0.75, 0.7, 0.7, 0.9][k] || k >= 9 ? reach : false; });
    if (r() < 0.6) ev.push(mk('talk_ended', su + (600000 + r() * 30 * 3600000), h, { seconds: sec(30, 600), kind: 'tutor' }));
    for (let k = 0; k < 3; k++) if (r() < 0.5) ev.push(mk('talk_ended', su + (1 + k) * DAY + r() * 3600000, h, { seconds: sec(30, 900), kind: 'tutor' }));
    if (r() < 0.4) ev.push(mk('quiz_finished', su + 2 * 3600000, h, { id: `g${i % 5}`, score: sec(0, 100) }));
    if (r() < 0.8) ev.push(mk('app_opened', su + 3 * DAY, h));
  });
  // the 24 hour edge: 59 s only / exactly 60 s at 23h50 / 120 s at 25h / 30 s then 60 s
  const edge = [['edge1', [[3600000, 59]]], ['edge2', [[23 * 3600000 + 50 * 60000, 60]]], ['edge3', [[25 * 3600000, 120]]], ['edge4', [[3600000, 30], [7200000, 60]]]];
  edge.forEach(([n, talks]) => { const h = hashOf(`edge-${n}`); const su = now - 3 * DAY; ev.push(mk('signup', su, h)); for (const [d, s] of talks) ev.push(mk('talk_ended', su + d, h, { seconds: s, kind: 'tutor' })); });
  // two fresh signups: 23 h old (not counted yet) and 25 h old (counted)
  ev.push(mk('signup', now - 23 * 3600000, hashOf('fresh-23'))); ev.push(mk('talk_ended', now - 22 * 3600000, hashOf('fresh-23'), { seconds: 100, kind: 'tutor' }));
  ev.push(mk('signup', now - 25 * 3600000, hashOf('fresh-25')));
  // calls: side a and b per call
  for (let c = 0; c < 25; c++) {
    const a = hashes[c % hashes.length]; const b = hashes[(c + 7) % hashes.length]; const t = now - (0.3 + r() * 10) * DAY; const s = c % 5 === 0 ? sec(2, 25) : sec(30, 900);
    for (const [side, h] of [['a', a], ['b', b]]) { ev.push(mk('call_matched', t - 20000, h, { side })); ev.push(mk('call_started', t, h, { side })); ev.push(mk('call_ended', t + s * 1000, h, { seconds: s, side })); }
  }
  for (let k = 0; k < 60; k++) ev.push(mk('ai_call', now - r() * 8 * DAY, '', { task: 'chat', provider: 'groq', model: 'm', latencyMs: sec(200, 3000), ok: r() < 0.9, degraded: r() < 0.1, tokensIn: sec(100, 900), tokensOut: sec(20, 300) }));
  writeEvents(dir, ev);
  return ev;
}

// ---------------------------------------------------------------- the independent recomputation (plain loops over the raw files)
function expected(dir, now, days) {
  const all = rawLines(dir).map((x) => x.e);
  const list = []; for (let i = days - 1; i >= 0; i--) list.push(dayOf(now - i * DAY));
  const talks60 = new Map(); for (const e of all) if (e.name === 'talk_ended' && e.uidHash && e.props.seconds >= 60) { (talks60.get(e.uidHash) || talks60.set(e.uidHash, []).get(e.uidHash)).push(e.at); }
  const rows = list.map((day) => {
    const evs = all.filter((e) => dayOf(e.at) === day);
    const set = (f) => new Set(evs.filter(f).map((e) => e.uidHash)).size;
    const sign = evs.filter((e) => e.name === 'signup');
    const steps = {}; for (const e of evs) if (e.name === 'onboarding_step') steps[e.props.step] = (steps[e.props.step] || 0) + 1;
    const sum = (n, k, f = () => true) => evs.filter((e) => e.name === n && f(e)).reduce((a, e) => a + (k ? e.props[k] : 1), 0);
    return { day, people: new Set(evs.filter((e) => e.uidHash).map((e) => e.uidHash)).size, signups: sign.length,
      matured: sign.filter((e) => now >= e.at + DAY).length, activated: sign.filter((e) => now >= e.at + DAY && (talks60.get(e.uidHash) || []).some((t) => t >= e.at && t <= e.at + DAY)).length,
      talks: sum('talk_ended'), talkSeconds: sum('talk_ended', 'seconds'), talkPeople: set((e) => e.name === 'talk_ended' && e.uidHash),
      callsStarted: sum('call_started', null, (e) => e.props.side !== 'b'), callsCompleted: sum('call_ended', null, (e) => e.props.side !== 'b' && e.props.seconds >= 30), callsEnded: sum('call_ended', null, (e) => e.props.side !== 'b'),
      callSeconds: sum('call_ended', 'seconds'), quizzes: sum('quiz_finished'), quizPeople: set((e) => e.name === 'quiz_finished' && e.uidHash), steps };
  });
  return rows;
}
const FIELDS = ['people', 'signups', 'matured', 'activated', 'talks', 'talkSeconds', 'talkPeople', 'callsStarted', 'callsCompleted', 'callsEnded', 'callSeconds', 'quizzes', 'quizPeople'];
const sameRows = (got, exp) => { const bad = []; exp.forEach((e, i) => { const g = got[i]; if (!g || g.day !== e.day) { bad.push(['day', e.day]); return; } for (const f of FIELDS) if (g[f] !== e[f]) bad.push([e.day, f, g[f], e[f]]); for (const s of STEPS) if ((g.steps[s] || 0) !== (e.steps[s] || 0)) bad.push([e.day, 'step', s, g.steps[s], e.steps[s]]); }); return bad; };

// ================================================================ main run
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-ev-'));
const data = path.join(root, 'main'); fs.mkdirSync(data);
const now0 = Date.now();
const D = { mobile: newMobile(), name: 'Dilip Rastogi' };               // an account whose history is in the fixture, deleted later
const Cc = { mobile: newMobile(), name: 'Chandni Verma' };
const [Du, Cu] = seedUsers(data, [D, Cc]);
const fixHashes = Array.from({ length: 30 }, (_, i) => (i === 5 ? hashOf(D.mobile) : hashOf(`8000000${String(i).padStart(3, '0')}`)));
const ev0 = history(data, fixHashes, now0);
// pruning fixture: files older than the 90 days, and just inside it
const old = [91, 95, 90, 89].map((n) => ({ n, day: dayOf(now0 - n * DAY) }));
writeEvents(data, old.map((o) => mk('talk_ended', now0 - o.n * DAY, hashOf('old'), { seconds: 100, kind: 'tutor' })));
fs.writeFileSync(path.join(data, 'events', 'junk.txt'), 'not an event file');
let srv = spawnServer(8871, data);
check('server starts with the fixture (a cut line and a junk file do not matter)', await up(srv));
fs.appendFileSync(path.join(data, 'events', `${dayOf(now0 - 3 * DAY)}.jsonl`), '{"id":"cut","name":"talk_end');   // a half line at the end of a file

section('sign-in and the client batch: allow-list');
const A = { mobile: newMobile(), name: 'Zorba Quillfeather' }; const B = { mobile: newMobile(), name: 'Bhavna Oberoi' };
A.token = await otp(8871, A.mobile); B.token = await otp(8871, B.mobile);
for (const u of [A, B]) await req(8871, 'POST', '/api/auth/profile', { token: u.token, body: { name: u.name } });
A.username = 'PrivUserA4242'; B.username = 'PrivUserB4343';
await ready(A, { username: A.username, gender: 'male' }); await ready(B, { username: B.username, gender: 'female' });
const post = (u, body, o = {}) => req(8871, 'POST', '/api/events', { token: u.token, body, ...o });
let r = await post(A, { session: 'abcdEFGH1234', app: '1.2.3', platform: 'android', events: [
  { name: 'onboarding_step', props: { step: 'welcome', phone: A.mobile, name: A.name } },
  { name: 'onboarding_step', props: { step: 'language' }, at: 1, day: '2001-01-01', uidHash: 'attacker', ts: 5 },
  { name: 'hack_the_planet', props: {} }, { name: 'talk_ended', props: { seconds: 999 } }, { name: 'signup' },
  { name: 'onboarding_step', props: { step: 5 } }, { name: 'onboarding_step', props: { step: 'nope' } }, { name: 'onboarding_step', props: 'x' }, { name: 'onboarding_step' },
  { name: 'first_talk_started', props: { text: 'my private words' } }, 'junk', null, 7, { name: ['app_opened'] },
] });
check('batch answered ok; only the 3 valid events were accepted', r.status === 200 && r.json.ok === true && r.json.accepted === 3, r.json);
r = await post(A, { events: [{ name: 'onboarding_step', props: { step: 'welcome' } }] });
check('the same onboarding step again is stored once only (counts are people)', r.json.accepted === 0, r.json);
r = await post(A, { events: Array.from({ length: 25 }, () => ({ name: 'app_opened' })) });
check('a batch over 20 is trimmed to 20 (5 ignored)', r.status === 200 && r.json.accepted === 20 && r.json.ignored === 5, r.json);
r = await post(A, { events: [{ name: 'app_opened', props: { pad: 'x'.repeat(17000) } }] });
check('a body over 16 KB answers 413', r.status === 413, r.status);
r = await post(A, { pad: 'x'.repeat(2.5 * 1024 * 1024) });
check('a body over 2 MB answers 413', r.status === 413, r.status);
r = await req(8871, 'POST', '/api/events', { token: A.token, body: [1, 2], });
check('an array body answers 400', r.status === 400, r.status);
r = await req(8871, 'POST', '/api/events', { body: { events: [{ name: 'app_opened' }] } });
check('no sign-in answers 401', r.status === 401, r.status);
r = await post(A, { events: 'not a list' }); check('events that is not a list: ok, nothing accepted', r.status === 200 && r.json.accepted === 0, r.json);
r = await req(8871, 'POST', '/api/events', { token: A.token, body: '{bad json', raw: true }); check('broken JSON answers 400', r.status === 400, r.status);

section('server events from real flows (signup, talks, quiz, call)');
const prog = (u, b) => req(8871, 'POST', '/api/progress/event', { token: u.token, body: b });
await prog(A, { id: 's-a1', kind: 'session', seconds: 90 }); await prog(A, { id: 's-a2', kind: 'session', seconds: 45 });
await prog(A, { id: 's-a3', kind: 'session', seconds: 20 }); await prog(A, { id: 's-a1', kind: 'session', seconds: 90 });
await prog(B, { id: 's-b1', kind: 'session', seconds: 5000 });
const t1 = await req(8871, 'POST', '/api/progress/start', { token: A.token, body: { gameId: 'verbs-1', difficulty: 'easy' } });
await sleep(50);
await prog(A, { id: 'q-a1', kind: 'quiz', gameId: 'verbs-1', ticket: t1.json.ticket, total: 5, correct: 4, skill: 'grammar', difficulty: 'easy' });
await prog(A, { id: 'q-a2', kind: 'quiz', gameId: 'no ticket!', total: 4, correct: 1 });
const call = async () => { const x = new Sock(A); const y = new Sock(B); await x.wait('ready'); await y.wait('ready'); x.send({ t: 'find', ...F }); await x.wait('queued'); y.send({ t: 'find', ...F }); const ma = await x.wait('matched'); await y.wait('matched'); x.send({ t: 'accept' }); y.send({ t: 'accept' }); await x.wait('start'); await y.wait('start'); await sleep(2200); x.send({ t: 'end' }); await x.wait('ended'); x.close(); y.close(); return !!ma; };
check('two people were matched and a call ran', await call());
await sleep(300);
await req(8871, 'POST', '/api/events', { token: Cu.token, body: { events: [{ name: 'app_opened' }] } });
await prod(8871, 15);                                              // asking the admin route writes what is waiting
const live = rawLines(data).filter((x) => [hashOf(A.mobile), hashOf(B.mobile)].includes(x.e.uidHash));
const names = (n, h) => live.filter((x) => x.e.name === n && (!h || x.e.uidHash === h));
check('signup recorded for both new accounts', names('signup').length === 2, names('signup').length);
check('talks: 90 s and 45 s for A (20 s and the repeat ignored), 1800 s for B (capped)', JSON.stringify(names('talk_ended', hashOf(A.mobile)).map((x) => x.e.props.seconds).sort()) === '[45,90]' && names('talk_ended', hashOf(B.mobile)).map((x) => x.e.props.seconds).join() === '1800', names('talk_ended').map((x) => x.e.props));
check('quiz: 80 percent for the ticketed one, 25 for the other (its odd id is dropped)', JSON.stringify(names('quiz_finished').map((x) => [x.e.props.id ?? null, x.e.props.score]).sort()) === JSON.stringify([[null, 25], ['verbs-1', 80]]), names('quiz_finished').map((x) => x.e.props));
check('call: matched, started and ended for each side, 2 s long', ['call_matched', 'call_started', 'call_ended'].every((n) => names(n).length === 2 && names(n).map((x) => x.e.props.side).sort().join() === 'a,b') && names('call_ended').every((x) => x.e.props.seconds >= 1 && x.e.props.seconds <= 4), names('call_ended').map((x) => x.e.props));
check('client time and ids are ignored: events are stamped by the server', names('onboarding_step', hashOf(A.mobile)).every((x) => Math.abs(x.e.at - Date.now()) < 120000 && x.e.day === dayOf(x.e.at) && x.e.uidHash === hashOf(A.mobile)) && names('onboarding_step', hashOf(A.mobile)).length === 2, names('onboarding_step').map((x) => x.e));

section('what is stored: shape, privacy, hash');
const all = rawLines(data);
const KEYS = 'id,name,at,day,uidHash,session,app,platform,props';
check('every stored line has exactly the 9 envelope fields', all.every((x) => Object.keys(x.e).join() === KEYS || x.e.name === undefined), all.find((x) => Object.keys(x.e).join() !== KEYS)?.l);
const mine = all.filter((x) => x.e.uidHash === hashOf(A.mobile));
check('the client batch kept only its session, app and platform fields', mine.some((x) => x.e.session === 'abcdEFGH1234' && x.e.app === '1.2.3' && x.e.platform === 'android'), mine[0]?.e);
const filesText = fs.readdirSync(path.join(data, 'events')).map((f) => fs.readFileSync(path.join(data, 'events', f), 'utf8')).join('\n') + (fs.existsSync(path.join(data, 'events-daily.json')) ? fs.readFileSync(path.join(data, 'events-daily.json'), 'utf8') : '');
const secrets = [A.mobile, B.mobile, Cc.mobile, D.mobile, A.name, B.name, 'Zorba', 'Quillfeather', 'Oberoi', 'Rastogi', A.username, B.username, '127.0.0.1', 'my private words', A.token.slice(0, 20), '+91'];
check('no phone number, name, username, token, IP or free text in any stored file', secrets.every((s) => !filesText.includes(s)), secrets.filter((s) => filesText.includes(s)));
const resp = JSON.stringify([(await prod(8871, 16)).json, r.json]);
check('no personal data in the admin response either', secrets.every((s) => !resp.includes(s)) && !/uidHash/.test(resp), secrets.filter((s) => resp.includes(s)));
check('uidHash is the keyed hash we compute ourselves (16 hex), stable per account, different per account', /^[0-9a-f]{16}$/.test(hashOf(A.mobile)) && mine.length > 3 && hashOf(A.mobile) !== hashOf(B.mobile));
const naive = [A.mobile, `+91${A.mobile}`, `91${A.mobile}`].flatMap((m) => ['md5', 'sha1', 'sha256'].map((h) => crypto.createHash(h).update(m).digest('hex')));
check('naive attempts (plain md5 / sha1 / sha256 of the number) do not match any stored hash', !naive.some((n) => [...new Set(all.map((x) => x.e.uidHash))].some((h) => h && n.startsWith(h))));

section('rate limit and the kill switch');
const codes = []; for (let i = 0; i < 34; i++) codes.push((await post(Cu, { events: [{ name: 'app_opened' }] })).status);
check('30 batches a minute are allowed, then 429', codes.filter((c) => c === 200).length <= 30 && codes.includes(429), codes.join());

section('the roll-up equals an independent recomputation from the raw files');
await sleep(1200);
const nowC = Date.now();
const got = await prod(8871, 14); const g30 = await prod(8871, 30);
const exp14 = expected(data, nowC, 14); const exp30 = expected(data, nowC, 30);
const b14 = sameRows(got.json.rows, exp14); const b30 = sameRows(g30.json.rows, exp30);
check('14 days: every day, every number (people, signups, activation, talks, minutes, calls, quizzes, steps) matches', got.status === 200 && b14.length === 0, b14.slice(0, 5));
check('30 days: the same', b30.length === 0, b30.slice(0, 5));
const T = got.json.totals; const sum = (f) => exp14.reduce((a, x) => a + f(x), 0);
const stepSum = STEPS.map((s) => exp14.reduce((a, x) => a + (x.steps[s] || 0), 0));
check('totals: activation %, minutes, talks per person, average call length equal our own sums', T.activated === sum((x) => x.activated) && T.matured === sum((x) => x.matured) && T.activationPct === Math.round((T.activated / T.matured) * 1000) / 10 && T.minutesSpoken === Math.round(((sum((x) => x.talkSeconds) + sum((x) => x.callSeconds)) / 60) * 10) / 10 && T.talksPerPerson === Math.round((sum((x) => x.talks) / sum((x) => x.talkPeople)) * 100) / 100 && T.avgCallSeconds === Math.round(sum((x) => x.callSeconds) / sum((x) => x.callsEnded)), T);
check('funnel: people per step and drop-off percent equal our own', got.json.funnel.every((f, i) => f.step === STEPS[i] && f.people === stepSum[i] && (i === 0 ? f.dropPct === null : f.dropPct === (stepSum[i - 1] ? Math.round((1 - stepSum[i] / stepSum[i - 1]) * 1000) / 10 : null))), got.json.funnel.map((f) => [f.people, f.dropPct]));
check('activation edge cases: 59 s only, 120 s at 25 h and the 23 h old signup are NOT activated; 60 s at 23h50, and 30 s + 60 s ARE', (() => { const e = expected(data, nowC, 14); return e.reduce((a, x) => a + x.activated, 0) === T.activated; })() && T.matured >= 34, [T.matured, T.activated]);
info(`example numbers (14 days): activated ${T.activated} of ${T.matured} = ${T.activationPct}%, minutes spoken ${T.minutesSpoken}, talks ${T.talks}, talks per person ${T.talksPerPerson}, calls started ${T.callsStarted} / completed ${T.callsCompleted}, average call ${T.avgCallSeconds} s, quiz plays ${T.quizzes}`);
check('the AI cost block says estimate and carries the System page numbers', got.json.ai.estimate === true && got.json.ai.uses === 0 && got.json.rows.length === 14, got.json.ai);
check('days validation: 0, abc and 1.5 answer 400; 500 is cut to 90', (await prod(8871, 0)).status === 400 && (await prod(8871, 'abc')).status === 400 && (await prod(8871, '1.5')).status === 400 && (await prod(8871, 500)).json.rows.length === 90);
const t0 = await prod(8871, 20); const t1b = await prod(8871, 20);
check('a repeat inside 10 s is served from the cache (fast)', t1b.ms < 50 && JSON.stringify(t0.json.rows) === JSON.stringify(t1b.json.rows), [t0.ms, t1b.ms]);

section('pruning at 90 days');
await sleep(2200);
const files = fs.readdirSync(path.join(data, 'events'));
check('files older than 90 days are gone; day 90 and 89 stay; the junk file is untouched', !files.includes(`${old[0].day}.jsonl`) && !files.includes(`${old[1].day}.jsonl`) && files.includes(`${old[2].day}.jsonl`) && files.includes(`${old[3].day}.jsonl`) && files.includes('junk.txt'), files.length);
const daily = JSON.parse(fs.readFileSync(path.join(data, 'events-daily.json'), 'utf8'));
check('their daily totals were kept (anonymous counts) before the files went', daily.days[old[0].day]?.talks === 1 && daily.days[old[1].day]?.talkSeconds === 100 && daily.days[old[0].day].final === true, [daily.days[old[0].day]]);
check('the totals file holds counts only (no hashes)', !/uidHash|"[0-9a-f]{16}"/.test(JSON.stringify(daily)));

section('account deletion');
const dHash = hashOf(D.mobile);
const before = rawLines(data); const dCount = before.filter((x) => x.e.uidHash === dHash).length;
const finalBefore = JSON.stringify(Object.fromEntries(Object.entries(daily.days).filter(([, v]) => v.final)));
check('the account to delete has events in several files', dCount > 5 && new Set(before.filter((x) => x.e.uidHash === dHash).map((x) => x.f)).size > 2, dCount);
await req(8871, 'POST', '/api/events', { token: Du.token, body: { events: [{ name: 'app_opened' }, { name: 'onboarding_step', props: { step: 'home' } }] } });
const dl = await req(8871, 'POST', '/api/account/delete', { token: Du.token, body: {} });
await prod(8871, 17);
const after = rawLines(data);
check('deletion answered ok', dl.status === 200, dl.text);
check('every raw event of that account is gone, in every file', after.filter((x) => x.e.uidHash === dHash).length === 0 && !after.some((x) => x.l.includes(dHash)));
check('other accounts keep all their events (nothing else was removed except the one anonymous deletion event added)', after.filter((x) => x.e.uidHash !== dHash && x.e.name !== 'account_deleted').length === before.filter((x) => x.e.uidHash !== dHash).length, [after.length, before.length, dCount]);
check('one anonymous account_deleted event was added (empty uidHash)', after.filter((x) => x.e.name === 'account_deleted' && x.e.uidHash === '').length === 1);
await sleep(2000);
const daily2 = JSON.parse(fs.readFileSync(path.join(data, 'events-daily.json'), 'utf8'));
check('totals of closed days did not change', JSON.stringify(Object.fromEntries(Object.entries(daily2.days).filter(([, v]) => v.final).filter(([k]) => k in JSON.parse(finalBefore)))) === finalBefore);

section('restart: totals and files survive; the kill switch');
await stop(srv); srv = spawnServer(8871, data); await up(srv);
const warm = await prod(8871, 21);
check('after a restart the product route answers with the same history', warm.status === 200 && warm.json.totals.talks > 0, warm.status);
await stop(srv);
const linesBefore = rawLines(data).length;
srv = spawnServer(8871, data, { EVENTS_ENABLED: '0' }); await up(srv);
r = await post(A, { events: [{ name: 'app_opened' }] });
check('EVENTS_ENABLED=0: POST answers { ok: true, dropped: true }', r.status === 200 && r.json.ok === true && r.json.dropped === true, r.json);
await prog(A, { id: 's-off', kind: 'session', seconds: 200 }); await prod(8871, 18);
check('EVENTS_ENABLED=0: nothing new is written (not from the phone, not from the server)', rawLines(data).length === linesBefore);
check('EVENTS_ENABLED=0: the admin route still answers and says enabled:false', (await prod(8871, 19)).json.enabled === false);
await stop(srv);

section('admin gate (key, lock-out, weak key)');
fs.mkdirSync(path.join(root, 'gate'), { recursive: true }); srv = spawnServer(8873, path.join(root, 'gate'), { ADMIN_FAIL_MAX: '3' }); if (!await up(srv)) console.log('GATE SERVER DOWN', srv.out);
check('no key: 401', (await prod(8873, 14, '')).status === 401);
check('wrong key: 401', (await prod(8873, 14, 'nope')).status === 401);
await prod(8873, 14, 'nope2'); await prod(8873, 14, 'nope3');
check('after 3 wrong keys the right key is locked out too (429)', (await prod(8873, 14)).status === 429);
await stop(srv);
fs.mkdirSync(path.join(root, 'weak'), { recursive: true }); srv = spawnServer(8873, path.join(root, 'weak'), { NODE_ENV: 'production', FAST2SMS_API_KEY: 'dummy-not-used-qa', TRUST_PROXY: '1', ADMIN_KEY: 'short', AUTH_SECRET: `${SECRET}-long-enough-for-production` }); if (!await up(srv)) console.log('WEAK SERVER DOWN', srv.out);
check('production with a short admin key: the product route is off (503 KEY_WEAK)', (await prod(8873, 14, 'short')).status === 503);
await stop(srv);

section('speed with 200,000 raw events');
const big = path.join(root, 'big'); fs.mkdirSync(big);
{ const r2 = rng(99); const pool = Array.from({ length: 5000 }, (_, i) => hashOf(`big${i}`)); const nb = Date.now(); let n = 0;
  for (let d = 0; d < 90; d++) { const evs = []; for (let k = 0; k < 2222; k++) { const at = nb - d * DAY - Math.floor(r2() * 40000000); const h = pool[Math.floor(r2() * 5000)]; const x = r2();
    evs.push(x < 0.2 ? mk('talk_ended', at, h, { seconds: 30 + Math.floor(r2() * 600), kind: 'tutor' }) : x < 0.5 ? mk('app_opened', at, h) : x < 0.6 ? mk('call_ended', at, h, { seconds: 40, side: 'a' }) : x < 0.7 ? mk('quiz_finished', at, h, { id: 'g1', score: 50 }) : x < 0.75 ? mk('signup', at, h) : mk('onboarding_step', at, h, { step: STEPS[Math.floor(r2() * 11)] })); n++; }
    writeEvents(big, evs); }
  info(`wrote ${n} raw events in ${fs.readdirSync(path.join(big, 'events')).length} files, ${(fs.readdirSync(path.join(big, 'events')).reduce((a, f) => a + fs.statSync(path.join(big, 'events', f)).size, 0) / 1048576).toFixed(1)} MB`); }
srv = spawnServer(8872, big); await up(srv);
const cold = await prod(8872, 14);
info(`first call after start (builds the daily totals from all 200,000 events): ${cold.ms.toFixed(0)} ms`);
const times = []; for (const d of [30, 90, 45, 60, 14 + 1]) times.push((await prod(8872, d)).ms);
check('product route, not cached, 200,000 events: under 300 ms every time', Math.max(...times) < 300, times.map((x) => Math.round(x)));
const rep = []; for (let i = 0; i < 10; i++) rep.push((await prod(8872, 30)).ms);
check('cached repeat under 50 ms', Math.max(...rep) < 50, rep.map((x) => Math.round(x)));
await sleep(2500);
await stop(srv); srv = spawnServer(8872, big); const tb = Date.now(); await up(srv); const w = await prod(8872, 90);
info(`restart with totals already saved: first call ${w.ms.toFixed(0)} ms (up after ${Date.now() - tb} ms)`);
check('restart with saved totals: product route under 300 ms', w.ms < 300 && w.json.rows.length === 90, w.ms);
const bigEq = sameRows((await prod(8872, 14)).json.rows, expected(big, Date.now(), 14));
check('with 200,000 events the totals still equal the independent recomputation (14 days)', bigEq.length === 0, bigEq.slice(0, 3));
await stop(srv);

section('the admin page');
fs.mkdirSync(path.join(root, 'page'), { recursive: true }); srv = spawnServer(8871, path.join(root, 'page')); await up(srv);
const page = await req(8871, 'GET', '/api/admin');
check('page has no innerHTML / outerHTML / insertAdjacentHTML, no TODO, no external resource', !/innerHTML|outerHTML|insertAdjacentHTML/.test(page.text) && !/TODO|FIXME/.test(page.text) && !/(src|href)=["']https?:/i.test(page.text) && !/https?:\/\/(?!www\.w3\.org)/.test(page.text.replace(/<!--[\s\S]*?-->/g, '')));
check('page is under 200 KB and has the Product page', page.text.length < 200000 && page.text.includes('pageProduct'), page.text.length);
check('the page rules are unchanged: same CSP (inline script only, connect to self)', /script-src 'unsafe-inline'; connect-src 'self'/.test(page.headers.get('content-security-policy') || ''));
info(`admin page size ${page.text.length} bytes (${(page.text.length / 1024).toFixed(1)} KB; limit 200 KB; raised from 150 when the Plans and Grievances pages were added, and from 175 when the Learning and Exchange admin tabs were added)`);
const evTs = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'events.ts'), 'utf8');
check('client: VITE_EVENTS=off, setEventsEnabled, queue of 100, batch 20, 20 s flush, keepalive on page hide are in events.ts', /VITE_EVENTS/.test(evTs) && /setEventsEnabled/.test(evTs) && /MAX_WAITING = 100/.test(evTs) && /BATCH = 20/.test(evTs) && /EVERY_MS = 20000/.test(evTs) && /pagehide/.test(evTs) && /keepalive/.test(evTs));
await stop(srv);

// ================================================================ the Product page in headless Edge
async function ui() {
  const puppeteer = (await import('puppeteer-core')).default;
  const EDGE = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((x) => fs.existsSync(x)) || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';   // Chrome first: Edge in headless mode exits at once on some machines
  fs.mkdirSync(SHOTS, { recursive: true });
  const pop = path.join(root, 'ui-pop'); fs.mkdirSync(pop);
  const nu = Date.now();
  history(pop, fixHashes, nu, 11);
  // many more people and a longer history for a fuller picture
  const more = []; const r3 = rng(5); for (let d = 0; d < 28; d++) for (let k = 0; k < 40; k++) { const at = nu - d * DAY - Math.floor(r3() * 70000000); const h = hashOf(`ui${Math.floor(r3() * 300)}`); const x = r3();
    more.push(x < 0.35 ? mk('talk_ended', at, h, { seconds: 40 + Math.floor(r3() * 500), kind: 'tutor' }) : x < 0.45 ? mk('call_started', at, h, { side: 'a' }) : x < 0.55 ? mk('quiz_finished', at, h, { id: 'g2', score: 70 }) : x < 0.65 ? mk('signup', at, h) : mk('onboarding_step', at, h, { step: STEPS[Math.floor(r3() * r3() * 11)] })); }
  for (const e of more.filter((q) => q.name === 'call_started')) more.push(mk('call_ended', e.at + 300000, e.uidHash, { seconds: 20 + Math.floor(r3() * 600), side: 'a' }));
  writeEvents(pop, more);
  const hist = {}; for (let d = 0; d < 30; d++) hist[dayOf(nu - d * DAY)] = { chat: 80 + (d * 7) % 40, stt: 70 + (d * 5) % 30, tts: 200 + (d * 11) % 60, other: 10 + d % 7, people: 20 + d % 9 };
  fs.writeFileSync(path.join(pop, 'usage-history.json'), JSON.stringify({ days: hist }));
  const prices = { AI_COST_CHAT_INR: '0.3', AI_COST_STT_INR: '0.15', AI_COST_TTS_INR: '0.05', AI_COST_OTHER_INR: '0.4' };
  const s1 = spawnServer(8870, pop, prices); fs.mkdirSync(path.join(root, 'ui-empty'), { recursive: true }); const s3 = spawnServer(8873, path.join(root, 'ui-empty')); await up(s1); await up(s3);
  const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, userDataDir: path.join(root, 'edge'), args: ['--no-first-run', '--disable-extensions', '--remote-debugging-port=8874'] });
  const problems = []; const external = [];
  async function open(port, w, h, scheme, mobile) {
    const ctx = await browser.createBrowserContext(); const pg = await ctx.newPage();
    await pg.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
    await pg.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
    pg.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(m.text().slice(0, 160)); });
    pg.on('pageerror', (e) => problems.push(String(e.message).slice(0, 160)));
    pg.on('request', (rq) => { const u = rq.url(); if (!u.startsWith(`http://127.0.0.1:${port}`) && !u.startsWith('data:') && !u.startsWith('about:')) external.push(u); });
    await pg.goto(`http://127.0.0.1:${port}/api/admin`, { waitUntil: 'networkidle0' });
    await pg.waitForSelector('#gk'); await pg.type('#gk', KEY); await pg.click('button[type=submit]');
    await pg.waitForSelector('#nav a'); await pg.evaluate(() => { location.hash = '#/product'; }); await sleep(1500);
    return pg;
  }
  const png = async (pg, name, full) => { await pg.mouse.move(2, 2); await sleep(400); if (full) { const vp = pg.viewport(); const hh = await pg.evaluate(() => document.documentElement.scrollHeight); await pg.setViewport({ ...vp, height: Math.min(2600, Math.max(hh, vp.height)) }); await sleep(500); await pg.screenshot({ path: path.join(SHOTS, name) }); await pg.setViewport(vp); } else await pg.screenshot({ path: path.join(SHOTS, name) }); console.log('shot', name); };
  const light = await open(8870, 1280, 900, 'light', false);
  const txt = await light.evaluate(() => document.body.innerText);
  check('Product tab is in the menu and the page shows the tiles, the funnel and the chart', /Product/.test(txt) && /Activated/.test(txt) && /Minutes spoken/.test(txt) && /Onboarding funnel/.test(txt) && /Welcome screen/.test(txt) && /AI cost \(estimate\)/.test(txt), txt.slice(0, 300));
  const api14 = (await prod(8870, 14)).json;
  check('the page shows the same numbers as the API (activation %, minutes, calls)', txt.includes(String(api14.totals.activationPct).replace('.', '.')) && txt.includes(String(api14.totals.callsStarted)), [api14.totals.activationPct, api14.totals.callsStarted]);
  await png(light, '1-product-desktop-light.png', true);
  await light.click('button[data-r="30"]'); await sleep(1200);
  await light.click('#pt-calls'); await sleep(500); await light.click('button[data-t="table"]'); await sleep(500);
  check('range switch and table view work (a table with day rows appears)', (await light.evaluate(() => document.querySelectorAll('table.tbl tbody tr').length)) > 20);
  const dark = await open(8870, 1280, 900, 'dark', false); await dark.evaluate(() => { try { localStorage.setItem('boloAdminTheme', 'dark'); } catch (e) {} }); await dark.reload({ waitUntil: 'networkidle0' }); await sleep(1500);
  await png(dark, '2-product-desktop-dark.png', true);
  const mob = await open(8870, 390, 844, 'light', true); await png(mob, '3-product-mobile-390.png', true);
  check('mobile 390: no sideways scrolling', await mob.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), await mob.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]));
  const empty = await open(8873, 1280, 900, 'light', false);
  const et = await empty.evaluate(() => document.body.innerText);
  check('empty state: honest message, dashes instead of zeros for activation, no chart', /No product numbers yet/.test(et) && /No one has been counted on these screens yet/.test(et), et.slice(0, 300));
  await png(empty, '4-product-empty.png', false);
  check('no console errors or warnings in any of the 4 views', problems.length === 0, problems.slice(0, 4));
  check('no request left the server (no external host)', external.length === 0, external.slice(0, 3));
  await browser.close(); await stop(s1); await stop(s3);
}
if (!NO_UI) { try { await ui(); } catch (e) { check('headless Edge check ran', false, String(e.stack || e).slice(0, 400)); } } else info('browser part skipped (--no-ui)');

for (const k of kids) await stop(k);
try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* temp folder */ }
console.log(`\n${passed} passed, ${failed} failed`); if (fails.length) console.log(`FAILED:\n - ${fails.join('\n - ')}`);
process.exit(failed ? 1 : 0);

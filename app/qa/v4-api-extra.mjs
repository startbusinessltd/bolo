// Bolo v4 — independent QA API cases (the ones qa/v4-api.mjs does not cover).
// Self-contained: starts its own throwaway API (temp DATA_DIR outside the project, AUTH_REQUIRED=true), runs, stops it.
//   node qa/v4-api-extra.mjs            (from the app folder)
// Lines are PASS / FAIL / INFO. FAIL = behaviour that is a bug or a contract deviation; see qa/V4-QA-REPORT.md.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.QA_PORT || 18988);
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = 'qa-secret-' + crypto.randomBytes(8).toString('hex');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-qa-extra-'));
const MIN_Q = 20;                                          // ms per question before a game ticket pays (2000 in production)
const srv = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, AUTH_REQUIRED: 'true', AUTH_SECRET: SECRET, MATCH_RELAX_MS: '2500', MATCH_ACCEPT_MS: '4000', QUIZ_MIN_MS_PER_Q: String(MIN_Q), NODE_ENV: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', FAST2SMS_API_KEY: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
let srvLog = ''; srv.stdout.on('data', (d) => { srvLog += d; }); srv.stderr.on('data', (d) => { srvLog += d; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 40; i++) { try { await fetch(BASE + '/api/health'); break; } catch { await sleep(250); } }

let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { const d = detail ? `  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''; if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}${d}`); } return !!ok; };
const info = (s) => console.log(`INFO  ${s}`);
const section = (s) => console.log(`\n== ${s}`);

async function http(tok, method, url, body, raw) {
  const headers = {};
  if (tok) headers.Authorization = `Bearer ${tok}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + url, { method, headers, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json: json || {}, text };
}
const get = (t, u) => http(t, 'GET', u);
const post = (t, u, b = {}) => http(t, 'POST', u, b);
let mobileSeq = 0;
async function account(name, id = {}) {
  const mobile = `98${String(Date.now() % 1e6).padStart(6, '0')}${String(mobileSeq++).padStart(2, '0')}`;
  const s = await post(null, '/api/auth/otp/send', { mobile });
  const v = await post(null, '/api/auth/otp/verify', { mobile, code: s.json.devCode });
  const u = { mobile, name, token: v.json.token };
  if (name) await post(u.token, '/api/auth/profile', { name });
  if (Object.keys(id).length) { const m = await post(u.token, '/api/me', id); if (m.status !== 200) throw new Error('setup ' + m.text); }
  u.uid = (await get(u.token, '/api/me')).json.uid;
  return u;
}
class Sock {
  constructor(tok) {
    this.frames = []; this.closed = false; this.code = 0;
    this.ws = new WebSocket(BASE.replace('http', 'ws') + '/api/ws');
    this.ws.on('message', (raw) => { try { this.frames.push(JSON.parse(raw.toString())); } catch { this.frames.push({ t: '?' }); } });
    this.ws.on('close', (c) => { this.closed = true; this.code = c; }); this.ws.on('error', () => {});
    this.open = new Promise((r) => { this.ws.once('open', () => r(true)); this.ws.once('close', () => r(false)); this.ws.once('error', () => r(false)); });
    if (tok) this.open.then((ok) => ok && this.send({ t: 'auth', token: tok }));
  }
  send(o) { if (this.ws.readyState === 1) this.ws.send(typeof o === 'string' || Buffer.isBuffer(o) ? o : JSON.stringify(o)); }
  async wait(t, ms = 3000, from = 0) { const end = Date.now() + ms; for (;;) { const f = this.frames.slice(from).find((x) => x.t === t); if (f) return f; if (Date.now() > end || this.closed) return null; await sleep(20); } }
  has(t, from = 0) { return this.frames.slice(from).some((x) => x.t === t); }
  mark() { return this.frames.length; }
  close() { try { this.ws.close(); } catch { /* closed */ } }
}
const F = { lang: 'en', level: 'B1', pref: 'any', mode: 'talk' };
/** Play one game the way the app does: ticket at the start, the result after the least time the server accepts. */
async function play(tok, { correct, total, difficulty = 'easy', gameId = 'grammar', id, ...rest }) {
  const ticket = (await post(tok, '/api/progress/start', { gameId, difficulty })).json.ticket;
  await sleep(total * MIN_Q + 40);
  return (await post(tok, '/api/progress/event', { id: id || `g-${Date.now()}-${Math.random()}`, kind: 'quiz', gameId, ticket, correct, total, ...rest })).json;
}
const forge = (payload) => { const body = Buffer.from(JSON.stringify(payload)).toString('base64url'); return `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`; };

try {
  // ------------------------------------------------------------------ accounts
  const A = await account('Raghavendra Kulkarni', { username: 'CalmFalcon11', gender: 'male', adult: true });
  const B = await account('Fatima Sheikh', { username: 'BraveLotus22', gender: 'female', adult: true });
  const C = await account('Devendra Chauhan', { username: 'SwiftTiger33', gender: 'male', adult: true });

  section('tokens: signed out, forged, expired, tampered');
  {
    const X = await account('Signout Person', { username: 'JollyRobin44', gender: 'other', adult: true });
    const ws = new Sock(X.token); const ready = await ws.wait('ready');
    check('socket authenticates before sign-out', !!ready);
    const so = await post(X.token, '/api/auth/signout');
    check('sign-out answers ok', so.status === 200);
    for (const [m, u] of [['GET', '/api/me'], ['GET', '/api/progress'], ['GET', '/api/leaderboard'], ['GET', '/api/plan'], ['GET', '/api/blocks'], ['GET', '/api/rtc/config'], ['GET', '/api/voices']]) {
      const r = await http(X.token, m, u); check(`signed-out token rejected: ${m} ${u}`, r.status === 401, r.status);
    }
    const ws2 = new Sock(X.token); await ws2.wait('error', 2000); check('signed-out token rejected on a NEW socket (error AUTH + close)', ws2.frames[0]?.code === 'AUTH');
    // the socket that was authenticated BEFORE the sign-out
    const k = ws.mark(); ws.send({ t: 'find', ...F }); const q = await ws.wait('queued', 1500, k);
    check('socket opened before sign-out is cut off after sign-out (must not be able to join the queue)', !q, q ? 'still got {t:"queued"} after /api/auth/signout' : '');
    ws.close(); ws2.close();
    const now = Math.floor(Date.now() / 1000);
    check('forged token with a wrong signature -> 401', (await get(forge({ m: A.mobile, v: 0, iat: now, exp: now + 999 }).replace(/.$/, 'x'), '/api/me')).status === 401);
    check('expired token (valid signature) -> 401', (await get(forge({ m: A.mobile, v: 0, iat: now - 1000, exp: now - 10 }), '/api/me')).status === 401);
    check('valid signature for an unknown account -> 401', (await get(forge({ m: '9000000000', v: 0, iat: now, exp: now + 999 }), '/api/me')).status === 401);
    check('token with payload swapped to another mobile (old signature) -> 401', (await get(Buffer.from(JSON.stringify({ m: B.mobile, v: 0, iat: now, exp: now + 999 })).toString('base64url') + '.' + A.token.split('.')[1], '/api/me')).status === 401);
    for (const t of ['', 'x', 'a.b', 'a.b.c', '.'.repeat(50), 'A'.repeat(5000)]) { const r = await fetch(BASE + '/api/me', { headers: { Authorization: 'Bearer ' + t } }); if (r.status !== 401) check(`garbage token "${t.slice(0, 8)}" -> 401`, false, r.status); }
    check('garbage tokens -> 401', true);
  }

  section('every v4 endpoint without a token -> 401');
  for (const [m, u] of [['GET', '/api/me'], ['POST', '/api/me'], ['GET', '/api/username/suggest'], ['GET', '/api/blocks'], ['POST', '/api/blocks'], ['POST', '/api/blocks/remove'], ['POST', '/api/reports'], ['POST', '/api/calls/feedback'], ['GET', '/api/rtc/config'], ['GET', '/api/progress'], ['POST', '/api/progress/event'], ['POST', '/api/progress/import'], ['GET', '/api/leaderboard'], ['GET', '/api/plan'], ['POST', '/api/plan/refresh'], ['POST', '/api/plan/done'], ['GET', '/api/voices'], ['POST', '/api/chat'], ['POST', '/api/tts'], ['POST', '/api/generate']]) {
    const r = await http(null, m, u, m === 'POST' ? {} : undefined);
    check(`no token: ${m} ${u} -> 401`, r.status === 401 && r.json.error === 'SIGN_IN', `${r.status} ${r.text.slice(0, 60)}`);
  }

  section('public endpoints leak nothing sensitive');
  {
    const h = await get(null, '/api/health');
    info('GET /api/health -> ' + h.text);
    check('/api/health has no mobile, secret or key', !/\d{10}|secret|key|token/i.test(h.text));
    check('/api/health does not expose operational counters publicly (users online, queue, tts stats)', !('community' in h.json) && !('tts' in h.json), 'exposes ' + Object.keys(h.json).join(','));
    const nf = await get(null, '/api/nope'); check('unknown route answers without a stack trace', !/node_modules|at \w+ \(|[A-Z]:\\/.test(nf.text), nf.text.slice(0, 120));
  }

  section('malformed and oversized bodies');
  {
    const r1 = await http(A.token, 'POST', '/api/me', '{"username": ', true);
    check('malformed JSON -> 400', r1.status === 400, r1.status);
    check('malformed JSON answer is JSON {error} (contract: errors are { error: CODE })', !!r1.json.error, r1.text.slice(0, 160).replace(/\s+/g, ' '));
    check('malformed JSON answer does not leak server file paths / stack trace', !/node_modules|[A-Z]:\\|\/server\//.test(r1.text), (r1.text.match(/at [^<]+/) || [''])[0].slice(0, 140));
    const big = JSON.stringify({ interests: ['x'.repeat(3 * 1024 * 1024)] });
    const r2 = await http(A.token, 'POST', '/api/me', big, true);
    check('3 MB body -> 413', r2.status === 413, r2.status);
    check('413 answer is JSON {error} without stack trace', !!r2.json.error && !/node_modules|[A-Z]:\\/.test(r2.text), r2.text.slice(0, 160).replace(/\s+/g, ' '));
    for (const [name, body] of [['array body', []], ['null body', null], ['string body', '"hi"'], ['number', 5]]) {
      const r = await http(A.token, 'POST', '/api/progress/event', typeof body === 'string' ? body : JSON.stringify(body), true);
      check(`progress/event ${name} -> 400, not 500`, r.status === 400, r.status);
    }
    const r3 = await post(A.token, '/api/me', { interests: Array.from({ length: 500 }, (_, i) => 'interest' + i + '<script>') });
    check('500 interests are cut to 12 and stripped of < >', r3.status === 200 && r3.json.interests.length === 12 && !/[<>]/.test(r3.json.interests.join('')), r3.json.interests?.length);
    const r4 = await post(A.token, '/api/me', { privacy: { showLevel: 'yes' } }); check('privacy with a non-boolean -> 400', r4.status === 400);
    const r5 = await post(A.token, '/api/me', { privacy: { __proto__: { x: 1 }, constructor: 1, hacked: true } }); check('unknown privacy keys are ignored', r5.status === 200 && Object.keys(r5.json.privacy).sort().join() === 'allowCalls,onLeaderboard,showLevel');
    const r6 = await post(A.token, '/api/me', { uid: 'uHACK', suspendedUntil: 0, blocked: [], callReady: true, mobile: '9', reports: [] }); check('server-owned fields cannot be written (uid stays)', r6.json.uid === A.uid);
    await post(A.token, '/api/me', { interests: [] });
  }

  section('username rules');
  {
    const U = await account('Sangeetha Raman');
    const tries = [['ab', 400], ['a'.repeat(17), 400], ['1abc', 400], ['_abc', 400], ['abc def', 400], ['abc12345', 400], ['Sangeetha1', 400], ['xRAMANx', 400], ['SangeethaRaman', 400], ['naïve12', 400], ['', 400], [123, 400], [null, 400], [['Abc'], 400], [{ a: 1 }, 400], ['abc', 200], ['Abc_1234', 200], ['a'.repeat(16), 200]];
    for (const [name, want] of tries) { const r = await post(U.token, '/api/me', { username: name }); check(`username ${JSON.stringify(name).slice(0, 22)} -> ${want}`, r.status === want, `${r.status} ${r.text.slice(0, 50)}`); }
    check('taken name in another case -> 409 USERNAME_TAKEN', (await post(U.token, '/api/me', { username: 'calmfalcon11' })).json.error === 'USERNAME_TAKEN');
    // race: two accounts ask for the same free name at the same moment
    const [r1, r2] = await Promise.all([post(A.token, '/api/me', { username: 'RaceName77' }), post(B.token, '/api/me', { username: 'racename77' })]);
    check('username race: exactly one wins', [r1.status, r2.status].sort().join() === '200,409', [r1.status, r2.status]);
    await post(A.token, '/api/me', { username: 'CalmFalcon11' }); await post(B.token, '/api/me', { username: 'BraveLotus22' });
    const taken = await post(U.token, '/api/me', { username: 'RaceName77' });
    check('a name its owner just left is held for 14 days: 409 USERNAME_TAKEN for anyone else', taken.status === 409 && taken.json.error === 'USERNAME_TAKEN', `${taken.status} ${taken.text}`);
    check('a look-alike of a taken name (capital i for l, 0 for o, an extra underscore) -> 409', (await post(U.token, '/api/me', { username: 'CaImFalcon11' })).status === 409 && (await post(U.token, '/api/me', { username: 'CalmFalc0n11' })).status === 409 && (await post(U.token, '/api/me', { username: 'Calm_Falcon11' })).status === 409);
    check('staff-like and abusive names -> 400 BAD_USERNAME', (await post(U.token, '/api/me', { username: 'BoloSupport' })).json.error === 'BAD_USERNAME' && (await post(U.token, '/api/me', { username: 'Adm1n_Team' })).json.error === 'BAD_USERNAME' && (await post(U.token, '/api/me', { username: 'Fuck_You1' })).json.error === 'BAD_USERNAME');
    // real name set AFTER the username: the rule is only checked when the username is saved
    const V = await account('', { username: 'Priyanka_S' });
    await post(V.token, '/api/auth/profile', { name: 'Priyanka Sharma' });
    const me = (await get(V.token, '/api/me')).json;
    check('a real name saved after the username: nothing is renamed, the account must pick a new username (needsUsername, calls locked)', me.username === 'Priyanka_S' && me.needsUsername === true && me.callReady === false, me);
    check('...and the old username cannot be saved again -> 400 BAD_USERNAME', (await post(V.token, '/api/me', { username: 'Priyanka_S' })).json.error === 'BAD_USERNAME');
    const W = await account('Jo Li'); const rw = await post(W.token, '/api/me', { username: 'JoLi_2001' });
    check('short real names (parts under 3 letters) are still kept out of the username', rw.status === 400, `"Jo Li" could take username JoLi_2001 (${rw.status})`);
    const sg = (await get(U.token, '/api/username/suggest')).json.names;
    check('suggest gives 6 valid free names without the real name', sg.length === 6 && sg.every((n) => /^[A-Za-z][A-Za-z0-9_]{2,15}$/.test(n) && !/sangeetha|raman/i.test(n)), sg);
  }

  section('blocks, reports, feedback: ownership');
  let callAB = '';
  {
    check('self-block -> 404 NO_USER', (await post(A.token, '/api/blocks', { uid: A.uid })).status === 404);
    check('block unknown uid -> 404', (await post(A.token, '/api/blocks', { uid: 'uNOPE' })).status === 404);
    check('block with a non-string uid -> 404, not 500', (await post(A.token, '/api/blocks', { uid: { a: 1 } })).status === 404);
    check('report yourself -> 404 NO_CALL', (await post(A.token, '/api/reports', { uid: A.uid, callId: 'x', reason: 'spam' })).json.error === 'NO_CALL');
    check('report with an unknown reason -> 400', (await post(A.token, '/api/reports', { uid: B.uid, callId: 'x', reason: 'ugly' })).status === 400);
    check('report without ever sharing a call -> 404 NO_CALL', (await post(A.token, '/api/reports', { uid: B.uid, callId: 'made-up', reason: 'spam' })).json.error === 'NO_CALL');
    // a real call A <-> B
    const a = new Sock(A.token); const b = new Sock(B.token); await a.wait('ready'); await b.wait('ready');
    a.send({ t: 'find', ...F }); await a.wait('queued'); b.send({ t: 'find', ...F });
    const ma = await a.wait('matched'); await b.wait('matched'); callAB = ma?.callId || '';
    check('A and B matched', !!callAB);
    // third party during the accept window and the call
    const c = new Sock(C.token); await c.wait('ready');
    check('feedback on a matched-but-not-started call -> 404', (await post(A.token, '/api/calls/feedback', { callId: callAB, rating: 5 })).status === 404);
    a.send({ t: 'accept' }); b.send({ t: 'accept' }); await a.wait('start'); await b.wait('start');
    const kb = b.mark(); const ka = a.mark();
    c.send({ t: 'signal', data: { sdp: 'evil', callId: callAB } }); c.send({ t: 'end', callId: callAB }); c.send({ t: 'accept', callId: callAB }); c.send({ t: 'next', callId: callAB });
    await sleep(500);
    check('outsider cannot inject a signal into someone else\'s call', !a.has('signal', ka) && !b.has('signal', kb));
    check('outsider cannot end someone else\'s call by naming its callId', !a.has('ended', ka) && !b.has('ended', kb));
    check('outsider end/accept/next in idle -> BAD_STATE', c.frames.filter((f) => f.code === 'BAD_STATE').length === 3, c.frames);
    a.send({ t: 'signal', data: { hello: 1 } }); const sg = await b.wait('signal', 1500, kb);
    check('signal is relayed to the real peer only', sg?.data?.hello === 1 && !c.has('signal'));
    check('feedback by an outsider -> 404 NO_CALL', (await post(C.token, '/api/calls/feedback', { callId: callAB, rating: 1 })).json.error === 'NO_CALL');
    check('report by an outsider naming A with the A-B callId -> 404', (await post(C.token, '/api/reports', { uid: A.uid, callId: callAB, reason: 'spam' })).status === 404);
    check('A reporting C with the A-B callId -> 404', (await post(A.token, '/api/reports', { uid: C.uid, callId: callAB, reason: 'spam' })).status === 404);
    for (const bad of [0, 6, 3.5, '5', null, -1, 1e9, true]) { const r = await post(A.token, '/api/calls/feedback', { callId: callAB, rating: bad }); if (r.status !== 400) check(`feedback rating ${JSON.stringify(bad)} -> 400`, false, r.status); }
    check('feedback ratings outside 1..5 / non-integers -> 400', true);
    check('feedback by a participant -> ok', (await post(A.token, '/api/calls/feedback', { callId: callAB, rating: 4 })).json.ok === true);
    check('feedback with an array callId -> 404, not 500', (await post(A.token, '/api/calls/feedback', { callId: [callAB], rating: 4 })).status === 404);
    // second socket of the same account while in a call
    const a2 = new Sock(A.token); await a2.wait('ready'); a2.send({ t: 'find', ...F }); const busy = await a2.wait('error');
    check('second socket of an account in a call: find -> BUSY', busy?.code === 'BUSY'); a2.close();
    b.send({ t: 'end' }); const ea = await a.wait('ended'); check('end by B: A is told reason "peer"', ea?.reason === 'peer');
    a.close(); b.close(); c.close(); await sleep(200);
  }

  section('block -> not matched; unblock -> matched again');
  {
    const meets = async (u1, u2, f1 = F, f2 = F, ms = 4500) => {
      const s1 = new Sock(u1.token); const s2 = new Sock(u2.token); await s1.wait('ready'); await s2.wait('ready');
      s1.send({ t: 'find', ...f1 }); await s1.wait('queued'); s2.send({ t: 'find', ...f2 }); await s2.wait('queued');
      const m = await s1.wait('matched', ms); const e1 = s1.frames.find((f) => f.t === 'error'); const e2 = s2.frames.find((f) => f.t === 'error');
      s1.send({ t: 'cancel' }); s2.send({ t: 'cancel' }); await sleep(100); s1.close(); s2.close(); await sleep(150);
      return { matched: !!m, e1: e1?.code, e2: e2?.code, m1: m, m2: s2.frames.find((f) => f.t === 'matched') };
    };
    await post(A.token, '/api/blocks', { uid: B.uid });
    check('A blocked B: not matched even after the relax time (4.5 s)', !(await meets(A, B)).matched);
    check('...and not matched when B searches first', !(await meets(B, A)).matched);
    check('blocked list shows B by username only', JSON.stringify((await get(A.token, '/api/blocks')).json) === JSON.stringify({ blocked: [{ uid: B.uid, username: 'BraveLotus22', avatar: '' }] }));
    await post(A.token, '/api/blocks/remove', { uid: B.uid });
    check('after unblock A and B match again', (await meets(A, B)).matched);
    check('unblock of a uid that was never blocked -> ok, list unchanged', (await post(A.token, '/api/blocks/remove', { uid: 'uNOPE' })).json.ok === true && (await get(A.token, '/api/blocks')).json.blocked.length === 0);

    section('gender preference');
    await sleep(2600);
    check('male+opposite vs male+any: no match', !(await meets(A, C, { ...F, pref: 'opposite' }, F)).matched);
    check('male+opposite vs female+any: match', (await meets(A, B, { ...F, pref: 'opposite' }, F)).matched);
    check('male+same vs female+any: no match', !(await meets(A, B, { ...F, pref: 'same' }, F)).matched);
    check('male+same vs male+any: match', (await meets(A, C, { ...F, pref: 'same' }, F)).matched);
    check('female+opposite vs male+same: no match (both directions must hold)', !(await meets(B, A, { ...F, pref: 'opposite' }, { ...F, pref: 'same' })).matched);
    const O = await account('Other Gender', { username: 'KindOwl55', gender: 'other', adult: true });
    check('gender other + opposite -> PREF_NEEDS_GENDER', (await meets(O, A, { ...F, pref: 'opposite' }, F, 600)).e1 === 'PREF_NEEDS_GENDER');
    const N = await account('Not Adult', { username: 'EagerKite66', gender: 'male', adult: false });
    check('adult:false -> PROFILE_INCOMPLETE', (await meets(N, A, F, F, 600)).e1 === 'PROFILE_INCOMPLETE');
    await post(N.token, '/api/me', { adult: true, privacy: { allowCalls: false } });
    check('allowCalls:false -> CALLS_OFF', (await meets(N, A, F, F, 600)).e1 === 'CALLS_OFF');
    await post(N.token, '/api/me', { privacy: { allowCalls: true } });
    for (const [k, v] of [['lang', 'EN'], ['lang', 'english'], ['level', 'Z9'], ['pref', 'women'], ['mode', 'video'], ['lang', { $ne: 1 }]]) { const r = await meets(N, A, { ...F, [k]: v }, F, 400); if (r.e1 !== 'BAD_STATE') check(`find with bad ${k} -> BAD_STATE`, false, r); }
    check('find with invalid lang / level / pref / mode -> BAD_STATE', true);
    { const { level: _drop, ...noLevel } = F; const r = await meets(N, A, noLevel, F, 400); check('find without a level field -> BAD_STATE ("" must be sent to mean "not measured")', r.e1 === 'BAD_STATE', r); }
    // a learner whose level was never measured searches with level "": matched with any level at once, and shown without a level
    const far = await meets(N, A, { ...F, level: 'A1' }, { ...F, level: 'C2' }, 700);
    check('A1 and C2 are not matched in the first 0.7 s (levels two bands apart)', !far.matched, far);
    const any = await meets(N, A, { ...F, level: '' }, { ...F, level: 'C2' }, 1500);
    check('find with level "" (not measured) is accepted and matched with a C2 searcher at once', any.matched && !any.e1 && !any.e2, any);
    check('...the unmeasured learner is shown to the partner with level "", never "B1"; the partner\'s own level is passed on', any.m2?.peer?.level === '' && any.m1?.peer?.level === 'C2', { seenByA: any.m2?.peer, seenByN: any.m1?.peer });

    section('profile changed while waiting in the queue');
    {
      const s1 = new Sock(N.token); await s1.wait('ready'); s1.send({ t: 'find', ...F }); await s1.wait('queued');
      await post(N.token, '/api/me', { privacy: { allowCalls: false } });
      const s2 = new Sock(C.token); await s2.wait('ready'); s2.send({ t: 'find', ...F });
      const m = await s2.wait('matched', 3500);
      check('switching "allow calls" off while queued takes the account out of matching', !m, m ? 'still matched with ' + m.peer.username : '');
      s1.close(); s2.close(); await sleep(200);
      await post(N.token, '/api/me', { privacy: { allowCalls: true } });
      const s3 = new Sock(N.token); await s3.wait('ready'); s3.send({ t: 'find', ...F }); await s3.wait('queued');
      await post(N.token, '/api/me', { adult: false });
      const s4 = new Sock(B.token); await s4.wait('ready'); s4.send({ t: 'find', ...F });
      const m2 = await s4.wait('matched', 3500);
      check('switching 18+ off while queued takes the account out of matching', !m2, m2 ? 'an account with adult:false was matched (' + m2.peer.username + ')' : '');
      s3.close(); s4.close(); await sleep(200);
      await post(N.token, '/api/me', { adult: true });
    }
  }

  section('websocket abuse');
  {
    const s = new Sock(null); await s.open; s.send({ t: 'find', ...F }); await sleep(400);
    check('frame before auth -> error AUTH and close 4001', s.frames[0]?.code === 'AUTH' && s.code === 4001, { f: s.frames, code: s.code });
    const s2 = new Sock(null); await s2.open; const t0 = Date.now(); while (!s2.closed && Date.now() - t0 < 7000) await sleep(100);
    check('silent socket is closed after ~5 s', s2.closed && Date.now() - t0 > 4000 && Date.now() - t0 < 6500, Date.now() - t0);
    const s3 = new Sock(A.token); await s3.wait('ready'); s3.send(Buffer.from([1, 2, 3])); await sleep(300); check('binary frame -> closed 1003', s3.code === 1003, s3.code);
    const s4 = new Sock(A.token); await s4.wait('ready'); s4.send(JSON.stringify({ t: 'signal', data: 'x'.repeat(17000) })); await sleep(400); check('frame over 16 KB -> socket closed', s4.closed, s4.code);
    const s5 = new Sock(A.token); await s5.wait('ready'); for (const f of ['nope', '[]', '{"t":5}', '{"t":"zzz"}', 'null', '{"t":"find"}', '{"t":"accept"}', '{"t":"reject"}']) s5.send(f); await sleep(300);
    check('malformed / unknown / out-of-state frames -> 8 x BAD_STATE, socket survives', s5.frames.filter((f) => f.code === 'BAD_STATE').length === 8 && !s5.closed, s5.frames.length);
    s5.send({ t: 'ping' }); check('ping -> pong', !!(await s5.wait('pong')));
    for (let i = 0; i < 450; i++) s5.send({ t: 'ping' }); await sleep(600); check('flood (450 frames) -> closed 1008', s5.code === 1008, s5.code);
    await sleep(2700);                                       // A and B talked a moment ago: let the (shortened) recent-partner hold pass
    const s6 = new Sock(A.token); await s6.wait('ready'); s6.send({ t: 'auth', token: B.token }); await sleep(200); s6.send({ t: 'find', ...F }); await s6.wait('queued');
    const peek = new Sock(B.token); await peek.wait('ready'); peek.send({ t: 'find', ...F }); const pm = await peek.wait('matched', 5000);
    check('re-auth on an open socket does not switch identity (B still matches A\'s socket as A)', pm?.peer?.username === 'CalmFalcon11', pm); s6.close(); peek.close(); await sleep(200);
    // unauthenticated sockets per IP
    const many = Array.from({ length: 26 }, () => new Sock(null)); const opened = (await Promise.all(many.map((x) => x.open))).filter(Boolean).length;
    check('at most 20 unauthenticated sockets per IP', opened === 20, opened); many.forEach((x) => x.close()); await sleep(300);
    // authenticated idle sockets per account
    const lots = [];                                         // opened 15 at a time so the 20-unauthenticated-per-IP cap is not what stops them
    for (let i = 0; i < 20; i++) { const batch = Array.from({ length: 15 }, () => new Sock(A.token)); await Promise.all(batch.map((x) => x.wait('ready', 3000))); lots.push(...batch); }
    await sleep(500); const authed = lots.filter((x) => x.frames.some((f) => f.t === 'ready') && !x.closed).length;
    check('one account cannot hold hundreds of authenticated idle sockets (global cap is 5000 for everyone)', authed < 50, `${authed} of 300 sockets of ONE account stayed open and authenticated`);
    lots.forEach((x) => x.close()); await sleep(500);
    const hr = await get(null, '/api/health'); info('health after socket tests: ' + JSON.stringify(hr.json.community));
  }

  section('find rate limit (30 per 10 min)');
  {
    const R = await account('Rate Limit', { username: 'FreshMaple77', gender: 'male', adult: true });
    const s = new Sock(R.token); await s.wait('ready'); let ok = 0; let code = '';
    for (let i = 0; i < 32; i++) { const k = s.mark(); s.send({ t: 'find', ...F }); const f = await Promise.race([s.wait('queued', 800, k), s.wait('error', 800, k)]); if (f?.t === 'queued') { ok++; s.send({ t: 'cancel' }); await sleep(15); } else { code = f?.code; break; } }
    check('31st find in 10 min -> RATE_LIMIT', ok === 30 && code === 'RATE_LIMIT', { ok, code }); s.close();
  }

  section('progress events: hostile numbers');
  {
    const P = await account('Progress Tester', { username: 'WittyPeak88', gender: 'na', adult: true });
    let n = 0; const ev = (o) => post(P.token, '/api/progress/event', { id: 'e' + (++n) + '-' + Math.random(), ...o });
    const g = async (o) => { const r = await ev(o); return r.status === 200 ? r.json.gained : 'HTTP' + r.status; };
    check('unknown kind -> 400', (await ev({ kind: 'cheat' })).status === 400);
    check('missing id -> 400', (await post(P.token, '/api/progress/event', { kind: 'quiz' })).status === 400);
    check('id 81 chars -> 400', (await post(P.token, '/api/progress/event', { id: 'x'.repeat(81), kind: 'quiz' })).status === 400);
    check('numeric id -> 400', (await post(P.token, '/api/progress/event', { id: 5, kind: 'quiz' })).status === 400);
    check('quiz negative correct -> 400', (await g({ kind: 'quiz', correct: -5, total: 10, difficulty: 'hard' })) === 'HTTP400');
    check('quiz correct > total -> 400 (not clamped)', (await g({ kind: 'quiz', correct: 7, total: 5, difficulty: 'easy' })) === 'HTTP400');
    check('quiz huge numbers -> 400 (a result has at most 30 questions)', (await g({ kind: 'quiz', correct: 1e9, total: 1e9, difficulty: 'hard' })) === 'HTTP400' && (await g({ kind: 'quiz', correct: 31, total: 31 })) === 'HTTP400');
    const noTicket = await ev({ kind: 'quiz', correct: 5, total: 5, difficulty: 'hard' });
    check('a well-formed result without a ticket -> 200, 0 XP, reason NO_TICKET, no medal', noTicket.status === 200 && noTicket.json.gained === 0 && noTicket.json.reason === 'NO_TICKET' && noTicket.json.medal === null, noTicket.text.slice(0, 80));
    const p1 = (await get(P.token, '/api/progress')).json;
    check('none of that earned anything: xp 0, todayXp 0, no medal; the refused result is in stats only', p1.xp === 0 && p1.todayXp === 0 && p1.medals.platinum === 0 && p1.stats.quizzes === 1, [p1.xp, p1.todayXp, p1.stats.quizzes]);
    check('"NaN" / "Infinity" / null / object numbers -> 400, no crash', (await g({ kind: 'quiz', correct: 'NaN', total: 'Infinity', difficulty: 'hard' })) === 'HTTP400' && (await g({ kind: 'quiz', correct: null, total: {}, difficulty: 'hard' })) === 'HTTP400' && (await g({ kind: 'call', seconds: 'Infinity' })) === 'HTTP400');
    check('session negative seconds -> 400', (await g({ kind: 'session', seconds: -500 })) === 'HTTP400');
    check('a session under 30 s is not a session: 0 XP, not counted', (await g({ kind: 'session', seconds: 0 })) === 0 && (await g({ kind: 'session', seconds: 29 })) === 0 && (await get(P.token, '/api/progress')).json.stats.sessions === 0);
    const big = []; for (let i = 0; i < 4; i++) big.push(await g({ kind: 'session', seconds: 1e12 }));
    check('session 1e12 s counts as 30 min (160 XP); the 4th is cut to 120 by the 600 daily cap', big.join() === '160,160,160,120', big);
    const capped = await play(P.token, { correct: 10, total: 10, difficulty: 'hard' });
    check('daily cap: a ticketed perfect result earns 0 XP after it (its medal is still given)', capped.gained === 0 && capped.medal === 'platinum', [capped.gained, capped.medal]);
    const p2 = (await get(P.token, '/api/progress')).json;
    check('xp stops at 600 (xp, todayXp, week[6])', p2.xp === 600 && p2.todayXp === 600 && p2.week[6] === 600, [p2.xp, p2.todayXp, p2.week]);
    check('no value is NaN/null in Progress', !/null|NaN/.test(JSON.stringify(p2)), JSON.stringify(p2).slice(0, 200));
    // medals keep counting after the XP cap, and there is no cap on them
    const before = p2.medals.platinum; for (let i = 0; i < 40; i++) await ev({ kind: 'quiz', correct: 5, total: 5, difficulty: 'hard', skill: 'grammar' });
    const p3 = (await get(P.token, '/api/progress')).json;
    check('medals cannot be farmed by repeating a perfect result with new ids (40 posts in ~1 s)', p3.medals.platinum - before < 10, `+${p3.medals.platinum - before} platinum medals, badges now ${p3.badges.map((b) => b.id).join(',')}, weekly ${JSON.stringify(p3.weekly.map((w) => w.done))}`);
    // idempotency window (last 200 ids)
    const Q = await account('Idem Potent', { username: 'LuckyWave99', gender: 'na', adult: true });
    const a1 = (await play(Q.token, { id: 'first-id', correct: 5, total: 5 })).gained; const a2 = (await play(Q.token, { id: 'first-id', correct: 5, total: 5 })).gained;       // the 2nd has a ticket of its own: only the id stops it
    check('same id twice: 20 then 0', a1 === 20 && a2 === 0, [a1, a2]);
    const bt = (await post(Q.token, '/api/progress/start', { gameId: 'grammar', difficulty: 'easy' })).json.ticket; await sleep(5 * MIN_Q + 40);
    const five = await Promise.all(Array.from({ length: 5 }, () => post(Q.token, '/api/progress/event', { id: 'burst', kind: 'quiz', gameId: 'grammar', ticket: bt, correct: 5, total: 5 })));
    check('same id 5 times in parallel earns once', five.map((r) => r.json.gained).reduce((x, y) => x + y, 0) === 20);
    await sleep(61000);                                      // the 120/min limiter
    for (let i = 0; i < 110; i++) await post(Q.token, '/api/progress/event', { id: 'fill' + i, kind: 'vocab', words: 0 });
    await sleep(61000);
    for (let i = 110; i < 201; i++) await post(Q.token, '/api/progress/event', { id: 'fill' + i, kind: 'vocab', words: 0 });
    const a3 = await play(Q.token, { id: 'first-id', correct: 5, total: 5 });
    check('an id replayed after 200 other events still earns nothing', a3.gained === 0, `replay of "first-id" earned ${a3.gained} XP and medal ${a3.medal}`);
  }

  section('medal thresholds and XP maths');
  {
    const M = await account('Medal Maths', { username: 'MerrySpark12', gender: 'na', adult: true });
    let n = 0; const ev = async (o) => (await post(M.token, '/api/progress/event', { id: 'm' + (++n), ...o })).json;
    const cases = [[2, 5, 'easy', 8, null], [3, 5, 'easy', 12, 'bronze'], [4, 5, 'medium', 24, 'silver'], [9, 10, 'hard', 81, 'gold'], [5, 5, 'hard', 45, 'platinum'], [5, 5, 'easy', 20, 'gold'], [4, 4, 'hard', 36, null], [7, 10, 'medium', 42, 'bronze'], [0, 5, 'hard', 0, null]];
    for (const [c, t, d, xp, medal] of cases) { const r = await play(M.token, { correct: c, total: t, difficulty: d, gameId: 'maths', kind: 'game' }); check(`game ${c}/${t} ${d} -> ${xp} XP, medal ${medal}`, r.gained === xp && r.medal === medal, [r.gained, r.medal]); }
    const u = await ev({ kind: 'quiz', correct: 5, total: 5, difficulty: 'impossible' });
    check('unknown difficulty -> 400 BAD_REQUEST', u.error === 'BAD_REQUEST', u);
    const cl = await ev({ kind: 'call', seconds: 1800 });
    check('call XP cannot be claimed with client-reported seconds: 0 XP, NO_CALL, nothing counted', cl.gained === 0 && cl.reason === 'NO_CALL' && cl.progress.stats.calls === 0 && (await ev({ kind: 'call', callId: 'made-up-call-id' })).reason === 'NO_CALL', cl);
    check('vocab 15 words -> 30', (await ev({ kind: 'vocab', words: 15 })).gained === 30);
    check('vocab 15 more -> 10 (20 a day)', (await ev({ kind: 'vocab', words: 15 })).gained === 10);
    check('session 600 s -> 60', (await ev({ kind: 'session', seconds: 600 })).gained === 60);
    const p = (await get(M.token, '/api/progress')).json;
    check('totals add up', p.xp === 8 + 12 + 24 + 81 + 45 + 20 + 36 + 42 + 30 + 10 + 60 && p.streak === 1, [p.xp, p.streak]);
    info('medals ' + JSON.stringify(p.medals) + ' stats ' + JSON.stringify(p.stats));
    // XP-trust abuse: a brand-new account, no activity at all
    const Z = await account('Xp Abuser', { username: 'BoldComet13', gender: 'na', adult: true });
    const imp = (await post(Z.token, '/api/progress/import', { xp: 999999, streak: 9999 })).json;
    info(`import abuse on a new account: xp=${imp.xp} level=${imp.level} streak=${imp.streak} badges=${imp.badges.map((b) => b.id)}`);
    check('import is capped at 5000 XP / streak 30 and works once', imp.xp === 5000 && imp.streak === 30 && (await post(Z.token, '/api/progress/import', { xp: 5, streak: 1 })).json.xp === 5000, [imp.xp, imp.streak]);
    const fab = []; for (let i = 0; i < 2; i++) fab.push((await post(Z.token, '/api/progress/event', { id: 'z' + i, kind: 'quiz', correct: 50, total: 50, difficulty: 'hard' })).status, (await post(Z.token, '/api/progress/event', { id: 'y' + i, kind: 'quiz', correct: 30, total: 30, difficulty: 'hard' })).json.reason);
    // the leaderboard is opt-in (privacy.onLeaderboard starts false since fd1014c): both accounts switch it on
    await post(Z.token, '/api/me', { privacy: { onLeaderboard: true } }); await post(M.token, '/api/me', { privacy: { onLeaderboard: true } });
    const zp = (await get(Z.token, '/api/progress')).json; const lbAll = (await get(Z.token, '/api/leaderboard?range=all')).json; const lbW = (await get(Z.token, '/api/leaderboard?range=week')).json;
    info(`abuse result: 3 requests -> xp ${zp.xp}, todayXp ${zp.todayXp}, all-time rank ${lbAll.me?.rank}, weekly rank ${lbW.me?.rank} (weekly xp ${lbW.me?.xp})`);
    check('fabricated quiz results earn nothing: 50 of 50 is 400, 30 of 30 without a ticket is NO_TICKET, todayXp stays 0', fab.join() === '400,NO_TICKET,400,NO_TICKET' && zp.todayXp === 0 && zp.xp === 5000, [fab, zp.todayXp, zp.xp]);

    section('leaderboard');
    check('rows carry only rank, uid, username, avatar, xp, level', lbAll.top.every((r) => Object.keys(r).sort().join() === 'avatar,level,rank,uid,username,xp'), Object.keys(lbAll.top[0] || {}));
    check('ranks follow xp order; equal xp shares a rank (1, 2, 2, 4)', lbAll.top.every((r, i) => (i === 0 ? r.rank === 1 : lbAll.top[i - 1].xp === r.xp ? r.rank === lbAll.top[i - 1].rank : r.rank === i + 1 && lbAll.top[i - 1].xp > r.xp)), lbAll.top.map((r) => [r.rank, r.xp]));
    check('range=garbage falls back to week', JSON.stringify((await get(Z.token, '/api/leaderboard?range=%27;drop')).json) === JSON.stringify(lbW));
    await post(Z.token, '/api/me', { privacy: { onLeaderboard: false } });
    const hid = (await get(Z.token, '/api/leaderboard?range=all')).json;
    check('onLeaderboard:false -> me null and absent from top (for me)', hid.me === null && !hid.top.some((r) => r.uid === Z.uid), hid.me);
    const seenByM = (await get(M.token, '/api/leaderboard?range=all')).json;
    check('...and absent for others; their ranks close the gap', !seenByM.top.some((r) => r.uid === Z.uid) && seenByM.top[0].rank === 1);
    const NU = await account('No Username'); await post(NU.token, '/api/progress/event', { id: 'nu', kind: 'session', seconds: 600 });
    const nb = (await get(NU.token, '/api/leaderboard?range=all')).json;
    check('account without username: not listed, me null', nb.me === null && nb.top.every((r) => r.username));
    const all = JSON.stringify([lbAll, lbW, hid, seenByM, nb]);
    check('no mobile number or real name in any leaderboard answer', ![A, B, C, M, Z, NU].some((u) => all.includes(u.mobile) || (u.name && all.includes(u.name.split(' ')[0]))));

    section('plan');
    const pl = (await get(M.token, '/api/plan')).json.plan;
    check('plan has 7 days, day 1 talk, day 7 assessment', pl.days.length === 7 && pl.days[0].kind === 'talk' && pl.days[6].kind === 'assessment');
    for (const d of [0, 8, -1, 1.5, null, 'x', [], {}, 1e9, '']) { const r = await post(M.token, '/api/plan/done', { day: d }); if (r.status !== 400) check(`plan/done day ${JSON.stringify(d)} -> 400`, false, r.status + ' ' + r.text.slice(0, 80)); }
    check('plan/done out-of-range / non-integer days -> 400', true);
    const one = await post(M.token, '/api/plan/done', { day: [3] }); check('plan/done day [3] (array) is rejected', one.status === 400, `${one.status}: Number([3]) === 3, day 3 marked done=${one.json.plan?.days?.[2]?.done}`);
    const d2 = (await post(M.token, '/api/plan/done', { day: 2 })).json.plan; check('plan/done 2 marks only day 2', d2.days.filter((x) => x.done).map((x) => x.day).join() === (one.status === 200 ? '2,3' : '2'));
    const other = (await get(Z.token, '/api/plan')).json.plan; check('another account\'s plan is untouched', other.days.every((x) => !x.done));
    const rf = (await post(M.token, '/api/plan/refresh', { profile: { goals: ['travel'], interests: ['<b>cricket</b>', 'x'.repeat(500)], level: 'ZZZZZZZZ', learnLang: 'englishhhh' } })).json.plan;
    check('refresh: new week number, done flags reset, text sanitised', rf.week === pl.week + 1 && rf.days.every((x) => !x.done) && !/[<>]/.test(JSON.stringify(rf)) && JSON.stringify(rf).length < 1500, JSON.stringify(rf).slice(0, 200));
    let last = 0; for (let i = 0; i < 7; i++) last = (await post(M.token, '/api/plan/refresh', {})).status; check('plan/refresh is rate limited (6 a minute)', last === 429, last);
  }

  section('http rate limits');
  {
    const L = await account('Limit Tester', { username: 'CoolRider14', gender: 'na', adult: true });
    let st = 0; let i = 0; for (; i < 40; i++) { st = (await post(L.token, '/api/me', { level: 'B2' })).status; if (st === 429) break; } check('POST /api/me limited to 30 a minute', st === 429 && i === 29, { i, st });
    st = 0; for (i = 0; i < 70; i++) { st = (await get(L.token, '/api/leaderboard')).status; if (st === 429) break; } check('GET /api/leaderboard limited to 60 a minute', st === 429 && i === 60, { i, st });
    st = 0; for (i = 0; i < 130; i++) { st = (await post(L.token, '/api/progress/event', { id: 'l' + i, kind: 'vocab', words: 0 })).status; if (st === 429) break; } check('POST /api/progress/event limited to 120 a minute', st === 429 && i === 120, { i, st });
    st = 0; for (i = 0; i < 20; i++) { st = (await post(L.token, '/api/reports', { uid: A.uid, callId: 'x', reason: 'spam' })).status; if (st === 429) break; } check('POST /api/reports limited to 10 an hour', st === 429 && i === 10, { i, st });
    st = 0; for (i = 0; i < 300; i++) { st = (await get(L.token, '/api/me')).status; if (st === 429) break; } check('GET /api/me has a rate limit', st === 429, `300 calls in a row all answered ${st}`);
    st = 0; for (i = 0; i < 300; i++) { st = (await get(L.token, '/api/progress')).status; if (st === 429) break; } check('GET /api/progress has a rate limit', st === 429, `300 calls in a row all answered ${st}`);
    const x = await post(null, '/api/auth/otp/send', { mobile: L.mobile }); check('OTP resend inside 30 s -> 429', x.status === 429, x.status);
    // OTP brute force guard
    const vm = '9811100000'; await post(null, '/api/auth/otp/send', { mobile: vm }); const codes = []; for (let k = 0; k < 7; k++) codes.push((await post(null, '/api/auth/otp/verify', { mobile: vm, code: '000000' })).status);
    check('OTP verify: 5 wrong tries then locked (429)', codes.slice(0, 5).every((c) => c === 400) && codes[5] === 429, codes);
  }

  section('data at rest');
  {
    await sleep(500);
    const files = fs.readdirSync(DATA); info('DATA_DIR files: ' + files.join(', '));
    const rep = fs.existsSync(path.join(DATA, 'reports.jsonl'));
    info('reports.jsonl present: ' + rep);
    const cj = JSON.parse(fs.readFileSync(path.join(DATA, 'calls.json'), 'utf8')); check('calls.json keeps no signaling payloads', !JSON.stringify(cj).includes('sdp') && cj.every((c) => Object.keys(c).every((k) => ['id', 'a', 'b', 'at', 'start', 'seconds', 'lang', 'mode', 'end', 'fb'].includes(k))));
  }
} catch (e) { failed++; console.log('FAIL  script crashed: ' + (e.stack || e)); }

console.log(`\n${passed} passed, ${failed} failed`);
if (fails.length) console.log('failed:\n - ' + fails.join('\n - '));
srv.kill(); await sleep(400);
if (/Error|Unhandled|TypeError/.test(srvLog)) console.log('\nserver log had errors:\n' + srvLog.split('\n').filter((l) => /Error|Unhandled|at /.test(l)).slice(0, 20).join('\n'));
try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* windows may hold a handle briefly */ }
process.exit(failed ? 1 : 0);

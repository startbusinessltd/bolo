// Bolo v5 backend — developer fuzz for B5-01: every HTTP route and every signaling frame with wrong types in every
// field (null, numbers, arrays, nested objects, objects with toString / valueOf / __proto__ keys, huge strings).
// Nothing may end the process, answer 500, answer something that is not JSON, or leave an uncaught error in the log.
//   node qa/v5-backend-fuzz.mjs        (about 2 minutes; own instance on QA_PORT, default 8811, and QA_PORT + 1)
import { BASE, F, PORT, Sock, check, get, info, post, ready, section, seedUsers, sleep, startServer, summary, tmpDir } from './v5-backend-lib.mjs';

const data = tmpDir('fuzz');
const USERS = seedUsers(data, Array.from({ length: 64 }, (_, i) => ({ name: `Fuzz Person${i}` })));
const [CTL, X, Y, GONE, ...POOL] = USERS;                   // control account (never fuzzed), a pair with a real call, one to sign out
const srv = await startServer({ data, env: { MATCH_RELAX_MS: '200', MATCH_ACCEPT_MS: '3000', FIND_MAX: '100000', QUIZ_MIN_MS_PER_Q: '1', MITHI_URL: 'http://127.0.0.1:9', MITHI_FALLBACK_URL: '' } });      // no speech server is asked: nothing listens on port 9

// ---------------------------------------------------------------- hostile values
const deep = (n) => { let o = { end: 1 }; for (let i = 0; i < n; i++) o = i % 2 ? { o } : [o, { toString: 1 }]; return o; };      // objects and arrays nested n deep
const proto = JSON.parse('{"__proto__":{"polluted":"yes","adult":true},"constructor":{"prototype":{"polluted":"yes"}}}');
const HOSTILE = [
  null, true, false, 0, -1, 1.5, 1e308, -0, 12345678901234567890, '', ' ', 'x', '0', 'null', '__proto__', 'constructor', 'toString', 'hasOwnProperty',
  '\u0000', '💥'.repeat(500), 'x'.repeat(200000), '%E0%A4%A', '<script>alert(1)</script>', '../../etc/passwd',
  [], [null], ['a', 'b'], [[]], [{}], Array(300).fill('y'), {}, { a: 1 }, { toString: 1 }, { valueOf: 1 }, { toString: 1, valueOf: 1 }, { toString: null }, { toString: 'x', valueOf: {} },
  { length: 5 }, { length: -1 }, { 0: 'a', length: 1 }, { then: 1 }, { toJSON: 1 }, { $gt: '' }, proto, { constructor: 1 }, { hasOwnProperty: 1, includes: 1, slice: 1, trim: 1, replace: 1, toLowerCase: 1 }, deep(40),
];
/** Every body that differs from `base` in exactly one place (any key, any depth, any array element), for each hostile value; plus the hostile values as the whole body. */
function* mutations(base) {
  const paths = [];
  const walk = (v, p) => { if (p.length) paths.push(p); if (v && typeof v === 'object') for (const k of Object.keys(v)) walk(v[k], [...p, k]); };
  walk(base, []);
  for (const p of paths) for (const h of HOSTILE) { const b = structuredClone(base); let o = b; for (const k of p.slice(0, -1)) o = o[k]; o[p.at(-1)] = h; yield b; }
  for (const h of HOSTILE) { if (h && typeof h === 'object') yield h; }
  yield { ...base, extra: { toString: 1 }, uid: { toString: 1 }, mobile: { toString: 1 }, id: [], kind: {} };
}

// ---------------------------------------------------------------- bookkeeping
let sent = 0; let reached = 0; let limited = 0; const bad = []; let turn = 0;
const nextUser = () => POOL[turn++ % POOL.length];
async function fire(method, url, body, { user, raw, headers } = {}) {
  const u = user === undefined ? nextUser() : user;
  const tok = u?.token;
  const h = { ...(tok ? { Authorization: `Bearer ${tok}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers };
  let r; let text = '';
  try { r = await fetch(BASE + url, { method, headers: h, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), signal: AbortSignal.timeout(20000) }); text = await r.text(); } catch (e) {
    bad.push(`${method} ${url} ${String(raw ? body : JSON.stringify(body)).slice(0, 90)} -> NETWORK ${e.cause?.code || e.message}`); sent++; return { status: 0, text: '' };
  }
  sent++;
  if (r.status === 429) limited++; else reached++;
  const isJson = (() => { try { JSON.parse(text); return true; } catch { return false; } })();
  const audio = (r.headers.get('content-type') || '').startsWith('audio/');
  if (r.status >= 500 && ![502, 503].includes(r.status)) bad.push(`${method} ${url} ${String(raw ? body : JSON.stringify(body)).slice(0, 90)} -> ${r.status} ${text.slice(0, 60)}`);
  else if (!isJson && !audio) bad.push(`${method} ${url} ${String(raw ? body : JSON.stringify(body)).slice(0, 90)} -> ${r.status} not JSON: ${text.slice(0, 60)}`);
  else if (/polluted|\[object Object\]| at \S+ \(|node_modules|[A-Z]:\\\\[A-Za-z]/.test(text) && !/"interests"/.test(text)) bad.push(`${method} ${url} -> leaks: ${text.slice(0, 120)}`);
  return { status: r.status, text };
}
async function pool(jobs, width = 8) { const it = jobs[Symbol.iterator](); await Promise.all(Array.from({ length: width }, async () => { for (;;) { const n = it.next(); if (n.done) return; await n.value(); } })); }
const alive = async () => !srv.exited && (await srv.alive());

try {
  await ready(CTL, { username: 'CalmFalcon11', gender: 'male', avatar: 'a3' });
  await ready(X, { username: 'BraveLotus12', gender: 'female' }); await ready(Y, { username: 'SwiftTiger13', gender: 'male' });
  // a real finished call between X and Y, so reports / feedback / call events can be fuzzed past their first check
  const x = new Sock(X); const y = new Sock(Y); await x.wait('ready'); await y.wait('ready');
  x.send({ t: 'find', ...F }); await x.wait('queued'); y.send({ t: 'find', ...F });
  const m = await x.wait('matched'); await y.wait('matched'); x.send({ t: 'accept' }); y.send({ t: 'accept' }); await x.wait('start');
  await sleep(300); x.send({ t: 'end' }); await x.wait('ended'); x.close(); y.close();
  const callId = m.callId;
  const ticket = (await post(X, '/api/progress/start', { gameId: 'grammar', difficulty: 'easy' })).json.ticket;
  const before = JSON.stringify((await get(CTL, '/api/me')).json);

  section('HTTP: every route, every field, every hostile value');
  const mobile = '9812345678';
  const profile = { name: 'Asha', learnLang: 'en', explainLang: 'hi', level: 'B1', goals: ['career'], interests: ['cricket'], memory: ['likes tea'], correctionStyle: 'balanced', correctionMode: 'after' };
  const turns = [{ role: 'user', content: 'i goed to market yesterday and buyed some vegetables for my mother' }, { role: 'assistant', content: 'Nice!' }];
  const ROUTES = [
    ['/api/auth/otp/send', { mobile, bind: true }, null],
    ['/api/auth/otp/verify', { mobile, code: '123456', sid: 'AAAAAAAAAAAAAAAA' }, null],
    ['/api/auth/profile', { name: 'Fuzz Person' }],
    ['/api/me', { username: 'KindMango16' }],
    ['/api/me', { gender: 'male', adult: true, avatar: 'a1', level: 'B1', learnLang: 'en', interests: ['cricket', 'movies'], privacy: { showLevel: true, allowCalls: true, onLeaderboard: true } }],
    ['/api/blocks', { uid: Y.uid }], ['/api/blocks/remove', { uid: Y.uid }],
    ['/api/reports', { uid: Y.uid, callId, reason: 'spam' }],
    ['/api/calls/feedback', { callId, rating: 4 }],
    ['/api/progress/start', { gameId: 'grammar', difficulty: 'easy' }],
    ['/api/progress/event', { id: 'fz-quiz', kind: 'quiz', gameId: 'grammar', ticket, total: 5, correct: 5, skill: 'grammar', difficulty: 'easy', seconds: 10, words: 1, callId }],
    ['/api/progress/event', { id: 'fz-game', kind: 'game', gameId: 'grammar', ticket, total: 5, correct: 4 }],
    ['/api/progress/event', { id: 'fz-call', kind: 'call', callId, seconds: 60 }],
    ['/api/progress/event', { id: `c-${callId}`, kind: 'call' }],
    ['/api/progress/event', { id: 'fz-sess', kind: 'session', seconds: 120 }],
    ['/api/progress/event', { id: 'fz-voc', kind: 'vocab', words: 3 }],
    ['/api/progress/import', { xp: 100, streak: 2 }],
    ['/api/plan/refresh', { profile }],
    ['/api/plan/done', { day: 2 }],
    ['/api/tts', { text: 'hello there', lang: 'en', voice: 'anirban' }],
    ['/api/stt', { lang: 'en', prompt: 'hello' }],
    ['/api/chat', { messages: turns, companion: { name: 'Kai', role: 'buddy', personality: 'warm' }, profile, mode: 'chat', context: 'small talk', voice: 'anirban' }],
    ['/api/assess', { transcript: turns, profile }],
    ['/api/analyze', { transcript: turns, seconds: 90, profile }],
    ['/api/explain', { correction: { wrong: 'I goed', right: 'I went', note: 'past tense', better: 'I went there', say: 'went' }, lastUser: 'I goed', lastTutor: 'Nice!', profile }],
    ['/api/generate', { system: 'You make a quiz.', user: 'three questions', temperature: 0.8 }],
  ];
  for (const [url, base, user] of ROUTES) {
    const s0 = sent; const r0 = reached;
    const jobs = [];
    for (const b of mutations(base)) jobs.push(() => fire('POST', url, b, user === null ? { user: null } : {}));
    // the same with the account that really was in the call (reports, feedback, call events go past their first check)
    if (/reports|feedback|event|blocks/.test(url)) { let k = 0; for (const b of mutations(base)) if (k++ % 9 === 0) jobs.push(() => fire('POST', url, b, { user: X })); }
    for (const rawBody of ['[]', '[[]]', '[{}]', '{"a":', '', 'null', '5', '"s"', 'true', '{"__proto__":{"x":1}}', '{"constructor":{"prototype":{"x":1}}}', `{"a":${'['.repeat(5000)}${']'.repeat(5000)}}`]) jobs.push(() => fire('POST', url, rawBody, { raw: true, ...(user === null ? { user: null } : {}) }));
    await pool(jobs);
    const ok = await alive();
    check(`POST ${url} ${JSON.stringify(Object.keys(base))}: ${sent - s0} requests (${reached - r0} reached the handler), server alive`, ok, srv.log().split('\n').filter((l) => /Error|UNCAUGHT|UNHANDLED/.test(l)).slice(0, 2).join(' | '));
    if (!ok) throw new Error('the server died');
  }

  section('HTTP: GET routes with object / array query values, odd headers, other methods');
  {
    const s0 = sent;
    const jobs = [];
    for (const url of ['/api/me', '/api/auth/me', '/api/username/suggest', '/api/blocks', '/api/rtc/config', '/api/progress', '/api/leaderboard', '/api/plan', '/api/voices', '/api/health']) {
      for (const q of ['', '?range=all', '?range[]=all&range[]=week', '?range[toString]=1', '?range[valueOf]=1&uid[__proto__][x]=1', '?__proto__[polluted]=yes', '?constructor[prototype][polluted]=yes', `?range=${'x'.repeat(6000)}`, '?a=%E0%A4%A', '?%00=1']) jobs.push(() => fire('GET', url + q));
      for (const method of ['PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS']) jobs.push(async () => { const u = nextUser(); try { const r = await fetch(BASE + url, { method, headers: { Authorization: `Bearer ${u.token}` } }); sent++; if (r.status >= 500) bad.push(`${method} ${url} -> ${r.status}`); await r.text(); } catch (e) { bad.push(`${method} ${url} -> NETWORK ${e.message}`); } });
      for (const auth of ['', 'Bearer', 'Bearer ', 'Bearer .', 'Bearer a.b', 'Bearer a.b.c.d', `Bearer ${'A'.repeat(7000)}`, 'Basic abc', `Bearer ${CTL.token.split('.')[0]}.`, 'Bearer e30.e30', `Bearer ${Buffer.from('{"m":"__proto__","v":0,"exp":9999999999}').toString('base64url')}.x`]) jobs.push(() => fire('GET', url, undefined, { user: null, headers: { Authorization: auth, 'X-Health-Key': 'x,y', 'X-Forwarded-For': '1.2.3.4, <script>' } }));
    }
    for (const url of ['/api/nope', '/api', '/', '/api/ws', '/api/me/../../x', '/api/%2e%2e/x', '/api/me%00', '/api/health/x']) jobs.push(() => fire('GET', url));
    await pool(jobs);
    check(`GET / other methods / odd tokens: ${sent - s0} requests, server alive`, await alive());
  }

  section('speech-to-text with a key configured (instance 2, dummy key): the upload is parsed, nothing is sent out');
  {
    const P2 = PORT + 1;
    const { spawn } = await import('node:child_process');
    const d2 = tmpDir('fuzz2'); const [U2] = seedUsers(d2, [{ name: 'Stt Person' }]);
    const { SECRET, ROOT } = await import('./v5-backend-lib.mjs');
    const child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(P2), DATA_DIR: d2, TTS_CACHE_DIR: `${d2}/tts`, AUTH_REQUIRED: 'true', AUTH_SECRET: SECRET, NODE_ENV: '', GROQ_API_KEY: 'dummy-key-for-fuzz', MITHI_URL: 'http://127.0.0.1:9', MITHI_FALLBACK_URL: '', OPENROUTER_API_KEY: '', FAST2SMS_API_KEY: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let exited = false; child.stdout.on('data', (x) => { out += x; }); child.stderr.on('data', (x) => { out += x; }); child.on('exit', () => { exited = true; });
    const B2 = `http://127.0.0.1:${P2}`;
    for (let i = 0; i < 60; i++) { try { await fetch(`${B2}/api/health`); break; } catch { await sleep(200); } }
    const res = [];
    const sttPost = async (name, body, headers = {}) => { try { const r = await fetch(`${B2}/api/stt`, { method: 'POST', headers: { Authorization: `Bearer ${U2.token}`, ...headers }, body }); const t = await r.text(); res.push(`${name}: ${r.status} ${t.slice(0, 40)}`); return r.status; } catch (e) { res.push(`${name}: NETWORK ${e.message}`); return 0; } };
    const fd1 = new FormData(); fd1.append('file', new Blob([Buffer.alloc(100)]), 'a.webm');
    const fd2 = new FormData(); fd2.append('lang[toString]', '1'); fd2.append('prompt[a][b]', 'x'); fd2.append('lang', 'en'); fd2.append('lang', 'hi');
    const fd3 = new FormData(); fd3.append('audio', 'not a file'); fd3.append('prompt', 'x'.repeat(100000));
    const fd4 = new FormData(); for (let i = 0; i < 5; i++) fd4.append('audio[]', new Blob([Buffer.alloc(10)]), 'a.webm');
    const st = [
      await sttPost('file in a field that is not "audio"', fd1), await sttPost('nested field names, no file', fd2), await sttPost('"audio" as a text field', fd3), await sttPost('five files in audio[]', fd4),
      await sttPost('JSON body', '{"prompt":{"toString":1}}', { 'Content-Type': 'application/json' }),
      await sttPost('multipart without a boundary', 'x', { 'Content-Type': 'multipart/form-data' }),
      await sttPost('multipart cut short', '--b\r\nContent-Disposition: form-data; name="audio"; filename="a"\r\n\r\nabc', { 'Content-Type': 'multipart/form-data; boundary=b' }),
    ];
    info(res.join(' ; '));
    check('wrong multipart uploads answer 400 / 413 (never 500), and that server is alive', st.every((s) => s === 400 || s === 413) && !exited && !/UNCAUGHT|UNHANDLED|request failed/.test(out), `${st.join()} ${out.split('\n').filter((l) => /UNCAUGHT|UNHANDLED|failed/.test(l)).slice(0, 2).join(' | ')}`);
    child.kill('SIGKILL'); await sleep(300);
    try { (await import('node:fs')).rmSync(d2, { recursive: true, force: true }); } catch { /* windows may hold it briefly */ }
  }

  section('WebSocket: every frame type with hostile fields, in every state');
  {
    const FRAMES = [{ t: 'auth', token: POOL[0].token }, { t: 'find', ...F }, { t: 'cancel' }, { t: 'accept', callId }, { t: 'reject' }, { t: 'signal', data: { sdp: { type: 'offer', sdp: 'v=0' }, candidate: { candidate: 'x' } } }, { t: 'end' }, { t: 'next' }, { t: 'ping' }];
    const all = []; for (const f of FRAMES) for (const b of mutations(f)) { const s = JSON.stringify(b); if (s.length < 15000) all.push(s); }
    for (const raw of ['', ' ', '{', '[]', 'null', '0', '"find"', '{"t":"find","__proto__":{"lang":"en"}}', '{"t":"__proto__"}', '{"t":"constructor"}', '\u0000', 'x'.repeat(15000)]) all.push(raw);
    info(`${all.length} frames per state`);
    // state "new": the first frame of a socket (any junk answers AUTH and closes; 15 at a time, the cap is 20 per IP)
    let closedOk = 0; let total = 0;
    for (let i = 0; i < all.length; i += 15) {
      const batch = all.slice(i, i + 15);
      const socks = batch.map(() => new Sock(null));
      await Promise.all(socks.map((s) => s.open));
      socks.forEach((s, k) => s.send(batch[k]));
      await sleep(120);
      for (const s of socks) { total++; if (s.closed || s.frames.some((f) => f.t === 'ready' || f.code === 'AUTH')) closedOk++; s.terminate(); }
      await sleep(30);
    }
    check(`state new: ${total} first frames, each answered (AUTH + close, or ready for a real token), server alive`, closedOk === total && (await alive()), `${closedOk} of ${total}`);
    // states idle / queued / matched / call: junk from one side must never reach or disturb the other side beyond a normal end
    const burst = async (s, list) => { for (let i = 0; i < list.length; i++) { s.send(list[i]); if (i % 300 === 299) await sleep(10200); } await sleep(300); };      // under the 400 frames / 10 s limit
    const noFind = all.filter((s) => !/"t":"(find|next|auth)"/.test(s));
    const us = POOL.slice(0, 8); for (const [i, u] of us.entries()) await ready(u, { username: `EagerPeak${20 + i}`, gender: i % 2 ? 'female' : 'male' });
    const idle = new Sock(us[0]); await idle.wait('ready'); await burst(idle, all);
    check('state idle: every frame taken, socket or server not broken', (await alive()) && !/ws (frame|close) failed|UNCAUGHT|UNHANDLED/.test(srv.log()), srv.log().split('\n').filter((l) => /failed|UNCAUGHT|UNHANDLED/.test(l)).slice(0, 3).join(' | '));
    idle.close(); await sleep(200);
    const q1 = new Sock(us[1]); await q1.wait('ready'); q1.send({ t: 'find', ...F }); await q1.wait('queued'); await burst(q1, noFind.filter((s) => !/"t":"cancel"/.test(s)));
    check('state queued: server alive, no failed frame in the log', (await alive()) && !/ws (frame|close) failed|UNCAUGHT|UNHANDLED/.test(srv.log()));
    q1.close(); await sleep(200);
    for (const state of ['matched', 'call']) {
      const a = new Sock(us[state === 'call' ? 2 : 4]); const b = new Sock(us[state === 'call' ? 3 : 5]); await a.wait('ready'); await b.wait('ready');
      a.send({ t: 'find', ...F }); await a.wait('queued'); b.send({ t: 'find', ...F });
      const ok = !!(await a.wait('matched')) && !!(await b.wait('matched'));
      if (state === 'call') { a.send({ t: 'accept' }); b.send({ t: 'accept' }); await a.wait('start'); await b.wait('start'); }
      const kb = b.mark();
      // only frames that keep the state: signal frames (relayed as they are) and unknown ones
      const junk = all.filter((s) => /"t":"signal"/.test(s) || !/"t":"(find|next|auth|cancel|accept|reject|end)"/.test(s));
      await burst(a, junk);
      const got = b.frames.slice(kb);
      const strange = got.filter((f) => !['signal', 'pong'].includes(f.t));
      check(`state ${state}: ${junk.length} junk frames from one side; the other side got only relayed signals (${got.filter((f) => f.t === 'signal').length}) and stays ${state === 'call' ? 'in the call' : 'matched or timed out normally'}`, ok && (await alive()) && (state === 'call' ? strange.length === 0 : strange.every((f) => ['ended', 'declined', 'queued', 'matched'].includes(f.t))), JSON.stringify(strange.slice(0, 3)));
      a.send({ t: 'end' }); a.send({ t: 'cancel' }); b.send({ t: 'cancel' }); await sleep(200); a.close(); b.close(); await sleep(200);
    }
  }

  section('result');
  {
    await fire('POST', '/api/auth/signout', { toString: 1, all: { toString: 1 } }, { user: GONE });
    check('sign-out with a hostile body still signs out (401 afterwards)', (await get(GONE, '/api/me')).status === 401);
    const log = srv.log();
    info(`${sent} HTTP requests: ${reached} reached a handler, ${limited} were rate limited (429)`);
    check('no request was answered 500, with something that is not JSON, or with a stack trace / "[object Object]"', bad.length === 0, `${bad.length}: ${bad.slice(0, 6).join(' ;; ')}`);
    check('the server log has no uncaught exception, unhandled rejection, failed request or failed frame', !/UNCAUGHT|UNHANDLED|request failed|ws (frame|close) failed|SAVE FAILED/.test(log), log.split('\n').filter((l) => /UNCAUGHT|UNHANDLED|request failed|failed/.test(l)).slice(0, 4).join(' | '));
    check('the process never exited', !srv.exited && (await srv.alive()));
    const after = (await get(CTL, '/api/me')).json;
    check('an account that was not fuzzed is unchanged, and nothing was polluted', JSON.stringify(after) === before && after.polluted === undefined && ({}).polluted === undefined, after);
    const h = (await get(null, '/api/health', { headers: { 'X-Health-Key': 'qa-health' } })).json;
    check('queue and calls are empty at the end', h.community?.queue === 0 && h.community?.calls === 0, h.community);
  }
} catch (e) { check(`script finished (${e.message})`, false, e.stack?.split('\n').slice(0, 3).join(' | ')); } finally { await srv.stop(); }
const r = summary();
try { (await import('node:fs')).rmSync(data, { recursive: true, force: true }); } catch { /* windows may hold it briefly */ }
process.exit(r.failed ? 1 : 0);

// Bolo v5 backend QA 5/5 — the JSON files under parallel writes, a server restart mid-session and mid-call,
// a kill right after an acknowledged write, a damaged data file, the 500-row call log.
//   node qa/v5-backend-restart.mjs        (about 2.5 minutes: one real 62 s call)
import fs from 'node:fs';
import path from 'node:path';
import { F, Sock, check, get, info, post, ready, readJson, section, seedUsers, sleep, startServer, summary, tmpDir } from './v5-backend-lib.mjs';

const data = tmpDir('restart');
const N = 30;
const U = seedUsers(data, Array.from({ length: N }, (_, i) => ({ name: `Person Number${i}` })));
const [A, B, C, D] = U;
const B2 = U[10]; const C2 = U[4]; const D2 = U[14];        // pairs that did not block each other in the first section
const ENV = { MATCH_RELAX_MS: '1', MATCH_ACCEPT_MS: '3000', FIND_MAX: '100000' };
let srv = await startServer({ data, env: ENV });
const ev = (u, body) => post(u, '/api/progress/event', body);

try {
  section('parallel writes: 30 accounts x 24 requests at once');
  {
    const adj = ['Talk', 'Chat', 'Sunny', 'Brave', 'Happy', 'Calm']; const noun = ['Star', 'Tiger', 'Panda', 'Falcon', 'River'];
    await Promise.all(U.map((u, i) => ready(u, { username: `${adj[i % 6]}${noun[i % 5]}${10 + i}`, gender: i % 2 ? 'female' : 'male' })));
    const jobs = [];
    for (const [i, u] of U.entries()) {
      for (let k = 0; k < 10; k++) jobs.push(ev(u, { id: `s${k}`, kind: 'session', seconds: 60 }));          // 10 x 15 XP
      for (let k = 0; k < 5; k++) jobs.push(ev(u, { id: 'dup', kind: 'vocab', words: 3 }));                   // one id, 5 times: 6 XP once
      for (let k = 0; k < 4; k++) jobs.push(post(u, '/api/me', { interests: [`topic${k}`], level: ['A2', 'B1', 'B2', 'C1'][k] }));
      for (let k = 0; k < 3; k++) jobs.push(post(u, '/api/blocks', { uid: U[(i + 1 + k) % N].uid }));
      jobs.push(post(u, '/api/plan/done', { day: 1 })); jobs.push(post(u, '/api/progress/start', { gameId: 'g', difficulty: 'easy' }));
    }
    const rs = await Promise.all(jobs);
    check(`${jobs.length} parallel requests: none failed (5xx / network)`, rs.every((r) => r.status > 0 && r.status < 500), [...new Set(rs.filter((r) => !(r.status > 0 && r.status < 500)).map((r) => r.status))]);
    await sleep(800);
    const api = await Promise.all(U.map(async (u) => ({ xp: (await get(u, '/api/progress')).json.xp, blocks: (await get(u, '/api/blocks')).json.blocked.length })));
    check('every account: xp 156 (10 sessions + the duplicated id once), 3 blocks', api.every((x) => x.xp === 156 && x.blocks === 3), api.filter((x) => x.xp !== 156 || x.blocks !== 3).slice(0, 3));
    const pj = readJson(data, 'progress.json'); const cj = readJson(data, 'community.json');
    check('progress.json and community.json on disk hold the same numbers for all 30', !!pj && !!cj && U.every((u) => pj[u.mobile]?.xp === 156 && cj[u.mobile]?.blocked.length === 3 && pj[u.mobile]?.plan?.days[0].done === true && pj[u.mobile]?.tickets.length === 1));
    check('no "save failed" in the server log', !/save failed/.test(srv.log()), srv.log().split('\n').filter((l) => /save failed/.test(l)).slice(0, 3).join(' | '));
    check('no leftover .tmp files', !fs.readdirSync(data).some((f) => f.endsWith('.tmp')), fs.readdirSync(data));
  }

  section('kill -9 right after the server said OK');
  {
    let lost = 0; const trials = 12; const detail = [];
    for (let i = 0; i < trials; i++) {
      const before = (await get(C, '/api/progress')).json.stats.words;
      const r = await ev(C, { id: `kill-${i}`, kind: 'vocab', words: 1 });
      const acked = r.json.progress?.stats.words;
      await srv.kill();
      srv = await startServer({ data, env: ENV });
      const after = (await get(C, '/api/progress')).json.stats.words;
      if (after !== acked) { lost++; detail.push(`trial ${i}: before ${before}, server answered ${acked}, after restart ${after}`); }
    }
    info(`${trials} trials, each: POST event -> 200 -> process killed at once -> restart -> GET: ${lost} acknowledged write(s) were gone. ${detail.slice(0, 2).join(' ; ')}`);
    check('an acknowledged progress event survives a crash that follows it immediately', lost === 0, `${lost} of ${trials} lost`);
    const sweep = [];
    for (const ms of [2, 5, 10, 25, 60, 150]) {
      let gone = 0;
      for (let i = 0; i < 4; i++) { const r = await ev(C, { id: `sw-${ms}-${i}`, kind: 'vocab', words: 1 }); await sleep(ms); await srv.kill(); srv = await startServer({ data, env: ENV }); if ((await get(C, '/api/progress')).json.stats.words !== r.json.progress?.stats.words) gone++; }
      sweep.push(`${ms} ms: ${gone}/4 lost`);
    }
    info(`same test with a pause between the 200 and the kill -> ${sweep.join(', ')}`);
    // the same for a profile save
    let lost2 = 0;
    for (let i = 0; i < 8; i++) {
      const r = await post(D, '/api/me', { interests: [`k${i}`] });
      await srv.kill(); srv = await startServer({ data, env: ENV });
      if ((await get(D, '/api/me')).json.interests?.[0] !== r.json.interests?.[0]) lost2++;
    }
    check('an acknowledged profile save survives a crash that follows it immediately', lost2 === 0, `${lost2} of 8 lost`);
  }

  section('restart mid-session');
  {
    const ticket = (await post(A, '/api/progress/start', { gameId: 'grammar', difficulty: 'hard' })).json.ticket;
    await ev(A, { id: 'before-restart', kind: 'vocab', words: 2 });
    const xp0 = (await get(A, '/api/progress')).json.xp;
    const otpMobile = `93${String(Date.now() % 1e8).padStart(8, '0')}`;
    const otp = await post(null, '/api/auth/otp/send', { mobile: otpMobile });
    const a = new Sock(A); await a.wait('ready'); a.send({ t: 'find', ...F }); await a.wait('queued');
    await sleep(2200);
    await srv.kill();
    await sleep(300);
    check('the waiting socket is closed when the server goes away', a.closed, `closed ${a.closed} code ${a.code}`);
    info(`close code seen by the client: ${a.code}`);
    const down = await get(A, '/api/me');
    info(`request while the server is down: ${down.text.slice(0, 60)}`);
    srv = await startServer({ data, env: ENV });
    check('token still valid after the restart', (await get(A, '/api/me')).status === 200);
    check('xp unchanged after the restart', (await get(A, '/api/progress')).json.xp === xp0);
    const rep = await ev(A, { id: 'before-restart', kind: 'vocab', words: 2 });
    check('an event id credited before the restart is still refused', rep.json.gained === 0, rep.json.gained);
    const tk = await ev(A, { id: 'after-restart', kind: 'quiz', gameId: 'grammar', ticket, total: 1, correct: 1 });
    check('a game ticket opened before the restart still pays (9 XP)', tk.json.gained === 9, tk.text.slice(0, 80));
    const v = await post(null, '/api/auth/otp/verify', { mobile: otpMobile, code: otp.json.devCode });
    info(`an OTP sent before the restart answers ${v.status} ${v.text} afterwards (codes are memory only; the user must ask again)`);
    const a2 = new Sock(A); const rd = await a2.wait('ready'); a2.send({ t: 'find', ...F });
    check('reconnect + find works after the restart', !!rd && !!(await a2.wait('queued')), a2.types());
    a2.close(); await sleep(150);
  }

  section('restart in the middle of a call (62 s)');
  {
    const a = new Sock(A); const b = new Sock(B2); await a.wait('ready'); await b.wait('ready');
    a.send({ t: 'find', ...F }); await a.wait('queued'); b.send({ t: 'find', ...F });
    const m = await a.wait('matched'); await b.wait('matched'); a.send({ t: 'accept' }); b.send({ t: 'accept' });
    check('call started', !!(await a.wait('start')) && !!m);
    info('talking for 62 s...'); await sleep(62000);
    const before = (await get(A, '/api/progress')).json;
    await srv.kill(); await sleep(300);
    info(`both sockets after the kill: A closed=${a.closed} code ${a.code}, B closed=${b.closed} code ${b.code}; frames A got: ${a.types()}`);
    srv = await startServer({ data, env: ENV });
    const log = (readJson(data, 'calls.json') || []).find((c) => c.id === m.callId);
    info(`calls.json row after the restart: ${JSON.stringify({ start: !!log?.start, seconds: log?.seconds, end: log?.end })}`);
    const c1 = await ev(A, { id: `c-${m.callId}`, kind: 'call' });
    const after = (await get(A, '/api/progress')).json;
    check('a 62 s call cut by a server restart is still credited (3 XP, calls +1)', c1.json.gained === 3 && after.stats.calls === before.stats.calls + 1, `answer: gained ${c1.json.gained}, reason ${c1.json.reason}; calls ${before.stats.calls} -> ${after.stats.calls}, callSeconds ${before.stats.callSeconds} -> ${after.stats.callSeconds}`);
    const fb = await post(A, '/api/calls/feedback', { callId: m.callId, rating: 4 });
    const rp = await post(B2, '/api/reports', { uid: A.uid, callId: m.callId, reason: 'other' });
    check('rating and report for that call still work after the restart', fb.status === 200 && rp.status === 200, `${fb.status} ${rp.status}`);
    await post(B2, '/api/blocks/remove', { uid: A.uid });
  }

  section('call log keeps 500 rows across a restart');
  {
    const a = new Sock(C2); const b = new Sock(D2); await a.wait('ready'); await b.wait('ready');
    a.send({ t: 'find', ...F }); await a.wait('queued'); b.send({ t: 'find', ...F });
    const m = await a.wait('matched'); await b.wait('matched'); a.send({ t: 'accept' }); b.send({ t: 'accept' }); await a.wait('start');
    await sleep(1200); a.send({ t: 'end' }); const en = await a.wait('ended');
    check('a real call between two accounts ended', en?.seconds >= 1, en);
    let made = 0;
    for (let i = 0; i < 505; i++) {
      const ka = a.mark(); const kb = b.mark();
      a.send({ t: 'find', ...F }); b.send({ t: 'find', ...F });
      if (await a.wait('matched', 1500, ka)) made++;
      await b.wait('matched', 500, kb);
      a.send({ t: 'cancel' }); b.send({ t: 'cancel' });
      await sleep(50);
    }
    info(`${made} further matches made (never accepted)`);
    const live = await post(D2, '/api/reports', { uid: C2.uid, callId: m.callId, reason: 'harassment' });
    check('before a restart the call can still be reported', live.status === 200, `${live.status} ${live.text}`);
    await post(D2, '/api/blocks/remove', { uid: C2.uid });
    a.close(); b.close(); await sleep(400);
    await srv.kill(); srv = await startServer({ data, env: ENV });
    const rows = readJson(data, 'calls.json');
    const x = await ev(C2, { id: `c-${m.callId}`, kind: 'call' });
    const rp = await post(C2, '/api/reports', { uid: D2.uid, callId: m.callId, reason: 'harassment' });
    const fb = await post(C2, '/api/calls/feedback', { callId: m.callId, rating: 1 });
    check('after 500 later matches + a restart the call can still be reported / rated / claimed', rp.status === 200 && fb.status === 200 && x.json.reason !== 'NO_CALL', `calls.json rows ${rows.length}, has the call: ${rows.some((c) => c.id === m.callId)}; report ${rp.status} ${rp.text}, feedback ${fb.status} ${fb.text}, call event reason ${x.json.reason}`);
  }

  section('a damaged data file');
  {
    await srv.kill();
    const pf = path.join(data, 'progress.json'); const good = fs.readFileSync(pf, 'utf8');
    fs.writeFileSync(pf, good.slice(0, Math.floor(good.length / 2)));                   // half a file: a copy that was cut short, a full disk
    srv = await startServer({ data, env: ENV });
    const startLog = srv.log();
    const p = (await get(A, '/api/progress')).json;
    info(`server log at start with a half-written progress.json: ${JSON.stringify(startLog.trim().split('\n').slice(0, 3))}`);
    check('the server refuses to start (or warns loudly) on an unreadable progress.json instead of treating it as empty', !(await srv.alive()) || /progress\.json/i.test(startLog), `it started normally; A's xp is now ${p.xp} (was 150+), level ${p.level}`);
    await ev(B, { id: 'after-damage', kind: 'session', seconds: 60 });
    await sleep(500);
    const now = fs.readFileSync(pf, 'utf8');
    const kept = fs.readdirSync(data).filter((f) => /progress/.test(f));
    const size = (() => { try { return `${Object.keys(JSON.parse(now)).length} account(s)`; } catch { return 'the damaged content, untouched'; } })();
    check('the damaged file is never overwritten, and a copy of it is kept', now === good.slice(0, Math.floor(good.length / 2)) && kept.some((f) => /^progress\.json\.corrupt-/.test(f)), `files: ${kept.join(', ')}; progress.json is now ${now.length} bytes holding ${size} (before: ${good.length} bytes, ${Object.keys(JSON.parse(good)).length} accounts)`);
    await srv.kill();
    srv = await startServer({ data, env: ENV });
    check('a second start attempt makes no second copy (a restart loop cannot fill the disk)', fs.readdirSync(data).filter((f) => /^progress\.json\.corrupt-/.test(f)).length === 1, fs.readdirSync(data).filter((f) => /progress/.test(f)));
    // the operator restores the file: the server starts with every account's numbers back
    await srv.kill();
    fs.writeFileSync(pf, good);
    srv = await startServer({ data, env: ENV });
    const back = (await get(A, '/api/progress')).json;
    check('with the file restored the server starts and the XP is back', (await srv.alive()) && back.xp >= 150, `alive ${await srv.alive()}, xp ${back.xp}`);
    // users.json
    await srv.kill();
    const uf = path.join(data, 'users.json'); const ug = fs.readFileSync(uf, 'utf8');
    fs.writeFileSync(uf, ug.slice(0, ug.length - 20));
    srv = await startServer({ data, env: ENV });
    const me = await get(A, '/api/me');
    const up = await srv.alive();
    info(`with a cut-short users.json: server alive ${up}; a token answers ${me.status} ${me.text.slice(0, 60)}; log: ${JSON.stringify(srv.log().trim().split('\n').slice(0, 2))}`);
    // the fix refuses to start (loudly) instead of running with no accounts; "signed out" (401) must never be the answer
    check('an unreadable users.json does not silently sign every account out (the server refuses to start and says why, or still knows the accounts)', (!up && /users\.json/i.test(srv.log()) && fs.readFileSync(uf, 'utf8') === ug.slice(0, ug.length - 20)) || me.status === 200, `${me.status} ${me.text}`);
    await srv.kill();
    fs.writeFileSync(uf, ug);
    srv = await startServer({ data, env: ENV });
    check('with users.json restored every token works again', (await get(A, '/api/me')).status === 200);
  }
} finally { await srv.stop(); }
process.exit(summary().failed ? 1 : 0);

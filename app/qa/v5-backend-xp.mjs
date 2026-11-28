// Bolo v5 backend QA 3/5 — game tickets, XP and call-XP cheating, idempotency, badges.
// Runs with the PRODUCTION ticket floor (2 s a question), so it sleeps about 25 s in total.
//   node qa/v5-backend-xp.mjs
import { F, Sock, check, get, http, info, post, ready, section, seedUsers, sleep, startServer, summary, tmpDir } from './v5-backend-lib.mjs';

const data = tmpDir('xp');
const [P, Q, R, S, E, G, H, N] = seedUsers(data, [{ name: 'Parallel Player' }, { name: 'Quiz Logic' }, { name: 'Rival Other' }, { name: 'Session Farmer' }, { name: 'Esha Call' }, { name: 'Gopal Call' }, { name: 'Harish Outsider' }, { name: 'Numbers Person' }]);
const srv = await startServer({ data, env: { MATCH_RELAX_MS: '200', MATCH_ACCEPT_MS: '3000' } });
const ev = (u, body) => post(u, '/api/progress/event', body);
const start = async (u, gameId = 'grammar', difficulty = 'hard') => (await post(u, '/api/progress/start', { gameId, difficulty })).json.ticket;
let n = 0; const id = () => `e${Date.now()}-${n++}`;

try {
  // ---- tickets opened now, results sent after the 2 s x total floor
  const pt = []; for (let i = 0; i < 13; i++) pt.push(await start(P, 'grammar', 'hard'));
  const t0 = Date.now();
  const t1 = await start(Q, 'g1', 'easy'); const t2 = await start(Q, 'g1', 'hard'); const t3 = await start(Q, 'g1', 'hard'); const t5 = await start(Q, 'g1', 'medium');
  const rt = await start(R, 'g1', 'hard');

  section('numbers and shapes (no waiting needed)');
  {
    const bad = [];
    for (const b of [{ total: 31, correct: 1 }, { total: 5, correct: 6 }, { total: 4.5, correct: 1 }, { total: '5', correct: 5 }, { total: -1, correct: -1 }, { total: 1e308, correct: 1 }, { total: null, correct: 0 }, { total: [5], correct: [5] }, { total: 5, correct: 5, difficulty: 'insane' }, { total: 5, correct: 5, difficulty: ['hard'] }]) {
      const r = await ev(N, { id: id(), kind: 'quiz', gameId: 'g1', ...b });
      if (r.status !== 400) bad.push(`${JSON.stringify(b)} -> ${r.status}`);
    }
    check('10 invalid quiz bodies all answer 400', bad.length === 0, bad.join(' ; '));
    const nan = await http(N, 'POST', '/api/progress/event', '{"id":"n1","kind":"session","seconds":NaN}', { raw: true });
    check('NaN literal -> 400 BAD_JSON', nan.status === 400 && nan.json.error === 'BAD_JSON', nan.text);
    for (const [b, want] of [[{ kind: 'session', seconds: -5 }, 400], [{ kind: 'session', seconds: '60' }, 400], [{ kind: 'vocab', words: -1 }, 400], [{ kind: 'session', seconds: 1e308 }, 200], [{ kind: 'session', seconds: 59.9 }, 200], [{ kind: 'nope' }, 400], [{ kind: 'session', id: 'x'.repeat(81) }, 400]]) {
      const r = await ev(N, { id: id(), ...b });
      check(`event ${JSON.stringify(b).slice(0, 60)} -> ${want}`, r.status === want, `${r.status} ${r.text.slice(0, 80)}`);
    }
    const pr = (await get(N, '/api/progress')).json;
    check('no NaN / null / negative anywhere in Progress', !/NaN|null|-\d/.test(JSON.stringify({ ...pr, badges: [] })), JSON.stringify(pr).slice(0, 200));
    info(`after seconds 1e308 + 59.9: xp ${pr.xp}, speakSeconds ${pr.stats.speakSeconds}, sessions ${pr.stats.sessions}`);
  }

  section('ticket rules');
  {
    const early = await ev(Q, { id: 'early-1', kind: 'quiz', gameId: 'g1', ticket: t5, total: 5, correct: 5 });
    check('result sent at once (before 2 s x 5): NO_TICKET, 0 XP', early.json.gained === 0 && early.json.reason === 'NO_TICKET', early.text.slice(0, 80));
    info('waiting for the 2 s x total floor...');
    await sleep(Math.max(0, 10300 - (Date.now() - t0)));
    const wrongGame = await ev(Q, { id: id(), kind: 'quiz', gameId: 'g2', ticket: t1, total: 5, correct: 5 });
    check('ticket of another game: NO_TICKET', wrongGame.json.reason === 'NO_TICKET' && wrongGame.json.gained === 0);
    const stolen = await ev(R, { id: id(), kind: 'quiz', gameId: 'g1', ticket: t1, total: 5, correct: 5 });
    check("another account's ticket: NO_TICKET", stolen.json.reason === 'NO_TICKET' && stolen.json.gained === 0);
    const ok = await ev(Q, { id: 'ok-1', kind: 'quiz', gameId: 'g1', ticket: t1, total: 5, correct: 5, difficulty: 'hard', skill: 'grammar' });
    check('own ticket: paid with the difficulty of the ticket (easy 5x4=20, gold), not the "hard" in the body', ok.json.gained === 20 && ok.json.medal === 'gold', ok.text.slice(0, 80));
    const reuse = await ev(Q, { id: id(), kind: 'quiz', gameId: 'g1', ticket: t1, total: 5, correct: 5 });
    check('ticket used twice: NO_TICKET', reuse.json.reason === 'NO_TICKET' && reuse.json.gained === 0);
    const sameId = await ev(Q, { id: 'ok-1', kind: 'quiz', gameId: 'g1', ticket: t2, total: 5, correct: 5 });
    check('credited id sent again with a fresh ticket: 0 XP', sameId.json.gained === 0);
    // Q's four tickets were opened together. The floor is per account now (B5-06): after one paid 5-question result
    // the next one needs its own 10 s, so the script waits where it used to send the next result at once.
    const soon = await ev(Q, { id: id(), kind: 'quiz', gameId: 'g1', ticket: t2, total: 5, correct: 5 });
    check('a second ticket opened at the same time does not pay right after the first (NO_TICKET, ticket kept)', soon.json.gained === 0 && soon.json.reason === 'NO_TICKET', soon.text.slice(0, 80));
    await sleep(10200);
    const par = await Promise.all(Array.from({ length: 10 }, () => ev(Q, { id: id(), kind: 'quiz', gameId: 'g1', ticket: t2, total: 5, correct: 5 })));
    check('one ticket, 10 parallel results with different ids: exactly one is paid', par.filter((r) => r.json.gained > 0).length === 1, par.map((r) => r.json.gained));
    await sleep(10200);
    const retryEarly = await ev(Q, { id: 'early-1', kind: 'quiz', gameId: 'g1', ticket: t5, total: 5, correct: 5 });
    const retryNew = await ev(Q, { id: id(), kind: 'quiz', gameId: 'g1', ticket: t5, total: 5, correct: 5 });
    check('early result: its id is spent, the ticket is not (retry with a new id is paid 30)', retryEarly.json.gained === 0 && retryNew.json.gained === 30, [retryEarly.json.gained, retryNew.json.gained]);
    const zero = await ev(Q, { id: id(), kind: 'quiz', gameId: 'g1', ticket: t3, total: 0, correct: 0 });
    const after = await ev(Q, { id: id(), kind: 'quiz', gameId: 'g1', ticket: t3, total: 5, correct: 5 });
    info(`a 0/0 result uses the ticket up: first ${zero.json.gained} (${zero.json.reason || 'no reason'}), the real result after it ${after.json.gained} (${after.json.reason || 'paid'})`);
    const forged = await ev(Q, { id: id(), kind: 'quiz', gameId: 'g1', ticket: 'AAAAAAAAAAAAAAAA', total: 5, correct: 5 });
    const typed = await ev(Q, { id: id(), kind: 'quiz', gameId: 'g1', ticket: { id: rt }, total: 5, correct: 5 });
    check('made-up ticket / ticket as an object: NO_TICKET', forged.json.reason === 'NO_TICKET' && typed.json.reason === 'NO_TICKET');
    const st = (await get(Q, '/api/progress')).json;
    info(`Q after all of the above: xp ${st.xp}, quizzes ${st.stats.quizzes} (every refused result still counts in stats), accuracy ${st.stats.quizCorrect}/${st.stats.quizTotal}`);
  }

  section('many tickets open at once (the 2 s a question floor is per ticket, not per account)');
  {
    const t = Date.now();
    const rs = []; for (let i = 0; i < 13; i++) rs.push((await ev(P, { id: id(), kind: 'game', gameId: 'grammar', ticket: pt[i], total: 5, correct: 5, skill: 'grammar' })).json);
    const xp = rs.reduce((a, r) => a + (r.gained || 0), 0); const medals = rs.filter((r) => r.medal).length;
    const pr = rs[12].progress;
    info(`13 tickets opened together, ${Math.round((t - t0) / 1000)} s later 13 "5/5 hard" results in ${Date.now() - t} ms: +${xp} XP, ${medals} medals (${JSON.stringify(pr.medals)}), badges ${JSON.stringify(pr.badges.map((b) => b.id))}, weekly ${JSON.stringify(pr.weekly.map((w) => `${w.id} ${w.done}/${w.goal}`))}`);
    // The floor is per account: since the tickets were opened, `t - t0` ms passed, so at most floor(that / 10 s) results
    // of 5 questions can be paid, whatever the number of tickets (and only 5 tickets stay open at all).
    const fits = Math.floor((Date.now() - t0) / 10000); const paid = rs.filter((r) => r.gained > 0).length;
    check('65 "answered" questions are paid only at 2 s a question across the account (130 s of play would be needed for all)', paid >= 1 && paid <= Math.min(5, fits) && xp === paid * 45 && xp < 13 * 45, `+${xp} XP, ${paid} paid, ${medals} platinum medals in ${Math.round((Date.now() - t0) / 1000)} s (room for ${fits})`);
    // (a line here used to check the 12-medals-a-day cap with the 13th parallel result; that cap is checked with a
    //  moving clock in qa/v5-backend-clock.mjs, because 13 results at once are not paid any more.)
    check('every result that was not paid answers NO_TICKET with no medal', rs.filter((r) => r.gained === 0).every((r) => r.reason === 'NO_TICKET' && r.medal === null) && medals === paid, rs.map((r) => r.gained));
    check('grammar badge needs 10 results >= 80 %: reached in the same 10 s', !pr.badges.some((b) => b.id === 'grammar'), pr.badges.map((b) => b.id));
  }

  section('start limits');
  {
    const first = await start(R, 'old', 'easy');
    for (let i = 0; i < 20; i++) await start(R, 'fill', 'easy');
    await sleep(2100);
    const r = await ev(R, { id: id(), kind: 'quiz', gameId: 'old', ticket: first, total: 1, correct: 1 });
    check('more open tickets than the limit (5 now, was 20): the oldest one is dropped (NO_TICKET)', r.json.reason === 'NO_TICKET', r.text.slice(0, 60));
    let limited = 0; for (let i = 0; i < 12; i++) if ((await post(R, '/api/progress/start', { gameId: 'x', difficulty: 'easy' })).status === 429) limited++;
    check('more than 30 starts a minute -> 429', limited > 0, `${limited} of 12 limited`);
    for (const b of [{ gameId: 'a b', difficulty: 'easy' }, { gameId: 'x'.repeat(41), difficulty: 'easy' }, { gameId: 'g', difficulty: 'toString' }, { gameId: 'g', difficulty: '__proto__' }, { gameId: ['g'], difficulty: 'easy' }, { gameId: '', difficulty: 'easy' }]) {
      const s = await post(N, '/api/progress/start', b);
      check(`start ${JSON.stringify(b).slice(0, 50)} -> 400`, s.status === 400, `${s.status} ${s.text}`);
    }
  }

  section('what a client can still claim without doing anything (README "Honest limits": re-measured)');
  {
    const t = Date.now();
    let last; for (let i = 0; i < 60; i++) last = (await ev(S, { id: id(), kind: 'session', seconds: 0 })).json;
    info(`60 x {kind:"session",seconds:0} in ${Date.now() - t} ms: xp ${last.progress.xp}, todayXp ${last.progress.todayXp}, sessions ${last.progress.stats.sessions}, speakSeconds ${last.progress.stats.speakSeconds}, badges ${JSON.stringify(last.progress.badges.map((b) => b.id))}`);
    check('a 0-second session earns nothing', last.progress.xp === 0, `xp ${last.progress.xp} after 60 zero-second sessions`);
    const v = (await ev(S, { id: id(), kind: 'vocab', words: 50 })).json;
    info(`one {kind:"vocab",words:50}: gained ${v.gained} (cap reached), words ${v.progress.stats.words}, new badges ${JSON.stringify(v.newBadges)}`);
    const sp = (await ev(S, { id: id(), kind: 'session', seconds: 1800 })).json; const sp2 = (await ev(S, { id: id(), kind: 'session', seconds: 1800 })).json;
    info(`two {kind:"session",seconds:1800}: new badges ${JSON.stringify([...sp.newBadges, ...sp2.newBadges])}, weekly ${JSON.stringify(sp2.progress.weekly.map((w) => `${w.id} ${w.done}/${w.goal}`))}`);
    check('daily cap 600 holds', sp2.progress.todayXp <= 600 && sp2.progress.xp <= 600, sp2.progress.todayXp);
  }

  section('call XP only from the server call log');
  {
    await ready(E, { username: 'EagerOwl51', gender: 'female' }); await ready(G, { username: 'JollyPeak52', gender: 'male' }); await ready(H, { username: 'WittyWave53', gender: 'male' });
    const e = new Sock(E); const g = new Sock(G); await e.wait('ready'); await g.wait('ready');
    // 1. a match that is never accepted
    e.send({ t: 'find', ...F }); await e.wait('queued'); g.send({ t: 'find', ...F });
    const m1 = await e.wait('matched'); await g.wait('matched');
    const c1 = await ev(E, { id: `c-${m1.callId}`, kind: 'call', seconds: 1800 });
    check('match not started yet: NO_CALL', c1.json.reason === 'NO_CALL' && c1.json.gained === 0, c1.text.slice(0, 60));
    e.send({ t: 'accept' }); g.send({ t: 'accept' }); await e.wait('start'); await g.wait('start');
    const c2 = await ev(E, { id: id(), kind: 'call', callId: m1.callId, seconds: 1800 });
    check('call still running: NO_CALL', c2.json.reason === 'NO_CALL' && c2.json.gained === 0, c2.text.slice(0, 60));
    await sleep(700); e.send({ t: 'end' });
    const en = await e.wait('ended');
    const c3 = await ev(H, { id: id(), kind: 'call', callId: m1.callId });
    check("someone else's finished call: NO_CALL", c3.json.reason === 'NO_CALL', c3.text.slice(0, 60));
    const c4 = await ev(E, { id: `c-${m1.callId}`, kind: 'call', seconds: 1800 });
    check(`finished ${en?.seconds} s call claimed with seconds:1800: 0 XP (under 60 s), server seconds used`, c4.json.gained === 0 && c4.json.progress.stats.callSeconds === en?.seconds, [c4.json.gained, c4.json.progress.stats.callSeconds]);
    const c5 = await ev(E, { id: id(), kind: 'call', callId: m1.callId }); const c6 = await ev(E, { id: `c-${m1.callId}`, kind: 'call' });
    check('same call again under other ids: counted once', c6.json.progress.stats.calls === 1 && c5.json.gained === 0, c6.json.progress.stats.calls);
    // 2. ten one-second calls between two accounts
    let made = 1;
    for (let i = 0; i < 9; i++) {
      const me = e.mark(); const mg = g.mark();
      await sleep(250);
      e.send({ t: 'find', ...F }); g.send({ t: 'find', ...F });
      const m = await e.wait('matched', 4000, me); if (!m) { info(`round ${i}: no match (${e.types(me)})`); continue; }
      await g.wait('matched', 2000, mg);
      e.send({ t: 'accept' }); g.send({ t: 'accept' }); await e.wait('start', 2000, me);
      await sleep(600); e.send({ t: 'end' }); await e.wait('ended', 2000, me);
      await ev(E, { id: `c-${m.callId}`, kind: 'call' }); made++;
    }
    const pe = (await get(E, '/api/progress')).json;
    info(`${made} calls of about 1 s between the same two accounts in ${Math.round((Date.now() - t0) / 1000)} s of test time: calls ${pe.stats.calls}, callSeconds ${pe.stats.callSeconds}, xp ${pe.xp}, badges ${JSON.stringify(pe.badges.map((b) => b.id))}`);
    check('the "confidence" badge (10 calls) is not earned by ten 1-second calls with the same partner', !pe.badges.some((b) => b.id === 'confidence'), `calls ${pe.stats.calls}, callSeconds ${pe.stats.callSeconds}`);
    e.close(); g.close();
  }
  check('server still alive', await srv.alive());
} finally { await srv.stop(); }
process.exit(summary().failed ? 1 : 0);

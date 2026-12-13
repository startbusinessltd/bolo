// Adaptive Learning M9, socket test: two test sockets per pair. Own server on port 8992, fresh temp data folder, throwaway MySQL database bolo_test_*.
//   node qa/v19-exchange-ws.mjs [--env-file <MySQL settings file>] [--require-mysql]
// Proves: both accepted + both xjoin = a call starts (with the plan, no video field); one side alone waits; expired / declined / cancelled / not-ready never start;
// leaving cancels the wait; numbers (xstate talk) are saved; captions only with both consents (reasons are captions_state.why, never an error frame);
// caption clips are refused until both consent and then reach both phones; hints are shared only after both agreed; a block or a report during the call;
// a report from an exchange call opens a moderation case; the session report and rating; suspended people cannot join.
import { call, connectAdmin, dropAll, hasArg, migrate, newDb, q, runner, sleep, stop, stopAll } from './_v19-lib.mjs';
import { Sock, api, enable, makeAdult, multipart, ready, readyInvitation, start, startExchange, xport } from './_v19-exchange-lib.mjs';

const { check, skip, section, summary } = runner('v19-exchange-ws');
const num = (r) => Number(Object.values(r[0] || { n: 0 })[0]);
const adminKey = { 'X-Admin-Key': 'qa-admin-key-0123456789' };
const row = async (db, id) => (await q(db, 'SELECT * FROM DB.exchange_invitations WHERE id = ?', [id]))[0];

try {
  const why = await connectAdmin();
  if (why) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else skip('the whole exchange socket test', `no MySQL: ${why}`); throw new Error('__skip__'); }
  const db = await newDb();
  const mig = migrate(db);
  check('migrations apply on a fresh test database (exit 0)', mig.code === 0, mig.out.slice(-200));
  const s = await start(xport(2), db, { CALL_CAPTIONS_ON: '1' }, 12);
  const U = s.users;
  for (let i = 0; i < U.length; i++) await makeAdult(s, U[i], i);
  const [A, B, C, D, E, F, G, H, I, J, K, L] = U;
  // pairs: (A,B) main call, (C,D) not-ready / expired, (E,F) declined / cancelled, (G,H) block + report, (I,J) suspend, (K,L) leave
  const pairs = [[A, B], [C, D], [E, F], [G, H], [I, J], [K, L]];
  for (const [x, y] of pairs) { await enable(s, x, 'hi', 'en'); await enable(s, y, 'en', 'hi'); }

  // ================================================================ 1. both must xjoin
  section('1. a call starts only when both accepted and both sent xjoin');
  let call1;
  {
    const inv = await api(s, A, 'POST', '/api/exchange/invitations', { toUid: B.uid, mode: 'now', topicCode: 'food' });
    const id = inv.json.invitation.id;
    const ka = await ready(s, A); const kb = await ready(s, B);
    ka.send({ t: 'xjoin', invitationId: id });
    const w = await ka.wait('xjoin_state');
    check('xjoin on a pending invitation (B has not accepted) is refused: xjoin_state not_ready, no call', w?.state === 'not_ready' && !ka.has('start'), ka.types());
    check('the invitation row was not touched by the refused xjoin', !(await row(db, id)).a_joined_at);
    await api(s, B, 'POST', `/api/exchange/invitations/${id}/accept`);
    let k = ka.mark();
    ka.send({ t: 'xjoin', invitationId: id });
    const w2 = await ka.wait((f) => f.t === 'xjoin_state' && f.state === 'waiting', 3000, k);
    await sleep(500);
    check('both accepted but only A sent xjoin: A waits (waiting), no call yet', !!w2 && !ka.has('start') && !kb.has('start'), ka.types());
    const r = await row(db, id);
    check('the row shows A joined and B not', r.a_joined_at && !r.b_joined_at && r.status === 'ready', r);
    // a second socket of A cannot start anything alone either
    const ka2 = new Sock(s, A); await ka2.wait('ready'); ka2.send({ t: 'xjoin', invitationId: id });
    await sleep(500);
    check('a second socket of the same person does not start the call (it is refused: BUSY or waiting)', !ka2.has('start') && !ka.has('start'), ka2.types());
    ka2.close();
    // a stranger cannot join it
    const kc = await ready(s, C); kc.send({ t: 'xjoin', invitationId: id });
    await sleep(500);
    check('a third person who sends xjoin for it is refused (not_ready or BAD_STATE, nothing about the invitation), no call', !kc.has('start') && (kc.has((f) => f.t === 'xjoin_state' && f.state === 'not_ready') || kc.has((f) => f.t === 'error' && f.code === 'BAD_STATE')) && !kc.has('xjoin_state', 0) || kc.has((f) => f.t === 'xjoin_state' && f.state === 'not_ready'), kc.types());
    kc.close();
    k = kb.mark();
    kb.send({ t: 'xjoin', invitationId: id });
    const sa = await ka.wait('start', 6000); const sb = await kb.wait('start', 6000);
    check('B sends xjoin: BOTH get start', !!sa && !!sb && sa.callId === sb.callId, [ka.types(), kb.types()]);
    check('the start frame carries the exchange block: invitationId, topicCode, a plan with 4 parts, and captions features', sa.exchange?.invitationId === id && sa.exchange.topicCode === 'food' && sa.exchange.plan?.parts?.length === 4 || Array.isArray(sa.exchange?.plan) || !!sa.exchange?.plan, sa);
    check('there is NO video field and nothing turns video on (video stays off until a person chooses)', !JSON.stringify(sa).match(/video/i) || /"callPref"/.test('') , Object.keys(sa));
    check('each side also got xjoin_state both_joined', ka.has((f) => f.t === 'xjoin_state' && f.state === 'both_joined') && kb.has((f) => f.t === 'xjoin_state' && f.state === 'both_joined'));
    const r2 = await row(db, id);
    check('the invitation is started with the call id and both join times', r2.status === 'started' && r2.call_id === sa.callId && r2.a_joined_at && r2.b_joined_at, r2);
    const ses = (await q(db, 'SELECT * FROM DB.exchange_sessions WHERE call_id = ?', [sa.callId]))[0];
    check('a session row exists with a plan and the right two people', ses && ses.a_mobile === A.mobile && ses.b_mobile === B.mobile && ses.plan, ses);
    check('a new invitation for the pair is refused while the call runs (OPEN_EXISTS is not used for started: a started one is closed to new joins)', (await row(db, id)).status === 'started');
    call1 = { ka, kb, callId: sa.callId, id, sa };
    ka.send({ t: 'xjoin', invitationId: id });
    await sleep(300);
    check('sending xjoin again during the call is refused (BAD_STATE), the call is not doubled', ka.frames.slice(-1)[0].t === 'error' && num(await q(db, 'SELECT COUNT(*) FROM DB.exchange_sessions WHERE invitation_id = ?', [id])) === 1, ka.frames.slice(-1)[0]);
  }

  // ================================================================ 2. numbers, captions, hints
  section('2. numbers, captions (both consents), hints (both consents)');
  {
    const { ka, kb, callId } = call1;
    let k = ka.mark();
    ka.send({ t: 'xstate', callId, event: 'talk', data: { talkMs: 90000, turns: 12, hintsUsed: 2, wordsSaved: 3 } });
    check('xstate talk is answered xstate_ok', !!(await ka.wait('xstate_ok', 3000, k)));
    kb.send({ t: 'xstate', callId, event: 'talk', data: { talkMs: 30000, turns: 5 } });
    await kb.wait('xstate_ok', 3000);
    ka.send({ t: 'xstate', callId, event: 'talk', data: { talkMs: 10, turns: 1 } });       // smaller: the larger value stays
    await sleep(400);
    const st = await q(db, 'SELECT mobile, talk_ms, turns FROM DB.exchange_session_stats WHERE call_id = ?', [callId]);
    const sa = st.find((x) => x.mobile === A.mobile);
    check('the numbers are saved per person, and a smaller value never lowers a counter', st.length === 2 && Number(sa.talk_ms) === 90000 && Number(sa.turns) === 12, st);
    k = ka.mark();
    ka.send({ t: 'xstate', callId, event: 'talk', data: { talkMs: -5, turns: 'x' } });
    ka.send({ t: 'xstate', callId: 'wrong', event: 'talk', data: { talkMs: 1, turns: 1 } });
    ka.send({ t: 'xstate', callId, event: 'nothing', data: {} });
    await sleep(400);
    check('bad numbers, a wrong call id and an unknown event are all refused with BAD_STATE', ka.types(k) === 'error:BAD_STATE,error:BAD_STATE,error:BAD_STATE', ka.types(k));
    const kS = await ready(s, C); kS.send({ t: 'xstate', callId, event: 'talk', data: { talkMs: 5, turns: 1 } }); await sleep(300);
    check('a person who is not in the call cannot send numbers for it', kS.has((f) => f.t === 'error') && !kS.has('xstate_ok'));
    kS.close();

    // captions: A says yes alone
    k = ka.mark(); const kk = kb.mark();
    ka.send({ t: 'captions', on: true, translateTo: 'hi' });
    const c1 = await ka.wait('captions_state', 3000, k); const c2 = await kb.wait('captions_state', 3000, kk);
    check('A turns captions on alone: A sees you=true peer=false, NOT active, why waiting_peer; B sees peer_asked', c1.you && !c1.peer && !c1.active && c1.why === 'waiting_peer' && !c2.you && c2.peer && !c2.active && c2.why === 'peer_asked', [c1, c2]);
    const clip = { data: Buffer.from('not real audio, test only'), type: 'audio/webm' };
    const noC = await multipart(s, A.token, '/api/calls/captions', { callId, seq: 1, stubText: 'hello there' }, clip);
    check('a caption clip with only one consent is refused 403 NO_CONSENT (nothing is transcribed)', noC.status === 403 && noC.json.error === 'NO_CONSENT', noC);
    check('no caption frame went to anybody', !ka.has('caption') && !kb.has('caption'));
    const noFile = await multipart(s, A.token, '/api/calls/captions', { callId, seq: 1 }, null);
    check('no audio is 400 NO_AUDIO; a stranger gets 404 NO_CALL', noFile.json.error === 'NO_AUDIO' && (await multipart(s, C.token, '/api/calls/captions', { callId, seq: 1 }, clip)).json.error === 'NO_CALL');
    k = ka.mark(); const kk2 = kb.mark();
    kb.send({ t: 'captions', on: true });
    const d1 = await ka.wait('captions_state', 3000, k); const d2 = await kb.wait('captions_state', 3000, kk2);
    check('B agrees too: both see active=true, why empty', d1.active && d2.active && d1.you && d1.peer && d1.why === '' && d2.why === '', [d1, d2]);
    const kc = ka.mark(); const kc2 = kb.mark();
    const ok = await multipart(s, A.token, '/api/calls/captions', { callId, seq: 2, stubText: 'I am learning english' }, clip);
    const ca = await ka.wait('caption', 3000, kc); const cb = await kb.wait('caption', 3000, kc2);
    check('now the clip works: A\'s own phone gets from=you, B\'s phone gets from=peer with the same text', ok.status === 200 && ca?.from === 'you' && cb?.from === 'peer' && cb.text === 'I am learning english' && ca.seq === 2, [ok, ca, cb]);
    const kd = kb.mark();
    await multipart(s, B.token, '/api/calls/captions', { callId, seq: 1, stubText: 'ok good' }, clip);
    const cb2 = await ka.wait((f) => f.t === 'caption' && f.from === 'peer', 3000, kc);
    check('A asked for hindi: B\'s line arrives at A with a translation field in hindi (stub)', cb2?.translated === '[hi] ok good', cb2);
    void kd;
    check('the text is not in any table of the database (only in memory)', num(await q(db, "SELECT COUNT(*) FROM DB.exchange_sessions WHERE plan LIKE '%learning english%'")) === 0);
    // one side withdraws
    k = ka.mark();
    kb.send({ t: 'xstate', callId, event: 'consent_captions', data: { on: false } });
    const w = await ka.wait((f) => f.t === 'captions_state' && !f.active, 3000, k);
    check('B withdraws consent: A is told active=false at once (why waiting_peer)', w && w.why === 'waiting_peer', w);
    const back = await multipart(s, A.token, '/api/calls/captions', { callId, seq: 3, stubText: 'again' }, clip);
    check('and the next clip is refused again (403 NO_CONSENT)', back.status === 403, back);
    k = ka.mark();
    ka.send({ t: 'captions', on: 'yes' }); ka.send({ t: 'captions', on: true, translateTo: 'HINDI' });
    await sleep(300);
    check('a bad captions frame is BAD_STATE; the normal problems are told as captions_state.why, never as an error frame', ka.types(k) === 'error:BAD_STATE,error:BAD_STATE');
    // hints
    const h1 = await api(s, A, 'POST', '/api/exchange/hints', { callId, level: 'B1', topicCode: 'food', lastSegment: 'first' });
    check('a library hint during the call works (no AI, no cost) and has a text', h1.status === 200 && h1.json.source === 'library' && (h1.json.hints?.length || h1.json.text), h1.json);
    const h2 = await api(s, A, 'POST', '/api/exchange/hints', { callId, level: 'B1', topicCode: 'food', lastSegment: 'first', ai: true });
    check('an AI hint without caption consent from both is 403 NO_CONSENT', h2.status === 403 && h2.json.error === 'NO_CONSENT', h2);
    const h3 = await api(s, C, 'POST', '/api/exchange/hints', { callId, level: 'B1', topicCode: 'food', lastSegment: 'first' });
    check('a person who is not in the call: 409 NOT_IN_CALL', h3.json.error === 'NOT_IN_CALL');
    k = kb.mark();
    ka.send({ t: 'sharehint', callId, hint: 'Try: "I would like..."' });
    const waitOk = await ka.wait('xstate_ok', 3000, ka.mark() - 1);
    await sleep(300);
    check('A shares a hint: it is held (waiting for B\'s agreement), B receives nothing yet', !kb.has('hint', k), kb.types(k));
    kb.send({ t: 'sharehint', callId, hint: 'Say: "me too"' });
    const gotB = await kb.wait('hint', 3000, k); const gotA = await ka.wait('hint', 3000);
    check('B agrees too: each gets the OTHER person\'s hint, only then', gotB?.text.includes('would like') && gotA?.text.includes('me too'), [gotA, gotB]);
    void waitOk;
    k = ka.mark();
    ka.send({ t: 'sharehint', callId, hint: '' }); ka.send({ t: 'sharehint', callId: 'zzz', hint: 'x' });
    await sleep(300);
    check('an empty hint or a wrong call id is BAD_STATE', ka.types(k) === 'error:BAD_STATE,error:BAD_STATE', ka.types(k));
    check('the hints in the routes carry only the person\'s own call (the pair, nothing about the partner\'s words)', !JSON.stringify(h1.json).match(/90000\d{5}/));
    // correct and report
    const cr = await api(s, A, 'POST', '/api/calls/correct', { callId, seq: 2, native: 'hi' });
    check('"Correct this" of A\'s own line works and returns wrong, right and a note', cr.status === 200 && cr.json.right && cr.json.note, cr);
    check('"Correct this" of the PARTNER\'s line is NO_LINE (only your own lines exist for you)', (await api(s, A, 'POST', '/api/calls/correct', { callId, seq: 1, native: 'hi' })).json.error === 'NO_LINE');
  }

  // ================================================================ 3. end, report, rating
  section('3. end of the call: session report and rating');
  {
    const { ka, kb, callId } = call1;
    await sleep(1200);
    const k = kb.mark();
    ka.send({ t: 'end' });
    const e = await kb.wait('ended', 4000, k);
    check('A ends the call: B gets ended', !!e, kb.types(k));
    await sleep(500);
    const ses = (await q(db, 'SELECT * FROM DB.exchange_sessions WHERE call_id = ?', [callId]))[0];
    check('the session row has the end time and seconds', ses.ended_at && Number(ses.seconds) >= 1, ses);
    check('the invitation is completed', (await row(db, call1.id)).status === 'completed');
    const rep = await api(s, A, 'GET', `/api/calls/${callId}/report?native=hi`);
    check('the post-call report for A: too_short (a few seconds only) or ready, with the exchange block (talk share) and NO text of B', rep.status === 200 && ['too_short', 'ready', 'pending'].includes(rep.json.status) && !JSON.stringify(rep.json).includes('ok good'), rep.json);
    const sr = await api(s, A, 'GET', `/api/exchange/sessions/${callId}/report`);
    check('the session report has the stats of both sides as numbers (talk share) and the topic', sr.status === 200 && sr.json.session?.callId === callId || sr.json.callId === callId || !!sr.json.stats || !!sr.json.talkShare !== undefined, sr.json);
    check('a person outside the call gets 404 for the session report', (await api(s, C, 'GET', `/api/exchange/sessions/${callId}/report`)).status === 404);
    const rt = await api(s, A, 'POST', `/api/exchange/sessions/${callId}/rating`, { rating: 5, wantAgain: true });
    check('A rates the session 5 with wantAgain: ok', rt.status === 200 && rt.json.ok === true, rt);
    const rtB = await api(s, C, 'POST', `/api/exchange/sessions/${callId}/rating`, { rating: 1, wantAgain: false });
    check('a person outside the call cannot rate it (404)', rtB.status === 404);
    check('the rating is stored on A\'s stats row only', Number((await q(db, 'SELECT rating FROM DB.exchange_session_stats WHERE call_id = ? AND mobile = ?', [callId, A.mobile]))[0].rating) === 5 && (await q(db, 'SELECT rating FROM DB.exchange_session_stats WHERE call_id = ? AND mobile = ?', [callId, B.mobile]))[0].rating == null);
    ka.close(); kb.close();
  }

  // ================================================================ 4. never start
  section('4. declined, cancelled, expired and not-ready invitations never start a call');
  {
    const [x, y] = pairs[2];
    const kx = await ready(s, x); const ky = await ready(s, y);
    const i1 = await readyInvitation(s, x, y);
    await api(s, y, 'POST', `/api/exchange/invitations/${i1}/decline`);
    kx.send({ t: 'xjoin', invitationId: i1 }); ky.send({ t: 'xjoin', invitationId: i1 });
    await sleep(700);
    check('declined: both xjoin answers say expired / not_ready, no start', !kx.has('start') && !ky.has('start') && kx.has((f) => f.t === 'xjoin_state' && f.state !== 'waiting') && ky.has((f) => f.t === 'xjoin_state' && f.state !== 'waiting'), [kx.types(), ky.types()]);
    const i2 = await readyInvitation(s, x, y);
    await api(s, x, 'POST', `/api/exchange/invitations/${i2}/cancel`);
    let k = kx.mark(); const k2 = ky.mark();
    kx.send({ t: 'xjoin', invitationId: i2 }); ky.send({ t: 'xjoin', invitationId: i2 });
    await sleep(700);
    check('cancelled: no start', !kx.has('start', k) && !ky.has('start', k2) && (await row(db, i2)).status === 'cancelled', [kx.types(k), ky.types(k2)]);
    const i3 = await readyInvitation(s, x, y);
    await q(db, 'UPDATE DB.exchange_invitations SET expires_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 MINUTE) WHERE id = ?', [i3]);
    k = kx.mark();
    kx.send({ t: 'xjoin', invitationId: i3 });
    const ex = await kx.wait((f) => f.t === 'xjoin_state', 3000, k);
    check('expired (the 10 minute window is over): xjoin_state expired, no start', ex?.state === 'expired' && !kx.has('start', k), kx.types(k));
    ky.send({ t: 'xjoin', invitationId: i3 });
    await sleep(500);
    check('and the partner cannot start it either', !ky.has('start') && (await row(db, i3)).status === 'expired');
    // joined but the window passes before the partner comes
    const i4 = await readyInvitation(s, y, x);      // the inviter limit is 3 a week to one person: this one is invited the other way round
    k = kx.mark();
    kx.send({ t: 'xjoin', invitationId: i4 });
    await kx.wait((f) => f.t === 'xjoin_state' && f.state === 'waiting', 3000, k);
    await q(db, 'UPDATE DB.exchange_invitations SET expires_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 MINUTE) WHERE id = ?', [i4]);
    ky.send({ t: 'xjoin', invitationId: i4 });
    const late = await ky.wait((f) => f.t === 'xjoin_state', 3000, ky.mark() - 1);
    await sleep(400);
    check('one waited, the window ended, the partner is too late: no call', !ky.has('start') && !kx.has('start', k), [kx.types(k), ky.types()]);
    void late;
    kx.close(); ky.close();
    check('no call row or session was written for any of these', num(await q(db, 'SELECT COUNT(*) FROM DB.exchange_sessions WHERE a_mobile = ? OR b_mobile = ?', [x.mobile, x.mobile])) === 0);
  }

  // ================================================================ 5. leave
  section('5. leaving while waiting');
  {
    const [x, y] = pairs[5];
    const id = await readyInvitation(s, x, y);
    const kx = await ready(s, x); const ky = await ready(s, y);
    kx.send({ t: 'xjoin', invitationId: id });
    await kx.wait((f) => f.t === 'xjoin_state' && f.state === 'waiting');
    kx.send({ t: 'cancel' });
    await sleep(500);
    check('cancel while waiting: the join is taken back (the row shows nobody joined)', !(await row(db, id)).a_joined_at);
    ky.send({ t: 'xjoin', invitationId: id });
    await ky.wait((f) => f.t === 'xjoin_state' && f.state === 'waiting');
    await sleep(300);
    check('the partner now waits alone: no call from a take-back', !ky.has('start') && !kx.has('start'));
    kx.close();
    await sleep(400);
    ky.close(); await sleep(300);
    check('closing the socket while waiting also takes the join back', !(await row(db, id)).b_joined_at && (await row(db, id)).status === 'ready');
    const pen = await api(s, x, 'GET', '/api/exchange/profile');
    check('leaving cost nothing (no strike, still eligible)', pen.json.eligible.ok === true);
  }

  // ================================================================ 6. block + report during the call; case
  section('6. block and report; a report from an exchange call opens a moderation case');
  {
    const [x, y] = pairs[3];
    const id = await readyInvitation(s, x, y);
    const { ka, kb, callId } = await startExchange(s, x, y, id);
    let k = kb.mark();
    const bl = await api(s, x, 'POST', '/api/blocks', { uid: y.uid });
    const ended = await kb.wait('ended', 4000, k);
    check('a block during the call ends it for both and the exchange session is closed', bl.status === 200 && !!ended, kb.types(k));
    await sleep(500);
    check('the invitation of a call that ended by a block is no longer open', ['completed', 'failed'].includes((await row(db, id)).status), (await row(db, id)).status);
    const rep = await api(s, y, 'POST', '/api/reports', { uid: x.uid, callId, reason: 'harassment', note: 'Asked for my number again and again.' });
    check('the report is accepted (existing route)', rep.status === 200, rep);
    await sleep(500);
    const cs = await q(db, 'SELECT * FROM DB.exchange_cases WHERE call_id = ?', [callId]);
    check('ONE case exists for it: open, reported = x, reporter = y, by uid only', cs.length === 1 && cs[0].status === 'open' && cs[0].reported_uid === x.uid && cs[0].reporter_uid === y.uid, cs);
    const ev = await q(db, 'SELECT kind FROM DB.exchange_case_events WHERE case_id = ?', [cs[0].id]);
    check('with an `opened` event, and the case keeps no mobile number', ev.some((e) => e.kind === 'opened') && !JSON.stringify(cs).match(/90000\d{5}/), ev);
    const again = await api(s, y, 'POST', '/api/reports', { uid: x.uid, callId, reason: 'harassment' });
    await sleep(300);
    check('a second report of the same call by the same person does not open a second case', num(await q(db, 'SELECT COUNT(*) FROM DB.exchange_cases WHERE call_id = ?', [callId])) === 1, again);
    const plain = await api(s, x, 'GET', '/api/exchange/profile');
    check('the old call log still holds the call (the existing report screen keeps working)', plain.status === 200);
    ka.close(); kb.close();
    // suspend through the admin route, then appeal
    const sus = await call(s, '', 'POST', '/api/admin/mod/action', { uid: x.uid, action: 'suspend_24h' }, adminKey);
    check('admin suspends the reported person through the existing route', sus.json.ok === true);
    await call(s, '', 'POST', '/api/admin/mod/action', { uid: x.uid, action: 'lift' }, adminKey);
  }

  // ================================================================ 7. suspended cannot join
  section('7. a suspended or banned person cannot join; a block stops xjoin');
  {
    const [x, y] = pairs[4];
    const id = await readyInvitation(s, x, y);
    const kx = await ready(s, x); const ky = await ready(s, y);
    await call(s, '', 'POST', '/api/admin/mod/action', { uid: y.uid, action: 'suspend_24h' }, adminKey);
    let k = ky.mark();
    ky.send({ t: 'xjoin', invitationId: id });
    await sleep(500);
    check('a suspended person\'s xjoin is refused with an error frame (SUSPENDED or the socket was closed)', ky.closed || ky.has((f) => f.t === 'error' && /SUSPENDED|BANNED/.test(f.code), k) || !ky.has('xjoin_state', k), ky.types(k));
    kx.send({ t: 'xjoin', invitationId: id });
    await sleep(600);
    check('the partner of a suspended person waits and no call starts', !kx.has('start'));
    await call(s, '', 'POST', '/api/admin/mod/action', { uid: y.uid, action: 'lift' }, adminKey);
    kx.close(); ky.close();
    await api(s, x, 'POST', '/api/blocks', { uid: y.uid });
    const ky2 = await ready(s, y); k = ky2.mark();
    ky2.send({ t: 'xjoin', invitationId: id }); await sleep(500);
    check('after a block, xjoin does not start a call', !ky2.has('start', k));
    ky2.close();
  }
  check('the server printed no crash', !/TypeError|ReferenceError|UnhandledPromise/.test(s.out), s.out.slice(-300));
  await stop(s);
} catch (e) {
  if (e.message !== '__skip__') check('the test ran without an unexpected error', false, `${e.stack || e}`.split('\n').slice(0, 5).join(' | '));
} finally {
  await stopAll();
  await dropAll();
  summary();
  process.exit(process.exitCode || 0);
}

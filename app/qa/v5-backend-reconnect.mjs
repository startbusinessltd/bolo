// Bolo v5 backend — B5-07, the case the QA run did not cover: the network is lost DURING a call and the phone comes
// back on a new socket. The dead socket must give way at once: the peer is told `drop`, the account can search again.
//   node qa/v5-backend-reconnect.mjs
import { F, Sock, check, get, health, info, post, ready, section, seedUsers, sleep, startCall, startServer, summary, tmpDir } from './v5-backend-lib.mjs';

const data = tmpDir('reconnect');
const [A, B, C] = seedUsers(data, [{ name: 'Asha Net' }, { name: 'Bala Net' }, { name: 'Chitra Net' }]);
const srv = await startServer({ data, env: { MATCH_RELAX_MS: '200', MATCH_ACCEPT_MS: '3000' } });
try {
  await ready(A, { username: 'CalmFalcon11', gender: 'male' }); await ready(B, { username: 'BraveLotus12', gender: 'female' }); await ready(C, { username: 'SwiftTiger13', gender: 'male' });

  section('network lost during a call, the phone reconnects');
  {
    const c = await startCall(A, B, F);
    check('call started', c.started === true);
    await sleep(1200);
    c.a.ws._socket.pause();                                 // A's connection goes silent: no pong, no close
    const t0 = Date.now();
    const a2 = new Sock(A); await a2.wait('ready');
    const ended = await c.b.wait('ended', 4000);
    const took = Date.now() - t0;
    check('the peer is told the call ended (reason drop) within 3 s of the reconnect, not after the 20-40 s ping round', ended?.reason === 'drop' && took < 3000, `${JSON.stringify(ended)} after ${took} ms`);
    a2.send({ t: 'find', ...F });
    const q = await a2.wait((f) => f.t === 'queued' || f.t === 'error', 3000);
    check('the reconnected socket can search at once', q?.t === 'queued', JSON.stringify(q));
    const claim = await post(A, '/api/progress/event', { id: `c-${c.callId}`, kind: 'call' });
    check('the cut call is in the call log (claimable, server length)', claim.json.reason === undefined && claim.json.progress.stats.calls === 1, claim.text.slice(0, 100));
    a2.send({ t: 'cancel' }); await sleep(100); a2.close(); c.a.terminate(); c.b.close(); await sleep(300);
  }

  section('a healthy second socket still gets BUSY, and takes nothing over');
  {
    const c = await startCall(A, C, F);
    check('call started', c.started === true);
    const a2 = new Sock(A); await a2.wait('ready'); a2.send({ t: 'find', ...F });
    const e = await a2.wait('error', 3000);
    await sleep(1800);
    check('find on a second socket while the first is alive in a call -> BUSY; the call goes on', e?.code === 'BUSY' && !c.b.has('ended') && !c.a.has('ended') && !c.a.closed, `${JSON.stringify(e)} / peer frames ${c.b.types()}`);
    c.a.send({ t: 'signal', data: { ok: 1 } });
    check('signaling of the running call still works', !!(await c.b.wait('signal', 1000)));
    c.a.send({ t: 'end' }); await sleep(200); a2.close(); c.a.close(); c.b.close(); await sleep(300);
  }
  const h = await health();
  check('queue and calls are empty at the end, server alive', h.community?.queue === 0 && h.community?.calls === 0 && (await srv.alive()), h.community);
  info(`me: ${(await get(A, '/api/me')).status}`);
} finally { await srv.stop(); }
process.exit(summary().failed ? 1 : 0);

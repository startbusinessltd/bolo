// Bolo v5 backend QA 4/5 — WebSocket signaling: two sockets of one account, races in the accept window, both sides
// "next", gender preference after a profile change, suspended user, junk frames, a phone that lost its network.
//   node qa/v5-backend-ws.mjs        (about 1.5 minutes; the last case waits for the server's 20 s ping)
import fs from 'node:fs';
import path from 'node:path';
import { F, Sock, check, get, health, info, leaks, post, ready, section, seedUsers, sleep, startServer, summary, tmpDir } from './v5-backend-lib.mjs';

const data = tmpDir('ws');
const names = ['Anirudh Bose', 'Bindu Tripathi', 'Chetan Malhotra', 'Divya Kashyap', 'Ehsan Farooqui', 'Falguni Oza', 'Girish Hegde', 'Hemlata Rawat', 'Imran Siddiqui', 'Jyotsna Barua', 'Kunal Wadhwa', 'Lavanya Nambiar', 'Zubin Daruwala'];
const U = seedUsers(data, names.map((name) => ({ name })));
const [A, B, C, D, E, Fm, G, H, I, J, K, L, Z] = U;
Z.uid = 'uSeedZZZZZZZ';
fs.writeFileSync(path.join(data, 'community.json'), JSON.stringify({ [Z.mobile]: { uid: Z.uid, username: 'SeedOwl99', gender: 'male', adult: true, avatar: 'a1', level: 'B1', learnLang: 'en', interests: [], privacy: { showLevel: true, allowCalls: true, onLeaderboard: true }, blocked: [], reports: [], suspendedUntil: Date.now() + 3600000, createdAt: Date.now() } }));
const srv = await startServer({ data, env: { MATCH_RELAX_MS: '300', MATCH_ACCEPT_MS: '2500', FIND_MAX: '1000' } });
const q = async () => (await health()).community;
const pairUp = async (x, y, f = F, g = f) => { const a = new Sock(x); const b = new Sock(y); await a.wait('ready'); await b.wait('ready'); a.send({ t: 'find', ...f }); await a.wait('queued'); b.send({ t: 'find', ...g }); const ma = await a.wait('matched', 1500); const mb = ma ? await b.wait('matched', 1500) : null; return { a, b, ma, mb }; };
const done = async (...s) => { for (const x of s) x.close(); await sleep(200); };

try {
  const genders = ['male', 'female', 'male', 'female', 'male', 'female', 'male', 'female', 'male', 'female', 'male', 'female'];
  const un = ['CalmFalcon11', 'BraveLotus12', 'SwiftTiger13', 'HappyPanda14', 'BoldComet15', 'KindMango16', 'CoolRider17', 'JollyRobin18', 'WittyOwl19', 'MerryWave20', 'EagerPeak21', 'FreshMaple22'];
  for (let i = 0; i < 12; i++) await ready(U[i], { username: un[i], gender: genders[i] });

  section('second socket of the same account cannot touch the first one\'s match or call');
  {
    const { a, b, ma } = await pairUp(A, B);
    const a2 = new Sock(A); await a2.wait('ready');
    const k = a2.mark();
    for (const f of [{ t: 'accept' }, { t: 'reject' }, { t: 'end' }, { t: 'next' }, { t: 'cancel' }, { t: 'signal', data: { x: 1 } }, { t: 'find', ...F }]) a2.send(f);
    await sleep(300);
    check('idle second socket: accept/reject/end/next -> BAD_STATE, find -> BUSY, match untouched', a2.types(k) === 'error:BAD_STATE,error:BAD_STATE,error:BAD_STATE,error:BAD_STATE,error:BUSY' && !a.has('declined') && !b.has('declined'), a2.types(k));
    a.send({ t: 'accept' }); b.send({ t: 'accept' });
    const st = await b.wait('start');
    const kb = b.mark();
    a2.send({ t: 'signal', data: { sdp: 'from-second-socket' } }); a2.send({ t: 'end' });
    await sleep(300);
    check('during the call the second socket can neither signal the peer nor end the call', !!st && !b.has('signal', kb) && !b.has('ended', kb), b.types(kb));
    a.send({ t: 'signal', data: { sdp: 'x'.repeat(15000) } });
    const big = await b.wait('signal', 1000, kb);
    check('a 15 KB signal is relayed unchanged', big?.data?.sdp?.length === 15000);
    a.send({ t: 'end' }); await a.wait('ended'); await done(a, b, a2);
    check('queue 0, calls 0 afterwards', JSON.stringify(await q()) === '{"queue":0,"calls":0}', await q());
    info(`callId ${ma?.callId?.length} chars`);
  }

  section('accept window: cancel, disconnect, sign-out, one-sided accept');
  {
    let { a, b } = await pairUp(C, D);
    a.send({ t: 'cancel' });
    const dec = await b.wait('declined', 1000);
    check('cancel while matched: the other side gets declined and stays in the queue', !!dec && (await q()).queue === 1, await q());
    const k = a.mark(); a.send({ t: 'find', ...F });
    check('the one who cancelled can search again at once (queued) and is not re-matched with the same person in that search', !!(await a.wait('queued', 800, k)) && !(await a.wait('matched', 900, k)), a.types(k));
    await done(a, b);

    ({ a, b } = await pairUp(E, Fm));
    a.send({ t: 'accept' }); await sleep(80); b.terminate();
    const dec2 = await a.wait('declined', 1500);
    const c = new Sock(G); await c.wait('ready'); c.send({ t: 'find', ...F });
    const m2 = await a.wait('matched', 1500, a.mark() - 1 < 0 ? 0 : a.frames.findIndex((x) => x.t === 'declined'));
    check('peer drops during the accept window: acceptor gets declined, stays queued and is matched with the next person', !!dec2 && !!m2 && m2.peer.username === 'CoolRider17', a.types());
    await done(a, c);

    ({ a, b } = await pairUp(H, I));
    a.send({ t: 'accept' });
    const so = await post(I, '/api/auth/signout');
    const dec3 = await a.wait('declined', 1500);
    check('peer signs out during the accept window: acceptor gets declined; signed-out socket closed 4001', so.status === 200 && !!dec3 && (await (async () => { await sleep(200); return b.closed && b.code === 4001; })()), `${a.types()} / b closed ${b.closed} ${b.code}`);
    await done(a, b);

    ({ a, b } = await pairUp(J, K));
    a.send({ t: 'accept' });
    const to = await b.wait('ended', 4000);
    const dec4 = await a.wait('declined', 500);
    check('one-sided accept: after the window the silent side gets ended/timeout (0 s), the acceptor declined + still queued', to?.reason === 'timeout' && to.seconds === 0 && !!dec4 && (await q()).queue === 1, `${b.types()} / ${a.types()} / ${JSON.stringify(await q())}`);
    const late = b.mark(); b.send({ t: 'accept' }); b.send({ t: 'end' }); await sleep(200);
    info(`frames that arrive just after the window closed (accept, end) are answered: ${b.types(late)}`);
    await done(a, b);
    check('queue 0 afterwards', (await q()).queue === 0, await q());
  }

  section('both sides press Next at the same moment');
  {
    const { a, b } = await pairUp(A, B);
    a.send({ t: 'accept' }); b.send({ t: 'accept' }); await a.wait('start'); await b.wait('start');
    const ka = a.mark(); const kb = b.mark();
    a.send({ t: 'next' }); b.send({ t: 'next' });
    await sleep(250);
    const ea = a.frames.slice(ka).filter((x) => x.t === 'ended'); const eb = b.frames.slice(kb).filter((x) => x.t === 'ended');
    check('each side gets exactly one ended and one queued, no error', ea.length === 1 && eb.length === 1 && a.has('queued', ka) && b.has('queued', kb) && !a.has('error', ka) && !b.has('error', kb), `${a.types(ka)} / ${b.types(kb)}`);
    await sleep(1500);
    info(`after both pressed Next: ${a.types(ka)} / ${b.types(kb)} (recent-partner hold is 300 ms in this run, 30 s in production)`);
    a.send({ t: 'cancel' }); b.send({ t: 'cancel' }); a.send({ t: 'end' }); await done(a, b);
    check('queue 0, calls 0 afterwards', JSON.stringify(await q()) === '{"queue":0,"calls":0}', await q());
  }

  section('gender preference, both directions, and after a profile change');
  {
    let r = await pairUp(A, C, { ...F, pref: 'opposite' }, F);
    check('man(opposite) + man(any): no match', !r.ma); await done(r.a, r.b);
    r = await pairUp(B, C, { ...F, pref: 'same' }, F);
    check('woman(same) + man(any): no match', !r.ma); await done(r.a, r.b);
    r = await pairUp(C, D, { ...F, pref: 'opposite' }, { ...F, pref: 'opposite' });
    check('man(opposite) + woman(opposite): match', !!r.ma); r.a.send({ t: 'cancel' }); r.b.send({ t: 'cancel' }); await done(r.a, r.b);
    // a man waiting with "opposite" changes his gender to "other": the preference is no longer valid
    const a = new Sock(E); await a.wait('ready'); a.send({ t: 'find', ...F, pref: 'opposite' }); await a.wait('queued');
    const k = a.mark();
    await post(E, '/api/me', { gender: 'other' });
    const b = new Sock(Fm); await b.wait('ready'); b.send({ t: 'find', ...F });
    await sleep(1200);
    const still = (await q()).queue;
    check('waiting with pref "opposite", then gender saved as "other": told PREF_NEEDS_GENDER (or taken out of the queue)', a.has('error', k) || still < 2, `frames after the save: "${a.types(k)}", queue still holds ${still}; a fresh find with the same values answers PREF_NEEDS_GENDER`);
    await done(a, b); await post(E, '/api/me', { gender: 'male' });
  }

  section('suspended account');
  {
    const z = new Sock(Z); await z.wait('ready'); z.send({ t: 'find', ...F });
    const e = await z.wait('error', 1000);
    check('find while suspended -> SUSPENDED, not queued', e?.code === 'SUSPENDED' && (await q()).queue === 0, z.types());
    const me = (await get(Z, '/api/me')).json;
    check('GET /api/me shows suspendedUntil in the future', me.suspendedUntil > Date.now());
    await done(z);
  }

  section('junk frames never break the socket server');
  {
    const j = new Sock(L); await j.wait('ready');
    const junk = ['{"t":"__proto__"}', '{"t":"constructor"}', '{"t":"toString"}', '{"t":"find","__proto__":{"lang":"en","level":"B1","pref":"any","mode":"talk"}}', '{"t":"find","lang":{"length":2},"level":["B1"],"pref":{},"mode":null}', '{"t":"signal","data":{"__proto__":{"a":1}}}', '{"t":"find","lang":"en","level":"B1","pref":"any","mode":"talk","since":0,"mobile":"' + A.mobile + '","skip":[]}', '{"t":["find"]}', '{"t":"auth","token":"' + A.token + '"}', '"find"', '[]', 'null', '{', '\u0000', '{"t":"FIND"}', '{"t":"find "}', '{"t":"accept","callId":"x"}'];
    for (const f of junk) j.send(f);
    await sleep(400);
    const st = j.types(1);
    info(`answers to ${junk.length} junk frames: ${st}`);
    check('socket still open, still account L (re-auth with A\'s token changed nothing), one find with extra keys was queued normally', !j.closed && j.frames.filter((x) => x.t === 'ready').length === 1 && j.frames.filter((x) => x.t === 'queued').length === 1);
    j.send({ t: 'cancel' }); await done(j);
    check('server alive, queue 0', (await srv.alive()) && (await q()).queue === 0);
  }

  section('a phone that lost its network while searching and comes back');
  {
    const s1 = new Sock(G); await s1.wait('ready'); s1.send({ t: 'find', ...F }); await s1.wait('queued');
    s1.ws._socket.pause();                              // the old connection goes silent (no pong, no close): a dead network path
    const t0 = Date.now(); let got = null; let tries = 0; let last = '';
    while (Date.now() - t0 < 60000) {
      const s2 = new Sock(G); await s2.wait('ready', 3000); s2.send({ t: 'find', ...F }); tries++;
      const f = await s2.wait((x) => x.t === 'queued' || x.t === 'error', 2000);
      last = f ? (f.code || f.t) : 'nothing';
      if (f?.t === 'queued') { got = Date.now() - t0; s2.send({ t: 'cancel' }); s2.close(); break; }
      s2.close(); await sleep(2500);
    }
    info(`reconnect + find after the old socket went silent: BUSY for ${got === null ? 'more than 60' : Math.round(got / 1000)} s (${tries} tries, last answer ${last})`);
    check('the new socket of the same account can search within 5 s (the stale queue entry is replaced)', got !== null && got < 5000, `first "queued" after ${got === null ? '>60000' : got} ms; every earlier try answered BUSY`);
    s1.terminate(); await sleep(300);
  }

  section('privacy scan');
  for (const u of [A, B, C, D, E, G, J]) { const hits = leaks(u, U); check(`${u.name}: ${u.seen.length} frames and bodies, no other mobile / real name / token`, hits.length === 0, [...new Set(hits)].join(', ')); }
  check('server still alive, no "ws frame failed" in its log', (await srv.alive()) && !/ws (frame|close) failed/.test(srv.log()), srv.log().split('\n').filter((l) => /failed/.test(l)).slice(0, 3).join(' | '));
} finally { await srv.stop(); }
process.exit(summary().failed ? 1 : 0);

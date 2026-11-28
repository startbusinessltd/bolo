// Bolo v5 backend QA 2/5 — authorisation across accounts, privacy leaks, username rules, moderation edge cases,
// OTP abuse, missing limits.   node qa/v5-backend-authz.mjs      (about 1 minute; one 31 s OTP wait)
import fs from 'node:fs';
import path from 'node:path';
import { F, Sock, check, get, health, info, leaks, post, ready, readJson, section, seedUsers, sleep, startServer, summary, tmpDir } from './v5-backend-lib.mjs';

const data = tmpDir('authz');
const [A, B, C, D, K, L, M, T, R, V, W] = seedUsers(data, [
  { name: 'Aravind Menon' }, { name: 'Bhavna Solanki' }, { name: 'Chirag Vohra' }, { name: 'Deepika Rathore' },
  { name: 'Kaveri Iyengar' }, { name: 'Lokesh Bhandari' }, { name: 'Mrinal Dasgupta' },
  { name: 'Tanmay Kelkar' }, { name: 'Rukmini Paswan' }, { name: 'Vasundhara Gokhale' }, { name: 'Wasim Qadri' },
]);
const ALL = [A, B, C, D, K, L, M, T, R, V, W];
// seeded community profiles: K already has 500 blocks (L first); T was suspended yesterday after 3 reports (R among them)
const prof = (uid, username, extra = {}) => ({ uid, username, gender: 'male', adult: true, avatar: 'a1', level: 'B1', learnLang: 'en', interests: [], privacy: { showLevel: true, allowCalls: true, onLeaderboard: true }, blocked: [], reports: [], suspendedUntil: 0, createdAt: Date.now(), ...extra });
const now = Date.now();
K.uid = 'uSeedKKKKKKK'; L.uid = 'uSeedLLLLLLL'; M.uid = 'uSeedMMMMMMM'; T.uid = 'uSeedTTTTTTT'; R.uid = 'uSeedRRRRRRR';
fs.writeFileSync(path.join(data, 'community.json'), JSON.stringify({
  [K.mobile]: prof(K.uid, 'SeedKite10', { blocked: [L.uid, ...Array.from({ length: 499 }, (_, i) => `uFake${String(i).padStart(7, '0')}`)] }),
  [L.mobile]: prof(L.uid, 'SeedLion11'),
  [M.mobile]: prof(M.uid, 'SeedMango12'),
  [T.mobile]: prof(T.uid, 'SeedTiger13', { suspendedUntil: now - 3600000, reports: [{ by: R.uid, at: now - 2 * 86400000, reason: 'spam' }, { by: 'uGoneAAAAAAA', at: now - 2 * 86400000, reason: 'spam' }, { by: 'uGoneBBBBBBB', at: now - 2 * 86400000, reason: 'spam' }] }),
  [R.mobile]: prof(R.uid, 'SeedRobin14'),
}));
const srv = await startServer({ data, env: { MATCH_RELAX_MS: '300', MATCH_ACCEPT_MS: '3000' } });

try {
  await ready(A, { username: 'TalkStar27', gender: 'male' });
  await ready(B, { username: 'BraveLotus22', gender: 'female' });
  await ready(C, { username: 'SwiftTiger33', gender: 'male' });
  await ready(D, { username: 'CalmPanda44', gender: 'female' });

  section('authorisation across accounts (A tries to read or alter B)');
  {
    const before = (await get(B, '/api/me')).json;
    const r = await post(A, '/api/me', { uid: B.uid, mobile: B.mobile, suspendedUntil: 9e15, blocked: [B.uid], reports: [], usernameReview: true, callReady: false, needsUsername: true, createdAt: 1 });
    check('POST /api/me ignores uid / mobile / suspendedUntil / blocked / usernameReview', r.json.uid === A.uid && r.json.suspendedUntil === 0 && r.json.needsUsername === false, r.json);
    check("B's profile is untouched", JSON.stringify((await get(B, '/api/me')).json) === JSON.stringify(before));
    for (const url of [`/api/me?uid=${B.uid}`, `/api/progress?uid=${B.uid}`, `/api/blocks?uid=${B.uid}`, `/api/plan?uid=${B.uid}`]) {
      const g = await get(A, url);
      check(`GET ${url.split('=')[0]}=<B> answers A's own data`, g.status === 200 && !g.text.includes(B.uid), g.text.slice(0, 100));
    }
    await post(A, '/api/blocks', { uid: B.uid });
    await post(B, '/api/blocks/remove', { uid: A.uid }); await post(B, '/api/blocks/remove', { uid: B.uid });
    check('B cannot lift the block A put on B', (await get(A, '/api/blocks')).json.blocked?.some((x) => x.uid === B.uid));
    await post(A, '/api/blocks/remove', { uid: B.uid });
    const pb = (await get(B, '/api/progress')).json.xp;
    await post(A, '/api/progress/event', { id: 'x1', kind: 'session', seconds: 60, mobile: B.mobile, uid: B.uid });
    check("an event that names B's mobile / uid credits only A", (await get(B, '/api/progress')).json.xp === pb);
    const tokExtra = await get(`${A.token}.junk`, '/api/me');
    info(`token with a third segment appended: ${tokExtra.status}`);
    check('"bearer" scheme in lower case / no scheme is refused', (await get(null, '/api/me', { headers: { Authorization: `bearer ${A.token}` } })).status === 401 && (await get(null, '/api/me', { headers: { Authorization: A.token } })).status === 401);
  }

  section('username rules: impersonation, look-alikes, real name, contact details');
  {
    const tryName = async (u, name) => { const r = await post(u, '/api/me', { username: name }); return r.status === 200 ? 'ACCEPTED' : r.json.error; };
    const staff = [];
    for (const n of ['Admin', 'Administrator', 'Moderator', 'BoloSupport', 'Bolo_Official', 'BoloTeam', 'Support', 'System', 'Bolo']) staff.push(`${n}:${await tryName(C, n)}`);
    check('staff / brand names are refused (Admin, Moderator, BoloSupport, Bolo_Official, ...)', !staff.some((x) => x.endsWith('ACCEPTED')), staff.join(' '));
    const rude = [];
    for (const n of ['Fuck_You1', 'SexyBitch99', 'Madarchod1']) rude.push(`${n}:${await tryName(C, n)}`);
    check('obvious profanity is refused', !rude.some((x) => x.endsWith('ACCEPTED')), rude.join(' '));
    await sleep(100);
    // look-alikes of an existing name (A is TalkStar27)
    const twins = [];
    for (const n of ['TaIkStar27', 'Ta1kStar27', 'TalkStar_27', 'TalkStarZ7', 'Talk_Star27', 'TALKSTAR27', 'talkstar27']) twins.push(`${n}:${await tryName(D, n)}`);
    check('exact name in another case is refused (USERNAME_TAKEN)', twins.filter((x) => /TALKSTAR27|talkstar27/.test(x)).every((x) => x.endsWith('USERNAME_TAKEN')), twins.join(' '));
    check('visual twins of an existing username are refused (TaIkStar27 with capital i, Ta1kStar27, TalkStar_27)', !twins.slice(0, 5).some((x) => x.endsWith('ACCEPTED')), twins.join(' '));
    check('non-ASCII look-alike (Cyrillic A) is refused', (await tryName(D, 'Аdmin77')) === 'BAD_USERNAME');
    await post(D, '/api/me', { username: 'CalmPanda44' });
  }
  await sleep(61000 - 0);                      // POST /api/me allows 30 a minute per account: wait for C and D's window
  {
    const tryName = async (u, name) => { const r = await post(u, '/api/me', { username: name }); return r.status === 200 ? 'ACCEPTED' : r.json.error; };
    // real name evasion (C is "Chirag Vohra")
    const real = [];
    for (const n of ['Chirag99', 'xVOHRAx', 'ChiragVohra', 'Chi_rag_V', 'Ch1rag_V0hra', 'C_h_i_r_a_g', 'Chiraag', 'Vohr_a']) real.push(`${n}:${await tryName(C, n)}`);
    check('username with the real name inside is refused (Chirag99, xVOHRAx, ChiragVohra)', real.slice(0, 3).every((x) => x.endsWith('BAD_USERNAME')), real.join(' '));
    check('real name split by underscores is refused (Chi_rag_V, C_h_i_r_a_g, Vohr_a)', !['Chi_rag_V', 'C_h_i_r_a_g', 'Vohr_a'].some((n) => real.includes(`${n}:ACCEPTED`)), real.join(' '));
    info(`real-name variants: ${real.join(' ')}`);
    // own phone number in the username: 5+ digits in a row is refused, the same digits split by "_" are not
    const phone = [`P${C.mobile}`, `P${C.mobile.slice(0, 4)}_${C.mobile.slice(4, 8)}_${C.mobile.slice(8)}`];
    const pr = []; for (const n of phone) pr.push(`${n}:${await tryName(C, n)}`);
    check('a full phone number split by underscores is refused as a username', !pr[1].endsWith('ACCEPTED'), pr.join(' '));
    // a freed name can be taken by someone else at once
    await post(C, '/api/me', { username: 'SwiftTiger33' });
    await post(A, '/api/me', { username: 'TalkComet55' });
    const grab = await tryName(C, 'TalkStar27');
    check('a name its owner just left cannot be taken by someone else (held 14 days), and the owner can go back to it', grab === 'USERNAME_TAKEN', `A renamed away from TalkStar27; C taking it the same second: ${grab}`);
    await post(C, '/api/me', { username: 'SwiftTiger33' }); await post(A, '/api/me', { username: 'TalkStar27' });
  }

  section('avatar must be an id from the catalog (CONTRACT-V4 section 1)');
  {
    const r = await post(B, '/api/me', { avatar: '9876543210' });
    check('avatar "9876543210" (not an avatar id) is refused', r.status === 400, `${r.status} avatar=${r.json.avatar}`);
    const r2 = await post(B, '/api/me', { avatar: 'insta-id_bravelotus-22' });
    check('avatar "insta-id_bravelotus-22" is refused', r2.status === 400, `${r2.status} avatar=${r2.json.avatar}`);
    const a = new Sock(A); const b = new Sock(B); await a.wait('ready'); await b.wait('ready');
    a.send({ t: 'find', ...F }); await a.wait('queued'); b.send({ t: 'find', ...F });
    const m = await a.wait('matched');
    info(`what A is shown about B in the matched frame: ${JSON.stringify(m?.peer)}`);
    check('free text never reaches another user through peer.avatar', !!m && !/insta|\d{10}/.test(m.peer.avatar), m?.peer);
    a.send({ t: 'cancel' }); b.send({ t: 'cancel' }); await sleep(150); a.close(); b.close();
    await post(B, '/api/me', { avatar: 'a2' });
  }

  section('block list: the 501st block must not silently unblock the first person');
  {
    const before = (await get(K, '/api/blocks')).json.blocked.map((x) => x.username);
    check('seeded: K has L on the block list (500 entries stored)', before.includes('SeedLion11') && readJson(data, 'community.json')[K.mobile].blocked.length === 500, before);
    const r = await post(K, '/api/blocks', { uid: M.uid });
    await sleep(200);
    const after = (await get(K, '/api/blocks')).json.blocked.map((x) => x.username);
    // the fix: a full list (500) refuses the new block with 400 BLOCK_LIST_FULL; nobody is dropped to make room
    check('after one more block (M) L is still blocked (the 501st answers 400 BLOCK_LIST_FULL)', r.status === 400 && r.json.error === 'BLOCK_LIST_FULL' && after.includes('SeedLion11') && after.length === before.length, `POST /api/blocks ${r.status} ${r.text}; blocked now: ${JSON.stringify(after)}`);
    const k = new Sock(K); const l = new Sock(L); await k.wait('ready'); await l.wait('ready');
    k.send({ t: 'find', ...F }); await k.wait('queued'); l.send({ t: 'find', ...F });
    const m = await l.wait('matched', 1500);
    check('K and L (L was blocked by K) are not matched', !m, `matched: ${JSON.stringify(m?.peer)}`);
    k.close(); l.close(); await sleep(150);
  }

  section('suspension: one repeat report must not suspend again');
  {
    const me0 = (await get(T, '/api/me')).json;
    check('seeded: T was suspended, the 24 h are over, T may call again', me0.suspendedUntil === 0 && me0.callReady === true, me0);
    const t = new Sock(T); const r = new Sock(R); await t.wait('ready'); await r.wait('ready');
    t.send({ t: 'find', ...F }); await t.wait('queued'); r.send({ t: 'find', ...F });
    const m = await r.wait('matched');
    check('T (suspension over) is matched with R', !!m);
    const rep = await post(R, '/api/reports', { uid: T.uid, callId: m?.callId, reason: 'other' });
    await sleep(150);
    const me1 = (await get(T, '/api/me')).json;
    info(`R (who already reported T 2 days ago) reports T again from the accept screen: ${rep.status}; T suspendedUntil is now +${Math.round((me1.suspendedUntil - Date.now()) / 3600000)} h; T's socket got: ${t.types()}`);
    check('one repeat report from the same reporter does not start a new 24 h suspension', me1.suspendedUntil === 0, `suspendedUntil=${me1.suspendedUntil} (${me1.suspendedUntil ? new Date(me1.suspendedUntil).toISOString() : 0})`);
    t.close(); r.close(); await sleep(150);
  }

  section('blocking someone during the accept window / during the call');
  {
    const a = new Sock(A); const d = new Sock(D); await a.wait('ready'); await d.wait('ready');
    a.send({ t: 'find', ...F }); await a.wait('queued'); d.send({ t: 'find', ...F });
    const m = await a.wait('matched'); await d.wait('matched');
    a.send({ t: 'accept' }); await sleep(100);
    const bl = await post(A, '/api/blocks', { uid: D.uid });
    d.send({ t: 'accept' });
    const st = await a.wait('start', 1200);
    check('A blocks D on the accept screen (after tapping Accept): the pending match does not become a call', bl.status === 200 && !st, `block ${bl.status}; A then received: ${a.types()}`);
    if (st) {
      a.send({ t: 'signal', data: { sdp: 'offer-after-block' } });
      const sig = await d.wait('signal', 800);
      info(`in that call the blocked user still receives A's signaling: ${JSON.stringify(sig)}`);
      a.send({ t: 'end' });
    }
    await sleep(200); a.close(); d.close(); await sleep(150);
    await post(A, '/api/blocks/remove', { uid: D.uid });
    // block mid-call (C and D)
    const c = new Sock(C); const d2 = new Sock(D); await c.wait('ready'); await d2.wait('ready');
    c.send({ t: 'find', ...F }); await c.wait('queued'); d2.send({ t: 'find', ...F });
    await c.wait('matched'); await d2.wait('matched'); c.send({ t: 'accept' }); d2.send({ t: 'accept' });
    await c.wait('start'); await d2.wait('start');
    const mark = d2.mark();
    await post(C, '/api/blocks', { uid: D.uid }); await sleep(150);
    c.send({ t: 'signal', data: { ice: 'after-block' } });
    const sig = await d2.wait('signal', 600, mark);
    const ended = d2.has('ended', mark);
    check('C blocks D during the call: the server ends the call (does not rely on the app to hang up)', ended && !sig, `D after the block: ended=${ended}, still relayed signal=${JSON.stringify(sig)}`);
    c.send({ t: 'end' }); await sleep(150); c.close(); d2.close(); await sleep(150);
    await post(C, '/api/blocks/remove', { uid: D.uid });
  }

  section('leaderboard');
  {
    // W picks a username first, then saves a real name that the username contains
    await ready(W, { username: 'Wasim_Talks', gender: 'male' }).catch(() => null);
    const w0 = (await get(W, '/api/me')).json;
    info(`W (real name already "Wasim Qadri") asking for username Wasim_Talks: ${w0.username ? 'ACCEPTED' : 'refused'}`);
    await ready(V, { username: 'GokhaleFan7', gender: 'female' }).catch(() => null);
    // V has no username yet because of the name rule; give one, then change the real name so the username contains it
    await ready(V, { username: 'LuckyRiver71', gender: 'female' });
    await post(V, '/api/progress/event', { id: 'v1', kind: 'session', seconds: 120 });
    await post(V, '/api/auth/profile', { name: 'Lucky Sharma' });
    const meV = (await get(V, '/api/me')).json;
    check('V: needsUsername after the real name "Lucky Sharma" was saved', meV.needsUsername === true && meV.callReady === false, meV);
    const lb = (await get(A, '/api/leaderboard?range=week')).json;
    check('a username under review (it contains the real name) is not shown to others on the leaderboard', !lb.top.some((r) => r.username === 'LuckyRiver71'), lb.top.map((r) => r.username));
    // ties
    await post(K, '/api/progress/event', { id: 'tie', kind: 'session', seconds: 60 });
    await post(L, '/api/progress/event', { id: 'tie', kind: 'session', seconds: 60 });
    const lb2 = (await get(A, '/api/leaderboard?range=week')).json;
    const ra = lb2.top.find((r) => r.uid === K.uid); const rb = lb2.top.find((r) => r.uid === L.uid);
    info(`tie: K ${ra?.xp} XP rank ${ra?.rank}, L ${rb?.xp} XP rank ${rb?.rank}`);
    check('equal XP gives equal rank', ra && rb && ra.xp === rb.xp && ra.rank === rb.rank, `K rank ${ra?.rank}, L rank ${rb?.rank}, both ${ra?.xp} XP`);
    const meC = (await get(C, '/api/leaderboard?range=week')).json.me;
    info(`C has 0 XP this week: me = ${JSON.stringify(meC)} while top has ${lb2.top.length} rows`);
    await post(D, '/api/me', { privacy: { onLeaderboard: false } });
    await post(D, '/api/progress/event', { id: 'd1', kind: 'session', seconds: 300 });
    const lb3 = (await get(A, '/api/leaderboard?range=all')).json;
    check('onLeaderboard:false hides D from others and from D (me null)', !lb3.top.some((r) => r.uid === D.uid) && (await get(D, '/api/leaderboard')).json.me === null);
    check('rows carry only rank, uid, username, avatar, xp, level', lb3.top.every((r) => Object.keys(r).sort().join() === 'avatar,level,rank,uid,username,xp'), lb3.top[0]);
    await post(D, '/api/me', { privacy: { onLeaderboard: true } });
    await post(C, '/api/progress/import', { xp: 5000, streak: 3 });
    const wk = (await get(C, '/api/leaderboard?range=week')).json; const al = (await get(C, '/api/leaderboard?range=all')).json;
    check('imported XP is on the all-time board only, not the weekly one', !wk.top.some((r) => r.uid === C.uid) && al.top[0]?.uid === C.uid, { week: wk.me, all: al.me });
  }

  section('OTP abuse (no token needed)');
  {
    const victim = `96${String(Date.now() % 1e8).padStart(8, '0')}`;
    // The fix (B5-21): the owner's app asks for the code with { bind: true } and gets a `sid` back; the code can then be
    // checked only together with that sid and has its own 5 tries. A stranger does not have the sid.
    const s1 = await post(null, '/api/auth/otp/send', { mobile: victim, bind: true });
    check('otp/send { bind: true } answers a sid', typeof s1.json.sid === 'string' && s1.json.sid.length >= 12, s1.text);
    const wrong = []; for (let i = 0; i < 6; i++) wrong.push((await post(null, '/api/auth/otp/verify', { mobile: victim, code: '000000' })).json.error);
    const guess = []; for (let i = 0; i < 3; i++) guess.push((await post(null, '/api/auth/otp/verify', { mobile: victim, code: s1.json.devCode, sid: `guess${i}AAAAAAAAAAA` })).status);
    check('without the sid (or with a made-up one) even the right code is refused', wrong.every((e) => e === 'EXPIRED') && guess.every((st) => st === 400), [wrong, guess]);
    const v = await post(null, '/api/auth/otp/verify', { mobile: victim, code: s1.json.devCode, sid: s1.json.sid });
    check('a stranger sending 5 wrong codes does not void the real owner\'s pending code', v.status === 200 && !!v.json.token, `owner's correct code then answers ${v.status} ${v.text}`);
    check('the code is used up by the sign-in', (await post(null, '/api/auth/otp/verify', { mobile: victim, code: s1.json.devCode, sid: s1.json.sid })).json.error === 'EXPIRED');
    const v2 = `95${String(Date.now() % 1e8).padStart(8, '0')}`;
    const a1 = await post(null, '/api/auth/otp/send', { mobile: v2, bind: true });
    for (let i = 0; i < 6; i++) await post(null, '/api/auth/otp/verify', { mobile: v2, code: '000000', sid: a1.json.sid });
    const locked = await post(null, '/api/auth/otp/verify', { mobile: v2, code: a1.json.devCode, sid: a1.json.sid });
    check('the 5-tries lock still holds for whoever has the sid (6th try 429, also with the right code)', locked.status === 429, `${locked.status} ${locked.text}`);
    info('waiting 31 s for the resend window...'); await sleep(31000);
    const b1 = await post(null, '/api/auth/otp/send', { mobile: v2, bind: true });
    const a2 = await post(null, '/api/auth/otp/send', { mobile: v2 });                 // too early (the resend wait is per number)
    await sleep(31000);
    const a3 = await post(null, '/api/auth/otp/send', { mobile: v2 });                 // a stranger asks for a new code for the number
    const mine = await post(null, '/api/auth/otp/verify', { mobile: v2, code: b1.json.devCode, sid: b1.json.sid });
    check('somebody else asking for a new code for the number does not void the owner\'s code', a2.status === 429 && a3.status === 200 && mine.status === 200, `stranger's sends ${a2.status}, ${a3.status}; the owner's code then answers ${mine.status} ${mine.text.slice(0, 60)}`);
    // an app that does not send bind (the released one): unchanged, the newest code and 5 tries per number
    const v3 = `92${String(Date.now() % 1e8).padStart(8, '0')}`;
    const o1 = await post(null, '/api/auth/otp/send', { mobile: v3 });
    for (let i = 0; i < 5; i++) await post(null, '/api/auth/otp/verify', { mobile: v3, code: '000000' });
    const old = await post(null, '/api/auth/otp/verify', { mobile: v3, code: o1.json.devCode });
    info(`without bind (apps that were not updated) the old behaviour stays: after 5 wrong codes from anyone the right one answers ${old.status} ${old.text}`);
    const arr = await post(null, '/api/auth/otp/send', { mobile: [`94${String(Date.now() % 1e8).padStart(8, '0')}`] });
    info(`otp/send with mobile as an array: ${arr.status} ${arr.json.ok ? 'accepted' : arr.text}`);
    check('otp/verify answers never contain a token on failure', !/token/.test(old.text));
  }

  section('limits');
  {
    const burst = async (n, fn) => { const rs = await Promise.all(Array.from({ length: n }, fn)); return rs.filter((r) => r.status === 429).length; };
    for (const [name, fn] of [
      ['POST /api/auth/profile (rewrites users.json each time)', () => post(L, '/api/auth/profile', { name: 'Lokesh Bhandari' })],
      ['GET /api/blocks', () => get(L, '/api/blocks')],
      ['GET /api/rtc/config', () => get(L, '/api/rtc/config')],
      ['GET /api/auth/me', () => get(L, '/api/auth/me')],
      ['POST /api/blocks/remove (rewrites community.json each time)', () => post(M, '/api/blocks/remove', { uid: 'x' })],
    ]) {
      const n429 = await burst(300, fn);
      check(`300 x ${name}: some are answered 429`, n429 > 0, `${n429} of 300 limited`);
    }
    const t0 = Date.now();
    const hs = await Promise.all(Array.from({ length: 100 }, () => get(null, '/api/health')));
    info(`100 parallel public GET /api/health: ${hs.filter((r) => r.status === 200).length} ok, ${hs.filter((r) => r.status === 429).length} limited, ${Date.now() - t0} ms (each call probes the speech server; no cache, no limit)`);
  }

  section('privacy scan: everything each account received');
  for (const u of [A, B, C, D, K, L, T, R]) {
    const hits = leaks(u, ALL);
    check(`${u.name}: ${u.seen.length} bodies and frames, no other account's mobile, real name or token`, hits.length === 0, [...new Set(hits)].join(', '));
  }
  const h = await health();
  check('queue and calls are empty at the end', h.community?.queue === 0 && h.community?.calls === 0, h.community);
  check('server still alive', await srv.alive());
} finally { await srv.stop(); }
process.exit(summary().failed ? 1 : 0);

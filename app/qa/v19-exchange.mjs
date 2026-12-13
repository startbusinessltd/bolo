// Adaptive Learning M9 (Human Language Exchange backend), HTTP + database test.
//   node qa/v19-exchange.mjs [--env-file <MySQL settings file>] [--require-mysql]
// Own servers on ports 8990-8991, fresh temp data folders, a throwaway MySQL database bolo_test_* (dropped at the end). Test mobiles 90000xxxxx only.
// What it proves (brief AC-14 to AC-18): switch off = nothing new; migrations; profile + availability + validation; reciprocal matching only (adult, enabled, not
// paused, not suspended, block either way hides, reasons, no mobile); invitations (needs both accepts, one open per pair by the DATABASE key, expired / declined /
// cancelled, limits); topic cards; appeals; cases (the workflow functions); suspend / ban through modApply; erase + export; user isolation; validation; rate limits.
// The sockets (xjoin, captions, hints, a report from an exchange call opening a case) are in qa/v19-exchange-ws.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP, call, connectAdmin, dropAll, hasArg, migrate, myEnv, newDb, q, runner, sleep, startServer, stop, stopAll, tmpDir } from './_v19-lib.mjs';
import { BODIES, Sock, api, enable, makeAdult, putProfile, seedAccounts, start, xport } from './_v19-exchange-lib.mjs';
import { setAdult } from './_v19-lib.mjs';

const { check, skip, section, summary } = runner('v19-exchange');
const num = (r) => Number(Object.values(r[0] || { n: 0 })[0]);
const adminKey = { 'X-Admin-Key': 'qa-admin-key-0123456789' };
const json = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

try {
  const why = await connectAdmin();
  if (why) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else skip('the whole exchange test', `no MySQL: ${why}`); throw new Error('__skip__'); }
  const db = await newDb();
  Object.assign(process.env, myEnv(db));   // this process also imports server code (erase.js, cases.js): it must see the same database
  const mig = migrate(db);
  check('migrations apply on a fresh test database (exit 0)', mig.code === 0, mig.out.slice(-300));

  // ================================================================ 1. switch off
  section('1. EXCHANGE_ON off (MySQL is configured): nothing new answers, old calls are unchanged');
  {
    const dir = tmpDir('xoff');
    const [a, b] = seedAccounts(dir, 2);
    const s = await startServer(xport(0), { ...myEnv(db), AGE_GATE: '1', MIN_AGE: '18', DATA_DIR: dir });
    await makeAdult(s, a, 0); await makeAdult(s, b, 1);
    const f = await call(s, '', 'GET', '/api/features');
    check('GET /api/features says exchange OFF_BY_SWITCH', f.json.exchange?.on === false && f.json.exchange?.reason === 'OFF_BY_SWITCH', f.json);
    const paths = [['GET', '/api/exchange/profile'], ['PUT', '/api/exchange/profile'], ['GET', '/api/exchange/matches'], ['POST', '/api/exchange/invitations'], ['GET', '/api/exchange/invitations'], ['POST', '/api/exchange/invitations/1/accept'], ['GET', '/api/exchange/topic-cards'], ['POST', '/api/exchange/hints'], ['GET', '/api/exchange/sessions/x/report'], ['POST', '/api/exchange/sessions/x/rating'], ['POST', '/api/exchange/appeals'], ['POST', '/api/calls/captions'], ['POST', '/api/calls/correct'], ['GET', '/api/calls/x/report']];
    let all404 = true; const odd = [];
    for (const [m, p] of paths) { const r = await api(s, a, m, p, m === 'GET' ? undefined : {}); if (!(r.status === 404 && r.json.error === 'NOT_FOUND')) { all404 = false; odd.push(`${m} ${p}:${r.status}`); } }
    check('every exchange route answers 404 NOT_FOUND', all404, odd);
    const ka = new Sock(s, a); const kb = new Sock(s, b); await ka.wait('ready'); await kb.wait('ready');
    const F = { lang: 'en', level: 'B1', pref: 'any', mode: 'talk' };
    ka.send({ t: 'find', ...F }); await ka.wait('queued'); kb.send({ t: 'find', ...F });
    const ma = await ka.wait('matched'); await kb.wait('matched');
    ka.send({ t: 'accept' }); kb.send({ t: 'accept' });
    const st = await ka.wait('start');
    check('a normal call still matches and starts', !!ma && !!st);
    check('the start frame has only the old fields (no features, no exchange)', st && JSON.stringify(Object.keys(st).sort()) === JSON.stringify(['callId', 'initiator', 't']), st && Object.keys(st));
    const k = ka.mark();
    ka.send({ t: 'xjoin', invitationId: 1 }); ka.send({ t: 'xstate', callId: ma.callId, event: 'talk', data: {} }); ka.send({ t: 'sharehint', callId: ma.callId, hint: 'x' }); ka.send({ t: 'captions', on: true });
    await sleep(300);
    check('the new frames answer BAD_STATE like any unknown frame', ka.types(k) === 'error:BAD_STATE,error:BAD_STATE,error:BAD_STATE,error:BAD_STATE', ka.types(k));
    const rep = await api(s, a, 'POST', '/api/reports', { uid: b.uid, callId: ma.callId, reason: 'spam' });
    check('a report still works with the switch off and opens no case', rep.status === 200 && num(await q(db, 'SELECT COUNT(*) FROM DB.exchange_cases')) === 0, rep);
    ka.close(); kb.close();
    await stop(s);
  }

  // ================================================================ 2. schema
  section('2. migrations 005, 006, 035 to 041');
  {
    const tables = ['call_feature_daily', 'call_reports', 'exchange_profiles', 'exchange_availability', 'exchange_invitations', 'exchange_sessions', 'exchange_session_stats', 'exchange_cases', 'exchange_case_events'];
    const have = (await q(db, 'SELECT table_name AS n FROM information_schema.tables WHERE table_schema = ?', [db])).map((x) => x.n || x.N || x.TABLE_NAME);
    check('all nine tables exist', tables.every((t) => have.includes(t)), tables.filter((t) => !have.includes(t)));
    const files = fs.readdirSync(path.join(APP, 'server', 'migrations')).filter((f) => /^(005|006|035|036|037|038|039|040|041)_/.test(f));
    check('the nine migration files exist, each with a "-- down:" note and ONE statement', files.length === 9 && files.every((f) => { const t = fs.readFileSync(path.join(APP, 'server', 'migrations', f), 'utf8'); return /^-- down: /m.test(t) && t.replace(/^\s*--.*$/gm, '').split(/;\s*(?:\n|$)/).map((x) => x.trim()).filter(Boolean).length === 1; }), files);
    const col = (await q(db, "SELECT extra FROM information_schema.columns WHERE table_schema = ? AND table_name = 'exchange_invitations' AND column_name = 'open_pair'", [db]))[0];
    check('exchange_invitations.open_pair is a STORED generated column', !!col && /STORED GENERATED/i.test(col.extra || col.EXTRA || ''), col);
    const idx = await q(db, "SELECT non_unique AS nu FROM information_schema.statistics WHERE table_schema = ? AND table_name = 'exchange_invitations' AND index_name = 'ux_open_pair'", [db]);
    check('the unique key ux_open_pair exists', idx.length === 1 && Number(idx[0].nu ?? idx[0].NON_UNIQUE) === 0, idx);
    const now = new Date();
    const ins = (a, b, st) => q(db, 'INSERT INTO DB.exchange_invitations (a_mobile, b_mobile, status, lang_pair, match_reasons, expires_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', [a, b, st, '{}', '[]', now, now, now]);
    await ins('9000000001', '9000000002', 'pending');
    let dup = ''; try { await ins('9000000002', '9000000001', 'ready'); } catch (e) { dup = e.code; }
    check('the DATABASE refuses a second open invitation for the same pair (either direction)', dup === 'ER_DUP_ENTRY', dup);
    await ins('9000000002', '9000000001', 'declined');
    await ins('9000000001', '9000000002', 'expired');
    check('closed invitations of the pair do not count (declined and expired rows allowed next to the open one)', num(await q(db, "SELECT COUNT(*) FROM DB.exchange_invitations WHERE a_mobile IN ('9000000001','9000000002')")) === 3);
    await q(db, "DELETE FROM DB.exchange_invitations WHERE a_mobile IN ('9000000001','9000000002')");
  }

  // ================================================================ main server: 18 accounts
  const s = await start(xport(1), db, { CALL_CAPTIONS_ON: '1' }, 18);
  const U = s.users;
  for (let i = 0; i < 16; i++) await makeAdult(s, U[i], i);
  const [A, B, C, D, E, Fm, G, H, I, J, K, L, M, N, O, P] = U;
  const J2 = U[16];                                   // never answered the age question
  const Q = U[17];                                    // adult, no community nickname
  await setAdult(s, Q);
  const leak = () => BODIES.filter((t) => /90000\d{5}/.test(t)).length;

  // ================================================================ 3. profile
  section('3. profile, availability, validation');
  {
    const g = await api(s, A, 'GET', '/api/exchange/profile');
    check('GET profile on a new account: off, voice (video is never the default), 25 minutes, private hints, eligible', g.status === 200 && g.json.profile.enabled === false && g.json.profile.callPref === 'voice' && g.json.profile.sessionMin === 25 && g.json.profile.hintsPref === 'private' && g.json.eligible.ok === true && g.json.availability.length === 0, g.json);
    const dflt = (await q(db, "SELECT column_default AS d FROM information_schema.columns WHERE table_schema = ? AND table_name = 'exchange_profiles' AND column_name = 'call_pref'", [db]))[0];
    check('the database default of call_pref is voice too', String(dflt.d ?? dflt.D).replace(/'/g, '') === 'voice', dflt);
    check('no token = 401', (await call(s, '', 'GET', '/api/exchange/profile')).status === 401);
    const q1 = await api(s, Q, 'GET', '/api/exchange/profile');
    check('an adult without a community nickname: eligible.why = NO_COMMUNITY_PROFILE, and PUT is 422', q1.json.eligible?.ok === false && q1.json.eligible.why === 'NO_COMMUNITY_PROFILE' && (await putProfile(s, Q, { enabled: true, nativeLang: 'en', targetLang: 'hi' })).json.error === 'NO_COMMUNITY_PROFILE', q1.json);
    const j2 = await api(s, J2, 'GET', '/api/exchange/profile');
    check('an account that never answered the age question is refused (not served)', j2.status === 403 || j2.status === 428 || j2.status === 401, j2);
    const bad = (body, st = 400, code = 'BAD_REQUEST') => putProfile(s, A, body).then((r) => r.status === st && r.json.error === code);
    check('native = target is 422 LANG_SAME', await bad({ nativeLang: 'en', targetLang: 'en' }, 422, 'LANG_SAME'));
    check('an unknown language code is 400', await bad({ nativeLang: 'xx' }));
    check('turning on without languages is 422 LANGS_REQUIRED', await bad({ enabled: true }, 422, 'LANGS_REQUIRED'));
    check('a wrong type is 400 (enabled: "yes")', await bad({ enabled: 'yes' }));
    check('more than 5 topics is 400', await bad({ topics: ['intro', 'family', 'food', 'travel', 'work', 'hobbies'] }));
    check('an unknown topic is 400', await bad({ topics: ['nothing'] }));
    check('a repeated topic is 400', await bad({ topics: ['intro', 'intro'] }));
    check('session length 20 is 400 (only 15 or 25)', await bad({ sessionMin: 20 }));
    check('call type "camera" is 400', await bad({ callPref: 'camera' }));
    check('self level "D9" is 400', await bad({ selfLevel: 'D9' }));
    check('a body that is an array is 400', await bad([1, 2]));
    check('availability: 22 slots is 400', await bad({ availability: Array.from({ length: 22 }, (_, i) => ({ dow: i % 7, startMin: (i % 20) * 30, endMin: (i % 20) * 30 + 30 })) }));
    check('availability: start not a multiple of 30 is 400', await bad({ availability: [{ dow: 1, startMin: 10, endMin: 60 }] }));
    check('availability: end before start is 400', await bad({ availability: [{ dow: 1, startMin: 60, endMin: 30 }] }));
    check('availability: end after 1440 is 400', await bad({ availability: [{ dow: 1, startMin: 1410, endMin: 1470 }] }));
    check('availability: day 7 is 400', await bad({ availability: [{ dow: 7, startMin: 0, endMin: 30 }] }));
    check('availability: the same start twice is 400', await bad({ availability: [{ dow: 1, startMin: 0, endMin: 30 }, { dow: 1, startMin: 0, endMin: 60 }] }));
    check('paused until a past date is 400', await bad({ pausedUntil: '2020-01-01T00:00:00Z' }));
    check('nothing was stored by the refused requests', num(await q(db, 'SELECT COUNT(*) FROM DB.exchange_profiles WHERE mobile = ?', [A.mobile])) === 0);
    const slots = [{ dow: 0, startMin: 600, endMin: 660 }, { dow: 2, startMin: 1080, endMin: 1200 }];
    const ok = await putProfile(s, A, { enabled: true, nativeLang: 'hi', targetLang: 'en', selfLevel: 'B1', goal: 'work', callPref: 'either', sessionMin: 15, topics: ['intro', 'food'], hintsPref: 'private', availability: slots, mobile: B.mobile });
    check('a valid PUT stores the profile and the 2 slots (a "mobile" field in the body is ignored)', ok.status === 200 && ok.json.profile.enabled && ok.json.profile.sessionMin === 15 && ok.json.profile.callPref === 'either' && JSON.stringify(ok.json.availability) === JSON.stringify(slots), ok.json);
    check('the stored row is A\'s, not B\'s', num(await q(db, 'SELECT COUNT(*) FROM DB.exchange_profiles WHERE mobile = ?', [A.mobile])) === 1 && num(await q(db, 'SELECT COUNT(*) FROM DB.exchange_profiles WHERE mobile = ?', [B.mobile])) === 0);
    const part = await putProfile(s, A, { goal: 'travel' });
    check('a partial PUT keeps the other fields', part.json.profile.goal === 'travel' && part.json.profile.nativeLang === 'hi' && part.json.availability.length === 2, part.json);
    const rep = await putProfile(s, A, { availability: [{ dow: 5, startMin: 0, endMin: 1440 }] });
    check('availability is REPLACED, not added to', rep.json.availability.length === 1 && rep.json.availability[0].dow === 5, rep.json);
    await q(db, 'INSERT INTO DB.learner_profiles (mobile, skills, skills_n, prefs, ai_level, created_at, updated_at) VALUES (?,?,?,?,?,NOW(3),NOW(3))', [A.mobile, '{}', '{}', '{}', 'A2']);
    check('aiLevel is read from the learner profile (selfLevel stays apart)', (await api(s, A, 'GET', '/api/exchange/profile')).json.profile.aiLevel === 'A2' && ok.json.profile.selfLevel === 'B1');
  }

  // ================================================================ 4. matching
  section('4. reciprocal matching');
  {
    // A: teaches hi, learns en. B, C: teach en, learn hi. D: en/fr. E: disabled. F: paused. G: suspended later. H: A blocks. I: blocks A.
    await enable(s, B, 'en', 'hi', { selfLevel: 'B2', goal: 'travel', callPref: 'voice', topics: ['intro', 'food', 'family'], availability: [{ dow: 5, startMin: 0, endMin: 1440 }] });
    await enable(s, C, 'en', 'hi', { selfLevel: 'C2', goal: 'daily', callPref: 'video', topics: ['work'] });
    await enable(s, D, 'en', 'fr');
    await putProfile(s, E, { enabled: false, nativeLang: 'en', targetLang: 'hi' });
    await enable(s, Fm, 'en', 'hi', { pausedUntil: Date.now() + 86400000 });
    await enable(s, G, 'en', 'hi');
    await enable(s, H, 'en', 'hi');
    await enable(s, I, 'en', 'hi');
    await q(db, 'INSERT INTO DB.exchange_profiles (mobile, enabled, native_lang, target_lang, topics, created_at, updated_at) VALUES (?,?,?,?,?,NOW(3),NOW(3))', [J2.mobile, 1, 'en', 'hi', '[]']);
    const m1 = await api(s, A, 'GET', '/api/exchange/matches');
    const uids = m1.json.matches?.map((x) => x.uid) || [];
    const want = [B, C, G, H, I].map((u) => u.uid).sort();
    check('A sees exactly the reciprocal, enabled, unpaused adults (B, C, G, H, I), not D (fr), E (off), F (paused), nor the account with no age answer', JSON.stringify([...uids].sort()) === JSON.stringify(want), uids);
    check('every match has reasons that start with LANG_RECIPROCAL, a nickname, avatar, languages, overlap and onlineNow', m1.json.matches.every((x) => x.reasons[0] === 'LANG_RECIPROCAL' && x.nickname && x.avatar && x.nativeLang === 'en' && x.targetLang === 'hi' && typeof x.overlap.now === 'boolean' && Array.isArray(x.overlap.slots) && x.onlineNow === false), m1.json.matches[0]);
    const mb = m1.json.matches.find((x) => x.uid === B.uid);
    check('B has shared topics, level and weekly overlap in the reasons', mb && mb.topicsShared.length === 2 && mb.reasons.includes('LEVEL_CLOSE') && mb.reasons.includes('TOPICS_SHARED') && mb.reasons.includes(mb.overlap.now ? 'AVAILABLE_NOW' : 'AVAILABLE_WEEKLY') && mb.overlap.slots.length === 1, mb);
    check('B (level B2, topics, slots) is ranked before C (C2, no shared topic, video only)', uids.indexOf(B.uid) < uids.indexOf(C.uid), uids);
    check('a limit of 2 returns 2', (await api(s, A, 'GET', '/api/exchange/matches?limit=2')).json.matches.length === 2);
    check('no mobile number anywhere in the match list', leak() === 0);
    check('the one who is not enabled gets 409 PROFILE_OFF', (await api(s, E, 'GET', '/api/exchange/matches')).json.error === 'PROFILE_OFF');

    const blk = await api(s, A, 'POST', '/api/blocks', { uid: H.uid });
    const blk2 = await api(s, I, 'POST', '/api/blocks', { uid: A.uid });
    check('blocks are placed (existing route)', blk.status === 200 && blk2.status === 200);
    const m2 = await api(s, A, 'GET', '/api/exchange/matches');
    check('A no longer sees H (A blocked H) or I (I blocked A)', !m2.json.matches.some((x) => x.uid === H.uid || x.uid === I.uid) && m2.json.matches.length === 3, m2.json.matches.map((x) => x.uid));
    const mh = await api(s, H, 'GET', '/api/exchange/matches');
    const mi = await api(s, I, 'GET', '/api/exchange/matches');
    check('H and I do not see A either (hidden both ways)', !mh.json.matches.some((x) => x.uid === A.uid) && !mi.json.matches.some((x) => x.uid === A.uid));
    const toH = await api(s, A, 'POST', '/api/exchange/invitations', { toUid: H.uid, mode: 'now' });
    const toI = await api(s, A, 'POST', '/api/exchange/invitations', { toUid: I.uid, mode: 'now' });
    const toX = await api(s, A, 'POST', '/api/exchange/invitations', { toUid: 'uNoSuchPerson1', mode: 'now' });
    const toE = await api(s, A, 'POST', '/api/exchange/invitations', { toUid: E.uid, mode: 'now' });
    check('inviting a person you blocked, who blocked you, who does not exist or who is off: the same generic 409 NOT_AVAILABLE', [toH, toI, toX, toE].every((r) => r.status === 409 && r.raw === toX.raw && toX.json.error === 'NOT_AVAILABLE'), [toH.raw, toI.raw, toX.raw, toE.raw]);
    const iToA = await api(s, I, 'POST', '/api/exchange/invitations', { toUid: A.uid, mode: 'now' });
    check('and from the blocker\'s side too', iToA.status === 409 && iToA.json.error === 'NOT_AVAILABLE', iToA);
    await api(s, A, 'POST', '/api/blocks/remove', { uid: H.uid });
    check('unblocking brings H back into A\'s matches', (await api(s, A, 'GET', '/api/exchange/matches')).json.matches.some((x) => x.uid === H.uid));
    await api(s, A, 'POST', '/api/blocks', { uid: H.uid });
  }

  // ================================================================ 5. suspend and ban
  section('5. suspended and banned people disappear; the existing moderation path (modApply) is used');
  {
    const act = (uid, action) => call(s, '', 'POST', '/api/admin/mod/action', { uid, action }, adminKey);
    const r = await act(G.uid, 'suspend_24h');
    check('admin suspend_24h answers ok (existing route)', r.status === 200 && r.json.ok === true, r);
    const m = await api(s, A, 'GET', '/api/exchange/matches');
    check('a suspended person is not in anybody\'s matches', !m.json.matches.some((x) => x.uid === G.uid));
    const own = await api(s, G, 'GET', '/api/exchange/profile');
    check('the suspended person sees eligible.why = SUSPENDED', own.json.eligible?.ok === false && own.json.eligible.why === 'SUSPENDED', own.json);
    check('and cannot list matches or invite (403 SUSPENDED)', (await api(s, G, 'GET', '/api/exchange/matches')).status === 403 && (await api(s, G, 'POST', '/api/exchange/invitations', { toUid: B.uid, mode: 'now' })).json.error === 'SUSPENDED');
    check('nobody can invite a suspended person (generic NOT_AVAILABLE)', (await api(s, A, 'POST', '/api/exchange/invitations', { toUid: G.uid, mode: 'now' })).json.error === 'NOT_AVAILABLE');
    await act(G.uid, 'lift');
    check('after lift the person is back', (await api(s, A, 'GET', '/api/exchange/matches')).json.matches.some((x) => x.uid === G.uid));
    await act(G.uid, 'ban');
    check('a banned person is gone from matches and sees SUSPENDED as the reason', !(await api(s, A, 'GET', '/api/exchange/matches')).json.matches.some((x) => x.uid === G.uid) && (await api(s, G, 'GET', '/api/exchange/profile')).json.eligible.why === 'SUSPENDED');
    await act(G.uid, 'lift');
  }

  // ================================================================ 6. invitations
  section('6. invitations');
  const invRow = async (id) => (await q(db, 'SELECT * FROM DB.exchange_invitations WHERE id = ?', [id]))[0];
  const post = (u, url, body) => api(s, u, 'POST', url, body);
  const openId = async (a, b) => (await q(db, "SELECT id FROM DB.exchange_invitations WHERE a_mobile = ? AND b_mobile = ? AND status IN ('pending','ready')", [a.mobile, b.mobile]))[0]?.id;
  {
    check('validation: no toUid, bad mode, bad topic, self invite are 400', (await post(A, '/api/exchange/invitations', {})).status === 400 && (await post(A, '/api/exchange/invitations', { toUid: B.uid, mode: 'later' })).status === 400 && (await post(A, '/api/exchange/invitations', { toUid: B.uid, topicCode: 'zzz' })).status === 400 && (await post(A, '/api/exchange/invitations', { toUid: A.uid })).status === 400);
    check('a person whose exchange is off cannot invite (409 PROFILE_OFF)', (await post(E, '/api/exchange/invitations', { toUid: B.uid })).json.error === 'PROFILE_OFF');
    const r = await post(A, '/api/exchange/invitations', { toUid: B.uid, topicCode: 'food', mode: '24h' });
    const inv1 = r.json.invitation?.id;
    const row = await invRow(inv1);
    const lp = json(row.lang_pair);
    check('A invites B: pending, inviting counts as accepting (a_accepted_at set), 24 h expiry, snapshot of the languages and reasons', r.status === 200 && r.json.invitation.status === 'pending' && row.status === 'pending' && row.a_accepted_at && !row.b_accepted_at && lp.aTeaches === 'hi' && lp.bTeaches === 'en' && row.topic_code === 'food' && Math.abs(new Date(row.expires_at) - Date.now() - 86400000) < 60000 && json(row.match_reasons).includes('LANG_RECIPROCAL'), row);
    check('a second invitation for the same pair is 409 OPEN_EXISTS', (await post(A, '/api/exchange/invitations', { toUid: B.uid })).json.error === 'OPEN_EXISTS');
    check('B inviting A while the first is open is 409 OPEN_EXISTS too (the pair is one pair)', (await post(B, '/api/exchange/invitations', { toUid: A.uid })).json.error === 'OPEN_EXISTS');
    const inbox = await api(s, B, 'GET', '/api/exchange/invitations?box=in');
    const outbox = await api(s, A, 'GET', '/api/exchange/invitations?box=out');
    check('B\'s inbox shows it as invitee with A\'s public uid and nickname; A\'s outbox as inviter', inbox.json.invitations.length === 1 && inbox.json.invitations[0].role === 'invitee' && inbox.json.invitations[0].otherUid === A.uid && inbox.json.invitations[0].nickname === A.name && outbox.json.invitations[0].role === 'inviter' && outbox.json.invitations[0].otherUid === B.uid, [inbox.json, outbox.json]);
    check('a third person sees nothing of it in either box', (await api(s, C, 'GET', '/api/exchange/invitations?box=in')).json.invitations.length === 0 && (await api(s, C, 'GET', '/api/exchange/invitations?box=out')).json.invitations.length === 0);
    check('box=x is 400', (await api(s, A, 'GET', '/api/exchange/invitations?box=x')).status === 400);
    check('the inviter cannot accept their own invitation (404)', (await post(A, `/api/exchange/invitations/${inv1}/accept`)).status === 404);
    check('a third person cannot accept, decline or cancel it (404, no leak)', (await post(C, `/api/exchange/invitations/${inv1}/accept`)).status === 404 && (await post(C, `/api/exchange/invitations/${inv1}/decline`)).status === 404 && (await post(C, `/api/exchange/invitations/${inv1}/cancel`)).status === 404);
    check('the invitee cannot cancel (inviter only) and the inviter cannot decline', (await post(B, `/api/exchange/invitations/${inv1}/cancel`)).status === 404 && (await post(A, `/api/exchange/invitations/${inv1}/decline`)).status === 404);
    check('accept of a number that is not an invitation is 404 (also a non-number)', (await post(B, '/api/exchange/invitations/999999/accept')).status === 404 && (await post(B, '/api/exchange/invitations/abc/accept')).status === 404);
    check('a pending invitation has no join time (nobody can start from it)', !(await invRow(inv1)).a_joined_at && (await invRow(inv1)).status === 'pending');
    const acc = await post(B, `/api/exchange/invitations/${inv1}/accept`);
    const r2 = await invRow(inv1);
    check('B accepts: ready, both accepted, join window 10 minutes, the answer names the xjoin frame', acc.status === 200 && acc.json.invitation.status === 'ready' && acc.json.join.wsFrame === 'xjoin' && acc.json.join.invitationId === inv1 && r2.status === 'ready' && r2.b_accepted_at && Math.abs(new Date(r2.expires_at) - Date.now() - 600000) < 60000 && !r2.a_joined_at && !r2.b_joined_at, [acc.json, r2]);
    check('accept again is 409 NOT_PENDING', (await post(B, `/api/exchange/invitations/${inv1}/accept`)).json.error === 'NOT_PENDING');
    check('a new invitation is still refused while it is ready (OPEN_EXISTS)', (await post(A, '/api/exchange/invitations', { toUid: B.uid })).json.error === 'OPEN_EXISTS');
    const dec = await post(B, `/api/exchange/invitations/${inv1}/decline`);
    check('B declines the ready one: declined; the pair is free again', dec.json.ok === true && (await invRow(inv1)).status === 'declined');
    const again = await post(A, '/api/exchange/invitations', { toUid: B.uid });
    check('a new invitation for the same pair now works', again.status === 200);
    const idB = again.json.invitation.id;
    check('A cancels: cancelled', (await post(A, `/api/exchange/invitations/${idB}/cancel`)).json.ok === true && (await invRow(idB)).status === 'cancelled');
    check('accepting a cancelled invitation is 409 NOT_PENDING', (await post(B, `/api/exchange/invitations/${idB}/accept`)).json.error === 'NOT_PENDING');
    const e1 = (await post(A, '/api/exchange/invitations', { toUid: B.uid })).json.invitation.id;
    await q(db, 'UPDATE DB.exchange_invitations SET expires_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 MINUTE) WHERE id = ?', [e1]);
    const acE = await post(B, `/api/exchange/invitations/${e1}/accept`);
    check('accepting after the 24 hours is 409 EXPIRED and the row becomes expired', acE.status === 409 && acE.json.error === 'EXPIRED' && (await invRow(e1)).status === 'expired', acE.json);
    const list = (await api(s, B, 'GET', '/api/exchange/invitations?box=in')).json.invitations;
    check('the list shows declined, cancelled and expired invitations with their status', ['declined', 'cancelled', 'expired'].every((st) => list.some((x) => x.status === st)), list.map((x) => x.status));
    // a read expires old open invitations (K -> G)
    await enable(s, K, 'hi', 'en');
    const e2 = (await post(K, '/api/exchange/invitations', { toUid: G.uid })).json.invitation.id;
    await q(db, 'UPDATE DB.exchange_invitations SET expires_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 MINUTE) WHERE id = ?', [e2]);
    await api(s, K, 'GET', '/api/exchange/invitations?box=out');
    const after = await post(K, '/api/exchange/invitations', { toUid: G.uid });
    check('an old open invitation is expired when its owner reads the list (and frees the pair)', (await invRow(e2)).status === 'expired' && after.status === 200, after.json);
    await post(K, `/api/exchange/invitations/${after.json.invitation.id}/cancel`);
    // two requests at once
    const [r1, r2b] = await Promise.all([post(A, '/api/exchange/invitations', { toUid: C.uid }), post(A, '/api/exchange/invitations', { toUid: C.uid })]);
    check('two invitations for one pair at the same moment: one 200, one 409 OPEN_EXISTS', JSON.stringify([r1.status, r2b.status].sort()) === '[200,409]' && [r1, r2b].some((r) => r.json.error === 'OPEN_EXISTS'), [r1.raw, r2b.raw]);
    check('and the database holds ONE open row for the pair', num(await q(db, "SELECT COUNT(*) FROM DB.exchange_invitations WHERE status IN ('pending','ready') AND ((a_mobile = ? AND b_mobile = ?) OR (a_mobile = ? AND b_mobile = ?))", [A.mobile, C.mobile, C.mobile, A.mobile])) === 1);
    await post(A, `/api/exchange/invitations/${await openId(A, C)}/cancel`);
    // the language pair no longer fits
    await putProfile(s, B, { targetLang: 'fr' });
    const nr = await post(A, '/api/exchange/invitations', { toUid: B.uid });
    check('when the language pair no longer fits: 422 NOT_RECIPROCAL', nr.status === 422 && nr.json.error === 'NOT_RECIPROCAL', nr);
    await putProfile(s, B, { targetLang: 'hi' });
    // 3 a week to one person: A to C had 1 (cancelled above), make two more
    for (let i = 0; i < 2; i++) { const r = await post(A, '/api/exchange/invitations', { toUid: C.uid }); await post(A, `/api/exchange/invitations/${r.json.invitation?.id}/cancel`); }
    const four = await post(A, '/api/exchange/invitations', { toUid: C.uid });
    check('the 4th invitation to the same person within a week is 429 RATE (3 per week)', four.status === 429 && four.json.error === 'RATE', four);
    const toG = await post(A, '/api/exchange/invitations', { toUid: G.uid });
    check('another person is still allowed', toG.status === 200, toG);
    if (toG.json.invitation) await post(A, `/api/exchange/invitations/${toG.json.invitation.id}/cancel`);
    // 10 a day
    const nowD = new Date();
    for (let i = 0; i < 10; i++) await q(db, "INSERT INTO DB.exchange_invitations (a_mobile, b_mobile, status, lang_pair, match_reasons, expires_at, created_at, updated_at) VALUES (?,?, 'declined', '{}', '[]', ?, ?, ?)", [K.mobile, `90000${String(70000 + i)}`, nowD, nowD, nowD]);
    const day = await post(K, '/api/exchange/invitations', { toUid: B.uid });
    check('the 11th invitation in one day is 429 RATE (10 per day)', day.status === 429 && day.json.error === 'RATE', day);
    check('no mobile number in any invitation answer', leak() === 0);
  }

  // ================================================================ 7. topic cards
  section('7. topic cards');
  {
    const list = await api(s, A, 'GET', '/api/exchange/topic-cards');
    check('without a topic: the list of topics', list.status === 200 && list.json.topics.length >= 8 && list.json.topics.every((t) => t.code && t.title), list.json);
    const easy = await api(s, A, 'GET', '/api/exchange/topic-cards?topic=food&level=A2');
    const mid = await api(s, A, 'GET', '/api/exchange/topic-cards?topic=food&level=B2');
    check('a card has openers, questions, vocab with meanings and the role-swap plan (25 min: 3, 10, 10, 2)', easy.status === 200 && easy.json.openers.length >= 2 && easy.json.questions.length >= 3 && easy.json.vocab.every((v) => v.text && v.meaning) && JSON.stringify(easy.json.roleSwap.map((x) => x.minutes)) === '[3,10,10,2]', easy.json);
    const inEnglish = await api(s, A, 'GET', '/api/exchange/topic-cards?topic=food&level=A2&uiLang=en&explainLang=en');
    check('an English-mode learner gets the words without the Hindi meanings', inEnglish.status === 200 && inEnglish.json.vocab.length > 0 && inEnglish.json.vocab.every((v) => v.text && v.meaning === ''), inEnglish.json.vocab);
    check('the level changes the questions (A2 and B2 differ)', JSON.stringify(easy.json.questions) !== JSON.stringify(mid.json.questions));
    check('the 15 minute plan is 2, 5, 5, 3', JSON.stringify((await api(s, A, 'GET', '/api/exchange/topic-cards?topic=food&min=15')).json.roleSwap.map((x) => x.minutes)) === '[2,5,5,3]');
    check('an unknown topic is 404, a bad level is 400', (await api(s, A, 'GET', '/api/exchange/topic-cards?topic=zzz')).status === 404 && (await api(s, A, 'GET', '/api/exchange/topic-cards?topic=food&level=Z9')).status === 400);
  }

  // ================================================================ 8. no call yet
  section('8. hints, session report, rating, captions, correct without a call');
  {
    check('hints outside a call: 409 NOT_IN_CALL', (await post(A, '/api/exchange/hints', { callId: 'nope', level: 'B1', topicCode: 'food', lastSegment: 'first' })).json.error === 'NOT_IN_CALL');
    check('hints with a bad body are 400', (await post(A, '/api/exchange/hints', {})).status === 400 && (await post(A, '/api/exchange/hints', { callId: 'x', level: 'Q' })).status === 400 && (await post(A, '/api/exchange/hints', { callId: 'x', lastSegment: 'later' })).status === 400);
    check('a session report of a call that is not yours is 404', (await api(s, A, 'GET', '/api/exchange/sessions/nope/report')).status === 404);
    check('a rating needs 1 to 5 and wantAgain (400), and a real session (404)', (await post(A, '/api/exchange/sessions/nope/rating', { rating: 9, wantAgain: true })).status === 400 && (await post(A, '/api/exchange/sessions/nope/rating', { rating: 4 })).status === 400 && (await post(A, '/api/exchange/sessions/nope/rating', { rating: 4, wantAgain: true })).status === 404);
    check('correct and report with no call: 404 NO_LINE / NO_CALL; a bad language is 400', (await post(A, '/api/calls/correct', { callId: 'nope', seq: 1, native: 'hi' })).json.error === 'NO_LINE' && (await post(A, '/api/calls/correct', { callId: 'nope', seq: 1, native: 'HINDI' })).status === 400);
  }

  // ================================================================ 9. appeals
  section('9. appeals (the case rows come from a report: see the socket test; here they are written to the database)');
  {
    const mkCase = async (reportedUid, status, action) => Number((await q(db, 'INSERT INTO DB.exchange_cases (report_id, call_id, reported_uid, reporter_uid, reason, status, action, evidence, opened_at, updated_at) VALUES (?,?,?,?,?,?,?,?,NOW(3),NOW(3))', [`r${Math.random().toString(36).slice(2, 12)}`, 'callX', reportedUid, 'uReporterZ', 'harassment', status, action, '{}'])).insertId);
    check('an appeal with no case is 404 NO_CASE', (await post(L, '/api/exchange/appeals', { text: 'please look again' })).json.error === 'NO_CASE');
    const cId = await mkCase(L.uid, 'actioned', 'suspend_24h');
    check('an appeal needs text of 1 to 300 characters (400), and a number for caseId', (await post(L, '/api/exchange/appeals', {})).status === 400 && (await post(L, '/api/exchange/appeals', { text: 'x'.repeat(301) })).status === 400 && (await post(L, '/api/exchange/appeals', { text: 'ok', caseId: 'a' })).status === 400);
    check('somebody else\'s case id is 404 NO_CASE', (await post(M, '/api/exchange/appeals', { caseId: cId, text: 'it is mine' })).json.error === 'NO_CASE');
    const ap = await post(L, '/api/exchange/appeals', { text: 'I did nothing wrong.' });
    const row = (await q(db, 'SELECT status FROM DB.exchange_cases WHERE id = ?', [cId]))[0];
    const ev = await q(db, 'SELECT kind, actor FROM DB.exchange_case_events WHERE case_id = ?', [cId]);
    check('the suspended person appeals: ok, the case is `appealed`, an `appeal` event by the learner is written', ap.status === 200 && ap.json.caseId === cId && row.status === 'appealed' && ev.some((e) => e.kind === 'appeal' && e.actor === 'learner'), [ap.json, row, ev]);
    check('a second appeal is 409 ALREADY_APPEALED', (await post(L, '/api/exchange/appeals', { text: 'again' })).json.error === 'ALREADY_APPEALED');
    await mkCase(M.uid, 'dismissed', 'none');
    check('a dismissed case (no suspension) cannot be appealed (404 NO_CASE)', (await post(M, '/api/exchange/appeals', { text: 'x' })).json.error === 'NO_CASE');
  }

  // ================================================================ 10. erase and export
  section('10. account export and deletion');
  {
    const d = new Date();
    const callId = 'callEraseOne';
    await q(db, "INSERT INTO DB.exchange_profiles (mobile, enabled, native_lang, target_lang, topics, created_at, updated_at) VALUES (?,1,'en','hi','[]',?,?) ON DUPLICATE KEY UPDATE enabled = 1", [P.mobile, d, d]);
    await q(db, 'INSERT INTO DB.exchange_availability (mobile, dow, start_min, end_min) VALUES (?,1,600,660)', [P.mobile]);
    await q(db, "INSERT INTO DB.exchange_invitations (a_mobile, b_mobile, status, lang_pair, match_reasons, expires_at, created_at, updated_at) VALUES (?,?, 'completed', '{}', '[]', ?, ?, ?)", [P.mobile, O.mobile, d, d, d]);
    await q(db, "INSERT INTO DB.exchange_invitations (a_mobile, b_mobile, status, lang_pair, match_reasons, expires_at, created_at, updated_at) VALUES (?,?, 'declined', '{}', '[]', ?, ?, ?)", [N.mobile, P.mobile, d, d, d]);
    await q(db, "INSERT INTO DB.exchange_sessions (call_id, invitation_id, a_mobile, b_mobile, plan, started_at, seconds) VALUES (?,1,?,?,'{}',?,60)", [callId, P.mobile, O.mobile, d]);
    await q(db, 'INSERT INTO DB.exchange_session_stats (call_id, mobile, talk_ms, created_at) VALUES (?,?,1000,?),(?,?,2000,?)', [callId, P.mobile, d, callId, O.mobile, d]);
    await q(db, "INSERT INTO DB.call_reports (call_id, mobile, status, data, created_at) VALUES (?,?, 'ready', '{\"fluency\":50}', ?)", [callId, P.mobile, d]);
    const asReporter = Number((await q(db, "INSERT INTO DB.exchange_cases (report_id, call_id, reported_uid, reporter_uid, reason, evidence, opened_at, updated_at) VALUES ('rEraseRep1',?,?,?,'spam','{}',NOW(3),NOW(3))", [callId, O.uid, P.uid])).insertId);
    const asReported = Number((await q(db, "INSERT INTO DB.exchange_cases (report_id, call_id, reported_uid, reporter_uid, reason, evidence, opened_at, updated_at) VALUES ('rEraseRep2',?,?,?,'spam','{}',NOW(3),NOW(3))", [callId, P.uid, O.uid])).insertId);
    const exp = await call(s, P.token, 'GET', '/api/account/export');
    const x = exp.json.exchange;
    check('the data export has an exchange part: own profile, availability, own invitations, own stats, own call report', exp.status === 200 && x?.profile?.length === 1 && x.availability?.length === 1 && x.invitations?.length === 2 && x.sessionStats?.length === 1 && x.callReports?.length === 1, x && Object.keys(x));
    check('the export never holds the partner\'s stats or any mobile number', x.sessionStats.every((r) => r.talk_ms === 1000) && !JSON.stringify(x).match(/90000\d{5}/), x.sessionStats);
    const del = await call(s, P.token, 'POST', '/api/account/delete', {});
    check('account deletion answers ok', del.status === 200 && del.json.ok === true, del);
    const tbl = [['exchange_profiles', 'mobile'], ['exchange_availability', 'mobile'], ['exchange_session_stats', 'mobile'], ['call_reports', 'mobile'], ['exchange_invitations', 'a_mobile'], ['exchange_invitations', 'b_mobile'], ['exchange_sessions', 'a_mobile'], ['exchange_sessions', 'b_mobile']];
    let left = 0; const where = [];
    for (const [t, c] of tbl) { const n = num(await q(db, `SELECT COUNT(*) FROM DB.\`${t}\` WHERE ${c} = ?`, [P.mobile])); if (n) { left += n; where.push(`${t}.${c}`); } }
    check('no row of the deleted number is left in any exchange table', left === 0, where);
    const sess = (await q(db, 'SELECT a_mobile, b_mobile FROM DB.exchange_sessions WHERE call_id = ?', [callId]))[0];
    check('the session row stays for the partner with the deleted number replaced by deleted:<random>', sess && /^deleted:[0-9a-f]{16}$/.test(sess.a_mobile) && sess.b_mobile === O.mobile, sess);
    check('the partner\'s stats row stays; the deleted person\'s is gone', num(await q(db, 'SELECT COUNT(*) FROM DB.exchange_session_stats WHERE call_id = ?', [callId])) === 1);
    const c1 = (await q(db, 'SELECT reporter_uid FROM DB.exchange_cases WHERE id = ?', [asReporter]))[0];
    const c2 = (await q(db, 'SELECT evidence FROM DB.exchange_cases WHERE id = ?', [asReported]))[0];
    check('a case the person FILED is kept with the reporter anonymised', c1 && c1.reporter_uid === 'deleted', c1);
    check('a case AGAINST the person is kept with a purge date (90 days)', c2 && /^\d{4}-\d{2}-\d{2}$/.test(json(c2.evidence).purgeAfter || ''), c2);
    const withMobile = (await q(db, "SELECT DISTINCT table_name AS n FROM information_schema.columns WHERE table_schema = ? AND column_name IN ('mobile','a_mobile','b_mobile') AND (table_name LIKE 'exchange%' OR table_name = 'call_reports')", [db])).map((r) => r.n || r.N || r.TABLE_NAME);
    const { ERASED_TABLES } = await import(pathToFileURL(path.join(APP, 'server/learning/exchange/erase.js')).href);
    check('every exchange table with a mobile column has an eraser (a generated list: a new table without one fails)', withMobile.length >= 6 && withMobile.every((t) => ERASED_TABLES.includes(t)), withMobile.filter((t) => !ERASED_TABLES.includes(t)));
  }

  // ================================================================ 11. isolation, leaks, rate limits
  section('11. user isolation, no mobile leak, rate limits');
  {
    const aInv = (await api(s, A, 'GET', '/api/exchange/invitations?box=out')).json.invitations;
    const cOut = (await api(s, C, 'GET', '/api/exchange/invitations?box=out')).json.invitations;
    check('each person lists only their own invitations', aInv.length > 0 && cOut.every((x) => !aInv.some((y) => y.id === x.id)));
    check('a body or query "mobile" never changes whose data is used', (await api(s, C, 'GET', `/api/exchange/profile?mobile=${A.mobile}`)).json.profile.nativeLang === 'en' && (await putProfile(s, C, { mobile: A.mobile, goal: 'study' })).status === 200 && (await api(s, A, 'GET', '/api/exchange/profile')).json.profile.goal === 'travel');
    check('NO exchange answer in this whole run contained a mobile number', leak() === 0, BODIES.filter((t) => /90000\d{5}/.test(t)).slice(0, 2).map((t) => t.slice(0, 120)));
    let last = 0; for (let i = 0; i < 70; i++) last = (await api(s, O, 'GET', '/api/exchange/topic-cards')).status;
    check('topic cards are limited to 60 a minute per account (429 after that)', last === 429, last);
    check('the limit is per account (another person is not limited)', (await api(s, N, 'GET', '/api/exchange/topic-cards')).status === 200);
    let hit = 0; for (let i = 0; i < 40; i++) hit = (await api(s, N, 'POST', '/api/exchange/invitations/1/accept')).status;
    check('accept is limited to 30 a minute per account', hit === 429, hit);
  }
  await stop(s);

  // ================================================================ 12. the case workflow in this process
  section('12. the case workflow (cases.js) with the real community module');
  {
    const dir = tmpDir('xcases');
    Object.assign(process.env, myEnv(db), { DATA_DIR: dir, AUTH_SECRET: 'qa-v19-secret-0123456789abcdef0123456789', EXCHANGE_ON: '1', AGE_GATE: '1', MIN_AGE: '18', NODE_ENV: '' });
    const url = (p) => pathToFileURL(path.join(APP, p)).href;
    const comm = await import(url('server/community.js'));
    const cases = await import(url('server/learning/exchange/cases.js'));
    const repo = await import(url('server/learning/exchange/repo.js'));
    const mod = await import(url('server/modcore.js'));
    const pr = comm.profileOf('9000088801'); const pr2 = comm.profileOf('9000088802');
    const info = (reportId, reason = 'harassment') => ({ reportId, callId: `callCase-${reportId}`, exchange: true, invitationId: 5, reporter: { mobile: '9000088802', uid: pr2.uid }, reported: { mobile: '9000088801', uid: pr.uid }, reason, callSeconds: 321, callAt: Date.now(), counted: true, note: 'He kept asking.\nPlease <check>' });
    const id1 = await cases.openFromReport(info('rep0000001'));
    const c1 = await repo.getCase(id1);
    check('openFromReport opens a case: open, severity 2 (harassment), uids only, evidence with reason, length, day, a cleaned note', c1.status === 'open' && c1.severity === 2 && c1.reportedUid === pr.uid && c1.reporterUid === pr2.uid && c1.evidence.callSeconds === 321 && /^\d{4}-\d{2}-\d{2}$/.test(c1.evidence.callDate) && c1.evidence.note === 'He kept asking. Please check' && !JSON.stringify(c1).includes('9000088'), c1);
    check('the same report again opens nothing (unique report id)', (await cases.openFromReport(info('rep0000001'))) === 0 && num(await q(db, "SELECT COUNT(*) FROM DB.exchange_cases WHERE report_id = 'rep0000001'")) === 1);
    check('a report about a call that is not an exchange call opens nothing', (await cases.openFromReport({ ...info('rep0000002'), exchange: false })) === 0);
    check('an under-age report is severity 3', (await repo.getCase(await cases.openFromReport(info('rep0000003', 'underage')))).severity === 3);
    check('an unknown action is BAD_ACTION and an unknown case NO_CASE', (await cases.applyAction({ caseId: id1, action: 'explode' })).error === 'BAD_ACTION' && (await cases.applyAction({ caseId: 987654, action: 'note' })).error === 'NO_CASE');
    const n1 = await cases.applyAction({ caseId: id1, action: 'note', note: 'looking at it' });
    check('note: the case goes open -> in_review and a note event is written', n1.ok && n1.case.status === 'in_review' && (await repo.caseEvents(id1)).some((e) => e.kind === 'note'), n1);
    const w = await cases.applyAction({ caseId: id1, action: 'warning', note: 'first warning' });
    check('warning: actioned with action warning and a warning event; no suspension', w.ok && w.case.status === 'actioned' && w.case.action === 'warning' && !comm.modSuspended(pr) && (await repo.caseEvents(id1)).some((e) => e.kind === 'warning'), [w.case.status, w.case.action, comm.modSuspended(pr), (await repo.caseEvents(id1)).map((e) => e.kind)]);
    const idB = await cases.openFromReport(info('rep0000004'));
    const strikes0 = pr.strikes || 0;
    const sp = await cases.applyAction({ caseId: idB, action: 'suspend_24h', note: 'twenty four hours' });
    check('suspend_24h goes through modApply: suspended for 24 h with a strike, the case is actioned', sp.ok && comm.modSuspended(pr) && pr.suspendedUntil - Date.now() > 23 * 3600000 && pr.strikes === strikes0 + 1 && sp.case.status === 'actioned' && sp.case.action === 'suspend_24h', [sp.ok, comm.modSuspended(pr), pr.suspendedUntil - Date.now(), pr.strikes, sp.case.status, sp.case.action]);
    check('the review record the old report screen reads is updated too (reviewed[reportId] = actioned)', mod.reviewed.rep0000004?.status === 'actioned');
    const ap = await cases.appeal(pr.uid, { text: 'please check' });
    check('the person appeals the latest suspension case: appealed', ap.ok && ap.caseId === idB && (await repo.getCase(idB)).status === 'appealed', ap);
    const rj = await cases.applyAction({ caseId: idB, action: 'reject_appeal', note: 'we checked' });
    check('reject_appeal: appeal_denied, still suspended', rj.ok && rj.case.status === 'appeal_denied' && comm.modSuspended(pr));
    check('uphold or reject needs an appeal first (NOT_APPEALED)', (await cases.applyAction({ caseId: idB, action: 'uphold_appeal' })).error === 'NOT_APPEALED');
    const idC = await cases.openFromReport(info('rep0000005'));
    const ban = await cases.applyAction({ caseId: idC, action: 'ban' });
    check('ban goes through modApply: banned', ban.ok && pr.banned === true && ban.case.action === 'ban');
    await cases.appeal(pr.uid, { text: 'it was a mistake' });
    const up = await cases.applyAction({ caseId: idC, action: 'uphold_appeal', note: 'agreed' });
    check('uphold_appeal lifts the ban (modApply lift) and the case is appeal_upheld', up.ok && up.case.status === 'appeal_upheld' && pr.banned !== true && !comm.modSuspended(pr), [up.case, pr.banned, pr.suspendedUntil]);
    const idD = await cases.openFromReport(info('rep0000006'));
    const ds = await cases.applyAction({ caseId: idD, action: 'dismiss', note: 'no case' });
    check('dismiss: dismissed, action none, closed', ds.ok && ds.case.status === 'dismissed' && ds.case.action === 'none' && ds.case.closedAt > 0 && mod.reviewed.rep0000006?.status === 'dismissed');
    const evs = await repo.caseEvents(idB);
    check('every step is an event of the case (opened, action, appeal, status) in order', ['opened', 'action', 'appeal', 'status'].every((k, i) => evs[i]?.kind === k), evs.map((e) => e.kind));
    check('the case list can be filtered by status', (await repo.listCases('open')).every((c) => c.status === 'open'));
    await (await import(url('server/db/pool.js'))).closePool();
  }
} catch (e) {
  if (e.message !== '__skip__') check('the test ran without an unexpected error', false, `${e.stack || e}`.split('\n').slice(0, 5).join(' | '));
} finally {
  await stopAll();
  await dropAll();
  summary();
  process.exit(process.exitCode || 0);
}

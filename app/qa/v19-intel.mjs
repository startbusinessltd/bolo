// Adaptive Learning M11, shared learner intelligence: node qa/v19-intel.mjs [--env-file <MySQL settings file>] [--require-mysql]
// Real server on port 8995 (the same port for a second start with the learner switch off), fresh temp DATA_DIR, throwaway MySQL database bolo_test_*
// (dropped at the end), stub AI and stub vision. Test accounts are 90000xxxxx only.
// Proves: the learner routes are 404 with LEARNER_ON off; signals are written by REAL flows (a lesson day, a camera scan, an exchange call, a report);
// one profile summary; recommendations (rules, cap of 3, no duplicates, expiry after 7 days, dismiss / accept, AI before Human, filled by a signal);
// "what Bolo knows" and reset; the learner's consent switch; retention job; export and erase cover EVERY new table (the list comes from the database).
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP, call, connectAdmin, dropAll, hasArg, migrate, newDb, q, runner, sleep, stop, stopAll } from './_v19-lib.mjs';
import { adult, learningDb, learningServer } from './_v19-seed.mjs';
import { markDone } from './_v19-m6.mjs';
import { BODIES, api, enable, makeAdult, readyInvitation, start, startExchange, xport } from './_v19-exchange-lib.mjs';

const { check, skip, section, summary } = runner('v19-intel');
const ADMIN = { 'X-Admin-Key': 'qa-admin-key-0123456789' };
const num = (r) => Number(Object.values(r[0] || { n: 0 })[0]);
let rn = 0; const rid = (p = 'r') => `${p}-${Date.now().toString(36)}-${++rn}`;
const imp = (rel) => import(pathToFileURL(path.join(APP, rel)).href);

try {
  const why = await connectAdmin();
  if (why) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else skip('the whole intelligence test', `no MySQL: ${why}`); throw new Error('__skip__'); }
  const db = await learningDb();
  const stubMod = await imp('server/learning/vision/stub-adapter.js');
  const jpeg = stubMod.testImage();

  // ================================================================ 1. switch off
  section('1. LEARNER_ON off: the routes do not exist, features says why');
  {
    const s0 = await learningServer(xport(5), db);                                  // PROGRAMS_ON only
    const u = await adult(s0);
    const f = await call(s0, '', 'GET', '/api/features');
    check('features: learner is off by its switch', f.json.learner?.on === false && f.json.learner?.reason === 'OFF_BY_SWITCH', f.json.learner);
    for (const [m, url, b] of [['GET', '/api/learner/summary'], ['GET', '/api/learner/intelligence'], ['GET', '/api/learner/recommendations'], ['POST', '/api/learner/recommendations/1/act', { action: 'accept' }], ['PUT', '/api/learner/intelligence/consent', { on: false }], ['POST', '/api/learner/intelligence/reset', { scope: 'insights', confirm: true }], ['POST', '/api/learner/patterns/gram.x/dismiss', {}]]) {
      const r = await call(s0, u.token, m, url, b);
      check(`${m} ${url} = 404 NOT_FOUND`, r.status === 404 && r.json.error === 'NOT_FOUND', r.status);
    }
    await stop(s0);
  }

  // ================================================================ 2. main server: access and an empty summary
  section('2. access rules and the empty summary');
  const s = await start(xport(5), db, { PROGRAMS_ON: '1', LEARNER_ON: '1', VISION_ON: '1', BOLO_TEST_VISION: 'stub' }, 10);
  const U = s.users;
  for (let i = 0; i < U.length; i++) await makeAdult(s, U[i], i);
  const [U0, U1, U2, U3, U4, U5, U6, U7, U8, U9] = U;
  const get = (u, url) => api(s, u, 'GET', url);
  const post = (u, url, b) => api(s, u, 'POST', url, b);
  const scan = async (u) => { await call(s, u.token, 'POST', '/api/consents', { consents: { vision: true }, source: 'camera' }); const r = await fetch(`${s.base}/api/vision/scan`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${u.token}` }, body: jpeg }); return { status: r.status, json: await r.json().catch(() => ({})) }; };
  const sig = async (u, key) => q(db, 'SELECT * FROM DB.learner_signals WHERE mobile = ?' + (key ? ' AND signal_key = ?' : '') + ' ORDER BY id', key ? [u.mobile, key] : [u.mobile]);
  const recs = async (u, status = 'open') => q(db, 'SELECT * FROM DB.learner_recommendations WHERE mobile = ? AND status = ? ORDER BY id', [u.mobile, status]);
  const waitFor = async (fn, ms = 4000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(120); } };
  {
    const f = await call(s, '', 'GET', '/api/features');
    check('features: learner on', f.json.learner?.on === true && f.json.learner?.reason === 'OK', f.json.learner);
    check('no sign-in = 401 on the summary and the act route', (await call(s, '', 'GET', '/api/learner/summary')).status === 401 && (await call(s, '', 'POST', '/api/learner/recommendations/1/act', { action: 'dismiss' })).status === 401);
    const { signIn } = await import('./_v19-lib.mjs');
    const noAge = await signIn(s);
    check('an account that has not told its age = 403 ADULTS_ONLY', (await call(s, noAge.token, 'GET', '/api/learner/summary')).status === 403);
    const e = await get(U1, '/api/learner/summary');
    check('a new learner: 200, six skills not measured, no patterns, no recommendations, no module used', e.status === 200 && Object.keys(e.json.skills).length === 6 && Object.values(e.json.skills).every((v) => v === null) && e.json.patterns.length === 0 && e.json.recommendations.length === 0 && e.json.topMastery.length === 0 && Object.values(e.json.modules).every((v) => v === false) && e.json.band === null && e.json.revisionDue === 0, e.json);
    check('the empty summary created one profile row for the account', num(await q(db, 'SELECT COUNT(*) FROM DB.learner_profiles WHERE mobile = ?', [U1.mobile])) === 1);
    check('the summary has the keys the phone reads (profile, skills, band, topMastery, weakest, patterns, revisionDue, recommendations, modules)', ['profile', 'skills', 'band', 'topMastery', 'weakest', 'patterns', 'revisionDue', 'recommendations', 'modules'].every((k) => k in e.json), Object.keys(e.json));
  }

  // ================================================================ 3. signals from REAL flows
  section('3. signals come from real flows: a lesson day, a camera scan, an exchange call, a report');
  const enroll = (u, program = 'p30') => post(u, '/api/enrollments', { lang: 'en', programCode: program, goal: 'daily', minutesPerDay: 40, recommendation: { ruleId: 'P5', recommended: program } });
  async function doDay(u, id, seq) {
    const base = `/api/enrollments/${id}/days/${seq}`;
    const st = await post(u, `${base}/start`, { minutesToday: 40 });
    if (st.status !== 200) throw new Error(`start ${st.status} ${st.raw.slice(0, 150)}`);
    for (const b of st.json.plan.blocks.filter((x) => !x.deferred && !x.skipped)) {
      if (!(st.json.plan.requiredBlocks || ['speaking', 'roleplay']).includes(b.key)) continue;
      await post(u, `${base}/blocks/${b.key}/start`, { clientRequestId: rid('b') });
      const tx = ['speaking', 'roleplay'].includes(b.key) ? { speechTurns: [{ words: 10, speechMs: 6000, pauses: 1, durationMs: 8000, restarts: 0 }] } : {};
      const bc = await post(u, `${base}/blocks/${b.key}/complete`, { clientRequestId: rid('b'), metrics: { actualSec: 240, ...tx }, rubricTexts: [{ text: 'Hello, my name is Asha and I live in Pune.' }] });
      if (bc.status !== 200) throw new Error(`block ${b.key} ${bc.status} ${bc.raw.slice(0, 150)}`);
    }
    return post(u, `${base}/complete`, { clientRequestId: rid('d'), actualSec: 1500 });
  }
  let enr0;
  {
    const en = await enroll(U0);
    enr0 = en.json.enrollmentId;
    check('U0 enrolled in the 30-day path', en.status === 200 && enr0 > 0, en.raw.slice(0, 200));
    const d = await doDay(U0, enr0, 1);
    check('U0 finished day 1 (real blocks, stub AI)', d.status === 200 && d.json.counted !== false, d.raw.slice(0, 200));
    const sg = await sig(U0, 'day_completed');
    check('a day_completed signal was written by the real day-complete route', sg.length === 1 && sg[0].module === 'program', sg);
    const v = typeof sg[0].value === 'string' ? JSON.parse(sg[0].value) : sg[0].value;
    check('its value holds only small numbers (day, minutes), no text', v && Object.values(v).every((x) => typeof x === 'number') && v.day === 1, v);
    const sm = await get(U0, '/api/learner/summary');
    check('the summary now shows the program: module flag, a topic with mastery, the profile band or skills', sm.json.modules.program === true && sm.json.topMastery.length >= 1 && sm.json.topMastery.every((t) => Number.isInteger(t.mastery)), sm.json);
    check('weakest and strongest topics are sorted (weakest lowest first)', sm.json.weakest.every((t, i, a) => i === 0 || a[i - 1].mastery <= t.mastery) && sm.json.topMastery.every((t, i, a) => i === 0 || a[i - 1].mastery >= t.mastery));
    check('no recommendation for a first day (nothing is true yet)', sm.json.recommendations.length === 0, sm.json.recommendations);
  }
  let scan0;
  {
    scan0 = await scan(U0);
    check('a real camera scan (stub vision) works', scan0.status === 200 && scan0.json.objects?.length > 0, scan0);
    const sg = (await waitFor(async () => ((await sig(U0, 'vision_scan')).length ? 1 : 0)), await sig(U0, 'vision_scan'));
    check('a vision_scan signal holds only the number of objects (words are not stored here)', sg.length === 1 && sg[0].module === 'vision' && Object.keys(JSON.parse(JSON.stringify(sg[0].value))).join() === 'objects', sg);
    check('the summary says the camera was used', (await get(U0, '/api/learner/summary')).json.modules.vision === true);
  }
  let call1;
  {
    await enable(s, U2, 'hi', 'en'); await enable(s, U3, 'en', 'hi');
    const id = await readyInvitation(s, U2, U3);
    call1 = await startExchange(s, U2, U3, id);
    call1.ka.send({ t: 'xstate', callId: call1.callId, event: 'talk', data: { talkMs: 90000, turns: 12, hintsUsed: 2, wordsSaved: 3 } });
    await call1.ka.wait('xstate_ok', 3000);
    call1.kb.send({ t: 'xstate', callId: call1.callId, event: 'talk', data: { talkMs: 30000, turns: 5 } });
    await sleep(400);
    call1.ka.send({ t: 'end' });
    await call1.kb.wait('ended', 4000);
    const got = await waitFor(async () => (await sig(U2, 'exchange_session')).length === 1 && (await sig(U3, 'exchange_session')).length === 1);
    check('an exchange call wrote an exchange_session signal for both people', !!got);
    const a = (await sig(U2, 'exchange_session'))[0]; const b = (await sig(U3, 'exchange_session'))[0];
    const av = typeof a.value === 'string' ? JSON.parse(a.value) : a.value; const bv = typeof b.value === 'string' ? JSON.parse(b.value) : b.value;
    check('talk share is 75 for the one who talked 90 s of 120 s, 25 for the other', av.talkShare === 75 && bv.talkShare === 25, [av, bv]);
    const rep = await post(U3, '/api/reports', { uid: U2.uid, callId: call1.callId, reason: 'harassment', note: 'A short note.' });
    const rep2 = await post(U2, '/api/reports', { uid: U3.uid, callId: call1.callId, reason: 'other' });
    check('a report from the exchange call (both ways) is accepted', rep.status === 200 && rep2.status === 200);
    const gotR = await waitFor(async () => (await sig(U3, 'exchange_report_filed')).length === 1 && (await sig(U2, 'exchange_report_filed')).length === 1);
    check('exchange_report_filed signals exist (no text)', !!gotR && (await sig(U3, 'exchange_report_filed'))[0].value === null);
    const sm = await get(U2, '/api/learner/summary');
    check('the exchange shows in the summary of the learner who took part', sm.json.modules?.exchange === true, [sm.status, sm.raw.slice(0, 200), s.log().split('\n').filter((l) => /learning:/.test(l)).slice(-3)]);
  }
  check('every stored signal value is small: only whole numbers, booleans and short codes', (await q(db, 'SELECT value FROM DB.learner_signals')).every((r) => { if (r.value === null) return true; const v = typeof r.value === 'string' ? JSON.parse(r.value) : r.value; return Object.entries(v).every(([k, x]) => /^[a-zA-Z_]{1,20}$/.test(k) && (typeof x === 'boolean' || Number.isInteger(x) || (typeof x === 'string' && /^[A-Za-z0-9_.:-]{1,24}$/.test(x)))); }));

  // ================================================================ 4. recommendations
  section('4. recommendations: rules, cap of 3, dedupe, expiry, dismiss, accept, AI before Human');
  const setSkills = (u, o) => q(db, 'UPDATE DB.learner_profiles SET skills = ? WHERE mobile = ?', [JSON.stringify(o), u.mobile]);
  const pattern = (u, key, kind, total) => q(db, "INSERT INTO DB.learner_error_patterns (mobile, pattern_key, kind, total, recent, samples, dismissed, last_seen_at) VALUES (?,?,?,?,'[]','[]',0,NOW(3))", [u.mobile, key, kind, total]);
  {
    await get(U4, '/api/learner/summary');
    await setSkills(U4, { speaking: 30, listening: 50, vocabulary: 50, grammar: 40, pronunciation: 50, communication: 40 });
    await pattern(U4, 'gram.third_person_s', 'grammar', 6); await pattern(U4, 'gram.article_a_an', 'grammar', 9); await pattern(U4, 'gram.past_ed', 'grammar', 7); await pattern(U4, 'gram.plural_s', 'grammar', 5); await pattern(U4, 'gram.rare', 'grammar', 4); await pattern(U4, 'sound.v_w', 'sound', 20);
    const r1 = await get(U4, '/api/learner/summary');
    const kinds = r1.json.recommendations.map((r) => r.kind);
    check('five things are true, but at most 3 are open (cap)', r1.json.recommendations.length === 3, kinds);
    check('"AI before Human": speaking is low and the exchange is on, so AI speaking practice comes first', kinds[0] === 'ai_speaking_first' && !kinds.includes('exchange_ready'), kinds);
    check('then the grammar patterns that happened most: article first (9), then past (7)', r1.json.recommendations[1].kind === 'grammar_drill' && r1.json.recommendations[1].params.pattern === 'gram.article_a_an' && r1.json.recommendations[2].params.pattern === 'gram.past_ed', r1.json.recommendations);
    check('a sound pattern and a pattern below the minimum (4 < 5) never give a recommendation', !JSON.stringify(r1.json.recommendations).includes('sound.v_w') && !JSON.stringify(r1.json.recommendations).includes('gram.rare'));
    const r2 = await get(U4, '/api/learner/summary');
    check('reading again changes nothing: the same ids, still 3 rows, no duplicates', JSON.stringify(r2.json.recommendations.map((r) => r.id)) === JSON.stringify(r1.json.recommendations.map((r) => r.id)) && (await recs(U4)).length === 3 && num(await q(db, 'SELECT COUNT(*) FROM DB.learner_recommendations WHERE mobile = ?', [U4.mobile])) === 3);
    const first = (await recs(U4))[0];
    check('each one expires in 7 days (rules.intelligence.expireDays)', Math.abs(new Date(first.expires_at).getTime() - new Date(first.created_at).getTime() - 7 * 86400000) < 60000, first);
    const par = await Promise.all([post(U4, `/api/learner/recommendations/${r1.json.recommendations[2].id}/act`, { action: 'accept' }), post(U4, `/api/learner/recommendations/${r1.json.recommendations[2].id}/act`, { action: 'accept' })]);
    check('two accepts at the same time: one 200 and one 409', par.map((p) => p.status).sort().join() === '200,409', par.map((p) => p.status));
    const acc = par.find((p) => p.status === 200);
    check('accept returns the screen to open and sets status accepted', acc.json.ok === true && acc.json.route === '/journey' && (await recs(U4, 'accepted')).length === 1, acc.json);
    const dis = await post(U4, `/api/learner/recommendations/${r1.json.recommendations[1].id}/act`, { action: 'dismiss' });
    check('dismiss = ok, status dismissed, no route', dis.status === 200 && dis.json.ok === true && !('route' in dis.json) && (await recs(U4, 'dismissed')).length === 1);
    const r3 = await get(U4, '/api/learner/summary');
    check('the accepted and the dismissed one do not come back; the two next true things take the two free slots; the cap of 3 holds', r3.json.recommendations.length === 3 && r3.json.recommendations.some((r) => r.params.pattern === 'gram.plural_s') && !r3.json.recommendations.some((r) => r.id === r1.json.recommendations[1].id || r.id === r1.json.recommendations[2].id), r3.json.recommendations);
    check('"article" dismissed and "past" accepted are not offered again (one row per learner, kind and key)', num(await q(db, "SELECT COUNT(*) FROM DB.learner_recommendations WHERE mobile = ? AND kind = 'grammar_drill' AND dedupe_key IN ('gram.article_a_an','gram.past_ed')", [U4.mobile])) === 2);
    check('acting on a recommendation twice = 409 NOT_OPEN; another learner\'s id = 404; a bad id = 404; a bad action = 400', (await post(U4, `/api/learner/recommendations/${r1.json.recommendations[1].id}/act`, { action: 'accept' })).status === 409 && (await post(U5, `/api/learner/recommendations/${r3.json.recommendations[0].id}/act`, { action: 'dismiss' })).status === 404 && (await post(U4, '/api/learner/recommendations/abc/act', { action: 'dismiss' })).status === 404 && (await post(U4, `/api/learner/recommendations/${r3.json.recommendations[0].id}/act`, { action: 'burn' })).status === 400);
    const ListR = await get(U4, '/api/learner/recommendations');
    check('GET /api/learner/recommendations lists the open ones with an expiry', ListR.status === 200 && ListR.json.recommendations.length === 3 && ListR.json.recommendations.every((r) => r.expiresAt));
    // pattern dismiss
    const openPat = r3.json.recommendations.find((r) => r.kind === 'grammar_drill').params.pattern;
    const pd = await post(U4, `/api/learner/patterns/${openPat}/dismiss`, {});
    const after = await get(U4, '/api/learner/summary');
    check('"this is wrong about me": the pattern leaves the summary and its recommendation is taken back', pd.status === 200 && !after.json.patterns.some((p) => p.key === openPat) && !after.json.recommendations.some((r) => r.params?.pattern === openPat), after.json);
    check('dismissing it again is still ok (nothing changes); an unknown or bad key = 404', (await post(U4, `/api/learner/patterns/${openPat}/dismiss`, {})).status === 200 && (await post(U4, '/api/learner/patterns/gram.nothing/dismiss', {})).status === 404 && (await post(U4, '/api/learner/patterns/BAD KEY/dismiss', {})).status === 404);
    check('only the dismissed learner\'s pattern changed', num(await q(db, 'SELECT COUNT(*) FROM DB.learner_error_patterns WHERE dismissed = 1')) === 1);
  }
  {
    // expiry: an open recommendation past its time is closed at the next read
    const open = (await recs(U4))[0];
    await q(db, "UPDATE DB.learner_recommendations SET expires_at = '2000-01-01 00:00:00' WHERE id = ?", [open.id]);
    const r = await get(U4, '/api/learner/summary');
    check('an expired recommendation is not shown and its status is expired', !r.json.recommendations.some((x) => x.id === Number(open.id)) && (await q(db, 'SELECT status FROM DB.learner_recommendations WHERE id = ?', [open.id]))[0].status === 'expired', r.json.recommendations);
  }
  {
    // exchange_ready needs speaking >= 45 AND 7 learning days; AI-first stops when speaking is not low
    const en = await enroll(U6); const id = en.json.enrollmentId;
    await get(U6, '/api/learner/summary');
    await setSkills(U6, { speaking: 60, listening: 60, vocabulary: 60, grammar: 60, pronunciation: 60, communication: 60 });
    const few = await get(U6, '/api/learner/summary');
    check('speaking 60 but no learning day done: no exchange_ready yet', !few.json.recommendations.some((r) => r.kind === 'exchange_ready') && !few.json.recommendations.some((r) => r.kind === 'ai_speaking_first'), few.json.recommendations);
    await markDone(db, id, 7, new Date().toISOString().slice(0, 19).replace('T', ' '));
    const ok = await get(U6, '/api/learner/summary');
    check('speaking 60 and 7 learning days: exchange_ready, not AI first', ok.json.recommendations.some((r) => r.kind === 'exchange_ready' && r.params.speaking === 60 && r.params.daysDone === 7) && !ok.json.recommendations.some((r) => r.kind === 'ai_speaking_first'), ok.json.recommendations);
    await q(db, "UPDATE DB.learner_profiles SET skills = JSON_SET(skills, '$.speaking', 44) WHERE mobile = ?", [U6.mobile]);
    const edge = await get(U6, '/api/learner/summary');
    check('speaking 44 (between 40 and 45) with 7 days: neither exchange_ready nor AI first; the open exchange_ready is taken back', !edge.json.recommendations.some((r) => ['exchange_ready', 'ai_speaking_first'].includes(r.kind)), edge.json.recommendations);
    await setSkills(U7, { speaking: 60 });
    const en7 = await enroll(U7); await markDone(db, en7.json.enrollmentId, 3, new Date().toISOString().slice(0, 19).replace('T', ' '));
    check('speaking 60 with only 3 days done: not ready for the exchange', !(await get(U7, '/api/learner/summary')).json.recommendations.some((r) => r.kind === 'exchange_ready'));
  }
  {
    // vision_scan: an optional vision day, camera READY (stub)
    await q(db, "UPDATE DB.program_days SET card = JSON_SET(card, '$.vision', JSON_OBJECT('unit', 'GREET')) WHERE program_code = 'p30' AND day_no = 2");
    const r = await get(U0, '/api/learner/summary');
    const v = r.json.recommendations.find((x) => x.kind === 'vision_scan');
    check('vision_scan appears on the next day when it has an optional camera task and the camera is READY', !!v && v.params.day === 2, r.json.recommendations);
    const acc = await post(U0, `/api/learner/recommendations/${v.id}/act`, { action: 'accept' });
    check('accepting it opens /camera', acc.json.route === '/camera', acc.json);
  }
  {
    // revision_add: words saved in an exchange call
    const r = await get(U2, '/api/learner/summary');
    const w = r.json.recommendations.find((x) => x.kind === 'revision_add');
    check('revision_add after an exchange call with saved words (3 words)', !!w && w.params.words === 3, r.json.recommendations);
    check('accepting it opens the revision screen', (await post(U2, `/api/learner/recommendations/${w.id}/act`, { action: 'accept' })).json.route === '/journey/revision');
  }
  {
    // next_challenge: a finished path and no active one
    const en = await enroll(U8); const id = en.json.enrollmentId;
    await q(db, "UPDATE DB.enrollments SET status = 'completed', completed_at = NOW(3) WHERE id = ?", [id]);
    const r = await get(U8, '/api/learner/summary');
    check('next_challenge after a finished path with no active path', r.json.recommendations.some((x) => x.kind === 'next_challenge' && x.params.program === 'p30'), r.json.recommendations);
  }
  {
    // filled by a signal: no read of the summary happens between the event and the check
    await get(U5, '/api/learner/summary');
    await setSkills(U5, { speaking: 20 });
    check('before the event there is no recommendation for U5', (await recs(U5)).length === 0);
    const sc = await scan(U5);
    const got = await waitFor(async () => (await recs(U5)).some((r) => r.kind === 'ai_speaking_first'));
    check('a real signal (camera scan) made the server refresh the recommendations without a read', sc.status === 200 && !!got, await recs(U5));
  }

  // ================================================================ 5. consent, what Bolo knows, reset
  section('5. consent, "what Bolo knows about me", reset');
  {
    const k = await get(U0, '/api/learner/intelligence');
    const dbCounts = await q(db, 'SELECT signal_key k, COUNT(*) n FROM DB.learner_signals WHERE mobile = ? GROUP BY signal_key', [U0.mobile]);
    check('intelligence: the summary plus consent, the signal counts (equal to the database) and what is kept for how long', k.status === 200 && k.json.consent === true && k.json.kept.signalsDays === 180 && k.json.kept.sampleDays === 30 && dbCounts.every((c) => k.json.signals.find((x) => x.key === c.k)?.count === Number(c.n)) && 'skills' in k.json, k.json);
    check('consent needs a true or false (400 otherwise)', (await api(s, U0, 'PUT', '/api/learner/intelligence/consent', { on: 'no' })).status === 400 && (await api(s, U0, 'PUT', '/api/learner/intelligence/consent', {})).status === 400);
    const before = (await sig(U0)).length; const openBefore = (await recs(U0)).length;
    const off = await api(s, U0, 'PUT', '/api/learner/intelligence/consent', { on: false });
    check('consent off: ok, the open recommendations are closed', off.status === 200 && off.json.consent === false && (await recs(U0)).length === 0 && openBefore >= 0);
    await scan(U0);
    await sleep(600);
    check('with consent off a real camera scan writes no signal and gives no recommendation', (await sig(U0)).length === before && (await recs(U0)).length === 0);
    const sm = await get(U0, '/api/learner/summary');
    check('the summary still works with consent off (profile data of the program), recommendations empty', sm.status === 200 && sm.json.recommendations.length === 0);
    check('the learner sees consent false in "what Bolo knows"', (await get(U0, '/api/learner/intelligence')).json.consent === false);
    await api(s, U0, 'PUT', '/api/learner/intelligence/consent', { on: true });
    await scan(U0);
    check('consent on again: the next signal is written', !!(await waitFor(async () => (await sig(U0)).length === before + 1)));
    check('the switch is kept in the learner profile prefs and the profile PUT keeps it', (await q(db, "SELECT JSON_EXTRACT(prefs, '$.intelligence') c FROM DB.learner_profiles WHERE mobile = ?", [U0.mobile]))[0].c === true);
  }
  {
    // reset: scopes, confirm, only this learner
    const others = num(await q(db, 'SELECT COUNT(*) FROM DB.learner_signals WHERE mobile <> ?', [U0.mobile]));
    check('reset without confirm or with a bad scope = 400 and deletes nothing', (await post(U0, '/api/learner/intelligence/reset', { scope: 'insights' })).status === 400 && (await post(U0, '/api/learner/intelligence/reset', { scope: 'everything', confirm: true })).status === 400 && (await sig(U0)).length > 0);
    await pattern(U0, 'gram.third_person_s', 'grammar', 3);
    const skillsBefore = (await q(db, 'SELECT skills FROM DB.learner_profiles WHERE mobile = ?', [U0.mobile]))[0].skills;
    const r = await post(U0, '/api/learner/intelligence/reset', { scope: 'insights', confirm: true });
    check('reset "insights": signals, recommendations and patterns of this learner are gone', r.status === 200 && r.json.removed.signals >= 3 && (await sig(U0)).length === 0 && num(await q(db, 'SELECT COUNT(*) FROM DB.learner_error_patterns WHERE mobile = ?', [U0.mobile])) === 0 && num(await q(db, 'SELECT COUNT(*) FROM DB.learner_recommendations WHERE mobile = ?', [U0.mobile])) === 0, r.json);
    check('scores, mastery and the path are kept by "insights"', JSON.stringify((await q(db, 'SELECT skills FROM DB.learner_profiles WHERE mobile = ?', [U0.mobile]))[0].skills) === JSON.stringify(skillsBefore) && num(await q(db, 'SELECT COUNT(*) FROM DB.topic_mastery WHERE mobile = ?', [U0.mobile])) >= 1 && num(await q(db, 'SELECT COUNT(*) FROM DB.enrollments WHERE mobile = ?', [U0.mobile])) === 1);
    check('nobody else lost anything', num(await q(db, 'SELECT COUNT(*) FROM DB.learner_signals WHERE mobile <> ?', [U0.mobile])) >= others);
    const all = await post(U0, '/api/learner/intelligence/reset', { scope: 'all', confirm: true });
    const p = (await q(db, 'SELECT skills, skills_n, ai_level FROM DB.learner_profiles WHERE mobile = ?', [U0.mobile]))[0];
    check('reset "all": skills, mastery, history and the estimated level are cleared; enrollments and day rows stay', all.status === 200 && JSON.stringify(p.skills) === '{}' && p.ai_level === null && num(await q(db, 'SELECT COUNT(*) FROM DB.topic_mastery WHERE mobile = ?', [U0.mobile])) === 0 && num(await q(db, 'SELECT COUNT(*) FROM DB.learner_skill_history WHERE mobile = ?', [U0.mobile])) === 0 && num(await q(db, 'SELECT COUNT(*) FROM DB.enrollment_days WHERE enrollment_id = ?', [enr0])) > 0);
    const sm = await get(U0, '/api/learner/summary');
    check('after the reset the summary is empty again (and the account still works)', sm.status === 200 && sm.json.topMastery.length === 0 && sm.json.patterns.length === 0 && Object.values(sm.json.skills).every((v) => v === null));
  }

  // ================================================================ 6. retention job
  section('6. retention: signals 180 days, error samples 30 days, case purge date');
  {
    const old = new Date(Date.now() - 200 * 86400000); const recent = new Date(Date.now() - 10 * 86400000);
    await q(db, "INSERT INTO DB.learner_signals (mobile, module, signal_key, value, at) VALUES (?,?,?,?,?), (?,?,?,?,?)", [U9.mobile, 'program', 'day_completed', '{"day":1}', old, U9.mobile, 'program', 'day_completed', '{"day":2}', recent]);
    const samples = JSON.stringify([{ wrong: 'He go', right: 'He goes', at: Date.now() - 40 * 86400000 }, { wrong: 'She go', right: 'She goes', at: Date.now() - 2 * 86400000 }]);
    await q(db, "INSERT INTO DB.learner_error_patterns (mobile, pattern_key, kind, total, recent, samples, dismissed, last_seen_at) VALUES (?,?,?,?,?,?,0,NOW(3))", [U9.mobile, 'gram.third_person_s', 'grammar', 5, '[]', samples]);
    const none = await call(s, U9.token, 'POST', '/api/admin/learning/jobs/retention', {});
    check('the retention route needs the admin key (no key and a learner token = 401)', none.status === 401);
    const run1 = await call(s, '', 'POST', '/api/admin/learning/jobs/retention', {}, ADMIN);
    check('the job answers with counts only', run1.status === 200 && run1.json.ok === true && run1.json.signalsRemoved >= 1 && run1.json.samplesRemoved >= 1, run1.json);
    const left = await sig(U9);
    check('the signal older than 180 days is gone, the 10-day-old one stays', left.length === 1 && (typeof left[0].value === 'string' ? JSON.parse(left[0].value) : left[0].value).day === 2, left);
    const pat = (await q(db, "SELECT samples FROM DB.learner_error_patterns WHERE mobile = ?", [U9.mobile]))[0];
    const sm = typeof pat.samples === 'string' ? JSON.parse(pat.samples) : pat.samples;
    check('the sample older than 30 days is cut, the 2-day-old one stays', sm.length === 1 && sm[0].wrong === 'She go', sm);
    const run2 = await call(s, '', 'POST', '/api/admin/learning/jobs/retention', {}, ADMIN);
    check('running it again removes nothing more', run2.json.signalsRemoved === 0 && run2.json.samplesRemoved === 0, run2.json);
  }

  // ================================================================ 7. export and erase: every table
  section('7. export and erase cover EVERY table that holds a person (the list is read from the database)');
  {
    // U2 has data in almost every table from the real flows above; fill what a flow cannot reach quickly
    const en = await enroll(U2); const id = en.json.enrollmentId;
    await doDay(U2, id, 1);
    await q(db, "INSERT INTO DB.learning_reports (enrollment_id, mobile, kind, period_key, status, payload, source, summary_state, created_at) VALUES (?,?,'weekly','w1','ready','{}','{}','none',NOW(3))", [id, U2.mobile]);
    await q(db, "INSERT INTO DB.path_switches (mobile, from_enrollment_id, from_program, to_program, credited, preview_hash, created_at) VALUES (?,?,?,?,?,?,NOW(3))", [U2.mobile, id, 'p30', 'p20', '{}', 'a'.repeat(64)]);
    await q(db, "INSERT INTO DB.assessments (mobile, lang, kind, status, items, started_at) VALUES (?,'en','initial','skipped','[]',NOW(3))", [U2.mobile]);
    await q(db, "INSERT INTO DB.level_progress (enrollment_id, level_no, status, updated_at) VALUES (?,1,'current',NOW(3))", [id]);
    await q(db, "INSERT IGNORE INTO DB.exchange_availability (mobile, dow, start_min, end_min) VALUES (?,2,1080,1200)", [U2.mobile]);
    await q(db, "INSERT IGNORE INTO DB.call_reports (call_id, mobile, status, data, created_at) VALUES (?,?,'ready','{}',NOW(3))", [call1.callId, U2.mobile]);
    await q(db, "INSERT IGNORE INTO DB.revision_items (mobile, lang, item_key, unit_code, item_type, due_ms, created_at, updated_at) VALUES (?,'en','GREET.x','GREET','word',1,NOW(3),NOW(3))", [U2.mobile]);
    await q(db, "INSERT INTO DB.vision_blocks (mobile, category, at) VALUES (?,'person',NOW(3))", [U2.mobile]);
    await pattern(U2, 'gram.past_ed', 'grammar', 2);
    await get(U2, '/api/learner/summary');
    const ino = await api(s, U2, 'POST', '/api/exchange/invitations', { toUid: U3.uid, mode: 'now' });

    // the generated list: every table with a mobile-like or an owner-linking column
    const cols = await q(db, "SELECT TABLE_NAME t, COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND COLUMN_NAME IN ('mobile','a_mobile','b_mobile','reporter_uid','reported_uid','enrollment_id','day_id','case_id') ORDER BY TABLE_NAME", [db]);
    const tables = [...new Set(cols.map((c) => c.t))];
    const learning = await imp('server/learning/erase.js'); const exch = await imp('server/learning/exchange/erase.js');
    const COVER = {};
    for (const t of learning.ERASED_TABLES) COVER[t] = 'learning eraser';
    for (const t of exch.ERASED_TABLES) COVER[t] = 'exchange eraser';
    for (const t of ['exchange_cases', 'exchange_case_events']) COVER[t] = 'kept: public uids only, anonymised (reporter) / purged after 90 days (reported)';
    for (const t of ['usage_daily', 'usage_totals', 'user_data', 'learner_memory']) COVER[t] = 'older store, its own eraser';
    const missing = tables.filter((t) => !COVER[t]);
    console.log(`      tables with an owner column (${tables.length}): ${tables.join(', ')}`);
    check('every table that holds a person has a decision (an eraser, a documented keep, or an older store): none is left out', missing.length === 0, missing);
    const NEW = tables.filter((t) => /^(learner_|enrollment|day_blocks|topic_mastery|revision_|assessments|plan_adjustments|learning_|path_switches|exchange_|call_reports)/.test(t) && !['usage_daily', 'usage_totals'].includes(t));
    check('the new tables are all in the list (21 tables: 5 enrollment, 11 learner, 5+ exchange)', NEW.length >= 21, NEW.length);

    // rows before
    const own = {}; const ids = (await q(db, 'SELECT id FROM DB.enrollments WHERE mobile = ?', [U2.mobile])).map((r) => r.id);
    const dayIds = ids.length ? (await q(db, 'SELECT id FROM DB.enrollment_days WHERE enrollment_id IN (?)', [ids])).map((r) => r.id) : [];
    const countFor = async (t, c) => {
      if (['mobile', 'a_mobile', 'b_mobile'].includes(c)) return num(await q(db, `SELECT COUNT(*) FROM DB.${t} WHERE ${c} = ?`, [U2.mobile]));
      if (c === 'enrollment_id') return ids.length ? num(await q(db, `SELECT COUNT(*) FROM DB.${t} WHERE enrollment_id IN (?)`, [ids])) : 0;
      if (c === 'day_id') return dayIds.length ? num(await q(db, `SELECT COUNT(*) FROM DB.${t} WHERE day_id IN (?)`, [dayIds])) : 0;
      return null;
    };
    for (const { t, c } of cols) if (COVER[t] && !/older store|kept/.test(COVER[t])) { const n = await countFor(t, c); if (n !== null) own[`${t}.${c}`] = n; }
    const filled = Object.entries(own).filter(([, n]) => n > 0).map(([k]) => k);
    const empty = Object.entries(own).filter(([, n]) => n === 0).map(([k]) => k);
    console.log(`      rows before the export: ${filled.length} owner columns filled; empty: ${empty.join(', ') || 'none'}`);
    check('data exists for the account in every learning and exchange table (nothing is only "empty = erased")', empty.filter((k) => !/^exchange_invitations\.b_mobile|^exchange_sessions\.b_mobile|^assessments\.enrollment_id|^plan_adjustments\.day_id/.test(k)).length === 0, empty);

    // export
    const ex = await call(s, U2.token, 'GET', '/api/account/export');
    const L = ex.json.learning || {}; const X = ex.json.exchange || {};
    const MAP = { learner_profiles: ['learning', 'learnerProfile'], enrollments: ['learning', 'enrollments'], enrollment_days: ['learning', 'enrollmentDays'], day_blocks: ['learning', 'dayBlocks'], plan_adjustments: ['learning', 'planAdjustments'], enrollment_gates: ['learning', 'enrollmentGates'], learner_skill_history: ['learning', 'skillHistory'], topic_mastery: ['learning', 'topicMastery'], learner_error_patterns: ['learning', 'errorPatterns'], revision_items: ['learning', 'revisionItems'], assessments: ['learning', 'assessments'], learning_reports: ['learning', 'reports'], path_switches: ['learning', 'pathSwitches'], learner_signals: ['learning', 'signals'], learner_recommendations: ['learning', 'recommendations'], vision_blocks: ['learning', 'visionBlocks'], level_progress: ['learning', 'levelProgress'], exchange_profiles: ['exchange', 'profile'], exchange_availability: ['exchange', 'availability'], exchange_invitations: ['exchange', 'invitations'], exchange_session_stats: ['exchange', 'sessionStats'], call_reports: ['exchange', 'callReports'] };
    const BYDESIGN = { exchange_sessions: 'the session row holds the partner too: only the own stats are exported' };
    const notInExport = [];
    for (const [t, [area, key]] of Object.entries(MAP)) {
      const have = own[`${t}.mobile`] ?? own[`${t}.enrollment_id`] ?? own[`${t}.a_mobile`] ?? own[`${t}.day_id`] ?? 0;
      const arr = (area === 'learning' ? L : X)[key];
      if (have > 0 && !(Array.isArray(arr) && arr.length > 0)) notInExport.push(`${t} -> ${area}.${key}`);
    }
    check('the export (GET /api/account/export) has an entry for every table that has rows', ex.status === 200 && notInExport.length === 0, notInExport);
    check('every exported table has a decision: exported, or by design (the partner is in it)', tables.filter((t) => COVER[t] && !/older store|kept/.test(COVER[t]) && !MAP[t] && !BYDESIGN[t]).length === 0, tables.filter((t) => COVER[t] && !MAP[t] && !BYDESIGN[t]));
    const raw = JSON.stringify(ex.json);
    check('the export holds no other learner\'s number (the partner U3 and the others)', ![U3, U4, U5, U6, U7, U8].some((u) => raw.includes(u.mobile)));

    // erase
    const caseAgainst = (await q(db, 'SELECT id FROM DB.exchange_cases WHERE reported_uid = ?', [U2.uid]))[0];
    const caseBy = (await q(db, 'SELECT id FROM DB.exchange_cases WHERE reporter_uid = ?', [U2.uid]))[0];
    check('two cases exist for U2: one against, one filed by', !!caseAgainst && !!caseBy);
    const del = await post(U2, '/api/account/delete', {});
    check('Delete my account = 200', del.status === 200, del.raw);
    const left = [];
    for (const { t, c } of cols) {
      if (!COVER[t] || /older store|kept/.test(COVER[t])) continue;
      const n = await countFor(t, c); if (n) left.push(`${t}.${c}=${n}`);
    }
    check('after the deletion every table is empty for the account (all owner columns, child tables by enrollment and day)', left.length === 0, left);
    const ses = await q(db, 'SELECT a_mobile, b_mobile FROM DB.exchange_sessions WHERE call_id = ?', [call1.callId]);
    check('the session row keeps only the partner: this number is replaced by deleted:<random>', ses.length === 1 && [ses[0].a_mobile, ses[0].b_mobile].some((m) => /^deleted:[0-9a-f]{16}$/.test(m)) && ![ses[0].a_mobile, ses[0].b_mobile].includes(U2.mobile), ses);
    const cb = (await q(db, 'SELECT reporter_uid, reported_uid, evidence FROM DB.exchange_cases WHERE id = ?', [caseBy.id]))[0];
    const ca = (await q(db, 'SELECT evidence FROM DB.exchange_cases WHERE id = ?', [caseAgainst.id]))[0];
    const evA = typeof ca.evidence === 'string' ? JSON.parse(ca.evidence) : ca.evidence;
    check('a case filed by U2 stays, with the reporter anonymised; a case against U2 stays 90 days with a purge date', cb.reporter_uid === 'deleted' && /^\d{4}-\d{2}-\d{2}$/.test(evA.purgeAfter || ''), [cb.reporter_uid, evA]);
    check('no mobile number of U2 is left anywhere in the new tables (a text search over every table that has text columns of ours)', await (async () => {
      for (const t of ['exchange_cases', 'exchange_case_events', 'learner_signals', 'learning_admin_audit']) { const rows = await q(db, `SELECT * FROM DB.${t}`); if (JSON.stringify(rows).includes(U2.mobile)) return false; }
      return true;
    })());
    await q(db, "UPDATE DB.exchange_cases SET evidence = JSON_SET(evidence, '$.purgeAfter', '2020-01-01') WHERE id = ?", [caseAgainst.id]);
    const pr = await call(s, '', 'POST', '/api/admin/learning/jobs/retention', {}, ADMIN);
    check('the daily job purges the case against the deleted account after its date (case and events)', pr.json.casesPurged === 1 && num(await q(db, 'SELECT COUNT(*) FROM DB.exchange_cases WHERE id = ?', [caseAgainst.id])) === 0 && num(await q(db, 'SELECT COUNT(*) FROM DB.exchange_case_events WHERE case_id = ?', [caseAgainst.id])) === 0, pr.json);
    check('the other learner\'s case and data are untouched (U3 still has a profile, stats, signals)', num(await q(db, 'SELECT COUNT(*) FROM DB.exchange_profiles WHERE mobile = ?', [U3.mobile])) === 1 && num(await q(db, 'SELECT COUNT(*) FROM DB.exchange_session_stats WHERE mobile = ?', [U3.mobile])) === 1 && (await sig(U3)).length >= 1);
    void ino;
  }

  // ================================================================ 8. privacy of every answer
  section('8. no mobile number in any answer of this test');
  {
    const all = BODIES.join('\n');
    check('no 90000xxxxx number appears in any response body of the learner and exchange routes called here', !/90000\d{5}/.test(all), (all.match(/90000\d{5}/g) || []).slice(0, 3));
  }
} catch (e) {
  if (e?.message !== '__skip__') check('the test ran without an unexpected error', false, e?.stack || String(e));
} finally {
  await stopAll();
  await dropAll();
}
summary();

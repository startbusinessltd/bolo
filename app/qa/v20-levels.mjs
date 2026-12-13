// Level plans, server side (docs/prd/level-progression.md section 7): node qa/v20-levels.mjs [--env-file <MySQL settings file>] [--require-mysql]
// Real server on 8920-8929, fresh temp DATA_DIR, a throwaway MySQL database bolo_test_*, the stub AI, a local fake speech-to-text (8925).
// Covers: LEVELS_ON=0 unchanged; new learner; locked access by API (day, block, checkpoint); lessons alone do not unlock; speaking without speech
// does not count; speech receipt; checkpoint fail, revision, retry, pass; duplicate submits; second device; backfill; plan switch; last level;
// pass mark override; export and account deletion.
import http from 'node:http';
import { call, connectAdmin, dropAll, hasArg, q, runner, signIn, stop, stopAll } from './_v19-lib.mjs';
import { adult, learningDb, learningServer } from './_v19-seed.mjs';
import { answerAll, loadBank, markDone } from './_v19-m6.mjs';

const T = runner('v20-levels');
const { check, section, summary } = T;
const D1 = '2026-12-13T06:00:00Z';
const YEST = new Date(Date.parse(D1) - 86400000);
const SPOKEN = 'I go to the market every morning with my mother';
const SPEECH = { words: 10, speechMs: 6000, pauses: 1, durationMs: 9000 };
let n = 0; const rid = (p = 'r') => `${p}-${Date.now().toString(36)}-${String(++n).padStart(4, '0')}`;

const why = await connectAdmin();
if (why) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else console.log(`MySQL not reachable, test skipped: ${why}`); summary(); process.exit(process.exitCode || 0); }

// a local stand-in for speech-to-text: always hears the same sentence
let sttBroken = false;
const stt = http.createServer((req, res) => { req.resume(); req.on('end', () => { if (sttBroken) { res.statusCode = 500; return res.end('{}'); } res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ text: SPOKEN })); }); });
await new Promise((r) => stt.listen(8925, '127.0.0.1', r));

try {
  const db = await learningDb();
  const BASE = {
    BOLO_TEST_NOW: D1, DAILY_LESSON: '100000', FREE_DAILY_LESSON: '100000', DAILY_STT: '1000', FREE_DAILY_STT: '1000',
    AI_STT_PROVIDERS: 'fake', AI_PROVIDER_FAKE_BASE_URL: 'http://127.0.0.1:8925', AI_PROVIDER_FAKE_STT_MODEL: 'fake-stt', AI_PROVIDER_FAKE_KEY_ENV: '',
  };
  let port = 8920; let s = null; let dataDir; let mode = { LEVELS_ON: '0' };
  const restart = async (extra = mode) => {
    mode = extra;
    if (s) await stop(s);
    port = port === 8920 ? 8921 : 8920;
    s = await learningServer(port, db, { ...BASE, ...extra, ...(dataDir ? { DATA_DIR: dataDir } : {}) });
    dataDir = s.dir;
  };
  await restart({ LEVELS_ON: '0' });
  const post = (u, url, b) => call(s, u.token, 'POST', url, b);
  const get = (u, url) => call(s, u.token, 'GET', url);
  const enroll = async (u, programCode) => (await post(u, '/api/enrollments', { lang: 'en', programCode, goal: 'daily', minutesPerDay: 60, recommendation: { ruleId: 'P5', recommended: programCode } })).json.enrollmentId;
  const bank = loadBank();
  const dayRow = async (id, dayNo) => (await q(db, "SELECT * FROM DB.enrollment_days WHERE enrollment_id = ? AND day_no = ? AND kind = 'program'", [id, dayNo]))[0];
  const rowsOf = (id) => q(db, 'SELECT * FROM DB.level_progress WHERE enrollment_id = ? ORDER BY level_no', [id]);
  const dayUrl = (id, seq) => `/api/enrollments/${id}/days/${seq}`;
  const view = async (u, id, qs = '') => (await get(u, `/api/enrollments/${id}/levels${qs}`));
  const lv = async (u, id, k) => (await view(u, id)).json.levels?.[k - 1];
  const sttReceipt = async (u) => {
    const fd = new FormData(); fd.append('audio', new Blob([new Uint8Array(2000)], { type: 'audio/webm' }), 'a.webm'); fd.append('lang', 'en');
    const r = await fetch(`${s.base}/api/stt`, { method: 'POST', headers: { Authorization: `Bearer ${u.token}` }, body: fd });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };

  const startDay = (u, id, seq) => post(u, `${dayUrl(id, seq)}/start`, { minutesToday: 60 });
  const startBlock = (u, id, seq, key) => post(u, `${dayUrl(id, seq)}/blocks/${key}/start`, { clientRequestId: rid('b') });
  const complete = (u, id, seq, key, metrics = {}) => post(u, `${dayUrl(id, seq)}/blocks/${key}/complete`, { clientRequestId: rid('c'), metrics: { actualSec: 120, ...metrics } });
  const turn = (u, id, seq, key, extra = { speech: SPEECH }, text = SPOKEN) => post(u, `${dayUrl(id, seq)}/blocks/${key}/tutor/turn`, { clientRequestId: rid('t'), turn: { text, ...extra }, history: [] });
  const bodyFor = (x) => {
    if (x.kind === 'order_words') return { order: x.tokens.map((_, i) => i) };
    if (x.kind === 'match_pairs') return { matched: { correct: x.pairs.length, total: x.pairs.length } };
    if (['say_it', 'read_aloud'].includes(x.kind)) return { pron: { score: 80 } };
    return { choice: 0 };
  };
  const exercisesOf = (content) => [...(content.exercises || []), ...(content.scripts || []).flatMap((c) => c.questions)];
  /** Opens a lesson block and answers it (limit = how many of the exercises). Returns { st, done, total }. */
  const lesson = async (u, id, seq, key, limit = 1000) => {
    const st = await startBlock(u, id, seq, key);
    if (st.status !== 200) return { st };
    const ex = exercisesOf(st.json.content);
    for (const x of ex.slice(0, limit)) { const r = await post(u, `${dayUrl(id, seq)}/blocks/${key}/answer`, { exerciseId: x.id, ...bodyFor(x) }); if (r.status !== 200) check(`answer ${key} ${x.kind}`, false, r.json); }
    const done = await complete(u, id, seq, key);
    return { st, done, total: ex.length };
  };
  /** Opens a speaking block, speaks until the server says enough, completes. */
  const speak = async (u, id, seq, key) => {
    const st = await startBlock(u, id, seq, key);
    if (st.status !== 200) return { st };
    let last = null; let k = 0;
    do { last = await turn(u, id, seq, key); k++; } while (last.status === 200 && !last.json.blockDone && k < 16);
    const done = await complete(u, id, seq, key);
    return { st, last, done, turns: k };
  };
  /** Every required block of one day. */
  const wholeDay = async (u, id, dayNo) => {
    const d = await dayRow(id, dayNo);
    const st = await startDay(u, id, d.seq);
    if (st.status !== 200) { check(`day ${dayNo} starts`, false, st.json); return; }
    for (const b of st.json.blocks) {
      if (['vocab', 'listening', 'grammar'].includes(b.key)) await lesson(u, id, d.seq, b.key);
      if (['speaking', 'roleplay'].includes(b.key)) await speak(u, id, d.seq, b.key);
    }
  };
  const cpStart = (u, id, k) => post(u, `/api/enrollments/${id}/levels/${k}/checkpoint/start`, { clientRequestId: rid('cp') });
  const cpSubmit = (u, id, k, aid) => post(u, `/api/enrollments/${id}/levels/${k}/checkpoint/submit`, { assessmentId: aid, clientRequestId: rid('cps') });
  const checkpoint = async (u, id, k, how) => {
    const st = await cpStart(u, id, k);
    if (st.status !== 200) return { st };
    await answerAll(s, u, st.json.assessmentId, st.json.items[0], bank, how, how === 'right' ? `${SPOKEN} [[score:95]]` : null);
    return { st, sub: await cpSubmit(u, id, k, st.json.assessmentId) };
  };

  // ================================================================ 0. switch off
  section('0. LEVELS_ON off: as before');
  const O = await adult(s); const o = await enroll(O, 'p20');
  const off = await view(O, o);
  check('GET levels answers 404', off.status === 404 && off.json.error === 'NOT_FOUND', off.json);
  check('checkpoint start answers 404', (await cpStart(O, o, 1)).status === 404);
  check('speech-to-text gives text and no receipt', await sttReceipt(O).then((r) => r.status === 200 && r.json.text === SPOKEN && !('receipt' in r.json)));
  const o6 = await dayRow(o, 6);
  const rd = await get(O, dayUrl(o, o6.seq));
  check('a later day can be read (no level lock)', rd.status === 200 && rd.json.card && rd.json.locked === null, rd.json.error);
  const tomorrow = await startDay(O, o, (await dayRow(o, 2)).seq);
  check('the date rule still holds (day 2 today = NOT_TODAYS_DAY)', tomorrow.status === 409 && tomorrow.json.error === 'NOT_TODAYS_DAY', tomorrow.json);
  check('milestones start as before (NOT_YET)', (await post(O, `/api/enrollments/${o}/milestones/cp1/start`, {})).json.error === 'NOT_YET');
  check('no level row is written', (await rowsOf(o)).length === 0);
  // the credited-days bug of the final (fixed with the switch off too)
  const F = await adult(s); const f = await enroll(F, 'p45');
  await markDone(db, f, 30, YEST);
  await q(db, "UPDATE DB.enrollment_days SET state = 'credited' WHERE enrollment_id = ? AND day_no BETWEEN 31 AND 44", [f]);
  await q(db, "UPDATE DB.enrollment_gates SET status = 'passed', attempts = 1 WHERE enrollment_id = ? AND gate_key <> 'final'", [f]);
  await q(db, "UPDATE DB.enrollment_days SET planned_on = '2026-12-12' WHERE enrollment_id = ? AND day_no = 45", [f]);
  const fin = await post(F, `/api/enrollments/${f}/milestones/final/start`, {});
  check('p45 final: credited days count (30 done + 14 credited opens it)', fin.status === 200 && fin.json.kind === 'final', fin.json);

  // half-done learners made before the switch is turned on
  const H = await adult(s); const h = await enroll(H, 'p30'); await markDone(db, h, 7, YEST);
  const G = await adult(s); const g = await enroll(G, 'p30'); await markDone(db, g, 5, YEST);
  await q(db, "UPDATE DB.enrollment_gates SET status = 'below', attempts = 1, day_no = 5 WHERE enrollment_id = ? AND gate_key = 'cp1'", [g]);
  const C = await adult(s); const c = await enroll(C, 'p30');
  await q(db, "UPDATE DB.enrollment_days SET state = 'credited' WHERE enrollment_id = ? AND day_no <= 5", [c]);

  // ================================================================ 1. new learner
  await restart({ LEVELS_ON: '1' });
  section('1. new learner');
  const A = await adult(s); const a = await enroll(A, 'p20');
  const v1 = await view(A, a);
  check('4 levels, level 1 current, the rest locked, pass mark 70', v1.status === 200 && v1.json.program === 'p20' && v1.json.current === 1 && v1.json.passPct === 70 && v1.json.levels.map((l) => l.status).join() === 'current,locked,locked,locked', v1.json);
  const L1 = v1.json.levels[0];
  check('titles, five days, nothing done, checkpoint locked, next = first block of day 1', L1.title === 'Foundation' && L1.key === 'foundation' && L1.days.length === 5 && L1.progress.done === 0 && L1.progress.total === 26 && L1.pending.lessons === 15 && L1.pending.speaking === 10 && L1.pending.checkpoint === true && L1.checkpoint.status === 'locked' && v1.json.next.type === 'block' && v1.json.next.seq === 1 && v1.json.next.block === 'vocab', [L1.progress, L1.pending, v1.json.next]);
  check('Hindi titles with uiLang=hi', (await view(A, a, '?uiLang=hi')).json.levels[0].title === 'बुनियाद');
  await view(A, a);
  check('reading again writes nothing more (4 rows)', (await rowsOf(a)).length === 4);
  check('milestones are not offered: 409 LEVELS_ACTIVE', (await post(A, `/api/enrollments/${a}/milestones/cp1/start`, {})).json.error === 'LEVELS_ACTIVE');
  const rm = await get(A, `/api/enrollments/${a}/roadmap`);
  check('the roadmap has no gates and is not behind', rm.status === 200 && rm.json.gates.length === 0 && rm.json.enrollment.behind === 0, rm.json.gates);

  // ================================================================ 2. locked access
  section('2. locked access by API');
  const d6 = await dayRow(a, 6); const u6 = dayUrl(a, d6.seq);
  const tries = [
    ['GET day', await get(A, u6)], ['GET why', await get(A, `${u6}/why`)], ['start', await startDay(A, a, d6.seq)], ['tier', await post(A, `${u6}/tier`, { tier: 'core' })],
    ['block start', await startBlock(A, a, d6.seq, 'vocab')], ['answer', await post(A, `${u6}/blocks/vocab/answer`, { exerciseId: 'x', choice: 0 })],
    ['tutor turn', await turn(A, a, d6.seq, 'speaking')], ['block complete', await complete(A, a, d6.seq, 'vocab')], ['day complete', await post(A, `${u6}/complete`, { clientRequestId: rid('d') })],
  ];
  for (const [name, r] of tries) check(`locked level: ${name} = 403 LEVEL_LOCKED level 2, no content`, r.status === 403 && r.json.error === 'LEVEL_LOCKED' && r.json.level === 2 && !/"card"|"content"|"plan"/.test(r.raw), r.json);
  check('the locked day stayed untouched', (await dayRow(a, 6)).state === 'planned');
  const l2 = await cpStart(A, a, 2);
  check('checkpoint of a locked level = 403 LEVEL_LOCKED', l2.status === 403 && l2.json.error === 'LEVEL_LOCKED', l2.json);
  const l1 = await cpStart(A, a, 1);
  check('checkpoint before the requirements = 409 REQUIREMENTS_PENDING with what is pending', l1.status === 409 && l1.json.error === 'REQUIREMENTS_PENDING' && l1.json.pending.lessons === 15 && l1.json.pending.speaking === 10, l1.json);
  check('unknown level = 404', (await cpStart(A, a, 9)).status === 404);
  const Z = await adult(s);
  check("another learner's enrollment: levels and checkpoint 404", (await view(Z, a)).status === 404 && (await cpStart(Z, a, 1)).status === 404);
  check('no sign-in: 401', (await call(s, '', 'GET', `/api/enrollments/${a}/levels`)).status === 401);
  const noAge = await signIn(s);
  check('not marked adult: 403 ADULTS_ONLY', (await view(noAge, a)).json.error === 'ADULTS_ONLY');

  // ================================================================ 3. lessons alone, speaking without speech, receipt
  section('3. lessons alone do not unlock; speaking needs real speech');
  const d1 = await dayRow(a, 1);
  const s1 = await startDay(A, a, d1.seq);
  check('day 1 starts', s1.status === 200, s1.json);
  const half = await lesson(A, a, d1.seq, 'vocab', 1);
  check('a block completed with only one answer does not count', half.done.status === 200 && half.total > 1 && (await lv(A, a, 1)).days[0].lessonsDone === false, [half.total, half.done?.json]);
  for (const k of ['vocab', 'listening', 'grammar']) await lesson(A, a, d1.seq, k);
  let L = await lv(A, a, 1);
  check('opened again and fully answered: lessons of day 1 done', L.days[0].lessonsDone === true && L.days[0].speakingDone === false && L.pending.lessons === 12 && L.pending.speaking === 10, [L.days[0], L.pending]);
  const s2 = await startDay(A, a, (await dayRow(a, 2)).seq);
  check('day 2 starts on the same date (no one-day-per-date lock)', s2.status === 200, s2.json);
  // typed only, plus numbers from the phone at complete
  await startBlock(A, a, d1.seq, 'speaking');
  let t = await turn(A, a, d1.seq, 'speaking', {});
  check('a typed turn is answered and not counted', t.status === 200 && t.json.spoken.counted === 0 && t.json.spoken.needed >= 1 && t.json.blockDone === false, t.json);
  t = await turn(A, a, d1.seq, 'speaking', { speech: { words: 2, speechMs: 800, pauses: 0, durationMs: 1000 } }, 'yes sir');
  check('a turn under 5 words / 1.5 s is not counted', t.json.spoken?.counted === 0, t.json);
  await complete(A, a, d1.seq, 'speaking', { speechTurns: [SPEECH, SPEECH, SPEECH, SPEECH, SPEECH, SPEECH, SPEECH, SPEECH] });
  await startBlock(A, a, d1.seq, 'roleplay'); await complete(A, a, d1.seq, 'roleplay', { speechTurns: [SPEECH, SPEECH, SPEECH, SPEECH, SPEECH, SPEECH, SPEECH, SPEECH] });
  const dc = await post(A, `${dayUrl(a, d1.seq)}/complete`, { clientRequestId: rid('d'), actualSec: 600 });
  L = await lv(A, a, 1);
  check('the day completes as before, but speaking without speech does not count', dc.status === 200 && dc.json.milestoneDue === null && L.days[0].speakingDone === false && L.pending.speaking === 10, [dc.json.error, L.pending]);
  // on the finished day the pending speaking blocks can be done again
  const rec = await sttReceipt(A);
  check('speech-to-text gives a signed receipt', rec.status === 200 && typeof rec.json.receipt === 'string', rec.json);
  const re = await startBlock(A, a, d1.seq, 'speaking');
  check('a pending speaking block opens again on a finished day', re.status === 200, re.json);
  await turn(A, a, d1.seq, 'speaking', { speech: SPEECH, receipt: rec.json.receipt });
  L = await lv(A, a, 1);
  check('a turn with a valid receipt is verified', L.unverifiedSpeech === 0, L.unverifiedSpeech);
  await turn(A, a, d1.seq, 'speaking', { speech: SPEECH, receipt: rec.json.receipt });
  await turn(A, a, d1.seq, 'speaking', { speech: SPEECH, receipt: rec.json.receipt }, `${SPOKEN} and my father`);
  await turn(A, a, d1.seq, 'speaking', { speech: SPEECH, receipt: '123.abc' });
  L = await lv(A, a, 1);
  check('a used receipt, a changed text and a false receipt are accepted and marked not verified', L.unverifiedSpeech === 3, L.unverifiedSpeech);
  let k = 0; let last;
  do { last = await turn(A, a, d1.seq, 'speaking'); k++; } while (last.status === 200 && !last.json.blockDone && k < 14);
  await complete(A, a, d1.seq, 'speaking');
  await restart();
  await speak(A, a, d1.seq, 'roleplay');
  L = await lv(A, a, 1);
  check('with enough real spoken turns day 1 is complete', L.days[0].lessonsDone && L.days[0].speakingDone && L.progress.done === 5, [L.days[0], L.progress]);
  const again = await startBlock(A, a, d1.seq, 'listening');
  check('a block that already counts is not opened again', again.status === 409 && again.json.error === 'BLOCK_NOT_OPEN', again.json);

  // ================================================================ 4. checkpoint: fail, revision, retry, pass
  section('4. level checkpoint: fail, revision, retry, pass');
  for (let day = 2; day <= 5; day++) { await restart(); await wholeDay(A, a, day); }
  await restart();
  const v4 = await view(A, a);
  L = v4.json.levels[0];
  check('all five days done: checkpoint ready, level 2 still locked', L.checkpoint.status === 'ready' && L.pending.lessons === 0 && L.pending.speaking === 0 && v4.json.next.type === 'checkpoint' && v4.json.levels[1].status === 'locked', [L.pending, v4.json.next]);
  const cp = await cpStart(A, a, 1);
  check('the checkpoint starts like a milestone check (first item, no answers)', cp.status === 200 && cp.json.kind === 'checkpoint' && cp.json.items.length === 1 && cp.json.passPct === 70 && !/"answer"/.test(cp.raw), cp.json);
  check('starting again resumes it', (await cpStart(A, a, 1)).json.assessmentId === cp.json.assessmentId);
  const early = await cpSubmit(A, a, 1, cp.json.assessmentId);
  check('submit with nothing answered is refused', early.status === 400, early.json);
  await post(A, `/api/assessments/${cp.json.assessmentId}/answer`, { code: cp.json.items[0].code, choice: bank.get(cp.json.items[0].code).answer });
  const part = await cpSubmit(A, a, 1, cp.json.assessmentId);
  check('one right answer is not a pass: 409 CHECKPOINT_INCOMPLETE', part.status === 409 && part.json.error === 'CHECKPOINT_INCOMPLETE', part.json);
  const other = await post(A, `/api/assessments/${cp.json.assessmentId}/submit`, { clientRequestId: rid('x') });
  check('the general assessment door refuses it too', other.status === 409 && other.json.error === 'CHECKPOINT_INCOMPLETE', other.json);
  const cur = (await q(db, 'SELECT items FROM DB.assessments WHERE id = ?', [cp.json.assessmentId]))[0];
  const items = typeof cur.items === 'string' ? JSON.parse(cur.items) : cur.items;
  const nextItem = items.find((x) => !x.answered);
  await answerAll(s, A, cp.json.assessmentId, { code: nextItem.code }, bank, 'wrong', `${SPOKEN} [[score:0]]`);
  const f1 = await cpSubmit(A, a, 1, cp.json.assessmentId);
  check('fail: passed false with score, weak list, revision items, next = revision', f1.status === 200 && f1.json.passed === false && f1.json.score < 70 && f1.json.weak.length > 0 && f1.json.revision.items.length > 0 && f1.json.revision.complete === false && f1.json.next.type === 'revision', f1.json);
  const f1b = await cpSubmit(A, a, 1, cp.json.assessmentId);
  let row = (await rowsOf(a))[0];
  check('the same submit again: same answer, one attempt counted', f1b.status === 200 && f1b.json.passed === false && row.attempts === 1 && row.status === 'current', [row.attempts, f1b.json.error]);
  check('a fail does not open level 2', (await startDay(A, a, d6.seq)).json.error === 'LEVEL_LOCKED');
  L = await lv(A, a, 1);
  check('level shows revision, attempts and best', L.checkpoint.status === 'revision' && L.checkpoint.attempts === 1 && L.checkpoint.best === f1.json.score, L.checkpoint);
  const rp = await cpStart(A, a, 1);
  check('retry before the revision = 409 REVISION_PENDING', rp.status === 409 && rp.json.error === 'REVISION_PENDING', rp.json);
  const talk = L.revision.talk;
  const open = await startBlock(A, a, talk.seq, talk.block);
  check('the talk block opens again during the revision', open.status === 200, open.json);
  check('...and the level keeps its finished requirement', (await lv(A, a, 1)).pending.speaking === 0);
  await turn(A, a, talk.seq, talk.block);
  L = await lv(A, a, 1);
  check('one tutor talk done, items still open: still pending', L.revision.talkDone === true && L.revision.complete === false && L.checkpoint.status === 'revision', L.revision);
  for (const it of L.revision.items) { const r = await post(A, `/api/enrollments/${a}/revision/review`, { itemKey: it.itemKey, grade: 3 }); if (r.status !== 200) check('revision review', false, r.json); }
  L = await lv(A, a, 1);
  check('all items recalled and the talk done: the retry is open', L.revision.complete === true && L.checkpoint.status === 'ready', L.revision);
  const p1 = await checkpoint(A, a, 1, 'right');
  check('pass: passed true, level 2 current, next = a block of day 6', p1.sub?.status === 200 && p1.sub.json.passed === true && p1.sub.json.score >= 70 && p1.sub.json.next.level === 2 && p1.sub.json.next.seq === d6.seq, p1.sub?.json || p1.st.json);
  const p1b = await cpSubmit(A, a, 1, p1.st.json.assessmentId);
  row = (await rowsOf(a))[0];
  check('duplicate pass submit: still 2 attempts, passed once', p1b.json.passed === true && row.attempts === 2 && row.status === 'passed' && row.source === 'earned', [row.attempts, row.status]);
  check('a passed checkpoint is not started again', (await cpStart(A, a, 1)).json.error === 'ALREADY_DONE');
  check('day 6 opens', (await startDay(A, a, d6.seq)).status === 200);

  // ================================================================ 5. another device
  section('5. sign out and in, second device');
  await restart();
  const second = await signIn(s, A.mobile);
  const sv = await view(second, a);
  check('the second sign-in sees the same place', sv.status === 200 && sv.json.current === 2 && sv.json.levels[0].status === 'passed' && sv.json.levels[0].checkpoint.status === 'passed', sv.json.current);

  // ================================================================ 6. backfill
  section('6. backfill of half-done enrollments');
  const hv = (await view(H, h)).json;
  check('p30 with 7 days done: level 1 passed/migrated without score, level 2 current with days 6-7 kept', hv.levels[0].status === 'passed' && hv.levels[0].source === 'migrated' && hv.levels[0].checkpoint.best === null && hv.current === 2 && hv.levels[1].days[0].lessonsDone && hv.levels[1].days[1].speakingDone && !hv.levels[1].days[2].lessonsDone, hv.levels.slice(0, 2).map((l) => [l.status, l.source, l.progress]));
  check('a failed milestone check inside the level keeps it current', (await view(G, g)).json.levels[0].status === 'current');
  const cv = (await view(C, c)).json;
  check('credit alone never passes a level: current, lessons done, checkpoint ready', cv.levels[0].status === 'current' && cv.levels[0].pending.lessons === 0 && cv.levels[0].checkpoint.status === 'ready', cv.levels[0].checkpoint);
  await view(H, h);
  check('idempotent: 6 rows', (await rowsOf(h)).length === 6);

  // mandatory parts cannot be bypassed: every choice right, nothing spoken (credited days open the checkpoint)
  const silent = async (u) => {
    const id = await enroll(u, 'p30');
    await q(db, "UPDATE DB.enrollment_days SET state = 'credited' WHERE enrollment_id = ? AND day_no <= 5", [id]);
    await view(u, id);
    const st = await cpStart(u, id, 1);
    let item = st.json.items?.[0]; let k = 0;
    while (item && k++ < 60) {
      const b = bank.get(item.code); const body = { code: item.code };
      if (['listen_mcq', 'vocab_mcq', 'grammar_gap'].includes(b.kind)) body.choice = b.answer;
      else if (b.kind !== 'read_aloud' && k % 2) body.speech = { words: 9, speechMs: 0, pauses: 0, durationMs: 0, text: SPOKEN };   // typed; the others are skipped
      item = (await post(u, `/api/assessments/${st.json.assessmentId}/answer`, body)).json.next;
    }
    return cpSubmit(u, id, 1, st.json.assessmentId);
  };
  const quiet = await silent(await adult(s));
  check('all choices right but nothing spoken: speaking and pronunciation are 0, not passed', quiet.status === 200 && quiet.json.scores.speaking === 0 && quiet.json.scores.pronunciation === 0 && quiet.json.passed === false && quiet.json.score < 70, quiet.json);
  const D = await adult(s); sttBroken = true;
  const down = await sttReceipt(D);
  const excused = await silent(D); sttBroken = false;
  check('speech service failed (server saw it): speaking and pronunciation are not measured, not zero', down.status === 502 && excused.status === 200 && excused.json.scores.speaking === null && excused.json.scores.pronunciation === null, [down.status, excused.json]);

  // ================================================================ 7. missed days, last level, pass mark
  section('7. missed days, the last level is the final test, pass mark setting');
  await q(db, "UPDATE DB.enrollment_days SET state = 'missed' WHERE enrollment_id = ? AND day_no = 7", [a]);
  await q(db, "UPDATE DB.enrollment_days SET planned_on = '2026-12-01' WHERE enrollment_id = ? AND day_no > 6", [a]);
  check('days behind: nothing is marked missed, no catch-up asked', (await startDay(A, a, (await dayRow(a, 8)).seq)).status === 200 && (await get(A, '/api/enrollments/current?lang=en')).json.catchupRequired === false);
  check('a day set aside earlier can be taken again', (await startDay(A, a, (await dayRow(a, 7)).seq)).status === 200);
  await q(db, "UPDATE DB.enrollment_days SET state = 'credited' WHERE enrollment_id = ? AND day_no > 5", [a]);
  await q(db, 'DELETE FROM DB.day_blocks WHERE day_id IN (SELECT id FROM DB.enrollment_days WHERE enrollment_id = ? AND day_no > 5)', [a]);
  for (const k2 of [2, 3]) { await restart(); const r = await checkpoint(A, a, k2, 'right'); check(`level ${k2} passes`, r.sub?.json.passed === true, r.sub?.json || r.st.json); }
  await restart({ LEVELS_ON: '1', LEVEL_PASS_PCT: '40', LEVEL_PASS_PCT_P20: '100' });
  const pv = (await view(A, a)).json;
  check('LEVEL_PASS_PCT_P20 wins over LEVEL_PASS_PCT', pv.passPct === 100, pv.passPct);
  const pf = await checkpoint(A, a, 4, 'half');
  check('the last level uses the final test; below the mark it stays active', pf.st.json.kind === 'final' && pf.sub.json.passed === false && pf.sub.json.passPct === 100 && (await q(db, 'SELECT status FROM DB.enrollments WHERE id = ?', [a]))[0].status === 'active', pf.sub?.json || pf.st.json);
  await restart({ LEVELS_ON: '1', LEVEL_PASS_PCT: 'abc' });
  check('a bad value falls back to 70', (await view(A, a)).json.passPct === 70);
  // the revision: items recalled; all days are credited, so there is no block to talk in
  L = await lv(A, a, 4);
  for (const it of L.revision.items) await post(A, `/api/enrollments/${a}/revision/review`, { itemKey: it.itemKey, grade: 4 });
  const pf2 = await checkpoint(A, a, 4, 'right');
  const en = (await q(db, 'SELECT status FROM DB.enrollments WHERE id = ?', [a]))[0];
  check('pass of the last level completes the plan', pf2.sub?.json.passed === true && pf2.sub.json.finalResult === 'target_reached' && pf2.sub.json.next.type === 'done' && en.status === 'completed', pf2.sub?.json || pf2.st.json);
  const report = await get(A, `/api/enrollments/${a}/report`);
  check('the final report exists', report.status === 200 && report.json.result === 'target_reached', report.json);

  // ================================================================ 8. plan switch
  section('8. plan switch keeps progress apart');
  const hp = await post(H, `/api/enrollments/${h}/switch/preview`, { toProgram: 'p20' });
  const sw = await post(H, `/api/enrollments/${h}/switch/confirm`, { toProgram: 'p20', previewHash: hp.json.previewHash });
  const nid = sw.json.newEnrollmentId;
  const nv = nid ? (await view(H, nid)).json : null;
  check('the new plan has its own levels, level 1 not passed by switching', !!nv && nv.levels[0].status === 'current' && (await rowsOf(h))[0].status === 'passed' && (await rowsOf(nid)).length === 4, sw.json);

  // ================================================================ 9. export and delete
  section('9. export and account deletion cover level_progress');
  const ex = await get(H, '/api/account/export');
  check('the export holds the level rows', ex.status === 200 && ex.raw.includes('levelProgress') && ex.raw.includes('migrated'));
  const del = await post(H, '/api/account/delete', {});
  check('deleting the account removes them', del.status === 200 && (await rowsOf(h)).length === 0 && (await rowsOf(nid)).length === 0, del.json);

  await restart({ LEVELS_ON: '0' });
  check('switched off again: routes 404, rows kept', (await view(A, a)).status === 404 && (await rowsOf(a)).length === 4);
  check('no server error was logged', !/request failed|SERVER_ERROR|after-submit step failed/.test(s.log()), s.log().slice(-600));
} catch (e) {
  check('the test ran to the end', false, String(e?.stack || e));
} finally {
  await stopAll(); await dropAll(); stt.close();
}
summary();

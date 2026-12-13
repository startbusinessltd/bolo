// Adaptive Learning M6 milestones test: node qa/v19-milestones.mjs [--env-file <MySQL settings file>] [--require-mysql] [--skip-real]
// Real server on 8994-8995, fresh temp DATA_DIR, throwaway MySQL databases bolo_test_*, the stub AI. Covers 7.7, 7.9, 7.10, 8.5:
// checkpoints and gates (soft p20 / p30, hard p45 with STAGE_LOCKED and the repair row), R10 revision plan and retest, help offer after 3 misses,
// FINAL_NOT_READY, the final report (honest wording, built from stored rows), path switching without losing progress, completed-path lookup,
// user isolation and validation. (The whole p20, p30 and p45 paths on the REAL seeded content are walked in qa/v19-paths.mjs.)
import { call, connectAdmin, dropAll, hasArg, portOf, q, runner, stop, stopAll } from './_v19-lib.mjs';
import { adult, learningDb, learningServer } from './_v19-seed.mjs';
import { answerAll, loadBank, markDone, ymd } from './_v19-m6.mjs';
import { bannedText } from '../server/learning/programs/report.js';

const T = runner('v19-milestones');
const { check, section, summary } = T;
const D1 = '2026-12-11T06:00:00Z';
const TODAY = '2026-12-11';
let n = 0; const rid = (p = 'r') => `${p}-${Date.now().toString(36)}-${++n}`;
let portFlip = 0;
const js = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

const why = await connectAdmin();
if (why) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else console.log(`MySQL not reachable, test skipped: ${why}`); summary(); process.exit(process.exitCode || 0); }

try {
  const db = await learningDb();
  let s = await learningServer(portOf('milestones', 0), db, { BOLO_TEST_NOW: D1 });
  const dataDir = s.dir;
  const moveTo = async (iso) => { await stop(s); portFlip = 1 - portFlip; s = await learningServer(portOf('milestones', portFlip), db, { BOLO_TEST_NOW: iso, DATA_DIR: dataDir }); };
  const post = (u, url, b) => call(s, u.token, 'POST', url, b);
  const get = (u, url) => call(s, u.token, 'GET', url);
  const enroll = async (u, programCode) => (await post(u, '/api/enrollments', { lang: 'en', programCode, goal: 'daily', minutesPerDay: 40, recommendation: { ruleId: 'P5', recommended: programCode } })).json.enrollmentId;
  const bank = loadBank();
  const ms = (id, key, tail) => `/api/enrollments/${id}/milestones/${key}/${tail}`;
  const gateOf = async (id, key) => (await q(db, 'SELECT * FROM DB.enrollment_gates WHERE enrollment_id = ? AND gate_key = ?', [id, key]))[0];
  const rows = (id) => q(db, 'SELECT seq, day_no, kind, day_type, state, planned_on, note_key FROM DB.enrollment_days WHERE enrollment_id = ? ORDER BY seq', [id]);
  const enr = async (id) => (await q(db, 'SELECT * FROM DB.enrollments WHERE id = ?', [id]))[0];
  const YEST = new Date(Date.parse(D1) - 86400000);
  /** Starts a milestone, answers everything (mode), submits. Returns { st, sub, run }. */
  const attempt = async (u, id, key, mode, speech = null) => {
    const st = await post(u, ms(id, key, 'start'), {});
    if (st.status !== 200) return { st };
    const run = await answerAll(s, u, st.json.assessmentId, st.json.items[0], bank, mode, speech);
    const sub = await post(u, ms(id, key, 'submit'), { assessmentId: st.json.assessmentId, clientRequestId: rid('s') });
    return { st, sub, run };
  };

  // ================================================================ 1. soft gate (p20)
  section('1. soft gate, p20: start rules, pass, below target, R10 plan, retest, accepted');
  const A = await adult(s); const a = await enroll(A, 'p20');
  check('before the milestone day is done: 409 NOT_YET', (await post(A, ms(a, 'cp1', 'start'), {})).json.error === 'NOT_YET');
  await markDone(db, a, 5, YEST);
  const st1 = await post(A, ms(a, 'cp1', 'start'), {});
  check('after day 5: the checkpoint starts as an assessment of kind checkpoint, first item only, no answers served, with the gate', st1.status === 200 && st1.json.kind === 'checkpoint' && st1.json.items.length === 1 && st1.json.gate.status === 'pending' && !/"answer"|"difficulty"/.test(st1.raw), st1.json);
  const row1 = (await q(db, 'SELECT kind, milestone_key, enrollment_id, attempt_no, targets FROM DB.assessments WHERE id = ?', [st1.json.assessmentId]))[0];
  const tg1 = js(row1.targets);
  check('the assessment row is tied to the enrollment and the milestone; the program thresholds are copied (speaking 60, listening 60)', row1.milestone_key === 'cp1' && row1.enrollment_id === a && row1.attempt_no === 1 && tg1.milestone.required.speaking === 60 && tg1.milestone.required.listening === 60, tg1);
  check('starting again resumes the same assessment', (await post(A, ms(a, 'cp1', 'start'), {})).json.assessmentId === st1.json.assessmentId);
  const run1 = await answerAll(s, A, st1.json.assessmentId, st1.json.items[0], bank, 'right');
  check('18 items are served one at a time (5 listening, 5 vocabulary, 4 grammar, 2 read aloud, 2 speak)', run1.log.length === 18, run1.log.length);
  const sub1 = await post(A, ms(a, 'cp1', 'submit'), { assessmentId: st1.json.assessmentId, clientRequestId: 'cp1-submit-0001' });
  check('all right: scored, passed true, gate passed with 1 attempt', sub1.status === 200 && sub1.json.status === 'scored' && sub1.json.passed === true && sub1.json.gate.status === 'passed' && sub1.json.gate.attempts === 1, sub1.json);
  const sub1b = await post(A, ms(a, 'cp1', 'submit'), { assessmentId: st1.json.assessmentId, clientRequestId: 'cp1-submit-0001' });
  check('the same submit again gives the same gate and counts nothing twice', sub1b.json.gate?.status === 'passed' && sub1b.json.gate?.attempts === 1 && (await gateOf(a, 'cp1')).attempts === 1, sub1b.json);
  const g1 = await gateOf(a, 'cp1');
  check('the gate row: passed, best scores kept, last assessment linked', g1.status === 'passed' && g1.last_assessment_id === st1.json.assessmentId && JSON.stringify(g1.best).includes('listening'), g1);
  check('a skill history row exists with source checkpoint', Number((await q(db, "SELECT COUNT(*) n FROM DB.learner_skill_history WHERE mobile = ? AND source = 'checkpoint'", [A.mobile]))[0].n) === 1);
  check('a passed gate: starting it again = 409 ALREADY_DONE', (await post(A, ms(a, 'cp1', 'start'), {})).json.error === 'ALREADY_DONE');

  await markDone(db, a, 10, YEST);
  const f1 = await attempt(A, a, 'cp2', 'wrong');
  check('listening all wrong: scored, passed false, gate below (soft), the word "fail" is never shown', f1.sub.status === 200 && f1.sub.json.passed === false && f1.sub.json.gate.status === 'below' && !/fail/i.test(f1.sub.raw), f1.sub.json);
  check('R10: a revision plan of at most 3 units and the patterns, a retest due within 48 hours', Array.isArray(f1.sub.json.revisionPlan?.units) && f1.sub.json.revisionPlan.units.length <= 3 && Array.isArray(f1.sub.json.revisionPlan.patterns) && Date.parse(f1.sub.json.retestDueBy) - Date.parse(D1) === 48 * 3600000, f1.sub.json);
  const d11 = (await rows(a)).find((r) => r.day_no === 11);
  const l11 = await post(A, `/api/enrollments/${a}/days/${d11.seq}/start`, { minutesToday: 40 });
  check('the soft gate does NOT lock the next days', l11.json.error !== 'STAGE_LOCKED', l11.json);
  const early = await post(A, ms(a, 'cp2', 'start'), {});
  check('a retest right away = 409 RETEST_LATER with the time it opens', early.status === 409 && early.json.error === 'RETEST_LATER' && Date.parse(early.json.availableAt) > Date.parse(D1), early.json);
  const g2 = await gateOf(a, 'cp2');
  check('gate row: below, 1 attempt, revision plan and retest due stored', g2.status === 'below' && g2.attempts === 1 && g2.revision_plan && g2.retest_due_by, g2);
  await moveTo('2026-12-11T20:00:00Z');
  const f2 = await attempt(A, a, 'cp2', 'wrong');
  check('13 hours later the retest starts as kind retest (the smaller one) and a second miss is accepted (extra revision only)', f2.st.status === 200 && f2.st.json.kind === 'retest' && f2.sub.json.gate.status === 'accepted' && f2.sub.json.gate.attempts === 2, { kind: f2.st.json?.kind, gate: f2.sub?.json?.gate });
  const codes1 = new Set(js((await q(db, 'SELECT items FROM DB.assessments WHERE id = ?', [f1.st.json.assessmentId]))[0].items).map((x) => x.code));
  const shared = js((await q(db, 'SELECT items FROM DB.assessments WHERE id = ?', [f2.st.json.assessmentId]))[0].items).filter((x) => codes1.has(x.code)).length;
  check('the retest avoids items of the earlier attempt when the bank has others', shared <= 3, shared);
  check('an accepted gate is closed: starting it again = 409 ALREADY_DONE', (await post(A, ms(a, 'cp2', 'start'), {})).json.error === 'ALREADY_DONE');
  const planAdj = await q(db, "SELECT rule_key, msg_key FROM DB.plan_adjustments WHERE enrollment_id = ? AND rule_key = 'R10'", [a]);
  check('every outcome is logged in plan_adjustments with phrase-book keys', planAdj.length >= 2 && planAdj.every((x) => /^learning\.adj\./.test(x.msg_key)), planAdj);

  // ================================================================ 2. hard gate (p45)
  section('2. hard gate, p45: below target = STAGE_LOCKED, repair row, retest after repair, help offer after 3 misses');
  await moveTo(D1);
  const B = await adult(s); const b = await enroll(B, 'p45');
  await markDone(db, b, 9, YEST);
  const endB = ymd((await enr(b)).planned_end);
  const h1 = await attempt(B, b, 'stage1', 'wrong');
  check('p45 stage test below target: gate below (hard), revision plan, no word "fail"', h1.sub.json.gate.status === 'below' && h1.sub.json.gate.type === 'hard' && h1.sub.json.revisionPlan && !/fail/i.test(h1.sub.raw), h1.sub.json);
  const rsB = await rows(b);
  const rep = rsB.find((r) => r.kind === 'repair');
  check('a repair row is inserted right after the stage day (note repair:stage1), the program rows shift by one', rep && rep.seq === 10 && rep.note_key === 'repair:stage1' && rsB[10].day_no === 10, rsB.slice(8, 12));
  const eB = await enr(b);
  check('planned_end and extension_days move by one day (extension 1)', eB.extension_days === 1 && ymd(eB.planned_end) !== endB, { endB, end: eB.planned_end });
  const day10 = rsB.find((r) => r.day_no === 10).seq;
  const lk = await post(B, `/api/enrollments/${b}/days/${day10}/start`, { minutesToday: 40 });
  check('the days after the stage day answer 409 STAGE_LOCKED with the gate', lk.status === 409 && lk.json.error === 'STAGE_LOCKED' && lk.json.gate === 'stage1', lk.json);
  const lk2 = await get(B, `/api/enrollments/${b}/days/${day10}`);
  check('reading such a day shows the lock and the reason (no 500)', lk2.status === 200 && lk2.json.locked?.reason === 'STAGE_LOCKED', lk2.json.locked);
  check('the retest before the repair day is done = 409 STAGE_LOCKED (REPAIR_FIRST)', (await post(B, ms(b, 'stage1', 'start'), {})).json.reason === 'REPAIR_FIRST');
  const repSeq = rep.seq;
  await q(db, 'UPDATE DB.enrollment_days SET planned_on = ? WHERE enrollment_id = ? AND seq = ?', [TODAY, b, repSeq]);
  const rs0 = await post(B, `/api/enrollments/${b}/days/${repSeq}/start`, { minutesToday: 40 });
  check('the repair day starts: a warm-up on the weak units and a speaking block, 30 minutes or less', rs0.status === 200 && rs0.json.plan.kind === 'repair' && rs0.json.plan.blocks.some((x) => x.key === 'warmup') && rs0.json.plan.totalMin <= 30, rs0.json.plan);
  for (const blk of rs0.json.plan.blocks) {
    await post(B, `/api/enrollments/${b}/days/${repSeq}/blocks/${blk.key}/start`, { clientRequestId: rid('b') });
    await post(B, `/api/enrollments/${b}/days/${repSeq}/blocks/${blk.key}/complete`, { clientRequestId: rid('b'), metrics: { actualSec: 300 } });
  }
  const rc = await post(B, `/api/enrollments/${b}/days/${repSeq}/complete`, { clientRequestId: rid('d'), actualSec: 600 });
  check('the repair day completes and is not a learning day', rc.status === 200 && rc.json.counted === false && (await enr(b)).learning_days_done === 9, rc.json);
  check('right after the repair day the retest still waits for the cooldown (RETEST_LATER)', (await post(B, ms(b, 'stage1', 'start'), {})).json.error === 'RETEST_LATER');
  await moveTo('2026-12-11T20:00:00Z');
  let help = null; let tries = 1;
  for (let i = 0; i < 2; i++) {
    await q(db, "UPDATE DB.assessments SET scored_at = scored_at - INTERVAL 13 HOUR WHERE enrollment_id = ?", [b]);
    const r = await attempt(B, b, 'stage1', 'wrong'); tries++;
    if (r.sub.json.helpOffer) help = r.sub.json;
    check(`hard gate attempt ${tries}: stays below (never accepted), attempts ${tries}`, r.sub.json.gate.status === 'below' && r.sub.json.gate.attempts === tries, r.sub.json.gate);
    if (i === 0) check('attempt 2: no help offer yet', !r.sub.json.helpOffer);
    await q(db, "UPDATE DB.enrollment_days SET state = 'done' WHERE enrollment_id = ? AND kind = 'repair' AND note_key = 'repair:stage1'", [b]);
  }
  check('after 3 attempts below target: helpOffer "revision_week" (an offer, not a block)', help?.helpOffer === 'revision_week', help);
  await q(db, "UPDATE DB.assessments SET scored_at = scored_at - INTERVAL 13 HOUR WHERE enrollment_id = ?", [b]);
  const okr = await attempt(B, b, 'stage1', 'right', 'I go to the market every morning with my mother [[score:95]]');
  check('the retest passes: gate passed, unlocked true', okr.sub.json.gate.status === 'passed' && okr.sub.json.unlocked === true, okr.sub.json);
  await moveTo('2026-12-12T06:00:00Z');
  await q(db, "UPDATE DB.enrollment_days SET planned_on = '2026-12-12' WHERE enrollment_id = ? AND day_no = 10", [b]);
  const unlocked = await post(B, `/api/enrollments/${b}/days/${(await rows(b)).find((r) => r.day_no === 10).seq}/start`, { minutesToday: 40 });
  check('after the pass the next day starts (no STAGE_LOCKED any more)', unlocked.status === 200, unlocked.json);

  // ================================================================ 3. FINAL_NOT_READY, p30 listening check and final
  section('3. final: FINAL_NOT_READY, the p30 listening check and the final result');
  await moveTo(D1);
  const C = await adult(s); const c = await enroll(C, 'p30');
  await markDone(db, c, 30, YEST);
  await q(db, 'UPDATE DB.enrollments SET learning_days_done = 5 WHERE id = ?', [c]);
  const nr = await post(C, ms(c, 'final', 'start'), {});
  check('too few days done: 409 FINAL_NOT_READY with the missing list (days and the checks not tried)', nr.status === 409 && nr.json.error === 'FINAL_NOT_READY' && nr.json.missing.includes('days') && nr.json.missing.some((x) => x.startsWith('gate:')), nr.json);
  const lc = await attempt(C, c, 'lc1', 'right');
  check('p30 listening check: a listening-only composition (6 items), passes at 65', lc.st.json.kind === 'listening' && lc.run.log.length === 6 && lc.sub.json.gate.status === 'passed', { kind: lc.st.json?.kind, n: lc.run?.log.length, gate: lc.sub?.json?.gate });
  for (const k of ['cp1', 'cp2', 'cp3']) await q(db, "UPDATE DB.enrollment_gates SET status = 'below', attempts = 1 WHERE enrollment_id = ? AND gate_key = ?", [c, k]);
  await q(db, 'UPDATE DB.enrollments SET learning_days_done = 30 WHERE id = ?', [c]);
  const fin = await attempt(C, c, 'final', 'right');
  check('p30 final opens when 75% of days are done and every earlier check was attempted (below target is fine on a soft path)', fin.st.status === 200 && fin.st.json.kind === 'final', fin.st.json);
  check('final submit: result target_reached, the enrollment is completed, no "fail"', fin.sub.status === 200 && fin.sub.json.finalResult === 'target_reached' && fin.sub.json.enrollmentStatus === 'completed' && (await enr(c)).status === 'completed' && !/fail/i.test(fin.sub.raw), fin.sub.json);

  // ================================================================ 4. report
  section('4. the final report: built from stored rows, honest wording, never "fail"');
  const rp = await get(C, `/api/enrollments/${c}/report`);
  const R = rp.json;
  check('the report is ready and has every part of 8.5', rp.status === 200 && R.version === 1 && R.enrollment.program === 'p30' && R.enrollment.daysDone === 30 && R.result === 'target_reached' && R.final && R.checkpoints.length === 4 && R.topics && Array.isArray(R.patterns) && R.streak && Array.isArray(R.nextSteps) && R.summary && R.disclaimer === 'learning.report.estimate_note', R);
  check('result is target_reached or not_yet, never fail; the estimate note key is present', ['target_reached', 'not_yet'].includes(R.result) && !/fail/i.test(rp.raw) && R.disclaimer.includes('estimate'));
  check('the written summary came from the AI (stub) within 600 characters and has no banned claim', R.summary.state === 'ai' && R.summary.text.length > 0 && R.summary.text.length <= 600 && !bannedText(R.summary.text), R.summary);
  check('the report carries no fluency, certificate or guarantee words and no mobile number', !/fluen|certificat|guarantee/i.test(rp.raw) && !new RegExp(C.mobile).test(rp.raw));
  const stored = (await q(db, "SELECT source, summary_state, status FROM DB.learning_reports WHERE enrollment_id = ? AND kind = 'final'", [c]))[0];
  check('stored once with its source ids (assessments, days, history, gates)', stored.status === 'ready' && stored.summary_state === 'ai' && JSON.stringify(stored.source).includes('assessments'), stored);
  const fa = js((await q(db, "SELECT scores FROM DB.assessments WHERE enrollment_id = ? AND milestone_key = 'final'", [c]))[0].scores);
  check('numbers in the report are the stored rows (final overall = the assessment overall)', R.final.overall === fa.overall, R.final);
  const u0 = (await get(C, '/api/me?usage=1')).json.usage?.lesson;
  const rf = await post(C, `/api/enrollments/${c}/report/refresh`, {});
  check('refresh rebuilds the summary only and counts one lesson use', rf.status === 200 && rf.json.summary.state === 'ai' && (await get(C, '/api/me?usage=1')).json.usage?.lesson === u0 + 1, rf.json.summary);
  check('the deterministic parts are unchanged by a refresh', JSON.stringify(rf.json.final) === JSON.stringify(R.final) && JSON.stringify(rf.json.checkpoints) === JSON.stringify(R.checkpoints));
  const list = await get(C, '/api/enrollments?status=completed');
  check('completed-path lookup: GET /api/enrollments?status=completed lists the finished path with reportReady', list.status === 200 && list.json.enrollments.length === 1 && list.json.enrollments[0].id === c && list.json.enrollments[0].reportReady === true, list.json);
  const cur = await get(C, '/api/enrollments/current?lang=en');
  check('GET /api/enrollments/current has no active path but lastCompleted points to the finished one', cur.json.enrollment === null && cur.json.lastCompleted?.id === c && cur.json.lastCompleted.reportReady === true, cur.json);
  check('a completed path: milestones cannot be started any more (409)', (await post(C, ms(c, 'cp1', 'start'), {})).status === 409);
  check('a new path can be started after finishing (one active per language)', (await enroll(C, 'p45')) > 0);
  const D = await adult(s); const d = await enroll(D, 'p20');
  await markDone(db, d, 20, YEST);
  for (const k of ['cp1', 'cp2', 'cp3']) await q(db, "UPDATE DB.enrollment_gates SET status = 'passed', attempts = 1 WHERE enrollment_id = ? AND gate_key = ?", [d, k]);
  const nf = await attempt(D, d, 'final', 'wrong');
  check('p20 final below target: finalResult not_yet, enrollment completed, kind wording (no fail)', nf.sub.json.finalResult === 'not_yet' && nf.sub.json.enrollmentStatus === 'completed' && !/fail/i.test(nf.sub.raw), nf.sub.json);
  const rn = await get(D, `/api/enrollments/${d}/report`);
  check('its report says not_yet, offers a longer path, and still has no fluency claim', rn.json.result === 'not_yet' && rn.json.nextSteps.some((x) => x.kind === 'start_path' && x.program === 'p30') && !/fluen|certificat|guarantee/i.test(rn.raw), rn.json.nextSteps);
  const act = await adult(s); const ae = await enroll(act, 'p20');
  check('an active path has no final report: 404 NO_REPORT', (await get(act, `/api/enrollments/${ae}/report`)).status === 404 && (await post(act, `/api/enrollments/${ae}/report/refresh`, {})).status === 404);
  const W = await adult(s); const w = await enroll(W, 'p30');
  await markDone(db, w, 7, YEST);
  const wk = await get(W, `/api/enrollments/${w}/report?period=w1`);
  check('weekly report w1 exists once the review day 7 is done (days 1-7)', wk.status === 200 && wk.json.kind === 'weekly' && wk.json.enrollment.toDay === 7 && wk.json.enrollment.daysDone === 7 && !/fail/i.test(wk.raw), wk.json);
  check('weekly report w2 before day 14 is done = 404; a bad period = 400', (await get(W, `/api/enrollments/${w}/report?period=w2`)).status === 404 && (await get(W, `/api/enrollments/${w}/report?period=zz`)).status === 400);
  check('banned-claim check: fluent, certificate, guaranteed are caught; plain wording passes', bannedText('You will be fluent soon') && bannedText('Get your certificate') && !bannedText('You practised 12 days and your listening went up.'));

  // ================================================================ 5. switching
  section('5. switching paths: progress is kept, credit by threshold, preview hash');
  const S = await adult(s); const sa = await enroll(S, 'p30');
  await q(db, "INSERT INTO DB.topic_mastery (mobile, lang, unit_code, mastery, last_seen_at, updated_at) VALUES (?, 'en', 'GREET', 85, NOW(3), NOW(3)), (?, 'en', 'PERSON', 62, NOW(3), NOW(3))", [S.mobile, S.mobile]);
  await q(db, 'INSERT INTO DB.revision_items (mobile, lang, item_key, unit_code, item_type, s, d, reps, lapses, last_ms, due_ms, state, ladder_step, strength, created_at, updated_at) VALUES (?,?,?,?,?,1,1,1,0,1,1,1,0,50,NOW(3),NOW(3))', [S.mobile, 'en', 'GREET.greet.v.morning', 'GREET', 'word']);
  await markDone(db, sa, 3, YEST);
  const p45 = await post(S, `/api/enrollments/${sa}/switch/preview`, { toProgram: 'p45' });
  check('preview to p45 (credit at mastery 70): GREET (85) is credited, PERSON (62) is not', p45.status === 200 && p45.json.credited.some((x) => x.unit === 'GREET') && !p45.json.credited.some((x) => x.unit === 'PERSON') && /^[a-f0-9]{64}$/.test(p45.json.previewHash), p45.json);
  check('preview shows the days, where the learner starts, the new end date and kind notes (nothing lost)', Array.isArray(p45.json.days) && p45.json.days.length === 45 && typeof p45.json.startSeq === 'number' && /^\d{4}-\d\d-\d\d$/.test(p45.json.newEndDate) && p45.json.notes.includes('learning.switch.nothingLost'), { start: p45.json.startSeq, end: p45.json.newEndDate, notes: p45.json.notes });
  const p20 = await post(S, `/api/enrollments/${sa}/switch/preview`, { toProgram: 'p20' });
  check('preview to p20 (credit at 60): both GREET and PERSON are credited (thresholds 60/65/70)', p20.json.credited.map((x) => x.unit).sort().join() === 'GREET,PERSON', p20.json.credited);
  check('the preview changes nothing', (await enr(sa)).status === 'active' && Number((await q(db, 'SELECT COUNT(*) n FROM DB.enrollments WHERE mobile = ?', [S.mobile]))[0].n) === 1);
  check('same program = 409 NOT_NOW; unknown program = 400', (await post(S, `/api/enrollments/${sa}/switch/preview`, { toProgram: 'p30' })).json.error === 'NOT_NOW' && (await post(S, `/api/enrollments/${sa}/switch/preview`, { toProgram: 'p99' })).status === 400);
  check('a wrong preview hash = 409 STALE_PREVIEW and nothing changes', (await post(S, `/api/enrollments/${sa}/switch/confirm`, { toProgram: 'p45', previewHash: 'b'.repeat(64) })).json.error === 'STALE_PREVIEW' && (await enr(sa)).status === 'active');
  const cf = await post(S, `/api/enrollments/${sa}/switch/confirm`, { toProgram: 'p45', previewHash: p45.json.previewHash });
  check('confirm: a new enrollment id and a switch id', cf.status === 200 && cf.json.newEnrollmentId > sa && cf.json.switchId > 0, cf.json);
  const old = await enr(sa); const nw = await enr(cf.json.newEnrollmentId);
  check('the old path is kept as switched, the new path is active on p45', old.status === 'switched' && nw.status === 'active' && nw.program_code === 'p45' && nw.days_total === 45, { old: old.status, nw: nw.status });
  check('nothing is lost: the old rows and their done days stay; mastery and revision items stay', (await rows(sa)).length === 30 && (await rows(sa)).filter((r) => r.state === 'done').length === 3 && Number((await q(db, 'SELECT COUNT(*) n FROM DB.topic_mastery WHERE mobile = ?', [S.mobile]))[0].n) === 2 && Number((await q(db, 'SELECT COUNT(*) n FROM DB.revision_items WHERE mobile = ?', [S.mobile]))[0].n) === 1);
  const nrows = await rows(cf.json.newEnrollmentId);
  check('the new path marks the credited days as credited (never a milestone day)', nrows.filter((r) => r.state === 'credited').length >= 1 && nrows.filter((r) => r.state === 'credited').every((r) => ![9, 18, 27, 36, 45].includes(r.day_no)), nrows.filter((r) => r.state === 'credited').map((r) => r.day_no));
  const sw = await q(db, 'SELECT from_program, to_program, from_enrollment_id, to_enrollment_id FROM DB.path_switches WHERE mobile = ?', [S.mobile]);
  check('a path_switches row links the two enrollments', sw.length === 1 && sw[0].from_program === 'p30' && sw[0].to_program === 'p45' && sw[0].to_enrollment_id === cf.json.newEnrollmentId, sw);
  check('the new path has the p45 gates (4 stage tests and the final), all pending', Number((await q(db, "SELECT COUNT(*) n FROM DB.enrollment_gates WHERE enrollment_id = ? AND status = 'pending'", [cf.json.newEnrollmentId]))[0].n) === 5);
  check('current shows the new path; the old one is still readable by id', (await get(S, '/api/enrollments/current?lang=en')).json.enrollment.id === cf.json.newEnrollmentId && (await get(S, `/api/enrollments/${sa}/roadmap`)).status === 200);
  check('confirming the same preview again = 409 (the old path is not active)', (await post(S, `/api/enrollments/${sa}/switch/confirm`, { toProgram: 'p45', previewHash: p45.json.previewHash })).status === 409);
  const S2 = await adult(s); const s2e = await enroll(S2, 'p20');
  await markDone(db, s2e, 5, YEST);
  await post(S2, ms(s2e, 'cp1', 'start'), {});
  check('an assessment in progress = 409 NOT_NOW on the switch preview', (await post(S2, `/api/enrollments/${s2e}/switch/preview`, { toProgram: 'p30' })).json.error === 'NOT_NOW');
  const S3 = await adult(s); const s3e = await enroll(S3, 'p20'); await post(S3, `/api/enrollments/${s3e}/pause`, {});
  const pp = await post(S3, `/api/enrollments/${s3e}/switch/preview`, { toProgram: 'p30' });
  check('a paused path can be switched (the learner is not stuck)', pp.status === 200 && (await post(S3, `/api/enrollments/${s3e}/switch/confirm`, { toProgram: 'p30', previewHash: pp.json.previewHash })).status === 200);

  // ================================================================ 6. isolation and validation
  section('6. isolation and validation');
  const O = await adult(s);
  const urls = [['POST', ms(a, 'cp1', 'start'), {}], ['POST', ms(a, 'cp1', 'submit'), { assessmentId: st1.json.assessmentId, clientRequestId: 'xxxxxxxx' }], ['GET', `/api/enrollments/${c}/report`, undefined], ['POST', `/api/enrollments/${c}/report/refresh`, {}], ['POST', `/api/enrollments/${sa}/switch/preview`, { toProgram: 'p20' }], ['POST', `/api/enrollments/${sa}/switch/confirm`, { toProgram: 'p20', previewHash: 'c'.repeat(64) }]];
  let iso = true; for (const [m, u, bd] of urls) { const r = await call(s, O.token, m, u, bd); if (r.status !== 404) { iso = false; console.log('  not 404:', m, u, r.status); } }
  check('another learner gets 404 on every milestone, report and switch route', iso);
  check('another learner cannot read the finished list of this learner', (await get(O, '/api/enrollments?status=completed')).json.enrollments.length === 0);
  check('no token = 401', (await call(s, '', 'POST', ms(a, 'cp1', 'start'), {})).status === 401 && (await call(s, '', 'GET', '/api/enrollments?status=completed')).status === 401);
  check('an unknown milestone key = 404; a key with bad characters = 404; the p30 repair day is not an assessment', (await post(A, ms(a, 'zz9', 'start'), {})).status === 404 && (await post(A, ms(a, 'C%3B', 'start'), {})).status === 404 && (await post(C, ms(c, 'repair', 'start'), {})).status >= 400);
  const V = await adult(s); const ve = await enroll(V, 'p20'); await markDone(db, ve, 5, YEST);
  const vs = await post(V, ms(ve, 'cp1', 'start'), {});
  check('submit without clientRequestId = 400; an assessment of another milestone = 404; a text id = 400', (await post(V, ms(ve, 'cp1', 'submit'), { assessmentId: vs.json.assessmentId })).status === 400 && (await post(V, ms(ve, 'cp2', 'submit'), { assessmentId: vs.json.assessmentId, clientRequestId: 'abcdefgh1' })).status === 404 && (await post(V, ms(ve, 'cp1', 'submit'), { assessmentId: 'x', clientRequestId: 'abcdefgh1' })).status === 400);
  check('the generic route needs the enrollment: kind checkpoint without enrollmentId = 400; with it the same start', (await post(V, '/api/assessments', { lang: 'en', kind: 'checkpoint' })).status === 400 && (await post(V, '/api/assessments', { lang: 'en', kind: 'checkpoint', enrollmentId: ve, milestoneKey: 'cp1' })).json.assessmentId === vs.json.assessmentId);
  check('a switch with a bad body = 400; a bad hash format = 400', (await post(V, `/api/enrollments/${ve}/switch/preview`, {})).status === 400 && (await post(V, `/api/enrollments/${ve}/switch/confirm`, { toProgram: 'p30', previewHash: 'nope' })).status === 400);
  check('GET /api/enrollments with a bad status or lang = 400', (await get(V, '/api/enrollments?status=zzz')).status === 400 && (await get(V, '/api/enrollments?lang=xx')).status === 400);
  check('learner text is never stored: no spoken answer text in the assessment rows', !/market every morning/.test(JSON.stringify(await q(db, 'SELECT items, scores, targets FROM DB.assessments WHERE enrollment_id = ?', [a]))));
} catch (e) {
  check('the test ran without an unexpected error', false, e?.stack || String(e));
} finally {
  await stopAll();
  await dropAll();
}
summary();

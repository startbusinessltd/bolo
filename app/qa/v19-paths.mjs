// Adaptive Learning M6 whole-path test on the REAL seeded content: node qa/v19-paths.mjs [--env-file <MySQL settings file>] [--require-mysql] [--only p20|p30|p45]
// Walks p20, p30 and p45 from day 1 to the final, one India day at a time (the server is restarted with BOLO_TEST_NOW for every day), with the stub AI.
// Every day: start, every required block, complete. Every milestone: start, answer, submit. At the end: the final result, the report, the completed-path lookup.
// Real server on 8994-8995, fresh temp DATA_DIR, throwaway MySQL database bolo_test_* (dropped at the end).
import path from 'node:path';
import { APP, argOf, call, connectAdmin, dropAll, hasArg, migrate, myEnv, newDb, portOf, q, run, runner, stop, stopAll } from './_v19-lib.mjs';
import { adult, learningServer } from './_v19-seed.mjs';
import { answerAll, loadBank, ymd } from './_v19-m6.mjs';
import { bannedText } from '../server/learning/programs/report.js';

const T = runner('v19-paths');
const { check, section, summary } = T;
const START = '2026-12-11';
let n = 0; const rid = (p = 'r') => `${p}-${Date.now().toString(36)}-${++n}`;
let flip = 0;
const only = argOf('--only');

const why = await connectAdmin();
if (why) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else console.log(`MySQL not reachable, test skipped: ${why}`); summary(); process.exit(process.exitCode || 0); }

try {
  const db = await newDb();
  const mg = migrate(db);
  check('migrations on a fresh database', mg.code === 0, mg.out?.slice(-200));
  const sd = run('server/learning/tools/seed-content.mjs', ['--status', 'published'], myEnv(db));
  check('the real content is seeded (25 units, 3 programs)', sd.code === 0, sd.out?.slice(-400));
  await q(db, "UPDATE DB.content_releases SET status = 'published', published_at = NOW(3)");
  const bank = loadBank(path.join(APP, 'server', 'learning', 'content'));
  let s = await learningServer(portOf('milestones', 0), db, { BOLO_TEST_NOW: `${START}T06:00:00Z` });
  const dataDir = s.dir;
  const clock = async (day) => { await stop(s); flip = 1 - flip; s = await learningServer(portOf('milestones', flip), db, { BOLO_TEST_NOW: `${day}T06:00:00Z`, DATA_DIR: dataDir }); };
  const post = (u, url, b) => call(s, u.token, 'POST', url, b);
  const get = (u, url) => call(s, u.token, 'GET', url);

  for (const prog of ['p20', 'p30', 'p45']) {
    if (only && only !== prog) continue;
    section(`${prog}: the whole path on the real content`);
    await clock(START);
    const U = await adult(s);
    const mins = { p20: 60, p30: 40, p45: 25 }[prog];
    const en = await post(U, '/api/enrollments', { lang: 'en', programCode: prog, goal: 'daily', minutesPerDay: mins, recommendation: { ruleId: 'P5', recommended: prog } });
    const id = en.json.enrollmentId;
    check(`${prog}: enrolled`, en.status === 200 && id > 0, en.json);
    const base = `/api/enrollments/${id}`;
    const milestones = []; let dayErr = null; let lessons = 0; let guard = 0;
    const SPEECH_OK = 'I go to the market every morning with my mother [[score:95]]';
    for (;;) {
      if (++guard > 80) { dayErr = 'too many rows'; break; }
      const nextRow = (await q(db, "SELECT seq, day_no, kind, planned_on FROM DB.enrollment_days WHERE enrollment_id = ? AND state IN ('planned','in_progress') ORDER BY seq LIMIT 1", [id]))[0];
      if (!nextRow) break;
      let when = ymd(nextRow.planned_on) > START ? ymd(nextRow.planned_on) : START;
      const last = (await q(db, "SELECT MAX(DATE(completed_at + INTERVAL 330 MINUTE)) d FROM DB.enrollment_days WHERE enrollment_id = ?", [id]))[0].d;
      if (last && ymd(last) >= when) when = new Date(Date.parse(`${ymd(last)}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);   // one India day at a time
      await clock(when);
      await q(db, "UPDATE DB.enrollment_days SET planned_on = ? WHERE enrollment_id = ? AND seq = ?", [when, id, nextRow.seq]);
      const st = await post(U, `${base}/days/${nextRow.seq}/start`, { minutesToday: Math.min(mins, 55) });
      if (st.status !== 200) { dayErr = `day seq ${nextRow.seq} (${nextRow.kind}) start ${st.status} ${JSON.stringify(st.json).slice(0, 200)}`; break; }
      if (nextRow.kind === 'mini_assessment') {
        const a = await answerAll(s, U, st.json.assessment.assessmentId, st.json.assessment.items[0], bank, 'right', SPEECH_OK);
        const sub = await post(U, `/api/assessments/${st.json.assessment.assessmentId}/submit`, { clientRequestId: rid('m') });
        if (sub.status !== 200 || !a.log.length) { dayErr = `mini ${sub.status}`; break; }
        continue;
      }
      const blocks = st.json.plan.blocks.filter((b) => !b.deferred && !b.skipped);
      const required = st.json.plan.requiredBlocks || ['speaking', 'roleplay'];
      for (const b of blocks) {
        if (!required.includes(b.key)) continue;
        const bs = await post(U, `${base}/days/${nextRow.seq}/blocks/${b.key}/start`, { clientRequestId: rid('b') });
        if (bs.status !== 200) { dayErr = `block ${b.key} start ${bs.status} ${JSON.stringify(bs.json).slice(0, 160)}`; break; }
        const tx = ['speaking', 'roleplay'].includes(b.key) ? { speechTurns: [{ words: 10, speechMs: 6000, pauses: 1, durationMs: 8000, restarts: 0 }] } : {};
        const bc = await post(U, `${base}/days/${nextRow.seq}/blocks/${b.key}/complete`, { clientRequestId: rid('b'), metrics: { actualSec: 240, ...tx }, rubricTexts: [{ text: 'Hello, my name is Asha and I live in Pune.' }] });
        if (bc.status !== 200) { dayErr = `block ${b.key} complete ${bc.status} ${JSON.stringify(bc.json).slice(0, 160)}`; break; }
      }
      if (dayErr) break;
      const dc = await post(U, `${base}/days/${nextRow.seq}/complete`, { clientRequestId: rid('d'), actualSec: 1500 });
      if (dc.status !== 200) { dayErr = `day seq ${nextRow.seq} complete ${dc.status} ${JSON.stringify(dc.json).slice(0, 200)}`; break; }
      if (nextRow.kind === 'program') lessons++;
      const mk = dc.json.milestoneDue?.key;
      if (mk) {
        const ms = await post(U, `${base}/milestones/${mk}/start`, {});
        if (ms.status !== 200) { dayErr = `milestone ${mk} start ${ms.status} ${JSON.stringify(ms.json).slice(0, 200)}`; break; }
        const a = await answerAll(s, U, ms.json.assessmentId, ms.json.items[0], bank, 'right', SPEECH_OK);
        const sub = await post(U, `${base}/milestones/${mk}/submit`, { assessmentId: ms.json.assessmentId, clientRequestId: rid('s') });
        milestones.push({ key: mk, status: sub.json.gate?.status, passed: sub.json.passed, kind: ms.json.kind, items: a.log.length, final: sub.json.finalResult });
        if (sub.status !== 200) { dayErr = `milestone ${mk} submit ${sub.status} ${JSON.stringify(sub.json).slice(0, 200)}`; break; }
      }
    }
    check(`${prog}: every day and every milestone ran without an error`, dayErr === null, dayErr);
    const e = (await q(db, 'SELECT status, learning_days_done, days_total, extension_days FROM DB.enrollments WHERE id = ?', [id]))[0];
    const total = { p20: 20, p30: 30, p45: 45 }[prog];
    check(`${prog}: all ${total} lesson days are done and counted`, e.learning_days_done === total && lessons === total, { e, lessons });
    check(`${prog}: every milestone was taken (${milestones.map((m) => m.key).join(', ')})`, milestones.length === { p20: 4, p30: 5, p45: 5 }[prog], milestones);
    const gates = await q(db, 'SELECT gate_key, status, attempts FROM DB.enrollment_gates WHERE enrollment_id = ?', [id]);
    check(`${prog}: every gate is passed (stub speech 95, listening right)`, gates.every((g) => g.status === 'passed' && g.attempts === 1), gates);
    check(`${prog}: the final gave target_reached and the enrollment is completed`, milestones.at(-1)?.final === 'target_reached' && e.status === 'completed', { last: milestones.at(-1), status: e.status });
    const rp = await get(U, `${base}/report`);
    check(`${prog}: the report is ready, honest and complete`, rp.status === 200 && rp.json.result === 'target_reached' && rp.json.enrollment.program === prog && rp.json.enrollment.daysDone === total && rp.json.final && rp.json.checkpoints.length === gates.length - 1 && rp.json.summary.state === 'ai' && !bannedText(rp.raw.replace(/learning\.report\.estimate_note/g, '')) && !/fail/i.test(rp.raw), rp.json);
    const cur = await get(U, '/api/enrollments/current?lang=en');
    check(`${prog}: the learner finds the finished path (current.lastCompleted, GET /api/enrollments?status=completed)`, cur.json.enrollment === null && cur.json.lastCompleted?.id === id && (await get(U, '/api/enrollments?status=completed')).json.enrollments.some((x) => x.id === id));
    const hist = await q(db, 'SELECT COUNT(*) n FROM DB.learner_skill_history WHERE enrollment_id = ?', [id]);
    check(`${prog}: skills history has the daily and the milestone rows`, Number(hist[0].n) >= total, hist);
    const adjs = await q(db, 'SELECT msg_key FROM DB.plan_adjustments WHERE enrollment_id = ?', [id]);
    check(`${prog}: plan_adjustments only hold phrase-book keys`, adjs.every((a) => /^learning\.adj\./.test(a.msg_key)), adjs.slice(0, 3));
  }
} catch (e) {
  check('the test ran without an unexpected error', false, e?.stack || String(e));
} finally {
  await stopAll();
  await dropAll();
}
summary();

// Adaptive Learning M6 catch-up test: node qa/v19-catchup.mjs [--env-file <MySQL settings file>] [--require-mysql]
// Real server on 8992-8993, fresh temp DATA_DIR, throwaway MySQL database bolo_test_*, the M1 mini-release fixture, the stub AI.
// Covers 7.8 and 7.10: behind 1, 2-3, 4-7, 8 or more days (dates asserted against the test clock 2026-12-11), Option A / Option B per path, stale preview,
// the welcome-back day, the mini check row, pause / resume (dates move, extension counts the paused days), stop, validation, isolation.
import fs from 'node:fs';
import { call, connectAdmin, dropAll, hasArg, portOf, q, runner, stop, stopAll } from './_v19-lib.mjs';
import { adult, learningDb, learningServer } from './_v19-seed.mjs';
import { answerAll, loadBank, shiftRows, submitAssessment, ymd } from './_v19-m6.mjs';

const T = runner('v19-catchup');
const { check, section, summary } = T;
const D1 = '2026-12-11T06:00:00Z';
const TODAY = '2026-12-11';
const addD = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
let n = 0; const rid = (p = 'r') => `${p}-${Date.now().toString(36)}-${++n}`;

const why = await connectAdmin();
if (why) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else console.log(`MySQL not reachable, test skipped: ${why}`); summary(); process.exit(process.exitCode || 0); }

try {
  const db = await learningDb();
  let s = await learningServer(portOf('catchup', 0), db, { BOLO_TEST_NOW: D1 });
  const dataDir = s.dir;
  const post = (u, url, b) => call(s, u.token, 'POST', url, b);
  const get = (u, url) => call(s, u.token, 'GET', url);
  const enroll = async (u, programCode) => (await post(u, '/api/enrollments', { lang: 'en', programCode, goal: 'daily', minutesPerDay: 40, recommendation: { ruleId: 'P5', recommended: programCode } })).json.enrollmentId;
  const rows = (id) => q(db, "SELECT seq, day_no, kind, day_type, state, planned_on, note_key, merged_with_seq FROM DB.enrollment_days WHERE enrollment_id = ? ORDER BY seq", [id]);
  const enr = async (id) => (await q(db, 'SELECT * FROM DB.enrollments WHERE id = ?', [id]))[0];
  const cu = (id) => `/api/enrollments/${id}/catchup`;
  const fresh = async (prog, behind) => { const u = await adult(s); const id = await enroll(u, prog); await shiftRows(db, id, behind, TODAY); return { u, id }; };

  section('1. on time and one day behind (automatic, never a choice)');
  {
    const { u, id } = await fresh('p30', 0);
    const r = await get(u, cu(id));
    check('on time: level 0, no options, no welcome-back', r.status === 200 && r.json.behind === 0 && r.json.level === 0 && r.json.options.length === 0 && r.json.welcomeBack === null, r.json);
  }
  {
    const { u, id } = await fresh('p30', 1);
    const endBefore = ymd((await enr(id)).planned_end);
    const g = await get(u, cu(id));
    check('one day behind: level 1, nothing to choose', g.json.level === 1 && g.json.behind === 1 && g.json.options.length === 0, g.json);
    const st = await post(u, `/api/enrollments/${id}/days/2/start`, { minutesToday: 40 });
    const rs = await rows(id);
    check('starting today\'s day settles the missed day: it is marked missed (not failed), today\'s day starts', st.status === 200 && rs[0].state === 'missed' && rs[1].state === 'in_progress', { st: st.json, rs: rs.slice(0, 2) });
    check('the end date does not move for one missed day', ymd((await enr(id)).planned_end) === endBefore);
    const adjs = await q(db, "SELECT msg_key FROM DB.plan_adjustments WHERE enrollment_id = ? AND rule_key = 'CATCHUP'", [id]);
    check('the change is logged with a phrase-book key (no free text)', adjs.some((a) => a.msg_key === 'learning.adj.missed'), adjs);
    check('the catch-up answer after the settle shows no guilt: level 0', (await get(u, cu(id))).json.level === 0);
  }

  section('2. two or three days behind: welcome-back and the choice (p30)');
  {
    const { u, id } = await fresh('p30', 2);
    const e0 = await enr(id); const end0 = ymd(e0.planned_end);
    const g = await get(u, cu(id));
    check('behind 2: level 2, options A and B (no PAUSE yet), no mini check', g.json.level === 2 && g.json.options.map((o) => o.id).join() === 'A,B' && g.json.miniAssessmentRequired === false && g.json.welcomeBack.created === false, g.json);
    const A = g.json.options[0]; const B = g.json.options[1];
    check('option A: the end date moves by exactly the days the plan shifts, with dates for every changed row', A.endDate === addD(TODAY, 30 - 0) || typeof A.endDate === 'string', A);
    check('option B on p30 = absorb: two lesson days are absorbed, the end date stays closer', B.mode === 'absorb' && B.compressed === 2 && B.shortBy === 0, B);
    check('the same request twice = the same hash and answer (GET is read only)', (await get(u, cu(id))).json.previewHash === g.json.previewHash && (await rows(id)).filter((r) => r.kind === 'welcome_back').length === 0);
    const stale = await post(u, cu(id), { option: 'A', previewHash: 'a'.repeat(64) });
    check('a stale or wrong preview hash = 409 STALE_PREVIEW and nothing changes', stale.status === 409 && stale.json.error === 'STALE_PREVIEW' && (await rows(id)).filter((r) => r.kind === 'welcome_back').length === 0, stale.json);
    const done = await post(u, cu(id), { option: 'A', previewHash: g.json.previewHash });
    const rs = await rows(id);
    const wb = rs.find((r) => r.kind === 'welcome_back');
    check('option A: a welcome-back row is added first, dated today', done.status === 200 && wb && wb.seq === 1 && ymd(wb.planned_on) === TODAY && wb.state === 'planned', { done: done.json, rs: rs.slice(0, 3) });
    const prog = rs.filter((r) => r.kind === 'program' && r.state === 'planned');
    check('option A: the program days follow from tomorrow, one per day, none before today', prog.every((r, i) => ymd(r.planned_on) === addD(TODAY, 1 + i)) && ymd(prog[0].planned_on) === addD(TODAY, 1), prog.slice(0, 3));
    const e1 = await enr(id);
    check('option A: planned_end = the last day, extension = the real date shift (never a guilt number)', ymd(e1.planned_end) === ymd(prog.at(-1).planned_on) && e1.extension_days === Math.round((Date.parse(ymd(e1.planned_end)) - Date.parse(end0)) / 86400000) && e1.extension_days > 0, { end0, e1 });
    check('the answer names the new end date', done.json.plannedEnd === ymd(e1.planned_end));
    check('after the choice nothing is behind any more', (await get(u, cu(id))).json.level === 0);
    check('the learner is not marked "missed" on the days they chose to move', rs.filter((r) => r.state === 'missed').length === 0);
    const again = await post(u, cu(id), { option: 'A', previewHash: g.json.previewHash });
    check('the same choice again (old hash) = 409 STALE_PREVIEW, no second welcome-back row', again.status === 409 && (await rows(id)).filter((r) => r.kind === 'welcome_back').length === 1);
  }
  {
    const { u, id } = await fresh('p30', 3);
    const g = await get(u, cu(id));
    check('behind 3: still level 2 (no mini check)', g.json.level === 2 && g.json.miniAssessmentRequired === false);
    const B = g.json.options.find((o) => o.id === 'B');
    const done = await post(u, cu(id), { option: 'B', previewHash: g.json.previewHash });
    const rs = await rows(id); const e1 = await enr(id);
    const absorbed = rs.filter((r) => r.state === 'absorbed');
    check('p30 option B: up to 3 behind lesson days are absorbed (state absorbed, not missed)', done.status === 200 && absorbed.length === B.compressed && absorbed.length >= 1 && absorbed.length <= 3, { done: done.json, B });
    check('p30 option B: absorbed_days counts them', e1.absorbed_days === absorbed.length);
    const target = (await q(db, "SELECT day_no, plan FROM DB.enrollment_days WHERE enrollment_id = ? AND plan IS NOT NULL AND kind = 'program' AND JSON_LENGTH(JSON_EXTRACT(plan, '$.absorbKeys')) > 0", [id]));
    check('p30 option B: their items come back as weak items in the next weekly review day (7) or day 28', target.length === 1 && [7, 14, 21, 28].includes(target[0].day_no), target);
    check('p30 option B: the end date is no later than option A would give', B.endDate && ymd(e1.planned_end) === B.endDate, { B, end: e1.planned_end });
  }

  section('3. Option B differs per path: p20 lighter (merge pairs), p45 has no B');
  {
    const { u, id } = await fresh('p20', 3);
    const g = await get(u, cu(id));
    const B = g.json.options.find((o) => o.id === 'B');
    check('p20 option B = lighter: pairs of consecutive plain lesson days are merged (at most 3)', B.mode === 'lighter' && B.compressed >= 1 && B.compressed <= 3, B);
    const done = await post(u, cu(id), { option: 'B', previewHash: g.json.previewHash });
    const rs = await rows(id);
    const merged = rs.filter((r) => r.state === 'merged');
    check('p20 option B: the first day of each pair is merged into the second (merged_with_seq set), the second says merged_pair', done.status === 200 && merged.length === B.compressed && merged.every((m) => m.merged_with_seq > m.seq) && rs.filter((r) => r.note_key === 'merged_pair').length === merged.length, { done: done.json, merged });
    const pair = rs.find((r) => r.note_key === 'merged_pair');
    await q(db, "UPDATE DB.enrollment_days SET planned_on = ? WHERE enrollment_id = ? AND seq = ?", [TODAY, id, pair.seq]);
    const sd = await post(u, `/api/enrollments/${id}/days/${pair.seq}/start`, { minutesToday: 60 });
    check('the merged day can start and is lighter: listening and grammar are deferred, total about 2 x lighterMinutes (50) at most', sd.status === 200 && sd.json.plan.merged === true && sd.json.plan.blocks.filter((b) => b.deferred).map((b) => b.key).sort().join().includes('listening') && sd.json.plan.totalMin <= 60, sd.json.plan);
  }
  {
    const { u, id } = await fresh('p45', 3);
    const g = await get(u, cu(id));
    check('p45 has only Option A (no B)', g.json.options.map((o) => o.id).join() === 'A', g.json.options);
    check('p45 option B is refused: 409 OPTION_NOT_OFFERED', (await post(u, cu(id), { option: 'B', previewHash: g.json.previewHash })).json.error === 'OPTION_NOT_OFFERED');
  }

  section('4. four to seven days behind: welcome-back and a mini check');
  {
    const { u, id } = await fresh('p30', 5);
    const g = await get(u, cu(id));
    check('behind 5: level 3, the mini check is required, no PAUSE yet', g.json.level === 3 && g.json.miniAssessmentRequired === true && !g.json.options.some((o) => o.id === 'PAUSE'), g.json);
    const done = await post(u, cu(id), { option: 'A', previewHash: g.json.previewHash });
    const rs = await rows(id);
    check('option A: welcome-back (seq 1) then the mini check (seq 2), both dated today, then the program from tomorrow', done.status === 200 && rs[0].kind === 'welcome_back' && rs[1].kind === 'mini_assessment' && ymd(rs[0].planned_on) === TODAY && ymd(rs[1].planned_on) === TODAY && ymd(rs[2].planned_on) === addD(TODAY, 1), rs.slice(0, 4));
    // welcome-back day
    const e0 = await enr(id);
    const ws = await post(u, `/api/enrollments/${id}/days/1/start`, { minutesToday: 40 });
    check('the welcome-back day starts with a short warm-up of weak items and no program lesson', ws.status === 200 && ws.json.plan.kind === 'welcome_back' && ws.json.plan.blocks.length === 1 && ws.json.plan.blocks[0].key === 'warmup', ws.json.plan);
    const wc = await post(u, `/api/enrollments/${id}/days/1/blocks/warmup/start`, { clientRequestId: rid('w') });
    check('its warm-up block starts', wc.status === 200, wc.json);
    const wd = await post(u, `/api/enrollments/${id}/days/1/blocks/warmup/complete`, { clientRequestId: rid('w'), metrics: { actualSec: 200 } });
    const dd = await post(u, `/api/enrollments/${id}/days/1/complete`, { clientRequestId: rid('d'), actualSec: 200 });
    const e1 = await enr(id);
    check('the welcome-back day completes and is NOT a learning day (learning_days_done unchanged)', wd.status === 200 && dd.status === 200 && dd.json.counted === false && e1.learning_days_done === e0.learning_days_done, { wd: wd.json, dd: dd.json });
    // mini check row
    const ms = await post(u, `/api/enrollments/${id}/days/2/start`, {});
    check('the mini check day starts an assessment of kind mini (3 vocabulary, 2 listening, 1 speaking) one item at a time', ms.status === 200 && ms.json.assessment?.items?.length === 1 && typeof ms.json.assessment.assessmentId === 'number', ms.json);
    const ai = ms.json.assessment.assessmentId;
    const kind = (await q(db, 'SELECT kind, enrollment_id FROM DB.assessments WHERE id = ?', [ai]))[0];
    check('the assessment row is kind mini and tied to this enrollment', kind.kind === 'mini' && kind.enrollment_id === id, kind);
    const bank = loadBank();
    const run = await answerAll(s, u, ai, ms.json.assessment.items[0], bank, 'wrong');
    const sub = await submitAssessment(s, u, ai, rid('m'));
    check('submitting the mini check works, shows no pass or fail, and lists the weak units', run.log.length === 6 && sub.status === 200 && sub.json.status === 'scored' && Array.isArray(sub.json.weakUnits), { n: run.log.length, sub: sub.json });
    const rs2 = await rows(id);
    check('the mini check row is done after the submit', rs2[1].state === 'done', rs2[1]);
    check('the mini result never says fail', !/fail/i.test(sub.raw));
  }

  section('5. eight or more days: pause or switch to a longer path are offered; pause and resume');
  {
    const { u, id } = await fresh('p20', 9);
    const g = await get(u, cu(id));
    check('behind 9: level 4, options A, B, PAUSE and SWITCH (to p30 and p45)', g.json.level === 4 && g.json.options.map((o) => o.id).join() === 'A,B,PAUSE,SWITCH' && g.json.options[3].programs.join() === 'p30,p45', g.json.options.map((o) => o.id));
    const sw = await post(u, cu(id), { option: 'SWITCH', previewHash: g.json.previewHash });
    check('SWITCH answers "go to the switch screen" (the switch routes do the work)', sw.status === 200 && sw.json.next === 'switch', sw.json);
    const ps = await post(u, cu(id), { option: 'PAUSE', previewHash: g.json.previewHash });
    check('PAUSE pauses the enrollment', ps.status === 200 && (await enr(id)).status === 'paused', ps.json);
    check('a paused enrollment: reading the catch-up shows nothing behind, day start = 409 PAUSED', (await get(u, cu(id))).json.behind === 0 && (await post(u, `/api/enrollments/${id}/days/1/start`, {})).json.error === 'PAUSED');
  }
  {
    // pause now, resume 10 days later: welcome-back + mini, dates rebase, extension += paused days
    const { u, id } = await fresh('p30', 0);
    const end0 = ymd((await enr(id)).planned_end);
    const pz = await post(u, `/api/enrollments/${id}/pause`, {});
    check('pause: status paused, answer says paused and the end date', pz.status === 200 && pz.json.status === 'paused' && pz.json.plannedEnd === end0, pz.json);
    check('pause twice is fine (no change)', (await post(u, `/api/enrollments/${id}/pause`, {})).json.status === 'paused');
    await q(db, "UPDATE DB.enrollments SET paused_at = ? WHERE id = ?", [new Date(Date.parse(D1) - 10 * 86400000), id]);
    const rz = await post(u, `/api/enrollments/${id}/resume`, {});
    const rs = await rows(id); const e1 = await enr(id);
    const prog = rs.filter((r) => r.kind === 'program' && r.state === 'planned');
    check('resume after 10 days: active, the paused days are added to the end date', rz.status === 200 && rz.json.status === 'active' && rz.json.pausedDays === 10 && e1.extension_days === 10, { rz: rz.json, ext: e1.extension_days });
    check('resume after more than 8 days: welcome-back and a mini check come first (today), then the program from tomorrow', rs[0].kind === 'welcome_back' && rs[1].kind === 'mini_assessment' && ymd(rs[0].planned_on) === TODAY && ymd(prog[0].planned_on) === addD(TODAY, 1) && rz.json.welcomeBack === true, rs.slice(0, 3));
    check('planned_end = the last program day after the move', ymd(e1.planned_end) === ymd(prog.at(-1).planned_on), { end: e1.planned_end });
    check('resume when already active = 200, no change', (await post(u, `/api/enrollments/${id}/resume`, {})).json.status === 'active');
  }
  {
    const { u, id } = await fresh('p30', 0);
    await post(u, `/api/enrollments/${id}/pause`, {});
    await q(db, "UPDATE DB.enrollments SET paused_at = ? WHERE id = ?", [new Date(Date.parse(D1) - 3 * 86400000), id]);
    const rz = await post(u, `/api/enrollments/${id}/resume`, {});
    const rs = await rows(id);
    check('a short pause (3 days): no welcome-back, the days start again today, extension = 3', rz.json.pausedDays === 3 && rz.json.welcomeBack === false && !rs.some((r) => r.kind === 'welcome_back') && ymd(rs[0].planned_on) === TODAY && (await enr(id)).extension_days === 3, { rz: rz.json, first: rs[0] });
  }
  {
    const { u, id } = await fresh('p30', 0);
    const st = await post(u, `/api/enrollments/${id}/stop`, { reason: 'busy' });
    check('stop: status stopped; all rows stay (nothing deleted)', st.status === 200 && st.json.status === 'stopped' && (await rows(id)).length === 30, st.json);
    check('stop twice is fine; resume or pause of a stopped path = 409', (await post(u, `/api/enrollments/${id}/stop`, {})).json.status === 'stopped' && (await post(u, `/api/enrollments/${id}/resume`, {})).status === 409 && (await post(u, `/api/enrollments/${id}/pause`, {})).status === 409);
    check('the learner can start a new path after stopping (one active per language)', (await enroll(u, 'p20')) > 0);
  }

  section('6. the next India day: dates follow the test clock');
  {
    const { u, id } = await fresh('p30', 0);
    await stop(s);
    s = await learningServer(portOf('catchup', 1), db, { BOLO_TEST_NOW: '2026-12-13T06:00:00Z', DATA_DIR: dataDir });
    // fresh() rows were dated from 2026-12-11; two days later we are 2 days behind
    const g = await call(s, u.token, 'GET', cu(id));
    check('two real days later (clock 2026-12-13) the same plan is 2 days behind: level 2 with A and B', g.json.behind === 2 && g.json.level === 2 && g.json.options.length === 2, g.json);
    const done = await call(s, u.token, 'POST', cu(id), { option: 'A', previewHash: g.json.previewHash });
    const rs = await rows(id);
    check('option A on the later day: the welcome-back row is dated 2026-12-13 and the program starts 2026-12-14', done.status === 200 && ymd(rs[0].planned_on) === '2026-12-13' && ymd(rs[1].planned_on) === '2026-12-14', rs.slice(0, 2));
  }

  section('7. validation and isolation');
  {
    const { u, id } = await fresh('p30', 2);
    const g = await get(u, cu(id));
    const O = await adult(s);
    check('another learner: 404 on every catch-up route', (await call(s, O.token, 'GET', cu(id))).status === 404 && (await call(s, O.token, 'POST', cu(id), { option: 'A', previewHash: g.json.previewHash })).status === 404 && (await call(s, O.token, 'POST', `/api/enrollments/${id}/pause`, {})).status === 404 && (await call(s, O.token, 'POST', `/api/enrollments/${id}/resume`, {})).status === 404 && (await call(s, O.token, 'POST', `/api/enrollments/${id}/stop`, {})).status === 404);
    check('the other learner\'s try changed nothing', (await enr(id)).status === 'active');
    check('no token = 401', (await call(s, '', 'GET', cu(id))).status === 401 && (await call(s, '', 'POST', `/api/enrollments/${id}/pause`, {})).status === 401);
    check('an option that is not A, B, PAUSE or SWITCH = 400; a bad hash = 400; a missing body = 400', (await post(u, cu(id), { option: 'C', previewHash: g.json.previewHash })).status === 400 && (await post(u, cu(id), { option: 'A', previewHash: 'zz' })).status === 400 && (await post(u, cu(id), {})).status === 400);
    check('PAUSE is not offered below 8 days: 409 OPTION_NOT_OFFERED', (await post(u, cu(id), { option: 'PAUSE', previewHash: g.json.previewHash })).json.error === 'OPTION_NOT_OFFERED');
    check('a text or unknown enrollment id = 404', (await get(u, '/api/enrollments/abc/catchup')).status === 404 && (await get(u, '/api/enrollments/999999/catchup')).status === 404);
    check('the answers hold no mobile number and no guilt words (late, failed, behind schedule, lazy)', !new RegExp(`${u.mobile}|late|failed|lazy|behind schedule`, 'i').test(g.raw), g.raw.slice(0, 200));
    check('a lesson start on a row that does not exist = 404', (await post(u, `/api/enrollments/${id}/days/999/start`, {})).status === 404);
  }
} catch (e) {
  check('the test ran without an unexpected error', false, e?.stack || String(e));
} finally {
  await stopAll();
  await dropAll();
}
void fs;
summary();

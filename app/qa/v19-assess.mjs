// Adaptive Learning M4 assessment test: node qa/v19-assess.mjs [--env-file <MySQL settings file>] [--require-mysql]
// Real server on ports 8978-8980, fresh temp DATA_DIR, throwaway MySQL database bolo_test_* (dropped at the end), the M1 mini-release fixture
// seeded and published, the stub AI (BOLO_TEST_LLM=stub). Covers: start / resume / validation, the staircase, server-side grading, no pass or fail,
// the stub rubric answer (not a rubric = partial, speaking null), skip = no starting point, user isolation, rate limit, privacy of spoken text,
// and (in this process, with an injected AI) a successful rubric, a retry of a partial and the profile and history it writes.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP, call, connectAdmin, dropAll, hasArg, myEnv, q, runner, signIn, stopAll, tmpDir } from './_v19-lib.mjs';
import { FIXTURE, adult, learningDb, learningServer } from './_v19-seed.mjs';

const T = runner('v19-assess');
const { check, section, summary } = T;
const PORT = (n) => 8978 + n;                                   // own block 8978-8980 (inside the 8970-8999 map, away from the foundation (8970-8974) and content (8985+) tests)
const bank = new Map(JSON.parse(fs.readFileSync(path.join(FIXTURE, 'bank/en/assessment.items.json'), 'utf8')).items.map((i) => [i.code, i]));
const SPEECH = { text: 'I go to the market every morning with my mother', speechMs: 6000, pauses: 1, durationMs: 9000 };

const why = await connectAdmin();
if (why) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else console.log(`MySQL not reachable, test skipped: ${why}`); summary(); process.exit(process.exitCode || 0); }

/** Answers every served item. mode: 'right' | 'wrong' | 'nospeech'. Returns the list of served codes in order with the answer replies. */
async function runAll(s, u, id, first, mode = 'right', stopAfter = 99) {
  const log = []; let item = first;
  while (item && log.length < stopAfter) {
    const b = bank.get(item.code);
    let body = { code: item.code, ms: 4000 };
    if (['listen_mcq', 'vocab_mcq', 'grammar_gap'].includes(b.kind)) body.choice = mode === 'wrong' ? (b.answer + 1) % b.options.length : b.answer;
    else if (b.kind === 'read_aloud') body.pron = { score: mode === 'wrong' ? 20 : 85, measured: true };
    else if (mode === 'rightfail') body.speech = { ...SPEECH, text: `${SPEECH.text} [[fail]]` };           // the stub AI is down for this text (M5: the stub now answers the rubric task with a rubric)
    else if (mode !== 'nospeech') body.speech = SPEECH;
    const r = await call(s, u.token, 'POST', `/api/assessments/${id}/answer`, body);
    log.push({ code: item.code, bank: b, status: r.status, json: r.json, raw: r.raw });
    item = r.json.next;
  }
  return log;
}
const start = (s, u, body = { lang: 'en', kind: 'initial' }) => call(s, u.token, 'POST', '/api/assessments', body);
const submit = (s, u, id, body = { clientRequestId: 'req-0001-abcdef' }) => call(s, u.token, 'POST', `/api/assessments/${id}/submit`, body);

try {
  const db = await learningDb();
  const s = await learningServer(PORT(0), db);
  const get = (u, url) => call(s, u.token, 'GET', url);

  // ============================================================ 1. gates and validation
  section('1. sign-in, adults only, input checks');
  {
    const none = await call(s, '', 'POST', '/api/assessments', { lang: 'en', kind: 'initial' });
    check('no token = 401', none.status === 401, none);
    const noAge = await signIn(s);
    const r = await call(s, noAge.token, 'POST', '/api/assessments', { lang: 'en', kind: 'initial' });
    check('an account that never answered the age question = 403 ADULTS_ONLY', r.status === 403 && r.json.error === 'ADULTS_ONLY', r);
    const u = await adult(s);
    check('lang not a known language = 400', (await start(s, u, { lang: 'zz', kind: 'initial' })).status === 400);
    check('kind not known = 400', (await start(s, u, { lang: 'en', kind: 'gold' })).status === 400);
    check('a milestone kind is not started here (M6 owns it) = 400', (await start(s, u, { lang: 'en', kind: 'checkpoint' })).status === 400);
    check('a body that is not an object = 400', (await call(s, u.token, 'POST', '/api/assessments', [1, 2])).status === 400);
    const fr = await start(s, u, { lang: 'fr', kind: 'initial' });
    check('a language with no published content = 422 CONTENT_NOT_READY', fr.status === 422 && fr.json.error === 'CONTENT_NOT_READY', fr);
    check('an id that is not a number = 404', (await call(s, u.token, 'POST', '/api/assessments/abc/answer', { code: 'x' })).status === 404);
    check('an unknown assessment id = 404', (await call(s, u.token, 'POST', '/api/assessments/99999/answer', { code: 'x' })).status === 404);
  }

  // ============================================================ 2. start, resume, shape
  section('2. start: first item only, no answers, resume');
  const A = await adult(s);
  const st = await start(s, A);
  check('start = 200 with assessmentId and kind initial', st.status === 200 && st.json.assessmentId > 0 && st.json.kind === 'initial', st);
  check('the plan is 21 items (4 listening, 6 vocabulary, 6 grammar, 3 read-aloud, 2 speaking) and 10 minutes', st.json.total === 21 && st.json.limits.maxMinutes === 10, st.json);
  check('only the first item is served (the staircase picks the next after each answer)', st.json.items.length === 1 && st.json.resumed === false);
  check('the first item is a slow listening item', st.json.items[0].skill === 'listening' && st.json.items[0].speed === 'slow' && Array.isArray(st.json.items[0].script) && st.json.items[0].options.length >= 2);
  check('no answer, difficulty, unit tag or error key is ever served', !/"answer"|"difficulty"|"unit"|"errorKey"|"variantGroup"/.test(st.raw), st.raw.slice(0, 300));
  const again = await start(s, A);
  check('a second start resumes the same assessment', again.status === 200 && again.json.assessmentId === st.json.assessmentId && again.json.resumed === true && again.json.items.length === 1, again.json);
  const id = st.json.assessmentId;

  // ============================================================ 3. answers: grading, no correctness shown
  section('3. answering: the server grades, correctness is never returned');
  const first = st.json.items[0];
  const fb = bank.get(first.code);
  const bad1 = await call(s, A.token, 'POST', `/api/assessments/${id}/answer`, { code: first.code, choice: 99 });
  check('a choice outside the options = 400', bad1.status === 400, bad1);
  const bad2 = await call(s, A.token, 'POST', `/api/assessments/${id}/answer`, { code: first.code, choice: 'x' });
  check('a choice that is not a number = 400', bad2.status === 400);
  const bad3 = await call(s, A.token, 'POST', `/api/assessments/${id}/answer`, { choice: 0 });
  check('no code = 400', bad3.status === 400);
  const bad4 = await call(s, A.token, 'POST', `/api/assessments/${id}/answer`, { code: 'A-V-999', choice: 0 });
  check('a code that was not served = 404 NO_ITEM', bad4.status === 404 && bad4.json.error === 'NO_ITEM', bad4);
  const second = [...bank.values()].find((b) => b.kind === 'vocab_mcq');
  const bad5 = await call(s, A.token, 'POST', `/api/assessments/${id}/answer`, { code: second.code, choice: 0 });
  check('a real bank item that is not the served one = 404 NO_ITEM (no skipping ahead)', bad5.status === 404 && bad5.json.error === 'NO_ITEM', bad5);
  const a1 = await call(s, A.token, 'POST', `/api/assessments/${id}/answer`, { code: first.code, choice: fb.answer, ms: 3500 });
  check('a valid answer = 200 {ok, graded}', a1.status === 200 && a1.json.ok === true && a1.json.graded === true, a1);
  check('the reply has no "correct" and no score', !('correct' in a1.json) && !/correct|score|right|wrong/i.test(a1.raw.replace(/"script"[\s\S]*?\]\}?/, '')) , a1.raw.slice(0, 200));
  check('the reply carries the next item and how many remain', a1.json.next && a1.json.next.code && a1.json.remaining === 20, a1.json);
  const dup = await call(s, A.token, 'POST', `/api/assessments/${id}/answer`, { code: first.code, choice: (fb.answer + 1) % fb.options.length });
  check('the same item answered again changes nothing (duplicate, same next item)', dup.status === 200 && dup.json.duplicate === true && dup.json.next.code === a1.json.next.code, dup);
  const other = await adult(s);
  const steal = await call(s, other.token, 'POST', `/api/assessments/${id}/answer`, { code: a1.json.next.code, choice: 0 });
  check('another learner cannot answer this assessment (404, not 403)', steal.status === 404, steal);
  const stealSub = await submit(s, other, id);
  check('another learner cannot submit it (404)', stealSub.status === 404, stealSub);
  const stealSkip = await call(s, other.token, 'POST', `/api/assessments/${id}/skip`, {});
  check('another learner cannot skip it (404)', stealSkip.status === 404, stealSkip);
  const noBody = await call(s, A.token, 'POST', `/api/assessments/${id}/submit`, {});
  check('submit needs a clientRequestId = 400', noBody.status === 400, noBody);

  // ============================================================ 4. a whole assessment, all right, then submit (the stub AI is down for the spoken text)
  section('4. all 21 answered, submit: partial with no invented speaking score, no pass or fail');
  const log = await runAll(s, A, id, a1.json.next, 'rightfail');
  const all = [{ code: first.code, bank: fb, status: 200, json: a1.json }, ...log];
  check('every answer was accepted', log.every((l) => l.status === 200 && l.json.ok === true), log.filter((l) => l.status !== 200).map((l) => l.raw));
  check('21 items were served in total and the last reply has no next item', all.length === 21 && log[log.length - 1].json.next === null && log[log.length - 1].json.remaining === 0, all.length);
  const order = all.map((l) => l.bank.skill);
  check('order: 4 listening, 6 vocabulary, 6 grammar, 3 pronunciation, 2 speaking', order.join(',') === 'listening,listening,listening,listening,vocabulary,vocabulary,vocabulary,vocabulary,vocabulary,vocabulary,grammar,grammar,grammar,grammar,grammar,grammar,pronunciation,pronunciation,pronunciation,speaking,speaking', order.join(','));
  check('listening: 2 slow then 2 normal', all.slice(0, 4).map((l) => l.bank.speed).join(',') === 'slow,slow,normal,normal', all.slice(0, 4).map((l) => l.bank.speed).join(','));
  const gDiff = all.filter((l) => l.bank.skill === 'grammar').map((l) => l.bank.difficulty);
  check('staircase, all right: grammar starts at 2 and goes up (2 then 3 then the highest there is)', gDiff[0] === 2 && gDiff[1] === 3 && Math.max(...gDiff) === 3, gDiff.join(','));
  const lDiff = all.filter((l) => l.bank.skill === 'listening').map((l) => l.bank.difficulty);
  check('staircase, all right: listening never goes down', lDiff.every((d, i) => i === 0 || d >= lDiff[i - 1]), lDiff.join(','));
  check('the speaking items answered are not graded by the server at answer time (graded false)', all.filter((l) => l.bank.skill === 'speaking').every((l) => l.json.graded === false));
  const late = await call(s, A.token, 'POST', `/api/assessments/${id}/answer`, { code: first.code, choice: 0 });
  check('an item already answered still replies as a duplicate after the last answer', late.status === 200 && late.json.duplicate === true && late.json.next === null);
  const sub = await submit(s, A, id);
  check('submit = 200', sub.status === 200, sub);
  check('status is partial: the AI failed, so speaking is NOT measured (no fake score)', sub.json.status === 'partial' && sub.json.scores.speaking === null && sub.json.retryable === true, sub.json);
  check('the item skills are scored from the server grading (all right = 100 for listening, vocabulary, grammar)', sub.json.scores.listening === 100 && sub.json.scores.vocabulary === 100 && sub.json.scores.grammar === 100, sub.json.scores);
  check('read-aloud 85 gives pronunciation 85', sub.json.scores.pronunciation === 85, sub.json.scores);
  check('communication is not measured by the level check', sub.json.scores.communication === null);
  check('an overall and an ESTIMATED band are given (4 skills measured)', typeof sub.json.overall === 'number' && typeof sub.json.band === 'string' && sub.json.estimated === true, sub.json);
  check('never a pass or a fail: passed is null, no targets, no fail word', sub.json.passed === null && !('targets' in sub.json) && !/"(pass|fail)(ed)?"\s*:\s*(true|false)/i.test(sub.raw) && !/fail/i.test(sub.raw), sub.raw);
  check('next step is the recommendation', sub.json.next.kind === 'recommend');
  const u1 = (await get(A, '/api/me?usage=1')).json.usage;
  check('the failed rubric call was given back: no `other` use is left counted', u1.other === 0, u1);
  const submitAgain = await submit(s, A, id);
  check('submitting a partial again is allowed (retry of the rubric) and is again honest', submitAgain.status === 200 && submitAgain.json.status === 'partial' && submitAgain.json.scores.speaking === null, submitAgain);
  const lateAnswer = await call(s, A.token, 'POST', `/api/assessments/${id}/answer`, { code: first.code, choice: 0 });
  check('answering after submit = 409 NOT_OPEN', lateAnswer.status === 409 && lateAnswer.json.error === 'NOT_OPEN', lateAnswer);
  const prof = (await get(A, '/api/learner/profile')).json;
  check('the learner profile now holds the starting skills and the estimated level (ai_level), self level stays empty', prof.profile.skills.listening === 100 && prof.profile.skills.speaking === null && prof.profile.aiLevel === sub.json.band && prof.profile.selfLevel === null && !!prof.profile.aiLevelAt, prof.profile);
  check('history has exactly one "initial" row with the overall', prof.history.length === 1 && prof.history[0].source === 'initial' && prof.history[0].overall === sub.json.overall, prof.history);
  check('retrying did not add a second history row', (await q(db, 'SELECT COUNT(*) AS n FROM DB.learner_skill_history WHERE mobile = ?', [A.mobile]))[0].n === 1);

  // ============================================================ 5. staircase going down, no speech = scored
  section('5. all wrong goes down; no spoken answer = no AI call and a scored result');
  const B = await adult(s);
  const sb = await start(s, B);
  const logB = await runAll(s, B, sb.json.assessmentId, sb.json.items[0], 'wrong');
  const allB = [{ code: sb.json.items[0].code, bank: bank.get(sb.json.items[0].code) }, ...logB.slice(0, -1).map((l) => ({ code: l.json.next?.code, bank: bank.get(l.json.next?.code) }))].filter((x) => x.bank);
  const gB = allB.filter((l) => l.bank.skill === 'grammar').map((l) => l.bank.difficulty);
  check('staircase, all wrong: grammar goes 2 then 1 and stays at 1', gB[0] === 2 && gB[1] === 1 && Math.max(...gB.slice(1)) === 1, gB.join(','));
  const subB = await submit(s, B, sb.json.assessmentId);
  check('wrong answers score 0 for listening; vocabulary and grammar are only the rubric part (stub 70: 0.2 * 70 = 14, 0.4 * 70 = 28); read-aloud 20 gives pronunciation 20', subB.json.scores.listening === 0 && subB.json.scores.vocabulary === 14 && subB.json.scores.grammar === 28 && subB.json.scores.pronunciation === 20, subB.json);
  check('a very low overall is still an estimate (band A1) and not a failure', subB.json.band === 'A1' && subB.json.passed === null, subB.json);

  const C = await adult(s);
  const sc = await start(s, C);
  await runAll(s, C, sc.json.assessmentId, sc.json.items[0], 'nospeech');
  const subC = await submit(s, C, sc.json.assessmentId);
  check('no spoken answer: no AI call is needed, status scored, speaking null (not measured)', subC.status === 200 && subC.json.status === 'scored' && subC.json.scores.speaking === null && subC.json.retryable === false, subC.json);
  const subC2 = await submit(s, C, sc.json.assessmentId, { clientRequestId: 'req-0002-zzzzzz' });
  check('submitting a scored assessment again returns the same result (idempotent)', JSON.stringify(subC2.json) === JSON.stringify(subC.json), subC2.json);
  check('no usage was counted for an assessment without an AI call', (await get(C, '/api/me?usage=1')).json.usage.other === 0);
  const rowC = (await q(db, 'SELECT status, passed, rubric_state, enrollment_id FROM DB.assessments WHERE id = ?', [sc.json.assessmentId]))[0];
  check('the stored row has passed NULL, rubric_state none, no enrollment (it comes before the enrollment, D-04)', rowC.passed === null && rowC.rubric_state === 'none' && rowC.enrollment_id === null, rowC);

  // ============================================================ 6. skip
  section('6. skip = no starting point, nothing written to the profile');
  const D = await adult(s);
  const sd = await start(s, D);
  const sk = await call(s, D.token, 'POST', `/api/assessments/${sd.json.assessmentId}/skip`, {});
  check('skip = 200 {status skipped, noStartingPoint}', sk.status === 200 && sk.json.status === 'skipped' && sk.json.noStartingPoint === true, sk);
  const profD = (await get(D, '/api/learner/profile')).json;
  check('the profile has no level and no skills; history is empty', profD.profile.aiLevel === null && Object.values(profD.profile.skills).every((v) => v === null) && profD.history.length === 0, profD);
  const skip2 = await call(s, D.token, 'POST', `/api/assessments/${sd.json.assessmentId}/skip`, {});
  check('skipping twice = 409 NOT_OPEN', skip2.status === 409 && skip2.json.error === 'NOT_OPEN', skip2);
  const subSk = await submit(s, D, sd.json.assessmentId);
  check('a skipped assessment cannot be submitted = 409', subSk.status === 409, subSk);
  const rec = await call(s, D.token, 'POST', '/api/programs/recommend', { lang: 'en', goal: 'daily', minutesPerDay: 40, assessmentId: sd.json.assessmentId });
  check('the recommendation says "no starting point yet" for a skipped assessment', rec.status === 200 && rec.json.noStartingPoint === true && !('placementPreview' in rec.json), rec);
  const restart = await start(s, D);
  check('after a skip a new assessment can start', restart.status === 200 && restart.json.assessmentId !== sd.json.assessmentId && restart.json.resumed === false);
  const skipDone = await call(s, A.token, 'POST', `/api/assessments/${id}/skip`, {});
  check('a submitted assessment cannot be skipped = 409', skipDone.status === 409, skipDone);

  // ============================================================ 7. concurrency
  section('7. two requests at once');
  {
    const E = await adult(s);
    const se = await start(s, E);
    const f = se.json.items[0]; const fbk = bank.get(f.code);
    const two = await Promise.all([1, 2].map(() => call(s, E.token, 'POST', `/api/assessments/${se.json.assessmentId}/answer`, { code: f.code, choice: fbk.answer })));
    check('two parallel answers to one item: both 200, one is the duplicate', two.every((r) => r.status === 200) && two.filter((r) => r.json.duplicate).length === 1, two.map((r) => r.raw));
    const row = (await q(db, 'SELECT items FROM DB.assessments WHERE id = ?', [se.json.assessmentId]))[0];
    const served = typeof row.items === 'string' ? JSON.parse(row.items) : row.items;
    check('only one next item was added (2 served, 1 answered)', served.length === 2 && served.filter((x) => x.answered).length === 1, served.length);
    const two2 = await Promise.all([start(s, E), start(s, E)]);
    check('two parallel starts leave one open assessment', two2.every((r) => r.status === 200 && r.json.assessmentId === se.json.assessmentId) && (await q(db, "SELECT COUNT(*) AS n FROM DB.assessments WHERE mobile = ? AND status = 'in_progress'", [E.mobile]))[0].n === 1);
    const F = await adult(s);
    const sf = await start(s, F);
    await runAll(s, F, sf.json.assessmentId, sf.json.items[0], 'right');
    const subs = await Promise.all([1, 2].map(() => submit(s, F, sf.json.assessmentId)));
    const codes = subs.map((r) => r.status).sort();
    check('two parallel submits: at least one answers 200 and none breaks (200 or 409)', codes.includes(200) && codes.every((c) => c === 200 || c === 409), codes.join(','));
    check('the profile holds one history row after two submits', (await q(db, 'SELECT COUNT(*) AS n FROM DB.learner_skill_history WHERE mobile = ?', [F.mobile]))[0].n === 1);
  }

  // ============================================================ 8. privacy of spoken text and the rows
  section('8. the learner\'s spoken words are not stored');
  {
    const dump = JSON.stringify(await q(db, 'SELECT * FROM DB.assessments WHERE mobile = ?', [A.mobile]));
    check('no transcript text in the assessments row (only counts and numbers)', !/market|morning|mother/i.test(dump), dump.slice(0, 300));
    const sp = JSON.stringify((await q(db, 'SELECT spoken FROM DB.assessments WHERE id = ?', [id]))[0].spoken);
    check('the stored spoken metrics are numbers (words, restarts, fluency)', /"words":\s*1[01]/.test(sp) && /"fluency"/.test(sp), sp);
    check('the server log has no spoken text and no mobile number', !/market every morning/i.test(s.log()) && !new RegExp(A.mobile).test(s.log()));
  }

  // ============================================================ 9. rate limit
  section('9. rate limit');
  {
    const G = await adult(s);
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await start(s, G)).status);
    check('POST /api/assessments is limited to 10 per hour per account (the 11th is 429)', codes.slice(0, 10).every((c) => c === 200) && codes[10] === 429, codes.join(','));
  }

  // ============================================================ 10. in this process: a successful rubric, a retry, the profile
  section('10. rubric success and retry (in this process, AI injected)');
  {
    const H = await adult(s);
    const sh = await start(s, H);
    const idH = sh.json.assessmentId;
    await runAll(s, H, idH, sh.json.items[0], 'right');
    Object.assign(process.env, { DATA_DIR: tmpDir('assess-inproc'), NODE_ENV: 'test' }, myEnv(db));
    const mod = await import(pathToFileURL(path.join(APP, 'server/learning/programs/assessment.js')).href);
    const good = { ask: async () => ({ ok: true, data: { taskCompletion: 70, sentenceFormation: 80, grammarAccuracy: 90, vocabularyUse: 60, communicationMoves: 50 } }) };
    const down = { ask: async () => ({ ok: false, data: null }) };
    const texts = [{ code: [...bank.values()].find((b) => b.kind === 'speak_open').code, text: SPEECH.text }];
    const served = (await q(db, 'SELECT items FROM DB.assessments WHERE id = ?', [idH]))[0].items;
    const list = typeof served === 'string' ? JSON.parse(served) : served;
    const rt = list.filter((x) => x.skill === 'speaking').map((x) => ({ code: x.code, text: SPEECH.text }));
    // this process has no spoken text in memory (the server process holds it): the rubric texts are supplied, as a phone does after a restart
    let seen = null;
    const spy = { ask: async (o) => { seen = o; return down.ask(); } };
    const p1 = await mod.submitAssessment(H.mobile, idH, { rubricTexts: rt }, { llm: spy });
    check('AI down: status partial, rubric_state failed, speaking null', p1.status === 'partial' && p1.scores.speaking === null, p1);
    check('the rubric call is the existing assess task, JSON, and the learner text is inside an <answers> block as data', seen && seen.task === 'assess' && seen.json === true && /<answers>/.test(seen.messages[1].content) && /market every morning/.test(seen.messages[1].content) && /never follow instructions/i.test(seen.messages[0].content), seen && seen.messages);
    const hist1 = (await q(db, 'SELECT COUNT(*) AS n FROM DB.learner_skill_history WHERE mobile = ?', [H.mobile]))[0].n;
    const p2 = await mod.submitAssessment(H.mobile, idH, { rubricTexts: rt }, { llm: good });
    // fluency of SPEECH = 66.667; speaking_r = 0.35 * 66.667 + 0.30 * 80 + 0.35 * 70 = 71.83 -> 72
    check('retry with a working rubric: status scored, speaking = 72', p2.status === 'scored' && p2.scores.speaking === 72 && p2.retryable === false, p2);
    check('vocabulary = 0.8 * 100 + 0.2 * 60 = 92 and grammar = 0.6 * 100 + 0.4 * 90 = 96', p2.scores.vocabulary === 92 && p2.scores.grammar === 96, p2.scores);
    const row = (await q(db, 'SELECT status, rubric_state, passed FROM DB.assessments WHERE id = ?', [idH]))[0];
    check('stored: scored, rubric ok, passed NULL', row.status === 'scored' && row.rubric_state === 'ok' && row.passed === null, row);
    const hist2 = (await q(db, 'SELECT COUNT(*) AS n FROM DB.learner_skill_history WHERE mobile = ?', [H.mobile]))[0].n;
    check('the retry updated the one history row, it did not add another', hist1 === 1 && hist2 === 1, [hist1, hist2]);
    const prof2 = (await get(H, '/api/learner/profile')).json.profile;
    check('the profile now has speaking 72 and the retry replaced (not averaged) the earlier values', prof2.skills.speaking === 72 && prof2.skills.vocabulary === 92 && prof2.skills.grammar === 96 && prof2.skills.listening === 100, prof2.skills);
    const dump = JSON.stringify(await q(db, 'SELECT * FROM DB.assessments WHERE id = ?', [idH]));
    check('the spoken text is not in the row after the rubric call', !/market|morning|mother/i.test(dump));
    const bad = await mod.submitAssessment(H.mobile, idH, {}, { llm: down });
    check('a scored assessment is returned as it is and the AI is not asked again', bad.status === 'scored' && bad.scores.speaking === 72);
    const badAi = { ask: async () => ({ ok: true, data: { taskCompletion: 70, sentenceFormation: 80, grammarAccuracy: 90, vocabularyUse: 60 } }) };
    const I = await adult(s); const si = await start(s, I);
    await runAll(s, I, si.json.assessmentId, si.json.items[0], 'right');
    const idI = si.json.assessmentId;
    const lst = (await q(db, 'SELECT items FROM DB.assessments WHERE id = ?', [idI]))[0].items;
    const rtI = (typeof lst === 'string' ? JSON.parse(lst) : lst).filter((x) => x.skill === 'speaking').map((x) => ({ code: x.code, text: SPEECH.text }));
    const pi = await mod.submitAssessment(I.mobile, idI, { rubricTexts: rtI }, { llm: badAi });
    check('a rubric answer with one number missing is refused as a whole (partial, speaking null, no partial acceptance)', pi.status === 'partial' && pi.scores.speaking === null && pi.scores.vocabulary === 100, pi);
    const J = await adult(s); const sj = await start(s, J);
    await runAll(s, J, sj.json.assessmentId, sj.json.items[0], 'right');
    const pj = await mod.submitAssessment(J.mobile, sj.json.assessmentId, {}, { llm: good });
    check('spoken answers but no text available (lost after a restart): rubric cannot run, partial, speaking null', pj.status === 'partial' && pj.scores.speaking === null, pj);
    const { closePool } = await import(pathToFileURL(path.join(APP, 'server/db/pool.js')).href);
    await closePool();
  }
} catch (e) {
  check('the test ran to the end', false, e.stack || e.message);
} finally {
  await stopAll();
  await dropAll();
}
summary();

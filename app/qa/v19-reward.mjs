// Journey rewards test (docs/prd/engaging-learning-feedback.md): node qa/v19-reward.mjs [--env-file <MySQL settings file>] [--require-mysql]
// Real server on ports 8960-8961 only, fresh temp DATA_DIR, throwaway MySQL database bolo_test_* (dropped at the end), the stub AI, the REAL seeded content
// (it has match_pairs exercises). Checks: match_pairs verified from attempts, XP / streak bonus / perfect bonus / day bonus / badges through the existing
// XP pipeline, once-only credit, the 600 daily cap, the JOURNEY_XP_ON=0 kill switch, and that GET /api/progress shows exactly what the rewards said.
import fs from 'node:fs';
import path from 'node:path';
import { APP, call, connectAdmin, dropAll, hasArg, myEnv, migrate, newDb, q, run, runner, stopAll } from './_v19-lib.mjs';
import { adult, learningServer } from './_v19-seed.mjs';

const T = runner('v19-reward');
const { check, section, summary } = T;
const D1 = '2026-12-11T06:00:00Z';
const PORT_ON = 8960; const PORT_OFF = 8961;                       // this test uses 8960-8961 only

const why = await connectAdmin();
if (why) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else console.log(`MySQL not reachable, test skipped: ${why}`); summary(); process.exit(process.exitCode || 0); }

const unit = JSON.parse(fs.readFileSync(path.join(APP, 'server', 'learning', 'content', 'units', 'en', 'GREET.json'), 'utf8'));
const byId = new Map(unit.exercises.map((x) => [x.id, x]));
const core = (kind) => unit.exercises.filter((x) => x.kind === kind && x.tier === 'core').map((x) => x.id);
const MATCH = ['cor1', 'cor2', 'cor3', 'cor4', 'cor5', 'sup5'].map((k) => `greet.x.voc-${k}`);   // 5 pairs each, checked below
const MATCH_B = ['sup1', 'sup2', 'sup3', 'sup4'].map((k) => `greet.x.voc-${k}`);
const nOf = (id) => byId.get(id).pairs.length;
const canon = (v) => (Array.isArray(v) ? v.map(canon) : (v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v));   // MySQL JSON does not keep key order
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
let seqNo = 0;
const rid = (p = 'r') => `${p}-${Date.now().toString(36)}-${++seqNo}`;
const at = (l, r) => ({ l, r });
const right = (n) => Array.from({ length: n }, (_, i) => at(i, i));

// attempt lists for a 5-pair exercise
const PERFECT = right(5);                                                                          // 5 first try
const ONE_FIRST = [at(0, 1), at(2, 3), at(4, 4), at(0, 0), at(1, 1), at(2, 2), at(3, 3)];           // only pair 4 first try, the rest fixed on retry
const THREE_RUN = [at(0, 0), at(1, 1), at(2, 2), at(3, 4), at(3, 3), at(4, 4)];                     // 3 in a row, then 2 wrong, fixed
const TWO_BREAK = [at(0, 0), at(1, 1), at(2, 3), at(3, 2), at(4, 4)];                              // T T F F T: no run of 3
const ALL_WRONG = [at(0, 1), at(2, 3), at(4, 0), at(0, 0), at(1, 1), at(2, 2), at(3, 3), at(4, 4)];  // every pair spoiled first, then fixed

try {
  // ---- pure checks of the attempt scoring (no server)
  section('0. scoreAttempts (pure)');
  const { scoreAttempts } = await import('../server/learning/programs/blocks.js');
  const sa = (a, n = 5) => scoreAttempts(a, n);
  check('5 right in order: 5 first try, perfect', (() => { const s = sa(PERFECT); return s.correct === 5 && s.total === 5 && s.perfect === true && s.order.join() === 'true,true,true,true,true'; })());
  check('a wrong try spoils both cards: ONE_FIRST = 1 first try, not perfect', (() => { const s = sa(ONE_FIRST); return s.correct === 1 && !s.perfect && s.order.join() === 'false,false,false,false,true'; })());
  check('THREE_RUN: order T T T F F', sa(THREE_RUN).order.join() === 'true,true,true,false,false');
  check('a pair never touched is not first try (partial list)', (() => { const s = sa([at(0, 0)]); return s.correct === 1 && s.total === 5 && !s.perfect; })());
  check('2 pairs perfect is not a perfect exercise (needs 3 or more)', sa(right(2), 2).perfect === false && sa(right(3), 3).perfect === true);
  check('bad lists: out of range, negative, fraction, string, repeated right match, a locked card reused, 61 entries, not an array', [
    [at(5, 0)], [at(-1, 0)], [{ l: 0.5, r: 0 }], [{ l: '0', r: 0 }], [at(0, 0), at(0, 0)], [at(0, 0), at(1, 0)], Array.from({ length: 61 }, () => at(0, 1)), 'x', null, [null], [[0, 0]],
  ].every((a) => sa(a).error === 'BAD_INPUT'));
  check('60 entries are allowed (repeated wrong tries on open cards)', sa(Array.from({ length: 60 }, () => at(0, 1))).error === undefined);

  check('the exercises used all have 5 pairs', [...MATCH, ...MATCH_B].every((id) => nOf(id) === 5), [...MATCH, ...MATCH_B].map(nOf));

  // ---- database, content, servers
  section('1. setup: real content, server with Journey XP on');
  const db = await newDb();
  const mg = migrate(db);
  check('migrations', mg.code === 0, mg.out?.slice(-200));
  const sd = run('server/learning/tools/seed-content.mjs', ['--status', 'published'], myEnv(db));
  check('the real content is seeded', sd.code === 0, sd.out?.slice(-300));
  await q(db, "UPDATE DB.content_releases SET status = 'published', published_at = NOW(3)");
  const s = await learningServer(PORT_ON, db, { BOLO_TEST_NOW: D1 });
  check('server up', !s.exited, s.log().slice(-300));
  const post = (u, url, b, srv = s) => call(srv, u.token, 'POST', url, b);
  const get = (u, url, srv = s) => call(srv, u.token, 'GET', url);
  const dayUrl = (id, seq, tail = '') => `/api/enrollments/${id}/days/${seq}${tail}`;
  const prog = async (u, srv = s) => (await get(u, '/api/progress', srv)).json;
  const ZERO = { gained: 0, bonus: { streak: 0, perfect: 0 }, capped: false, badges: [] };
  const isZero = (r) => r && r.gained === 0 && r.bonus.streak === 0 && r.bonus.perfect === 0 && r.capped === false && Array.isArray(r.badges) && r.badges.length === 0 && Number.isInteger(r.streak);

  /** A new adult with an enrollment, day 1 started, the vocab block open and `ids` added to what the block served (so every exercise can be answered). */
  async function setup(srv = s, ids = []) {
    const U = await adult(srv);
    const en = await post(U, '/api/enrollments', { lang: 'en', programCode: 'p30', goal: 'daily', minutesPerDay: 40, recommendation: { ruleId: 'P5', recommended: 'p30' } }, srv);
    const E = en.json.enrollmentId;
    const st = await post(U, dayUrl(E, 1, '/start'), { minutesToday: 40 }, srv);
    const vb = await post(U, dayUrl(E, 1, '/blocks/vocab/start'), { clientRequestId: rid() }, srv);
    if (en.status !== 200 || st.status !== 200 || vb.status !== 200) throw new Error(`setup failed ${en.status}/${st.status}/${vb.status}`);
    const [dayRow] = await q(db, 'SELECT id FROM DB.enrollment_days WHERE enrollment_id = ? AND seq = 1', [E]);
    const [blk] = await q(db, "SELECT id, metrics FROM DB.day_blocks WHERE day_id = ? AND block_key = 'vocab'", [dayRow.id]);
    const m = typeof blk.metrics === 'string' ? JSON.parse(blk.metrics) : blk.metrics;
    m.served = [...new Set([...(m.served || []), ...ids])];
    await q(db, 'UPDATE DB.day_blocks SET metrics = ? WHERE id = ?', [JSON.stringify(m), blk.id]);
    return { U, E, srv };
  }
  // sum of gained per user, kept here so a duplicate never counts twice
  const ledger = new Map();
  const answer = async (c, body) => {
    const r = await post(c.U, dayUrl(c.E, 1, '/blocks/vocab/answer'), body, c.srv);
    if (r.status === 200 && r.json.reward && !r.json.duplicate) ledger.set(c.U.mobile, (ledger.get(c.U.mobile) || 0) + r.json.reward.gained);
    return r;
  };
  const same0 = (c) => ledger.get(c.U.mobile) || 0;
  const match = (id, attempts, extra = {}) => ({ exerciseId: id, attempts, ms: 4000, ...extra });

  // ================================================================ 2. a perfect exercise
  section('2. a perfect matching exercise pays once: 5 x 4 + 2 (run of 3) + 6 (perfect) = 28');
  const A = await setup(s, [...MATCH, ...MATCH_B]);
  const p0 = await prog(A.U);
  check('a new account starts at 0 XP', p0.xp === 0 && p0.todayXp === 0);
  const a1 = await answer(A, match(MATCH[0], PERFECT));
  check('200, correct, no answer shown', a1.status === 200 && a1.json.correct === true && a1.json.answerShown === false && a1.json.answer === undefined, a1.json);
  check('reward: gained 28, bonus streak 2 and perfect 6, not capped, streak 1', a1.json.reward.gained === 28 && a1.json.reward.bonus.streak === 2 && a1.json.reward.bonus.perfect === 6 && a1.json.reward.capped === false && a1.json.reward.streak === 1, a1.json.reward);
  check('new badges: first_match, matches_5 and perfect_match (not matches_10)', [...a1.json.reward.badges].sort().join() === 'first_match,matches_5,perfect_match', a1.json.reward.badges);
  const p1 = await prog(A.U);
  check('GET /api/progress: xp 28, todayXp 28, those badges, streak 1', p1.xp === 28 && p1.todayXp === 28 && p1.streak === 1 && ['first_match', 'matches_5', 'perfect_match'].every((b) => p1.badges.some((x) => x.id === b)) && !p1.badges.some((x) => x.id === 'matches_10'), p1);
  const a1b = await post(A.U, dayUrl(A.E, 1, '/blocks/vocab/answer'), match(MATCH[0], PERFECT));
  check('the same exercise again (retry or double tap): the first result, duplicate true, reward all zero', a1b.status === 200 && a1b.json.duplicate === true && a1b.json.correct === true && isZero(a1b.json.reward), a1b.json);
  check('and the account XP did not move', (await prog(A.U)).xp === 28);
  const a1c = await post(A.U, dayUrl(A.E, 1, '/blocks/vocab/answer'), match(MATCH[0], ALL_WRONG));
  check('the same exercise with different attempts is still the first result, pays 0', a1c.json.duplicate === true && a1c.json.correct === true && isZero(a1c.json.reward) && (await prog(A.U)).xp === 28);
  const a2 = await answer(A, match(MATCH[1], PERFECT));
  check('a second perfect exercise: 28 more, only matches_10 is new (perfect_match is never awarded twice)', a2.json.reward.gained === 28 && a2.json.reward.badges.join() === 'matches_10', a2.json.reward);
  const a3 = await answer(A, match(MATCH[2], PERFECT));
  check('a third: 28, no badges, and the badge list in progress has each id once', a3.json.reward.gained === 28 && a3.json.reward.badges.length === 0);
  const pA = await prog(A.U);
  const ids = pA.badges.map((b) => b.id);
  check('no badge appears twice', new Set(ids).size === ids.length && ['first_match', 'matches_5', 'matches_10', 'perfect_match'].every((b) => ids.includes(b)), ids);
  check('progress XP = sum of reward.gained (84)', pA.xp === same0(A) && pA.xp === 84 && pA.todayXp === 84, { xp: pA.xp, sum: same0(A) });

  // forged and invalid input
  section('3. forged numbers and bad attempts');
  const F = await setup(s, MATCH);
  const f1 = await answer(F, { exerciseId: MATCH[0], matched: { correct: 5, total: 5 }, ms: 3000 });
  check('matched {5,5} without attempts: still graded as a practice estimate (200, correct true) but pays 0, reward zero', f1.status === 200 && f1.json.correct === true && isZero(f1.json.reward), f1.json);
  check('the account got no XP and no badge from it', (await prog(F.U)).xp === 0 && (await prog(F.U)).badges.length === 0);
  const f2 = await answer(F, { exerciseId: MATCH[1], matched: { correct: 5, total: 5 }, attempts: ALL_WRONG.slice(0, 3).concat([at(0, 0), at(1, 1), at(2, 2), at(3, 3), at(4, 4)]), ms: 3000 });
  check('a forged matched next to real attempts is ignored: the attempts decide (all spoiled = 0 XP, wrong)', f2.status === 200 && f2.json.correct === false && f2.json.answerShown === true && isZero(f2.json.reward) && (await prog(F.U)).xp === 0, f2.json);
  const bad = [[at(9, 0)], [at(0, 9)], [at(-1, 0)], [{ l: 1.5, r: 1 }], [{ l: '0', r: '0' }], [at(0, 0), at(0, 0)], [at(0, 0), at(1, 0)], Array.from({ length: 61 }, () => at(0, 1)), 'nope', {}, [null], [[0, 0]]];
  let all400 = true; const seen = [];
  for (const a of bad) { const r = await post(F.U, dayUrl(F.E, 1, '/blocks/vocab/answer'), match(MATCH[2], a)); seen.push(r.status); if (r.status !== 400 || r.json.error !== 'BAD_INPUT') all400 = false; }
  check('out-of-range, fractions, strings, repeated right matches, reused locked cards, 61 entries, non-arrays = 400 BAD_INPUT (never 500)', all400, seen);
  const f3 = await answer(F, match(MATCH[2], PERFECT));
  check('a rejected answer stored nothing: the same exercise can still be answered and pays', f3.status === 200 && f3.json.duplicate === undefined && f3.json.reward.gained === 28 && (await prog(F.U)).xp === 28);
  check('an exercise that was not served = 404 NO_EXERCISE (nothing paid, XP still 28)', (await post(F.U, dayUrl(F.E, 1, '/blocks/vocab/answer'), match('greet.x.not-served-1', PERFECT))).json.error === 'NO_EXERCISE' && (await prog(F.U)).xp === 28);

  // ================================================================ 4. wrong tries, retry
  section('4. wrong tries pay 0 and cost 0; a pair fixed on retry pays 0; run of 3');
  const W = await setup(s, MATCH);
  const w1 = await answer(W, match(MATCH[0], ALL_WRONG));
  check('every pair spoiled first: gained 0, no bonus, no badge, correct false, the answer is shown', w1.status === 200 && w1.json.correct === false && w1.json.answerShown === true && isZero(w1.json.reward), w1.json);
  const pw = await prog(W.U);
  check('XP not negative, still 0; streak still 0 (nothing was earned)', pw.xp === 0 && pw.todayXp === 0 && pw.streak === 0 && pw.badges.length === 0, pw);
  const w2 = await answer(W, match(MATCH[1], ONE_FIRST));
  check('only pair 4 first try: 1 x 4 = 4, no bonus; the 4 pairs fixed on retry paid 0', w2.json.reward.gained === 4 && w2.json.reward.bonus.streak === 0 && w2.json.reward.bonus.perfect === 0 && w2.json.reward.badges.join() === 'first_match', w2.json.reward);
  const w3 = await answer(W, match(MATCH[2], TWO_BREAK));
  check('T T F F T: 3 first try = 12, no run of 3, no perfect', w3.json.reward.gained === 12 && w3.json.reward.bonus.streak === 0, w3.json.reward);
  const w4 = await answer(W, match(MATCH[3], THREE_RUN));
  check('T T T F F: 12 + 2 for the run of 3 = 14, no perfect bonus', w4.json.reward.gained === 14 && w4.json.reward.bonus.streak === 2 && w4.json.reward.bonus.perfect === 0, w4.json.reward);
  check('XP shown by GET /api/progress = sum of the rewards (30)', (await prog(W.U)).xp === same0(W) && same0(W) === 30);

  // ================================================================ 5. exact badge thresholds
  section('5. badges unlock at the exact thresholds (1, 5, 10 first-try pairs, perfect) and never twice');
  const C = await setup(s, [...MATCH, ...MATCH_B]);
  const steps = [['one first-try pair', ONE_FIRST, 4, ['first_match'], 1], ['3 more (4 total)', THREE_RUN, 14, [], 4], ['1 more = 5 total', ONE_FIRST, 4, ['matches_5'], 5], ['3 more (8 total)', THREE_RUN, 14, [], 8], ['1 more (9 total)', ONE_FIRST, 4, [], 9], ['1 more = 10 total', ONE_FIRST, 4, ['matches_10'], 10]];
  for (let i = 0; i < steps.length; i++) {
    const [label, att, xp, badges] = steps[i];
    const r = await answer(C, match(MATCH[i], att));
    check(`${label}: gained ${xp}, new badges [${badges}]`, r.status === 200 && r.json.reward.gained === xp && [...r.json.reward.badges].join() === badges.join(), r.json.reward);
  }
  check('no perfect_match yet (no exercise was fully first try)', !(await prog(C.U)).badges.some((b) => b.id === 'perfect_match'));
  const c7 = await answer(C, match(MATCH_B[0], PERFECT));
  check('a perfect exercise now: perfect_match is new, nothing else', c7.json.reward.gained === 28 && c7.json.reward.badges.join() === 'perfect_match', c7.json.reward);
  const c8 = await answer(C, match(MATCH_B[1], PERFECT));
  check('another perfect one: 28 XP, no badge again', c8.json.reward.gained === 28 && c8.json.reward.badges.length === 0, c8.json.reward);
  const pC = await prog(C.U);
  check('progress: each badge once, XP = sum of gained', new Set(pC.badges.map((b) => b.id)).size === pC.badges.length && pC.xp === same0(C) && pC.xp === 4 + 14 + 4 + 14 + 4 + 4 + 28 + 28, { xp: pC.xp, sum: same0(C) });

  // ================================================================ 6. other exercise kinds
  section('6. other kinds use the server grade: right 4, wrong 0, unmeasured 0');
  const mcq = core('mcq_meaning'); const say = core('say_it'); const gap = core('gap_fill'); const ord = core('order_words'); const lis = core('listen_pick');
  const O = await setup(s, [...mcq, ...say, ...gap, ...ord, ...lis]);
  const ex = (id) => byId.get(id);
  const o1 = await answer(O, { exerciseId: mcq[0], choice: ex(mcq[0]).answer, ms: 2000 });
  check('mcq right: 4 XP, no bonus, streak 1', o1.json.correct === true && o1.json.reward.gained === 4 && o1.json.reward.bonus.perfect === 0 && o1.json.reward.streak === 1, o1.json);
  const o2 = await answer(O, { exerciseId: mcq[1], choice: (ex(mcq[1]).answer + 1) % ex(mcq[1]).options.length, ms: 2000 });
  check('mcq wrong: 0 XP, answer shown', o2.json.correct === false && o2.json.answerShown === true && o2.json.reward.gained === 0, o2.json);
  const o3 = await answer(O, { exerciseId: say[0], pron: { score: 85 }, ms: 2000 });
  check('say_it that was not measured (no pron.measured): unmeasured, 0 XP', o3.json.unmeasured === true && o3.json.correct === null && o3.json.reward.gained === 0, o3.json);
  const o4 = await answer(O, { exerciseId: say[1], pron: { score: 85, measured: true }, ms: 2000 });
  check('say_it measured 85: correct, 4 XP', o4.json.correct === true && o4.json.reward.gained === 4, o4.json);
  const o5 = await answer(O, { exerciseId: gap[0], choice: ex(gap[0]).answer, ms: 2000 });
  const o6 = await answer(O, { exerciseId: ord[0], order: ex(ord[0]).answer, ms: 2000 });
  const o7 = await answer(O, { exerciseId: lis[0], choice: ex(lis[0]).answer, ms: 2000 });
  check('gap_fill, order_words and listen_pick right: 4 XP each', o5.json.reward.gained === 4 && o6.json.reward.gained === 4 && o7.json.reward.gained === 4, [o5.json, o6.json, o7.json].map((x) => x.reward || x));
  const o1b = await post(O.U, dayUrl(O.E, 1, '/blocks/vocab/answer'), { exerciseId: mcq[0], choice: ex(mcq[0]).answer, ms: 2000 });
  check('the same mcq again: duplicate, 0', o1b.json.duplicate === true && o1b.json.reward.gained === 0);
  check('progress XP = sum of gained (20)', (await prog(O.U)).xp === same0(O) && same0(O) === 20, { xp: (await prog(O.U)).xp, sum: same0(O) });
  check('no match badge from other kinds', (await prog(O.U)).badges.length === 0);

  // ================================================================ 7. double tap in parallel
  section('7. two identical requests at the same moment pay once');
  const P = await setup(s, MATCH);
  const both = await Promise.all([post(P.U, dayUrl(P.E, 1, '/blocks/vocab/answer'), match(MATCH[0], PERFECT)), post(P.U, dayUrl(P.E, 1, '/blocks/vocab/answer'), match(MATCH[0], PERFECT))]);
  const gains = both.map((r) => r.json.reward?.gained);
  check('both answer 200; one paid 28 and the other 0', both.every((r) => r.status === 200) && gains.sort().join() === '0,28', both.map((r) => r.json));
  check('the account holds 28 XP', (await prog(P.U)).xp === 28);

  // ================================================================ 8. daily cap
  section('8. the daily cap of 600 holds, and `capped` says so');
  const K = await setup(s, MATCH);
  let sess = 0;
  for (const secs of [1800, 1800, 1800, 1200]) { const r = await call(s, K.U.token, 'POST', '/api/progress/event', { id: `qa-cap-${K.U.mobile}-${++sess}`, kind: 'session', seconds: secs }); if (r.status !== 200) check('cap setup event', false, r.json); }
  const pk = await prog(K.U);
  check('600 - 10 = 590 XP today from four talk sessions', pk.todayXp === 590, pk);
  const k1 = await post(K.U, dayUrl(K.E, 1, '/blocks/vocab/answer'), match(MATCH[0], PERFECT));
  check('a perfect exercise worth 28: only 10 is credited, capped true', k1.json.reward.gained === 10 && k1.json.reward.capped === true && k1.json.reward.bonus.perfect === 6, k1.json.reward);
  check('the day total is exactly 600', (await prog(K.U)).todayXp === 600);
  const k2 = await post(K.U, dayUrl(K.E, 1, '/blocks/vocab/answer'), match(MATCH[1], PERFECT));
  check('at the cap: 0 gained, capped true, the lesson still grades the answer correct', k2.status === 200 && k2.json.correct === true && k2.json.reward.gained === 0 && k2.json.reward.capped === true, k2.json);
  check('still 600 (never above the cap)', (await prog(K.U)).todayXp === 600 && (await prog(K.U)).xp === 600);
  check('the match badges are still earned at the cap (they are achievements, not XP)', (await prog(K.U)).badges.some((b) => b.id === 'perfect_match'));

  // ================================================================ 9. day finish
  section('9. day finish: +20 once, accuracy, seconds, xpToday, the same answer on replay');
  const D = await setup(s, MATCH);
  await answer(D, match(MATCH[0], PERFECT));
  await answer(D, match(MATCH[1], THREE_RUN));
  const sums = same0(D);
  for (const key of ['speaking', 'roleplay']) {
    const b = await post(D.U, dayUrl(D.E, 1, `/blocks/${key}/start`), { clientRequestId: rid() });
    const c = await post(D.U, dayUrl(D.E, 1, `/blocks/${key}/complete`), { clientRequestId: rid(), metrics: { actualSec: 60 } });
    if (b.status !== 200 || c.status !== 200) check(`block ${key} could be started and completed`, false, [b.json, c.json]);
  }
  const fin = await post(D.U, dayUrl(D.E, 1, '/complete'), { clientRequestId: 'rw-finish-1', actualSec: 640 });
  check('day complete 200', fin.status === 200 && fin.json.day.state === 'done', fin.json);
  check('reward: +20 XP, no bonus, streak 1, no badge', fin.json.reward?.gained === 20 && fin.json.reward.bonus.streak === 0 && fin.json.reward.bonus.perfect === 0 && fin.json.reward.capped === false && fin.json.reward.streak === 1 && fin.json.reward.badges.length === 0, fin.json.reward);
  check('xpToday = today\'s XP of the account (28 + 14 + 20 = 62)', fin.json.xpToday === 62 && (await prog(D.U)).todayXp === 62 && (await prog(D.U)).xp === sums + 20, { xpToday: fin.json.xpToday, sums });
  check('accuracy from the stored answers: 5 + 3 first-try pairs of 10 = {8,10}', fin.json.accuracy?.correct === 8 && fin.json.accuracy?.total === 10, fin.json.accuracy);
  check('seconds = the stored day clock (640)', fin.json.seconds === 640);
  const fin2 = await post(D.U, dayUrl(D.E, 1, '/complete'), { clientRequestId: 'rw-finish-1', actualSec: 640 });
  check('the same finish request: the same body (reward included), XP unchanged', same(fin2.json.reward, fin.json.reward) && fin2.json.xpToday === 62 && (await prog(D.U)).xp === 62, fin2.json.reward);
  const fin3 = await post(D.U, dayUrl(D.E, 1, '/complete'), { clientRequestId: rid(), actualSec: 640 });
  check('another request after done = 409 ALREADY_DONE and no XP', fin3.status === 409 && fin3.json.error === 'ALREADY_DONE' && (await prog(D.U)).xp === 62);
  const [stored] = await q(db, 'SELECT score FROM DB.enrollment_days WHERE enrollment_id = ? AND seq = 1', [D.E]);
  const sc = typeof stored.score === 'string' ? JSON.parse(stored.score) : stored.score;
  check('the reward is stored with the day (replay and crash safe)', sc.response?.reward?.gained === 20 && sc.response.xpToday === 62);
  check('the day finish id is jd-<enrollmentId>-<seq>: the progress record remembers it', fs.existsSync(path.join(s.dir, 'progress.json')) ? JSON.stringify(JSON.parse(fs.readFileSync(path.join(s.dir, 'progress.json'), 'utf8'))[D.U.mobile]?.earned || []).includes(`jd-${D.E}-1`) : true);

  // ================================================================ 10. kill switch
  section('10. JOURNEY_XP_ON=0: lessons grade as before, nothing is paid');
  const off = await learningServer(PORT_OFF, db, { BOLO_TEST_NOW: D1, JOURNEY_XP_ON: '0' });
  const Z = await setup(off, MATCH);
  const z1 = await post(Z.U, dayUrl(Z.E, 1, '/blocks/vocab/answer'), match(MATCH[0], PERFECT), off);
  check('a perfect exercise is graded correct, reward all zero', z1.status === 200 && z1.json.correct === true && isZero(z1.json.reward) && z1.json.reward.streak === 0, z1.json);
  check('progress XP 0 and no badge', (await prog(Z.U, off)).xp === 0 && (await prog(Z.U, off)).badges.length === 0);
  for (const key of ['speaking', 'roleplay']) { await post(Z.U, dayUrl(Z.E, 1, `/blocks/${key}/start`), { clientRequestId: rid() }, off); await post(Z.U, dayUrl(Z.E, 1, `/blocks/${key}/complete`), { clientRequestId: rid(), metrics: { actualSec: 30 } }, off); }
  const zf = await post(Z.U, dayUrl(Z.E, 1, '/complete'), { clientRequestId: 'rw-finish-off', actualSec: 100 }, off);
  check('day finish works, reward zero, still no XP', zf.status === 200 && zf.json.day.state === 'done' && isZero(zf.json.reward) && (await prog(Z.U, off)).xp === 0, zf.json.reward);
  check('the accuracy is still reported (the grading is on)', zf.json.accuracy?.correct === 5 && zf.json.accuracy?.total === 5, zf.json.accuracy);
} catch (e) {
  check('the test ran to the end', false, e.stack || e.message);
} finally {
  await stopAll();
  await dropAll();
}
summary();

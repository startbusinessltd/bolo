// Adaptive Learning M4 enrollment test: node qa/v19-enroll.mjs [--env-file <MySQL settings file>] [--require-mysql]
// Real server on ports 8975-8977, fresh temp DATA_DIR, throwaway MySQL database bolo_test_* (dropped at the end), the M1 mini-release fixture
// seeded and published. Time is fixed with BOLO_TEST_NOW (2026-12-11 IST) so dates are exact. Brief AC-02 and AC-03:
//   recommendation matrix P1 to P7 (+ default, boundaries, alternatives, no starting point), GET /api/programs, learner profile routes,
//   enrollment create (20 / 30 / 45 rows, milestone days, gates), 409 on a second one, placement credit rules (45-day only, never milestone days),
//   uncredit, current enrollment, roadmap, user isolation, input validation, rate limit.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP, call, connectAdmin, dropAll, hasArg, q, runner, signIn, stopAll } from './_v19-lib.mjs';
import { FIXTURE, adult, learningDb, learningServer } from './_v19-seed.mjs';

const T = runner('v19-enroll');
const { check, section, summary } = T;
const PORT = (n) => 8975 + n;                                   // own block 8975-8977 (see v19-assess.mjs for the map)
const NOW = '2026-12-11T06:00:00Z';                             // 11:30 IST on 2026-12-11
const TODAY = '2026-12-11';
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(FIXTURE, rel), 'utf8'));
const imp = (rel) => import(pathToFileURL(path.join(APP, rel)).href);
const RULES = readJson('rules/adaptation.rules.json');
const bank = new Map(readJson('bank/en/assessment.items.json').items.map((i) => [i.code, i]));

const why = await connectAdmin();
if (why) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else console.log(`MySQL not reachable, test skipped: ${why}`); summary(); process.exit(process.exitCode || 0); }

// ---------------------------------------------------------------- pure checks (no server)
section('0. recommendation rules P1 to P7 (pure, every rule and the lines between them)');
{
  const R = await imp('server/learning/programs/recommend.js');
  const P = await imp('server/learning/learner/placement.js');
  const rec = RULES.recommend;
  const pick = (minutesPerDay, goal = 'daily', dd = null, start = null) => R.recommend({ minutesPerDay, goal, deadlineDays: dd, start }, rec);
  const is = (r, code, rule) => r.programCode === code && r.ruleId === rule;
  const good = { overall: 70, vocabulary: 65, grammar: 60 };
  check('P1: overall 60, vocabulary 60, grammar 55 exactly = p45 with placement', (() => { const r = pick(40, 'daily', null, { overall: 60, vocabulary: 60, grammar: 55 }); return is(r, 'p45', 'P1') && r.placement === true; })());
  check('P1 needs all three: grammar 54 falls through to the time rules (P5, p30)', is(pick(40, 'daily', null, { overall: 80, vocabulary: 80, grammar: 54 }), 'p30', 'P5'));
  check('P1 needs all three: vocabulary 59 falls through', is(pick(40, 'daily', null, { overall: 80, vocabulary: 59, grammar: 80 }), 'p30', 'P5'));
  check('P1 needs all three: overall 59 falls through', is(pick(40, 'daily', null, { overall: 59, vocabulary: 80, grammar: 80 }), 'p30', 'P5'));
  check('P1 comes before everything (work goal and 10 minutes still P1)', is(pick(10, 'work', 90, good), 'p45', 'P1'));
  check('P2: overall 24 and 29 minutes = p45', is(pick(29, 'daily', null, { overall: 24, vocabulary: 10, grammar: 10 }), 'p45', 'P2'));
  check('P2 not at overall 25 (then P7 for 29 minutes)', is(pick(29, 'daily', null, { overall: 25, vocabulary: 10, grammar: 10 }), 'p45', 'P7'));
  check('P2 not at 30 minutes (then P5)', is(pick(30, 'daily', null, { overall: 10, vocabulary: 10, grammar: 10 }), 'p30', 'P5'));
  check('P3: 45 minutes and a deadline in 21 days = p20', is(pick(45, 'daily', 21), 'p20', 'P3'));
  check('P3 also for 120 minutes and a deadline today', is(pick(120, 'daily', 0), 'p20', 'P3'));
  check('P3 not at 44 minutes: default p30', is(pick(44, 'daily', 21), 'p30', 'default'));
  check('P3 not at 22 days: 45 minutes = P6 (p30)', is(pick(45, 'daily', 22), 'p30', 'P6'));
  check('P4: goal work = p45 whatever the minutes', is(pick(60, 'work', null), 'p45', 'P4') && is(pick(40, 'work', 10), 'p45', 'P4'));
  check('P4: a deadline of 42 days = p45', is(pick(40, 'daily', 42), 'p45', 'P4') && is(pick(45, 'travel', 200), 'p45', 'P4'));
  check('P3 is checked before P4: work goal with 50 minutes and a deadline in 10 days is p20', is(pick(50, 'work', 10), 'p20', 'P3'));
  check('P5: 30 to 44 minutes, no deadline = p30', is(pick(30), 'p30', 'P5') && is(pick(44), 'p30', 'P5') && is(pick(37), 'p30', 'P5'));
  check('P5: 30 to 44 minutes, deadline 22 or 41 days = p30', is(pick(35, 'daily', 22), 'p30', 'P5') && is(pick(35, 'daily', 41), 'p30', 'P5'));
  check('P5 not with a deadline of 21 days (default p30) or 42 days (P4 p45)', is(pick(35, 'daily', 21), 'p30', 'default') && is(pick(35, 'daily', 42), 'p45', 'P4'));
  check('P6: 45 minutes or more, no deadline or 22 to 41 days = p30', is(pick(45), 'p30', 'P6') && is(pick(120), 'p30', 'P6') && is(pick(60, 'daily', 22), 'p30', 'P6') && is(pick(60, 'daily', 41), 'p30', 'P6'));
  check('P7: under 30 minutes = p45', is(pick(10), 'p45', 'P7') && is(pick(29), 'p45', 'P7'));
  check('P7 with a close deadline too (any level)', is(pick(20, 'daily', 5), 'p45', 'P7'));
  check('default: 44 minutes with a deadline in 10 days = p30', is(pick(44, 'daily', 10), 'p30', 'default'));
  check('skipped assessment (no start): P1 and P2 are never used', is(pick(20, 'daily', null, null), 'p45', 'P7') && pick(20).noStartingPoint === true && pick(40, 'daily', null, good).noStartingPoint === false);
  check('a start without an overall counts as no starting point', pick(40, 'daily', null, { overall: null, vocabulary: 90, grammar: 90 }).noStartingPoint === true);
  check('reason key follows the rule', pick(40).reasonKey === 'learning.rec.reason.P5' && pick(44, 'daily', 10).reasonKey === 'learning.rec.reason.default');
  check('the numbers come from the rules argument (move the P1 line and the answer moves)', is(R.recommend({ minutesPerDay: 40, goal: 'daily', deadlineDays: null, start: { overall: 50, vocabulary: 60, grammar: 60 } }, { ...rec, placementAbove: { overall: 45, vocabulary: 50, grammar: 50 } }), 'p45', 'P1'));
  check('alternatives are the other two programs, each with a reason key', JSON.stringify(R.alternatives('p30', ['p20', 'p30', 'p45'])) === JSON.stringify([{ programCode: 'p20', reasonKey: 'learning.rec.alt.p20' }, { programCode: 'p45', reasonKey: 'learning.rec.alt.p45' }]));
  check('deadline days: today = 0, tomorrow = 1, none = null', R.deadlineDays(TODAY, TODAY) === 0 && R.deadlineDays(addDays(TODAY, 1), TODAY) === 1 && R.deadlineDays(null, TODAY) === null);

  section('0b. placement rules (pure)');
  const it = (unit, v, w = 1) => ({ unit, v, w });
  const rep = (unit, right, total) => Array.from({ length: total }, (_, i) => it(unit, i < right ? 1 : 0));
  const pl = RULES.placement;
  check('3 of 3 right credits a unit', JSON.stringify(P.creditedUnits(rep('GREET', 3, 3), pl)) === '["GREET"]');
  check('2 items only: never credited (needs 3)', P.creditedUnits(rep('GREET', 2, 2), pl).length === 0);
  check('3 items, 2 right (67 per cent): not credited', P.creditedUnits(rep('GREET', 2, 3), pl).length === 0);
  check('4 items, 3 right (75 per cent): not credited', P.creditedUnits(rep('GREET', 3, 4), pl).length === 0);
  check('5 items, 4 right (80 per cent exactly): credited', P.creditedUnits(rep('GREET', 4, 5), pl).length === 1);
  check('weights count: 3 right of weight 1 and 1 wrong of weight 2 = 60 per cent: not credited', P.creditedUnits([it('GREET', 1), it('GREET', 1), it('GREET', 1), it('GREET', 0, 2)], pl).length === 0);
  check('a unit that placement may not credit (OPENCONV) is never credited', P.creditedUnits(rep('OPENCONV', 5, 5), pl).length === 0);
  check('a unit the release does not teach is never credited', P.creditedUnits(rep('FOOD', 5, 5), pl, new Set(['GREET'])).length === 0 && P.creditedUnits(rep('FOOD', 5, 5), pl).length === 1);
  check('items not graded (v null, e.g. unmeasured read-aloud) are not counted', P.creditedUnits([...rep('GREET', 2, 2), it('GREET', null, 1)], pl).length === 0);
  check('the thresholds come from the rules argument', P.creditedUnits(rep('GREET', 2, 2), { ...pl, minItemsPerUnit: 2 }).length === 1);
  const card = (day, type, refs, milestone = null) => ({ day, type, milestone, unitRefs: refs.map(([unit, role]) => ({ unit, role })) });
  const cards = [
    card(1, 'LESSON', [['GREET', 'primary']]), card(2, 'LESSON', [['GREET', 'primary'], ['PERSON', 'primary']]), card(3, 'LESSON', [['GREET', 'primary'], ['FOOD', 'primary']]),
    card(4, 'LESSON', [['GREET', 'review']]), card(5, 'LESSON', []), card(9, 'REVIEW_STAGE', [['GREET', 'primary']], { key: 'stage1' }), card(45, 'FINAL', [['GREET', 'primary']], { key: 'final' }),
    card(6, 'LESSON_CHECKPOINT', [['GREET', 'primary']], { key: 'cp1' }), card(7, 'LESSON', [['GREET', 'primary']], { key: 'x' }), card(8, 'REVISION_CATCHUP', [['GREET', 'primary']]),
  ];
  const seqs = P.creditedSeqs(cards, ['GREET', 'PERSON']);
  check('a day is credited only if it is a plain LESSON and all its PRIMARY units are credited', JSON.stringify(seqs) === '[1,2]', seqs);
  check('never a stage, checkpoint, final, repair or milestone day; never a day with no primary unit', ![3, 4, 5, 6, 7, 8, 9, 45].some((d) => seqs.includes(d)));
}

try {
  const db = await learningDb();
  const s = await learningServer(PORT(0), db, { BOLO_TEST_NOW: NOW });
  const post = (u, url, body) => call(s, u.token, 'POST', url, body);
  const get = (u, url) => call(s, u.token, 'GET', url);
  const rec = (u, body) => post(u, '/api/programs/recommend', { lang: 'en', goal: 'daily', minutesPerDay: 40, ...body });
  const enroll = (u, programCode, extra = {}) => post(u, '/api/enrollments', { lang: 'en', programCode, goal: 'daily', minutesPerDay: 40, recommendation: { ruleId: 'P5', recommended: 'p30' }, ...extra });
  const days = (id) => q(db, 'SELECT * FROM DB.enrollment_days WHERE enrollment_id = ? ORDER BY seq', [id]);
  // crafted scored initial assessments (exact items, so credit rules are exact; the random bank pick is not needed here)
  const craft = async (u, items, scores, status = 'scored', kind = 'initial', lang = 'en') => {
    const r = await q(db, "INSERT INTO DB.assessments (mobile, enrollment_id, lang, kind, attempt_no, status, items, scores, rubric_state, started_at, scored_at, version) VALUES (?,NULL,?,?,1,?,?,?, 'none', NOW(3), NOW(3), 1)", [u.mobile, lang, kind, status, JSON.stringify(items), scores ? JSON.stringify(scores) : null]);
    return r.insertId;
  };
  const mk = (unit, v, n, skill = 'vocabulary') => Array.from({ length: n }, (_, i) => ({ code: `X-${unit}-${i}-${Math.random().toString(36).slice(2, 6)}`, kind: 'vocab_mcq', skill, unit, difficulty: 1, want: 1, slot: 0, answered: true, v: typeof v === 'function' ? v(i) : v, w: 1 }));
  const HIGH = { overall: 70, vocabulary: 80, grammar: 75, listening: 70, speaking: null, pronunciation: 60, communication: null };

  // ============================================================ 1. GET /api/programs
  section('1. GET /api/programs: only published releases, text in the explain language');
  const U1 = await adult(s);
  {
    check('no token = 401, no age = 403', (await call(s, '', 'GET', '/api/programs?lang=en')).status === 401 && (await get(await signIn(s), '/api/programs?lang=en')).status === 403);
    const r = await get(U1, '/api/programs?lang=en');
    check('three programs p20, p30, p45 with the 8.1 fields', r.status === 200 && r.json.lang === 'en' && r.json.programs.map((p) => p.code).join() === 'p20,p30,p45' && ['label', 'badge', 'durationDays', 'dailyMinutes', 'goalText', 'phases', 'milestoneDays', 'gating', 'releaseId'].every((k) => k in r.json.programs[0]), r.raw.slice(0, 300));
    const by = Object.fromEntries(r.json.programs.map((p) => [p.code, p]));
    check('duration, gating and badge per path', by.p20.durationDays === 20 && by.p30.durationDays === 30 && by.p45.durationDays === 45 && by.p20.gating === 'soft' && by.p30.gating === 'soft' && by.p45.gating === 'hard' && by.p20.badge === 'INTENSIVE' && by.p30.badge === 'RECOMMENDED' && by.p45.badge === 'COMPLETE');
    check('milestone days: p20 5 10 15 20, p30 6 13 17 20 28 30, p45 9 18 27 36 45', by.p20.milestoneDays.join() === '5,10,15,20' && by.p30.milestoneDays.join() === '6,13,17,20,28,30' && by.p45.milestoneDays.join() === '9,18,27,36,45', Object.values(by).map((p) => p.milestoneDays.join()));
    check('daily minutes 55 / 40 / 30 target', by.p20.dailyMinutes.target === 55 && by.p30.dailyMinutes.target === 40 && by.p45.dailyMinutes.target === 30);
    check('the label is in the learner\'s explain language (default Hindi)', /[ऀ-ॿ]/.test(by.p30.label), by.p30.label);
    const pr = await call(s, U1.token, 'PUT', '/api/learner/profile', { version: 1, explainLang: 'en' });
    const r2 = await get(U1, '/api/programs');
    check('after the profile says English: English label, and the lang defaults to the profile target language', pr.status === 200 && r2.json.lang === 'en' && r2.json.programs.find((p) => p.code === 'p30').label === '30-Day Balanced Learning', r2.raw.slice(0, 200));
    const fr = await get(U1, '/api/programs?lang=fr');
    check('a language with no published release has no programs (an empty list, not an error)', fr.status === 200 && fr.json.programs.length === 0, fr);
    check('an unknown language = 400', (await get(U1, '/api/programs?lang=zz')).status === 400);
    await q(db, "UPDATE DB.content_releases SET status = 'draft' WHERE program_code = 'p20'");
    const dr = await get(U1, '/api/programs?lang=en');
    await q(db, "UPDATE DB.content_releases SET status = 'published' WHERE program_code = 'p20'");
    check('a draft release is not offered', dr.json.programs.map((p) => p.code).join() === 'p30,p45', dr.json.programs.map((p) => p.code));
  }

  // ============================================================ 2. recommendation over HTTP
  section('2. POST /api/programs/recommend over HTTP: every rule, alternatives, no starting point');
  {
    const U = await adult(s);
    const cases = [
      ['P2', { minutesPerDay: 20 }, 'p45', 'low'], ['P3', { minutesPerDay: 50, deadlineOn: addDays(TODAY, 10) }, 'p20'], ['P4', { goal: 'work', minutesPerDay: 40 }, 'p45'],
      ['P4', { minutesPerDay: 40, deadlineOn: addDays(TODAY, 60) }, 'p45'], ['P5', { minutesPerDay: 40 }, 'p30'], ['P5', { minutesPerDay: 30, deadlineOn: addDays(TODAY, 30) }, 'p30'],
      ['P6', { minutesPerDay: 60 }, 'p30'], ['P6', { minutesPerDay: 45, deadlineOn: addDays(TODAY, 22) }, 'p30'], ['P7', { minutesPerDay: 15 }, 'p45'],
      ['default', { minutesPerDay: 40, deadlineOn: addDays(TODAY, 10) }, 'p30'], ['P3', { minutesPerDay: 45, deadlineOn: addDays(TODAY, 21) }, 'p20'], ['P6', { minutesPerDay: 45, deadlineOn: addDays(TODAY, 41) }, 'p30'],
      ['P4', { minutesPerDay: 45, deadlineOn: addDays(TODAY, 42) }, 'p45'],
    ];
    const out = [];
    for (const [ruleId, body, program] of cases) {
      if (body.minutesPerDay === 20 && ruleId === 'P2') continue;       // P2 needs an assessment: below
      const r = await rec(U, body);
      out.push(`${ruleId}:${r.json.ruleId}/${r.json.programCode}`);
      const alt = (r.json.alternatives || []).map((a) => a.programCode).sort().join();
      const wantAlt = ['p20', 'p30', 'p45'].filter((p) => p !== program).join();
      if (!(r.status === 200 && r.json.ruleId === ruleId && r.json.programCode === program && r.json.reasonKey === `learning.rec.reason.${ruleId}` && r.json.noStartingPoint === true && alt === wantAlt && r.json.alternatives.every((a) => a.reasonKey) && Array.isArray(r.json.explain) && r.json.explain.includes('learning.rec.explain.no_start'))) check(`rule ${ruleId} ${JSON.stringify(body)}`, false, r.raw);
    }
    check('every time-rule case (P3, P4, P5, P6, P7, default and the boundaries) answers the expected program, rule, reason, 2 alternatives and "no starting point"', !T.st.fails.some((f) => f.startsWith('rule ')), out.join(' '));
    const U2 = await adult(s);
    const lowA = await craft(U2, [...mk('GREET', 0, 4, 'vocabulary')], { overall: 5, vocabulary: 0, grammar: 0, listening: 0, speaking: null, pronunciation: 20, communication: null });
    const p2 = await rec(U2, { minutesPerDay: 20, assessmentId: lowA });
    check('P2: a very low estimated start (overall 5) with 20 minutes = p45 and a real starting point', p2.status === 200 && p2.json.ruleId === 'P2' && p2.json.programCode === 'p45' && p2.json.noStartingPoint === false && p2.json.explain.includes('learning.rec.explain.estimated'), p2.raw);
    const p2b = await rec(U2, { minutesPerDay: 40, assessmentId: lowA });
    check('the same low start with 40 minutes falls to the time rules (P5)', p2b.json.ruleId === 'P5' && p2b.json.noStartingPoint === false, p2b.raw);
    const hiA = await craft(U2, [...mk('GREET', 1, 4), ...mk('PERSON', 1, 3), ...mk('ROUTINE', (i) => (i < 2 ? 1 : 0), 3)], HIGH);
    const p1 = await rec(U2, { minutesPerDay: 40, assessmentId: hiA });
    check('P1: overall 70, vocabulary 80, grammar 75 = p45 with a placement preview', p1.status === 200 && p1.json.ruleId === 'P1' && p1.json.programCode === 'p45' && p1.json.reasonKey === 'learning.rec.reason.P1' && p1.json.explain.includes('learning.rec.explain.placement'), p1.raw);
    check('the placement preview lists the credited units (GREET 4 of 4, PERSON 3 of 3; ROUTINE 2 of 3 is not)', JSON.stringify(p1.json.placementPreview) === '{"creditedUnits":["GREET","PERSON"]}', p1.json.placementPreview);
    const midA = await craft(U2, mk('GREET', 1, 4), { overall: 55, vocabulary: 60, grammar: 55, listening: 55, speaking: null, pronunciation: 50, communication: null });
    const p1x = await rec(U2, { minutesPerDay: 40, assessmentId: midA });
    check('overall 55 is under the P1 line: time rules (P5), start is known', p1x.json.ruleId === 'P5' && p1x.json.noStartingPoint === false, p1x.raw);
    const partA = await craft(U2, mk('GREET', 1, 4), { overall: 80, vocabulary: 80, grammar: 80, listening: 80, speaking: null, pronunciation: 80, communication: null }, 'partial');
    check('a partial assessment (rubric down) still gives a starting point from the measured skills', (await rec(U2, { minutesPerDay: 40, assessmentId: partA })).json.ruleId === 'P1');
    const noOverall = await craft(U2, mk('GREET', 1, 2), { overall: null, listening: 100, vocabulary: 100, speaking: null, grammar: null, pronunciation: null, communication: null });
    check('an assessment with fewer than 4 skills measured has no overall = no starting point', (await rec(U2, { minutesPerDay: 40, assessmentId: noOverall })).json.noStartingPoint === true);
    const openA = await craft(U2, mk('GREET', 1, 2), null, 'in_progress');
    const op = await rec(U2, { minutesPerDay: 40, assessmentId: openA });
    check('an assessment still in progress = 422 ASSESSMENT_NOT_READY', op.status === 422 && op.json.error === 'ASSESSMENT_NOT_READY', op);
    const U3 = await adult(s);
    check('another learner\'s assessment id = 404', (await rec(U3, { assessmentId: hiA })).status === 404);
    check('an assessment of another language = 400', (await rec(U2, { lang: 'fr', assessmentId: hiA })).status === 400);
    const wrongKind = await craft(U2, mk('GREET', 1, 3), HIGH, 'scored', 'checkpoint');
    check('only an initial assessment can be used = 400', (await rec(U2, { assessmentId: wrongKind })).status === 400);
    // validation
    const bads = [
      ['minutes 9', { minutesPerDay: 9 }], ['minutes 121', { minutesPerDay: 121 }], ['minutes as text', { minutesPerDay: '40' }], ['minutes 40.5', { minutesPerDay: 40.5 }], ['minutes missing', { minutesPerDay: undefined }],
      ['goal unknown', { goal: 'fun' }], ['goal missing', { goal: undefined }], ['lang unknown', { lang: 'zz' }], ['deadline in the past', { deadlineOn: addDays(TODAY, -1) }], ['deadline not a date', { deadlineOn: '2026-13-40' }],
      ['deadline wrong format', { deadlineOn: '11/12/2026' }], ['learnerType unknown', { learnerType: 'wizard' }], ['assessmentId as text', { assessmentId: '5' }],
    ];
    const failed = [];
    for (const [name, body] of bads) { const r = await rec(U3, body); if (r.status !== 400) failed.push(`${name}:${r.status}`); }
    check('bad input = 400 (minutes 9, 121, text, fraction, missing; goal; lang; past or bad deadline; learnerType; assessmentId as text)', failed.length === 0, failed.join(' '));
    check('a good learnerType and a deadline of today are accepted', (await rec(U3, { learnerType: 'student', deadlineOn: TODAY })).status === 200);
    check('a body that is not an object = 400', (await call(s, U3.token, 'POST', '/api/programs/recommend', 'oops')).status === 400);
    check('the body mobile and any extra field are ignored', (await rec(U3, { mobile: '9000012345', foo: 1 })).status === 200);
    const fr = await rec(U3, { lang: 'fr' });
    check('a language with no published release = 422 NO_PROGRAM', fr.status === 422 && fr.json.error === 'NO_PROGRAM', fr);
    await q(db, "UPDATE DB.content_releases SET status = 'draft' WHERE program_code = 'p45'");
    const np = await rec(U3, { minutesPerDay: 20 });
    const alts = await rec(U3, { minutesPerDay: 40 });
    await q(db, "UPDATE DB.content_releases SET status = 'published' WHERE program_code = 'p45'");
    check('recommended path has no published release = 422 NO_PROGRAM; alternatives list only what exists', np.status === 422 && np.json.error === 'NO_PROGRAM' && alts.json.alternatives.map((a) => a.programCode).join() === 'p20', [np.raw, alts.raw]);
    check('no token = 401', (await call(s, '', 'POST', '/api/programs/recommend', {})).status === 401);
    const L = await adult(s);
    const codes = [];
    for (let i = 0; i < 31; i++) codes.push((await rec(L, {})).status);
    check('rate limit: 30 per minute per account, the 31st is 429', codes.slice(0, 30).every((c) => c === 200) && codes[30] === 429, codes.join(','));
    check('the limit is per account (another learner is not blocked)', (await rec(U3, {})).status === 200);
  }

  // ============================================================ 3. learner profile
  section('3. learner profile routes');
  {
    const U = await adult(s);
    const g = await get(U, '/api/learner/profile');
    check('GET creates the profile with defaults and version 1', g.status === 200 && g.json.profile.explainLang === 'hi' && g.json.profile.targetLang === 'en' && g.json.profile.goal === 'daily' && g.json.profile.version === 1 && g.json.profile.selfLevel === null && g.json.profile.aiLevel === null && g.json.activeEnrollmentId === null && g.json.history.length === 0, g.raw);
    check('skills are the six keys, all null (not measured)', JSON.stringify(Object.keys(g.json.profile.skills).sort()) === '["communication","grammar","listening","pronunciation","speaking","vocabulary"]' && Object.values(g.json.profile.skills).every((v) => v === null));
    check('prefs have their defaults', JSON.stringify(g.json.profile.prefs) === '{"cameraOk":false,"micOk":false,"retentionDays":30,"tutorSpeed":"normal","hints":"off"}', g.json.profile.prefs);
    check('the answer never holds the mobile number', !new RegExp(U.mobile).test(g.raw));
    const put = (body) => call(s, U.token, 'PUT', '/api/learner/profile', body);
    const p1 = await put({ version: 1, goal: 'work', learnerType: 'student', minutesPerDay: 35, deadlineOn: '2027-01-31', selfLevel: 'A2', explainLang: 'ta', prefs: { micOk: true, retentionDays: 14, tutorSpeed: 'slow', hints: 'private' }, mobile: '9000099999', junk: 1 });
    check('PUT changes the fields, bumps the version, ignores unknown fields and a body mobile', p1.status === 200 && p1.json.profile.goal === 'work' && p1.json.profile.learnerType === 'student' && p1.json.profile.minutesPerDay === 35 && p1.json.profile.deadlineOn === '2027-01-31' && p1.json.profile.selfLevel === 'A2' && p1.json.profile.explainLang === 'ta' && p1.json.profile.version === 2 && p1.json.profile.prefs.micOk === true && p1.json.profile.prefs.cameraOk === false && p1.json.profile.prefs.retentionDays === 14, p1.raw);
    check('the profile is stored under the token mobile only', (await q(db, 'SELECT COUNT(*) AS n FROM DB.learner_profiles WHERE mobile = ?', ['9000099999']))[0].n === 0);
    check('self level and AI level are separate columns (self A2, ai level still empty)', p1.json.profile.aiLevel === null);
    const stale = await put({ version: 1, goal: 'travel' });
    check('a stale version = 409 CONFLICT and nothing changes', stale.status === 409 && stale.json.error === 'CONFLICT' && (await get(U, '/api/learner/profile')).json.profile.goal === 'work', stale);
    check('two parallel PUTs with the same version: one wins, one 409', await (async () => { const cur = (await get(U, '/api/learner/profile')).json.profile.version; const rs = await Promise.all([put({ version: cur, goal: 'daily' }), put({ version: cur, goal: 'study' })]); return rs.map((r) => r.status).sort().join() === '200,409'; })());
    check('no version = 400', (await put({ goal: 'daily' })).status === 400);
    const Ub = await adult(s);                                                     // the refused calls use their own account (PUT is limited to 20 per minute per account)
    const putB = (body) => call(s, Ub.token, 'PUT', '/api/learner/profile', body);
    const cur = (await get(Ub, '/api/learner/profile')).json.profile.version;
    const bads = [{ goal: 'fun' }, { learnerType: 'king' }, { minutesPerDay: 5 }, { minutesPerDay: 500 }, { minutesPerDay: '30' }, { deadlineOn: 'tomorrow' }, { selfLevel: 'Z9' }, { explainLang: 'xx' }, { explainLang: 'fr' }, { targetLang: 'zz' },
      { prefs: 'x' }, { prefs: { retentionDays: 3 } }, { prefs: { retentionDays: 91 } }, { prefs: { tutorSpeed: 'fast' } }, { prefs: { hints: 'always' } }, { prefs: { cameraOk: 'yes' } }];
    const bad = [];
    for (const b of bads) { const r = await putB({ version: cur, ...b }); if (r.status !== 400) bad.push(`${JSON.stringify(b)}:${r.status}`); }
    check('bad values are refused with 400 (goal, learnerType, minutes range and type, date, level, languages, every pref)', bad.length === 0, bad.join(' '));
    check('after the refused calls nothing changed (version the same)', (await get(Ub, '/api/learner/profile')).json.profile.version === cur);
    const clear = await putB({ version: cur, minutesPerDay: null, deadlineOn: null, selfLevel: null, learnerType: '' });
    check('minutes, deadline, self level and learner type can be cleared', clear.status === 200 && clear.json.profile.minutesPerDay === null && clear.json.profile.deadlineOn === null && clear.json.profile.selfLevel === null && clear.json.profile.learnerType === '', clear.raw);
    const other = await adult(s);
    check('another account has its own profile, untouched', (await get(other, '/api/learner/profile')).json.profile.goal === 'daily');
    check('no token = 401', (await call(s, '', 'GET', '/api/learner/profile')).status === 401);
    check('PUT without sign-in = 401', (await call(s, '', 'PUT', '/api/learner/profile', { version: 1 })).status === 401);
  }

  // ============================================================ 4. enrollment: 20 / 30 / 45 rows
  section('4. enrollment create: exactly 20 / 30 / 45 rows, milestone days, gates, one active per language');
  const MS = { p20: { 5: 'cp1', 10: 'cp2', 15: 'cp3', 20: 'final' }, p30: { 6: 'cp1', 13: 'cp2', 17: 'lc1', 20: 'cp3', 28: 'repair', 30: 'final' }, p45: { 9: 'stage1', 18: 'stage2', 27: 'stage3', 36: 'stage4', 45: 'final' } };
  const TYPES = { p20: { 5: 'LESSON_CHECKPOINT', 10: 'LESSON_CHECKPOINT', 15: 'LESSON_CHECKPOINT', 20: 'FINAL' }, p30: { 6: 'LESSON_CHECKPOINT', 13: 'LESSON_CHECKPOINT', 17: 'LESSON_CHECKPOINT', 20: 'LESSON_CHECKPOINT', 28: 'REVISION_CATCHUP', 30: 'FINAL' }, p45: { 9: 'REVIEW_STAGE', 18: 'REVIEW_STAGE', 27: 'REVIEW_STAGE', 36: 'REVIEW_STAGE', 45: 'FINAL' } };
  const GATES = { p20: ['cp1:5:soft', 'cp2:10:soft', 'cp3:15:soft', 'final:20:soft'], p30: ['cp1:6:soft', 'cp2:13:soft', 'lc1:17:soft', 'cp3:20:soft', 'final:30:soft'], p45: ['stage1:9:hard', 'stage2:18:hard', 'stage3:27:hard', 'stage4:36:hard', 'final:45:hard'] };
  const created = {};
  for (const [code, n] of [['p20', 20], ['p30', 30], ['p45', 45]]) {
    const U = await adult(s);
    const r = await enroll(U, code, { goal: 'travel', minutesPerDay: 40, deadlineOn: '2027-01-15', recommendation: { ruleId: 'P5', recommended: 'p30' } });
    created[code] = { U, id: r.json.enrollmentId };
    check(`${code}: 200 with enrollmentId, program, start today, end ${n - 1} days later, ${n} days, firstSeq 1`, r.status === 200 && r.json.programCode === code && r.json.startedOn === TODAY && r.json.plannedEnd === addDays(TODAY, n - 1) && r.json.daysTotal === n && r.json.firstSeq === 1 && !('placement' in r.json), r.raw);
    const rows = await days(r.json.enrollmentId);
    check(`${code}: exactly ${n} day rows, day_no 1..${n}, no gap, no duplicate, seq = day_no`, rows.length === n && rows.every((x, i) => x.day_no === i + 1 && x.seq === i + 1 && x.kind === 'program'), rows.length);
    check(`${code}: every row planned, one calendar day each from today`, rows.every((x, i) => x.state === 'planned' && x.planned_on === addDays(TODAY, i)), rows.slice(0, 3).map((x) => x.planned_on));
    const ms = Object.fromEntries(rows.filter((x) => x.day_type !== 'LESSON').map((x) => [x.day_no, x.day_type]));
    const wantTypes = { ...TYPES[code] };
    check(`${code}: milestone days exactly ${Object.keys(wantTypes).join(', ')} with the right day type, and no other non-LESSON day`, JSON.stringify(ms) === JSON.stringify(wantTypes), ms);
    const gates = (await q(db, 'SELECT * FROM DB.enrollment_gates WHERE enrollment_id = ? ORDER BY day_no', [r.json.enrollmentId])).map((g) => `${g.gate_key}:${g.day_no}:${g.gate_type}`);
    check(`${code}: gates ${GATES[code].join(' ')} (repair is a lesson day, not a gate), all pending`, JSON.stringify(gates) === JSON.stringify(GATES[code]) && (await q(db, "SELECT COUNT(*) AS n FROM DB.enrollment_gates WHERE enrollment_id = ? AND status <> 'pending'", [r.json.enrollmentId]))[0].n === 0, gates);
    const e = (await q(db, 'SELECT * FROM DB.enrollments WHERE id = ?', [r.json.enrollmentId]))[0];
    const recj = typeof e.recommendation === 'string' ? JSON.parse(e.recommendation) : e.recommendation;
    check(`${code}: enrollment row: active, days_total ${n}, goal, minutes, deadline, dates, release pinned, recommendation copied, no placement`, e.status === 'active' && e.days_total === n && e.goal === 'travel' && e.minutes_per_day === 40 && e.deadline_on === '2027-01-15' && e.started_on === TODAY && e.planned_end === addDays(TODAY, n - 1) && e.release_id > 0 && e.learning_days_done === 0 && e.extension_days === 0 && e.version === 1 && e.placement === null && recj.ruleId === 'P5' && recj.recommended === 'p30' && recj.chosen === code && recj.reasonKey === 'learning.rec.reason.P5', { e, recj });
    const adj = await q(db, 'SELECT rule_key, reason_code, msg_key FROM DB.plan_adjustments WHERE enrollment_id = ?', [r.json.enrollmentId]);
    check(`${code}: one plan_adjustments row RECOMMEND`, adj.length === 1 && adj[0].rule_key === 'RECOMMEND' && adj[0].reason_code === 'P5' && adj[0].msg_key === 'learning.adj.recommend', adj);
    const prof = (await get(U, '/api/learner/profile')).json;
    check(`${code}: the learner profile took goal, minutes and deadline; the active enrollment id is reported`, prof.profile.goal === 'travel' && prof.profile.minutesPerDay === 40 && prof.profile.deadlineOn === '2027-01-15' && prof.activeEnrollmentId === r.json.enrollmentId, prof);
  }
  {
    const { U, id } = created.p30;
    const second = await enroll(U, 'p20');
    check('a second enrollment for the same language = 409 ACTIVE_EXISTS with the existing id', second.status === 409 && second.json.error === 'ACTIVE_EXISTS' && second.json.enrollmentId === id, second);
    const same = await enroll(U, 'p30');
    check('the same path again = 409 too', same.status === 409);
    check('nothing was written by the refused calls (one enrollment, 30 rows)', (await q(db, 'SELECT COUNT(*) AS n FROM DB.enrollments WHERE mobile = ?', [U.mobile]))[0].n === 1 && (await q(db, 'SELECT COUNT(*) AS n FROM DB.enrollment_days WHERE enrollment_id IN (SELECT id FROM DB.enrollments WHERE mobile = ?)', [U.mobile]))[0].n === 30);
    let dbErr = '';
    try { await q(db, "INSERT INTO DB.enrollments (mobile, program_code, release_id, target_lang, explain_lang, goal, minutes_per_day, started_on, planned_end, status, days_total, created_at, updated_at) VALUES (?, 'p20', 1, 'en', 'hi', 'daily', 40, '2026-12-11', '2026-12-30', 'active', 20, NOW(3), NOW(3))", [U.mobile]); } catch (e) { dbErr = e.code; }
    check('the database itself refuses a second active enrollment (unique key ux_one_active)', dbErr === 'ER_DUP_ENTRY', dbErr);
    await q(db, "UPDATE DB.enrollments SET status = 'paused' WHERE id = ?", [id]);
    check('a paused enrollment still blocks a new one for that language', (await enroll(U, 'p20')).status === 409);
    await q(db, "UPDATE DB.enrollments SET status = 'stopped' WHERE id = ?", [id]);
    const again = await enroll(U, 'p20');
    check('after the old one is stopped a new enrollment is allowed (history stays)', again.status === 200 && (await q(db, 'SELECT COUNT(*) AS n FROM DB.enrollments WHERE mobile = ?', [U.mobile]))[0].n === 2, again);
    const V = await adult(s);
    const par = await Promise.all([enroll(V, 'p30'), enroll(V, 'p45')]);
    check('two parallel creates for one learner: exactly one 200 and one 409, and exactly one set of rows', par.map((r) => r.status).sort().join() === '200,409' && (await q(db, 'SELECT COUNT(*) AS n FROM DB.enrollments WHERE mobile = ?', [V.mobile]))[0].n === 1, par.map((r) => r.raw));
    const okId = par.find((r) => r.status === 200).json.enrollmentId;
    check('and no orphan day rows from the loser', (await q(db, 'SELECT COUNT(DISTINCT enrollment_id) AS n FROM DB.enrollment_days WHERE enrollment_id IN (SELECT id FROM DB.enrollments WHERE mobile = ?)', [V.mobile]))[0].n === 1 && okId > 0);
  }

  section('4b. enrollment validation, start day, release problems');
  {
    const U = await adult(s);
    const base = { lang: 'en', programCode: 'p30', goal: 'daily', minutesPerDay: 40, recommendation: { ruleId: 'P5', recommended: 'p30' } };
    const bads = [
      ['programCode unknown', { programCode: 'p99' }, 400], ['programCode missing', { programCode: undefined }, 400], ['lang unknown', { lang: 'zz' }, 400], ['minutes 9', { minutesPerDay: 9 }, 400], ['minutes text', { minutesPerDay: '40' }, 400],
      ['goal unknown', { goal: 'fun' }, 422], ['goal missing', { goal: undefined }, 422], ['deadline past', { deadlineOn: addDays(TODAY, -3) }, 400], ['deadline bad', { deadlineOn: 'soon' }, 400], ['startOn bad', { startOn: 'next week' }, 400],
      ['recommendation missing', { recommendation: undefined }, 400], ['recommendation rule bad', { recommendation: { ruleId: 'Z9', recommended: 'p30' } }, 400], ['recommendation program bad', { recommendation: { ruleId: 'P5', recommended: 'p99' } }, 400],
      ['assessment id as text', { initialAssessmentId: '4' }, 400], ['assessment id 0', { initialAssessmentId: 0 }, 400], ['no content for the language', { lang: 'fr' }, 422],
    ];
    const bad = [];
    let Ux = U; let nx = 0;                                                        // create is limited to 20 per minute per account: rotate accounts
    for (const [name, patch, want] of bads) { if (++nx % 7 === 0) Ux = await adult(s); const r = await post(Ux, '/api/enrollments', { ...base, ...patch }); if (r.status !== want) bad.push(`${name}:${r.status}`); }
    check('bad input answers 400 (GOAL_BAD is 422), a language without a release 422', bad.length === 0, bad.join(' '));
    check('GOAL_BAD and CONTENT_NOT_READY carry their error codes', (await post(U, '/api/enrollments', { ...base, goal: 'fun' })).json.error === 'GOAL_BAD' && (await post(U, '/api/enrollments', { ...base, lang: 'fr' })).json.error === 'CONTENT_NOT_READY');
    check('after all those refusals the learner has no enrollment', (await q(db, 'SELECT COUNT(*) AS n FROM DB.enrollments WHERE mobile = ?', [U.mobile]))[0].n === 0);
    check('no token = 401; no age = 403', (await call(s, '', 'POST', '/api/enrollments', base)).status === 401 && (await post(await signIn(s), '/api/enrollments', base)).status === 403);
    await q(db, "UPDATE DB.content_releases SET status = 'draft' WHERE program_code = 'p30'");
    const nr = await post(U, '/api/enrollments', base);
    await q(db, "UPDATE DB.content_releases SET status = 'published' WHERE program_code = 'p30'");
    check('a path with no published release = 422 CONTENT_NOT_READY', nr.status === 422 && nr.json.error === 'CONTENT_NOT_READY', nr);
    await q(db, "UPDATE DB.program_days SET day_no = day_no + 100 WHERE program_code = 'p30' AND day_no = 30");
    const broken = await post(U, '/api/enrollments', base);
    await q(db, "UPDATE DB.program_days SET day_no = day_no - 100 WHERE program_code = 'p30' AND day_no = 130");
    check('day cards that are not exactly 1..30 = 422 CONTENT_NOT_READY and nothing is written', broken.status === 422 && (await q(db, 'SELECT COUNT(*) AS n FROM DB.enrollments WHERE mobile = ?', [U.mobile]))[0].n === 0, broken);
    const tom = await post(U, '/api/enrollments', { ...base, startOn: 'tomorrow' });
    check('startOn tomorrow starts one day later', tom.status === 200 && tom.json.startedOn === addDays(TODAY, 1) && tom.json.plannedEnd === addDays(TODAY, 30), tom);
    const rows = await days(tom.json.enrollmentId);
    check('tomorrow start: day 1 is dated tomorrow, day 30 on the end date', rows[0].planned_on === addDays(TODAY, 1) && rows[29].planned_on === addDays(TODAY, 30));
    const cur = await get(U, '/api/enrollments/current?lang=en');
    check('current: today\'s lesson is day 1, nothing is behind', cur.json.enrollment.todaySeq === 1 && cur.json.enrollment.behind === 0 && cur.json.catchupRequired === false, cur.json);
  }

  // ============================================================ 5. current enrollment and roadmap
  section('5. current enrollment and roadmap (reading)');
  {
    const { U, id } = created.p30;
    const nope = await adult(s);
    const cur0 = await get(nope, '/api/enrollments/current?lang=en');
    check('no enrollment = { enrollment: null }', cur0.status === 200 && cur0.json.enrollment === null, cur0);
    const stopped = await get(U, '/api/enrollments/current?lang=en');
    check('current ignores a stopped one and shows the newer p20', stopped.json.enrollment.programCode === 'p20', stopped.json);
    await q(db, "UPDATE DB.enrollments SET status = 'stopped' WHERE mobile = ? AND status = 'active'", [U.mobile]);
    await q(db, "UPDATE DB.enrollments SET status = 'active' WHERE id = ?", [id]);
    const cur = await get(U, '/api/enrollments/current');
    check('current (language from the profile): the fields of 8.2', cur.status === 200 && cur.json.enrollment.id === id && cur.json.enrollment.programCode === 'p30' && cur.json.enrollment.status === 'active' && cur.json.enrollment.startedOn === TODAY && cur.json.enrollment.plannedEnd === addDays(TODAY, 29) && cur.json.enrollment.daysTotal === 30 && cur.json.enrollment.extensionDays === 0 && cur.json.enrollment.learningDaysDone === 0 && cur.json.enrollment.todaySeq === 1 && cur.json.enrollment.behind === 0 && cur.json.enrollment.version === 1 && cur.json.catchupRequired === false, cur.json);
    check('current has no internal fields', !('_behind' in cur.json.enrollment));
    check('current for a language with no enrollment = null; unknown language = 400', (await get(U, '/api/enrollments/current?lang=fr')).json.enrollment === null && (await get(U, '/api/enrollments/current?lang=zz')).status === 400);
    const rm = await get(U, `/api/enrollments/${id}/roadmap`);
    check('roadmap: enrollment, phases, days, gates, skills, reportReady', rm.status === 200 && ['enrollment', 'phases', 'days', 'gates', 'skills', 'reportReady'].every((k) => k in rm.json), Object.keys(rm.json));
    check('roadmap has exactly 30 day entries, seq 1..30', rm.json.days.length === 30 && rm.json.days.every((d, i) => d.seq === i + 1 && d.dayNo === i + 1 && d.kind === 'program' && d.state === 'planned' && d.credited === false));
    const mk = Object.fromEntries(rm.json.days.filter((d) => d.milestoneKey).map((d) => [d.dayNo, d.milestoneKey]));
    check('roadmap milestone keys: 6 cp1, 13 cp2, 17 lc1, 20 cp3, 28 repair, 30 final', JSON.stringify(mk) === JSON.stringify(MS.p30), mk);
    check('roadmap day types: the milestone days carry their type', rm.json.days[5].type === 'LESSON_CHECKPOINT' && rm.json.days[27].type === 'REVISION_CATCHUP' && rm.json.days[29].type === 'FINAL' && rm.json.days[0].type === 'LESSON');
    check('each day has a title, a unit and a unit title in the explain language (Hindi title where the content has it)', rm.json.days.every((d) => d.title && d.unit) && /[ऀ-ॿ]/.test(rm.json.days[0].unitTitle), rm.json.days[0]);
    check('dates run one per day from today', rm.json.days.every((d, i) => d.plannedOn === addDays(TODAY, i)));
    check('phases are listed with their day numbers', rm.json.phases.length === 4 && rm.json.phases[0].days.join() === '1,2,3,4,5,6,7' && rm.json.phases[3].days[rm.json.phases[3].days.length - 1] === 30 && rm.json.phases.every((p) => p.key && p.label), rm.json.phases);
    check('gates: cp1 cp2 lc1 cp3 final, soft, pending, 0 attempts', rm.json.gates.map((g) => `${g.key}:${g.dayNo}:${g.type}:${g.status}:${g.attempts}`).join() === 'cp1:6:soft:pending:0,cp2:13:soft:pending:0,lc1:17:soft:pending:0,cp3:20:soft:pending:0,final:30:soft:pending:0', rm.json.gates);
    check('skills are all null before any assessment; no report yet', Object.values(rm.json.skills).every((v) => v === null) && rm.json.reportReady === false);
    check('the optional vision and human-partner flags are present on every day', rm.json.days.every((d) => d.optional && 'vision' in d.optional && 'humanPartner' in d.optional));
    // isolation
    const B = created.p45.U;
    check('another learner cannot read this roadmap: 404, not 403', (await get(B, `/api/enrollments/${id}/roadmap`)).status === 404);
    check('another learner cannot uncredit a day of it: 404', (await post(B, `/api/enrollments/${id}/days/1/uncredit`, {})).status === 404);
    check('another learner\'s current enrollment is their own (p45)', (await get(B, '/api/enrollments/current?lang=en')).json.enrollment.programCode === 'p45');
    check('the body or url cannot name another mobile (no such field is read)', (await post(B, '/api/enrollments', { lang: 'en', programCode: 'p20', goal: 'daily', minutesPerDay: 40, mobile: U.mobile, recommendation: { ruleId: 'P5', recommended: 'p30' } })).status === 409);
    check('an unknown enrollment id = 404; a text id = 404', (await get(U, '/api/enrollments/999999/roadmap')).status === 404 && (await get(U, '/api/enrollments/abc/roadmap')).status === 404);
    check('no token = 401 on every route', (await call(s, '', 'GET', `/api/enrollments/${id}/roadmap`)).status === 401 && (await call(s, '', 'GET', '/api/enrollments/current')).status === 401);
    check('the answers never hold a mobile number', !new RegExp(`${U.mobile}|${B.mobile}`).test(rm.raw + cur.raw));
    // behind
    await q(db, "UPDATE DB.enrollment_days SET planned_on = '2026-12-09' WHERE enrollment_id = ? AND seq = 1", [id]);
    const beh1 = await get(U, '/api/enrollments/current');
    await q(db, "UPDATE DB.enrollment_days SET planned_on = '2026-12-08' WHERE enrollment_id = ? AND seq = 2", [id]);
    const beh2 = await get(U, '/api/enrollments/current');
    await q(db, "UPDATE DB.enrollment_days SET state = 'done' WHERE enrollment_id = ? AND seq IN (1, 2)", [id]);
    const beh0 = await get(U, '/api/enrollments/current');
    check('behind counts planned program rows dated before today (1 = automatic, 2 or more = the learner must choose); done rows never count', beh1.json.enrollment.behind === 1 && beh1.json.catchupRequired === false && beh2.json.enrollment.behind === 2 && beh2.json.catchupRequired === true && beh0.json.enrollment.behind === 0 && beh0.json.enrollment.todaySeq === 3, [beh1.json, beh2.json, beh0.json]);
    await q(db, "UPDATE DB.enrollment_days SET state = 'planned', planned_on = ? WHERE enrollment_id = ? AND seq IN (1, 2)", [TODAY, id]);
    await q(db, "UPDATE DB.enrollments SET status = 'paused' WHERE id = ?", [id]);
    const paused = await get(U, '/api/enrollments/current');
    check('a paused enrollment is still the current one and has no clock (behind 0)', paused.json.enrollment.status === 'paused' && paused.json.enrollment.behind === 0);
    await q(db, "UPDATE DB.enrollments SET status = 'active' WHERE id = ?", [id]);
    const p45 = await get(B, `/api/enrollments/${created.p45.id}/roadmap`);
    check('45-day roadmap: 45 entries, stage keys on 9 18 27 36, final on 45, hard gates, five phases', p45.json.days.length === 45 && JSON.stringify(Object.fromEntries(p45.json.days.filter((d) => d.milestoneKey).map((d) => [d.dayNo, d.milestoneKey]))) === JSON.stringify(MS.p45) && p45.json.gates.every((g) => g.type === 'hard') && p45.json.phases.length === 5, p45.json.gates);
    const p20 = await get(created.p20.U, `/api/enrollments/${created.p20.id}/roadmap`);
    check('20-day roadmap: 20 entries, cp1 cp2 cp3 on 5 10 15, final on 20, four phases', p20.json.days.length === 20 && JSON.stringify(Object.fromEntries(p20.json.days.filter((d) => d.milestoneKey).map((d) => [d.dayNo, d.milestoneKey]))) === JSON.stringify(MS.p20) && p20.json.phases.length === 4, p20.json.gates);
    const lim = await adult(s); const lc = [];
    for (let i = 0; i < 61; i++) lc.push((await get(lim, '/api/enrollments/current')).status);
    check('rate limit on reads: 60 per minute, the 61st is 429', lc.slice(0, 60).every((c) => c === 200) && lc[60] === 429, lc.slice(58).join(','));
  }

  // ============================================================ 6. placement (45-day only)
  section('6. placement: credits per rule, 45-day only, never milestone days');
  {
    const p45cards = readJson('days/en/p45.days.json').days;
    const primary = (c) => c.unitRefs.filter((r) => r.role === 'primary').map((r) => r.unit);
    const expectSeqs = (credited) => p45cards.filter((c) => c.type === 'LESSON' && !c.milestone && primary(c).length && primary(c).every((u) => credited.includes(u))).map((c) => c.day);
    const U = await adult(s);
    // GREET 4 of 4, PERSON 3 of 3 credited; ROUTINE 2 of 3 and QUESTIONS 2 of 2 are not; OPENCONV 5 of 5 may not be credited by placement
    const items = [...mk('GREET', 1, 4), ...mk('PERSON', 1, 3), ...mk('ROUTINE', (i) => (i < 2 ? 1 : 0), 3), ...mk('QUESTIONS', 1, 2), ...mk('OPENCONV', 1, 5)];
    const aid = await craft(U, items, HIGH);
    const credited = ['GREET', 'PERSON'];
    const want = expectSeqs(credited);
    check('the fixture gives a meaningful test: some days are credited and some are not', want.length >= 3 && want.length < 40, want);
    const r = await enroll(U, 'p45', { initialAssessmentId: aid, recommendation: { ruleId: 'P1', recommended: 'p45' } });
    check('enrollment with placement: the response lists credited units and credited seqs, and the first open day', r.status === 200 && JSON.stringify(r.json.placement.creditedUnits) === JSON.stringify(credited) && JSON.stringify(r.json.placement.creditedSeqs) === JSON.stringify(want) && r.json.firstSeq === Math.min(...Array.from({ length: 45 }, (_, i) => i + 1).filter((d) => !want.includes(d))), r.raw);
    const rows = await days(r.json.enrollmentId);
    check('still exactly 45 rows, day_no 1..45, seq = day_no', rows.length === 45 && rows.every((x, i) => x.day_no === i + 1 && x.seq === i + 1));
    check('credited rows are in state credited with note "credited"; the others planned', rows.every((x) => (want.includes(x.day_no) ? x.state === 'credited' && x.note_key === 'credited' : x.state === 'planned')));
    check('never a milestone day: no stage, final or checkpoint row is credited', rows.filter((x) => x.state === 'credited').every((x) => x.day_type === 'LESSON') && [9, 18, 27, 36, 45].every((d) => rows[d - 1].state === 'planned'));
    check('a lesson that mixes a credited and an uncredited primary unit is not credited, and neither is a review day', rows.filter((x) => x.state === 'credited').every((x) => primary(p45cards[x.day_no - 1]).every((u) => credited.includes(u))));
    const open = rows.filter((x) => x.state !== 'credited');
    check('dates: credited rows are dated the start day; the remaining rows run one per day from the start day', rows.filter((x) => x.state === 'credited').every((x) => x.planned_on === TODAY) && open.every((x, i) => x.planned_on === addDays(TODAY, i)), open.slice(0, 3).map((x) => x.planned_on));
    check('planned_end = start + (45 - credited - 1) days and the last row (final) is not credited', r.json.plannedEnd === addDays(TODAY, 45 - want.length - 1) && rows[44].planned_on === r.json.plannedEnd);
    const tm = await q(db, 'SELECT unit_code, mastery, credited, attempts FROM DB.topic_mastery WHERE mobile = ? ORDER BY unit_code', [U.mobile]);
    check('credited units get mastery 75 and credited = 1; no other unit gets a row', JSON.stringify(tm.map((x) => `${x.unit_code}:${x.mastery}:${x.credited}:${x.attempts}`)) === '["GREET:75:1:0","PERSON:75:1:0"]', tm);
    const e = (await q(db, 'SELECT placement, initial_assessment_id FROM DB.enrollments WHERE id = ?', [r.json.enrollmentId]))[0];
    const pj = typeof e.placement === 'string' ? JSON.parse(e.placement) : e.placement;
    check('the enrollment keeps the placement JSON and the initial assessment id', JSON.stringify(pj.creditedUnits) === JSON.stringify(credited) && pj.startSeq === r.json.firstSeq && e.initial_assessment_id === aid, e);
    const adj = await q(db, 'SELECT rule_key, reason_code FROM DB.plan_adjustments WHERE enrollment_id = ?', [r.json.enrollmentId]);
    check('one plan_adjustments row PLACEMENT', adj.length === 1 && adj[0].rule_key === 'PLACEMENT' && adj[0].reason_code === 'placement_credit', adj);
    const rm = await get(U, `/api/enrollments/${r.json.enrollmentId}/roadmap`);
    check('the roadmap shows the credited days (credited true, state credited)', rm.json.days.filter((d) => d.credited).map((d) => d.seq).join() === want.join() && rm.json.days.filter((d) => d.credited).every((d) => d.state === 'credited'));
    const cur = await get(U, '/api/enrollments/current');
    check('today\'s lesson is the first day that is not credited; credited rows are not "behind"', cur.json.enrollment.todaySeq === r.json.firstSeq && cur.json.enrollment.behind === 0, cur.json);
    check('learning days done is still 0 (a credited day is not a lesson done)', cur.json.enrollment.learningDaysDone === 0);

    // uncredit
    const seq = want[0];
    const other = await adult(s);
    check('another learner cannot uncredit: 404', (await post(other, `/api/enrollments/${r.json.enrollmentId}/days/${seq}/uncredit`, {})).status === 404);
    const un = await post(U, `/api/enrollments/${r.json.enrollmentId}/days/${seq}/uncredit`, {});
    check('uncredit: the day becomes a normal planned day', un.status === 200 && un.json.ok === true && un.json.seq === seq && un.json.state === 'planned', un);
    const rows2 = await days(r.json.enrollmentId);
    const open2 = rows2.filter((x) => x.state === 'planned');
    check('after uncredit the planned rows run one per day again, end date moves by one day, still 45 rows', rows2.length === 45 && open2.every((x, i) => x.planned_on === addDays(TODAY, i)) && (await q(db, 'SELECT planned_end FROM DB.enrollments WHERE id = ?', [r.json.enrollmentId]))[0].planned_end === addDays(TODAY, 45 - want.length), open2.slice(0, 3).map((x) => x.planned_on));
    check('uncredit of a day that is not credited = 409 NOT_CREDITED', (await post(U, `/api/enrollments/${r.json.enrollmentId}/days/${seq}/uncredit`, {})).status === 409 && (await post(U, `/api/enrollments/${r.json.enrollmentId}/days/9/uncredit`, {})).json.error === 'NOT_CREDITED');
    check('uncredit of a day that does not exist = 404; text seq = 404', (await post(U, `/api/enrollments/${r.json.enrollmentId}/days/99/uncredit`, {})).status === 404 && (await post(U, `/api/enrollments/${r.json.enrollmentId}/days/x/uncredit`, {})).status === 404);
    check('the credited mastery of the unit stays', (await q(db, "SELECT COUNT(*) AS n FROM DB.topic_mastery WHERE mobile = ? AND credited = 1", [U.mobile]))[0].n === 2);

    // not for p30 / p20, not without an assessment
    for (const code of ['p30', 'p20']) {
      const V = await adult(s);
      const a = await craft(V, items, HIGH);
      const rr = await enroll(V, code, { initialAssessmentId: a });
      const rs = await days(rr.json.enrollmentId);
      check(`${code} with the same assessment: no placement, no credited row, no mastery row`, rr.status === 200 && !('placement' in rr.json) && rs.every((x) => x.state === 'planned') && (await q(db, 'SELECT COUNT(*) AS n FROM DB.topic_mastery WHERE mobile = ?', [V.mobile]))[0].n === 0 && (await q(db, 'SELECT placement, initial_assessment_id FROM DB.enrollments WHERE id = ?', [rr.json.enrollmentId]))[0].placement === null);
      check(`${code}: the initial assessment id is still attached`, (await q(db, 'SELECT initial_assessment_id FROM DB.enrollments WHERE id = ?', [rr.json.enrollmentId]))[0].initial_assessment_id === a);
    }
    const W = await adult(s);
    const noA = await enroll(W, 'p45');
    check('45-day without an assessment: no placement, all 45 days planned, end day 44 days later', noA.status === 200 && !('placement' in noA.json) && noA.json.plannedEnd === addDays(TODAY, 44) && (await days(noA.json.enrollmentId)).every((x) => x.state === 'planned'));
    // placement with nothing to credit
    const X = await adult(s);
    const lowItems = [...mk('GREET', (i) => (i < 2 ? 1 : 0), 3), ...mk('PERSON', 0, 4)];
    const xa = await craft(X, lowItems, { ...HIGH, overall: 40 });
    const xr = await enroll(X, 'p45', { initialAssessmentId: xa });
    check('an assessment that earns no credit: placement object with an empty list, nothing credited, RECOMMEND row (not PLACEMENT)', xr.status === 200 && xr.json.placement.creditedUnits.length === 0 && xr.json.placement.creditedSeqs.length === 0 && (await days(xr.json.enrollmentId)).every((x) => x.state === 'planned') && (await q(db, 'SELECT rule_key FROM DB.plan_adjustments WHERE enrollment_id = ?', [xr.json.enrollmentId]))[0].rule_key === 'RECOMMEND', xr);
    // assessment checks
    const Y = await adult(s);
    const own = await craft(Y, items, HIGH);
    const sk = await craft(Y, [], null, 'skipped');
    const inprog = await craft(Y, items, null, 'in_progress');
    const mini = await craft(Y, items, HIGH, 'scored', 'mini');
    check('another learner\'s assessment id = 404', (await enroll(Y, 'p45', { initialAssessmentId: aid })).status === 404);
    check('a skipped or in-progress assessment = 422 ASSESSMENT_NOT_READY', (await enroll(Y, 'p45', { initialAssessmentId: sk })).json.error === 'ASSESSMENT_NOT_READY' && (await enroll(Y, 'p45', { initialAssessmentId: inprog })).status === 422);
    check('an assessment that is not an initial one = 422 ASSESSMENT_NOT_READY', (await enroll(Y, 'p45', { initialAssessmentId: mini })).status === 422);
    check('an assessment that does not exist = 404', (await enroll(Y, 'p45', { initialAssessmentId: 987654 })).status === 404);
    check('a good own assessment is accepted', (await enroll(Y, 'p45', { initialAssessmentId: own })).status === 200);
    check('every refusal above left no enrollment behind except the last', (await q(db, 'SELECT COUNT(*) AS n FROM DB.enrollments WHERE mobile = ?', [Y.mobile]))[0].n === 1);
    // a unit credited twice keeps the higher mastery
    const Z = await adult(s);
    await q(db, "INSERT INTO DB.topic_mastery (mobile, lang, unit_code, mastery, attempts, high_streak, last_day_mastery, credited, last_seen_at, updated_at) VALUES (?, 'en', 'GREET', 90, 3, 1, 90, 0, NOW(3), NOW(3))", [Z.mobile]);
    const za = await craft(Z, mk('GREET', 1, 4), HIGH);
    await enroll(Z, 'p45', { initialAssessmentId: za });
    const zm = (await q(db, "SELECT mastery, credited, attempts FROM DB.topic_mastery WHERE mobile = ? AND unit_code = 'GREET'", [Z.mobile]))[0];
    check('a unit the learner already knows better than 75 keeps its higher mastery and attempts', zm.mastery === 90 && zm.attempts === 3, zm);
  }

  // ============================================================ 7. real flow: assessment -> recommend -> enroll
  section('7. one real run: initial assessment over HTTP, recommendation, enrollment with the placement it earns');
  {
    const U = await adult(s);
    const st = await call(s, U.token, 'POST', '/api/assessments', { lang: 'en', kind: 'initial' });
    let item = st.json.items[0]; const id = st.json.assessmentId;
    while (item) {
      const b = bank.get(item.code);
      const body = { code: item.code, ms: 3000 };
      if (b.options) body.choice = b.answer; else if (b.kind === 'read_aloud') body.pron = { score: 90, measured: true };
      item = (await post(U, `/api/assessments/${id}/answer`, body)).json.next;
    }
    const sub = await post(U, `/api/assessments/${id}/submit`, { clientRequestId: 'real-flow-0001' });
    const r = await rec(U, { minutesPerDay: 40, assessmentId: id });
    check('all right: scored, the recommendation uses it (P1, p45) and a placement preview is given', sub.status === 200 && sub.json.status === 'scored' && r.json.ruleId === 'P1' && r.json.programCode === 'p45' && Array.isArray(r.json.placementPreview.creditedUnits), [sub.raw, r.raw]);
    const en = await enroll(U, 'p45', { initialAssessmentId: id, recommendation: { ruleId: r.json.ruleId, recommended: r.json.programCode } });
    const rows = await days(en.json.enrollmentId);
    const cu = en.json.placement.creditedUnits;
    check('enrollment: the credited units equal the preview; credited rows follow the rule; 45 rows', en.status === 200 && JSON.stringify(cu) === JSON.stringify(r.json.placementPreview.creditedUnits) && rows.length === 45 && rows.filter((x) => x.state === 'credited').length === en.json.placement.creditedSeqs.length, [en.raw, r.json.placementPreview]);
    check('the real assessment credited at least one unit (clusters of 3 or more items per unit)', cu.length >= 1, cu);
  }
} catch (e) {
  check('the test ran to the end', false, e.stack || e.message);
} finally {
  await stopAll();
  await dropAll();
}
summary();

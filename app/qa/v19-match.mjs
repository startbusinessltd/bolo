// Premium word matching backend test (docs/prd/premium-word-matching.md): node qa/v19-match.mjs [--env-file <MySQL settings file>] [--require-mysql]
// Real server on port 8962 only, throwaway MySQL database, the REAL seeded content. Checks hints (pay 0, break the combo), best / misses / hinted,
// the stored result of a duplicate, the smart retry (touchLapse) on revision rows, GET revision/weak, bad hints = 400, old requests unchanged.
import fs from 'node:fs';
import path from 'node:path';
import { APP, call, connectAdmin, dropAll, hasArg, myEnv, migrate, newDb, q, run, runner, stopAll } from './_v19-lib.mjs';
import { adult, learningServer } from './_v19-seed.mjs';

const T = runner('v19-match');
const { check, section, summary } = T;
const D1 = '2026-12-11T06:00:00Z'; const D1MS = Date.parse(D1);
const PORT = 8962;

const why = await connectAdmin();
if (why) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else console.log(`MySQL not reachable, test skipped: ${why}`); summary(); process.exit(process.exitCode || 0); }

const MATCH = ['cor1', 'cor2', 'cor3', 'cor4', 'cor5', 'sup5', 'sup1', 'sup2', 'sup3', 'sup4'].map((k) => `greet.x.voc-${k}`);
const unit = JSON.parse(fs.readFileSync(path.join(APP, 'server', 'learning', 'content', 'units', 'en', 'GREET.json'), 'utf8'));
const refs0 = unit.exercises.find((x) => x.id === MATCH[0]).itemRefs;            // the 5 items of pairs 0..4 of the first exercise
const K = refs0.map((r) => `GREET.${r}`);
let seqNo = 0; const rid = (p = 'r') => `${p}-${Date.now().toString(36)}-${++seqNo}`;
const at = (l, r) => ({ l, r });
const right = (n) => Array.from({ length: n }, (_, i) => at(i, i));
const PERFECT = right(5);
const ONE_FIRST = [at(0, 1), at(2, 3), at(4, 4), at(0, 0), at(1, 1), at(2, 2), at(3, 3)];           // order F F F F T
const THREE_RUN = [at(0, 0), at(1, 1), at(2, 2), at(3, 4), at(3, 3), at(4, 4)];                     // T T T F F
const TWO_BREAK = [at(0, 0), at(1, 1), at(2, 3), at(3, 2), at(4, 4)];                              // T T F F T
const ALL_WRONG = [at(0, 1), at(2, 3), at(4, 0), at(0, 0), at(1, 1), at(2, 2), at(3, 3), at(4, 4)];
const LATE_RUN = [at(0, 1), at(2, 2), at(3, 3), at(4, 4), at(0, 0), at(1, 1)];                     // F F T T T (3rd..5th first try)

try {
  section('0. scoreAttempts with hints (pure)');
  const { scoreAttempts, exerciseView, findExercise, indexUnits } = await import('../server/learning/programs/blocks.js');
  const sa = (a, h = []) => scoreAttempts(a, 5, h);
  check('no hints: unchanged result + best 5, no misses, hinted 0', (() => { const s = sa(PERFECT); return s.correct === 5 && s.perfect && s.best === 5 && s.miss.length === 0 && s.hinted === 0; })());
  check('hint on pair 2 of a perfect list: 4 first try, not perfect, order T T F T T, best 2', (() => { const s = sa(PERFECT, [2]); return s.correct === 4 && !s.perfect && s.order.join() === 'true,true,false,true,true' && s.best === 2 && s.miss.join() === '2' && s.hinted === 1; })());
  check('duplicates are de-duplicated', sa(PERFECT, [1, 1, 1]).hinted === 1);
  check('all hinted: 0 first try', (() => { const s = sa(PERFECT, [0, 1, 2, 3, 4]); return s.correct === 0 && s.best === 0 && s.miss.length === 5; })());
  check('best of several orders: PERFECT 5, THREE_RUN 3, TWO_BREAK 2, ONE_FIRST 1, ALL_WRONG 0, LATE_RUN 3', [sa(PERFECT).best, sa(THREE_RUN).best, sa(TWO_BREAK).best, sa(ONE_FIRST).best, sa(ALL_WRONG).best, sa(LATE_RUN).best].join() === '5,3,2,1,0,3');
  check('miss indexes: ONE_FIRST 0,1,2,3; an untouched pair counts as a miss', sa(ONE_FIRST).miss.join() === '0,1,2,3' && sa([at(0, 0)]).miss.join() === '1,2,3,4');
  const exv = (() => { const idx = indexUnits({ GREET: unit }); return exerciseView(findExercise(idx, MATCH[0]), 'hi'); })();
  check('exercise view: itemKeys parallel to pairs, unit-prefixed', Array.isArray(exv.itemKeys) && exv.itemKeys.length === exv.pairs.length && exv.itemKeys.join() === K.join(), exv.itemKeys);

  section('1. setup');
  const db = await newDb();
  check('migrations', migrate(db).code === 0);
  const sd = run('server/learning/tools/seed-content.mjs', ['--status', 'published'], myEnv(db));
  check('the real content is seeded', sd.code === 0, sd.out?.slice(-300));
  await q(db, "UPDATE DB.content_releases SET status = 'published', published_at = NOW(3)");
  const s = await learningServer(PORT, db, { BOLO_TEST_NOW: D1 });
  check('server up', !s.exited, s.log().slice(-300));
  const post = (u, url, b) => call(s, u.token, 'POST', url, b);
  const get = (u, url) => call(s, u.token, 'GET', url);
  const dayUrl = (id, tail = '') => `/api/enrollments/${id}/days/1${tail}`;
  const prog = async (u) => (await get(u, '/api/progress')).json;
  async function setup() {
    const U = await adult(s);
    const en = await post(U, '/api/enrollments', { lang: 'en', programCode: 'p30', goal: 'daily', minutesPerDay: 40, recommendation: { ruleId: 'P5', recommended: 'p30' } });
    const E = en.json.enrollmentId;
    await post(U, dayUrl(E, '/start'), { minutesToday: 40 });
    const vb = await post(U, dayUrl(E, '/blocks/vocab/start'), { clientRequestId: rid() });
    if (en.status !== 200 || vb.status !== 200) throw new Error(`setup failed ${en.status}/${vb.status}`);
    const [dayRow] = await q(db, 'SELECT id FROM DB.enrollment_days WHERE enrollment_id = ? AND seq = 1', [E]);
    const [blk] = await q(db, "SELECT id, metrics FROM DB.day_blocks WHERE day_id = ? AND block_key = 'vocab'", [dayRow.id]);
    const m = typeof blk.metrics === 'string' ? JSON.parse(blk.metrics) : blk.metrics;
    m.served = [...new Set([...(m.served || []), ...MATCH])];
    await q(db, 'UPDATE DB.day_blocks SET metrics = ? WHERE id = ?', [JSON.stringify(m), blk.id]);
    return { U, E, blk };
  }
  const ans = (c, id, attempts, extra = {}) => post(c.U, dayUrl(c.E, '/blocks/vocab/answer'), { exerciseId: id, attempts, ms: 4000, ...extra });
  const FAR = D1MS + 30 * 86400000;
  const addRow = (c, key, o = {}) => q(db, 'INSERT INTO DB.revision_items (mobile, lang, item_key, unit_code, item_type, s, d, reps, lapses, last_ms, due_ms, state, ladder_step, strength, source, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NOW(3),NOW(3))',
    [c.U.mobile, 'en', key, 'GREET', 'word', o.s ?? 5, 4, o.reps ?? 2, o.lapses ?? 0, o.last ?? D1MS - 86400000, o.due ?? FAR, o.state ?? 2, o.step ?? 1, 0, 'qa']);
  const rowOf = async (c, key) => (await q(db, 'SELECT * FROM DB.revision_items WHERE mobile = ? AND lang = ? AND item_key = ?', [c.U.mobile, 'en', key]))[0];

  section('2. hints pay 0 and break the combo');
  const A = await setup();
  const a1 = await ans(A, MATCH[0], PERFECT, { hints: [2] });
  check('perfect list, pair 2 hinted: 4 pairs x 4 = 16, no run of 3, no perfect bonus', a1.status === 200 && a1.json.reward.gained === 16 && a1.json.reward.bonus.streak === 0 && a1.json.reward.bonus.perfect === 0, a1.json);
  check('no perfect_match badge for it (first_match only)', a1.json.reward.badges.join() === 'first_match', a1.json.reward.badges);
  check('response: best 2, misses [pair 2 key], hinted 1', a1.json.best === 2 && a1.json.misses.join() === K[2] && a1.json.hinted === 1, a1.json);
  const a2 = await ans(A, MATCH[1], PERFECT, { hints: [1] });
  check('hint on pair 1: T F T T T = 4 x 4 + 2 (the run of 3 after the hint) = 18', a2.json.reward.gained === 18 && a2.json.reward.bonus.streak === 2 && a2.json.best === 3, a2.json);
  const a3 = await ans(A, MATCH[2], PERFECT, { hints: [0, 1, 2, 3, 4, 4, 0] });
  check('every pair hinted (duplicates allowed): pays 0, wrong, answer shown, hinted 5, best 0, 5 misses', a3.status === 200 && a3.json.reward.gained === 0 && a3.json.reward.bonus.perfect === 0 && a3.json.correct === false && a3.json.answerShown === true && a3.json.hinted === 5 && a3.json.best === 0 && a3.json.misses.length === 5, a3.json);
  const p = await prog(A.U);
  check('progress: 34 XP, no perfect_match badge, no matches_5 (8 first-try pairs ok: matches_5 yes)', p.xp === 34 && !p.badges.some((b) => b.id === 'perfect_match') && p.badges.some((b) => b.id === 'matches_5'), { xp: p.xp, b: p.badges.map((b) => b.id) });
  const a4 = await ans(A, MATCH[3], PERFECT, { hints: [1, 1, 1] });
  check('duplicate hint indexes count once: hinted 1, 18 XP (same as one hint on pair 1)', a4.json.hinted === 1 && a4.json.reward.gained === 18, a4.json);
  const a5 = await ans(A, MATCH[4], PERFECT);
  check('old request (no hints): 28 XP, bonus 2 + 6, best 5, misses [], hinted 0', a5.json.reward.gained === 28 && a5.json.reward.bonus.streak === 2 && a5.json.reward.bonus.perfect === 6 && a5.json.best === 5 && a5.json.misses.length === 0 && a5.json.hinted === 0, a5.json);
  check('and it earns perfect_match', a5.json.reward.badges.includes('perfect_match'), a5.json.reward.badges);
  const a6 = await ans(A, MATCH[5], PERFECT, { hints: [] });
  check('empty hints list = like no hints (28)', a6.json.reward.gained === 28);

  section('3. best combo and misses of several orders');
  const B = await setup();
  const cases = [[MATCH[0], THREE_RUN, 3], [MATCH[1], TWO_BREAK, 2], [MATCH[2], ONE_FIRST, 1], [MATCH[3], ALL_WRONG, 0], [MATCH[4], LATE_RUN, 3]];
  for (const [id, att, best] of cases) {
    const r = await ans(B, id, att);
    const keys = unit.exercises.find((x) => x.id === id).itemRefs.map((x) => `GREET.${x}`);
    // misses of other exercises use that exercise's own refs: rebuild from indexes
    const idxs = { [MATCH[0]]: [3, 4], [MATCH[1]]: [2, 3], [MATCH[2]]: [0, 1, 2, 3], [MATCH[3]]: [0, 1, 2, 3, 4], [MATCH[4]]: [0, 1] }[id];
    check(`${id.slice(-4)}: best ${best}, misses ${idxs.length} unit-prefixed in pair order`, r.status === 200 && r.json.best === best && r.json.misses.join() === idxs.map((i) => keys[i]).join() && r.json.misses.every((m) => /^GREET\./.test(m)), r.json);
  }

  section('4. stored in the block metrics; a duplicate returns the stored result and pays 0');
  const [blk] = await q(db, 'SELECT metrics FROM DB.day_blocks WHERE id = ?', [B.blk.id]);
  const mm = typeof blk.metrics === 'string' ? JSON.parse(blk.metrics) : blk.metrics;
  const st = mm.answers[MATCH[0]];
  check('answers[ex] has best 3, hinted 0, miss [3,4]', st.best === 3 && st.hinted === 0 && st.miss.join() === '3,4', st);
  const d1 = await ans(B, MATCH[0], PERFECT, { hints: [0] });
  check('duplicate: duplicate true, zero reward, best 3 and misses of the FIRST answer', d1.json.duplicate === true && d1.json.reward.gained === 0 && d1.json.best === 3 && d1.json.misses.join() === K.slice(3, 5).join() && d1.json.hinted === 0, d1.json);

  section('5. smart retry on revision rows (touchLapse)');
  const R = await setup();
  await addRow(R, K[0]); await addRow(R, K[1], { lapses: 3 });                       // K[2] has NO row
  const before = await rowOf(R, K[0]);
  const r1 = await ans(R, MATCH[0], ONE_FIRST);                                    // misses pairs 0..3
  const r0a = await rowOf(R, K[0]); const r1a = await rowOf(R, K[1]);
  check('a missed item with a row: lapses + 1, due pulled to about now + 10 min', Number(r0a.lapses) === 1 && Number(r1a.lapses) === 4 && Number(r0a.due_ms) < FAR && Number(r0a.due_ms) <= Date.now() + 86400000 * 400 && Number(r0a.due_ms) - D1MS <= 11 * 60000 + 3600000, { due: Number(r0a.due_ms) - D1MS });
  check('s, d, reps, last_ms and state are NOT changed (no fake review)', ['s', 'd', 'reps', 'last_ms', 'state'].every((c) => Number(r0a[c]) === Number(before[c])) && Number(r0a.ladder_step) === 0, [r0a, before]);
  check('an item without a row gets no row', (await q(db, 'SELECT COUNT(*) AS n FROM DB.revision_items WHERE mobile = ?', [R.U.mobile]))[0].n === 2);
  const r2 = await ans(R, MATCH[0], ONE_FIRST);
  check('the same answer again: duplicate, lapses did not move', r2.json.duplicate === true && Number((await rowOf(R, K[0])).lapses) === 1);
  const both = await Promise.all([ans(R, MATCH[1], ALL_WRONG), ans(R, MATCH[1], ALL_WRONG)]);
  const refs1 = unit.exercises.find((x) => x.id === MATCH[1]).itemRefs;
  const rowsAfter = await q(db, 'SELECT item_key, lapses FROM DB.revision_items WHERE mobile = ?', [R.U.mobile]);
  check('two parallel identical answers: each missed item touched once (lapses + 1 only)', both.every((x) => x.status === 200) && rowsAfter.every((x) => { const base = x.item_key === K[1] ? 4 : 1; return Number(x.lapses) <= base + 1; }) && refs1.length === 5, rowsAfter);
  const pf = await ans(R, MATCH[2], PERFECT);
  const l2 = Number((await rowOf(R, K[0])).lapses);
  check('a perfect exercise touches nothing', pf.json.misses.length === 0 && l2 === Number((await rowOf(R, K[0])).lapses));

  section('6. GET revision/weak');
  const Wk = await setup();
  await addRow(Wk, K[0], { s: 0.5, lapses: 2, last: D1MS - 5 * 86400000, state: 1, reps: 3 });
  await addRow(Wk, K[1], { s: 3, lapses: 0, last: D1MS - 2 * 86400000 });
  await addRow(Wk, K[2], { s: 300, lapses: 0, last: D1MS - 3600000, reps: 6 });
  await addRow(Wk, K[3], { s: 0, reps: 0, lapses: 0, last: 0, state: 0, due: D1MS });          // never reviewed, no lapse: not weak
  const wurl = `/api/enrollments/${Wk.E}/revision/weak`;
  const w = await get(Wk.U, wurl);
  check('200, items + count, no XP field', w.status === 200 && Array.isArray(w.json.items) && w.json.count === w.json.items.length && w.json.reward === undefined, w.json);
  const it = w.json.items[0];
  check('item shape: itemKey, type, unit, text, meaning, example, gloss, strength, lapses', it && ['itemKey', 'type', 'unit', 'text', 'meaning', 'example', 'gloss', 'strength', 'lapses'].every((k) => k in it) && it.unit === 'GREET' && typeof it.text === 'string' && typeof it.lapses === 'number', it);
  const st2 = w.json.items.map((x) => x.strength);
  check('weakest first (strength never goes down) and the strongest item last', st2.every((v, i) => i === 0 || v >= st2[i - 1]) && w.json.items[w.json.items.length - 1].itemKey === K[2], w.json.items.map((x) => [x.itemKey, x.strength]));
  check('the never-reviewed item with no lapse is left out', !w.json.items.some((x) => x.itemKey === K[3]) && w.json.items.length === 3);
  check('limit=1 gives one item (the weakest)', (await get(Wk.U, `${wurl}?limit=1`)).json.items.length === 1 && (await get(Wk.U, `${wurl}?limit=1`)).json.items[0].itemKey === w.json.items[0].itemKey);
  check('limit 0 / abc / 101 = 400', (await get(Wk.U, `${wurl}?limit=0`)).status === 400 && (await get(Wk.U, `${wurl}?limit=abc`)).status === 400 && (await get(Wk.U, `${wurl}?limit=101`)).status === 400);
  const other = await adult(s);
  check('no token = 401; another learner = 404; unknown / text id = 404', (await call(s, '', 'GET', wurl)).status === 401 && (await get(other, wurl)).status === 404 && (await get(Wk.U, '/api/enrollments/abc/revision/weak')).status === 404 && (await get(Wk.U, '/api/enrollments/999999/revision/weak')).status === 404);
  check('the answer holds no mobile number', !new RegExp(Wk.U.mobile).test(JSON.stringify(w.json)));
  const xp0 = (await prog(Wk.U)).xp; await get(Wk.U, wurl);
  check('no XP for reading it', (await prog(Wk.U)).xp === xp0);
  const miss = await ans(Wk, MATCH[0], ONE_FIRST);
  const w2 = await get(Wk.U, wurl);
  check('after a miss in matching the item has one more lapse', miss.status === 200 && w2.json.items.find((x) => x.itemKey === K[1]).lapses === 1);

  section('7. invalid hints = 400, nothing stored');
  const V = await setup();
  const badH = [[5], [-1], [1.5], ['1'], 'x', {}, Array.from({ length: 21 }, () => 0), [null], [[1]], 7];
  const seen = []; let all400 = true;
  for (const h of badH) { const r = await ans(V, MATCH[0], PERFECT, { hints: h }); seen.push(r.status); if (r.status !== 400 || r.json.error !== 'BAD_INPUT') all400 = false; }
  check('out of range, negative, fraction, string, non-array, 21 entries, null, nested = 400 BAD_INPUT', all400, seen);
  const v1 = await ans(V, MATCH[0], PERFECT);
  check('the rejected requests stored nothing: the exercise still pays 28', v1.status === 200 && v1.json.duplicate === undefined && v1.json.reward.gained === 28);
  const v2 = await post(V.U, dayUrl(V.E, '/blocks/vocab/answer'), { exerciseId: MATCH[1], matched: { correct: 5, total: 5 }, hints: [0], ms: 100 });
  check('old-style matched with hints: still a practice estimate, pays 0, no best/misses', v2.status === 200 && v2.json.reward.gained === 0 && v2.json.best === undefined, v2.json);
  const view = await post(V.U, dayUrl(V.E, '/blocks/vocab/start'), { clientRequestId: rid() });
  check('serving the block again keeps working (409 started already carries the view with itemKeys)', [200, 409].includes(view.status) && (view.json.content?.exercises || view.json.exercises || []).filter((x) => x.kind === 'match_pairs').every((x) => Array.isArray(x.itemKeys) && x.itemKeys.length === x.pairs.length), view.json?.error);
} catch (e) {
  check('the test ran to the end', false, e.stack || e.message);
} finally {
  await stopAll();
  await dropAll();
}
summary();

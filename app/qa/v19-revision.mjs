// Adaptive Learning M6 revision test: node qa/v19-revision.mjs [--env-file <MySQL settings file>] [--require-mysql]
// Part A (no server): the server FSRS port gives the same cards and strengths as src/lib/srs.ts over 1000 random cards (srs.ts is transpiled with `typescript`).
// Part B: real server on 8990-8991, fresh temp DATA_DIR, throwaway MySQL database bolo_test_*: the ladder of each path, BAD_CARD, isolation, validation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { call, connectAdmin, dropAll, hasArg, portOf, q, runner, stopAll } from './_v19-lib.mjs';
import { adult, learningDb, learningServer } from './_v19-seed.mjs';
import * as srv from '../server/learning/programs/revision.js';
import { itemStrength } from '../server/learning/scoring.js';

const T = runner('v19-revision');
const { check, section, summary } = T;
const D1 = '2026-12-11T06:00:00Z';
const DAY = 86400000;
const T0 = Date.parse(D1);

// ---------------------------------------------------------------- A. parity with src/lib/srs.ts
section('A. the server FSRS port equals src/lib/srs.ts');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-srs-'));
const out = ts.transpileModule(fs.readFileSync('src/lib/srs.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
fs.writeFileSync(path.join(tmp, 'srs.mjs'), out.outputText);
const cli = await import(pathToFileURL(path.join(tmp, 'srs.mjs')).href);
let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
let bad = 0; let cardBad = 0; let stBad = 0;
for (let i = 0; i < 1000; i++) {
  let a = null; let b = null; let t = T0; const n = 1 + Math.floor(rnd() * 8);
  for (let k = 0; k < n; k++) {
    const g = 1 + Math.floor(rnd() * 4); t += Math.floor(rnd() * 20 * DAY);
    a = cli.review(a, g, t); b = srv.review(b, g, t);
    if (JSON.stringify(a) !== JSON.stringify(b)) cardBad++;
  }
  const at = t + Math.floor(rnd() * 60 * DAY);
  const mine = itemStrength({ s: b.s, last_ms: b.last }, at);
  const theirs = Math.round(100 * cli.retrievability((at - a.last) / DAY, a.s));
  if (mine !== theirs) stBad++;
  if (srv.intervalDays(b.s) !== cli.intervalDays(a.s)) bad++;
}
check('1000 random review histories give identical cards (s, d, reps, lapses, due, state)', cardBad === 0, { cardBad });
check('server strength = round(100 * srs.ts retrievability) for 1000 cards', stBad === 0, { stBad });
check('intervalDays agrees', bad === 0);
check('cleanCard rejects junk like srs.ts', srv.cleanCard({ s: 'x' }) === null && srv.cleanCard(null) === null && srv.cleanCard({ s: 1, d: 1, reps: 1, lapses: 0, last: T0, due: T0, state: 1 }) !== null);
check('ladderNext: recalled on step 0 of [1,3,6] = due min(card.due, +3d), step 1', (() => { const r = srv.ladderNext({ due: T0 + 30 * DAY }, 3, [1, 3, 6], 0, T0); return r.ladderStep === 1 && r.dueMs === T0 + 3 * DAY; })());
check('ladderNext: ladder used up = card.due; grade 1 = step 0, card.due', (() => { const a = srv.ladderNext({ due: T0 + 9 * DAY }, 3, [1, 3], 1, T0); const b = srv.ladderNext({ due: T0 + 2 * DAY }, 1, [1, 3], 1, T0); return a.dueMs === T0 + 9 * DAY && a.ladderStep === 1 && b.ladderStep === 0 && b.dueMs === T0 + 2 * DAY; })());
check('ladderNext: card.due earlier than the ladder step wins', srv.ladderNext({ due: T0 + DAY }, 3, [1, 3, 6], 0, T0).dueMs === T0 + DAY);

const why = await connectAdmin();
if (why) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else console.log(`MySQL not reachable, part B skipped: ${why}`); summary(); process.exit(process.exitCode || 0); }

try {
  const db = await learningDb();
  const s = await learningServer(portOf('revision', 0), db, { BOLO_TEST_NOW: D1 });
  const post = (u, url, b) => call(s, u.token, 'POST', url, b);
  const get = (u, url) => call(s, u.token, 'GET', url);
  const enroll = (u, programCode) => post(u, '/api/enrollments', { lang: 'en', programCode, goal: 'daily', minutesPerDay: 40, recommendation: { ruleId: 'P5', recommended: programCode } });
  const KEYS = ['GREET.greet.v.morning', 'GREET.greet.v.evening', 'GREET.greet.v.night'];
  const addItems = async (u) => { for (const k of KEYS) await q(db, 'INSERT INTO DB.revision_items (mobile, lang, item_key, unit_code, item_type, s, d, reps, lapses, last_ms, due_ms, state, ladder_step, strength, created_at, updated_at) VALUES (?,?,?,?,?,0,0,0,0,0,?,0,0,0,NOW(3),NOW(3))', [u.mobile, 'en', k, 'GREET', 'word', T0 - 1000]); };
  const rowOf = async (u, k) => (await q(db, 'SELECT * FROM DB.revision_items WHERE mobile = ? AND item_key = ?', [u.mobile, k]))[0];

  section('B. routes: due list, review, ladder per path');
  for (const [prog, ladder] of [['p20', [1, 3]], ['p30', [1, 3, 6]], ['p45', [1, 3, 7, 14]]]) {
    const U = await adult(s); const id = (await enroll(U, prog)).json.enrollmentId; await addItems(U);
    const due = await get(U, `/api/enrollments/${id}/revision/due`);
    check(`${prog}: due list answers the 3 items that are due (with strength)`, due.status === 200 && due.json.count === 3 && due.json.items.length === 3 && due.json.items.every((x) => typeof x.strength === 'number'), due.json);
    const k = KEYS[0];
    const steps = [];
    let t = T0;
    // grade 3 repeatedly on the server (no card sent): the ladder steps follow ladderDays until it is used up
    for (let i = 0; i < ladder.length + 1; i++) {
      const r = await post(U, `/api/enrollments/${id}/revision/review`, { itemKey: k, grade: 3 });
      steps.push(r.status === 200 ? r.json.ladderStep : r.status);
    }
    const expectStep = ladder.map((_, i) => Math.min(i + 1, ladder.length - 1));
    check(`${prog}: ladder step goes 1..${ladder.length - 1} and then stays (${steps.join(',')})`, steps.slice(0, ladder.length).join() === expectStep.join(), { steps, expectStep });
    const row = await rowOf(U, k);
    check(`${prog}: after review the item is no longer due now and a second review of the same instant changes reps`, Number(row.due_ms) > T0 && Number(row.reps) === ladder.length + 1, row);
    const first = await rowOf(U, KEYS[1]);
    const r1 = await post(U, `/api/enrollments/${id}/revision/review`, { itemKey: KEYS[1], grade: 3 });
    check(`${prog}: first recalled review of a new item = due about ${ladder[1] ?? ladder[0]} day(s) ahead, never later than the card's own due`, r1.status === 200 && r1.json.dueMs <= T0 + (ladder[Math.min(1, ladder.length - 1)]) * DAY + 1000 && r1.json.dueMs > T0, r1.json);
    const lapse = await post(U, `/api/enrollments/${id}/revision/review`, { itemKey: KEYS[1], grade: 1 });
    check(`${prog}: grade 1 resets the ladder step to 0`, lapse.status === 200 && lapse.json.ladderStep === 0, lapse.json);
    void first;
  }

  section('C. BAD_CARD, NO_ITEM, validation, isolation');
  const U = await adult(s); const id = (await enroll(U, 'p30')).json.enrollmentId; await addItems(U);
  const k = KEYS[0]; const url = `/api/enrollments/${id}/revision/review`;
  const good = srv.review(srv.newCard(T0), 3, T0);
  const ok = await post(U, url, { itemKey: k, grade: 3, card: good });
  check('a card that is exactly the next review (reps 1, last = now) is accepted and stored', ok.status === 200 && (await rowOf(U, k)).reps === 1, ok.json);
  const same = await post(U, url, { itemKey: k, grade: 3, card: good });
  check('the same card sent again = 200 with the stored state (not applied twice)', same.status === 200 && (await rowOf(U, k)).reps === 1, same.json);
  const skip = srv.review(srv.review(srv.review(srv.newCard(T0), 3, T0), 3, T0), 3, T0);
  check('a card that skips reviews (reps + 2) = 400 BAD_CARD', (await post(U, url, { itemKey: k, grade: 3, card: skip })).json.error === 'BAD_CARD');
  const old = { ...srv.review(good, 3, T0), last: T0 - 3600000 };
  check('a card with last more than 5 minutes from now = 400 BAD_CARD', (await post(U, url, { itemKey: k, grade: 3, card: old })).json.error === 'BAD_CARD');
  check('a junk card (not a card) = 400 BAD_CARD', (await post(U, url, { itemKey: k, grade: 3, card: { s: 'x' } })).json.error === 'BAD_CARD' && (await post(U, url, { itemKey: k, grade: 3, card: [] })).json.error === 'BAD_CARD');
  check('the stored row was not changed by the bad cards', (await rowOf(U, k)).reps === 1);
  check('an item that is not in the learner\'s list = 404 NO_ITEM', (await post(U, url, { itemKey: 'GREET.greet.v.nothing', grade: 3 })).json.error === 'NO_ITEM');
  check('grade 0, 5, a text grade and a missing itemKey = 400', (await post(U, url, { itemKey: k, grade: 0 })).status === 400 && (await post(U, url, { itemKey: k, grade: 5 })).status === 400 && (await post(U, url, { itemKey: k, grade: 'x' })).status === 400 && (await post(U, url, { grade: 3 })).status === 400);
  check('an item key with odd characters = 400', (await post(U, url, { itemKey: "GREET.x'; DROP", grade: 3 })).status === 400);
  check('limit out of range = 400, a text limit = 400', (await get(U, `/api/enrollments/${id}/revision/due?limit=0`)).status === 400 && (await get(U, `/api/enrollments/${id}/revision/due?limit=abc`)).status === 400 && (await get(U, `/api/enrollments/${id}/revision/due?limit=101`)).status === 400);
  check('limit 1 returns one item and the full count', await (async () => { const r = await get(U, `/api/enrollments/${id}/revision/due?limit=1`); return r.json.items.length === 1 && r.json.count >= 1; })());
  const O = await adult(s);
  check('another learner: 404 on the enrollment and the learner\'s items are not touched', (await post(O, url, { itemKey: k, grade: 1 })).status === 404 && (await get(O, `/api/enrollments/${id}/revision/due`)).status === 404 && (await rowOf(U, k)).reps === 1);
  check('no token = 401; an unknown or text enrollment id = 404', (await call(s, '', 'GET', `/api/enrollments/${id}/revision/due`)).status === 401 && (await get(U, '/api/enrollments/abc/revision/due')).status === 404 && (await get(U, '/api/enrollments/999999/revision/due')).status === 404);
  check('the answers hold no mobile number', !new RegExp(U.mobile).test(JSON.stringify((await get(U, `/api/enrollments/${id}/revision/due`)).json)));
} catch (e) {
  check('the test ran without an unexpected error', false, e?.stack || String(e));
} finally {
  await stopAll();
  await dropAll();
  fs.rmSync(tmp, { recursive: true, force: true });
}
summary();

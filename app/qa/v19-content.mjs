// Adaptive Learning M1 content test: node qa/v19-content.mjs [--env-file <MySQL settings file>] [--require-mysql]
//   A the validator: the good mini release passes; one broken copy per rule V1..V20 fails with that rule; CLI exit codes
//   B the real program files and rules file pass; the real units / days / bank are checked (their result is reported, see the note at the end)
//   C the seed script on a throwaway MySQL database: dry-run writes nothing, a run inserts, the second run writes nothing, a changed file with the
//     same version is refused, a raised version is accepted, a broken file writes nothing, status of an existing row never changes
// Own temp folders and throwaway databases bolo_test_* (dropped at the end); no server is started (ports 8985-8999 are reserved for it).
import fs from 'node:fs';
import path from 'node:path';
import { APP, MY, connectAdmin, copyDir, dropAll, hasArg, myEnv, newDb, migrate, q, run, runner, tmpDir } from './_v19-lib.mjs';

const T = runner('v19-content');
const { check, skip, section, summary } = T;
const GOOD = path.join(APP, 'qa', 'fixtures', 'v19', 'mini-release');
const REAL = path.join(APP, 'server', 'learning', 'content');
const CLI = 'server/learning/tools/validate-content.mjs';
const SEED = 'server/learning/tools/seed-content.mjs';
const mini = ['--root', '', '--minima', 'mini'];
const work = [];
const fresh = () => { const d = tmpDir('rel'); work.push(d); copyDir(GOOD, d); return d; };
const rd = (d, rel) => JSON.parse(fs.readFileSync(path.join(d, rel), 'utf8'));
const wr = (d, rel, v) => fs.writeFileSync(path.join(d, rel), typeof v === 'string' ? v : JSON.stringify(v));
const edit = (d, rel, fn) => { const v = rd(d, rel); fn(v); wr(d, rel, v); };
const validate = (d, extra = []) => run(CLI, ['--root', d, '--minima', 'mini', '--max', '1000', ...extra]);
const rulesIn = (r) => new Set((r.out.match(/^V\d+/gm) || []));
const UNIT = 'units/en/GREET.json'; const ROUT = 'units/en/ROUTINE.json'; const P30 = 'days/en/p30.days.json'; const P45 = 'days/en/p45.days.json'; const P20 = 'days/en/p20.days.json';
const BANK = 'bank/en/assessment.items.json'; const RULES = 'rules/adaptation.rules.json';
const lessonCard = (v, from = 1) => v.days.find((c) => c.day >= from && c.type === 'LESSON' && !c.milestone && (c.vocabPhrases?.newItemIds || []).length);

try {
  // ============================================================ A. the validator
  section('A. validator: the good mini release and one broken copy per rule');
  {
    const r = validate(GOOD);
    check('the good mini release passes (exit 0)', r.code === 0 && /^PASS/m.test(r.out), r.out.slice(-400));
    const bad = [
      ['V1', 'wrong schema name in a unit', (d) => edit(d, UNIT, (u) => { u.schema = 'bolo.unit/9'; })],
      ['V1', 'the same JSON key twice', (d) => wr(d, UNIT, fs.readFileSync(path.join(d, UNIT), 'utf8').replace(/"version":\s*1/, '"version": 1, "version": 1'))],
      ['V1', 'an unknown top-level key', (d) => edit(d, UNIT, (u) => { u.extra = 1; })],
      ['V1', 'unit code different from the file name', (d) => edit(d, UNIT, (u) => { u.code = 'PERSON'; })],
      ['V2', 'a days file with 29 cards (p30 needs 30)', (d) => edit(d, P30, (v) => { v.days.pop(); })],
      ['V2', 'day numbers out of order', (d) => edit(d, P30, (v) => { v.days[4].day = 9; })],
      ['V3', 'a milestone day that is a plain lesson', (d) => edit(d, P30, (v) => { const c = v.days.find((x) => x.milestone); c.type = 'LESSON'; })],
      ['V3', 'a milestone on a day that may not have one', (d) => edit(d, P30, (v) => { v.days[2].milestone = { key: 'repair' }; })],
      ['V4', 'an empty objective', (d) => edit(d, P30, (v) => { v.days[3].objective = { en: '' }; })],
      ['V4', 'a vague speaking task', (d) => edit(d, P30, (v) => { v.days[3].speaking.task = { en: 'Practice speaking' }; })],
      ['V5', 'two days with the same title', (d) => edit(d, P30, (v) => { v.days[4].title = v.days[3].title; })],
      ['V6', 'a speaking task copied from another day', (d) => edit(d, P30, (v) => { v.days[5].speaking.task = v.days[3].speaking.task; })],
      ['V7', 'a unitRef to a set the unit does not have', (d) => edit(d, P30, (v) => { lessonCard(v).unitRefs[0].set = 'nope'; })],
      ['V7', 'an item id that is not in the unit', (d) => edit(d, P30, (v) => { lessonCard(v).vocabPhrases.newItemIds.push('greet.v.nothing'); })],
      ['V8', 'more new items than the cap', (d) => edit(d, P45, (v) => { const c = lessonCard(v); const id = c.vocabPhrases.newItemIds[0]; c.vocabPhrases.newItemIds = Array(30).fill(id); })],
      ['V9', 'block minutes that do not add up to the target', (d) => edit(d, 'programs/p30.json', (p) => { p.blocks[0].min += 3; })],
      ['V10', 'core minutes not falling from p20 to p45', (d) => edit(d, 'programs/p20.json', (p) => { p.dailyMinutes.target = 35; })],
      ['V11', 'a gap between two phases', (d) => edit(d, 'programs/p30.json', (p) => { p.phases[1].days[0] += 1; })],
      ['V12', 'a banned phrase (guarantee)', (d) => edit(d, UNIT, (u) => { u.items[0].examples[0].text = 'We guarantee you will be fluent.'; })],
      ['V13', 'a unit with too few words', (d) => edit(d, UNIT, (u) => { u.items = u.items.slice(0, 2); })],
      ['V14', 'an answer index outside the options', (d) => edit(d, UNIT, (u) => { u.exercises[0].answer = 99; })],
      ['V15', 'a bank with too few vocabulary items', (d) => edit(d, BANK, (b) => { b.items = b.items.filter((i) => i.kind !== 'vocab_mcq'); })],
      ['V16', 'a rule number out of its range', (d) => edit(d, RULES, (r) => { r.rules.R1.gapPoints = 999; })],
      ['V17', 'an error key that is not in the list', (d) => edit(d, BANK, (b) => { b.items.find((i) => i.kind === 'grammar_gap').errorKey = 'gram.nope'; })],
      ['V17', 'a day card with a unit that is not in the catalogue', (d) => edit(d, P30, (v) => { lessonCard(v).unitRefs[0].unit = 'ZZZ'; })],
      ['V18', 'a B2 unit inside the 20-day path', (d) => edit(d, UNIT, (u) => { u.levelBand = 'B2'; })],
      ['V19', 'an option longer than 60 characters', (d) => edit(d, UNIT, (u) => { u.exercises[0].options[0] = 'x'.repeat(61); })],
      ['V19', 'text with |||', (d) => edit(d, UNIT, (u) => { u.items[0].gloss = 'a word ||| to greet someone'; })],
      ['V20', 'a published unit without a Hindi meaning on an example', (d) => edit(d, UNIT, (u) => { u.status = 'published'; delete u.items[0].examples[0].meanings; })],
    ];
    for (const [rule, what, fn] of bad) {
      const d = fresh(); fn(d);
      const r = validate(d);
      check(`${rule} fails: ${what}`, r.code === 1 && rulesIn(r).has(rule), `${r.code} ${[...rulesIn(r)].join(',')} ${r.out.slice(0, 200)}`);
    }
    const covered = new Set(bad.map((b) => b[0]));
    check('every rule V1..V20 has at least one broken copy', Array.from({ length: 20 }, (_, i) => `V${i + 1}`).every((x) => covered.has(x)), Array.from({ length: 20 }, (_, i) => `V${i + 1}`).filter((x) => !covered.has(x)));
    const one = validate(fresh(), ['--json']);
    check('--json prints a machine-readable answer', (() => { try { const j = JSON.parse(one.out); return j.ok === true && Array.isArray(j.failures); } catch { return false; } })());
    const d = fresh(); edit(d, P30, (v) => { v.days.pop(); });
    check('a failure line shows rule, file, path and message', /^V2 {2}days\/en\/p30\.days\.json {2}\$\.days {2}.+/m.test(validate(d).out), validate(d).out.slice(0, 200));
    check('without --strict a missing part is not checked; --strict asks for all 25 units, 3 days files and the bank', run(CLI, ['--root', GOOD, '--minima', 'mini', '--strict']).code === 1);
    const hi = fresh(); fs.rmSync(path.join(hi, 'units'), { recursive: true });
    check('an unreadable bundle part (no units) makes the days fail on their unit references', validate(hi).code === 1);
  }

  // ============================================================ B. the real files
  section('B. the real program files, rules file and banned list');
  {
    const r = run(CLI, ['--root', REAL, '--programs', '--rules']);
    check('the three program files and the rules file pass V1-V12, V16', r.code === 0, r.out.slice(-300));
    const all = run(CLI, ['--root', REAL, '--max', '2000']);
    const by = {}; for (const l of all.out.split('\n')) { const m = l.match(/^(V\d+)/); if (m) by[m[1]] = (by[m[1]] || 0) + 1; }
    console.log(`INFO  the real units, day files and bank (written by M2/M3): exit ${all.code}; failures by rule ${JSON.stringify(by)}`);
    check('the validator runs to the end on the real 25 units, 3 day files and the bank', /(PASS|FAIL): \d+ failure/.test(all.out) && /units 25, days files 3, programs 3, bank items 189/.test(all.out), all.out.slice(-200));
  }

  // ============================================================ C. the seed script
  const why = await connectAdmin();
  if (why) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else skip('seed script', why); }
  else {
    section('C. seed script on a throwaway database');
    const db = await newDb();
    const m = migrate(db);
    check('the database is migrated (008-034 included)', m.code === 0, m.out.slice(-200));
    const seed = (d, extra = []) => run(SEED, ['--root', d, '--minima', 'mini', ...extra], myEnv(db));
    const count = async (t) => Number((await q(db, `SELECT COUNT(*) AS n FROM DB.${t}`))[0].n);
    const counts = async () => ({ programs: await count('programs'), units: await count('topic_units'), days: await count('program_days'), rules: await count('adaptation_rule_sets'), bank: await count('assessment_items'), rel: await count('content_releases') });
    const d = fresh();

    const dry = seed(d, ['--dry-run']);
    const c0 = await counts();
    check('--dry-run: exit 0, says what it would insert, writes nothing', dry.code === 0 && /would insert/.test(dry.out) && Object.values(c0).every((n) => n === 0), [dry.out.slice(-300), c0]);

    const first = seed(d);
    const c1 = await counts();
    check('first run: exit 0', first.code === 0, first.out.slice(-400));
    check('rows: 3 programs, 5 units, 95 day cards, 1 rule set, 69 bank items, 3 releases', c1.programs === 3 && c1.units === 5 && c1.days === 95 && c1.rules === 1 && c1.bank === 69 && c1.rel === 3, c1);
    const st = await q(db, 'SELECT DISTINCT status FROM DB.programs UNION SELECT DISTINCT status FROM DB.topic_units');
    check('new rows start as draft', st.length === 1 && st[0].status === 'draft', st);
    const rel = await q(db, 'SELECT program_code, release_no, status, manifest_checksum, units FROM DB.content_releases ORDER BY program_code');
    check('each release has release_no 1, status draft, a 64-character manifest checksum and the unit versions', rel.every((r) => r.release_no === 1 && r.status === 'draft' && /^[0-9a-f]{64}$/.test(r.manifest_checksum) && Object.keys(typeof r.units === 'string' ? JSON.parse(r.units) : r.units).length === 5), rel);

    const second = seed(d);
    const c2 = await counts();
    check('second run: exit 0, writes nothing (all counts the same)', second.code === 0 && JSON.stringify(c1) === JSON.stringify(c2) && /unchanged/.test(second.out), [second.out.slice(-300), c2]);
    const stamp = await q(db, 'SELECT MAX(updated_at) AS u FROM DB.programs');
    await q(db, "UPDATE DB.topic_units SET status = 'published' WHERE code = 'GREET'");
    const third = seed(d);
    check('a run never changes the status of an existing row', third.code === 0 && (await q(db, "SELECT status FROM DB.topic_units WHERE code = 'GREET'"))[0].status === 'published' && stamp.length === 1);

    // changed content, same version -> refused
    edit(d, UNIT, (u) => { u.title = { en: 'Hello and goodbye (changed)' }; });
    const refused = seed(d);
    const c3 = await counts();
    check('a changed file with the same version is REFUSED (exit 1, names the file and says raise version)', refused.code === 1 && /GREET\.json changed but version is still 1: raise version/.test(refused.out), refused.out.slice(-300));
    check('a refused run writes nothing', JSON.stringify(c3) === JSON.stringify(c1));
    check('--dry-run also reports the refusal and writes nothing', seed(d, ['--dry-run']).code === 1);

    // raised version -> inserted next to the old one, new release number
    edit(d, UNIT, (u) => { u.version = 2; });
    const raised = seed(d);
    const c4 = await counts();
    check('raising the version is accepted: one new unit row (GREET v2), new releases made', raised.code === 0 && c4.units === c1.units + 1 && c4.rel > c1.rel, [raised.out.slice(-300), c4]);
    check('old versions stay: GREET v1 and v2 both exist; the second release number is 2', (await q(db, "SELECT COUNT(*) AS n FROM DB.topic_units WHERE code = 'GREET'"))[0].n === 2 && (await q(db, 'SELECT MAX(release_no) AS m FROM DB.content_releases'))[0].m === 2);

    // a file that does not validate writes nothing
    const broken = fresh(); edit(broken, UNIT, (u) => { u.exercises[0].answer = 99; });
    const dbB = await newDb(); migrate(dbB);
    const rb = run(SEED, ['--root', broken, '--minima', 'mini'], myEnv(dbB));
    check('a file that fails the validator: exit 1, prints the failure, nothing is written', rb.code === 1 && /V14/.test(rb.out) && Number((await q(dbB, 'SELECT COUNT(*) AS n FROM DB.programs'))[0].n) === 0 && Number((await q(dbB, 'SELECT COUNT(*) AS n FROM DB.topic_units'))[0].n) === 0, rb.out.slice(-300));
    check('the seed output never contains the MySQL password', !first.out.includes(MY.password) && !rb.out.includes(MY.password));
    const noenv = run(SEED, ['--root', fresh(), '--minima', 'mini'], { MYSQL_HOST: '127.0.0.1', MYSQL_PORT: '1', MYSQL_USER: 'bolo_test', MYSQL_PASSWORD: 'x', MYSQL_DATABASE: 'bolo_test_none' });
    check('MySQL not reachable: exit 1 with a clear line, no stack trace', noenv.code === 1 && /seed FAILED/.test(noenv.out) && !/\n\s+at /.test(noenv.out), noenv.out.slice(-300));
  }
} catch (e) {
  check('the test ran without an unexpected error', false, `${e.stack || e}`.split('\n').slice(0, 4).join(' | '));
} finally {
  await dropAll();
  for (const d of work) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* temp */ } }
  summary();
  process.exit(process.exitCode || 0);
}

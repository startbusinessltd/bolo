// Adaptive Learning M1 (foundation) test: node qa/v19-foundation.mjs [--env-file <MySQL settings file>] [--require-mysql]
// Own servers on ports 8970-8984, fresh temp data folders, throwaway MySQL databases bolo_test_* (dropped at the end). See qa/_v19-lib.mjs.
//   1 all switches off: the server starts as before, GET /api/features, new routes 404
//   2 switch on without MySQL: starts, 404, MYSQL_NOT_CONFIGURED
//   3 units: gate reasons, route loader, rules + overrides, clock, product event list
//   4 MySQL: all migrations on a fresh database, gate with a database, startup stop when migrations are missing
//   5 usage kinds lesson and vision (limit, refund, totals) in json mode and in MySQL mode
//   6 events accepted only with consent; erase and export hooks
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  APP, CLEAN, MY, argOf, call, connectAdmin, dropAll, hasArg, hide, migrate, myEnv, newDb, portOf, q, readJsonFile, run, runner, setAdult,
  signIn, sleep, startServer, stop, stopAll, tmpDir,
} from './_v19-lib.mjs';

// ================================================================ child mode: one process counts lesson / vision uses and prints the result
if (argOf('--child') === 'usage') {
  const { daily, refundUse, usageOf } = await import('../server/usage.js');
  const { PRO_LIMITS, FREE_LIMITS } = await import('../server/billing.js');
  const { startDatabase, stopDatabase } = await import('../server/db/index.js');
  await startDatabase();
  const mobile = process.argv[process.argv.indexOf('--mobile') + 1];
  const use = (kind, req) => new Promise((resolve) => {
    const res = { status(c) { this.code = c; return this; }, json(b) { resolve({ code: this.code, body: b }); }, headersSent: false };
    daily(kind)(req, res, () => resolve({ code: 200 }));
  });
  const mk = () => ({ user: { mobile }, ip: '1.2.3.4' });
  const out = { limits: { pro: { lesson: PRO_LIMITS.lesson, vision: PRO_LIMITS.vision }, free: { lesson: FREE_LIMITS.lesson, vision: FREE_LIMITS.vision } } };
  const reqs = [mk(), mk(), mk()];
  out.lesson = [];
  for (const r of reqs) out.lesson.push((await use('lesson', r)).code);
  const fourth = await use('lesson', mk());
  out.fourth = [fourth.code, fourth.body?.error];
  out.afterThree = usageOf(mobile).lesson;
  await refundUse(reqs[0]);
  out.afterRefund = usageOf(mobile).lesson;
  out.again = (await use('lesson', mk())).code;
  out.vision = [(await use('vision', mk())).code, (await use('vision', mk())).code, (await use('vision', mk())).code];
  out.chatUntouched = usageOf(mobile).chat;
  const u = usageOf(mobile);
  out.usage = { lesson: u.lesson, vision: u.vision, limitLesson: u.limitLesson, limitVision: u.limitVision };
  await new Promise((r) => setTimeout(r, 2300));          // the json files are written at most every 2 s
  await stopDatabase();
  console.log(`RESULT ${JSON.stringify(out)}`);
  process.exit(0);
}

const T = runner('v19-foundation');
const { check, skip, section, summary } = T;

// in-process imports read DATA_DIR on load: a fresh folder first (never app/data)
const INPROC = tmpDir('inproc');
process.env.DATA_DIR = INPROC;
for (const k of Object.keys(process.env)) if (/^(DB_|MYSQL_|PROGRAMS_ON|LEARNER_ON|VISION_|EXCHANGE_ON|CALL_CAPTIONS_ON|AGE_GATE|MIN_AGE|AGE_MIN_YEARS|BOLO_TEST_NOW)/.test(k)) delete process.env[k];
process.env.NODE_ENV = 'test';

const L = path.join(APP, 'server', 'learning');
const imp = (rel) => import(pathToFileURL(path.join(APP, rel)).href);
const features = (s) => call(s, '', 'GET', '/api/features');
const P = (n) => portOf('foundation', n);
const AGE18 = { AGE_GATE: '1', MIN_AGE: '18' };
const ABSENT = ['/api/programs/today', '/api/programs/recommend', '/api/learner/profile', '/api/vision/scan', '/api/exchange/profile', '/api/assessments'];

try {
  // ============================================================ 1. everything off
  section('1. all switches off: the server starts exactly as before');
  {
    const s = await startServer(P(0), {});
    const f = await features(s);
    check('GET /api/features answers 200 without sign-in', f.status === 200, f);
    const want = { programs: { on: false, reason: 'OFF_BY_SWITCH' }, learner: { on: false, reason: 'OFF_BY_SWITCH' }, vision: { on: false, provider: 'pending', reason: 'OFF_BY_SWITCH' }, exchange: { on: false, reason: 'OFF_BY_SWITCH' } };
    check('the answer has exactly the four features with on / reason (vision also provider)', JSON.stringify(f.json) === JSON.stringify(want), f.json);
    check('the answer is not cached', /no-store/.test(f.headers.get('cache-control') || ''));
    let allNotFound = true; const seen = [];
    for (const p of ABSENT) { const r = await call(s, '', 'GET', p); seen.push(`${p}:${r.status}`); if (!(r.status === 404 && r.json.error === 'NOT_FOUND')) allNotFound = false; }
    check('new route paths answer 404 {"error":"NOT_FOUND"}', allNotFound, seen.join(' '));
    const u = await signIn(s);
    const me = await call(s, u.token, 'GET', '/api/me?usage=1');
    check('an old route still works (GET /api/me)', me.status === 200, me);
    check('the server log has nothing about learning', !/learning/i.test(s.log()), s.log().slice(-200));
    let last = 0;
    for (let i = 0; i < 60; i++) last = (await features(s)).status;
    check('GET /api/features is limited to 60 a minute per address (429 after that)', last === 429, last);
    await stop(s);
  }

  // ============================================================ 2. switch on, no MySQL
  section('2. PROGRAMS_ON=1 with no MySQL: server starts, routes 404, reason MYSQL_NOT_CONFIGURED');
  {
    const s = await startServer(P(1), { PROGRAMS_ON: '1', LEARNER_ON: '1', VISION_ON: '1', EXCHANGE_ON: '1', ...AGE18 });
    check('the server starts and listens', !s.exited && (await call(s, '', 'GET', '/api/health')).status === 200, s.log().slice(-300));
    const f = await features(s);
    const reasons = ['programs', 'learner', 'vision', 'exchange'].map((k) => f.json[k]?.reason);
    check('every feature says MYSQL_NOT_CONFIGURED and is off', reasons.every((r) => r === 'MYSQL_NOT_CONFIGURED') && ['programs', 'learner', 'vision', 'exchange'].every((k) => f.json[k].on === false), f.json);
    check('vision keeps provider "pending"', f.json.vision?.provider === 'pending', f.json.vision);
    let allNotFound = true;
    for (const p of ABSENT) { const r = await call(s, '', 'GET', p); if (!(r.status === 404 && r.json.error === 'NOT_FOUND')) allNotFound = false; }
    check('the new routes still answer 404 NOT_FOUND', allNotFound);
    check('one start-up log line per feature that could not start', (s.log().match(/learning: \w+ is switched on but not started \(MYSQL_NOT_CONFIGURED\)/g) || []).length === 4, s.log().slice(-400));
    await stop(s);
  }

  // ============================================================ 3. units
  section('3. units: gate, route loader, rules, clock, events');
  {
    const gate = await imp('server/learning/gate.js');
    const set = (env) => { for (const k of ['PROGRAMS_ON', 'LEARNER_ON', 'VISION_ON', 'EXCHANGE_ON', 'MYSQL_HOST', 'MYSQL_URL', 'MYSQL_DATABASE', 'MYSQL_PASSWORD', 'AGE_GATE', 'MIN_AGE', 'AGE_MIN_YEARS']) delete process.env[k]; Object.assign(process.env, env); };
    set({});
    check('switch 0 = OFF_BY_SWITCH', gate.featureState('programs').reason === 'OFF_BY_SWITCH');
    set({ PROGRAMS_ON: '1' });
    check('switch 1, no MySQL = MYSQL_NOT_CONFIGURED', gate.featureState('programs').reason === 'MYSQL_NOT_CONFIGURED');
    set({ PROGRAMS_ON: '1', MYSQL_HOST: 'db.invalid' });
    check('switch 1, MySQL set, age gate off = AGE_GATE_REQUIRED', gate.featureState('programs').reason === 'AGE_GATE_REQUIRED');
    set({ PROGRAMS_ON: '1', MYSQL_HOST: 'db.invalid', AGE_GATE: '1', MIN_AGE: '13' });
    check('age gate on but MIN_AGE 13 = AGE_GATE_REQUIRED (launch is 18+)', gate.featureState('programs').reason === 'AGE_GATE_REQUIRED');
    set({ PROGRAMS_ON: '1', MYSQL_HOST: 'db.invalid', AGE_GATE: '1', MIN_AGE: '18' });
    const ok = gate.featureState('programs');
    check('everything in place = OK, on', ok.on === true && ok.reason === 'OK', ok);
    check('LAUNCH_BANDS is 18+ only', JSON.stringify(gate.LAUNCH_BANDS) === '["18+"]');
    set({ PROGRAMS_ON: 'true', MYSQL_DATABASE: 'x', AGE_GATE: '1', MIN_AGE: '18' });
    check('"true" turns a switch on too; MYSQL_DATABASE counts as configured', gate.featureState('programs').on === true);
    set({ PROGRAMS_ON: '1', MYSQL_HOST: 'db.invalid', AGE_GATE: '1', MIN_AGE: '18' });
    let code = 0; let body = null;
    const res = { status(c) { code = c; return this; }, json(b) { body = b; } };
    gate.adultsOnly({ user: { mobile: '9000000000' } }, res, () => { code = 200; });
    check('adultsOnly answers 403 ADULTS_ONLY for an account with no 18+ answer', code === 403 && body?.error === 'ADULTS_ONLY', [code, body]);

    // loader: a temporary tree of route files
    const tree = tmpDir('tree');
    const put = (rel, feat) => { const f = path.join(tree, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `export ${feat ? `const feature = '${feat}';` : ''}\nexport function mount(router) { router.mounted.push('${rel}'); }\n`.replace('export \nexport', 'export')); };
    put('programs/b.routes.js'); put('programs/a.routes.js'); put('vision/v.routes.js'); put('exchange/e.routes.js'); put('learner/l.routes.js'); put('learner/own.routes.js', 'vision'); put('admin/x.routes.js'); put('tools/t.routes.js'); put('plain.routes.js');
    fs.writeFileSync(path.join(tree, 'programs', 'helper.js'), 'export const x = 1;\n');
    const loader = await imp('server/learning/loader.js');
    check('routeFiles: sorted, only *.routes.js, admin/ and tools/ left out', JSON.stringify(loader.routeFiles(tree)) === JSON.stringify(['exchange/e.routes.js', 'learner/l.routes.js', 'learner/own.routes.js', 'plain.routes.js', 'programs/a.routes.js', 'programs/b.routes.js', 'vision/v.routes.js']), loader.routeFiles(tree));
    const router = { mounted: [] };
    const r = await loader.mountRoutes(router, {}, tree);
    check('with only PROGRAMS_ON: programs files and learner files mount, in sorted order',
      JSON.stringify(r.mounted) === JSON.stringify(['learner/l.routes.js', 'plain.routes.js', 'programs/a.routes.js', 'programs/b.routes.js']) && JSON.stringify(router.mounted) === JSON.stringify(r.mounted), [r.mounted, router.mounted]);
    check('vision / exchange files are skipped with their reason; a module can name its own feature', r.skipped.some((x) => x.file === 'vision/v.routes.js' && x.reason === 'OFF_BY_SWITCH') && r.skipped.some((x) => x.file === 'learner/own.routes.js'), r.skipped);
    set({ PROGRAMS_ON: '1', VISION_ON: '1', MYSQL_HOST: 'db.invalid', AGE_GATE: '1', MIN_AGE: '18' });
    const router2 = { mounted: [] }; const r2 = await loader.mountRoutes(router2, {}, tree);
    check('turning vision on mounts vision files too', r2.mounted.includes('vision/v.routes.js') && r2.mounted.includes('learner/own.routes.js') && !r2.mounted.includes('exchange/e.routes.js'), r2.mounted);
    set({});
    const router3 = { mounted: [] }; const r3 = await loader.mountRoutes(router3, {}, tree);
    check('with every switch off nothing mounts', r3.mounted.length === 0 && router3.mounted.length === 0);
    fs.rmSync(tree, { recursive: true, force: true });
    check('the real tree holds route files only in the four feature folders (M4 and later add them; M9 added exchange/)', loader.routeFiles().every((f) => /^(programs|learner|vision|exchange)\/[a-z0-9-]+\.routes\.js$/.test(f)), loader.routeFiles());

    // rules
    const rules = await imp('server/learning/rules.js');
    const base = rules.loadFiles();
    check('rules file and the three program files load', base.rules.schema === 'bolo.rules/1' && ['p20', 'p30', 'p45'].every((p) => base.programs[p]?.schema === 'bolo.program/1'));
    const m = rules.applyOverrides(base, [
      { rule_key: 'rules.R1.gapPoints', value: 25 },
      { rule_key: 'p30:targets.checkpoint.speaking', value: 55 },
      { rule_key: 'rules.R1.maxShiftMin', value: 9999 },          // out of range: ignored
      { rule_key: 'scoring.bands', value: 1 },                    // not editable: ignored
      { rule_key: 'rules.NOPE.x', value: 1 },                     // unknown: ignored
    ]);
    check('an override replaces the file value', m.rules.rules.R1.gapPoints === 25 && base.rules.rules.R1.gapPoints !== 25);
    check('a program override (p30:targets...) reaches the program config', m.programs.p30.targets.checkpoint.speaking === 55 && m.programs.p20.targets.checkpoint.speaking === base.programs.p20.targets.checkpoint.speaking);
    check('out of range, not editable and unknown overrides are ignored', m.rules.rules.R1.maxShiftMin === base.rules.rules.R1.maxShiftMin && JSON.stringify(m.rules.scoring.bands) === JSON.stringify(base.rules.scoring.bands));
    check('checkOverride: NOT_EDITABLE and BAD_VALUE', rules.checkOverride('scoring.bands', 1).error === 'NOT_EDITABLE' && rules.checkOverride('rules.R1.gapPoints', 'x').error === 'BAD_VALUE' && rules.checkOverride('rules.R1.gapPoints', 25).ok === true);

    // clock
    const clock = await imp('server/learning/clock.js');
    process.env.BOLO_TEST_NOW = '2026-12-20T20:00:00.000Z';
    check('BOLO_TEST_NOW moves now() and istDay() (20:00 UTC = next day in India)', clock.now() === Date.parse('2026-12-20T20:00:00.000Z') && clock.istDay() === '2026-12-21', clock.istDay());
    process.env.NODE_ENV = 'production';
    check('in production the test time is ignored', Math.abs(clock.now() - Date.now()) < 5000);
    process.env.NODE_ENV = 'test'; delete process.env.BOLO_TEST_NOW;
    check('clock helpers: addDays, daysBetween', clock.addDays('2026-12-31', 1) === '2027-01-01' && clock.daysBetween('2026-12-01', '2026-12-31') === 30);

    // events list
    const ev = await imp('server/events.js');
    const names = {
      program_recommended: 'server', program_enrolled: 'server', program_day_started: 'server', program_day_completed: 'server', program_milestone: 'server', program_catchup: 'server',
      program_paused: 'server', program_resumed: 'server', program_switched: 'server', program_report_viewed: 'client', assessment_scored: 'server', vision_opened: 'client',
      vision_pending_shown: 'client', exchange_profile_on: 'server', exchange_invited: 'server', exchange_accepted: 'server', exchange_session_ended: 'server', exchange_report_filed: 'server',
    };
    check('the 18 learning events are in the allow-list with the right sender', Object.entries(names).every(([n, from]) => ev.SPEC[n]?.from === from), Object.entries(names).filter(([n, from]) => ev.SPEC[n]?.from !== from).map(([n]) => n));
    check('program_day_completed keeps small numbers and drops free text', JSON.stringify(Object.keys(ev.SPEC.program_day_completed.props)) === '["program","day","minutes"]' && ev.SPEC.program_day_completed.props.program('p30') === 'p30' && ev.SPEC.program_day_completed.props.program('hello') === undefined && ev.SPEC.program_day_completed.props.minutes(9999) === undefined);
    set({});
  }

  // ============================================================ 4. MySQL
  const why = await connectAdmin();
  const HAVE = !why;
  if (!HAVE) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else console.log(`\nMySQL sections SKIPPED: ${why}`); }
  if (HAVE) {
    const ver = (await q('', 'SELECT VERSION() AS v'))[0].v;
    console.log(`\nMySQL ${ver} at ${MY.host}:${MY.port} (throwaway databases ${MY.prefix}_*)`);
    const files = fs.readdirSync(path.join(APP, 'server', 'migrations')).filter((f) => f.endsWith('.sql')).sort();
    const expectTables = ['programs', 'topic_units', 'program_days', 'content_releases', 'adaptation_rule_sets', 'rule_overrides', 'assessment_items', 'learner_profiles', 'learner_skill_history', 'learner_error_patterns', 'enrollments', 'enrollment_days', 'day_blocks', 'topic_mastery', 'revision_items', 'assessments', 'plan_adjustments', 'enrollment_gates', 'learning_reports', 'path_switches', 'learning_admin_audit', 'learner_signals', 'learner_recommendations', 'vision_blocks', 'word_lessons', 'word_reports'];

    section('4. migrations 008-034 on a fresh database');
    const db = await newDb();
    {
      const nums = files.map((f) => Number(f.slice(0, 3)));
      check('migration numbers 001-046, ascending, no repeat (007 = word lessons, 042/043 = photo questions counter, 044 = blocked photos, 045 = wrong-word reports, 046 = level progress)', JSON.stringify(nums) === JSON.stringify([1, 2, 3, 4, 5, 6, 7, ...Array.from({ length: 39 }, (_, i) => 8 + i)]), nums);
      check('every new file has a "-- down:" line and exactly one statement', files.filter((f) => Number(f.slice(0, 3)) >= 8).every((f) => { const t = fs.readFileSync(path.join(APP, 'server', 'migrations', f), 'utf8'); return /^-- down: /m.test(t) && t.replace(/^\s*--.*$/gm, '').split(/;\s*(?:\n|$)/).map((x) => x.trim()).filter(Boolean).length === 1; }));
      const r = migrate(db);
      check('migrate up applies every file on the empty database (exit 0)', r.code === 0, r.out.slice(-500));
      const tables = (await q(db, 'SELECT table_name AS n FROM information_schema.tables WHERE table_schema = ?', [db])).map((x) => x.n || x.N || x.TABLE_NAME);
      check('all 26 new tables exist', expectTables.every((t) => tables.includes(t)), expectTables.filter((t) => !tables.includes(t)));
      const ledger = await q(db, 'SELECT name, checksum FROM DB.schema_migrations ORDER BY name');
      check('the ledger holds one row per file, with a checksum', ledger.length === files.length && ledger.every((x) => /^[0-9a-f]{64}$/.test(x.checksum)), ledger.length);
      const cols = (await q(db, "SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = ? AND column_name IN ('vision','lesson') AND table_name IN ('usage_daily','usage_totals')", [db])).map((x) => `${x.t || x.T}.${x.c || x.C}`).sort();
      check('usage_daily and usage_totals got the columns vision and lesson', JSON.stringify(cols) === JSON.stringify(['usage_daily.lesson', 'usage_daily.vision', 'usage_totals.lesson', 'usage_totals.vision']), cols);
      const again = migrate(db);
      check('running migrate up again changes nothing', again.code === 0 && !/applied (0\d\d)/i.test(again.out.replace(/nothing to apply/i, '')) && (await q(db, 'SELECT COUNT(*) AS n FROM DB.schema_migrations'))[0].n === files.length, again.out.slice(-300));
      const dup = await q(db, "SELECT COUNT(*) AS n FROM information_schema.statistics WHERE table_schema = ? AND table_name = 'enrollments' AND index_name = 'ux_one_active'", [db]);
      check('enrollments: one active or paused program per learner per language (unique index)', Number(dup[0].n || dup[0].N) >= 1, dup);
    }

    section('4b. the gate with a database; start-up stop when migrations are missing');
    {
      const env = { ...myEnv(db), PROGRAMS_ON: '1' };
      let s = await startServer(P(2), { ...env, AGE_GATE: '1', MIN_AGE: '18' });
      let f = await features(s);
      check('MySQL configured + age gate 18+ = programs on, reason OK', f.json.programs?.on === true && f.json.programs?.reason === 'OK' && f.json.learner?.reason === 'OFF_BY_SWITCH', f.json);
      check('the server never prints the MySQL password', !s.out.includes(MY.password));
      await stop(s);
      s = await startServer(P(2), { ...env, AGE_GATE: '0' });
      f = await features(s);
      check('age gate off = AGE_GATE_REQUIRED', f.json.programs?.reason === 'AGE_GATE_REQUIRED' && f.json.programs?.on === false, f.json);
      await stop(s);
      s = await startServer(P(2), { ...env, AGE_GATE: '1', MIN_AGE: '13' });
      f = await features(s);
      check('MIN_AGE 13 = AGE_GATE_REQUIRED', f.json.programs?.reason === 'AGE_GATE_REQUIRED', f.json);
      await stop(s);
      const empty = await newDb();
      s = await startServer(P(2), { ...myEnv(empty), PROGRAMS_ON: '1', AGE_GATE: '1', MIN_AGE: '18' }, { expectExit: true });
      check('switch on + database with no migrations: the server stops at start (exit 1) and says migrations are waiting', s.exited && s.code === 1 && /migrat/i.test(s.log()), [s.code, s.log().slice(-300)]);
      s = await startServer(P(2), { ...myEnv(db) });
      f = await features(s);
      check('all switches off but MYSQL_* set: starts, every feature OFF_BY_SWITCH, nothing else changes', f.json.programs?.reason === 'OFF_BY_SWITCH' && !/learning:/.test(s.log()), [f.json, s.log().slice(-200)]);
      await stop(s);
    }

    section('5. usage kinds lesson and vision');
    {
      const childArgs = (mobile) => ['qa/v19-foundation.mjs', '--child', 'usage', '--mobile', mobile];
      const parse = (r) => { const line = r.out.split('\n').find((l) => l.startsWith('RESULT ')); return line ? JSON.parse(line.slice(7)) : null; };
      const lim = { DAILY_LESSON: '3', DAILY_VISION: '2', DAILY_CHAT: '50' };
      const dir1 = tmpDir('usage1');
      const j = parse(run(childArgs('9000012301')[0], childArgs('9000012301').slice(1), { ...lim, DATA_DIR: dir1, NODE_ENV: 'test' }));
      check('json mode: three lesson uses pass, the fourth is DAILY_LIMIT', j && JSON.stringify(j.lesson) === '[200,200,200]' && j.fourth[0] === 429 && j.fourth[1] === 'DAILY_LIMIT', j);
      check('json mode: a refund gives one lesson use back (3 -> 2) and the next use passes', j && j.afterThree === 3 && j.afterRefund === 2 && j.again === 200, j);
      check('json mode: vision limit 2 (pass, pass, 429) and the chat counter is untouched', j && JSON.stringify(j.vision) === '[200,200,429]' && j.chatUntouched === 0, j);
      check('json mode: usageOf shows lesson, vision and their limits', j && j.usage.lesson === 3 && j.usage.vision === 2 && j.usage.limitLesson === 3 && j.usage.limitVision === 2, j?.usage);
      const hist = readJsonFile(dir1, 'usage-history.json');
      check('json mode: the day totals count lesson and vision', hist && Object.values(hist.days || {}).some((d) => d.lesson >= 3 && d.vision === 2), hist);
      const dflt = parse(run(childArgs('9000012302')[0], childArgs('9000012302').slice(1), { DATA_DIR: tmpDir('usage2'), NODE_ENV: 'test', DAILY_LESSON: '3', DAILY_VISION: '2' }));
      check('default limits: Pro 90 lesson / 10 vision, free 60 / 3', (() => { const d = parse(run('qa/v19-foundation.mjs', ['--child', 'usage', '--mobile', '9000012303'], { DATA_DIR: tmpDir('usage3'), NODE_ENV: 'test' })); return d && d.limits.pro.lesson === 90 && d.limits.pro.vision === 10 && d.limits.free.lesson === 60 && d.limits.free.vision === 3; })(), dflt?.limits);
      const mysqlEnv = { ...myEnv(db), ...lim, DB_MODE: 'mysql', DB_STORES: 'usage', DATA_DIR: tmpDir('usage4'), NODE_ENV: 'test' };
      const my = parse(run(childArgs('9000012304')[0], childArgs('9000012304').slice(1), mysqlEnv));
      check('MySQL mode: three lesson uses pass, the fourth is DAILY_LIMIT', my && JSON.stringify(my.lesson) === '[200,200,200]' && my.fourth[0] === 429, my);
      check('MySQL mode: refund gives one back and the next use passes', my && my.afterThree === 3 && my.afterRefund === 2 && my.again === 200, my);
      check('MySQL mode: vision limit 2 and chat untouched', my && JSON.stringify(my.vision) === '[200,200,429]' && my.chatUntouched === 0, my);
      const row = (await q(db, 'SELECT lesson, vision, chat FROM DB.usage_daily WHERE user_key = ?', ['9000012304']))[0];
      check('MySQL mode: usage_daily holds lesson 3 and vision 2 (the refund took one, the next use added one)', row && row.lesson === 3 && row.vision === 2 && row.chat === 0, row);
      const tot = (await q(db, 'SELECT SUM(lesson) AS l, SUM(vision) AS v FROM DB.usage_totals'))[0];
      check('MySQL mode: usage_totals holds lesson and vision too', Number(tot.l ?? tot.L) >= 3 && Number(tot.v ?? tot.V) === 2, tot);
    }

    section('6. events with consent; erase and export hooks');
    {
      const s = await startServer(P(3), { ...myEnv(db), PROGRAMS_ON: '1', ...AGE18 });
      const u = await signIn(s);
      await setAdult(s, u);
      const evs = [{ name: 'program_report_viewed', props: {} }, { name: 'vision_pending_shown', props: {} }, { name: 'vision_opened', props: { state: 'pending' } }, { name: 'program_enrolled', props: { program: 'p30', placement: true } }];
      const none = await call(s, u.token, 'POST', '/api/events', { events: evs });
      check('without analytics consent nothing is recorded (dropped, optedOut)', none.json.dropped === true && none.json.optedOut === true, none.json);
      const yes = await call(s, u.token, 'POST', '/api/events/optout', { optOut: false });
      check('the Privacy switch gives the consent', yes.status === 200 && yes.json.optOut === false, yes);
      const ok = await call(s, u.token, 'POST', '/api/events', { events: evs });
      check('with consent the 3 client events are accepted; the server-only one is rejected', ok.json.accepted === 3, ok.json);
      await sleep(1600);
      const dir = path.join(s.dir, 'events');
      const lines = fs.existsSync(dir) ? fs.readdirSync(dir).flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean)) : [];
      const names = lines.map((l) => { try { return JSON.parse(l).name; } catch { return ''; } });
      check('the events file has the 3 learning events, no program_enrolled, and no phone number', ['program_report_viewed', 'vision_pending_shown', 'vision_opened'].every((n) => names.includes(n)) && !names.includes('program_enrolled') && !lines.some((l) => l.includes(u.mobile)), names);
      await stop(s);
    }
    {
      const s = await startServer(P(4), { ...myEnv(db), PROGRAMS_ON: '1', ...AGE18 });
      const u = await signIn(s);
      await setAdult(s, u);
      const m = u.mobile; const now = new Date();
      await q(db, 'INSERT INTO DB.learner_profiles (mobile, skills, skills_n, prefs, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [m, '{}', '{}', '{}', now, now]);
      await q(db, "INSERT INTO DB.learner_signals (mobile, module, signal_key, value, at) VALUES (?, 'program', 'day_completed', ?, ?)", [m, '{"seq":1}', now]);
      await q(db, "INSERT INTO DB.learner_recommendations (mobile, kind, dedupe_key, reason_code, source_module, status, created_at, expires_at) VALUES (?, 'grammar_drill', 'x', 'R', 'program', 'open', ?, ?)", [m, now, new Date(Date.now() + 86400000)]);
      const exp = await call(s, u.token, 'GET', '/api/account/export');
      check('the data export has a learning part with this account only', exp.status === 200 && exp.json.learning?.learnerProfile?.length === 1 && exp.json.learning?.signals?.length === 1 && exp.json.learning?.recommendations?.length === 1, Object.keys(exp.json.learning || {}));
      const del = await call(s, u.token, 'POST', '/api/account/delete', {});
      check('account deletion answers ok', del.status === 200 && del.json.ok === true, del);
      const tbls = (await q(db, "SELECT table_name AS n FROM information_schema.columns WHERE table_schema = ? AND column_name = 'mobile' AND table_name <> 'usage_daily'", [db])).map((x) => x.n || x.N || x.TABLE_NAME);
      let left = 0; const bad = [];
      for (const t of tbls) { const n = Number((await q(db, `SELECT COUNT(*) AS n FROM DB.\`${t}\` WHERE mobile = ?`, [m]))[0].n); if (n) { left += n; bad.push(t); } }
      check(`no row of the deleted account is left in any of the ${tbls.length} tables with a mobile column`, left === 0, bad);
      const { ERASED_TABLES } = await imp('server/learning/erase.js');
      check('every new table is either erased by mobile / enrollment or is content, rules or audit (no table forgotten)', expectTables.every((t) => ERASED_TABLES.includes(t) || ['programs', 'topic_units', 'program_days', 'content_releases', 'adaptation_rule_sets', 'rule_overrides', 'assessment_items', 'learning_admin_audit', 'word_lessons', 'word_reports'].includes(t)), expectTables.filter((t) => !ERASED_TABLES.includes(t)));
      await stop(s);
    }
  } else {
    skip('migrations, gate with MySQL, usage in MySQL mode, erase and export', 'no MySQL');
  }
} catch (e) {
  check('the test ran without an unexpected error', false, `${e.stack || e}`.split('\n').slice(0, 4).join(' | '));
} finally {
  await stopAll();
  await dropAll();
  try { fs.rmSync(INPROC, { recursive: true, force: true }); } catch { /* temp */ }
  summary();
  process.exit(process.exitCode || 0);
}

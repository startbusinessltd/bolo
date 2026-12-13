// Adaptive Learning M12 security test (contract S1-S12): node qa/v19-security.mjs [--env-file <MySQL settings file>] [--require-mysql]
// Own server on port 8970 (a second start on 8971 with every switch OFF), fresh temp DATA_DIR, throwaway MySQL database bolo_test_* (dropped at the end).
// Test accounts 90000xxxxx only (tokens forged with the test server's own secret, like qa/v5-backend-lib.mjs: no SMS, no OTP).
// Table driven: every learning / learner / vision / exchange route is tried (1) without a token, (2) with an account that has no age, (3) with a teen,
// (4) as a second adult against the first adult's ids. Then: oversized bodies, SQL and prototype-pollution strings, admin routes, the 18+ gate,
// switches off, rate limits, no private key in src/ or dist, no photo or speech text kept, erase + export coverage of every new table.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { APP, call, connectAdmin, dropAll, hasArg, newDb, migrate, myEnv, q, run, runner, startServer, stop, stopAll } from './_v19-lib.mjs';
import { FIXTURE } from './_v19-seed.mjs';
import { SECRET, api, enable, exchangeEnv, makeAdult, seedAccounts } from './_v19-exchange-lib.mjs';
import { tmpDir } from './_v19-lib.mjs';

const T = runner('v19-security');
const { check, section, summary } = T;
const PORT = 8970; const PORT_OFF = 8971;
const KEY = 'qa-admin-key-0123456789';
const ID = (p = 'sec') => `${p}-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;

const why = await connectAdmin();
if (why) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else console.log(`MySQL not reachable, test skipped: ${why}`); summary(); process.exit(process.exitCode || 0); }

const walk = (dir) => { const out = []; if (!fs.existsSync(dir)) return out; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) { if (e.name !== 'node_modules') out.push(...walk(p)); } else out.push(p); } return out; };
const raw = async (s, token, method, url, body, type = 'application/json') => {
  const h = { 'Content-Type': type }; if (token) h.Authorization = `Bearer ${token}`;
  try { const r = await fetch(s.base + url, { method, headers: h, body }); return { status: r.status, text: await r.text() }; } catch (e) { return { status: 0, text: String(e?.code || e) }; }
};

let db; let s;
try {
  // ---------------------------------------------------------------- setup: database, release, server, accounts
  db = await newDb();
  const m = migrate(db); if (m.code !== 0) throw new Error(`migrate failed: ${m.out.slice(-300)}`);
  const sd = run('server/learning/tools/seed-content.mjs', ['--root', FIXTURE, '--minima', 'mini', '--status', 'published'], myEnv(db)); if (sd.code !== 0) throw new Error(`seed failed: ${sd.out.slice(-300)}`);
  await q(db, "UPDATE DB.content_releases SET status = 'published', published_at = NOW(3)");
  const dir = tmpDir('sec');
  const [A, B, C, NOAGE, TEEN] = seedAccounts(dir, 5);
  const ALL_ON = { PROGRAMS_ON: '1', LEARNER_ON: '1', VISION_ON: '1', BOLO_TEST_VISION: 'stub', CALL_CAPTIONS_ON: '1', ADMIN_KEY: KEY, ADMIN_FAIL_MAX: '500' };
  s = await startServer(PORT, { ...exchangeEnv(db, ALL_ON), DATA_DIR: dir });
  for (const u of [A, B, C]) await makeAdult(s, u, [A, B, C].indexOf(u));
  const teenYear = new Date().getUTCFullYear() - 15;
  const t = await call(s, TEEN.token, 'POST', '/api/me/age', { year: teenYear, month: 6 });
  { const v = JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf8'))[TEEN.mobile]?.v ?? 0;     // answering a minor age bumps the token version: forge the new token
    const now = Math.floor(Date.now() / 1000); const body = Buffer.from(JSON.stringify({ m: TEEN.mobile, v, iat: now, exp: now + 86400 })).toString('base64url');
    TEEN.token = `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`; }
  check('setup: a 15-year-old answered the age question; with MIN_AGE=18 the account is erased at once (band under13)', t.status === 200 && t.json.erased === true, t.json);
  const en = await enable(s, A, 'hi', 'en'); const eb = await enable(s, B, 'en', 'hi');
  check('setup: two adults have an exchange profile', en.status === 200 && eb.status === 200, [en.json, eb.json]);

  // A builds real data: an enrollment (started day, started block), an assessment, an invitation to B
  const enr = await api(s, A, 'POST', '/api/enrollments', { lang: 'en', programCode: 'p30', goal: 'daily', minutesPerDay: 40, recommendation: { ruleId: 'P5', recommended: 'p30' } });
  const E = enr.json.enrollmentId;
  check('setup: A enrolled', enr.status === 200 && Number.isInteger(E), enr.json);
  const st = await api(s, A, 'POST', `/api/enrollments/${E}/days/1/start`, {});
  const bl = await api(s, A, 'POST', `/api/enrollments/${E}/days/1/blocks/vocab/start`, { clientRequestId: ID() });
  check('setup: A started day 1 and the vocab block', st.status === 200 && bl.status === 200, [st.status, bl.status]);
  const as = await api(s, A, 'POST', '/api/assessments', { lang: 'en', kind: 'initial' });
  const AS = as.json.assessmentId ?? as.json.id;
  check('setup: A started an assessment', as.status === 200 && Number.isInteger(AS), as.json);
  const inv = await api(s, A, 'POST', '/api/exchange/invitations', { toUid: B.uid, mode: 'now' });
  const INV = inv.json.invitation?.id;
  check('setup: A invited B', inv.status === 200 && INV > 0, inv.json);

  const snap = async () => JSON.stringify([
    await q(db, 'SELECT id, status, learning_days_done, version FROM DB.enrollments ORDER BY id'),
    await q(db, 'SELECT COUNT(*) n FROM DB.day_blocks'), await q(db, 'SELECT COUNT(*) n FROM DB.revision_items'),
    await q(db, 'SELECT COUNT(*) n FROM DB.plan_adjustments'), await q(db, 'SELECT id, status FROM DB.assessments ORDER BY id'),
    await q(db, 'SELECT id, status FROM DB.exchange_invitations ORDER BY id'), await q(db, 'SELECT COUNT(*) n FROM DB.learner_signals'),
  ]);

  // ---------------------------------------------------------------- the route table
  const day = `/api/enrollments/${E}/days/1`;
  const ROUTES = [
    // method, url, body, scoped to the caller's own data? (true = another adult must get 403/404)
    ['GET', '/api/programs', undefined, false], ['POST', '/api/programs/recommend', { lang: 'en', goal: 'daily', minutesPerDay: 40 }, false],
    ['POST', '/api/enrollments', { lang: 'en', programCode: 'p20', goal: 'daily', minutesPerDay: 40 }, false], ['GET', '/api/enrollments', undefined, false], ['GET', '/api/enrollments/current?lang=en', undefined, false],
    ['GET', `/api/enrollments/${E}/roadmap`, undefined, true], ['POST', `${day}/uncredit`, {}, true],
    ['GET', day, undefined, true], ['POST', `${day}/start`, {}, true], ['GET', `${day}/why`, undefined, true], ['POST', `${day}/tier`, { tier: 'core' }, true],
    ['POST', `${day}/blocks/vocab/start`, { clientRequestId: ID() }, true], ['POST', `${day}/blocks/vocab/answer`, { exerciseId: 'x', choice: 0 }, true],
    ['POST', `${day}/blocks/speaking/tutor/turn`, { text: 'hello', clientRequestId: ID() }, true], ['POST', `${day}/blocks/vocab/complete`, { clientRequestId: ID() }, true],
    ['POST', `${day}/complete`, { clientRequestId: ID() }, true],
    ['GET', `/api/enrollments/${E}/catchup`, undefined, true], ['POST', `/api/enrollments/${E}/catchup`, { option: 'A', previewId: 'x' }, true],
    ['POST', `/api/enrollments/${E}/pause`, {}, true], ['POST', `/api/enrollments/${E}/resume`, {}, true], ['POST', `/api/enrollments/${E}/stop`, {}, true],
    ['POST', `/api/enrollments/${E}/milestones/cp1/start`, {}, true], ['POST', `/api/enrollments/${E}/milestones/cp1/submit`, {}, true],
    ['GET', `/api/enrollments/${E}/report`, undefined, true], ['POST', `/api/enrollments/${E}/report/refresh`, {}, true],
    ['GET', `/api/enrollments/${E}/revision/due`, undefined, true], ['POST', `/api/enrollments/${E}/revision/review`, { itemKey: 'GREET.greet.v.hello', grade: 3 }, true],
    ['POST', `/api/enrollments/${E}/switch/preview`, { toProgram: 'p20' }, true], ['POST', `/api/enrollments/${E}/switch/confirm`, { toProgram: 'p20', clientRequestId: ID() }, true],
    ['POST', '/api/assessments', { lang: 'en', kind: 'initial' }, false],
    ['POST', `/api/assessments/${AS}/answer`, { itemId: 'x', choice: 0 }, true], ['POST', `/api/assessments/${AS}/submit`, { clientRequestId: ID() }, true], ['POST', `/api/assessments/${AS}/skip`, {}, true],
    ['GET', '/api/learner/profile', undefined, false], ['PUT', '/api/learner/profile', { learnerType: 'student' }, false], ['GET', '/api/learner/summary', undefined, false],
    ['GET', '/api/learner/intelligence', undefined, false], ['PUT', '/api/learner/intelligence/consent', { on: true }, false], ['POST', '/api/learner/intelligence/reset', {}, false],
    ['GET', '/api/learner/recommendations', undefined, false], ['POST', '/api/learner/recommendations/1/act', {}, true], ['POST', '/api/learner/patterns/x/dismiss', {}, true],
    ['GET', '/api/vision/status', undefined, false], ['POST', '/api/vision/scan', 'x', false],
    ['GET', '/api/exchange/profile', undefined, false], ['PUT', '/api/exchange/profile', { enabled: false }, false], ['GET', '/api/exchange/matches', undefined, false], ['GET', '/api/exchange/topic-cards', undefined, false],
    ['POST', '/api/exchange/invitations', { toUid: 'x' }, false], ['GET', '/api/exchange/invitations', undefined, false],
    ['POST', `/api/exchange/invitations/${INV}/accept`, {}, 'invitee'], ['POST', `/api/exchange/invitations/${INV}/decline`, {}, 'invitee'], ['POST', `/api/exchange/invitations/${INV}/cancel`, {}, 'inviter'],
    ['GET', '/api/exchange/sessions/c-nope/report', undefined, true], ['POST', '/api/exchange/sessions/c-nope/rating', { rating: 5, wantAgain: true }, true],
    ['POST', '/api/exchange/hints', { callId: 'c-nope' }, false], ['POST', '/api/exchange/appeals', { text: 'x' }, false],
    ['GET', '/api/calls/c-nope/report', undefined, true], ['POST', '/api/calls/correct', { callId: 'c-nope' }, false],
  ];
  const sendAs = (u, [mth, url, body]) => (typeof body === 'string' ? raw(s, u?.token || '', mth, url, body, 'image/jpeg') : call(s, u?.token || '', mth, url, body)).then((r) => ({ status: r.status, text: r.raw ?? r.text }));

  section('1. no token = 401 on every route');
  { const bad = []; for (const r of ROUTES) { const x = await sendAs(null, r); if (x.status !== 401) bad.push(`${r[0]} ${r[1]} ${x.status}`); } check(`${ROUTES.length} routes answer 401 without a token`, !bad.length, bad.join(' | ')); }

  section('2. 18+ gate on the server: no age and a 15-year-old = 403, never data');
  { const bad = []; for (const r of ROUTES) { const x = await sendAs(NOAGE, r); if (x.status !== 403) bad.push(`${r[0]} ${r[1]} ${x.status}`); }
    check('no age answered: every route answers 403', !bad.length, bad.join(' | ')); }
  { const bad = []; for (const r of ROUTES) { const x = await sendAs(TEEN, r); if (![401, 403].includes(x.status)) bad.push(`${r[0]} ${r[1]} ${x.status}`); }
    check('a 15-year-old (account erased by the age rule): every route answers 401 or 403, never data', !bad.length, bad.join(' | ')); }
  check('the 403 for a non-adult is ADULTS_ONLY (programs, exchange, vision)', (await sendAs(NOAGE, ['GET', '/api/programs'])).text.includes('ADULTS_ONLY') && (await sendAs(NOAGE, ['GET', '/api/vision/status'])).text.includes('ADULTS_ONLY') && (await sendAs(NOAGE, ['GET', '/api/exchange/profile'])).text.includes('ADULTS_ONLY'));

  section('3. another adult cannot read or write the first adult\'s data');
  const before = await snap();
  { const bad = [];
    for (const r of ROUTES) {
      if (!r[3]) continue;
      const user = r[3] === 'inviter' ? B : C;                           // cancel is for the inviter (A): B must be refused too; accept / decline: C is a stranger
      const x = await sendAs(user, r);
      // 400 is allowed only for these five: they check the body fields BEFORE the owner (still no data and no state change; the snapshot below proves it)
      if (![403, 404, 409].includes(x.status) && !(x.status === 400 && /catchup|milestones\/cp1\/submit|switch\/confirm|assessments\/\d+\/answer|recommendations\/1\/act/.test(r[1])) || /"error":"(SERVER_ERROR)"/.test(x.text)) bad.push(`${r[0]} ${r[1]} ${x.status}`);
      if (x.status === 200) bad.push(`${r[0]} ${r[1]} 200`);
      if (user.mobile && x.text.includes(A.mobile)) bad.push(`${r[1]} leaks the other number`);
    }
    // accept / decline also refused for the inviter herself, cancel refused for the invitee
    for (const [p, u] of [['accept', A], ['decline', A], ['cancel', B]]) { const x = await sendAs(u, ['POST', `/api/exchange/invitations/${INV}/${p}`, {}]); if (x.status !== 404) bad.push(`${p} by the wrong side ${x.status}`); }
    check('every scoped route answers 403/404/409 for a stranger (never 200, never 500)', !bad.length, bad.join(' | '));
  }
  check('nothing of the first adult changed after all those attempts', (await snap()) === before);
  check('the stranger sees only own data: learner summary, profile, enrollments list hold no number of A', await (async () => {
    for (const u of ['/api/learner/summary', '/api/learner/profile', '/api/enrollments', '/api/enrollments/current?lang=en', '/api/exchange/invitations?box=out', '/api/exchange/matches']) { const x = await sendAs(C, ['GET', u]); if (x.text.includes(A.mobile) || (u.includes('enrollments') && x.text.includes(`"id":${E}`) && u === '/api/enrollments')) return false; }
    return true;
  })());
  check('own routes still work for the owner after the attacks', (await sendAs(A, ['GET', `/api/enrollments/${E}/roadmap`])).status === 200 && (await sendAs(A, ['GET', `${day}`])).status === 200);

  section('4. input validation: sizes, types, SQL strings, prototype keys, odd ids');
  const big = JSON.stringify({ lang: 'en', pad: 'x'.repeat(2.3 * 1024 * 1024) });
  const bigR = await raw(s, A.token, 'POST', '/api/enrollments', big);
  check('a JSON body over 2 MB = 413', bigR.status === 413, bigR.status);
  const bigPut = await raw(s, A.token, 'PUT', '/api/exchange/profile', big);
  check('an oversized exchange profile body = 413', bigPut.status === 413, bigPut.status);
  const hugeImg = await raw(s, A.token, 'POST', '/api/vision/scan', Buffer.alloc(3 * 1024 * 1024, 0xff), 'image/jpeg');
  check('a 3 MB photo = 413 (or the connection is cut), never stored', hugeImg.status === 413 || hugeImg.status === 0, hugeImg.status);
  check('a photo sent as JSON = 415', (await raw(s, A.token, 'POST', '/api/vision/scan', '{}', 'application/json')).status === 415);
  const SQLI = ["' OR 1=1 --", "1; DROP TABLE enrollments; --", '" UNION SELECT mobile FROM users --', "Robert'); DROP TABLE learner_signals;--"];
  { const bad = []; const tablesBefore = (await q(db, 'SELECT COUNT(*) n FROM information_schema.tables WHERE table_schema = ?', [db]))[0].n;
    for (const bad1 of SQLI) {
      const tries = [
        ['POST', '/api/enrollments', { lang: bad1, programCode: bad1, goal: bad1, minutesPerDay: bad1 }], ['POST', '/api/programs/recommend', { lang: bad1, goal: bad1 }], ['GET', `/api/programs?lang=${encodeURIComponent(bad1)}`],
        ['POST', '/api/assessments', { lang: bad1, kind: bad1 }], ['PUT', '/api/learner/profile', { learnerType: bad1, selfLevel: bad1 }], ['PUT', '/api/exchange/profile', { enabled: true, nativeLang: bad1, targetLang: bad1, topics: [bad1], goal: bad1 }],
        ['POST', '/api/exchange/invitations', { toUid: bad1, topicCode: bad1 }], ['POST', '/api/exchange/hints', { callId: bad1, level: bad1 }], ['POST', '/api/exchange/appeals', { text: bad1, caseId: bad1 }],
        ['POST', `${day}/blocks/vocab/answer`, { exerciseId: bad1, choice: bad1 }], ['POST', `/api/enrollments/${E}/revision/review`, { itemKey: bad1, grade: 3 }], ['POST', `/api/learner/patterns/${encodeURIComponent(bad1)}/dismiss`, {}],
        ['GET', `/api/enrollments/${encodeURIComponent(bad1)}/roadmap`], ['GET', `/api/enrollments/${E}/days/${encodeURIComponent(bad1)}`], ['GET', `/api/exchange/invitations?box=${encodeURIComponent(bad1)}`],
        ['GET', `/api/exchange/sessions/${encodeURIComponent(bad1)}/report`], ['GET', `/api/exchange/matches?lang=${encodeURIComponent(bad1)}`],
      ];
      for (const r of tries) { const x = await sendAs(A, r); if (x.status >= 500 || x.status === 200 && r[0] !== 'GET' && !/learner\/profile|exchange\/profile/.test(r[1])) bad.push(`${r[0]} ${r[1].slice(0, 40)} ${x.status}`); }
    }
    check('SQL injection strings are refused or harmless (no 500, no accepted junk)', !bad.length, bad.join(' | '));
    const tablesAfter = (await q(db, 'SELECT COUNT(*) n FROM information_schema.tables WHERE table_schema = ?', [db]))[0].n;
    check('no table was dropped and the enrollment still exists', tablesBefore === tablesAfter && (await q(db, 'SELECT COUNT(*) n FROM DB.enrollments WHERE mobile = ?', [A.mobile]))[0].n >= 1);
    check('the injected text was not stored in the learner profile', !JSON.stringify(await q(db, 'SELECT * FROM DB.learner_profiles WHERE mobile = ?', [A.mobile])).includes('DROP TABLE'));
  }
  { const poison = '{"__proto__":{"polluted":true,"isAdmin":true},"constructor":{"prototype":{"polluted":true}},"lang":"en","enabled":false,"learnerType":"student"}';
    const bad = [];
    for (const [mth, url] of [['POST', '/api/enrollments'], ['PUT', '/api/learner/profile'], ['PUT', '/api/exchange/profile'], ['POST', '/api/programs/recommend'], ['POST', '/api/assessments'], ['POST', `${day}/tier`], ['POST', '/api/exchange/appeals'], ['POST', '/api/exchange/hints'], ['POST', `/api/assessments/${AS}/submit`], ['PUT', '/api/learner/intelligence/consent']]) {
      const x = await raw(s, A.token, mth, url, poison); if (x.status >= 500 || /polluted|isAdmin/.test(x.text)) bad.push(`${mth} ${url} ${x.status}`);
    }
    const adm = await raw(s, '', 'PUT', '/api/admin/learning/rules', poison);
    check('prototype-pollution keys (__proto__, constructor) never cause a 500 or an echo', !bad.length, bad.join(' | '));
    check('afterwards the server still works for everyone (no polluted object)', (await sendAs(B, ['GET', '/api/programs'])).status === 200 && (await sendAs(B, ['GET', '/api/exchange/profile'])).status === 200 && !(await sendAs(B, ['GET', '/api/learner/profile'])).text.includes('isAdmin') && adm.status === 401);
  }
  check('ids that are not plain numbers = 404/400, not an error: 0, -1, 1e3, 007, 99999999999999999999, [object]', await (async () => {
    for (const id of ['0', '-1', '1e3', '007', '99999999999999999999', '%5Bobject%5D', '1.5']) { const x = await sendAs(A, ['GET', `/api/enrollments/${id}/roadmap`]); if (![400, 404].includes(x.status)) return false; }
    return true;
  })());
  check('arrays and strings as a body are refused (400), not a crash', await (async () => {
    for (const [mth, url] of [['POST', '/api/enrollments'], ['PUT', '/api/exchange/profile'], ['POST', '/api/exchange/invitations'], ['POST', '/api/exchange/appeals'], ['POST', '/api/assessments'], ['POST', '/api/programs/recommend']]) {
      for (const body of ['[1,2]', '"text"', 'null', '123']) { const x = await raw(s, A.token, mth, url, body); if (x.status !== 400) return false; }
    }
    return true;
  })());
  check('the long-text fields are cut or refused (a 5000 character appeal and nickname-like text)', (await sendAs(A, ['POST', '/api/exchange/appeals', { text: 'a'.repeat(5000) }])).status === 400 && (await sendAs(A, ['POST', `/api/assessments/${AS}/submit`, { clientRequestId: 'x'.repeat(500) }])).status === 400);
  check('an unknown learning path answers 404 {"error":"NOT_FOUND"}', await (async () => { const x = await sendAs(A, ['GET', '/api/enrollments/1/nothing']); return x.status === 404; })());

  section('5. admin routes need the admin key');
  const ADMIN = [
    ['GET', '/api/admin/learning/overview'], ['GET', '/api/admin/learning/content'], ['GET', '/api/admin/learning/content/unit/GREET'], ['POST', '/api/admin/learning/content/validate', {}],
    ['GET', '/api/admin/learning/releases'], ['POST', '/api/admin/learning/releases/1/status', { status: 'retired' }], ['POST', '/api/admin/learning/releases/1/rollback', {}],
    ['GET', '/api/admin/learning/rules'], ['PUT', '/api/admin/learning/rules', { key: 'rules.R1.gapPoints', value: 1 }], ['POST', '/api/admin/learning/rules', { key: 'x', value: 1 }], ['DELETE', '/api/admin/learning/rules/x'], ['POST', '/api/admin/learning/rules/reset', { key: 'x' }],
    ['GET', '/api/admin/learning/audit'], ['GET', '/api/admin/learning/analytics'], ['GET', '/api/admin/learning/learners'], ['GET', '/api/admin/learning/learners/1'], ['POST', '/api/admin/learning/jobs/retention', {}],
    ['GET', '/api/admin/exchange/cases'], ['GET', '/api/admin/exchange/cases/1'], ['POST', '/api/admin/exchange/cases/1/action', { action: 'dismiss' }], ['GET', '/api/admin/exchange/overview'],
  ];
  { const bad = [];
    for (const [mth, url, body] of ADMIN) {
      for (const hdr of [{}, { 'X-Admin-Key': 'wrong-key-wrong-key-wrong' }, { Authorization: `Bearer ${A.token}` }]) {
        const r = await fetch(s.base + url, { method: mth, headers: { 'Content-Type': 'application/json', ...hdr }, body: body === undefined ? undefined : JSON.stringify(body) });
        if (r.status !== 401) bad.push(`${mth} ${url} ${r.status}`);
      }
    }
    check(`${ADMIN.length} admin routes answer 401 without the key, with a wrong key, and with a learner's token`, !bad.length, bad.join(' | '));
  }
  { const r = await fetch(`${s.base}/api/admin/learning/learners`, { headers: { 'X-Admin-Key': KEY } }); const t2 = await r.text();
    check('with the key the learner list works and holds no full mobile number', r.status === 200 && !/90000\d{5}/.test(t2), r.status);
    const ov = await (await fetch(`${s.base}/api/admin/exchange/overview`, { headers: { 'X-Admin-Key': KEY } })).text();
    check('the exchange admin overview holds no full mobile number', !/90000\d{5}/.test(ov)); }
  check('an admin preflight (OPTIONS) from another site gets no CORS permission', await (async () => { const r = await fetch(`${s.base}/api/admin/learning/rules`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'x-admin-key' } }); return !r.headers.get('access-control-allow-origin') || r.headers.get('access-control-allow-origin') !== 'https://evil.example'; })());
  check('a learner route from another origin is not allowed by CORS', await (async () => { const r = await fetch(`${s.base}/api/programs`, { headers: { Origin: 'https://evil.example', Authorization: `Bearer ${A.token}` } }); const o = r.headers.get('access-control-allow-origin'); return !o || (o !== '*' && o !== 'https://evil.example'); })());

  section('6. rate limits exist on the new routes');
  { // static: every route definition names a limiter (or the admin gate, which locks out repeated wrong keys)
    const files = walk(path.join(APP, 'server', 'learning')).filter((f) => f.endsWith('.routes.js') && !f.includes(`${path.sep}admin${path.sep}`));
    const missing = [];
    for (const f of files) {
      const txt = fs.readFileSync(f, 'utf8');
      for (const mt of txt.matchAll(/router\.(get|post|put|patch|delete)\(([^\n]*)/g)) { const line = mt[2]; if (!/limit\(|guard\(|\.\.\.guard|captionsRoute/.test(line)) missing.push(`${path.relative(APP, f)}: ${mt[0].slice(0, 70)}`); }
      if (/router\.(get|post|put|patch|delete)/.test(txt) && !/limit/.test(txt)) missing.push(`${path.relative(APP, f)}: no limiter at all`);
    }
    check('every learner-facing route definition carries a rate limiter (static read of the route files)', !missing.length, missing.join(' | '));
    const noAuth = [];
    for (const f of files) { const txt = fs.readFileSync(f, 'utf8'); if (/router\.(get|post|put|patch|delete)/.test(txt) && !/\bauth\b/.test(txt)) noAuth.push(path.relative(APP, f)); }
    check('every route file uses the sign-in guard', !noAuth.length, noAuth.join(' | '));
  }
  { const U = [A, B, C];
    let hit = 0; for (let i = 0; i < 75; i++) { const x = await sendAs(C, ['GET', '/api/vision/status']); if (x.status === 429) { hit++; break; } }
    check('vision status (60 a minute) answers 429 when hammered', hit === 1);
    hit = 0; for (let i = 0; i < 14; i++) { const x = await sendAs(U[1], ['POST', '/api/assessments', { lang: 'en', kind: 'initial' }]); if (x.status === 429) { hit++; break; } }
    check('starting assessments (10 an hour) answers 429 when hammered', hit === 1);
    hit = 0; for (let i = 0; i < 35; i++) { const x = await sendAs(A, ['PUT', '/api/exchange/profile', { enabled: true, nativeLang: 'hi', targetLang: 'en', selfLevel: 'B1', goal: 'work', topics: ['intro'] }]); if (x.status === 429) { hit++; break; } }
    check('exchange profile writes (30 a minute) answer 429 when hammered', hit === 1);
  }

  section('7. no private key in the web code, no photo or speech text kept');
  { const patterns = [/gsk_[A-Za-z0-9]{20,}/, /sk-or-[A-Za-z0-9-]{16,}/, /sk-[A-Za-z0-9]{32,}/, /AIza[0-9A-Za-z_-]{30,}/, /GROQ_API_KEY/, /OPENROUTER_API_KEY/, /VISION_API_KEY/, /MYSQL_PASSWORD/, /ADMIN_KEY/, /AUTH_SECRET/];
    for (const [label, root] of [['src', path.join(APP, 'src')], ['dist', path.join(APP, 'dist')]]) {
      if (!fs.existsSync(root)) { check(`${label}/ exists to be scanned`, false, 'missing - run npm run build first'); continue; }
      const hits = [];
      for (const f of walk(root)) { if (!/\.(js|mjs|ts|tsx|html|css|json|map)$/.test(f)) continue; const txt = fs.readFileSync(f, 'utf8'); for (const p of patterns) if (p.test(txt)) hits.push(`${path.relative(APP, f)} ${p}`); }
      check(`no provider key pattern or secret name in ${label}/`, !hits.length, hits.slice(0, 6).join(' | '));
    }
    const sec = [];
    for (const f of walk(path.join(APP, 'src'))) { if (!/\.(ts|tsx)$/.test(f)) continue; const txt = fs.readFileSync(f, 'utf8'); if (/process\.env\.[A-Z_]*(KEY|SECRET|PASSWORD)/.test(txt)) sec.push(path.relative(APP, f)); }
    check('the web code reads no key or secret from the environment', !sec.length, sec.join(' | '));
  }
  { const { testImage } = await import(`file:///${path.join(APP, 'server/learning/vision/stub-adapter.js').replace(/\\/g, '/')}`);
    const PHOTO = 'SECURITY-PHOTO-MARKER-91827364';
    const photo = testImage(`BOLO-TEST-IMAGE-v1${PHOTO}`);
    await call(s, A.token, 'POST', '/api/consents', { consents: { vision: true }, source: 'camera' });
    const r = await raw(s, A.token, 'POST', '/api/vision/scan', photo, 'image/jpeg');
    check('a stub scan works (the pipeline ran)', r.status === 200, r.status);
    const SPEECH = 'zzSpokenSecretSentence8841 I like tea';
    await sendAs(A, ['POST', `${day}/blocks/speaking/tutor/turn`, { text: SPEECH, clientRequestId: ID() }]);
    await sendAs(A, ['POST', `${day}/blocks/speaking/start`, { clientRequestId: ID() }]);
    await sendAs(A, ['POST', `${day}/blocks/speaking/tutor/turn`, { text: SPEECH, history: [], clientRequestId: ID() }]);
    await sendAs(A, ['POST', `/api/assessments/${AS}/submit`, { clientRequestId: ID(), rubricTexts: [{ code: 'speak1', text: SPEECH }] }]);
    const needles = [PHOTO, Buffer.from(PHOTO).toString('base64').slice(0, 20), 'zzSpokenSecretSentence8841'];
    const found = [];
    for (const f of walk(s.dir)) { const b = fs.readFileSync(f); for (const n of needles) if (b.includes(Buffer.from(n))) found.push(path.relative(s.dir, f)); }
    check('no photo bytes or spoken text in the data folder', !found.length, found.join(' | '));
    check('no photo bytes or spoken text in the server output', !needles.some((n) => s.out.includes(n)) && !/\/9j\//.test(s.out));
    const cols = await q(db, "SELECT table_name t, column_name c FROM information_schema.columns WHERE table_schema = ? AND data_type IN ('varchar','text','mediumtext','longtext','json','blob','longblob','mediumblob','char')", [db]);
    const dbHits = [];
    for (const { t: tb, c } of cols) for (const n of needles) { const n2 = (await q(db, `SELECT COUNT(*) n FROM DB.\`${tb}\` WHERE CAST(\`${c}\` AS CHAR) LIKE ?`, [`%${n}%`]))[0].n; if (n2) dbHits.push(`${tb}.${c}`); }
    check('no photo bytes or spoken text in any text, JSON or blob column of the database', !dbHits.length, dbHits.join(' | '));
  }

  section('8. erase and export cover every new table');
  { const uidOfA = A.uid;
    const tables = (await q(db, "SELECT DISTINCT table_name t, column_name c FROM information_schema.columns WHERE table_schema = ? AND (column_name REGEXP 'mobile' OR column_name IN ('uid','a_uid','b_uid','user_uid')) ORDER BY 1, 2", [db]));
    const NEW = tables.filter(({ t: tb }) => !['usage_daily', 'usage_totals', 'user_data', 'learner_memory', 'call_feature_daily', 'call_reports'].includes(tb) && !/^(umzug|migrations|SequelizeMeta)/i.test(tb));
    console.log(`   tables with a person column (checked after delete): ${NEW.map((x) => `${x.t}.${x.c}`).join(', ')}`);
    const ex = await call(s, A.token, 'GET', '/api/account/export');
    const exText = ex.raw;
    check('the export of A holds A\'s learning and exchange data and not B\'s', ex.status === 200 && /"enrollments"/.test(exText) && !exText.includes(B.mobile), ex.status);
    check('the export names the learning sections (enrollments, assessments, signals) and the exchange profile', /"assessments"/.test(exText) && /"learnerProfile"/.test(exText) && /exchange/i.test(exText));
    for (const u of [A]) { await call(s, u.token, 'POST', '/api/learner/intelligence/consent', {}); }
    const rowsFor = async (mobile, uid) => { const left = []; for (const { t: tb, c } of NEW) { const v = /mobile/.test(c) ? mobile : uid; if (!v) continue; const n = (await q(db, `SELECT COUNT(*) n FROM DB.\`${tb}\` WHERE \`${c}\` = ?`, [v]))[0].n; if (n) left.push(`${tb}.${c}=${n}`); } return left; };
    const had = await rowsFor(A.mobile, uidOfA);
    check('before delete, A has rows in the new tables (the test is meaningful)', had.length >= 5, had.join(', '));
    const del = await call(s, A.token, 'POST', '/api/account/delete', {});
    check('delete my account = 200', del.status === 200, del.json);
    const left = await rowsFor(A.mobile, uidOfA);
    check('after delete no new table holds a row of A (by mobile or uid)', !left.length, left.join(', '));
    check('B\'s data is untouched by A\'s delete', (await rowsFor(B.mobile, B.uid)).length > 0);
    const invLeft = await q(db, 'SELECT COUNT(*) n FROM DB.exchange_invitations WHERE a_mobile = ? OR b_mobile = ?', [A.mobile, A.mobile]).catch(() => [{ n: 0 }]);
    check('invitations that named A are gone', Number(invLeft[0].n) === 0);
  }
  await stop(s);

  section('9. every switch OFF: routes answer 404 and no data is touched');
  { const before2 = await snap();
    const off = await startServer(PORT_OFF, { ...exchangeEnv(db, { ADMIN_KEY: KEY, ADMIN_FAIL_MAX: '500' }), EXCHANGE_ON: '', PROGRAMS_ON: '', LEARNER_ON: '', VISION_ON: '', DATA_DIR: dir });
    s = off;
    const bad = [];
    for (const r of ROUTES) { const x = await sendAs(B, r); if (x.status !== 404) bad.push(`${r[0]} ${r[1]} ${x.status}`); }
    check('every new route answers 404 with the switches off (valid sign-in)', !bad.length, bad.slice(0, 8).join(' | '));
    check('GET /api/features says OFF_BY_SWITCH for each part', await (async () => { const f = await call(off, '', 'GET', '/api/features'); return f.status === 200 && ['programs', 'learner', 'exchange'].every((k) => f.json[k]?.on === false && f.json[k]?.reason === 'OFF_BY_SWITCH') && f.json.vision?.on === false; })());
    check('no row of the learning tables changed while the switches were off', (await snap()) === before2);
    const t3 = await q(db, 'SELECT COUNT(*) n FROM DB.learner_signals'); const t4 = JSON.stringify(await q(db, 'SELECT id, status FROM DB.exchange_invitations ORDER BY id'));
    await sendAs(B, ['POST', '/api/enrollments', { lang: 'en', programCode: 'p20', goal: 'daily', minutesPerDay: 40 }]);
    check('a write attempt with the switches off creates nothing', (await q(db, 'SELECT COUNT(*) n FROM DB.learner_signals'))[0].n === t3[0].n && JSON.stringify(await q(db, 'SELECT id, status FROM DB.exchange_invitations ORDER BY id')) === t4 && (await q(db, 'SELECT COUNT(*) n FROM DB.enrollments WHERE mobile = ?', [B.mobile]))[0].n === 0);
    const adminOff = await fetch(`${off.base}/api/admin/exchange/cases`, { headers: { 'X-Admin-Key': KEY } });
    check('the exchange admin routes are 404 with the exchange switch off', adminOff.status === 404, adminOff.status);
  }
} catch (e) {
  check('the test ran without an unexpected error', false, e?.stack || String(e));
} finally {
  await stopAll();
  await dropAll();
}
summary();

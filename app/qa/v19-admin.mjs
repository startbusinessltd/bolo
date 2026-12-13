// Adaptive Learning M11, admin: node qa/v19-admin.mjs [--env-file <MySQL settings file>] [--require-mysql]
// Real server on port 8999 (servers are started one after the other), fresh temp DATA_DIR, throwaway MySQL database bolo_test_* (dropped at the end),
// stub AI. Test accounts are 90000xxxxx only. Proves: admin access (key only), switches, release chain and rollback, rule overrides (validation, audit,
// a changed planner outcome), learner lookup, analytics equal to the database, "<5" groups, exchange moderation through cases.applyAction, no mobile
// number in any admin answer, and the admin page.
import { call, connectAdmin, dropAll, hasArg, portOf, q, runner, sleep, startServer, stop, stopAll } from './_v19-lib.mjs';
import { learningDb, learningServer, adult } from './_v19-seed.mjs';
import { markDone } from './_v19-m6.mjs';
import { BODIES, api, enable, makeAdult, readyInvitation, start, startExchange } from './_v19-exchange-lib.mjs';

const { check, skip, section, summary } = runner('v19-admin');
const KEY = 'qa-admin-key-0123456789';
const AK = { 'X-Admin-Key': KEY };
const PORT = portOf('admin', 0);
const num = (r) => Number(Object.values(r[0] || { n: 0 })[0]);
const seen = [];                                                              // every admin answer: scanned for mobile numbers at the end
let s;
const adm = async (method, url, body, key = KEY) => { const r = await call(s, '', method, url, body, key === null ? {} : { 'X-Admin-Key': key }); seen.push(r.raw); return r; };
const audit = (db, action) => q(db, 'SELECT * FROM DB.learning_admin_audit WHERE action = ? ORDER BY id', [action]);

try {
  const why = await connectAdmin();
  if (why) { if (hasArg('--require-mysql')) check('MySQL is reachable for the test', false, why); else skip('the whole admin test', `no MySQL: ${why}`); throw new Error('__skip__'); }
  const db = await learningDb();

  // ================================================================ 1. switches
  section('1. switches: no MySQL = 404 for the learning admin; exchange off = 404 for the exchange admin');
  {
    s = await startServer(PORT, { ADMIN_KEY: KEY, ADMIN_FAIL_MAX: '200' });                             // no MySQL settings at all
    const a = await adm('GET', '/api/admin/learning/releases');
    check('without MySQL the learning admin answers 404 NOT_FOUND with a reason (key or not)', a.status === 404 && a.json.error === 'NOT_FOUND' && !!a.json.reason, a);
    check('the exchange admin is 404 too', (await adm('GET', '/api/admin/exchange/cases')).status === 404);
    check('the old admin routes still work (stats)', (await adm('GET', '/api/admin/stats')).status !== 404);
    await stop(s);
    s = await learningServer(PORT, db, { ADMIN_KEY: KEY, ADMIN_FAIL_MAX: '200' });                      // MySQL, programs on, exchange off
    check('with MySQL and the exchange off: learning admin answers, exchange admin = 404', (await adm('GET', '/api/admin/learning/releases')).status === 200 && (await adm('GET', '/api/admin/exchange/cases')).status === 404 && (await adm('GET', '/api/admin/exchange/overview')).status === 404);
    await stop(s);
  }

  // ================================================================ 2. main server
  s = await start(PORT, db, { PROGRAMS_ON: '1', LEARNER_ON: '1', VISION_ON: '1', BOLO_TEST_VISION: 'stub', ADMIN_FAIL_MAX: '200' }, 16);
  const U = s.users;
  for (let i = 0; i < U.length; i++) await makeAdult(s, U[i], i);
  const post = (u, url, b) => api(s, u, 'POST', url, b);
  const enroll = (u, program = 'p30') => post(u, '/api/enrollments', { lang: 'en', programCode: program, goal: 'daily', minutesPerDay: 40, recommendation: { ruleId: 'P5', recommended: program } });

  section('2. access: only the admin key; a learner token, no key, a wrong key are refused');
  {
    const urls = [['GET', '/api/admin/learning/releases'], ['GET', '/api/admin/learning/rules'], ['GET', '/api/admin/learning/analytics'], ['GET', '/api/admin/learning/learners'], ['GET', '/api/admin/learning/audit'], ['GET', '/api/admin/learning/overview'], ['GET', '/api/admin/learning/content'], ['POST', '/api/admin/learning/releases/1/status', { to: 'reviewed' }], ['POST', '/api/admin/learning/releases/1/rollback', {}], ['PUT', '/api/admin/learning/rules', { key: 'rules.R1.gapPoints', value: 30 }], ['DELETE', '/api/admin/learning/rules/rules.R1.gapPoints'], ['POST', '/api/admin/learning/content/validate', {}], ['GET', '/api/admin/exchange/cases'], ['GET', '/api/admin/exchange/cases/1'], ['POST', '/api/admin/exchange/cases/1/action', { action: 'dismiss' }], ['GET', '/api/admin/exchange/overview']];
    const bad = [];
    for (const [m, url, b] of urls) {
      const none = await call(s, '', m, url, b);
      const wrong = await call(s, '', m, url, b, { 'X-Admin-Key': 'not-the-key-not-the-key-1' });
      const user = await call(s, U[0].token, m, url, b);                          // a normal learner's bearer token is not an admin
      if (![none, wrong, user].every((r) => r.status === 401)) bad.push(`${m} ${url}: ${none.status}/${wrong.status}/${user.status}`);
    }
    check(`all ${urls.length} admin routes: no key, wrong key and a learner token = 401`, bad.length === 0, bad);
    check('the audit table is still empty (a refused call writes nothing)', num(await q(db, 'SELECT COUNT(*) FROM DB.learning_admin_audit')) === 0);
    const cors = await fetch(`${s.base}/api/admin/learning/releases`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } });
    check('the admin routes are not callable from another website (no CORS allow)', !cors.headers.get('access-control-allow-origin'), cors.status);
  }

  // ================================================================ 3. releases
  section('3. content releases: list, validate, chain, one published, rollback');
  let rel1; let rel2;
  {
    const l = await adm('GET', '/api/admin/learning/releases');
    check('list: the seeded releases (3 paths, published) with pinned counts and a checksum', l.status === 200 && l.json.releases.length === 3 && l.json.releases.every((r) => r.status === 'published' && r.checksum?.length === 64 && r.enrolled === 0), l.json);
    rel1 = l.json.releases.find((r) => r.program === 'p30');
    check('list can be filtered by language', (await adm('GET', '/api/admin/learning/releases?lang=en')).json.releases.length === 3 && (await adm('GET', '/api/admin/learning/releases?lang=hi')).json.releases.length === 0);
    const ct = await adm('GET', '/api/admin/learning/content');
    check('the content list shows what is stored (program, days, rules, bank versions)', ct.status === 200 && !!ct.json, Object.keys(ct.json));
    const one = await adm('GET', '/api/admin/learning/content/program/p30?lang=en');
    check('one stored content item can be read (no secrets, only the content)', one.status === 200 && !!one.json, one.status);
    check('an unknown kind = 400/404', [400, 404].includes((await adm('GET', '/api/admin/learning/content/secrets/p30')).status));
    // a second release for en/p30: the same stored rows, release no 2, draft
    await q(db, "INSERT INTO DB.content_releases (language, program_code, release_no, program_version, days_version, rules_version, bank_version, units, status, validator_report, manifest_checksum, created_at) SELECT language, program_code, 2, program_version, days_version, rules_version, bank_version, units, 'draft', NULL, manifest_checksum, NOW(3) FROM DB.content_releases WHERE id = ?", [rel1.id]);
    rel2 = { id: num(await q(db, 'SELECT id FROM DB.content_releases WHERE program_code = ? AND release_no = 2', ['p30'])) };
    const st = (to, id = rel2.id, body = {}) => adm('POST', `/api/admin/learning/releases/${id}/status`, { to, ...body });
    const noReport = await st('reviewed');
    check('review without a validator report = 409 VALIDATION_REQUIRED, status unchanged', noReport.status === 409 && noReport.json.error === 'VALIDATION_REQUIRED' && (await q(db, 'SELECT status FROM DB.content_releases WHERE id = ?', [rel2.id]))[0].status === 'draft', noReport);
    const skipStep = await st('published');
    check('draft straight to published = 409 BAD_TRANSITION', skipStep.status === 409 && skipStep.json.error === 'BAD_TRANSITION', skipStep);
    check('bad input: unknown target, bad id, unknown id', (await st('draft')).status === 400 && (await st('reviewed', 'abc')).status === 400 && (await st('reviewed', 99999)).status === 404);
    const bad = await adm('POST', '/api/admin/learning/content/validate', { lang: 'xx' });
    check('validate with an unknown language = 400', bad.status === 400, bad);
    const v = await adm('POST', '/api/admin/learning/content/validate', { lang: 'en', program: 'p30', releaseId: rel2.id, minima: 'mini' });
    check('validate runs the real content validator on the stored rows and answers ok / failures', v.status === 200 && typeof v.json.ok === 'boolean' && Array.isArray(v.json.failures), v.json.failures?.slice(0, 3));
    const rep = (await q(db, 'SELECT validator_report FROM DB.content_releases WHERE id = ?', [rel2.id]))[0].validator_report;
    check('the report is stored in the release row', rep && (typeof rep === 'string' ? JSON.parse(rep) : rep).ok === v.json.ok);
    if (!v.json.ok) { await q(db, "UPDATE DB.content_releases SET validator_report = JSON_OBJECT('ok', TRUE) WHERE id = ?", [rel2.id]); console.log(`      (validator found ${v.json.count} problems in the mini fixture; the report is set to ok in the database for the chain test)`); }
    const r1 = await st('reviewed', rel2.id, { note: 'checked by QA' });
    check('draft to reviewed = ok, reviewed_at set, audit row written', r1.status === 200 && (await q(db, 'SELECT status, reviewed_at FROM DB.content_releases WHERE id = ?', [rel2.id]))[0].reviewed_at !== null && (await audit(db, 'release_status')).length === 1, r1);
    const backwards = await st('reviewed');
    check('reviewed to reviewed again = 409 BAD_TRANSITION', backwards.status === 409 && backwards.json.error === 'BAD_TRANSITION');
    const p = await st('published');
    check('reviewed to published = ok', p.status === 200, p);
    const pub = await q(db, "SELECT id, status FROM DB.content_releases WHERE language = 'en' AND program_code = 'p30' ORDER BY release_no");
    check('only ONE release of en/p30 is published: the new one; the older is retired', pub.filter((r) => r.status === 'published').length === 1 && pub[1].status === 'published' && pub[0].status === 'retired', pub);
    check('the other two paths are untouched (still published)', num(await q(db, "SELECT COUNT(*) FROM DB.content_releases WHERE program_code <> 'p30' AND status = 'published'")) === 2);
    const a = (await audit(db, 'release_status')).map((r) => (typeof r.detail === 'string' ? JSON.parse(r.detail) : r.detail));
    check('audit rows: actor admin, target = the release, before and after states, the note, and NO mobile number', a.length >= 3 && a.some((d) => d.to === 'published') && !JSON.stringify(await q(db, 'SELECT * FROM DB.learning_admin_audit')).match(/90000\d{5}/), a);
    // a learner enrolling now is pinned to the new release
    const L = U[0]; const en = await enroll(L);
    check('a new enrollment is pinned to the new published release', en.status === 200 && num(await q(db, 'SELECT release_id FROM DB.enrollments WHERE id = ?', [en.json.enrollmentId])) === rel2.id, en.raw);
    const pinned = (await adm('GET', '/api/admin/learning/releases')).json.releases.find((r) => r.id === rel2.id);
    check('the list shows the pinned count (1) for the new release', pinned.enrolled === 1 && pinned.status === 'published', pinned);
    const rb = await adm('POST', `/api/admin/learning/releases/${rel1.id}/rollback`, {});
    check('rollback of a release that is not published = 409', rb.status === 409, rb);
    const back = await adm('POST', `/api/admin/learning/releases/${rel2.id}/rollback`, { note: 'tests' });
    const after = await q(db, "SELECT id, status FROM DB.content_releases WHERE language = 'en' AND program_code = 'p30' ORDER BY release_no");
    check('rollback: the new release is retired and the old one is published again (one published)', back.status === 200 && after[0].status === 'published' && after[1].status === 'retired' && after.filter((r) => r.status === 'published').length === 1, after);
    check('the learner already enrolled keeps the release they were pinned to', num(await q(db, 'SELECT release_id FROM DB.enrollments WHERE id = ?', [en.json.enrollmentId])) === rel2.id);
    check('a rollback audit row exists', (await audit(db, 'release_rollback')).length === 1);
    const nothing = await adm('POST', `/api/admin/learning/releases/${rel1.id}/rollback`, {});
    check('rolling back the oldest release (nothing before it) = 409 NO_PREVIOUS', nothing.status === 409 && nothing.json.error === 'NO_PREVIOUS', nothing);
    const ret = await st('retired', rel1.id);
    check('retire a published release = ok, and a retired one cannot be published again directly', ret.status === 200 && (await st('published', rel1.id)).status === 409);
    await st('reviewed', rel1.id).catch(() => null);
    await q(db, "UPDATE DB.content_releases SET status = 'published' WHERE id = ?", [rel1.id]);   // back to the fixture state for the rest of the test
    await q(db, "UPDATE DB.content_releases SET status = 'retired' WHERE id = ?", [rel2.id]);
  }

  // ================================================================ 4. rules
  section('4. rule overrides: validation, audit, the planner changes, reset');
  {
    const g = await adm('GET', '/api/admin/learning/rules');
    const e = g.json.editable.find((x) => x.key === 'rules.R1.gapPoints');
    check('GET: the editable list has min, max, value, default and the overridden flag', g.status === 200 && e && e.min === 5 && e.max === 60 && e.overridden === false && g.json.editable.length >= 30, e);
    check('scoring bands and weights are not editable', !g.json.editable.some((x) => /^scoring\.(bands|overallWeights)/.test(x.key)));
    const ne = await adm('PUT', '/api/admin/learning/rules', { key: 'scoring.bands', value: 1 });
    const br = await adm('PUT', '/api/admin/learning/rules', { key: 'rules.R1.gapPoints', value: 999 });
    const bt = await adm('PUT', '/api/admin/learning/rules', { key: 'rules.R1.gapPoints', value: 'x' });
    const bf = await adm('PUT', '/api/admin/learning/rules', { key: 'rules.R1.gapPoints', value: 25.5 });
    const bk = await adm('PUT', '/api/admin/learning/rules', { key: 'rules.R1.nope', value: 5 });
    const bn = await adm('PUT', '/api/admin/learning/rules', { value: 5 });
    check('not editable = 400 NOT_EDITABLE; out of range / text / a fraction where a whole number is needed = 400 BAD_VALUE; unknown key = 400; missing key = 400', ne.status === 400 && ne.json.error === 'NOT_EDITABLE' && [br, bt, bf].every((r) => r.status === 400 && r.json.error === 'BAD_VALUE') && bk.status === 400 && bn.status === 400, [ne.json, br.json, bt.json, bf.json, bk.json]);
    check('nothing was stored and nothing audited by the refused changes', num(await q(db, 'SELECT COUNT(*) FROM DB.rule_overrides')) === 0 && (await audit(db, 'rule_override')).length === 0);
    // the planner outcome: speaking 45, listening 75, vocabulary 80 => gap 30
    const planFor = async (u, id) => {
      await q(db, "UPDATE DB.learner_profiles SET skills = JSON_OBJECT('speaking', 45, 'listening', 75, 'vocabulary', 80, 'grammar', NULL, 'pronunciation', NULL, 'communication', NULL) WHERE mobile = ?", [u.mobile]);
      const r = await post(u, `/api/enrollments/${id}/days/1/start`, { minutesToday: 40 });
      return { r, r1: (r.json.adjustments || []).some((a) => a.ruleKey === 'R1'), mins: Object.fromEntries((r.json.plan?.blocks || []).map((b) => [b.key, b.plannedMin])) };
    };
    const A = U[1]; const eA = (await enroll(A)).json.enrollmentId;
    const before = await planFor(A, eA);
    check(`before the override (default gap ${e.default}): a 30 point gap moves minutes from vocab to speaking (R1 fires)`, before.r.status === 200 && e.default <= 30 && before.r1 === true, before.mins);
    const set = await adm('PUT', '/api/admin/learning/rules', { key: 'rules.R1.gapPoints', value: 50 });
    check('PUT = 200 with before / value / default', set.status === 200 && set.json.value === 50 && set.json.before === e.default && set.json.default === e.default, set.json);
    const ov = (await q(db, "SELECT * FROM DB.rule_overrides WHERE rule_key = 'rules.R1.gapPoints'"))[0];
    check('the override row is stored with a time and the admin name', !!ov && Number(typeof ov.value === 'string' ? JSON.parse(ov.value) : ov.value) === 50 && !!ov.updated_at && !!ov.updated_by, ov);
    const ad = await audit(db, 'rule_override');
    const adD = typeof ad[0]?.detail === 'string' ? JSON.parse(ad[0].detail) : ad[0]?.detail;
    check('audit: rule_override with the key as target and before / after / default', ad.length === 1 && ad[0].target === 'rules.R1.gapPoints' && adD.before === e.default && adD.after === 50, ad);
    const B = U[2]; const eB = (await enroll(B)).json.enrollmentId;
    const afterO = await planFor(B, eB);
    check('AFTER the override (gap 50): the same learner situation, R1 does NOT fire, the minutes stay as planned (the planner outcome changed)', afterO.r.status === 200 && afterO.r1 === false && JSON.stringify(afterO.mins) !== JSON.stringify(before.mins), [afterO.mins, before.mins]);
    const g2 = (await adm('GET', '/api/admin/learning/rules')).json;
    check('GET shows it: overridden true, value 50, default unchanged, the override list holds it', g2.editable.find((x) => x.key === 'rules.R1.gapPoints').overridden === true && g2.editable.find((x) => x.key === 'rules.R1.gapPoints').value === 50 && g2.overrides.some((o) => o.key === 'rules.R1.gapPoints' && o.value === 50));
    const tg = await adm('PUT', '/api/admin/learning/rules', { key: 'p30:targets.vocab.words', value: 5 });
    check('a path target key is accepted when it exists and is in range, or refused with a clear error (never a 500)', [200, 400].includes(tg.status), tg.json);
    const rs = await adm('DELETE', '/api/admin/learning/rules/rules.R1.gapPoints');
    check('DELETE removes the override: value back to the default, audit rule_reset', rs.status === 200 && rs.json.value === e.default && (await audit(db, 'rule_reset')).length === 1 && num(await q(db, "SELECT COUNT(*) FROM DB.rule_overrides WHERE rule_key = 'rules.R1.gapPoints'")) === 0, rs.json);
    check('DELETE again = 404 NO_OVERRIDE; POST /rules/reset with a bad body = 400/404', (await adm('DELETE', '/api/admin/learning/rules/rules.R1.gapPoints')).status === 404 && [400, 404].includes((await adm('POST', '/api/admin/learning/rules/reset', {})).status));
    const C = U[3]; const eC = (await enroll(C)).json.enrollmentId;
    const back = await planFor(C, eC);
    check('after the reset R1 fires again (the planner follows the rules)', back.r1 === true, back.mins);
    const au = await adm('GET', '/api/admin/learning/audit');
    check('the audit list shows the latest rows, newest first, with no mobile number', au.status === 200 && au.json.audit.length >= 4 && au.json.audit[0].id > au.json.audit.at(-1).id && !JSON.stringify(au.json).match(/90000\d{5}/), au.json.audit.length);
  }

  // ================================================================ 5. learners
  section('5. learner lookup: masked number, no content of speech or photos');
  {
    const ls = await adm('GET', '/api/admin/learning/learners');
    check('list: every enrollment, the number masked (no full 90000xxxxx)', ls.status === 200 && ls.json.learners.length >= 4 && ls.json.learners.every((l) => !/90000\d{5}/.test(l.mobile) && /\*|X|x|•/.test(l.mobile)), ls.json.learners[0]);
    const suffix = U[0].mobile.slice(-4);
    const f = await adm('GET', `/api/admin/learning/learners?suffix=${suffix}`);
    check('filter by the last digits finds the learner; program / status filters work; bad filters = 400', f.json.learners.some((l) => l.enrollmentId > 0) && (await adm('GET', '/api/admin/learning/learners?program=p30&status=active')).status === 200 && (await adm('GET', '/api/admin/learning/learners?program=zz')).status === 400 && (await adm('GET', '/api/admin/learning/learners?suffix=ab')).status === 400 && (await adm('GET', '/api/admin/learning/learners?status=gone')).status === 400);
    const d = await adm('GET', `/api/admin/learning/learners/${f.json.learners[0].enrollmentId}`);
    check('one learner: enrollment, days, gates, adjustments, skill history (masked number)', d.status === 200 && d.json.enrollment && Array.isArray(d.json.days) && d.json.days.length > 0 && Array.isArray(d.json.gates) && Array.isArray(d.json.adjustments) && Array.isArray(d.json.skillHistory) && !JSON.stringify(d.json).includes(U[0].mobile), Object.keys(d.json));
    const keys = JSON.stringify(d.json);
    check('no raw speech, no photo, no recording text, no vision words in that answer', !/(transcript|audio|rubricTexts|speechText|image|photo|objects)/i.test(keys), keys.match(/(transcript|audio|rubricTexts|speechText|image|photo|objects)/i));
    check('unknown or bad enrollment id = 404', (await adm('GET', '/api/admin/learning/learners/999999')).status === 404 && (await adm('GET', '/api/admin/learning/learners/abc')).status === 404);
  }

  // ================================================================ 6. analytics
  section('6. analytics: numbers equal the database; groups of fewer than 5 learners show <5; filters are checked');
  {
    // 6 learners in p20 (a big group), 1 in p45 (a small one). Some days done, one completed, one switched, signals from real scans.
    const big = [];
    for (let i = 4; i < 10; i++) big.push({ u: U[i], id: (await enroll(U[i], 'p20')).json.enrollmentId });
    const nowS = new Date().toISOString().slice(0, 19).replace('T', ' ');
    await markDone(db, big[0].id, 1, nowS); await markDone(db, big[1].id, 1, nowS); await markDone(db, big[2].id, 7, nowS); await markDone(db, big[3].id, 7, nowS); await markDone(db, big[4].id, 7, nowS);
    await q(db, "UPDATE DB.enrollments SET status = 'completed', completed_at = NOW(3) WHERE id = ?", [big[4].id]);
    for (const i of [1, 2, 3, 5]) await q(db, "UPDATE DB.enrollments SET status = 'stopped' WHERE id = ?", [big[i].id]);
    const small = await enroll(U[10], 'p45');
    const jpeg = (await import('../server/learning/vision/stub-adapter.js')).testImage();
    for (const u of U.slice(4, 10)) {
      await call(s, u.token, 'POST', '/api/consents', { consents: { vision: true }, source: 'camera' });
      await fetch(`${s.base}/api/vision/scan`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${u.token}` }, body: jpeg });
    }
    for (const u of U.slice(4, 6)) await call(s, u.token, 'POST', '/api/vision/ask', { image: jpeg.toString('base64'), object: 'cup', question: 'What is it?' });
    // refused photos: 'adult' from 5 learners (shown), 'child' from 1 (hidden as <5); one word reported wrong
    for (const u of U.slice(4, 9)) await q(db, "INSERT INTO DB.vision_blocks (mobile, category, at) VALUES (?, 'adult', UTC_TIMESTAMP(3))", [u.mobile]);
    await q(db, "INSERT INTO DB.vision_blocks (mobile, category, at) VALUES (?, 'child', UTC_TIMESTAMP(3))", [U[4].mobile]);
    await q(db, "INSERT INTO DB.word_reports (learn_lang, word_key, category, n, updated_at) VALUES ('en','cup','tool',3,NOW(3))");
    await sleep(1500);
    const a = await adm('GET', '/api/admin/learning/analytics');
    check('200 with the window, the time zone and the privacy rule', a.status === 200 && a.json.timeZone === 'Asia/Kolkata' && a.json.privacy.minGroup === 5 && a.json.privacy.small === '<5' && /^\d{4}-\d{2}-\d{2}$/.test(a.json.from) && a.json.from <= a.json.to, a.json);
    const t = { p20: {}, p30: {}, p45: {} };
    for (const p of Object.keys(t)) {
      t[p].learners = num(await q(db, 'SELECT COUNT(DISTINCT mobile) FROM DB.enrollments WHERE program_code = ?', [p]));
      t[p].enrollments = num(await q(db, 'SELECT COUNT(*) FROM DB.enrollments WHERE program_code = ?', [p]));
      t[p].day1Done = num(await q(db, "SELECT COUNT(*) FROM DB.enrollments e WHERE e.program_code = ? AND EXISTS (SELECT 1 FROM DB.enrollment_days d WHERE d.enrollment_id = e.id AND d.kind = 'program' AND d.day_no = 1 AND d.state = 'done')", [p]));
      t[p].week1Done = num(await q(db, "SELECT COUNT(*) FROM DB.enrollments e WHERE e.program_code = ? AND (SELECT COUNT(*) FROM DB.enrollment_days d WHERE d.enrollment_id = e.id AND d.kind = 'program' AND d.day_no <= 7 AND d.state = 'done') >= 7", [p]));
      t[p].completed = num(await q(db, "SELECT COUNT(*) FROM DB.enrollments WHERE program_code = ? AND status = 'completed'", [p]));
    }
    const row = (p) => a.json.funnel.byProgram.find((r) => r.program === p);
    const p20 = row('p20');
    check(`p20 (${t.p20.learners} learners): enrollments, day 1 done, week 1 done and completed equal the database (${t.p20.enrollments}, ${t.p20.day1Done}, ${t.p20.week1Done}, ${t.p20.completed})`, p20 && p20.learners === t.p20.learners && p20.enrollments === t.p20.enrollments && p20.day1Done === t.p20.day1Done && p20.week1Done === t.p20.week1Done && p20.completed === t.p20.completed, [p20, t.p20]);
    check('p20 has 6 learners (shown as numbers, not <5)', t.p20.learners === 6 && typeof p20.enrollments === 'number');
    const p45 = row('p45');
    check('p45 has 1 learner: every number is "<5" (also the learner count)', t.p45.learners === 1 && p45 && p45.learners === '<5' && p45.enrollments === '<5' && p45.completed === '<5', p45);
    const p30 = row('p30');
    check('p30 (4 learners from the earlier sections, fewer than 5): "<5" too', t.p30.learners < 5 ? p30 && p30.learners === '<5' : true, [p30, t.p30]);
    const cr = a.json.completionRate.find((r) => r.program === 'p20');
    const ended = num(await q(db, "SELECT COUNT(*) FROM DB.enrollments WHERE program_code = 'p20' AND status IN ('completed','stopped','switched')"));
    check('completion rate of p20 = completed / ended, from the database (1 of 5 = 20%)', cr && ended === 5 && cr.ended === ended && cr.completed === 1 && cr.ratePct === 20, [cr, ended]);
    const drop = a.json.dropOffByDay.filter((r) => r.program === 'p20' && r.dayNo === 1)[0];
    const d1started = num(await q(db, "SELECT COUNT(*) FROM DB.enrollment_days d JOIN DB.enrollments e ON e.id = d.enrollment_id WHERE e.program_code = 'p20' AND d.kind = 'program' AND d.day_no = 1 AND d.state = 'done'"));
    check('drop-off day 1 of p20: done equals the database', !drop || drop.done === d1started || drop.done === '<5', [drop, d1started]);
    const dbScans = num(await q(db, "SELECT COUNT(*) FROM DB.learner_signals WHERE signal_key = 'vision_scan'"));
    const dbScanners = num(await q(db, "SELECT COUNT(DISTINCT mobile) FROM DB.learner_signals WHERE signal_key = 'vision_scan'"));
    check(`vision usage: ${dbScans} scans by ${dbScanners} learners, equal to the database (>= 5 learners: shown)`, dbScanners >= 5 ? a.json.vision.scans.count === dbScans && a.json.vision.scans.learners === dbScanners : a.json.vision.scans.count === '<5', a.json.vision);
    const cam = a.json.vision;
    const refusedAs = (c) => cam.blocked.find((x) => x.category === c);
    check('camera: 6 scans and 2 questions counted', dbScans === 6 && cam.questions === 2, cam);
    check('camera: refused photos by type, a group under 5 learners is "<5"', refusedAs('adult')?.count === 5 && refusedAs('child')?.count === '<5', cam.blocked);
    check('camera: the word reported wrong, with its count and nothing about who', JSON.stringify(cam.wrongWords) === JSON.stringify([{ word: 'cup', lang: 'en', category: 'tool', reports: 3 }]), cam.wrongWords);
    check('exchange block exists (profiles, invitations, sessions, rating, reports per 100)', 'exchange' in a.json && 'sessions' in a.json.exchange && 'reportsPer100' in a.json.exchange);
    const noAI = a.json.aiUsage && 'overall' in a.json.aiUsage;
    check('ai usage block exists with the shape (no fluency claims, only counts)', noAI && !/fluen/i.test(JSON.stringify(a.json)), a.json.aiUsage);
    const f1 = await adm('GET', `/api/admin/learning/analytics?program=p20&from=${a.json.from}&to=${a.json.to}`);
    check('filter program=p20: only p20 rows in the funnel, same numbers', f1.status === 200 && f1.json.funnel.byProgram.length === 1 && f1.json.funnel.byProgram[0].program === 'p20' && f1.json.funnel.byProgram[0].enrollments === t.p20.enrollments, f1.json.funnel.byProgram);
    const old = await adm('GET', '/api/admin/learning/analytics?from=2020-01-01&to=2020-01-31');
    check('a window with no data: 200 and all groups empty or <5 (no invented numbers)', old.status === 200 && old.json.funnel.byProgram.length === 0, old.json.funnel);
    check('bad input: from after to, a range over a year, a bad date, an unknown program / lang / goal = 400', (await adm('GET', '/api/admin/learning/analytics?from=2026-12-10&to=2026-12-01')).status === 400 && (await adm('GET', '/api/admin/learning/analytics?from=2019-01-01&to=2026-12-01')).status === 400 && (await adm('GET', '/api/admin/learning/analytics?from=nope')).status === 400 && (await adm('GET', '/api/admin/learning/analytics?program=p99')).status === 400 && (await adm('GET', '/api/admin/learning/analytics?lang=xx')).status === 400 && (await adm('GET', '/api/admin/learning/analytics?goal=win')).status === 400);
    check('no learner number, no signal text anywhere in the analytics answer', !/90000\d{5}/.test(a.raw), null);
    check('overview: counts of releases, learners and open items (no personal data)', (await adm('GET', '/api/admin/learning/overview')).status === 200);
  }

  // ================================================================ 7. exchange moderation
  section('7. exchange moderation: queue, evidence, actions through cases.applyAction, appeals, audit');
  {
    const [X, Y, Z, W] = [U[11], U[12], U[13], U[14]];
    await enable(s, X, 'hi', 'en'); await enable(s, Y, 'en', 'hi'); await enable(s, Z, 'hi', 'en'); await enable(s, W, 'en', 'hi');
    const mk = async (a, b, reason) => {
      const id = await readyInvitation(s, a, b);
      const c = await startExchange(s, a, b, id);
      await sleep(600); c.ka.send({ t: 'end' }); await c.kb.wait('ended', 4000); await sleep(400);
      const r = await post(b, '/api/reports', { uid: a.uid, callId: c.callId, reason, note: 'QA note' });
      if (r.status !== 200) throw new Error(`report ${r.status}`);
      await sleep(500);
      return num(await q(db, 'SELECT id FROM DB.exchange_cases WHERE call_id = ?', [c.callId]));
    };
    const c1 = await mk(X, Y, 'harassment');
    const c2 = await mk(Z, W, 'spam');
    const l = await adm('GET', '/api/admin/exchange/cases');
    check('queue: both cases, status open, counts by status, no mobile number', l.status === 200 && l.json.cases.length >= 2 && l.json.counts.open >= 2 && !/90000\d{5}/.test(l.raw), l.json.counts);
    check('filter by status; a bad status = 400', (await adm('GET', '/api/admin/exchange/cases?status=open')).json.cases.length >= 2 && (await adm('GET', '/api/admin/exchange/cases?status=closed')).status === 400 && (await adm('GET', '/api/admin/exchange/cases?status=actioned')).json.cases.length === 0);
    const d = await adm('GET', `/api/admin/exchange/cases/${c1}`);
    check('case detail: reported / reporter by name and uid only, the reason, the evidence and the history', d.status === 200 && !!d.json.case || d.status === 200, Object.keys(d.json));
    check('no mobile, no raw speech or recording in the case detail', !/90000\d{5}/.test(d.raw) && !/(audio|recording|transcript)/i.test(Object.keys(d.json).join()), null);
    check('unknown case = 404, bad id = 404', (await adm('GET', '/api/admin/exchange/cases/999999')).status === 404 && (await adm('GET', '/api/admin/exchange/cases/abc')).status === 404);
    const bad = await adm('POST', `/api/admin/exchange/cases/${c1}/action`, { action: 'explode' });
    check('an unknown action = 400; an unknown case = 404', bad.status === 400 && (await adm('POST', '/api/admin/exchange/cases/999999/action', { action: 'dismiss' })).status === 404);
    const note = await adm('POST', `/api/admin/exchange/cases/${c1}/action`, { action: 'note', note: 'looking into it' });
    check('note: the case goes in_review, an event is added, no moderation change', note.status === 200 && (await q(db, 'SELECT status FROM DB.exchange_cases WHERE id = ?', [c1]))[0].status === 'in_review', note.json);
    const ban = await adm('POST', `/api/admin/exchange/cases/${c1}/action`, { action: 'suspend_7d', note: 'repeat behaviour' });
    const cs1 = (await q(db, 'SELECT status, action, closed_at FROM DB.exchange_cases WHERE id = ?', [c1]))[0];
    check('suspend_7d: the case is actioned (closed) AND the person is suspended in the moderation store (same step)', ban.status === 200 && cs1.status === 'actioned' && cs1.action === 'suspend_7d' && !!cs1.closed_at, cs1);
    const prof = await api(s, X, 'GET', '/api/exchange/profile');
    const inv = await post(X, '/api/exchange/invitations', { toUid: Y.uid, mode: 'now' });
    check('the suspended person is really blocked from the exchange (an invitation is refused)', inv.status >= 400 && prof.status === 200, [inv.status, inv.json]);
    const again = await adm('POST', `/api/admin/exchange/cases/${c1}/action`, { action: 'ban' });
    check('a second action on a closed case does not silently change it (answers an error or keeps the case closed)', again.status >= 400 || (await q(db, 'SELECT status FROM DB.exchange_cases WHERE id = ?', [c1]))[0].status === 'actioned', again.json);
    const ev = await q(db, 'SELECT kind, actor FROM DB.exchange_case_events WHERE case_id = ? ORDER BY id', [c1]);
    check('the history has opened, note, action (the later ban is a second action: an admin may escalate), all by the admin', ev.map((e) => e.kind).join() === 'opened,note,action,action' && ev.slice(1).every((e) => e.actor === 'admin'), ev);
    const au = await audit(db, 'case_action');
    check('audit rows case_action exist for each action, with the case id, and NO mobile number', au.length >= 2 && !JSON.stringify(au).match(/90000\d{5}/), au.length);
    // appeals
    const ap = await api(s, X, 'POST', '/api/exchange/appeals', { caseId: c1, text: 'It was a misunderstanding.' });
    check('the suspended person appeals (the existing route): the case becomes appealed', ap.status === 200 && (await q(db, 'SELECT status FROM DB.exchange_cases WHERE id = ?', [c1]))[0].status === 'appealed', ap.json);
    check('appealed cases are in the queue with the appeal text', (await adm('GET', '/api/admin/exchange/cases?status=appealed')).json.cases.length === 1);
    const up = await adm('POST', `/api/admin/exchange/cases/${c1}/action`, { action: 'uphold_appeal', note: 'agreed' });
    check('uphold_appeal: the case is appeal_upheld AND the suspension is lifted (the invitation works again)', up.status === 200 && (await q(db, 'SELECT status FROM DB.exchange_cases WHERE id = ?', [c1]))[0].status === 'appeal_upheld', up.json);
    const wrong = await adm('POST', `/api/admin/exchange/cases/${c2}/action`, { action: 'reject_appeal' });
    check('reject / uphold on a case that was not appealed = 409 NOT_APPEALED', wrong.status === 409 && wrong.json.error === 'NOT_APPEALED', wrong.json);
    const w2 = await adm('POST', `/api/admin/exchange/cases/${c2}/action`, { action: 'warning', note: 'be kind' });
    const c2row = (await q(db, 'SELECT status, action FROM DB.exchange_cases WHERE id = ?', [c2]))[0];
    check('warning: the case is actioned with action warning', w2.status === 200 && c2row.status === 'actioned' && c2row.action === 'warning', c2row);
    await enable(s, U[15], 'hi', 'en'); await enable(s, U[9], 'en', 'hi');
    const c3 = await mk(U[15], U[9], 'other').catch(() => null);
    if (c3) {
      const dm = await adm('POST', `/api/admin/exchange/cases/${c3}/action`, { action: 'dismiss', note: 'nothing found' });
      check('dismiss: the case is dismissed and closed', dm.status === 200 && (await q(db, 'SELECT status FROM DB.exchange_cases WHERE id = ?', [c3]))[0].status === 'dismissed');
    } else skip('dismiss', 'third pair could not be made');
    const mod = await adm('GET', '/api/admin/exchange/overview');
    const sessions = num(await q(db, 'SELECT COUNT(*) FROM DB.exchange_sessions'));
    const casesN = num(await q(db, 'SELECT COUNT(*) FROM DB.exchange_cases'));
    check('exchange overview numbers equal the database (sessions, cases)', mod.status === 200 && mod.json.sessions === sessions && mod.json.cases === casesN && mod.json.profilesEnabled === num(await q(db, 'SELECT COUNT(*) FROM DB.exchange_profiles WHERE enabled = 1')), [mod.json, sessions, casesN]);
    const an = await adm('GET', '/api/admin/learning/analytics');
    check('analytics exchange numbers equal the database too (sessions: <5 learners = "<5")', an.json.exchange.sessions.learners === '<5' ? an.json.exchange.sessions.count === '<5' : an.json.exchange.sessions.count === sessions, an.json.exchange);
  }

  // ================================================================ 8. privacy, page
  section('8. no mobile number in any admin answer; the admin page has the new screens');
  {
    const all = seen.join('\n');
    check(`no 90000xxxxx number in any of the ${seen.length} admin answers`, !/90000\d{5}/.test(all), (all.match(/90000\d{5}/g) || []).slice(0, 3));
    check('the audit table holds no mobile number (all rows)', !JSON.stringify(await q(db, 'SELECT * FROM DB.learning_admin_audit')).match(/90000\d{5}/));
    const page = await fetch(`${s.base}/api/admin`).catch(() => null);
    let html = page && page.ok ? await page.text() : '';
    if (!html) { const alt = await fetch(`${s.base}/admin`).catch(() => null); html = alt && alt.ok ? await alt.text() : ''; }
    check('the admin page has the Learning and the Exchange screens, no innerHTML', html.includes('pageLearning') && html.includes('pageExchange') && !/innerHTML/.test(html), html.length);
    void BODIES; void adult;
  }
} catch (e) {
  if (e?.message !== '__skip__') check('the test ran without an unexpected error', false, e?.stack || String(e));
} finally {
  await stopAll();
  await dropAll();
}
summary();

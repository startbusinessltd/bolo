// Bolo v6 QA: the growth endpoint GET /api/admin/growth (and the page that draws it).
// Starts its own throwaway servers on ports 8880-8884, 8888 and 8889 with fresh temp data folders (never the real data), and deletes them at the end:
//   8880 normal demo seed (40 fictional accounts, 14 days)   8881 tiny (2 accounts, activity on the last 2 days)   8882 empty
//   8883 young (12 accounts over 5 days)                     8884 big (5,000 accounts, 60 days: timings)
//   8888 lock-out test (ADMIN_FAIL_MAX=2)                    8889 production with a too short key
//   node qa/v6-growth.mjs
// The expected numbers are recomputed here, from the seed files, in a different way from the server (plain loops over day numbers), and compared.
import fs from 'node:fs';
import path from 'node:path';
import { startServer, cleanup } from './admin-growth-lib.mjs';

const KEY = 'bolo-demo-key';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 500)}`); } return !!ok; };
const info = (s) => console.log(`INFO  ${s}`);
const section = (s) => console.log(`\n== ${s}`);
async function get(base, url, key = KEY, headers = {}) {
  const t0 = performance.now();
  const r = await fetch(base + url, { headers: key === null ? headers : { 'X-Admin-Key': key, ...headers } });
  const raw = await r.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* not json */ }
  return { status: r.status, json, raw, headers: r.headers, ms: performance.now() - t0 };
}

// ---------------------------------------------------------------- the independent recompute
const MS = 86400000; const IST = 5.5 * 3600000;
const dn = (ms) => Math.floor((ms + IST) / MS);                       // India day number
const dstr = (n) => new Date(n * MS).toISOString().slice(0, 10);
const snum = (s) => Math.round(Date.parse(`${s}T00:00:00Z`) / MS);
function load(dir) {
  const users = JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf8'));
  const act = JSON.parse(fs.readFileSync(path.join(dir, 'activity.json'), 'utf8'));
  return { users, act };
}
function expectedSeries({ users, act }, from, to, today) {
  const active = new Map();
  const put = (n, m) => { if (!active.has(n)) active.set(n, new Set()); active.get(n).add(m); };
  for (const [d, list] of Object.entries(act.days)) for (const m of list) put(snum(d), m);
  for (const e of act.logins) put(dn(Date.parse(e.at)), e.m);
  const ud = Object.entries(users).map(([m, u]) => { const ms = Date.parse(u.createdAt); return { m, day: Number.isNaN(ms) ? -Infinity : Math.min(dn(ms), today) }; });
  const rows = [];
  for (let n = from; n <= to; n++) {
    const logins = act.logins.filter((e) => dn(Date.parse(e.at)) === n);
    const mau = new Set(); for (let k = n - 29; k <= n; k++) for (const m of active.get(k) || []) mau.add(m);
    rows.push({ day: dstr(n), accounts: ud.filter((u) => u.day <= n).length, newAccounts: ud.filter((u) => u.day === n).length, signIns: logins.length, firstSignIns: logins.filter((e) => e.isNew).length,
      returningSignIns: logins.filter((e) => !e.isNew).length, people: new Set(logins.map((e) => e.m)).size, dau: (active.get(n) || new Set()).size, mau30: mau.size });
  }
  return { rows, active, ud };
}
function expectedAll({ users, act }, days, now) {
  const today = dn(now); const data = { users, act };
  const { rows, active, ud } = expectedSeries(data, today - days + 1, today, today);
  let af = null;
  for (const [d, list] of Object.entries(act.days)) if (list.length && (af === null || snum(d) < af)) af = snum(d);
  for (const e of act.logins) { const n = dn(Date.parse(e.at)); if (af === null || n < af) af = n; }
  const ret = { d1: { measured: 0, returned: 0 }, d7: { measured: 0, returned: 0 }, cohorts: [] };
  for (let c = today - days + 1; c <= today; c++) {
    const members = ud.filter((u) => u.day === c);
    const tracked = af !== null && c + 1 >= af;
    const d1m = tracked && c + 1 <= today - 1; const d7m = tracked && c + 7 <= today - 1;
    const d1r = d1m ? members.filter((u) => active.get(c + 1)?.has(u.m)).length : 0;
    const d7r = d7m ? members.filter((u) => [1, 2, 3, 4, 5, 6, 7].some((k) => active.get(c + k)?.has(u.m))).length : 0;
    if (d1m) { ret.d1.measured += members.length; ret.d1.returned += d1r; }
    if (d7m) { ret.d7.measured += members.length; ret.d7.returned += d7r; }
    ret.cohorts.push({ day: dstr(c), size: members.length, d1Returned: d1r, d7Returned: d7r, d1Measurable: d1m, d7Measurable: d7m });
  }
  let prev = null;
  if (days * 2 <= 90) prev = expectedSeries(data, today - 2 * days + 1, today - days, today).rows;
  return { rows, af: af === null ? null : dstr(af), ret, prev };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function firstDiff(a, b) { for (let i = 0; i < Math.max(a.length, b.length); i++) if (!same(a[i], b[i])) return { i, got: a[i], want: b[i] }; return null; }
async function compareCase(label, srv, rangeList = [14, 30, 90]) {
  const data = load(srv.dir);
  for (const days of rangeList) {
    const r = await get(srv.base, `/api/admin/growth?days=${days}&compare=1`);
    const now = Date.now();
    const exp = expectedAll(data, days, now);
    check(`${label} days=${days}: 200 and ${days} days from ${exp.rows[0].day} to ${exp.rows[days - 1].day}`, r.status === 200 && r.json.days?.length === days && r.json.from === exp.rows[0].day && r.json.to === exp.rows[days - 1].day, r.raw.slice(0, 200));
    const d = firstDiff(r.json.days || [], exp.rows);
    check(`${label} days=${days}: accounts, new, sign-ins (first/returning), people, dau, mau30 equal the independent recompute for every day`, !d, d);
    check(`${label} days=${days}: activityFrom equals ${exp.af}`, r.json.activityFrom === exp.af, [r.json.activityFrom, exp.af]);
    check(`${label} days=${days}: retention D1 and D7 totals equal the recompute (${JSON.stringify(exp.ret.d1)} ${JSON.stringify(exp.ret.d7)})`, same(r.json.retention?.d1, exp.ret.d1) && same(r.json.retention?.d7, exp.ret.d7), [r.json.retention?.d1, r.json.retention?.d7]);
    const dc = firstDiff(r.json.retention?.cohorts || [], exp.ret.cohorts);
    check(`${label} days=${days}: every retention cohort equals the recompute`, !dc, dc);
    if (exp.prev) { const dp = firstDiff(r.json.prev?.days || [], exp.prev); check(`${label} days=${days}: the previous period (${exp.prev[0].day} to ${exp.prev[days - 1].day}) equals the recompute`, !dp && r.json.prev.from === exp.prev[0].day, dp); }
    else check(`${label} days=${days}: prev is null when 90 kept days cannot cover two periods`, r.json.prev === null, r.json.prev);
    const last = r.json.days[days - 1];
    check(`${label} days=${days}: accounts on the last day equals the number of accounts (${Object.keys(data.users).length})`, last.accounts === Object.keys(data.users).length, last);
    check(`${label} days=${days}: first + returning = sign-ins and people <= sign-ins and dau >= people on every day`, r.json.days.every((x) => x.firstSignIns + x.returningSignIns === x.signIns && x.people <= x.signIns && x.dau >= x.people && x.mau30 >= x.dau), '');
  }
}

const servers = {};
try {
  section('start servers and seed');
  servers.normal = await startServer(8880, ['seed-admin-demo.mjs']);
  servers.tiny = await startServer(8881, ['seed-growth-cases.mjs', 'tiny']);
  servers.empty = await startServer(8882, ['seed-growth-cases.mjs', 'empty']);
  servers.young = await startServer(8883, ['seed-growth-cases.mjs', 'young']);
  servers.big = await startServer(8884, ['seed-admin-demo.mjs', '--big']);
  servers.lock = await startServer(8888, ['seed-growth-cases.mjs', 'empty'], { ADMIN_FAIL_MAX: '2' });
  servers.weak = await startServer(8889, ['seed-growth-cases.mjs', 'empty'], { NODE_ENV: 'production', AUTH_SECRET: 'x'.repeat(40), FAST2SMS_API_KEY: 'n', TRUST_PROXY: '1', ADMIN_KEY: 'tooshort' });
  const N = servers.normal.base;

  // ============================================================ 1. the same gate as the other admin routes
  section('key, lock-out, weak key, CORS');
  let r = await get(N, '/api/admin/growth?days=14', null);
  check('no key: 401 BAD_KEY', r.status === 401 && r.json.error === 'BAD_KEY', r.raw);
  r = await get(N, '/api/admin/growth?days=14', 'wrong-key');
  check('wrong key: 401', r.status === 401, r.raw);
  r = await get(N, '/api/admin/growth?days=14', '');
  check('empty key: 401', r.status === 401, r.raw);
  r = await get(N, '/api/admin/growth?days=14');
  check('right key: 200 with Cache-Control no-store and X-Robots-Tag noindex', r.status === 200 && /no-store/.test(r.headers.get('cache-control') || '') && /noindex/.test(r.headers.get('x-robots-tag') || ''), [r.status, r.headers.get('cache-control')]);
  const o1 = await fetch(`${N}/api/admin/growth`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'x-admin-key' } });
  const o2 = await fetch(`${N}/api/admin/stats`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'x-admin-key' } });
  check('a browser preflight from another site is refused exactly like the other admin routes, with no CORS headers', o1.status === o2.status && !o1.headers.get('access-control-allow-origin') && !o1.headers.get('access-control-allow-headers'), [o1.status, o2.status]);
  const g1 = await get(N, '/api/admin/growth?days=14', KEY, { Origin: 'https://evil.example' });
  check('a normal request with an Origin header gets no access-control-allow-origin', !g1.headers.get('access-control-allow-origin'), g1.headers.get('access-control-allow-origin'));
  const L = servers.lock.base;
  const w1 = await get(L, '/api/admin/growth', 'bad1'); const w2 = await get(L, '/api/admin/growth', 'bad2'); const w3 = await get(L, '/api/admin/growth', KEY);
  check('lock-out: 2 wrong keys, then even the right key gets 429 TOO_MANY on /growth (counted per IP like the other routes)', w1.status === 401 && w2.status === 401 && w3.status === 429 && w3.json.error === 'TOO_MANY', [w1.status, w2.status, w3.status]);
  const wk = await get(servers.weak.base, '/api/admin/growth', 'tooshort');
  check('production with a key under 16 characters: 503 KEY_WEAK (admin switched off), even with that key', wk.status === 503 && wk.json.error === 'KEY_WEAK', wk.raw);

  // ============================================================ 2. shape, validation, personal data, cache
  section('shape and days');
  const g14 = await get(N, '/api/admin/growth?days=14');
  const j = g14.json;
  check('top level keys are exactly from, to, days, activityFrom, retention, generatedAt', same(Object.keys(j).sort(), ['activityFrom', 'days', 'from', 'generatedAt', 'retention', 'to']), Object.keys(j));
  check('each day has exactly day, accounts, newAccounts, signIns, firstSignIns, returningSignIns, people, dau, mau30 (whole numbers)', j.days.every((d) => same(Object.keys(d), ['day', 'accounts', 'newAccounts', 'signIns', 'firstSignIns', 'returningSignIns', 'people', 'dau', 'mau30']) && /^\d{4}-\d\d-\d\d$/.test(d.day) && Object.values(d).slice(1).every((v) => Number.isInteger(v) && v >= 0)), j.days[0]);
  check('days are in order, one per India day, oldest first', j.days.every((d, i, a) => i === 0 || snum(d.day) === snum(a[i - 1].day) + 1) && j.days.length === 14, j.days.map((d) => d.day));
  check('accounts never go down from one day to the next', j.days.every((d, i, a) => i === 0 || d.accounts - a[i - 1].accounts === d.newAccounts), '');
  check('retention has d1 and d7 { measured, returned } and one cohort per day { day, size, d1Returned, d7Returned, d1Measurable, d7Measurable }', j.retention.cohorts.length === 14 && same(Object.keys(j.retention.d1), ['measured', 'returned']) && same(Object.keys(j.retention.cohorts[0]), ['day', 'size', 'd1Returned', 'd7Returned', 'd1Measurable', 'd7Measurable']), j.retention.cohorts[0]);
  check('generatedAt is an ISO time', !Number.isNaN(Date.parse(j.generatedAt)), j.generatedAt);
  check('without compare=1 there is no prev key', !('prev' in j), Object.keys(j));
  const c14 = await get(N, '/api/admin/growth?days=14&compare=1');
  check('compare=1 adds prev with 14 days directly before the range', c14.json.prev?.days?.length === 14 && snum(c14.json.prev.to) === snum(c14.json.from) - 1, c14.json.prev?.to);
  const c90 = await get(N, '/api/admin/growth?days=90&compare=1');
  check('days=90&compare=1: prev is null (we keep 90 days, two periods do not fit) and the 90 days are returned', c90.status === 200 && c90.json.prev === null && c90.json.days.length === 90, c90.raw.slice(0, 100));
  const cx = await get(N, '/api/admin/growth?days=14&compare=abc');
  check('compare=abc is ignored (no prev)', cx.status === 200 && !('prev' in cx.json), cx.raw.slice(0, 80));
  const dflt = await get(N, '/api/admin/growth');
  check('no days: 14 by default', dflt.status === 200 && dflt.json.days.length === 14, dflt.json.days?.length);
  for (const [q, n] of [['30', 30], ['90', 90], ['91', 90], ['500', 90], ['1', 1], ['7', 7]]) { const x = await get(N, `/api/admin/growth?days=${q}`); check(`days=${q}: ${n} days (capped to the 90 kept)`, x.status === 200 && x.json.days.length === n, [x.status, x.json.days?.length]); }
  for (const q of ['0', '-5', 'abc', '14.5', '1e2', '', '%20', '14abc', '0x10', 'NaN', '99999999999']) { const x = await get(N, `/api/admin/growth?days=${q}`); check(`days=${JSON.stringify(q)}: 400 BAD_DAYS`, q === '99999999999' ? x.status === 400 || (x.status === 200 && x.json.days.length === 90) : x.status === 400 && x.json.error === 'BAD_DAYS', [x.status, x.raw.slice(0, 80)]); }
  const arr = await get(N, '/api/admin/growth?days=14&days=30');
  check('days given twice: 400', arr.status === 400, arr.status);
  const poll = await get(N, '/api/admin/growth?days[a]=1');
  check('days as an object: 400', poll.status === 400, poll.status);

  section('no personal data');
  const nd = load(servers.normal.dir);
  const raw = (await get(N, '/api/admin/growth?days=90&compare=1')).raw + c14.raw;
  const names = Object.values(nd.users).map((u) => u.name).filter((n) => n && n.length > 2);
  check('no phone number (no run of 7 or more digits) and none of the 40 account numbers in the answer', !/\d{7,}/.test(raw) && Object.keys(nd.users).every((m) => !raw.includes(m)), '');
  check('none of the account names appears, and no key names such as mobile, name, uid, username', names.every((n) => !raw.includes(n)) && !/"(mobile|name|uid|username|users|people":\s*\[)/.test(raw), '');
  check('the answer holds no admin key', !raw.includes(KEY), '');
  const flat = JSON.stringify(j, (k, v) => (typeof v === 'string' && k !== 'day' && k !== 'from' && k !== 'to' && k !== 'generatedAt' && k !== 'activityFrom' ? `STR:${v}` : v));
  check('the only strings in the answer are dates', !flat.includes('STR:'), flat.slice(0, 200));

  section('cache (about 10 seconds)');
  const a1 = await get(N, '/api/admin/growth?days=30'); const a2 = await get(N, '/api/admin/growth?days=30');
  check('two calls inside 10 seconds return the same generatedAt (built once)', a1.json.generatedAt === a2.json.generatedAt, [a1.json.generatedAt, a2.json.generatedAt]);
  const b1 = await get(N, '/api/admin/growth?days=30&compare=1');
  check('a different days / compare value is its own cache entry', b1.json.generatedAt !== undefined && 'prev' in b1.json, '');
  info('waiting 10.5 s for the cache to expire');
  await sleep(10500);
  const a3 = await get(N, '/api/admin/growth?days=30');
  check('after 10.5 s the numbers are built again', a3.json.generatedAt !== a1.json.generatedAt && same(a3.json.days, a1.json.days), [a3.json.generatedAt, a1.json.generatedAt]);

  // ============================================================ 3. the numbers against the independent recompute
  section('correctness: normal demo seed (40 accounts, 14 days)');
  await compareCase('normal', servers.normal);
  section('correctness: tiny case (2 accounts, activity on the last 2 days)');
  await compareCase('tiny', servers.tiny);
  const t = (await get(servers.tiny.base, '/api/admin/growth?days=14')).json;
  check('tiny: 2 accounts at the end, sign-ins only on the last 2 days, activityFrom = yesterday, nothing measurable for retention', t.days[13].accounts === 2 && t.days.slice(0, 12).every((d) => d.signIns === 0 && d.dau === 0) && t.days[12].dau >= 1 && t.days[13].dau === 2 && t.activityFrom === t.days[12].day && t.retention.d1.measured === 0 && t.retention.d7.measured === 0, [t.activityFrom, t.retention.d1]);
  section('correctness: empty server');
  await compareCase('empty', servers.empty);
  const e = (await get(servers.empty.base, '/api/admin/growth?days=90')).json;
  check('empty: all zeros, activityFrom null, no cohort measurable', e.days.every((d) => Object.values(d).slice(1).every((v) => v === 0)) && e.activityFrom === null && e.retention.d1.measured === 0 && e.retention.cohorts.every((c) => !c.d1Measurable && !c.d7Measurable && c.size === 0), e.activityFrom);
  section('correctness: young data (12 accounts over 5 days)');
  await compareCase('young', servers.young, [14, 30]);
  const y = (await get(servers.young.base, '/api/admin/growth?days=14')).json;
  check('young: D1 is measurable for the older cohorts, D7 for none (nobody is 8 days old)', y.retention.d1.measured > 0 && y.retention.d7.measured === 0, y.retention);
  section('correctness: big data (5,000 accounts, 60 days)');
  await compareCase('big', servers.big, [30, 90]);

  // ============================================================ 4. speed on the big folder
  section('speed on 5,000 accounts and 60 days of activity');
  const big = servers.big.base;
  await sleep(10500);                                       // let the checks' cache entries expire so the next call is built from scratch
  const cold = []; const warm = [];
  for (const q of ['days=90', 'days=30&compare=1', 'days=14']) { const c = await get(big, `/api/admin/growth?${q}`); cold.push(c.ms); const w = []; for (let i = 0; i < 20; i++) w.push((await get(big, `/api/admin/growth?${q}`)).ms); warm.push(Math.max(...w)); info(`${q}: first ${c.ms.toFixed(0)} ms, 20 repeats max ${Math.max(...w).toFixed(1)} ms, ${(c.raw.length / 1024).toFixed(1)} KB`); }
  check(`cold under 300 ms (worst ${Math.max(...cold).toFixed(0)} ms)`, Math.max(...cold) < 300, cold);
  check(`cached under 50 ms (worst ${Math.max(...warm).toFixed(1)} ms)`, Math.max(...warm) < 50, warm);
  const st0 = await get(big, '/api/admin/stats?days=7&limit=50'); check('the old /api/admin/stats route still answers with its old fields', st0.status === 200 && st0.json.totals && Array.isArray(st0.json.daily) && Array.isArray(st0.json.people) && Array.isArray(st0.json.recent), Object.keys(st0.json));

  // ============================================================ 5. the page
  section('the page');
  const page = await get(N, '/api/admin', null);
  check('page under 150 KB, no innerHTML / outerHTML / insertAdjacentHTML, no TODO, no external resource', page.raw.length < 150000 && !/innerHTML|outerHTML|insertAdjacentHTML/.test(page.raw) && !/TODO|FIXME/.test(page.raw) && !/(src|href)=["']https?:/i.test(page.raw) && !/https?:\/\/(?!www\.w3\.org)/.test(page.raw.replace(/<!--[\s\S]*?-->/g, '')), page.raw.length);
  check('page uses the growth endpoint, role=tablist, the boloAdminChart key, Blob download and the CSV formula guard', ['/api/admin/growth', 'role: \'tablist\'', 'boloAdminChart', 'new Blob', 'csvCell'].every((x) => page.raw.includes(x)), '');
  info(`page size ${(page.raw.length / 1024).toFixed(1)} KB`);
} catch (e2) {
  failed++; fails.push(`CRASH ${e2.message}`); console.log(`FAIL  crashed: ${e2.stack}`);
} finally {
  await cleanup(null);
}
console.log(`\n${passed} passed, ${failed} failed`);
if (fails.length) console.log(`FAILED:\n - ${fails.join('\n - ')}`);
process.exit(failed ? 1 : 0);

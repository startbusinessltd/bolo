// Bolo v6 QA: production operations (FEAT-020 M4 + M6): ops alerts, health internals, AI usage history and cost.
// Plain Node. The script starts its OWN throwaway servers (ports 8835, 8839, 8837 in turn; fresh temp data folders, never the real data)
// and two small listeners: 8836 = a webhook that records every alert, 8838 = a webhook that never answers (slow channel).
//   node qa/v6-ops.mjs              BOLO_URL (default http://127.0.0.1:8835) decides the main port; ADMIN_KEY (default test-admin-key); HEALTH_KEY (default qa-health-key)
//   QA_SKIP_BIG=1 skips the 5,000-account timing run.
// Stages: A main server (health, alerts, spikes, admin routes) | B history, prices, budget, restart | C disk | D slow webhook | E webhook down, no webhook,
// fallback, lock-out, weak key, production | F unit checks (scrub, window, dedupe, hourly cap, uncaught hook) | G page checks | H timings with the big seed.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = (process.env.BOLO_URL || 'http://127.0.0.1:8835').replace(/\/$/, '');
const MAIN_PORT = Number(new URL(BASE).port);
const KEY = process.env.ADMIN_KEY || 'test-admin-key';
const HKEY = process.env.HEALTH_KEY || 'qa-health-key';
const SECRET = `qa-ops-secret-${crypto.randomBytes(12).toString('hex')}`;
const TURN_SECRET = 'qa-turn-secret-should-never-appear';
const HOOK_PORT = 8836; const SLOW_PORT = 8838; const ALT_PORT = 8839; const B_PORT = 8837;
const HOOK = `http://127.0.0.1:${HOOK_PORT}/hook-secret-path`;
const PKG = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`); } return !!ok; };
const info = (s) => console.log(`INFO  ${s}`);
const section = (s) => console.log(`\n== ${s}`);
const tmp = [];
const tmpDir = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), `bolo-ops-${t}-`)); tmp.push(d); return d; };
const istDay = (t = Date.now()) => new Date(t + 5.5 * 3600000).toISOString().slice(0, 10);
const DAY = 86400000;

// ---------------------------------------------------------------- the two webhook listeners
const hooks = [];                                           // { at, text }
const hookSrv = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => { b += c; });
  req.on('end', () => { try { hooks.push({ at: Date.now(), text: String(JSON.parse(b).text) }); } catch { hooks.push({ at: Date.now(), text: '(bad body)' }); } res.end('ok'); });
});
const slowSrv = http.createServer(() => { /* never answers */ });
await new Promise((r) => hookSrv.listen(HOOK_PORT, '127.0.0.1', r));
await new Promise((r) => slowSrv.listen(SLOW_PORT, '127.0.0.1', r));
const from = (label) => hooks.filter((h) => h.text.startsWith(`${label}: `));
async function waitHook(label, re, ms = 5000, n = 1) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const m = from(label).filter((h) => re.test(h.text)); if (m.length >= n) return m; await sleep(100); }
  return from(label).filter((h) => re.test(h.text));
}

// ---------------------------------------------------------------- servers and calls
const forge = (payload) => { const body = Buffer.from(JSON.stringify(payload)).toString('base64url'); return `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`; };
const tokenFor = (m) => { const now = Math.floor(Date.now() / 1000); return forge({ m, v: 0, iat: now, exp: now + 86400 }); };
let mseq = 0;
function seedUsers(dir, n) {
  const users = {}; const out = [];
  for (let i = 0; i < n; i++) { const m = `97${String(Date.now() % 1e5).padStart(5, '0')}${String(mseq++).padStart(3, '0')}`; users[m] = { name: `QaOps${i}`, v: 0, createdAt: new Date().toISOString(), lastLoginAt: new Date().toISOString() }; out.push({ mobile: m, token: tokenFor(m) }); }
  fs.writeFileSync(path.join(dir, 'users.json'), JSON.stringify(users));
  return out;
}
const portUp = async (port) => { try { await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) }); return true; } catch { return false; } };
async function start(port, dir, env = {}) {
  if (await portUp(port)) throw new Error(`port ${port} is already in use`);
  const e = { ...process.env, PORT: String(port), DATA_DIR: dir, TTS_CACHE_DIR: path.join(dir, 'tts-cache'), NODE_ENV: '', AUTH_REQUIRED: 'true', AUTH_SECRET: SECRET, ADMIN_KEY: KEY, HEALTH_KEY: HKEY,
    GROQ_API_KEY: '', OPENROUTER_API_KEY: '', FAST2SMS_API_KEY: '', MOD_WEBHOOK_URL: '', OPS_WEBHOOK_URL: '', OPS_ALERT_FALLBACK: '', TURN_URLS: '', TURN_SECRET: '', BOLO_TEST_LLM: '',
    AI_COST_CHAT_INR: '', AI_COST_STT_INR: '', AI_COST_TTS_INR: '', AI_COST_OTHER_INR: '', AI_DAILY_BUDGET_INR: '0', OPS_DISK_MIN_MB: '', OPS_5XX_PER_MIN: '', OPS_AI_FAIL_PER_10MIN: '', OPS_ALERT_COOLDOWN_MIN: '',
    OPS_HOST_LABEL: '', BOLO_TEST_OPS: '', ADMIN_FAIL_MAX: '', TRUST_PROXY: '', ...env };
  const t0 = Date.now();
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, env: e, stdio: ['ignore', 'pipe', 'pipe'] });
  const s = { port, dir, child, out: '', exited: false, base: `http://127.0.0.1:${port}`, bootMs: 0 };
  child.stdout.on('data', (d) => { s.out += d; }); child.stderr.on('data', (d) => { s.out += d; });
  child.on('exit', (c) => { s.exited = true; s.code = c; });
  for (let i = 0; i < 80 && !s.exited; i++) { if (await portUp(port)) break; await sleep(150); }
  s.bootMs = Date.now() - t0;
  s.stop = async () => { if (!s.exited) { child.kill(); for (let i = 0; i < 60 && !s.exited; i++) await sleep(50); } await sleep(150); };
  return s;
}
async function req(base, method, url, { token, key, headers = {}, body } = {}) {
  const h = { ...headers }; if (token) h.Authorization = `Bearer ${token}`; if (key) h['X-Admin-Key'] = key; if (body !== undefined) h['Content-Type'] = 'application/json';
  const t0 = performance.now();
  const r = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const raw = await r.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* not json */ }
  return { status: r.status, json, raw, ms: performance.now() - t0 };
}
const adm = (s, method, url, body, key = KEY) => req(s.base, method, url, { key, body });
const chat = (s, u) => req(s.base, 'POST', '/api/chat', { token: u.token, body: { messages: [{ role: 'user', content: 'hello' }], profile: {} } });
const sorted = (a) => [...a].sort((x, y) => x - y);
const pct = (a, p) => sorted(a)[Math.min(a.length - 1, Math.floor(a.length * p))];
const NO_SECRETS = (txt, extra = []) => ![KEY, HKEY, SECRET, TURN_SECRET, 'hook-secret-path', ...extra].some((x) => txt.includes(x));
const sameKeys = (o, k) => JSON.stringify(Object.keys(o).sort()) === JSON.stringify([...k].sort());

try {
  // ================================================================ A. main server
  section('A. main server: health, alerts, spikes, admin routes');
  const dirA = tmpDir('A'); const [ua] = seedUsers(dirA, 1);
  const backupTime = new Date(Date.now() - 2 * 3600000).toISOString();
  fs.writeFileSync(path.join(dirA, '.last-backup'), `${backupTime}\n`);
  const A = await start(MAIN_PORT, dirA, { DAILY_REFUNDS: '0', OPS_WEBHOOK_URL: HOOK, OPS_HOST_LABEL: 'qa-a', OPS_5XX_PER_MIN: '4', OPS_AI_FAIL_PER_10MIN: '3', BOLO_TEST_OPS: '1', TURN_URLS: 'turn:turn.example.test:3478', TURN_SECRET });
  check('server A is up', await portUp(A.port), A.out.slice(-300));

  const st = await waitHook('qa-a', /Server started/);
  check('a "server started" alert reaches the channel with the version and mode', st.length === 1 && st[0].text.includes(`Version ${PKG.version}`) && /NODE_ENV=development/.test(st[0].text), st.map((x) => x.text));
  check('the alert carries the host label first', st[0]?.text.startsWith('qa-a: '), st[0]?.text);

  const ph = await req(A.base, 'GET', '/api/health');
  check('public health shape is exactly ok,llm,stt,mithi,auth,sms (all booleans)', ph.status === 200 && sameKeys(ph.json, ['ok', 'llm', 'stt', 'mithi', 'auth', 'sms']) && Object.values(ph.json).every((v) => typeof v === 'boolean'), ph.json);
  const bad = await req(A.base, 'GET', '/api/health', { headers: { 'X-Health-Key': 'wrong' } });
  check('a wrong health key gets the same public shape', sameKeys(bad.json, ['ok', 'llm', 'stt', 'mithi', 'auth', 'sms']), bad.json);
  const kh = await req(A.base, 'GET', '/api/health', { headers: { 'X-Health-Key': HKEY } });
  const J = kh.json;
  check('keyed health keeps the old fields (public flags, tts, community)', ['ok', 'llm', 'stt', 'mithi', 'auth', 'sms', 'tts', 'community'].every((k) => k in J), Object.keys(J));
  check('keyed health: disk { freeMB, ok }', typeof J.disk?.freeMB === 'number' && J.disk.freeMB > 0 && J.disk.ok === true && sameKeys(J.disk, ['freeMB', 'ok']), J.disk);
  check('keyed health: lastBackupAt is the time in .last-backup', J.lastBackupAt === backupTime, [J.lastBackupAt, backupTime]);
  check('keyed health: turn is a boolean (true: both set)', J.turn === true, J.turn);
  check('keyed health: uptimeSec, version, nodeEnv', typeof J.uptimeSec === 'number' && J.version === PKG.version && J.nodeEnv === 'development', [J.uptimeSec, J.version, J.nodeEnv]);
  check('no secret or webhook address in the keyed health answer', NO_SECRETS(kh.raw), kh.raw.slice(0, 300));

  // ---- admin routes need the key
  for (const [m, u] of [['GET', '/api/admin/ops'], ['POST', '/api/admin/ops/test'], ['GET', '/api/admin/ai-usage?days=7']]) {
    const none = await req(A.base, m, u, { body: m === 'POST' ? {} : undefined });
    const wrong = await req(A.base, m, u, { key: 'definitely-wrong-key', body: m === 'POST' ? {} : undefined });
    const user = await req(A.base, m, u, { token: ua.token, body: m === 'POST' ? {} : undefined });
    check(`${m} ${u}: no key / wrong key / a learner's token all give 401`, none.status === 401 && wrong.status === 401 && user.status === 401, [none.status, wrong.status, user.status]);
  }

  // ---- admin ops
  const o0 = await adm(A, 'GET', '/api/admin/ops');
  check('GET /api/admin/ops: configured, not via fallback, alerts on (budget off)', o0.status === 200 && o0.json.configured === true && o0.json.viaFallback === false && o0.json.alerts.started && o0.json.alerts.disk && o0.json.alerts.errorSpike && o0.json.alerts.aiTrouble && o0.json.alerts.uncaught && o0.json.alerts.stopping && o0.json.alerts.budget === false, o0.json);
  check('ops answer has only booleans, counts, kinds and short texts (no address, no key)', NO_SECRETS(o0.raw) && !/https?:\/\//.test(o0.raw), o0.raw.slice(0, 300));
  check('the started alert is in the "last alerts" list', o0.json.recent.some((r) => r.kind === 'started' && r.delivered === true && r.text.includes('Server started')), o0.json.recent);

  const sys = await adm(A, 'GET', '/api/admin/system');
  const SYS_OLD = ['ai', 'stt', 'voice', 'sms', 'alerts', 'uptimeSeconds', 'queue', 'calls', 'accounts', 'files', 'serverTime', 'env'];
  check('/api/admin/system keeps every old field', SYS_OLD.every((k) => k in sys.json), Object.keys(sys.json));
  check('/api/admin/system adds disk, lastBackupAt, turn, version, opsAlerts', sys.json.disk?.ok === true && sys.json.lastBackupAt === backupTime && sys.json.turn === true && sys.json.version === PKG.version && sys.json.opsAlerts === true, sys.json);
  check('/api/admin/system has no secret', NO_SECRETS(sys.raw), sys.raw.slice(0, 200));

  // ---- test alert: delivered, recorded, idempotent
  const n0 = from('qa-a').length;
  const t1 = await adm(A, 'POST', '/api/admin/ops/test', {});
  const got = await waitHook('qa-a', /Test alert/);
  check('test alert: answered delivered:true', t1.status === 200 && t1.json.configured === true && t1.json.delivered === true && t1.json.repeated === false, t1.json);
  check('test alert: the channel really received it, with the label', got.length === 1 && got[0].text.startsWith('qa-a: Test alert'), got.map((x) => x.text));
  const t2 = await adm(A, 'POST', '/api/admin/ops/test', {});
  await sleep(600);
  check('test alert pressed again: idempotent (same answer, repeated:true, nothing new sent)', t2.json.delivered === true && t2.json.repeated === true && from('qa-a').length === n0 + 1, [t2.json, from('qa-a').length - n0]);
  const o1 = await adm(A, 'GET', '/api/admin/ops');
  check('test alert is recorded in the list (kind test, delivered)', o1.json.recent[0]?.kind === 'test' && o1.json.recent[0].delivered === true, o1.json.recent[0]);
  check('the list never holds more than 20 and shows time, kind, text, delivered only', o1.json.recent.length <= 20 && o1.json.recent.every((r) => sameKeys(r, ['at', 'kind', 'text', 'delivered'])), o1.json.recent[0]);

  // ---- 5xx spike (threshold 4: the fifth 5xx in a minute fires, once)
  const f = []; for (let i = 0; i < 7; i++) f.push((await req(A.base, 'GET', '/api/__ops/fail')).status);
  const spike = await waitHook('qa-a', /Error spike/);
  check('the test-only route answers 500', f.every((x) => x === 500), f);
  check('error spike: exactly one alert after more than 4 server errors in a minute', spike.length === 1 && /5xx/.test(spike[0].text), spike.map((x) => x.text));
  await adm(A, 'GET', '/api/admin/ops'); await sleep(300);
  check('admin routes and 4xx answers are not counted as errors', from('qa-a').filter((h) => /Error spike/.test(h.text)).length === 1);

  // ---- AI trouble spike (no AI keys: every chat is degraded; threshold 3)
  const chats = []; for (let i = 0; i < 5; i++) chats.push(await chat(A, ua));
  const ai = await waitHook('qa-a', /AI trouble/);
  check('chat answers are degraded (200) while the provider is down', chats.every((c) => c.status === 200 && c.json.degraded === true), chats.map((c) => [c.status, c.json.degraded]));
  check('AI trouble spike: exactly one alert after more than 3 failures', ai.length === 1, ai.map((x) => x.text));

  // ---- no phone numbers, no secrets anywhere
  await sleep(300);
  const all = from('qa-a').map((h) => h.text).join('\n');
  const o2 = await adm(A, 'GET', '/api/admin/ops');
  check('no phone number (a run of 7+ digits) in any alert', !/\d{7,}/.test(all) && !all.includes(ua.mobile), all.slice(0, 200));
  check('no secret, key or webhook path in any alert or in the ops answer', NO_SECRETS(all) && NO_SECRETS(o2.raw) && !o2.raw.includes(ua.mobile), '');
  check('A server log has no webhook address, key or secret', NO_SECRETS(A.out) && !A.out.includes(ua.mobile), A.out.slice(-200));

  // ---- AI usage route on a server with no prices
  const u7 = await adm(A, 'GET', '/api/admin/ai-usage?days=7');
  const today = u7.json.days?.[6];
  check('ai-usage days=7: 7 days, today last, marked as an estimate', u7.status === 200 && u7.json.days.length === 7 && today.day === istDay() && u7.json.estimate === true, u7.json);
  check('ai-usage: counts today = the 5 chats; people = 1; no price set so cost is null', today.chat === 5 && today.total === 5 && today.people === 1 && today.callsPerPerson === 5 && today.costInr === null && u7.json.pricesSet === false, today);
  check('ai-usage: budget is off without prices', u7.json.budget.on === false && u7.json.totals.costInr === null && u7.json.totals.total === 5, u7.json.budget);
  const u30 = await adm(A, 'GET', '/api/admin/ai-usage?days=30'); const u90 = await adm(A, 'GET', '/api/admin/ai-usage?days=90');
  check('ai-usage days=30 and days=90 give 30 and 90 days', u30.json.days?.length === 30 && u90.json.days?.length === 90, [u30.json.days?.length, u90.json.days?.length]);
  check('ai-usage: days before the first recorded day are marked tracked:false (unknown, not zero)', u30.json.days[0].tracked === false && u30.json.days[29].tracked === true, [u30.json.days[0].tracked, u30.json.days[29].tracked]);
  const bads = []; for (const q of ['days=5', 'days=abc', 'days=0', 'days=91', 'days=7&days=30']) bads.push((await adm(A, 'GET', `/api/admin/ai-usage?${q}`)).status);
  check('ai-usage: any other days value is 400', bads.every((s) => s === 400), bads);
  check('ai-usage has no account number or id', !u90.raw.includes(ua.mobile) && NO_SECRETS(u90.raw) && !/"(mobile|uid|m)":/.test(u90.raw), '');
  const u7b = await adm(A, 'GET', '/api/admin/ai-usage?days=7');
  check('ai-usage is cached (same build time on a repeat within 10 s)', u7b.json.generatedAt === u7.json.generatedAt, [u7.json.generatedAt, u7b.json.generatedAt]);
  const page = await req(A.base, 'GET', '/api/admin');
  const aPageRaw = page.raw;
  await A.stop();

  // ================================================================ B. history, prices, budget, restart
  section('B. AI history, prices, budget alert, restart, 90-day pruning');
  const dirB = tmpDir('B'); const [b1, b2] = seedUsers(dirB, 2);
  const dayAt = (n) => istDay(Date.now() - n * DAY);
  const seedHist = { days: { [dayAt(100)]: { chat: 9, stt: 0, tts: 0, other: 0, people: 1 }, [dayAt(90)]: { chat: 9, stt: 0, tts: 0, other: 0, people: 1 }, [dayAt(89)]: { chat: 7, stt: 1, tts: 2, other: 3, people: 2 }, [dayAt(2)]: { chat: 10, stt: 4, tts: 20, other: 2, people: 4 } }, alerted: dayAt(1) };
  fs.writeFileSync(path.join(dirB, 'usage-history.json'), JSON.stringify(seedHist));
  const envB = { BOLO_TEST_LLM: 'stub', OPS_WEBHOOK_URL: HOOK, OPS_HOST_LABEL: 'qa-b', AI_COST_CHAT_INR: '0.5', AI_COST_STT_INR: '0.25', AI_COST_TTS_INR: '0.1', AI_COST_OTHER_INR: '1', AI_DAILY_BUDGET_INR: '5.5' };   // 80% = Rs 4.40 (alert), 100% = Rs 5.50 (the AI stops; v14-cost.mjs tests the stop)
  let B = await start(B_PORT, dirB, envB);
  for (let i = 0; i < 3; i++) await chat(B, b1);
  for (let i = 0; i < 2; i++) await req(B.base, 'POST', '/api/tts', { token: b2.token, body: { text: 'hi', lang: 'en' } });
  await sleep(500);
  check('below the budget (Rs 1.70 of Rs 2.00): no budget alert yet', from('qa-b').filter((h) => /budget/i.test(h.text)).length === 0, from('qa-b').map((h) => h.text));
  await req(B.base, 'POST', '/api/explain', { token: b1.token, body: {} });
  await sleep(400);
  check('Rs 2.70 of Rs 5.50 (49%): still no budget alert', from('qa-b').filter((h) => /AI budget alert/.test(h.text)).length === 0, from('qa-b').map((h) => h.text));
  for (let i = 0; i < 4; i++) await chat(B, b1);
  const bud = await waitHook('qa-b', /AI budget alert/);
  check('80% passed (Rs 4.70 of Rs 5.50): one alert, with the estimate, the percent and "not a bill"', bud.length === 1 && /about Rs 4\.70/.test(bud[0].text) && /85%/.test(bud[0].text) && /budget of Rs 5\.50/.test(bud[0].text) && /not a bill/.test(bud[0].text), bud.map((h) => h.text));
  await sleep(600);
  check('still only one budget alert', from('qa-b').filter((h) => /AI budget alert/.test(h.text)).length === 1);
  const ub = await adm(B, 'GET', '/api/admin/ai-usage?days=7');
  const tb = ub.json.days[6];
  check('history today: chat 7, tts 2, other 1 (counted by the same calls as the daily limits)', tb.chat === 7 && tb.tts === 2 && tb.other === 1 && tb.stt === 0 && tb.total === 10, tb);
  check('price table math: 7 x 0.5 + 2 x 0.1 + 1 x 1 = Rs 4.70', ub.json.pricesSet === true && tb.costInr === 4.7 && ub.json.totals.costInr >= 4.7, [tb.costInr, ub.json.totals.costInr]);
  check('per active person: 2 people used AI, so 10 uses = 5 each, Rs 2.35 each', tb.people === 2 && tb.callsPerPerson === 5 && tb.costPerPersonInr === 2.35, tb);
  const d2 = ub.json.days.find((d) => d.day === dayAt(2));
  check('a seeded earlier day: 10 chat, 4 stt, 20 tts, 2 other = Rs 10.00 (5 + 1 + 2 + 2); 36 uses; 4 people', d2 && d2.total === 36 && d2.costInr === 10 && d2.people === 4 && d2.costPerPersonInr === 2.5, d2);
  check('budget block: on, Rs 4.70 of Rs 5.50 = 85 percent, not over, alerted today', ub.json.budget.on && ub.json.budget.inr === 5.5 && ub.json.budget.spentTodayInr === 4.7 && ub.json.budget.pct === 85 && ub.json.budget.over === false && ub.json.budget.alertedToday === true, ub.json.budget);
  await sleep(2600);                                               // the files are written at most every 2 s
  await B.stop();
  const fileB = JSON.parse(fs.readFileSync(path.join(dirB, 'usage-history.json'), 'utf8'));
  const keys = Object.keys(fileB.days);
  check('after the stop: day 100 and day 90 back are pruned, day 89 back is kept (90 days including today)', !keys.includes(dayAt(100)) && !keys.includes(dayAt(90)) && keys.includes(dayAt(89)) && keys.includes(dayAt(2)) && keys.includes(dayAt(0)), keys);
  check('the file holds totals only: no mobile number, no account id', !JSON.stringify(fileB).includes(b1.mobile) && Object.values(fileB.days).every((r) => Object.keys(r).every((k) => ['chat', 'stt', 'tts', 'other', 'vision', 'lesson', 'visionask', 'people'].includes(k))), fileB);
  check('the file remembers which day the budget alert went out', fileB.alerted === dayAt(0), fileB.alerted);
  B = await start(B_PORT, dirB, envB);
  await chat(B, b1); await sleep(600);
  check('after a restart: no second budget alert the same day', from('qa-b').filter((h) => /AI budget alert/.test(h.text)).length === 1, from('qa-b').map((h) => h.text));
  const ub2 = await adm(B, 'GET', '/api/admin/ai-usage?days=90');
  const tb2 = ub2.json.days[89];
  check('after a restart: the counts survived (7 chats + 1 new = 8; tts 2; other 1) and old days are still there', tb2.chat === 8 && tb2.tts === 2 && tb2.other === 1 && ub2.json.days.find((d) => d.day === dayAt(2))?.total === 36 && ub2.json.days[0].day === dayAt(89) && ub2.json.days[0].total === 13, [tb2, ub2.json.days[0]]);
  await sleep(2600); await B.stop();
  const f2 = JSON.parse(fs.readFileSync(path.join(dirB, 'usage-history.json'), 'utf8')); f2.alerted = dayAt(1);
  fs.writeFileSync(path.join(dirB, 'usage-history.json'), JSON.stringify(f2));
  B = await start(B_PORT, dirB, envB);
  await chat(B, b1);
  const bud2 = await waitHook('qa-b', /AI budget alert/, 4000, 2);
  check('the next India day (alert day set to yesterday): the alert may go out again, once', bud2.length === 2, bud2.length);
  await chat(B, b1); await sleep(500);
  check('... and still only once that day', from('qa-b').filter((h) => /AI budget alert/.test(h.text)).length === 2);
  await B.stop();

  // ================================================================ C. disk
  section('C. disk alert (OPS_DISK_MIN_MB set absurdly high)');
  const dirC = tmpDir('C');
  fs.writeFileSync(path.join(dirC, '.last-backup'), 'not a date at all');
  const C = await start(ALT_PORT, dirC, { OPS_WEBHOOK_URL: HOOK, OPS_HOST_LABEL: 'qa-c', OPS_DISK_MIN_MB: '999999999' });
  const dk = await waitHook('qa-c', /Disk almost full/, 8000);
  check('disk alert: exactly one, with the free space and the limit', dk.length === 1 && /[\d,]+ MB free/.test(dk[0].text) && /below 999,999,999 MB/.test(dk[0].text), dk.map((h) => h.text));
  const hc = (await req(C.base, 'GET', '/api/health', { headers: { 'X-Health-Key': HKEY } })).json;
  check('keyed health: disk.ok is false with a free-MB number; a garbage .last-backup means null (unknown)', hc.disk?.ok === false && typeof hc.disk.freeMB === 'number' && hc.lastBackupAt === null && hc.turn === false, [hc.disk, hc.lastBackupAt, hc.turn]);
  const sc = await adm(C, 'GET', '/api/admin/system');
  check('admin system: disk.ok false, lastBackupAt null, turn false', sc.json.disk?.ok === false && sc.json.lastBackupAt === null && sc.json.turn === false, [sc.json.disk, sc.json.lastBackupAt]);
  await C.stop();

  // ================================================================ D. slow webhook
  section('D. a webhook that never answers must not slow or break a request');
  const dirD = tmpDir('D'); const [ud] = seedUsers(dirD, 1);
  const D = await start(ALT_PORT, dirD, { OPS_WEBHOOK_URL: `http://127.0.0.1:${SLOW_PORT}/slow`, OPS_HOST_LABEL: 'qa-d', OPS_5XX_PER_MIN: '2', OPS_AI_FAIL_PER_10MIN: '1', BOLO_TEST_OPS: '1' });
  check('the server starts normally while its "started" alert hangs', await portUp(D.port) && D.bootMs < 8000, D.bootMs);
  const lat = []; for (let i = 0; i < 6; i++) lat.push((await req(D.base, 'GET', '/api/health')).ms);
  const spikeLat = []; for (let i = 0; i < 6; i++) spikeLat.push((await req(D.base, 'GET', '/api/__ops/fail')).ms);       // fires the error spike alert into the black hole
  const chatLat = []; for (let i = 0; i < 4; i++) { const c = await chat(D, ud); chatLat.push(c.ms); if (i === 0) check('chat still answers (degraded) while the channel is dead', c.status === 200 && c.json.degraded === true, c.status); }
  info(`latency with a dead channel: health max ${Math.max(...lat).toFixed(0)} ms, 5xx requests max ${Math.max(...spikeLat).toFixed(0)} ms, chat max ${Math.max(...chatLat).toFixed(0)} ms`);
  check('requests are not delayed (every one under 400 ms)', Math.max(...lat, ...spikeLat, ...chatLat) < 400, [Math.max(...lat), Math.max(...spikeLat), Math.max(...chatLat)]);
  const tp = adm(D, 'POST', '/api/admin/ops/test', {});
  await sleep(300);
  const during = await req(D.base, 'GET', '/api/health');
  check('while a test alert waits for the dead channel, other requests are still instant', during.ms < 300, during.ms);
  const tr = await tp;
  check('the test alert answers delivered:false after about the 5 s limit (not hanging)', tr.json.delivered === false && tr.json.configured === true && tr.ms > 3500 && tr.ms < 8000, [tr.json, tr.ms]);
  const tr2 = await adm(D, 'POST', '/api/admin/ops/test', {});
  check('pressing again right away is answered at once from the last result', tr2.json.repeated === true && tr2.json.delivered === false && tr2.ms < 300, [tr2.json, tr2.ms]);
  const od = await adm(D, 'GET', '/api/admin/ops');
  check('the list shows the undelivered alerts as delivered:false', od.json.recent.some((r) => r.delivered === false) && od.json.counts.failed >= 1, od.json.counts);
  check('the server log names the failure without the address', /ops alert \(.*\) failed: /.test(D.out) && !D.out.includes(`${SLOW_PORT}`), D.out.slice(-300));
  await D.stop();

  // ================================================================ E. down, none, fallback, lock-out, weak key, production
  section('E. webhook down, not set, fallback rules, lock-out, weak key, production');
  const dirE = tmpDir('E'); const [ue] = seedUsers(dirE, 1);
  let E = await start(ALT_PORT, dirE, { OPS_WEBHOOK_URL: `http://127.0.0.1:${B_PORT}/nobody-listens`, OPS_HOST_LABEL: 'qa-e' });
  const he = await req(E.base, 'GET', '/api/health'); const ce = await chat(E, ue);
  check('webhook down (connection refused): health and chat are fine', he.status === 200 && ce.status === 200, [he.status, ce.status]);
  const te = await adm(E, 'POST', '/api/admin/ops/test', {});
  check('webhook down: the test alert answers delivered:false quickly', te.status === 200 && te.json.delivered === false && te.ms < 3000, [te.json, te.ms]);
  await E.stop();

  E = await start(ALT_PORT, dirE, { OPS_WEBHOOK_URL: '', MOD_WEBHOOK_URL: HOOK, OPS_HOST_LABEL: 'qa-e2' });
  const oe = await adm(E, 'GET', '/api/admin/ops'); const tn = await adm(E, 'POST', '/api/admin/ops/test', {}); await sleep(1200);
  check('OPS_WEBHOOK_URL empty, MOD_WEBHOOK_URL set, no OPS_ALERT_FALLBACK: not configured, nothing sent', oe.json.configured === false && oe.json.alerts.started === false && tn.json.configured === false && tn.json.delivered === false && from('qa-e2').length === 0, [oe.json.configured, tn.json, from('qa-e2').length]);
  const se = await adm(E, 'GET', '/api/admin/system');
  check('system says opsAlerts:false and still moderator alerts:true', se.json.opsAlerts === false && se.json.alerts === true, [se.json.opsAlerts, se.json.alerts]);
  await E.stop();
  E = await start(ALT_PORT, dirE, { OPS_WEBHOOK_URL: '', MOD_WEBHOOK_URL: HOOK, OPS_ALERT_FALLBACK: '1', OPS_HOST_LABEL: 'qa-e3' });
  const of = await adm(E, 'GET', '/api/admin/ops'); const fb = await waitHook('qa-e3', /Server started/);
  check('OPS_ALERT_FALLBACK=1 sends ops alerts to the moderation webhook', of.json.configured === true && of.json.viaFallback === true && fb.length === 1, [of.json.configured, of.json.viaFallback, fb.length]);
  await E.stop();
  E = await start(ALT_PORT, dirE, { OPS_WEBHOOK_URL: HOOK, MOD_WEBHOOK_URL: `http://127.0.0.1:${B_PORT}/mod`, OPS_ALERT_FALLBACK: '1', OPS_HOST_LABEL: 'qa-e4' });
  const own = await waitHook('qa-e4', /Server started/); const ofo = await adm(E, 'GET', '/api/admin/ops');
  check('OPS_WEBHOOK_URL wins over the fallback (viaFallback false)', own.length === 1 && ofo.json.viaFallback === false, ofo.json.viaFallback);
  await E.stop();
  E = await start(ALT_PORT, dirE, { OPS_WEBHOOK_URL: 'ftp://not-a-web-address', OPS_HOST_LABEL: 'qa-e5' });
  const ob = await adm(E, 'GET', '/api/admin/ops');
  check('a webhook value that is not http(s) counts as not configured', ob.json.configured === false, ob.json.configured);
  await E.stop();

  // lock-out: wrong keys on the ops routes count like on every admin route
  E = await start(ALT_PORT, dirE, { OPS_WEBHOOK_URL: HOOK, OPS_HOST_LABEL: 'qa-e6', ADMIN_FAIL_MAX: '3' });
  const w = []; for (let i = 0; i < 3; i++) w.push((await req(E.base, 'GET', '/api/admin/ops', { key: `wrong-key-${i}` })).status);
  const locked = await req(E.base, 'GET', '/api/admin/ops', { key: 'wrong-key-x' });
  const lockedRight = await adm(E, 'POST', '/api/admin/ops/test', {}); const lockedUsage = await adm(E, 'GET', '/api/admin/ai-usage?days=7');
  check('brute force: 3 wrong keys on /api/admin/ops are 401, then 429 TOO_MANY', JSON.stringify(w) === '[401,401,401]' && locked.status === 429 && locked.json.error === 'TOO_MANY', [w, locked.status]);
  check('while locked out, even the right key is refused on the new routes (429)', lockedRight.status === 429 && lockedUsage.status === 429, [lockedRight.status, lockedUsage.status]);
  await sleep(300);
  check('the locked-out test alert was not sent', from('qa-e6').filter((h) => /Test alert/.test(h.text)).length === 0);
  await E.stop();

  // production with a weak key: the admin is off, including the new routes. Production also has no test route.
  const dirP = tmpDir('P');
  const P = await start(ALT_PORT, dirP, { NODE_ENV: 'production', FAST2SMS_API_KEY: 'dummy-not-used-qa', TRUST_PROXY: '1', ADMIN_KEY: 'short', OPS_WEBHOOK_URL: HOOK, OPS_HOST_LABEL: 'qa-p', BOLO_TEST_OPS: '1' });
  const wk = []; for (const [m, u] of [['GET', '/api/admin/ops'], ['POST', '/api/admin/ops/test'], ['GET', '/api/admin/ai-usage?days=7']]) wk.push((await req(P.base, m, u, { key: 'short', body: m === 'POST' ? {} : undefined })).status);
  check('production + key under 16 characters: the new admin routes answer 503 (switched off)', JSON.stringify(wk) === '[503,503,503]', wk);
  const pst = await waitHook('qa-p', /Server started/);
  check('production start alert says NODE_ENV=production', pst.length === 1 && /NODE_ENV=production/.test(pst[0].text), pst.map((h) => h.text));
  const pf = await req(P.base, 'GET', '/api/__ops/fail');
  check('the test-only 500 route does not exist in production (404)', pf.status === 404, pf.status);
  const ph2 = (await req(P.base, 'GET', '/api/health', { headers: { 'X-Health-Key': HKEY } })).json;
  check('production keyed health shows nodeEnv production and the public shape is intact', ph2.nodeEnv === 'production' && ['ok', 'llm', 'stt', 'mithi', 'auth', 'sms'].every((k) => typeof ph2[k] === 'boolean'), ph2.nodeEnv);
  await P.stop();

  // ================================================================ F. unit checks (in this process)
  section('F. unit checks: scrub, window, dedupe, hourly cap, uncaught hook, shutdown alert');
  const dirF = tmpDir('F');
  Object.assign(process.env, { DATA_DIR: dirF, OPS_WEBHOOK_URL: HOOK, OPS_HOST_LABEL: 'qa-f', OPS_ALERT_COOLDOWN_MIN: '30', OPS_DISK_MIN_MB: '1', MOD_WEBHOOK_URL: '', OPS_ALERT_FALLBACK: '' });
  const ops = await import(`../server/ops.js?unit=${Date.now()}`);
  const usage = await import(`../server/usage.js?unit=${Date.now()}`);
  const dirty = ops.scrub('call +91 98765 43210 or 9876543210 now https://hooks.example.com/services/T0/B0/KEY123?x=1 <b>hi</b>\nnext');
  check('scrub: phone numbers, links, angle brackets and newlines are gone', !/\d{7,}/.test(dirty.replace(/\s/g, '')) && !/hooks\.example|KEY123|<|>|\n/.test(dirty) && /hi/.test(dirty), dirty);
  check('scrub: cuts to the limit; ordinary numbers stay', ops.scrub('x'.repeat(500)).length === 300 && ops.scrub('disk 1234 MB free, 20 errors').includes('1234 MB'), '');
  const w1 = ops.makeWindow(60000, 12); const T = 1000000000000;
  w1.add(T); w1.add(T + 100); w1.add(T + 200);
  const at30 = w1.add(T + 30000);
  check('window: counts inside the minute, forgets after it (3 + 1 = 4, then 1 left after 61 s)', at30 === 4 && w1.total(T + 61000) === 1 && w1.total(T + 100000) === 0, [at30, w1.total(T + 61000), w1.total(T + 100000)]);
  const dkU = await ops.diskInfo();
  check('diskInfo: free MB is a number and ok is true with a 1 MB limit', typeof dkU?.freeMB === 'number' && dkU.ok === true, dkU);
  process.env.OPS_DISK_MIN_MB = '999999999';
  check('diskInfo: ok is false with an absurd limit', (await ops.diskInfo()).ok === false);
  process.env.OPS_DISK_MIN_MB = '1';
  // price math, in the same process
  const P0 = { chat: 0.5, stt: 0.25, tts: 0.1, other: 1 };
  check('costOf: 3 chat + 2 tts + 1 other = 2.7; 100 stt = 25; zero prices = 0', usage.costOf({ chat: 3, tts: 2, other: 1 }, P0) === 2.7 && usage.costOf({ stt: 100 }, P0) === 25 && usage.costOf({ chat: 5 }, { chat: 0, stt: 0, tts: 0, other: 0 }) === 0, '');
  const unknownOk = [];
  for (const bad of ['abc', '-3', '', 'NaN', '0']) { process.env.AI_COST_CHAT_INR = bad; unknownOk.push(usage.pricesSet() === false); }
  check('prices: garbage, negative, empty and 0 all mean "unknown" (pricesSet false)', unknownOk.every(Boolean), unknownOk);
  process.env.AI_COST_CHAT_INR = '0.3'; process.env.AI_COST_TTS_INR = '0.05';
  check('prices: read from the environment (chat 0.3, tts 0.05, others 0) and pricesSet true', usage.prices().chat === 0.3 && usage.prices().tts === 0.05 && usage.prices().stt === 0 && usage.pricesSet() === true, usage.prices());
  process.env.AI_COST_CHAT_INR = ''; process.env.AI_COST_TTS_INR = '';

  const mark = hooks.length;
  ops.startOps();
  const sU = await waitHook('qa-f', /Server started/);
  check('startOps sends the started alert', sU.length === 1, sU.map((h) => h.text));
  process.emit('uncaughtException', new Error('boom 9876543210 https://hooks.example.com/KEY123'));
  const uU = await waitHook('qa-f', /Unexpected error/);
  check('uncaught hook: an alert is sent, with no number and no link in it', uU.length === 1 && /boom/.test(uU[0].text) && !/9876543210|KEY123|hooks\.example/.test(uU[0].text), uU.map((h) => h.text));
  process.emit('unhandledRejection', new Error('another'));
  await sleep(500);
  check('a second unexpected error inside the cooldown is not repeated (deduped per kind)', from('qa-f').filter((h) => /Unexpected/.test(h.text)).length === 1);
  const t0 = Date.now(); await ops.stopOps('SIGTERM');
  const stU = await waitHook('qa-f', /shutting down/);
  check('stopOps: the "shutting down" alert is sent and the call returns within 1.5 s', stU.length === 1 && /SIGTERM/.test(stU[0].text) && Date.now() - t0 < 1600, [stU.length, Date.now() - t0]);

  // dedupe and the hourly cap (hard 20), counting everything sent in this process within the hour
  const r1 = await ops.opsAlert('dupe_kind', 'first'); const r2 = await ops.opsAlert('dupe_kind', 'second'); const r3 = await ops.opsAlert('other_kind', 'third');
  check('dedupe: the same kind inside the cooldown is not sent again; a different kind is', r1.sent === true && r2.sent === false && r2.reason === 'duplicate' && r3.sent === true, [r1, r2, r3]);
  process.env.OPS_ALERT_COOLDOWN_MIN = '0';
  const results = []; for (let i = 0; i < 30; i++) results.push(await ops.opsAlert(`cap_${i}`, `alert number ${i}`));
  const delivered = hooks.length - mark;
  check('hourly cap: never more than 20 alerts in an hour, the rest answer rate_cap', delivered === 20 && results.some((r) => r.reason === 'rate_cap') && results.filter((r) => r.reason === 'rate_cap').length === 30 - results.filter((r) => r.sent).length, [delivered, results.filter((r) => r.reason === 'rate_cap').length]);
  const bp = await ops.opsAlert('budget', 'budget alert goes through the cap', { bypassCap: true });
  const tt = await ops.opsAlert('test', 'test alert goes through the cap', { test: true });
  check('the once-a-day budget alert and a test alert are not blocked by a full cap', bp.sent === true && tt.sent === true, [bp, tt]);
  await sleep(300);
  const texts = hooks.slice(mark).map((h) => h.text).join('\n');
  check('every alert in this stage starts with the host label and holds no number run or link', hooks.slice(mark).every((h) => h.text.startsWith('qa-f: ')) && !/\d{7,}|https?:/.test(texts), texts.slice(0, 200));
  process.env.OPS_ALERT_COOLDOWN_MIN = '30';

  // ================================================================ G. page
  section('G. the System page');
  const raw = aPageRaw;
  const bytes = Buffer.byteLength(raw, 'utf8');
  info(`admin page ${bytes} bytes (${(bytes / 1024).toFixed(1)} KB)`);
  check('page: no innerHTML / outerHTML / insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(raw), '');
  check('page: under 175 KB, no TODO / FIXME', bytes < 175000 && !/TODO|FIXME/.test(raw), bytes);
  check('page: no external resource (src / href / url / import of http)', !/(src|href)=["']https?:/i.test(raw) && !/https?:\/\/(?!www\.w3\.org)/.test(raw.replace(/<!--[\s\S]*?-->/g, '')), '');
  const scripts = [...raw.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  let parsed = true; try { for (const s of scripts) new vm.Script(s); } catch (e) { parsed = e.message; }
  check('page: the script parses', parsed === true, String(parsed));
  check('page: has the AI card, the Alerts card, the test button with a confirm, and the three health tiles', ['AI use and cost', 'Send test alert', 'Send a test alert?', 'Disk space', 'Last backup', 'deploy/backup.sh', 'Call relay (TURN)', 'TURN_URLS', 'TURN_SECRET', 'deploy/turn/README.md', '/api/admin/ai-usage', '/api/admin/ops/test', 'Set prices to see cost', '36 * 3600000'].every((t) => raw.includes(t)), '');

  // ================================================================ H. timings with the big seed
  if (process.env.QA_SKIP_BIG !== '1') {
    section('H. timings with the 5,000-account seed');
    const dirH = tmpDir('H');
    const sd = spawnSync(process.execPath, ['qa/seed-admin-demo.mjs', dirH, '--big'], { cwd: APP, encoding: 'utf8' });
    check('big seed written', sd.status === 0, (sd.stderr || sd.stdout || '').slice(0, 200));
    const hist = { days: {}, alerted: '' };
    for (let i = 0; i < 90; i++) hist.days[dayAt(i)] = { chat: 800 + (i * 37) % 400, stt: 300 + (i * 11) % 90, tts: 2000 + (i * 53) % 700, other: 100 + (i * 7) % 60, people: 500 + (i * 13) % 250 };
    fs.writeFileSync(path.join(dirH, 'usage-history.json'), JSON.stringify(hist));
    const H = await start(ALT_PORT, dirH, { OPS_WEBHOOK_URL: HOOK, OPS_HOST_LABEL: 'qa-h', AI_COST_CHAT_INR: '0.3', AI_COST_STT_INR: '0.1', AI_COST_TTS_INR: '0.05', AI_COST_OTHER_INR: '0.4', AI_DAILY_BUDGET_INR: '1000' });
    const timeIt = async (label, fn, n = 25) => { const first = await fn(); const ms = []; for (let i = 0; i < n; i++) ms.push((await fn()).ms); info(`${label}: first ${first.ms.toFixed(1)} ms, median ${pct(ms, 0.5).toFixed(1)} ms, max ${Math.max(...ms).toFixed(1)} ms`); return { first: first.ms, max: Math.max(...ms), res: first }; };
    const tOps = await timeIt('GET /api/admin/ops', () => adm(H, 'GET', '/api/admin/ops'));
    const tU90 = await timeIt('GET /api/admin/ai-usage?days=90', () => adm(H, 'GET', '/api/admin/ai-usage?days=90'));
    const tU7 = await timeIt('GET /api/admin/ai-usage?days=7', () => adm(H, 'GET', '/api/admin/ai-usage?days=7'));
    const tSys = await timeIt('GET /api/admin/system (5,000 accounts)', () => adm(H, 'GET', '/api/admin/system'));
    const tTest = await adm(H, 'POST', '/api/admin/ops/test', {});
    info(`POST /api/admin/ops/test: ${tTest.ms.toFixed(1)} ms (a real send to the local listener)`);
    check('new admin routes answer in under 300 ms (first call and worst repeat)', [tOps, tU90, tU7, tSys].every((t) => t.first < 300 && t.max < 300) && tTest.ms < 300, [tOps.first, tU90.first, tU7.first, tSys.first, tTest.ms]);
    check('big seed: ai-usage 90 days is complete and the estimated totals are plausible', tU90.res.json.days.length === 90 && tU90.res.json.totals.costInr > 0 && tU90.res.json.days[89].costInr > 0, tU90.res.json.totals);
    await H.stop();
  }
} catch (e) {
  failed++; fails.push(`script error: ${e.message}`); console.log(`FAIL  script error  -> ${e.stack}`);
} finally {
  hookSrv.close(); slowSrv.close(); slowSrv.closeAllConnections?.();
  for (const d of tmp) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
}
console.log(`\n${passed} passed, ${failed} failed`);
if (fails.length) console.log(`FAILED:\n - ${fails.join('\n - ')}`);
process.exit(failed ? 1 : 0);

// AI / SMS cost controls (free launch): new default daily limits, the daily AI budget stop (429 BUDGET), the 80% alert, reset at the next
// India day and survival of a restart, the global SMS cap (429 SMS_BUSY), the plan routes charged, and the model routing defaults.
// Plain PASS / FAIL lines, exit code 1 when anything failed. Starts its own throwaway servers (ports 18971-18975) and two mock listeners
// (ops webhook 18976, Fast2SMS 18977): no real SMS, no real AI (all provider keys are empty). From app/:   node qa/v14-cost.mjs
// Phone numbers 90000143xx only.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0, bad = 0;
const c = (n, v, x) => { if (v) { ok++; console.log('PASS', n); } else { bad++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x).slice(0, 500)); } };
const J = { 'Content-Type': 'application/json' };
const ADMIN_KEY = crypto.randomBytes(16).toString('hex');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v14-'));
const HOOK = 18976, SMS = 18977;

// ---------------------------------------------------------------- mocks
const hooked = []; const smsSent = [];
const listen = (port, fn) => new Promise((res) => { const s = http.createServer(fn); s.listen(port, '127.0.0.1', () => res(s)); });
const hookSrv = await listen(HOOK, (rq, rs) => { let b = ''; rq.on('data', (d) => { b += d; }); rq.on('end', () => { try { hooked.push(JSON.parse(b).text); } catch { /* ignore */ } rs.end('ok'); }); });
const smsSrv = await listen(SMS, (rq, rs) => { smsSent.push(rq.url.length); rs.setHeader('Content-Type', 'application/json'); rs.end('{"return":true,"message":["SMS sent successfully."]}'); });

// ---------------------------------------------------------------- servers
const CLEAR = ['DAILY_CHAT', 'DAILY_STT', 'DAILY_TTS', 'DAILY_OTHER', 'FREE_DAILY_CHAT', 'FREE_DAILY_STT', 'FREE_DAILY_TTS', 'FREE_DAILY_OTHER', 'PLANS_ON', 'AI_DAILY_BUDGET_INR', 'AI_COST_CHAT_INR', 'AI_COST_STT_INR', 'AI_COST_TTS_INR', 'AI_COST_OTHER_INR', 'SMS_DAILY_CAP', 'AI_CHAT_PROVIDERS', 'AI_EXPLAIN_PROVIDERS', 'AI_PLAN_PROVIDERS', 'AI_GENERATE_PROVIDERS', 'AI_STT_PROVIDERS', 'OTP_TEST_MOBILE', 'OTP_TEST_CODE', 'DB_MODE', 'DB_STORES'];
const portUp = async (port) => { try { await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) }); return true; } catch { return false; } };
async function start(port, dir, env = {}) {
  if (await portUp(port)) throw new Error(`port ${port} is already in use`);
  fs.mkdirSync(dir, { recursive: true });
  const e = { ...process.env, PORT: String(port), DATA_DIR: dir, TTS_CACHE_DIR: path.join(dir, 'tts-cache'), NODE_ENV: '', AUTH_REQUIRED: 'true', ADMIN_KEY, GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', FAST2SMS_API_KEY: '', MOD_WEBHOOK_URL: '', OPS_WEBHOOK_URL: '', BOLO_TEST_LLM: '', MITHI_URL: 'http://127.0.0.1:1', MITHI_FALLBACK_URL: '' };
  for (const k of CLEAR) e[k] = '';
  Object.assign(e, env);
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, env: e, stdio: ['ignore', 'pipe', 'pipe'] });
  const s = { child, out: '', exited: false, base: `http://127.0.0.1:${port}` };
  child.stdout.on('data', (d) => { s.out += d; }); child.stderr.on('data', (d) => { s.out += d; });
  child.on('exit', () => { s.exited = true; });
  for (let i = 0; i < 100 && !s.exited; i++) { if (await portUp(port)) break; await sleep(150); }
  s.stop = async () => { await sleep(2600); if (!s.exited) { child.kill(); for (let i = 0; i < 60 && !s.exited; i++) await sleep(50); } await sleep(300); };   // 2.6 s: the usage files are written every 2 s
  return s;
}
const call = async (s, method, p, H = J, body) => {
  const r = await fetch(s.base + p, { method, headers: H, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30000) });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
let n = 0;
async function signIn(s, mobile) {
  const o = await call(s, 'POST', '/api/auth/otp/send', J, { mobile });
  const v = await call(s, 'POST', '/api/auth/otp/verify', J, { mobile, code: o.json.devCode });
  if (!v.json.token) throw new Error(`sign-in failed ${mobile}: ${JSON.stringify(o)} ${JSON.stringify(v)}`);
  return { Authorization: `Bearer ${v.json.token}`, ...J };
}
const mob = () => `90000143${String(10 + n++).padStart(2, '0')}`;
const CHAT = { messages: [{ role: 'user', content: 'Yesterday I goed to the market.' }], companion: { name: 'Kai' }, profile: { learnLang: 'en', explainLang: 'hi', level: 'A2' }, mode: 'chat' };
const istDay = (t = Date.now()) => new Date(t + 5.5 * 3600000).toISOString().slice(0, 10);
const servers = [];
const done = async () => { for (const s of servers) { if (!s.exited) s.child.kill(); } hookSrv.close(); smsSrv.close(); };

try {
  // ================================================================ 1. default limits (free launch)
  const D = await start(18971, path.join(root, 'defaults')); servers.push(D);
  c('server D starts', await portUp(18971), D.out.slice(-300));
  const hd = await signIn(D, mob());
  const me = await call(D, 'GET', '/api/me?usage=1', hd);
  const u = me.json.usage || {};
  c('defaults: chat 60, stt 60, tts 600, other 40 per day', u.limitChat === 60 && u.limitStt === 60 && u.limitTts === 600 && u.limitOther === 40, u);
  const noBud = await call(D, 'GET', '/api/admin/ai-usage?days=7', { 'X-Admin-Key': ADMIN_KEY });
  c('admin ai-usage: budget stop shown, default Rs 400, not active', noBud.json.stop?.on === true && noBud.json.stop.budgetInr === 400 && noBud.json.stop.active === false && noBud.json.stop.leftInr === 400, noBud.json.stop);
  await D.stop();

  // ================================================================ 2. budget stop, 80% alert, restart, next day
  const dirB = path.join(root, 'budget');
  const bEnv = { BOLO_TEST_LLM: 'stub', OPS_WEBHOOK_URL: `http://127.0.0.1:${HOOK}/h`, OPS_HOST_LABEL: 'qa-v14', AI_DAILY_BUDGET_INR: '1', AI_COST_CHAT_INR: '0.2', AI_COST_OTHER_INR: '0.2', AI_COST_STT_INR: '0.2', AI_COST_TTS_INR: '0', DAILY_CHAT: '100', DAILY_OTHER: '100', DAILY_STT: '100' };
  let B = await start(18972, dirB, bEnv); servers.push(B);
  const hb = await signIn(B, mob());
  const hb2 = await signIn(B, mob());
  const codes = [];
  for (let i = 0; i < 3; i++) codes.push((await call(B, 'POST', '/api/chat', i % 2 ? hb2 : hb, CHAT)).status);        // 0.6 = 60%
  c('budget: 3 chats answered while under the budget', codes.every((x) => x === 200), codes);
  await sleep(300);
  c('budget: no alert below 80%', hooked.filter((t) => /budget alert/i.test(t)).length === 0, hooked);
  codes.push((await call(B, 'POST', '/api/chat', hb, CHAT)).status);                                                    // 0.8 = 80%
  await sleep(600);
  const warn80 = hooked.filter((t) => /AI budget alert/.test(t));
  c('budget: the 4th call (80%) answered and sent exactly one ops alert', codes[3] === 200 && warn80.length === 1 && /80%/.test(warn80[0]), [codes, hooked]);
  const st = await call(B, 'GET', '/api/admin/ai-usage?days=7', { 'X-Admin-Key': ADMIN_KEY });
  c('admin card at 80%: used 0.8, left 0.2, not stopped', st.json.stop?.spentInr === 0.8 && st.json.stop.leftInr === 0.2 && st.json.stop.active === false && st.json.stop.pct === 80, st.json.stop);
  const fifth = await call(B, 'POST', '/api/assess', hb, { transcript: [{ role: 'user', content: 'hello' }], profile: { learnLang: 'en', explainLang: 'hi' } });   // other, 0.2 -> 100%
  c('budget: the 5th call (reaching 100%) is still answered', fifth.status === 200, fifth);
  await sleep(600);
  const blocked = await call(B, 'POST', '/api/chat', hb2, CHAT);
  c('budget: next chat -> 429 BUDGET with retryIn and resetsAt', blocked.status === 429 && blocked.json.error === 'BUDGET' && blocked.json.retryIn > 0 && !Number.isNaN(Date.parse(blocked.json.resetsAt)), blocked);
  const oth = await Promise.all([call(B, 'POST', '/api/explain', hb, { correction: { wrong: 'goed', right: 'went' }, profile: { learnLang: 'en', explainLang: 'hi' } }),
    call(B, 'POST', '/api/analyze', hb, { transcript: [{ role: 'user', content: 'hi' }], profile: { learnLang: 'en', explainLang: 'hi' } }),
    call(B, 'POST', '/api/generate', hb, { kind: 'x', system: 'x', user: 'x' }),
    call(B, 'POST', '/api/plan/refresh', hb, { profile: {} })]);
  c('budget: explain, analyze, generate and plan refresh are also 429 BUDGET', oth.every((r) => r.status === 429 && r.json.error === 'BUDGET'), oth.map((r) => [r.status, r.json.error]));
  const stt = await fetch(B.base + '/api/stt', { method: 'POST', headers: { Authorization: hb.Authorization }, body: (() => { const fd = new FormData(); fd.append('audio', new Blob([Buffer.from('fake')], { type: 'audio/webm' }), 'a.webm'); return fd; })() });
  const sttJ = await stt.json().catch(() => ({}));
  c('budget: speech-to-text is not charged any more once over budget (not an allowance answer)', sttJ.error !== 'DAILY_LIMIT' && (stt.status === 429 ? sttJ.error === 'BUDGET' : true), [stt.status, sttJ]);
  // things that must keep working
  const keep = [await call(B, 'GET', '/api/health'), await call(B, 'GET', '/api/progress', hb), await call(B, 'GET', '/api/me?usage=1', hb), await call(B, 'GET', '/api/legal')];
  c('budget stop: health, progress, me and other non-AI routes still answer 200', keep.every((r) => r.status === 200), keep.map((r) => r.status));
  const tts = await call(B, 'POST', '/api/tts', hb, { text: 'Hello', lang: 'en' });
  c('budget stop: /api/tts is never answered with BUDGET', tts.json.error !== 'BUDGET', [tts.status, tts.json]);
  const st2 = await call(B, 'GET', '/api/admin/ai-usage?days=7', { 'X-Admin-Key': ADMIN_KEY });
  c('admin card: stop active, used 1.0, left 0', st2.json.stop?.active === true && st2.json.stop.leftInr === 0 && st2.json.stop.spentInr === 1, st2.json.stop);
  await sleep(300);
  const paused = hooked.filter((t) => /AI is paused/.test(t));
  c('alerts: one 80% alert and one "paused" alert in total', hooked.filter((t) => /AI budget alert/.test(t)).length === 1 && paused.length === 1, hooked);
  await B.stop();

  // restart on the same data, same India day: the stop survives; no second 80% alert
  const before = hooked.length;
  B = await start(18972, dirB, bEnv); servers.push(B);
  const hb3 = await signIn(B, mob());
  const again = await call(B, 'POST', '/api/chat', hb3, CHAT);
  c('restart (same day): still 429 BUDGET (the total is kept on disk)', again.status === 429 && again.json.error === 'BUDGET', again);
  await sleep(500);
  c('restart (same day): no new 80% alert', hooked.slice(before).filter((t) => /AI budget alert/.test(t)).length === 0, hooked.slice(before));
  await B.stop();

  // the next India day: yesterday's totals are moved one day back, the AI is open again
  const yday = istDay(Date.now() - 86400000);
  const fh = path.join(dirB, 'usage-history.json'); const fu = path.join(dirB, 'usage.json');
  const h = JSON.parse(fs.readFileSync(fh, 'utf8'));
  c('history file holds today with the 5 counted uses', h.days?.[istDay()]?.chat === 4 && h.days[istDay()].other === 1, h.days);
  h.days[yday] = h.days[istDay()]; delete h.days[istDay()]; h.alerted = yday;
  fs.writeFileSync(fh, JSON.stringify(h));
  const uj = JSON.parse(fs.readFileSync(fu, 'utf8')); uj.day = yday; fs.writeFileSync(fu, JSON.stringify(uj));
  B = await start(18972, dirB, bEnv); servers.push(B);
  const hb4 = await signIn(B, mob());
  const nextDay = await call(B, 'POST', '/api/chat', hb4, CHAT);
  c('next India day: the budget starts again at 0 and chat answers 200', nextDay.status === 200, nextDay);
  const st3 = await call(B, 'GET', '/api/admin/ai-usage?days=7', { 'X-Admin-Key': ADMIN_KEY });
  c('next India day: admin card shows only the new call (Rs 0.2, not stopped)', st3.json.stop?.active === false && st3.json.stop.spentInr === 0.2, st3.json.stop);
  await B.stop();

  // AI_DAILY_BUDGET_INR=0 -> off
  const O = await start(18973, path.join(root, 'off'), { AI_DAILY_BUDGET_INR: '0', AI_COST_CHAT_INR: '5', DAILY_CHAT: '100' }); servers.push(O);
  const ho = await signIn(O, mob());
  const offCodes = []; for (let i = 0; i < 3; i++) offCodes.push((await call(O, 'POST', '/api/chat', ho, CHAT)).status);
  c('AI_DAILY_BUDGET_INR=0: budget off, no stop however much is spent', offCodes.every((x) => x === 200), offCodes);
  const offSt = await call(O, 'GET', '/api/admin/ai-usage?days=7', { 'X-Admin-Key': ADMIN_KEY });
  c('AI_DAILY_BUDGET_INR=0: admin says off', offSt.json.stop?.on === false, offSt.json.stop);
  await O.stop();

  // ================================================================ 3. SMS cap
  const sBefore = hooked.length;
  const S = await start(18974, path.join(root, 'sms'), { FAST2SMS_API_KEY: 'test-key-not-real', FAST2SMS_URL: `http://127.0.0.1:${SMS}/sms`, SMS_DAILY_CAP: '3', OPS_WEBHOOK_URL: `http://127.0.0.1:${HOOK}/h`, OPS_HOST_LABEL: 'qa-v14' }); servers.push(S);
  const sends = [];
  for (let i = 0; i < 3; i++) sends.push(await call(S, 'POST', '/api/auth/otp/send', J, { mobile: mob() }));
  c('sms cap 3: the first 3 sign-in codes are sent (200, via the mock)', sends.every((r) => r.status === 200 && r.json.ok) && smsSent.length === 3, [sends.map((r) => r.status), smsSent.length]);
  const fourth = await call(S, 'POST', '/api/auth/otp/send', J, { mobile: mob() });
  c('sms cap 3: the 4th is 429 SMS_BUSY and nothing was sent', fourth.status === 429 && fourth.json.error === 'SMS_BUSY' && smsSent.length === 3, [fourth, smsSent.length]);
  const fifth2 = await call(S, 'POST', '/api/auth/otp/send', J, { mobile: mob() });
  c('sms cap 3: still SMS_BUSY afterwards', fifth2.status === 429 && fifth2.json.error === 'SMS_BUSY', fifth2);
  await sleep(700);
  const smsAlerts = hooked.slice(sBefore);
  c('sms alerts: one at 80% and one at 100%', smsAlerts.filter((t) => /SMS cap warning/.test(t)).length === 1 && smsAlerts.filter((t) => /SMS cap reached/.test(t)).length === 1, smsAlerts);
  await S.stop();
  let S2 = await start(18974, path.join(root, 'sms'), { FAST2SMS_API_KEY: 'test-key-not-real', FAST2SMS_URL: `http://127.0.0.1:${SMS}/sms`, SMS_DAILY_CAP: '3' }); servers.push(S2);
  const afterRestart = await call(S2, 'POST', '/api/auth/otp/send', J, { mobile: mob() });
  c('sms cap: survives a restart (still SMS_BUSY the same day)', afterRestart.status === 429 && afterRestart.json.error === 'SMS_BUSY', afterRestart);
  await S2.stop();

  // dev mode (no Fast2SMS key): not counted
  const V = await start(18975, path.join(root, 'smsdev'), { SMS_DAILY_CAP: '1' }); servers.push(V);
  const dev = []; for (let i = 0; i < 3; i++) dev.push(await call(V, 'POST', '/api/auth/otp/send', J, { mobile: mob() }));
  c('sms dev mode (no key) is not counted: 3 sends with SMS_DAILY_CAP=1 all 200', dev.every((r) => r.status === 200 && r.json.devCode), dev.map((r) => r.status));

  // ================================================================ 4. plan routes are charged
  const P = await start(18973, path.join(root, 'plan'), { DAILY_OTHER: '1' }); servers.push(P);
  const hp = await signIn(P, mob());
  const gp = await call(P, 'GET', '/api/plan', hp);
  const up = (await call(P, 'GET', '/api/me?usage=1', hp)).json.usage;
  c('plan: GET /api/plan that makes a plan is charged to the "other" allowance', gp.status === 200 && up.other === 1, [gp.status, up]);
  const rp = await call(P, 'POST', '/api/plan/refresh', hp, { profile: {} });
  c('plan: refresh after the 1 allowed use -> 429 DAILY_LIMIT', rp.status === 429 && rp.json.error === 'DAILY_LIMIT', rp);
  const P2 = await call(P, 'GET', '/api/plan', hp);
  c('plan: a stored plan is read without a charge (200) or a new one is refused with DAILY_LIMIT, never a crash', P2.status === 200 || (P2.status === 429 && P2.json.error === 'DAILY_LIMIT'), P2);
  await P.stop();

  // ================================================================ 5. model routing defaults (module level, with fake keys)
  process.env.GROQ_API_KEY = 'gsk_test_key_123456'; process.env.OPENROUTER_API_KEY = 'or_test_key_123456';
  for (const k of ['AI_CHAT_PROVIDERS', 'AI_EXPLAIN_PROVIDERS', 'AI_GENERATE_PROVIDERS', 'AI_PLAN_PROVIDERS', 'AI_ANALYZE_PROVIDERS', 'AI_ASSESS_PROVIDERS', 'AI_STT_PROVIDERS', 'AI_PROVIDER_GROQ_MODEL', 'AI_PROVIDER_GROQ_STT_MODEL']) delete process.env[k];
  const cfg = await import(new URL('../server/ai/config.js', import.meta.url));
  const first = (t) => { const s = cfg.slotsFor(t, 'chat'); return `${s[0]?.name}:${s[0]?.model}|${s[1]?.name}`; };
  c('routing: explain, generate, plan -> groq gpt-oss-20b then openrouter', ['explain', 'generate', 'plan'].every((t) => first(t) === 'groq:openai/gpt-oss-20b|openrouter'), ['explain', 'generate', 'plan'].map(first));
  c('routing: chat, analyze, assess, missions stay on gpt-oss-120b', ['chat', 'analyze', 'assess', 'missions'].every((t) => first(t) === 'groq:openai/gpt-oss-120b|openrouter'), ['chat', 'analyze', 'assess', 'missions'].map(first));
  process.env.AI_EXPLAIN_PROVIDERS = 'groq,openrouter';
  c('routing: AI_EXPLAIN_PROVIDERS still overrides', first('explain') === 'groq:openai/gpt-oss-120b|openrouter', first('explain'));
  delete process.env.AI_EXPLAIN_PROVIDERS; process.env.AI_CHAT_PROVIDERS = 'openrouter';
  c('routing: AI_CHAT_PROVIDERS still applies to every job', first('plan') === 'openrouter:google/gemma-4-31b-it:free|undefined', first('plan'));
  delete process.env.AI_CHAT_PROVIDERS;
  c('routing: speech-to-text model is unchanged (whisper-large-v3)', cfg.slotsFor('stt', 'stt')[0]?.model === 'whisper-large-v3', cfg.slotsFor('stt', 'stt'));
} catch (e) {
  bad++; console.log('FAIL exception', e?.stack || e);
} finally {
  await done();
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* temp folder */ }
}
console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);

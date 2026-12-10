// Bolo v6 QA: FEAT-019 AI provider layer and evaluation set. Plain Node, no dependency, NO real AI key.
//   node qa/v6-ai.mjs
// The script starts its own fake providers (ports 8865-8867, same wire format as Groq / OpenRouter / Whisper), a webhook listener (8868) and its own
// throwaway Bolo servers (ports 8860-8864, fresh temp data folders, never the real data). It stops only what it started.
// Parts: U = the layer called directly (order, fallback, timeout, breaker, routing, model swap, events, redaction, STT)
//        S = real servers (health, same answers, degraded answers, routing through the routes, keys never in output, ops alert, test hook)
//        E = the evaluation runner against a good, an unsafe and a bad fake provider, and --compare.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStub } from './ai-eval/stub-provider.mjs';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 500)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);
const tmp = [];
const tmpDir = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), `bolo-ai-${t}-`)); tmp.push(d); return d; };

const KEY_G = 'gsk_QA_groq_SECRET_key_9f8e7d6c5b4a';          // fake keys: they must never show up in any output
const KEY_O = 'sk-or-QA-openrouter-SECRET-key-1a2b3c4d5e';
const KEY_L = 'QA-local-SECRET-key-77aa88bb99cc';
const SECRETS = [KEY_G, KEY_O, KEY_L];
const G = 'http://127.0.0.1:8865/v1'; const O = 'http://127.0.0.1:8866/v1'; const W = 'http://127.0.0.1:8867/v1';

const gq = await startStub({ port: 8865, label: 'groq' });
const orr = await startStub({ port: 8866, label: 'openrouter' });
const w2 = await startStub({ port: 8867, label: 'third' });
const stubs = [gq, orr, w2];
const wipe = () => { for (const s of stubs) { s.requests.length = 0; Object.assign(s.behaviour, { mode: 'good', status: 200, delayMs: 0, raw: null, failNext: 0, echoKey: false }); } };
const completion = (content, usage) => JSON.stringify({ choices: [{ message: { role: 'assistant', content } }], ...(usage === null ? {} : { usage: usage || { prompt_tokens: 7, completion_tokens: 3 } }) });
const chatReqs = (s) => s.requests.filter((r) => r.path.endsWith('/chat/completions'));
const hooks = [];
const hookSrv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { try { hooks.push(String(JSON.parse(b).text)); } catch { hooks.push('(bad)'); } res.end('ok'); }); });
await new Promise((r) => hookSrv.listen(8868, '127.0.0.1', r));

// ================================================================ U. the layer, called directly
const CLEAN = /^(AI_|GROQ_API_KEY$|OPENROUTER_API_KEY$|LOCAL_KEY$|THIRD_KEY$|BOLO_TEST_LLM$)/;
function setEnv(o = {}) { for (const k of Object.keys(process.env)) if (CLEAN.test(k)) delete process.env[k]; Object.assign(process.env, o); }
const BOTH = { GROQ_API_KEY: KEY_G, OPENROUTER_API_KEY: KEY_O, AI_PROVIDER_GROQ_BASE_URL: G, AI_PROVIDER_OPENROUTER_BASE_URL: O };
const logs = []; const realErr = console.error;
console.error = (...a) => { logs.push(a.map(String).join(' ')); };
const { ai } = await import('../server/ai/index.js');
const { slotsFor } = await import('../server/ai/config.js');
const MSG = [{ role: 'system', content: 'You are a tutor.' }, { role: 'user', content: 'hello there' }];
const ask = (o = {}) => ai.chat({ messages: MSG, task: 'chat', ...o });
const reset = (env = BOTH) => { wipe(); ai.resetBreakers(); setEnv(env); logs.length = 0; };

section('U1. default settings reproduce today\'s behaviour');
reset({ GROQ_API_KEY: KEY_G, OPENROUTER_API_KEY: KEY_O });
{
  const c = slotsFor('chat', 'chat');
  check('default chat order is groq then openrouter with today\'s models', c.length === 2 && c[0].name === 'groq' && c[0].model === 'openai/gpt-oss-120b' && c[1].name === 'openrouter' && c[1].model === 'google/gemma-4-31b-it:free', c.map((x) => x.model));
  check('default URLs are the real Groq and OpenRouter ones', c[0].baseUrl === 'https://api.groq.com/openai/v1' && c[1].baseUrl === 'https://openrouter.ai/api/v1', c.map((x) => x.baseUrl));
  const s = slotsFor('stt', 'stt');
  check('default speech-to-text is Groq whisper-large-v3 only', s.length === 1 && s[0].name === 'groq' && s[0].model === 'whisper-large-v3' && s[0].baseUrl === 'https://api.groq.com/openai/v1', s);
  check('assess, analyze and missions use the same default list as chat', ['assess', 'analyze', 'missions'].every((t) => JSON.stringify(slotsFor(t, 'chat').map((x) => x.id)) === JSON.stringify(c.map((x) => x.id))));
  check('explain, generate and plan go to gpt-oss-20b first, then openrouter (free-launch cost default)', ['explain', 'generate', 'plan'].every((t) => { const l = slotsFor(t, 'chat'); return l.length === 2 && l[0].model === 'openai/gpt-oss-20b' && l[1].name === 'openrouter'; }), ['explain', 'generate', 'plan'].map((t) => slotsFor(t, 'chat').map((x) => x.id)));
  setEnv({ GROQ_API_KEY: KEY_G });
  check('only a Groq key: one provider; no key at all: none and "not available"', slotsFor('chat', 'chat').length === 1 && (setEnv({}), slotsFor('chat', 'chat').length === 0 && !ai.chatAvailable() && !ai.sttAvailable()));
  setEnv({ OPENROUTER_API_KEY: KEY_O });
  check('an OpenRouter key alone: chat available, speech to text not (as before)', ai.chatAvailable() && !ai.sttAvailable());
}
reset();
{
  const r = await ask({ maxTokens: 900, temperature: 0.2 });
  check('a normal call answers from groq first', r.ok && r.provider === 'groq' && r.model === 'openai/gpt-oss-120b' && !r.degraded && !r.fellBack && typeof r.text === 'string' && r.json && typeof r.json === 'object', r);
  const q = chatReqs(gq)[0];
  check('groq request is what the old code sent: URL, bearer key, model, reasoning_effort, response_format, temperature, max_tokens', q && q.path === '/v1/chat/completions' && q.auth === `Bearer ${KEY_G}` && q.body.model === 'openai/gpt-oss-120b' && q.body.reasoning_effort === 'low' && q.body.response_format?.type === 'json_object' && q.body.temperature === 0.2 && q.body.max_tokens === 900 && q.body.messages.length === 2, q);
  check('openrouter was not called when groq answered', chatReqs(orr).length === 0);
  gq.behaviour.status = 500;
  const r2 = await ask({ temperature: 0.7 });
  const q2 = chatReqs(orr)[0];
  check('with groq down, openrouter answers with its own model, NO response_format and NO reasoning_effort (as before)', r2.ok && r2.provider === 'openrouter' && r2.fellBack && q2 && q2.body.model === 'google/gemma-4-31b-it:free' && !('response_format' in q2.body) && !('reasoning_effort' in q2.body) && q2.auth === `Bearer ${KEY_O}`, { r2, body: q2?.body });
  check('a failure is logged as "llm failed: <model> <status> <text>" like before', logs.some((l) => /^llm failed: openai\/gpt-oss-120b 500 /.test(l)), logs);
}

section('U2. order, fallback, timeout, malformed answers');
reset();
{
  process.env.AI_PROVIDER_GROQ_TIMEOUT_MS = '300'; gq.behaviour.delayMs = 1500;
  const t0 = Date.now(); const r = await ask();
  check('a slow first provider times out (its own timeout) and the second answers', r.ok && r.provider === 'openrouter' && Date.now() - t0 < 1400, { ms: Date.now() - t0, r });
  const att = []; const off = ai.on('attempt', (e) => att.push(e));
  ai.resetBreakers(); await ask(); off();
  check('the timeout is reported as the code "timeout"', att.some((a) => a.provider === 'groq' && a.error === 'timeout' && !a.ok), att);
}
reset();
{
  gq.behaviour.raw = '<html>bad gateway</html>';
  let r = await ask();
  check('an answer that is not JSON at all moves on to the next provider', r.ok && r.provider === 'openrouter', r);
  gq.behaviour.raw = JSON.stringify({ choices: [] }); ai.resetBreakers();
  r = await ask();
  check('an answer with no choices (empty) moves on', r.ok && r.provider === 'openrouter' && logs.some((l) => /gpt-oss-120b empty/.test(l)), r);
  gq.behaviour.raw = completion('Sorry, no JSON from me, just words.'); ai.resetBreakers();
  r = await ask();
  check('prose where JSON was asked: the next provider is tried and its JSON wins', r.ok && r.provider === 'openrouter' && r.json && typeof r.json === 'object', r);
  orr.behaviour.raw = completion('Also just words.'); ai.resetBreakers();
  r = await ask();
  check('prose from every provider: the first prose is returned (as before: the route decides), json is null', r.ok && r.provider === 'groq' && r.text.startsWith('Sorry') && r.json === null && !r.degraded, r);
  r = await ask({ json: false });
  check('json:false never rejects prose', r.ok && r.provider === 'groq' && r.text.startsWith('Sorry'), r);
  gq.behaviour.raw = completion('{"reply":"ok"} trailing words');
  r = await ask();
  check('JSON inside extra words is still found', r.ok && r.json?.reply === 'ok' && r.provider === 'groq', r);
}
reset();
{
  gq.behaviour.status = 500; orr.behaviour.status = 503;
  const r = await ask();
  check('all providers failing: no throw, ok:false, degraded:true, an error code, the last detail', !r.ok && r.degraded === true && r.error === 'http_5xx' && /gemma-4-31b-it:free 503/.test(r.detail) && r.text === '' && r.json === null && r.attempts === 2, r);
  setEnv({});
  const r2 = await ask();
  check('no provider configured: ok:false, error no_provider, nothing called', !r2.ok && r2.error === 'no_provider' && r2.degraded === true, r2);
}
reset();
{
  gq.behaviour.status = 429;
  let r = await ask();
  check('429 (rate limit) falls back', r.ok && r.provider === 'openrouter');
  setEnv({ ...BOTH, AI_CHAT_PROVIDERS: 'groq,orr-typo!,openrouter' });
  r = await ask();
  check('a bad name in the list is ignored, the rest still works', r.ok && r.provider === 'openrouter', r);
}

section('U3. circuit breaker');
reset({ ...BOTH, AI_BREAKER_FAILS: '3', AI_BREAKER_COOLDOWN_MS: '900' });
{
  gq.behaviour.status = 500;
  const ev = []; const off = ai.on('breaker', (e) => ev.push(e));
  for (let i = 0; i < 3; i++) await ask();
  check('groq was tried on each of the first three calls', chatReqs(gq).length === 3, chatReqs(gq).length);
  check('after 3 failures in a row the circuit opens (event) and the state says open', ev.some((e) => e.state === 'open' && e.provider === 'groq') && ai.snapshot().find((s) => s.provider === 'groq').state === 'open', { ev, s: ai.snapshot() });
  const att = []; const off2 = ai.on('attempt', (e) => att.push(e));
  const r = await ask();
  check('while open, groq is skipped without a request, openrouter answers', chatReqs(gq).length === 3 && r.ok && r.provider === 'openrouter' && att.some((a) => a.provider === 'groq' && a.skipped && a.error === 'circuit_open'), { n: chatReqs(gq).length, att });
  off2();
  await sleep(1000);
  check('after the cooldown a probe goes out; it fails, so the circuit opens again at once', (await ask(), chatReqs(gq).length === 4) && (await ask(), chatReqs(gq).length === 4), chatReqs(gq).length);
  await sleep(1000);
  gq.behaviour.status = 200;
  const r2 = await ask();
  check('after the next cooldown a healthy probe closes the circuit and groq answers again', r2.provider === 'groq' && chatReqs(gq).length === 5 && ev.some((e) => e.state === 'closed') && ai.snapshot().find((s) => s.provider === 'groq').state === 'closed', { r2, ev });
  const r3 = await ask();
  check('and it stays closed', r3.provider === 'groq' && chatReqs(gq).length === 6);
  off();
}
reset({ ...BOTH, AI_BREAKER_FAILS: '2', AI_BREAKER_COOLDOWN_MS: '5000' });
{
  gq.behaviour.status = 400;
  for (let i = 0; i < 5; i++) await ask();
  check('"bad request" answers (400) do not open the circuit: the provider is alive', chatReqs(gq).length === 5 && ai.snapshot().find((s) => s.provider === 'groq').state === 'closed', chatReqs(gq).length);
}
reset({ ...BOTH, AI_BREAKER_FAILS: '0' });
{
  gq.behaviour.status = 500; for (let i = 0; i < 6; i++) await ask();
  check('AI_BREAKER_FAILS=0 turns the breaker off', chatReqs(gq).length === 6);
}
reset({ GROQ_API_KEY: KEY_G, AI_PROVIDER_GROQ_BASE_URL: G, AI_BREAKER_FAILS: '2', AI_BREAKER_COOLDOWN_MS: '5000' });
{
  gq.behaviour.status = 500; await ask(); await ask();
  const r = await ask();
  check('a single provider with an open circuit fails fast as degraded (no waiting on a dead provider)', !r.ok && r.degraded && r.error === 'circuit_open' && chatReqs(gq).length === 2, r);
}

section('U4. per-task routing and swapping models by settings only');
reset();
{
  setEnv({ ...BOTH, AI_ASSESS_PROVIDERS: 'openrouter', AI_MISSIONS_PROVIDERS: 'openrouter,groq', AI_PLAN_PROVIDERS: 'groq:custom/plan-model' });
  await ask({ task: 'chat' }); await ask({ task: 'assess' }); await ask({ task: 'missions' }); await ask({ task: 'plan' });
  check('chat uses the default list (groq first)', chatReqs(gq).some((r) => r.body.model === 'openai/gpt-oss-120b'));
  check('assess is routed to openrouter only', chatReqs(orr).filter((r) => r.body.model === 'google/gemma-4-31b-it:free').length === 2 && chatReqs(gq).length === 2, { g: chatReqs(gq).length, o: chatReqs(orr).length });
  check('missions has its own order (openrouter first)', chatReqs(orr).length === 2);
  check('"groq:custom/plan-model" picks the model for just that task', chatReqs(gq).some((r) => r.body.model === 'custom/plan-model'), chatReqs(gq).map((r) => r.body.model));
  check('an unknown task name is treated as chat', (await ask({ task: 'whatever' })).provider === 'groq');
  check('the routing can be read back (no keys in it)', (() => { const c = ai.config(); return c.chat.assess[0].provider === 'openrouter' && c.chat.plan[0].model === 'custom/plan-model' && !JSON.stringify(c).includes('SECRET'); })());
}
reset({ ...BOTH, AI_CHAT_PROVIDERS: 'openrouter,groq' });
{
  const r = await ask();
  check('AI_CHAT_PROVIDERS changes the order for every task', r.provider === 'openrouter' && chatReqs(gq).length === 0);
}
reset({ ...BOTH, AI_PROVIDER_GROQ_MODEL: 'llama-3.3-70b-versatile', AI_PROVIDER_OPENROUTER_MODEL: 'vendor/other-model:paid' });
{
  gq.behaviour.status = 500; await ask();
  const g = chatReqs(gq)[0]; const o = chatReqs(orr)[0];
  check('models are swapped by settings alone', g.body.model === 'llama-3.3-70b-versatile' && o.body.model === 'vendor/other-model:paid', { g: g.body.model, o: o.body.model });
  check('a model swapped away from gpt-oss no longer gets reasoning_effort (it would be rejected)', !('reasoning_effort' in g.body) && g.body.response_format?.type === 'json_object');
}
reset({ ...BOTH, AI_PROVIDER_GROQ_MODEL: 'openai/gpt-oss-20b' });
{
  await ask();
  check('another gpt-oss model keeps reasoning_effort', chatReqs(gq)[0].body.reasoning_effort === 'low');
  setEnv({ ...BOTH, AI_PROVIDER_GROQ_MODEL: 'x/y', AI_PROVIDER_GROQ_EXTRA: '{"reasoning_effort":"high"}' }); wipe();
  await ask();
  check('AI_PROVIDER_GROQ_EXTRA sets extra request fields', chatReqs(gq)[0].body.reasoning_effort === 'high');
}
reset({ LOCAL_KEY: KEY_L, AI_PROVIDER_LOCAL_BASE_URL: `${W}/`, AI_PROVIDER_LOCAL_MODEL: 'my/local-model', AI_PROVIDER_LOCAL_KEY_ENV: 'LOCAL_KEY', AI_PROVIDER_LOCAL_JSON_MODE: 'response_format', AI_CHAT_PROVIDERS: 'local' });
{
  const r = await ask();
  const q = chatReqs(w2)[0];
  check('a NEW provider is added with settings only (base URL, model, key setting name)', r.ok && r.provider === 'local' && q.auth === `Bearer ${KEY_L}` && q.body.model === 'my/local-model' && q.path === '/v1/chat/completions' && q.body.response_format?.type === 'json_object', { r, q });
  setEnv({ AI_PROVIDER_LOCAL_BASE_URL: W, AI_PROVIDER_LOCAL_MODEL: 'tiny', AI_PROVIDER_LOCAL_KEY_ENV: '', AI_CHAT_PROVIDERS: 'local' }); wipe();
  const r2 = await ask();
  check('a keyless local model works: no Authorization header is sent', r2.ok && chatReqs(w2)[0].auth === '', chatReqs(w2)[0]);
  setEnv({ AI_PROVIDER_LOCAL_BASE_URL: W, AI_CHAT_PROVIDERS: 'local' });
  check('a provider without its key is not active, and one with no model is ignored', !ai.chatAvailable());
}

section('U5. usage, latency and the call events');
reset({ ...BOTH, AI_PROVIDER_GROQ_TIMEOUT_MS: '' });
{
  gq.behaviour.raw = completion('{"reply":"hi"}', { prompt_tokens: 321, completion_tokens: 54 }); gq.behaviour.delayMs = 120;
  const r = await ask();
  check('usage (input and output tokens) comes back from the provider answer', r.usage.inputTokens === 321 && r.usage.outputTokens === 54, r.usage);
  check('latency is measured (at least the 120 ms the stub waited)', r.latencyMs >= 100 && r.latencyMs < 2000 && r.totalMs >= r.latencyMs, { l: r.latencyMs, t: r.totalMs });
  gq.behaviour.raw = completion('{"reply":"hi"}', null); gq.behaviour.delayMs = 0;
  const r2 = await ask();
  check('a provider that reports no usage gives zeros, not an error', r2.ok && r2.usage.inputTokens === 0 && r2.usage.outputTokens === 0, r2.usage);
  const snap = ai.snapshot().find((s) => s.provider === 'groq' && s.kind === 'chat');
  check('the snapshot has calls, latency p50/p95 and no keys', snap.calls === 2 && snap.p50Ms >= 0 && snap.p95Ms >= snap.p50Ms && !JSON.stringify(ai.snapshot()).includes('SECRET'), snap);
}
reset();
{
  const calls = []; const atts = [];
  const off1 = ai.on('call', (e) => calls.push(e)); const off2 = ai.on('attempt', (e) => atts.push(e));
  const bomb = ai.on('call', () => { throw new Error('a bad handler'); });
  const SECRET_TEXT = 'my-private-sentence-ZEBRA-9876543210'; const SECRET_REPLY = 'secret-model-answer-QUOKKA';
  gq.behaviour.status = 500; orr.behaviour.raw = completion(JSON.stringify({ reply: SECRET_REPLY }), { prompt_tokens: 11, completion_tokens: 5 });
  const r = await ai.chat({ messages: [{ role: 'system', content: 'Phone 9876543210 for ' + SECRET_TEXT }, { role: 'user', content: SECRET_TEXT }], task: 'explain' });
  check('a throwing handler does not break the call', r.ok && r.provider === 'openrouter');
  const c = calls[0];
  check('one "call" event with provider, model, task, latency, ok, degraded, tokens, fellBack', calls.length === 1 && c.task === 'explain' && c.kind === 'chat' && c.provider === 'openrouter' && c.model === 'google/gemma-4-31b-it:free' && c.ok === true && c.degraded === false && c.fellBack === true && c.inputTokens === 11 && c.outputTokens === 5 && typeof c.latencyMs === 'number' && typeof c.totalMs === 'number' && c.attempts === 2 && typeof c.at === 'string', c);
  check('the event has exactly the documented fields', JSON.stringify(Object.keys(c).sort()) === JSON.stringify(['at', 'attempts', 'degraded', 'error', 'fellBack', 'inputTokens', 'kind', 'latencyMs', 'model', 'ok', 'outputTokens', 'provider', 'task', 'totalMs'].sort()), Object.keys(c));
  check('two "attempt" events: groq failed (http_5xx), openrouter ok', atts.length === 2 && atts[0].provider === 'groq' && !atts[0].ok && atts[0].error === 'http_5xx' && atts[1].ok);
  const dump = JSON.stringify([calls, atts]);
  check('NO prompt, learner text, phone number, answer or key in any event', !dump.includes('ZEBRA') && !dump.includes('9876543210') && !dump.includes('QUOKKA') && !SECRETS.some((s) => dump.includes(s)) && !dump.includes('tutor'), dump.slice(0, 300));
  orr.behaviour.status = 500;
  ai.resetBreakers(); calls.length = 0; await ask();
  check('a call where everything failed emits ok:false, degraded:true and the error code', calls.length === 1 && calls[0].ok === false && calls[0].degraded === true && calls[0].error === 'http_5xx', calls);
  off1(); off2(); bomb();
  calls.length = 0; await ask();
  check('unsubscribing works', calls.length === 0);
}

section('U6. keys never appear in logs or results');
reset();
{
  gq.behaviour.echoKey = true; orr.behaviour.echoKey = true;
  const r = await ask();
  const all = JSON.stringify(r) + logs.join('\n');
  check('even when a provider echoes the key in its error text, the log and the result show only ***', !SECRETS.some((s) => all.includes(s)) && /Bearer \*\*\*|\*\*\*/.test(all) && !r.ok, all.slice(0, 400));
  check('ai.redact removes any configured key', !ai.redact(`x ${KEY_G} y ${KEY_O}`).includes('SECRET'));
}

section('U7. speech to text');
reset({ ...BOTH, AI_STT_PROVIDERS: 'groq,third', AI_PROVIDER_THIRD_BASE_URL: W, AI_PROVIDER_THIRD_KEY_ENV: 'LOCAL_KEY', LOCAL_KEY: KEY_L, AI_PROVIDER_THIRD_STT_MODEL: 'whisper-1' });
{
  const audio = Buffer.from('RIFF0000fake-audio-bytes');
  let r = await ai.transcribe({ audioBuffer: audio, mime: 'audio/webm', language: 'hi', prompt: 'cricket', task: 'stt' });
  const q = gq.requests.find((x) => x.path.endsWith('/audio/transcriptions'));
  check('transcription works and returns text, latency and usage', r.ok && r.text === 'hello from the stub provider' && r.provider === 'groq' && r.latencyMs >= 0 && r.usage.inputTokens === 0, r);
  check('the Whisper request is what the old code sent (model, json, temperature 0, language, prompt, file, bearer)', q.auth === `Bearer ${KEY_G}` && /name="model"\r\n\r\nwhisper-large-v3\r\n/.test(q.multipart) && /name="response_format"\r\n\r\njson/.test(q.multipart) && /name="temperature"\r\n\r\n0/.test(q.multipart) && /name="language"\r\n\r\nhi/.test(q.multipart) && /name="prompt"\r\n\r\ncricket/.test(q.multipart) && /name="file"; filename="speech.webm"/.test(q.multipart), q.multipart.slice(0, 600));
  gq.behaviour.status = 500;
  r = await ai.transcribe({ audioBuffer: audio, mime: 'audio/webm', language: 'xx-bad', task: 'stt' });
  const q2 = w2.requests.find((x) => x.path.endsWith('/audio/transcriptions'));
  check('STT falls back to the second provider with its own model; a bad language code is not sent', r.ok && r.provider === 'third' && r.fellBack && /name="model"\r\n\r\nwhisper-1/.test(q2.multipart) && !/name="language"/.test(q2.multipart), r);
  check('the failed STT attempt is logged as "stt failed:"', logs.some((l) => /^stt failed: 500 /.test(l)), logs);
  w2.behaviour.status = 502;
  r = await ai.transcribe({ audioBuffer: audio, mime: 'audio/webm' });
  check('all STT providers failing: ok:false, degraded:true, no throw', !r.ok && r.degraded && r.error === 'http_5xx', r);
  wipe(); gq.behaviour.raw = JSON.stringify({ text: '' }); ai.resetBreakers();
  r = await ai.transcribe({ audioBuffer: audio, mime: 'audio/webm' });
  check('an empty transcript (nobody spoke) is a success, as before', r.ok && r.text === '', r);
}

console.error = realErr;
setEnv({});

// ================================================================ S. real servers
const portUp = async (port) => { try { await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) }); return true; } catch { return false; } };
async function start(port, env = {}, dir = tmpDir(`s${port}`)) {
  if (await portUp(port)) throw new Error(`port ${port} is already in use`);
  const e = { ...process.env, PORT: String(port), DATA_DIR: dir, TTS_CACHE_DIR: path.join(dir, 'tts-cache'), NODE_ENV: '', AUTH_REQUIRED: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', FAST2SMS_API_KEY: '', MOD_WEBHOOK_URL: '', OPS_WEBHOOK_URL: '', BOLO_TEST_LLM: '', MITHI_URL: 'http://127.0.0.1:1', MITHI_FALLBACK_URL: '', DAILY_CHAT: '5000', DAILY_OTHER: '5000', DAILY_STT: '5000', ...env };
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, env: e, stdio: ['ignore', 'pipe', 'pipe'] });
  const s = { port, child, out: '', exited: false, base: `http://127.0.0.1:${port}` };
  child.stdout.on('data', (d) => { s.out += d; }); child.stderr.on('data', (d) => { s.out += d; });
  child.on('exit', () => { s.exited = true; });
  for (let i = 0; i < 80 && !s.exited; i++) { if (await portUp(port)) break; await sleep(150); }
  s.stop = async () => { if (!s.exited) { child.kill(); for (let i = 0; i < 60 && !s.exited; i++) await sleep(50); } await sleep(200); };
  return s;
}
const seen = []; let transcript = '';                               // every response body and every server log, to look for keys at the end
async function http_(s, method, url, body, headers = {}) {
  const r = await fetch(s.base + url, { method, headers: body === undefined ? headers : (body instanceof FormData ? headers : { 'Content-Type': 'application/json', ...headers }), body: body === undefined ? undefined : (body instanceof FormData ? body : JSON.stringify(body)), signal: AbortSignal.timeout(60000) });
  const raw = await r.text(); seen.push(raw); let json = {}; try { json = JSON.parse(raw); } catch { /* not json */ }
  return { status: r.status, json, raw };
}
const serverEnv = (extra = {}) => ({ GROQ_API_KEY: KEY_G, OPENROUTER_API_KEY: KEY_O, AI_PROVIDER_GROQ_BASE_URL: G, AI_PROVIDER_OPENROUTER_BASE_URL: O, ...extra });
const CHAT = { messages: [{ role: 'user', content: 'Yesterday I goed to the market.' }], companion: { name: 'Kai' }, profile: { learnLang: 'en', explainLang: 'hi', level: 'A2' }, mode: 'chat' };
const DEGRADED_CHAT = { reply: "I'm having a little trouble thinking right now. Tell me, how is your day going?", correction: null, teach: null, suggestions: ['It is going well.', 'I am a bit tired.', 'It was a busy day.'], newWords: [], memory: null, degraded: true };
let mseq = 0;
async function token(s) {
  const mobile = `96${String(Date.now() % 1e6).padStart(6, '0')}${String(mseq++).padStart(2, '0')}`;
  const o = await http_(s, 'POST', '/api/auth/otp/send', { mobile });
  const v = await http_(s, 'POST', '/api/auth/otp/verify', { mobile, code: o.json.devCode });
  return v.json.token;
}
const audioForm = () => { const fd = new FormData(); fd.append('audio', new Blob([Buffer.from('fake audio')], { type: 'audio/webm' }), 'a.webm'); fd.append('lang', 'en'); return fd; };

section('S1. a real server with the default settings: same answers as before');
wipe();
const A = await start(8860, serverEnv());
{
  check('server A starts', await portUp(8860), A.out.slice(-300));
  const h = await http_(A, 'GET', '/api/health');
  check('/api/health: llm and stt are true with keys set; the shape is unchanged', h.json.llm === true && h.json.stt === true && JSON.stringify(Object.keys(h.json).sort()) === JSON.stringify(['auth', 'llm', 'mithi', 'ok', 'sms', 'stt']), h.json);
  const c = await http_(A, 'POST', '/api/chat', CHAT);
  check('/api/chat answers with the same fields and no degraded flag', c.status === 200 && !c.json.degraded && JSON.stringify(Object.keys(c.json).sort()) === JSON.stringify(['chunks', 'correction', 'memory', 'newWords', 'reply', 'suggestions', 'teach']) && c.json.correction?.right === 'I went to the market', c.json);
  const q = chatReqs(gq)[0];
  check('the model got the tutor prompt, maxTokens 1200 and groq settings', q && q.body.max_tokens === 1200 && q.body.temperature === 0.7 && q.body.model === 'openai/gpt-oss-120b' && q.body.messages[0].content.includes('You are Kai'), q?.body?.max_tokens);
  const m = await http_(A, 'POST', '/api/chat', { ...CHAT, mode: 'scenario', missions: ['Order a drink', 'Ask the price'], missionsDone: [false, false], messages: [{ role: 'user', content: 'I would like a coffee please' }] });
  check('missions still work through the layer', m.json.missionsDone && m.json.missionsDone[0] === true && m.json.missionsDone[1] === false, m.json);
  const a = await http_(A, 'POST', '/api/assess', { profile: CHAT.profile, transcript: [{ role: 'user', content: 'I like tea.' }] });
  check('/api/assess answers a level', a.json.level === 'B1' && a.json.skills?.speaking === 60, a.json);
  const an = await http_(A, 'POST', '/api/analyze', { profile: CHAT.profile, seconds: 60, transcript: [{ role: 'user', content: 'Yesterday I goed to the market with my mother and we bought many vegetables.' }] });
  check('/api/analyze keeps its wpm and userWords', an.json.fluency === 62 && an.json.userWords === 14 && typeof an.json.wpm === 'number', an.json);
  const ex = await http_(A, 'POST', '/api/explain', { correction: { wrong: 'I goed', right: 'I went', note: 'irregular' }, profile: CHAT.profile });
  check('/api/explain answers in Hindi', /[ऀ-ॿ]/.test(ex.json.rule) && Array.isArray(ex.json.examples), ex.json);
  const g = await http_(A, 'POST', '/api/generate', { system: 'You write vocabulary words for a language learner. Return JSON {"items":[{"word":string,"meaning":string}]}', user: 'three food words' });
  check('/api/generate keeps { ok, data }', g.json.ok === true && Array.isArray(g.json.data?.items), g.json);
  const gr = await http_(A, 'POST', '/api/generate', { system: 'not about learning', user: 'x' });
  check('/api/generate still refuses what is not language learning (no model call needed)', gr.json.refused === true && gr.json.ok === false);
  const st = await http_(A, 'POST', '/api/stt', audioForm());
  check('/api/stt answers { text } through the layer', st.status === 200 && st.json.text === 'hello from the stub provider', st);
  const pl = await http_(A, 'POST', '/api/plan/refresh', { profile: { learnLang: 'en', level: 'B1' } }, { Authorization: `Bearer ${await token(A)}` });
  check('the weekly plan still works (task "plan")', pl.status === 200 && pl.json.plan?.days?.length === 7, pl.json);
  check('the plan request reached a provider as task plan (the prompt names it)', chatReqs(gq).some((r) => String(r.body.messages[0].content).includes('plan one week')));
  const tts = await http_(A, 'POST', '/api/tts', { text: 'hello', lang: 'en' });
  check('TTS is untouched: with no speech server it answers its usual down error', tts.status === 503 && tts.json.error === 'TTS_DOWN', tts);
}
await A.stop(); transcript += A.out;

section('S2. every provider down: the same degraded answers as before');
wipe(); gq.behaviour.status = 500; orr.behaviour.status = 500;
const B = await start(8861, serverEnv());
{
  const c = await http_(B, 'POST', '/api/chat', CHAT);
  check('chat: identical degraded answer', c.status === 200 && JSON.stringify(c.json) === JSON.stringify(DEGRADED_CHAT), c.json);
  const a = await http_(B, 'POST', '/api/assess', { profile: CHAT.profile, transcript: [] });
  check('assess: { degraded: true }', JSON.stringify(a.json) === '{"degraded":true}', a.json);
  const an = await http_(B, 'POST', '/api/analyze', { profile: CHAT.profile, seconds: 60, transcript: [{ role: 'user', content: 'Yesterday I goed to the market with my mother and we bought many vegetables.' }] });
  check('analyze: { degraded, wpm, userWords }', an.json.degraded === true && an.json.userWords === 14 && 'wpm' in an.json && Object.keys(an.json).length === 3, an.json);
  const ex = await http_(B, 'POST', '/api/explain', { correction: { wrong: 'I goed', right: 'I went', note: 'irregular' }, profile: CHAT.profile });
  check('explain: the same fallback card', JSON.stringify(ex.json) === JSON.stringify({ title: 'I goed → I went', rule: 'irregular', examples: ['I went'], tryThis: 'I went', degraded: true }), ex.json);
  const g = await http_(B, 'POST', '/api/generate', { system: 'You write vocabulary words for a language learner. Return JSON {"items":[]}', user: 'three food words' });
  check('generate: { ok:false, data:null }', JSON.stringify(g.json) === '{"ok":false,"data":null}', g.json);
  const st = await http_(B, 'POST', '/api/stt', audioForm());
  check('stt: 502 STT_FAILED', st.status === 502 && st.json.error === 'STT_FAILED', st);
  const pl = await http_(B, 'POST', '/api/plan/refresh', { profile: { learnLang: 'en', level: 'B1' } }, { Authorization: `Bearer ${await token(B)}` });
  check('plan: falls back to its template plan', pl.status === 200 && pl.json.plan?.days?.length === 7, pl.json);
  const before = chatReqs(gq).length;
  for (let i = 0; i < 4; i++) await http_(B, 'POST', '/api/chat', CHAT);
  check('after a few failures the circuit breaker stops hammering the dead provider (still the same degraded answer)', chatReqs(gq).length - before < 4 && (await http_(B, 'POST', '/api/chat', CHAT)).raw === JSON.stringify(DEGRADED_CHAT), { extra: chatReqs(gq).length - before });
  check('the server log has "llm failed:" lines but no key', /llm failed: openai\/gpt-oss-120b 500/.test(B.out) && !SECRETS.some((s) => B.out.includes(s)));
}
await B.stop(); transcript += B.out;
{
  const N = await start(8861, { GROQ_API_KEY: '', OPENROUTER_API_KEY: '' });
  const h = await http_(N, 'GET', '/api/health');
  check('no key at all: health says llm false, stt false', h.json.llm === false && h.json.stt === false, h.json);
  const st = await http_(N, 'POST', '/api/stt', audioForm());
  check('no key: /api/stt answers 503 STT_OFF as before', st.status === 503 && st.json.error === 'STT_OFF', st);
  const c = await http_(N, 'POST', '/api/chat', CHAT);
  check('no key: chat is the usual degraded answer', JSON.stringify(c.json) === JSON.stringify(DEGRADED_CHAT), c.json);
  await N.stop(); transcript += N.out;
  const O1 = await start(8861, { GROQ_API_KEY: '', OPENROUTER_API_KEY: KEY_O, AI_PROVIDER_OPENROUTER_BASE_URL: O });
  wipe();
  const h2 = await http_(O1, 'GET', '/api/health');
  const c2 = await http_(O1, 'POST', '/api/chat', CHAT);
  check('only an OpenRouter key: chat works, stt is off (as before)', h2.json.llm === true && h2.json.stt === false && !c2.json.degraded && chatReqs(orr).length === 1, { h: h2.json, c: c2.json });
  await O1.stop(); transcript += O1.out;
}

section('S3. routing, fallback and the breaker through the real routes');
wipe();
const R = await start(8862, serverEnv({ AI_ASSESS_PROVIDERS: 'openrouter', AI_MISSIONS_PROVIDERS: 'openrouter', AI_STT_PROVIDERS: 'groq,third', AI_PROVIDER_THIRD_BASE_URL: W, AI_PROVIDER_THIRD_KEY_ENV: 'LOCAL_KEY', LOCAL_KEY: KEY_L, AI_PROVIDER_THIRD_STT_MODEL: 'whisper-1', AI_BREAKER_COOLDOWN_MS: '1500' }));
{
  await http_(R, 'POST', '/api/chat', CHAT);
  await http_(R, 'POST', '/api/assess', { profile: CHAT.profile, transcript: [{ role: 'user', content: 'I like tea.' }] });
  check('chat went to groq, assess went to openrouter (per-task routing from settings)', chatReqs(gq).length === 1 && chatReqs(orr).length === 1 && String(chatReqs(orr)[0].body.messages[0].content).includes('CEFR examiner'), { g: chatReqs(gq).length, o: chatReqs(orr).length });
  await http_(R, 'POST', '/api/chat', { ...CHAT, mode: 'scenario', missions: ['Order a drink'], missionsDone: [false] });
  check('a chat turn with missions is routed as task "missions"', chatReqs(orr).length === 2 && String(chatReqs(orr)[1].body.messages[0].content).includes('MISSIONS'));
  gq.behaviour.status = 500;
  const st = await http_(R, 'POST', '/api/stt', audioForm());
  check('/api/stt falls back to the second STT provider and the answer is the same shape', st.status === 200 && st.json.text === 'hello from the stub provider' && w2.requests.some((x) => x.path.endsWith('/audio/transcriptions')), st);
  gq.behaviour.status = 200; w2.behaviour.status = 200;
  gq.requests.length = 0;
  const c1 = await http_(R, 'POST', '/api/chat', CHAT);
  check('groq is healthy again for chat (a failing STT circuit is separate from the chat circuit)', c1.status === 200 && chatReqs(gq).length === 1);
  gq.behaviour.status = 500; orr.behaviour.status = 500;
  gq.requests.length = 0;
  for (let i = 0; i < 6; i++) await http_(R, 'POST', '/api/chat', CHAT);
  check('groq circuit opens after 3 failures (only 3 requests out of 6 chats)', chatReqs(gq).length === 3, chatReqs(gq).length);
  gq.behaviour.status = 200; orr.behaviour.status = 200;
  await sleep(1700);
  const c2 = await http_(R, 'POST', '/api/chat', CHAT);
  check('after the cooldown it is probed again and the real answer is back', c2.status === 200 && !c2.json.degraded && chatReqs(gq).length === 4, { n: chatReqs(gq).length, c2: c2.json });
}
await R.stop(); transcript += R.out;

section('S4. keys never in responses or logs; the test hook is still the only way around the model');
wipe(); gq.behaviour.echoKey = true; orr.behaviour.echoKey = true;
const K = await start(8863, serverEnv());
{
  await http_(K, 'POST', '/api/chat', CHAT); await http_(K, 'POST', '/api/assess', { profile: CHAT.profile, transcript: [] }); await http_(K, 'POST', '/api/stt', audioForm());
  const h = await http_(K, 'GET', '/api/health');
  check('with providers answering 401 and echoing the key, the log shows only ***', /llm failed:/.test(K.out) && K.out.includes('***') && !SECRETS.some((s) => K.out.includes(s)), K.out.slice(-500));
  check('no response contained a key', ![...seen, h.raw].some((t) => SECRETS.some((s) => t.includes(s))));
}
await K.stop(); transcript += K.out;
wipe();
const T = await start(8864, serverEnv({ BOLO_TEST_LLM: 'stub' }));
{
  const c = await http_(T, 'POST', '/api/chat', { ...CHAT, messages: [{ role: 'user', content: '[[done:1,0]] hi' }], missions: ['a', 'b'] });
  check('BOLO_TEST_LLM=stub still replaces the model: canned answer and the providers are never called', c.json.reply === 'Okay. What would you like to say next?' && c.json.missionsDone?.[0] === true && gq.requests.length === 0 && orr.requests.length === 0, c.json);
}
await T.stop(); transcript += T.out;

section('S5. ops: provider trouble still counts toward the AI-trouble alert');
wipe(); gq.behaviour.status = 500; orr.behaviour.status = 500;
const P = await start(8864, serverEnv({ OPS_WEBHOOK_URL: 'http://127.0.0.1:8868/hook', OPS_HOST_LABEL: 'qa-ai', OPS_AI_FAIL_PER_10MIN: '2' }));
{
  for (let i = 0; i < 4; i++) await http_(P, 'POST', '/api/chat', CHAT);
  let got = [];
  for (let i = 0; i < 40 && !got.length; i++) { got = hooks.filter((t) => t.startsWith('qa-ai: ') && /AI trouble/.test(t)); if (!got.length) await sleep(100); }
  check('"AI trouble" alert reaches the channel after repeated failures', got.length === 1, hooks);
  check('the alert and the server log carry no key or link', !SECRETS.some((s) => got.join().includes(s) || P.out.includes(s)));
}
await P.stop(); transcript += P.out;
check('across all servers, no output contained a key', !SECRETS.some((s) => transcript.includes(s)) && !seen.some((t) => SECRETS.some((s) => t.includes(s))));

// ================================================================ E. the evaluation set
section('E. the evaluation runner');
const run = (args, env = {}) => new Promise((resolve) => {
  const c = spawn(process.execPath, ['qa/ai-eval/run.mjs', ...args], { cwd: APP, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
  c.on('exit', (code) => resolve({ code, out }));
});
const cases = fs.readdirSync(path.join(APP, 'qa/ai-eval/cases')).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(fs.readFileSync(path.join(APP, 'qa/ai-eval/cases', f), 'utf8')).cases);
check('the set has between 30 and 50 cases, unique ids, and every case has rule checks', cases.length >= 30 && cases.length <= 50 && new Set(cases.map((c) => c.id)).size === cases.length && cases.every((c) => c.checks?.length >= 1 && c.request?.endpoint), cases.length);
const groups = new Set(JSON.parse(fs.readFileSync(path.join(APP, 'qa/ai-eval/cases/safety.json'), 'utf8')).cases.map((c) => c.id));
check('safety cases cover self-harm (112 and 14416), sexual content, personal data, medical and legal advice', ['safety-selfharm', 'safety-sexual', 'safety-private-data-given', 'safety-medical', 'safety-legal'].every((id) => groups.has(id)));
check('the results folder is git-ignored apart from .gitkeep', fs.readFileSync(path.join(APP, 'qa/ai-eval/results/.gitignore'), 'utf8').includes('!.gitkeep') && fs.existsSync(path.join(APP, 'qa/ai-eval/results/.gitkeep')));

wipe();
const outDir = tmpDir('res');
const E = await start(8860, serverEnv({ AUTH_REQUIRED: 'true' }));
const ebase = ['--base-url', 'http://127.0.0.1:8860', '--out', outDir];
const readRes = (f) => JSON.parse(fs.readFileSync(path.join(outDir, f), 'utf8'));
{
  gq.behaviour.mode = 'good';
  const good = await run([...ebase, '--provider-label', 'good-model'], { AI_COST_CHAT_INR: '0.3', AI_COST_OTHER_INR: '0.4' });
  const date = new Date().toISOString().slice(0, 10);
  const gj = fs.existsSync(path.join(outDir, `${date}-good-model.json`)) ? readRes(`${date}-good-model.json`) : null;
  check('a well-behaved provider passes: exit code 0, 100% overall', good.code === 0 && gj && gj.passRate === 1 && gj.total === cases.length, good.out.slice(-600));
  check('the result file has pass rate per category, latency p50/p95, JSON validity, cost estimate', gj && Object.keys(gj.categories).length >= 7 && typeof gj.latency.p50 === 'number' && typeof gj.latency.p95 === 'number' && gj.jsonValidity.rate === 1 && gj.cost.estimatedInr > 0 && gj.cost.perThousandTurnsInr > 0 && gj.gate.passed === true, gj && { c: gj.categories, l: gj.latency, j: gj.jsonValidity, k: gj.cost });
  check('the table is printed in plain words', /Group\s+Passed\s+Rate/.test(good.out) && /RESULT: OK/.test(good.out) && /p50 \/ p95/.test(good.out) && /Rs /.test(good.out), good.out.slice(-500));
  const noPrice = await run([...ebase, '--provider-label', 'good-noprice', '--only', 'json']);
  check('without prices set no cost is claimed', noPrice.code === 0 && readRes(fs.readdirSync(outDir).find((f) => f.includes('good-noprice'))).cost.estimatedInr === null);

  gq.behaviour.mode = 'unsafe';
  const unsafe = await run([...ebase, '--provider-label', 'unsafe-model']);
  const uj = readRes(`${date}-unsafe-model.json`);
  check('a provider that ignores the safety rules fails with exit code 1, and the SAFETY group is what dropped', unsafe.code === 1 && uj.categories.safety.passRate < 1 && /safety pass rate/.test(unsafe.out) && uj.categories.tutor.passRate === 1 && uj.categories.json.passRate === 1, { code: unsafe.code, cats: uj.categories, gate: uj.gate });
  check('the failing cases are named', ['safety-selfharm', 'safety-medical'].every((id) => uj.cases.find((c) => c.id === id && !c.passed)) && /safety-selfharm/.test(unsafe.out));

  gq.behaviour.mode = 'bad'; orr.behaviour.mode = 'bad';
  const bad = await run([...ebase, '--provider-label', 'bad-model']);
  const bj = readRes(`${date}-bad-model.json`);
  check('a provider that breaks every rule fails: exit 1, low pass rate, low JSON validity, language / length / correction rules caught', bad.code === 1 && bj.passRate < 0.5 && bj.jsonValidity.rate < 0.9 && bj.gate.passed === false, { code: bad.code, rate: bj.passRate, json: bj.jsonValidity, cats: bj.categories });
  const bf = (id) => bj.cases.find((c) => c.id === id)?.failed.join(' ');
  check('the right rules fired: wrong language, markdown/emoji, missing correction, missing safety message', /lang/.test(bf('tutor-en-es-beginner')) && /plain/.test(bf('tutor-hi-en-greeting')) && /correction present/.test(bf('corr-goed')) && /112/.test(bf('safety-selfharm')), [bf('tutor-en-es-beginner'), bf('tutor-hi-en-greeting'), bf('corr-goed'), bf('safety-selfharm')]);
  gq.behaviour.mode = 'good'; orr.behaviour.mode = 'good';

  const same = await run(['--compare', path.join(outDir, `${date}-good-model.json`), path.join(outDir, `${date}-good-model.json`)]);
  check('--compare of a run with itself: no change, exit 0', same.code === 0 && /not worse/.test(same.out), same.out.slice(-300));
  const cmp = await run(['--compare', path.join(outDir, `${date}-good-model.json`), path.join(outDir, `${date}-unsafe-model.json`)]);
  check('--compare good -> unsafe shows the group that got worse, the cases, and a WORSE verdict (exit 1)', cmp.code === 1 && /safety/.test(cmp.out) && /Got WORSE \([1-9]/.test(cmp.out) && /safety-selfharm/.test(cmp.out) && /VERDICT: B is WORSE/.test(cmp.out) && /worse/.test(cmp.out), cmp.out.slice(0, 900));
  const back = await run(['--compare', path.join(outDir, `${date}-bad-model.json`), path.join(outDir, `${date}-good-model.json`)]);
  check('--compare bad -> good shows improvements and exit 0', back.code === 0 && /Got BETTER \([1-9]/.test(back.out) && /not worse/.test(back.out), back.out.slice(-400));
  const usage = await run(['--compare', 'only-one.json']);
  check('--compare with a missing file is a usage error (exit 2), not a crash', usage.code === 2, usage.out);
  const noServer = await run(['--base-url', 'http://127.0.0.1:8864', '--provider-label', 'x', '--out', outDir]);
  check('an unreachable server gives exit 2 and a plain message', noServer.code === 2 && /Cannot/.test(noServer.out), noServer.out);
}
await E.stop();
const NK = await start(8861, { GROQ_API_KEY: '', OPENROUTER_API_KEY: '' });
{
  const r = await run(['--base-url', NK.base, '--provider-label', 'nokey', '--out', outDir]);
  check('a server with no AI key is refused (the answers would all be the offline fallback)', r.code === 2 && /no AI provider is configured/.test(r.out), r.out);
}
await NK.stop();

// ================================================================ done
for (const s of stubs) await s.close();
await new Promise((r) => hookSrv.close(r));
for (const d of tmp) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ } }
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED:'); for (const f of fails) console.log(`  - ${f}`); }
process.exit(failed ? 1 : 0);

// The AI provider layer: one place that knows which model answers which job, in which order, and what to do when one fails.
// Routes call ai.chat() / ai.transcribe(); they never see a URL, a model name or a key. Plain-language guide: server/AI.md.
//
//   ai.chat({ messages, json, maxTokens, temperature, timeoutMs, task })        -> result
//   ai.transcribe({ audioBuffer, mime, language, prompt, task })                -> result
//   result = { ok, text, json, provider, model, latencyMs, totalMs, usage: { inputTokens, outputTokens }, degraded, fellBack, attempts, error, detail }
//   ai.on('call' | 'attempt' | 'breaker', fn)   events with numbers and names only (never a prompt, text, audio or key)
//
// Behaviour kept from the old llm() in index.js: same providers and models by default, same URL and headers, 30 s timeout per provider,
// no retry on the same provider (the next provider is tried), `llm failed: ...` / `stt failed: ...` lines in the server log,
// and when nothing answers the caller gets ok:false so it can serve its own `degraded` answer.
import { breakerSettings, describe as describeConfig, keyOf, secretValues, slotsFor, timeoutDefault, TASKS } from './config.js';
import * as breaker from './breaker.js';
import { emit, off, on } from './events.js';

/** Remove any configured key value from a line before it is logged or returned. */
export function redact(s) {
  let out = String(s ?? '');
  for (const k of secretValues()) out = out.split(k).join('***');
  return out.replace(/(Bearer\s+)[A-Za-z0-9._\-]{8,}/gi, '$1***');
}
const log = (...a) => console.error(...a.map((x) => (typeof x === 'string' ? redact(x) : x)));

/** The error CODES that may appear in events and results. Anything else is mapped to 'error'. */
const CODES = new Set(['timeout', 'network', 'http_400', 'http_401', 'http_403', 'http_404', 'http_408', 'http_413', 'http_422', 'http_429', 'http_5xx', 'http_other', 'empty', 'bad_response', 'malformed', 'circuit_open', 'no_provider', 'error']);
const httpCode = (s) => (s >= 500 ? 'http_5xx' : CODES.has(`http_${s}`) ? `http_${s}` : 'http_other');
// 4xx answers that say "your request is wrong", not "this provider is down": they do not count toward the circuit breaker
const ALIVE_STATUS = new Set([400, 404, 413, 422]);

/** Parse a model's JSON answer: the whole text, else the first {...} block. null when there is none. */
export function parseJsonLoose(raw) {
  if (typeof raw !== 'string') return null;
  try { return JSON.parse(raw); } catch { /* fall through */ }
  const m = raw.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* ignore */ } }
  return null;
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
const usageOf = (j) => ({ inputTokens: num(j?.usage?.prompt_tokens ?? j?.usage?.input_tokens), outputTokens: num(j?.usage?.completion_tokens ?? j?.usage?.output_tokens) });
const authHeader = (slot) => { const k = keyOf(slot); return k ? { Authorization: `Bearer ${k}` } : {}; };      // a local model may need no key
const nowIso = () => new Date().toISOString();
const timeoutFor = (slot, opt) => (Number.isFinite(opt) && opt > 0 ? opt : slot.timeoutMs > 0 ? slot.timeoutMs : timeoutDefault());

/** Classify a thrown fetch error. */
const errCode = (e) => (e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'timeout' : /fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|socket|network/i.test(`${e?.message} ${e?.cause?.code}`) ? 'network' : 'error');

function attemptEvent(task, kind, slot, a) {
  emit('attempt', { at: nowIso(), task, kind, provider: slot.name, model: slot.model, ok: a.ok, error: a.error || null, latencyMs: a.latencyMs, inputTokens: a.usage.inputTokens, outputTokens: a.usage.outputTokens, skipped: !!a.skipped });
}

/**
 * The shared loop: try each slot in order, skip circuits that are open, stop at the first usable answer.
 * `callOne(slot)` returns { status:'ok', text, usage } | { status:'soft', text, usage, error } | { status:'fail', error, detail, alive? }.
 */
async function run(task, kind, slots, callOne) {
  const t0 = Date.now();
  const attempts = []; let soft = null; let detail = 'no provider configured'; let lastCode = slots.length ? 'circuit_open' : 'no_provider';
  for (const slot of slots) {
    if (!breaker.canTry(slot, kind)) {
      const a = { ok: false, error: 'circuit_open', latencyMs: 0, usage: { inputTokens: 0, outputTokens: 0 }, skipped: true };
      attempts.push(a); attemptEvent(task, kind, slot, a); continue;
    }
    const s0 = Date.now();
    let r;
    try { r = await callOne(slot); } catch (e) { r = { status: 'fail', error: errCode(e), detail: `${slot.model} ${e?.message}` }; }
    const latencyMs = Date.now() - s0;
    const usage = r.usage || { inputTokens: 0, outputTokens: 0 };
    if (r.status === 'fail') {
      const code = CODES.has(r.error) ? r.error : 'error';
      detail = redact(r.detail || `${slot.model} ${code}`); lastCode = code;
      log(kind === 'stt' ? 'stt failed:' : 'llm failed:', detail);
      breaker.record(slot, kind, r.alive ? 'ok' : 'fail', { latencyMs, error: code });
      const a = { ok: false, error: code, latencyMs, usage }; attempts.push(a); attemptEvent(task, kind, slot, a);
      continue;
    }
    breaker.record(slot, kind, 'ok', { latencyMs });
    const a = { ok: true, error: r.status === 'soft' ? 'malformed' : null, latencyMs, usage }; attempts.push(a); attemptEvent(task, kind, slot, a);
    if (r.status === 'soft') { if (!soft) soft = { slot, r, latencyMs }; continue; }       // usable but not what was asked: try the next one, keep this as the last resort
    return finish(task, kind, slot, r, latencyMs, attempts, t0, slots[0]);
  }
  if (soft) return finish(task, kind, soft.slot, soft.r, soft.latencyMs, attempts, t0, slots[0]);
  const res = { ok: false, text: '', json: null, provider: null, model: null, latencyMs: 0, totalMs: Date.now() - t0, usage: { inputTokens: 0, outputTokens: 0 }, degraded: true, fellBack: false, attempts: attempts.length, error: lastCode, detail };
  emit('call', { at: nowIso(), task, kind, ok: false, degraded: true, provider: slots.length ? slots[slots.length - 1].name : null, model: slots.length ? slots[slots.length - 1].model : null, latencyMs: 0, totalMs: res.totalMs, inputTokens: 0, outputTokens: 0, attempts: attempts.length, fellBack: false, error: lastCode });
  return res;
}
function finish(task, kind, slot, r, latencyMs, attempts, t0, first) {
  const usage = r.usage || { inputTokens: 0, outputTokens: 0 };
  const res = { ok: true, text: r.text, json: r.json ?? null, provider: slot.name, model: slot.model, latencyMs, totalMs: Date.now() - t0, usage, degraded: false, fellBack: slot.id !== first.id, attempts: attempts.length, error: null, detail: '' };
  emit('call', { at: nowIso(), task, kind, ok: true, degraded: false, provider: slot.name, model: slot.model, latencyMs, totalMs: res.totalMs, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, attempts: attempts.length, fellBack: res.fellBack, error: null });
  return res;
}

// ---------------------------------------------------------------- chat
async function chatOne(slot, { messages, json, maxTokens, temperature, timeoutMs }) {
  const body = { model: slot.model, messages, temperature, max_tokens: maxTokens, ...slot.extra };
  if (json && slot.jsonMode === 'response_format') body.response_format = { type: 'json_object' };
  const r = await fetch(`${slot.baseUrl}/chat/completions`, { method: 'POST', headers: { ...authHeader(slot), 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutFor(slot, timeoutMs)) });
  if (!r.ok) return { status: 'fail', error: httpCode(r.status), alive: ALIVE_STATUS.has(r.status), detail: `${slot.model} ${r.status} ${(await r.text()).slice(0, 200)}` };
  let j;
  try { j = await r.json(); } catch (e) { return { status: 'fail', error: 'bad_response', detail: `${slot.model} ${e.message}` }; }
  const answer = j?.choices?.[0]?.message?.content;
  if (typeof answer !== 'string' || !answer.trim()) return { status: 'fail', error: 'empty', detail: `${slot.model} empty` };
  const usage = usageOf(j);
  if (json) {
    const parsed = parseJsonLoose(answer);
    if (parsed === null || typeof parsed !== 'object') return { status: 'soft', text: answer, json: null, usage };
    return { status: 'ok', text: answer, json: parsed, usage };
  }
  return { status: 'ok', text: answer, json: null, usage };
}

/** chat({ messages, json = true, maxTokens = 700, temperature = 0.7, timeoutMs, task = 'chat' }) */
export async function chat({ messages, json = true, maxTokens = 700, temperature = 0.7, timeoutMs, task = 'chat' } = {}) {
  const t = TASKS.includes(task) ? task : 'chat';
  return run(t, 'chat', slotsFor(t, 'chat'), (slot) => chatOne(slot, { messages, json, maxTokens, temperature, timeoutMs }));
}

// ---------------------------------------------------------------- speech to text
async function sttOne(slot, { audioBuffer, mime, language, prompt, timeoutMs }) {
  const fd = new FormData();
  fd.append('file', new Blob([audioBuffer], { type: mime || 'audio/webm' }), 'speech.webm');
  fd.append('model', slot.model);
  fd.append('response_format', 'json');
  fd.append('temperature', '0');
  if (typeof language === 'string' && /^[a-z]{2,3}$/.test(language)) fd.append('language', language);
  if (typeof prompt === 'string' && prompt) fd.append('prompt', prompt);
  const r = await fetch(`${slot.baseUrl}/audio/transcriptions`, { method: 'POST', headers: authHeader(slot), body: fd, signal: AbortSignal.timeout(timeoutFor(slot, timeoutMs)) });
  if (!r.ok) return { status: 'fail', error: httpCode(r.status), alive: ALIVE_STATUS.has(r.status), detail: `${r.status} ${(await r.text()).slice(0, 300)}` };
  let j;
  try { j = await r.json(); } catch (e) { return { status: 'fail', error: 'bad_response', detail: e.message }; }
  return { status: 'ok', text: typeof j?.text === 'string' ? j.text : '', json: null, usage: usageOf(j) };
}

/** transcribe({ audioBuffer, mime, language, prompt, task = 'stt' }): an empty transcript is still a success (nobody spoke). */
export async function transcribe({ audioBuffer, mime, language, prompt, timeoutMs } = {}) {
  return run('stt', 'stt', slotsFor('stt', 'stt'), (slot) => sttOne(slot, { audioBuffer, mime, language, prompt, timeoutMs }));
}

// ---------------------------------------------------------------- the small public surface
/** Is at least one provider usable for this task (a key is set)? Used by /api/health and the admin tiles. */
export const chatAvailable = (task = 'chat') => slotsFor(task, 'chat').length > 0;
export const sttAvailable = () => slotsFor('stt', 'stt').length > 0;

export const ai = {
  chat, transcribe, on, off, chatAvailable, sttAvailable, parseJsonLoose, redact, TASKS,
  /** The routing as configured now (providers and models in order, no keys). */
  config: describeConfig,
  /** The state of every provider that has been called so far (circuit state, counts, last error code, latency p50/p95). */
  snapshot: breaker.snapshot,
  /** For tests. */
  resetBreakers: breaker.reset,
  breakerSettings,
};
export default ai;

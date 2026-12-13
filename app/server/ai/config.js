// What providers exist and which ones a task uses, read from the environment EVERY time (so a restart with new settings is all it takes,
// and tests can change them). Nothing here is hard-coded except the two built-in defaults that reproduce what the app always did.
// Keys are never read into a long-lived variable and never returned: only the NAME of the setting that holds a key is kept.

/** The tasks the app knows. An unknown task is treated as 'chat'. 'stt' is the speech-to-text task. */
export const TASKS = ['chat', 'assess', 'analyze', 'explain', 'plan', 'generate', 'missions', 'vision'];

const BUILTIN = {
  groq: { baseUrl: 'https://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY', model: 'openai/gpt-oss-120b', sttModel: 'whisper-large-v3', jsonMode: 'response_format', extra: { reasoning_effort: 'low' }, extraOnlyFor: /gpt-oss/i },
  // speech only (paid key): gpt-4o-transcribe hears accents and Hinglish best. Used only when listed in AI_STT_PROVIDERS and OPENAI_API_KEY is set.
  openai: { baseUrl: 'https://api.openai.com/v1', keyEnv: 'OPENAI_API_KEY', model: 'gpt-4o-mini', sttModel: 'gpt-4o-transcribe', jsonMode: 'response_format', extra: {} },
  // photos only (the 'vision' task). The address holds the account id, so it is built from CF_ACCOUNT_ID; with no id the provider does not exist.
  cloudflare: { baseUrl: () => { const id = (process.env.CF_ACCOUNT_ID ?? '').trim(); return /^[A-Za-z0-9]{8,64}$/.test(id) ? `https://api.cloudflare.com/client/v4/accounts/${id}/ai/v1` : ''; }, keyEnv: 'CF_AI_TOKEN', model: '@cf/google/gemma-4-26b-a4b-it', sttModel: '', jsonMode: 'none', extra: { chat_template_kwargs: { enable_thinking: false } } },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', keyEnv: 'OPENROUTER_API_KEY', model: 'google/gemma-4-31b-it:free', sttModel: '', jsonMode: 'none', extra: {} },
};
export const DEFAULT_CHAT = 'groq,openrouter';
export const DEFAULT_STT = 'groq';
// Free-launch cost control: the small, simple jobs go to the cheaper gpt-oss-20b first (then OpenRouter). 'plan' is also the weekly plan AND the memory
// summary. Chat, assess, analyze and missions keep the big model. Any AI_<TASK>_PROVIDERS or AI_CHAT_PROVIDERS you set still wins over these.
const SMALL = 'groq:openai/gpt-oss-20b,openrouter';
export const TASK_DEFAULTS = Object.freeze({ explain: SMALL, generate: SMALL, plan: SMALL });

const envStr = (n) => (process.env[n] ?? '').trim();
const envNum = (n, def) => { const raw = envStr(n); const v = Number(raw); return raw !== '' && Number.isFinite(v) && v >= 0 ? v : def; };
const up = (name) => name.toUpperCase().replace(/[^A-Z0-9]/g, '_');
const goodName = (s) => /^[a-z][a-z0-9_-]{0,23}$/.test(s);
const warned = new Set();
const warnOnce = (msg) => { if (!warned.has(msg)) { warned.add(msg); console.error(`ai: ${msg}`); } };

export const timeoutDefault = () => envNum('AI_TIMEOUT_MS', 30000) || 30000;
export const breakerSettings = () => ({ fails: Math.floor(envNum('AI_BREAKER_FAILS', 3)), cooldownMs: envNum('AI_BREAKER_COOLDOWN_MS', 60000) });   // fails 0 = breaker off

/** One provider definition: built-in defaults, then AI_PROVIDER_<NAME>_* overrides. Returns null when it cannot be used (no address). */
function providerDef(name) {
  const b = BUILTIN[name] || {};
  const P = `AI_PROVIDER_${up(name)}_`;
  const has = (k) => Object.hasOwn(process.env, P + k);
  const builtIn = typeof b.baseUrl === 'function' ? b.baseUrl() : b.baseUrl;
  const baseUrl = (envStr(P + 'BASE_URL') || builtIn || '').replace(/\/+$/, '');
  if (!baseUrl && typeof b.baseUrl === 'function') return null;     // not set up on this server: nothing to warn about
  if (!/^https?:\/\/\S+$/i.test(baseUrl)) { warnOnce(`provider "${name}" has no usable ${P}BASE_URL, it is ignored`); return null; }
  const keyEnv = has('KEY_ENV') ? envStr(P + 'KEY_ENV') : (b.keyEnv || `${up(name)}_API_KEY`);
  let extra = b.extra || {};
  let extraGiven = false;
  if (envStr(P + 'EXTRA')) {
    try { const v = JSON.parse(envStr(P + 'EXTRA')); if (v && typeof v === 'object' && !Array.isArray(v)) { extra = v; extraGiven = true; } } catch { warnOnce(`${P}EXTRA is not valid JSON, it is ignored`); }
  }
  const jm = envStr(P + 'JSON_MODE');
  return {
    name, baseUrl, keyEnv,                                         // keyEnv '' = no key needed (a local model)
    model: envStr(P + 'MODEL') || b.model || '',
    sttModel: envStr(P + 'STT_MODEL') || b.sttModel || '',
    jsonMode: ['response_format', 'none'].includes(jm) ? jm : (b.jsonMode || 'none'),
    extra, extraGiven, extraOnlyFor: b.extraOnlyFor || null,
    timeoutMs: envNum(P + 'TIMEOUT_MS', 0),
    stream: !['0', 'off', 'false', 'no'].includes(envStr(P + 'STREAM').toLowerCase()),   // FEAT-001: 0 = this provider cannot stream (chatStream asks it without stream: true)
  };
}

/** `groq`, or `groq:some/model` (the part after the FIRST colon is the model: models may contain colons). */
function parseEntry(raw) {
  const s = raw.trim(); if (!s) return null;
  const i = s.indexOf(':');
  const name = (i < 0 ? s : s.slice(0, i)).trim().toLowerCase();
  const model = i < 0 ? '' : s.slice(i + 1).trim();
  return goodName(name) ? { name, model } : null;
}

/**
 * The ordered list of usable providers for a task. `kind` is 'chat' or 'stt'. A provider without its key is left out (as before: no key, no call).
 * Chat order: AI_<TASK>_PROVIDERS, else AI_CHAT_PROVIDERS, else the task default (TASK_DEFAULTS: explain / generate / plan go to gpt-oss-20b first), else "groq,openrouter". STT: AI_STT_PROVIDERS, else "groq".
 * Each item: { name, model, baseUrl, keyEnv, jsonMode, extra, timeoutMs, id }.
 */
export function slotsFor(task, kind = 'chat') {
  let list;
  if (kind === 'stt') list = envStr('AI_STT_PROVIDERS') || DEFAULT_STT;
  // A photo never goes to a text model or to another company: 'vision' ignores AI_CHAT_PROVIDERS and accepts only Cloudflare entries
  // (AI_VISION_PROVIDERS may change the model, e.g. "cloudflare:@cf/other/model"). Sending photos elsewhere needs a privacy review first.
  else if (task === 'vision') list = (envStr('AI_VISION_PROVIDERS') || 'cloudflare').split(',').filter((x) => parseEntry(x)?.name === 'cloudflare').join(',');
  else { const t = TASKS.includes(task) ? task : 'chat'; list = envStr(`AI_${t.toUpperCase()}_PROVIDERS`) || envStr('AI_CHAT_PROVIDERS') || TASK_DEFAULTS[t] || DEFAULT_CHAT; }
  const out = []; const seen = new Set();
  for (const raw of list.split(',')) {
    const e = parseEntry(raw);
    if (!e) { if (raw.trim()) warnOnce(`"${raw.trim().slice(0, 40)}" in the provider list is not a valid name, it is ignored`); continue; }
    const d = providerDef(e.name); if (!d) continue;
    if (d.keyEnv && !envStr(d.keyEnv)) continue;                    // no key: not active
    const model = e.model || (kind === 'stt' ? d.sttModel : d.model);
    if (!model) { warnOnce(`provider "${e.name}" has no model for ${kind}: set AI_PROVIDER_${up(e.name)}_${kind === 'stt' ? 'STT_' : ''}MODEL`); continue; }
    const id = `${e.name}|${model}|${kind}`;
    if (seen.has(id)) continue; seen.add(id);
    const extra = d.extraGiven || !d.extraOnlyFor || d.extraOnlyFor.test(model) ? d.extra : {};
    out.push({ id, name: e.name, model, baseUrl: d.baseUrl, keyEnv: d.keyEnv, jsonMode: d.jsonMode, extra, timeoutMs: d.timeoutMs, stream: d.stream });
  }
  return out;
}

/** The key of a slot (read now, never stored). */
export const keyOf = (slot) => (slot.keyEnv ? envStr(slot.keyEnv) : '');

/** Every key value that is set for any known provider: used to scrub log lines. Short values (under 8 characters) are not treated as keys. */
export function secretValues() {
  const names = new Set(['GROQ_API_KEY', 'OPENROUTER_API_KEY', 'CF_AI_TOKEN']);
  for (const k of Object.keys(process.env)) if (/^AI_PROVIDER_.+_KEY_ENV$/.test(k) && process.env[k]) names.add(process.env[k].trim());
  const out = [];
  for (const n of names) { const v = envStr(n); if (v.length >= 8) out.push(v); }
  return out;
}

/** The routing as the owner would read it (no keys): for the admin and for tests. */
export function describe() {
  const row = (task, kind) => slotsFor(task, kind).map((s) => ({ provider: s.name, model: s.model }));
  const out = { chat: {}, stt: row('stt', 'stt'), breaker: breakerSettings(), timeoutMs: timeoutDefault() };
  for (const t of TASKS) out.chat[t] = row(t, 'chat');
  return out;
}

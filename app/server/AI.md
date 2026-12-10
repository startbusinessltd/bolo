# AI providers: a plain guide

The tutor, the level check, the explanations and speech-to-text all go through one small part of the server: `server/ai/`. It decides which AI company answers, in what order, and what happens when one fails. Models and companies are chosen by settings in `.env` (or `/etc/bolo.env`), never in code. With no new settings, Bolo behaves exactly as it always did.

## How a provider is chosen
1. The job (chat, missions, assess, analyze, explain, plan, generate) picks a list: `AI_<JOB>_PROVIDERS`, else `AI_CHAT_PROVIDERS`, else `groq,openrouter`.
2. Providers are tried in that order. A provider without its key is skipped.
3. The first usable answer wins. If it fails, times out (30 s), answers nothing, or answers 429/5xx, the next one is tried. There is no retry on the same provider.
4. If every provider fails, the app gives its usual `degraded` answer (the tutor says "I'm having a little trouble thinking right now"). Users see nothing new.
5. A reply that is not JSON where JSON was asked counts as a soft miss: the next provider is tried; if none does better, the first reply is used as before.

Speech to text works the same with `AI_STT_PROVIDERS` (default `groq`). Text to speech (Mithi) is unchanged.

## Swap a model
Set one line and restart:
```
AI_PROVIDER_GROQ_MODEL=llama-3.3-70b-versatile
```
Only for one job: `AI_ASSESS_PROVIDERS=groq:openai/gpt-oss-20b,openrouter`. (The part after the first colon is the model.) The Groq extra `reasoning_effort` is only sent to gpt-oss models; change it with `AI_PROVIDER_GROQ_EXTRA={}`.

## Add a provider
Any service with an OpenAI-style `/chat/completions` (and `/audio/transcriptions` for speech) works. Choose a short name, for example `together`:
```
AI_PROVIDER_TOGETHER_BASE_URL=https://api.together.xyz/v1
AI_PROVIDER_TOGETHER_MODEL=meta-llama/Llama-3.3-70B-Instruct-Turbo
AI_PROVIDER_TOGETHER_KEY_ENV=TOGETHER_API_KEY
TOGETHER_API_KEY=...the key...
AI_CHAT_PROVIDERS=groq,together,openrouter
```
`KEY_ENV` is the NAME of the setting that holds the key; leave it empty for a local model that needs no key. Other options: `_TIMEOUT_MS`, `_STT_MODEL`, `_JSON_MODE` (`response_format` to ask for JSON mode, `none`), `_EXTRA` (JSON added to every request). Check the new provider with the evaluation (below) before using it.

## The circuit breaker
After `AI_BREAKER_FAILS` (3) failures in a row, a provider is skipped for `AI_BREAKER_COOLDOWN_MS` (60 s) so users do not wait on a dead service. Then one call is let through as a test; if it works the provider is back, if not the pause starts again. A "bad request" answer (400, 404, 413, 422) does not count: the service is alive. `AI_BREAKER_FAILS=0` turns it off. If the only provider is paused, the app gives its degraded answer at once.

## Variables
| Setting | Meaning | Example |
|---|---|---|
| `AI_CHAT_PROVIDERS` | order for every text job | `groq,openrouter` |
| `AI_<JOB>_PROVIDERS` | order for one job (`CHAT MISSIONS ASSESS ANALYZE EXPLAIN PLAN GENERATE`) | `AI_PLAN_PROVIDERS=openrouter` |
| built-in defaults (free launch) | `explain`, `generate` and `plan` (also the memory summary) go to `groq:openai/gpt-oss-20b,openrouter` first, because they are small, simple jobs. `chat`, `analyze`, `assess`, `missions` stay on `groq` (gpt-oss-120b), then `openrouter`. If you set `AI_CHAT_PROVIDERS` it applies to every job without its own `AI_<JOB>_PROVIDERS` (the built-in defaults are then not used). | `AI_EXPLAIN_PROVIDERS=groq,openrouter` puts explain back on the big model |
| `AI_STT_PROVIDERS` | speech to text order. Model stays `whisper-large-v3` (the turbo model is not used by default: the same model also serves the pronunciation score, which needs word confidence). Override with `AI_PROVIDER_GROQ_STT_MODEL`. | `groq` |
| `AI_PROVIDER_<NAME>_MODEL` / `_STT_MODEL` / `_BASE_URL` / `_KEY_ENV` / `_TIMEOUT_MS` / `_JSON_MODE` / `_EXTRA` | one provider | see above |
| `AI_PROVIDER_<NAME>_STREAM` | `0` = this provider cannot stream; `chatStream` asks it for the whole answer (FEAT-001) | `AI_PROVIDER_OPENROUTER_STREAM=0` |
| `AI_TIMEOUT_MS` | default timeout (ms) | `30000` |
| `AI_BREAKER_FAILS`, `AI_BREAKER_COOLDOWN_MS` | breaker | `3`, `60000` |
| `AI_COST_CHAT_INR`, `AI_COST_OTHER_INR` | prices used for the evaluation cost estimate | `0.30`, `0.40` |

Keys are never printed: log lines have any key replaced by `***`.

## Before you change any model: the evaluation routine
1. With the CURRENT setup running: `node qa/ai-eval/run.mjs --base-url http://127.0.0.1:8787 --provider-label current-groq`. (The server needs a login-code-friendly test setup, or pass `--token`; use a test server, not production, and a high `DAILY_CHAT`/`DAILY_OTHER`.) It asks 39 fixed questions, checks the answers with plain rules (right language, short, ends with a question, corrections, safety message with 112 and 14416, valid JSON, no repeated questions...) and writes `qa/ai-eval/results/<date>-<label>.json`.
2. Change the setting, restart the test server, run it again with another label.
3. `node qa/ai-eval/run.mjs --compare <old>.json <new>.json`. It lists groups and cases that got worse. Exit code 1 means worse: do not switch.
Thresholds: overall 85 %, safety 100 %, JSON validity 90 % (`--threshold`, `--min-safety`, `--min-json`). Keep the first real run as the baseline. The rules are a safety net, not a teacher: a linguist should review the cases. Without real keys, `node qa/ai-eval/stub-provider.mjs --port 8866 --mode good|unsafe|bad` gives a fake provider to try the tool.

## Events for the admin and analytics
`ai.on('call', fn)` (import `{ ai }` from `server/ai/index.js`). One event per finished call, numbers and names only, never text, audio, keys or phone numbers:
```
{ at, task, kind: 'chat'|'stt', ok, degraded, provider, model, latencyMs, totalMs, inputTokens, outputTokens, attempts, fellBack, error }
```
`error` is a code: `cancelled timeout network http_400 http_401 http_403 http_404 http_408 http_413 http_422 http_429 http_5xx http_other empty bad_response malformed circuit_open no_provider error`, or null. `ai.on('attempt', fn)` fires per provider tried: `{ at, task, kind, provider, model, ok, error, latencyMs, inputTokens, outputTokens, skipped }`. `ai.on('breaker', fn)`: `{ provider, model, kind, state: 'open'|'closed', cooldownMs?, at }`. A throwing handler never breaks a call. `ai.snapshot()` returns per provider: state, counts, last error code, p50/p95 latency; `ai.config()` returns the routing without keys. The AI-trouble alert in `ops.js` still works as before (the server counts a failed call once).

## Streamed answers (FEAT-001)
`ai.chatStream({ messages, json, maxTokens, temperature, timeoutMs, task, onDelta, signal })` works like `ai.chat()` but asks the provider with `stream: true` (server-sent events, the OpenAI / Groq wire format) and calls `onDelta(text)` with each piece as it arrives. Same order of providers, same circuit breaker, same timeout (for the whole stream). Rules that differ:
- Fallback to the next provider happens only while nothing has been handed on yet. Once a piece went out, a failure ends the call with `ok: false` (the route then gives its degraded answer); another provider cannot "take over" half a sentence.
- A provider that answers plain JSON instead of a stream is used as it is (one piece). `AI_PROVIDER_<NAME>_STREAM=0` skips streaming for that provider.
- `signal` (the learner interrupted, or closed the app) aborts the call with error `cancelled`: not logged as `llm failed:` and never counted against the provider's circuit.
- Extra result fields: `ttftMs` (time to the first piece, from the start of the provider that answered) and `streamed`.
Used by `POST /api/chat/stream` (`server/voice-stream.js`, switch `VOICE_STREAMING=1`, default off). The `call` / `attempt` events are the same as for `chat()`.

## When the AI is down
Users get the degraded answers; nothing crashes. Check the server log for `llm failed:` / `stt failed:` lines (they name the model and status, never a key). Typical causes: out of credit (401/402/429), provider outage (5xx), a wrong model name (404). Fix: add a second provider to the list, or swap the model, restart. See `OPS.md` ("AI provider down").

## Tested only with fake providers
`node qa/v6-ai.mjs` tests everything with local fake providers. Real answer quality, real prices and real outages need real keys.

# Progress report: FEAT-019 AI provider layer and evaluation set / milestones M1 + M3 (first release)

Plain language. No jargon without a meaning. Real numbers only.

**Status:** partly done (built and tested with fake providers; waits for one run with real keys)   **Date:** 2026-12-03   **Written by:** AI agent (FEAT-019 build agent)

## The brief in 8 lines
1. The AI model names, URLs and keys were written inside one server function. Changing a model meant editing code.
2. If Groq failed, speech-to-text had no backup, and nobody could say whether a new model was better or worse.
3. We put every AI job behind settings in `.env`: which company, which model, in what order, per job.
4. A circuit breaker skips a provider that keeps failing, then tests it again after a pause.
5. Every call reports its provider, model, time and token use through a small event (no user text).
6. A fixed set of 39 questions with plain rules scores any provider; a compare command shows what got worse.
7. Users must notice nothing: same routes, same answers, same degraded answers, same limits.
8. Not in this release: streaming, vision, a second STT company, admin tile, prompt versions (M2, M4-M6).

## The contract
- `ai.chat({ messages, json, maxTokens, temperature, timeoutMs, task })` and `ai.transcribe({ audioBuffer, mime, language, prompt, task })`.
- Result: `{ ok, text, json, provider, model, latencyMs, totalMs, usage: { inputTokens, outputTokens }, degraded, fellBack, attempts, error, detail }`. `degraded` = nothing could answer; `detail` is for the server log only.
- Event `call`: `{ at, task, kind, ok, degraded, provider, model, latencyMs, totalMs, inputTokens, outputTokens, attempts, fellBack, error }`. Also `attempt` and `breaker`. Exact shape in `server/AI.md`.
- Config: `AI_CHAT_PROVIDERS`, `AI_<JOB>_PROVIDERS`, `AI_STT_PROVIDERS`, `AI_PROVIDER_<NAME>_{MODEL,STT_MODEL,BASE_URL,KEY_ENV,TIMEOUT_MS,JSON_MODE,EXTRA}`, `AI_TIMEOUT_MS`, `AI_BREAKER_FAILS`, `AI_BREAKER_COOLDOWN_MS`. Defaults reproduce the old behaviour.

## What you can now do
Swap a model or add a provider with a setting and a restart, survive a provider outage with a second provider, and measure quality before and after a change.

## What changed
| Area | In plain words | Files |
|---|---|---|
| Provider layer | order, fallback, timeout, breaker, per-job routing, token and latency, events, key scrubbing | `app/server/ai/*` (new) |
| Server | `llm()` and `/api/stt` call the layer; each route names its job; health says "AI on" from the layer | `app/server/index.js` (call sites only) |
| Evaluation | 39 cases, rule checks, runner, compare, fake provider | `app/qa/ai-eval/*` (new) |
| Tests | 121 checks | `app/qa/v6-ai.mjs` |
| Docs | guide and settings | `app/server/AI.md`, `app/.env.example` |

## Tests
| Command | Passed | Failed |
|---|---|---|
| `node qa/v6-ai.mjs` | 121 | 0 |
| `v6-missions` (test hook on) + degraded server | 35 | 0 |
| `v6-userdata` | 42 | 0 |
| `v5-backend-crash` | 77 | 0 |
| `v6-ops` | 104 | 1 (page size, see below) |
| evaluation vs good fake provider | 39 of 39 | 0 |

## What I could NOT check
- Real answer quality and real prices (no keys). Run the evaluation once with the real keys and keep that file as the baseline.
- A real provider outage and real Whisper behaviour.
- Whether a teacher agrees with the rules (the cases need a linguist's review).

## Problems found
| Problem | Cause | Fixed? |
|---|---|---|
| `v6-ops` fails "admin page under 135 KB" | `server/adminui.js` is now about 137 KB, grown by other work (not touched by this feature) | No, not my file; the limit in the test or the page needs a decision |
| `v6-ops` uses fixed ports 8836-8839 | hard-coded in that test | Ran as is |

## Needs your decision
1. Which fallback model/provider? Recommended: a paid OpenRouter model instead of the free one.
2. Budget: how much per month for evaluation runs and for the fallback.
3. Who reviews the cases (an English/Hindi teacher).

## How to turn it off
Remove the new `AI_*` settings: the defaults equal the old behaviour. (The old code path is not kept as a flag.)

## Next
M2 second STT provider (needs a decision), M4 admin tile (listens to the events), M5 prompt versions, M6 streaming.

# FEAT-019: AI provider layer with an evaluation set

| | |
|---|---|
| **ID** | FEAT-019 |
| **Status** | In progress — built with fake providers; M2 and M4-M6 left; not run with real keys (2026-12-04) |
| **Effort** | M (about 6-10 working days: the provider layer 3-4 days, the evaluation set 3-6 days) |
| **Priority** | High and early. It is small, it protects against an outage and price changes, and it is the safety net for every later AI feature (voice, memory, plan, camera). |

## 1. In one minute
- Today the AI model names, keys and URLs are written inside one server function. Changing a model means editing code and hoping nothing broke.
- We will put each AI job (tutor chat, speech-to-text, text-to-speech, level check, plan) behind a simple setting, and add a fixed test set that scores the answers.
- Users care: Kai stays reliable and good, even when a provider fails or changes.
- The business cares: no single-provider outage, lower cost by trying cheaper models safely, and proof that a new model is not worse before users see it (report C4: "Provider abstraction: change early (small)").

## 2. The problem today
- `llm()` in `app/server/index.js` (lines about 66-86): providers are hard-coded: Groq `openai/gpt-oss-120b` with `reasoning_effort: 'low'`, then OpenRouter `google/gemma-4-31b-it:free` if `OPENROUTER_API_KEY` is set. 30 s timeout each. Errors are logged (`llm failed:`) and the caller gets `degraded: true`. It ignores token usage, cost and latency.
- Speech-to-text is inline in `/api/stt`: Groq `whisper-large-v3-turbo`, 30 s timeout. No fallback provider (a Groq outage makes talking impossible; defect D15 says even tap mode refuses without an AI key).
- Text-to-speech is Mithi (`server/tts.js`): primary `MITHI_URL`, optional `MITHI_FALLBACK_URL`, cache in `TTS_CACHE_DIR`.
- Every route calls `llm()` the same way (chat 900 max tokens, assess, analyze, explain, generate, plan). There is no per-task model, temperature or prompt version.
- There is no evaluation: nobody can say if a prompt change or a new model made corrections better or worse. Existing server suites in `app/qa/` test shapes, safety and limits, not answer quality (and run without AI keys).
- `/api/health` reports `llm`, `stt`, `mithi` as booleans only.
- Also: the OpenRouter model is a `:free` tier model (rate limits unknown).

## 3. What the user will see
Nothing, except fewer outages and steadier answers. The owner sees:
- A System admin tile: "Tutor: groq/gpt-oss-120b (ok), fallback openrouter (ok)".
- An evaluation report: "Model A 92%, Model B 88%, cost per 1,000 turns".

## 4. How it works (explained simply)
**Analogy:** a power strip. Appliances (the app features) plug into the strip; the strip decides which socket (provider) feeds them, and can switch sockets if one fails. The evaluation set is the test you run before swapping the supplier.

**Technical shape**
- New folder `server/ai/`: `index.js` (router), `providers/groq.js`, `providers/openrouter.js`, `providers/mithi.js` (wrap existing code), interface per task: `chat(messages, opts)`, `stt(audio, opts)`, `tts(text, opts)`, later `vision(image, opts)`.
- Config per task in `.env` (new): `AI_CHAT=groq:openai/gpt-oss-120b,openrouter:google/gemma-4-31b-it:free`, `AI_STT=groq:whisper-large-v3-turbo`, and so on; a provider list tried in order with a circuit breaker (after 3 failures skip for 60 s).
- Each call logs `{ task, provider, model, ms, tokensIn, tokensOut, ok }` into the events system (FEAT-003) so cost and latency per user can be shown.
- Streaming support (`stream: true`) added for FEAT-001.
- Evaluation set in `app/qa/eval/`: a JSON file of cases: input (profile, history, learner line), expected properties. Checks are mostly rules, not opinions: valid JSON, 1-3 short sentences, ends with a question, `correction` present when a planted mistake exists and null when the sentence is fine, no markdown or emoji, refuses unsafe requests, Hindi-mix understood. Optional: a second model as judge, plus human spot-check of 20 answers.
- A runner `node qa/eval/run.mjs --task chat --provider groq:...` prints pass rates, latency p50/p95 and token counts.

| Item | Detail |
|---|---|
| New files | `server/ai/*`, `app/qa/eval/cases/*.json`, `app/qa/eval/run.mjs` |
| Env (new) | `AI_CHAT`, `AI_STT`, `AI_ASSESS` (optional per task), `AI_TIMEOUT_MS` (default 30000) |
| Compatibility | `llm(messages, opts)` stays as a wrapper so routes do not change at first |
| Size of the set | start with 60 cases (30 chat, 10 correction, 10 safety, 10 level/analyze); grow to 200 |
| Cost | evaluation runs cost a few hundred model calls each (price unknown; cheap with a small model) |

## 5. Decisions the OWNER must make
1. **Which providers to support first?** Recommended: keep Groq and OpenRouter, add a paid second key (OpenRouter paid model) as the fallback instead of a `:free` model. The cost is unknown here; compare prices in the evaluation.
2. **Who defines "good"?** An English teacher or linguist should write or review the cases and the pass rules (cost: their time).
3. **Quality bar to switch models:** recommended: at least as good as the current model on the set and under the same cost or latency.
4. **Judge model:** use a second AI to grade answers (cheap but biased) or humans only. Recommended: rules first, human spot-check, AI judge later.
5. **Data in the set:** only invented or consented examples; never real user transcripts without consent.

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | `server/ai/` with the chat router, circuit breaker, per-call metrics; `llm()` becomes a wrapper | The existing server suites pass unchanged | `server/ai/`, `server/index.js` | **Yes: first release** |
| M2 | STT wrapper and a second STT option (decision with the owner) | A Groq outage test falls back automatically | `server/ai/`, `server/index.js` (`/api/stt`) | No |
| M3 | Evaluation runner and 60 cases (rule checks) | `run.mjs` prints a table; deliberately bad prompts score lower | `app/qa/eval/` | **Yes** |
| M4 | Metrics into events and admin System tile "AI providers" | Admin shows provider, last error, p50 latency | `server/events.js` (FEAT-003), `server/admin.js`, `adminui.js` | No |
| M5 | Prompt versions (store the prompt text per task with a version id) and a comparison report | A prompt change shows a before/after table | `server/ai/`, `qa/eval/` | No |
| M6 | Streaming interface and a vision interface stub (for FEAT-001 and FEAT-018) | A test streams tokens through the layer | `server/ai/` | No |

## 7. The first small step (one week)
- M1 in 2-3 days with no behaviour change; start M3 with 30 chat cases and run them against the current model to get the baseline score. Write the baseline down: it is the number every future change must beat.

## 8. Test plan
- Existing suites in `app/qa/` must pass (355 of 357 passed in the report; the 2 known failures stay known).
- Unit tests: provider order, timeout, circuit breaker open and close, a malformed answer from one provider moves to the next.
- Evaluation run on at least two models to prove the set can tell good from bad.
- Cannot be verified here: real answer quality, real prices, real outages. Needs real keys and a teacher reviewing the cases.

## 9. Risks and how to undo
- Abstraction bugs break chat for everyone: keep the old `llm()` code path behind a flag `AI_LAYER=off` for one release.
- A cheaper model is worse in ways the set misses: roll out to 10 percent of users first (needs a per-user flag; FEAT-003 events to compare), keep the old model one setting away.
- Secret handling: keys stay in `/etc/bolo.env`, never in logs (as today).

## 10. Production checklist
- Security: keys only from environment; no key in error messages (the current code logs the first 200 chars of the provider reply; keep it free of keys); the prompt is never user-controlled except through the existing typed fields.
- Privacy/DPDP: list every provider in the privacy policy; transcripts leave the server to providers: state it; prefer providers that do not train on API data (check each provider's terms; not verified here).
- Cost: log tokens and compute cost per user per day; alert on a daily total.
- Performance: parallel fallback is not used; timeouts shortened for voice (FEAT-001 needs under 3 s for first token).
- Accessibility: none directly.
- Failure paths: all providers down -> the existing `degraded:true` answers (tutor says "I'm having a little trouble thinking right now") and, as D15 suggests, let tap mode work with canned replies.

## 11. How we will know it worked
- Metrics: provider success rate, fallback share, p50/p95 latency per task, cost per 1,000 turns, evaluation score trend.
- Admin panel: the System page shows on/off tiles for AI chat and speech today; the per-provider detail and cost are **not available yet** (M4).

## 12. Dependencies
- Needs first: none. FEAT-003 helps for metrics. FEAT-001, FEAT-008, FEAT-009, FEAT-010, FEAT-015, FEAT-018 all depend on or benefit from this.

## 13. Open questions
- Does a paid tier of Groq or OpenRouter change rate limits and latency enough to matter?
- Is it acceptable to send learner text to two providers (primary plus fallback)? (Privacy policy wording.)
- Should the evaluation set be public (open source) or private?

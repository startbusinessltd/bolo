# FEAT-001 progress: streaming, interruptible voice (milestones M1 measure, M2 cheap wins)

Status: **M1 and M2 built and tested with stub providers. Streaming is OFF by default** (`VOICE_STREAMING=0`). Real speed is NOT measured yet: no real AI keys here. Brief: `FEAT-001-streaming-voice.md`.

## 1. In plain words
- Every spoken turn now records how long each step took (numbers only, never words or audio) and the admin System page shows it as a "Voice speed" card.
- A script measures the same thing against any server: fake providers here, the real staging server once it has keys.
- A first streaming step is ready behind a switch: Kai starts speaking the first sentence while the model is still writing the rest, and the app waits less after the learner clearly finished speaking (0.7 s instead of 1.3 s; still 1.3 s after an "umm").
- In the fake test, "end of speech to first sound" went from about **4.2 s to 2.0 s** (stub, not real). Real numbers will differ: measure them with section 5.

## 2. What was built
| Part | File | What |
|---|---|---|
| Timing marks (phone) | `app/src/lib/voice.ts` | per spoken turn: end of voice, end decided, STT sent / answered, tutor asked / first piece (or whole answer), first voice piece fetched, first sound. Sent as event `voice_turn` through `logEvent` (honours the analytics opt-out). |
| Timing marks (server) | `app/server/index.js` | `Server-Timing` header on `/api/stt` (`stt;dur=`), `/api/chat` (`llm;dur=`), `/api/tts` (`tts;dur=`); the stream sends `meta { ttftMs, llmMs, provider, model }`. AI calls were already logged as `ai_call`. |
| Event allow-list | `app/server/events.js` | `voice_turn` (from the phone): `stream, silenceMs, sttMs, replyMs, ttftMs, llmMs, ttsMs, firstAudioMs, provider, model, degraded, cut`. Anything else is dropped. |
| Admin | `app/server/admin.js`, `adminui.js`, `voice-stream.js` (`voiceSpeed`) | `GET /api/admin/voice-speed?days=1..30` (admin key, cached 10 s, counts and ms only): p50/p95 per phase, streaming on vs off, degraded and interrupted counts, target 1.2 s. Card "Voice speed" on the System page (page now ~137 KB of 150 KB). |
| Streamed model call | `app/server/ai/index.js`, `config.js` | `ai.chatStream()`: `stream: true`, same order/breaker/timeouts, falls back to the next provider only before anything was sent, `AI_PROVIDER_<NAME>_STREAM=0` for providers that cannot stream, interrupt = `cancelled` (not a provider fault). Guide: `app/server/AI.md`. |
| Streaming route | `app/server/voice-stream.js`, `index.js` | `GET /api/chat/stream` = capability `{ stream, endSilence }`. `POST /api/chat/stream` = server-sent events `piece` / `meta` / `done`. `/api/chat` and the stream share `chatInput()` and `chatAnswer()`, so the final answer is the same. Safety check on the reply text before every piece; an unsafe sentence is never sent and the turn ends with the normal degraded answer. Same sign-in, same per-minute limit (one shared counter), one daily `chat` use per turn, same degraded answer. Learner closes the request = model call stopped. |
| App streaming | `app/src/lib/voice.ts` | asks the capability once per app start; when ON: speaks piece 1 as soon as it arrives and queues the rest; correction card and suggestions arrive with the final answer; tap to interrupt stops the voice AND the model (what was said stays in the talk). Any error falls back like the old loop; a server with the switch off (404) silently goes back to the old loop. `localStorage['bolo-voice-stream']='off'` forces the old loop on one phone. |
| Adaptive end of speech | `app/src/lib/voice.ts` (`endWait`) | only when streaming is ON. 700 ms after clear speech (0.9 s of voice and a last sound of 0.35 s, short syllable gaps ignored), 1000 ms (halfway) for a speaker who already paused mid-turn, 1300 ms after a hesitation; floor 500 ms. Settings `VOICE_END_SILENCE_FAST_MS / _SLOW_MS / _FLOOR_MS`. |
| Benchmark + tests | `app/qa/v6-voice-speed.mjs` | stub mode (fake Groq with streaming, fake Whisper, fake Mithi; OFF vs ON + 37 checks) or real-server mode. |
| Settings | `app/.env.example` | `VOICE_STREAMING`, `VOICE_END_SILENCE_*`, `AI_PROVIDER_<NAME>_STREAM`. |

`Live.tsx` needed no change. `community.js` (WebSocket) was not touched: the stream is plain HTTP.

## 3. How a turn is measured
`firstAudioMs` = from the moment the learner's voice stopped to the moment Kai's first sound starts. It includes the wait for the end of speech, the upload and speech-to-text, the tutor answer (whole answer when OFF, first piece when ON) and the first voice piece. Phases are measured on the phone with `performance.now()`; the server adds its own model time (`ttftMs`, `llmMs`) when streaming. Only numbers and the provider/model name leave the phone.

## 4. Measured numbers: STUB, NOT REAL
Fake delays (`qa/v6-voice-speed.mjs` defaults): model first token 450 ms then 14 ms per 4 characters (about 2.1 s for a full JSON answer), speech-to-text 380 ms, voice 300 ms + 1 ms per character. Same delays for both modes. 20 turns each, 2026-12-04, local machine:

| Phase (ms) | OFF p50 | OFF p95 | ON p50 | ON p95 |
|---|---|---|---|---|
| Wait for end of speech (modelled, no mic) | 1300 | 1300 | 700 | 700 |
| Upload + speech to text | 417 | 420 | 417 | 423 |
| Tutor answer (OFF whole JSON, ON first piece) | 2149 | 2161 | 590 | 619 |
| First voice piece | 340 | 343 | 327 | 345 |
| **End of speech -> first audio** | **4194** | **4220** | **2034** | **2056** |
| Server: model first token | - | - | 468 | 482 |
| Server: model whole answer | 2134 | 2146 | 2303 | 2330 |

- Streaming alone (without the shorter wait): 2894 -> 1334 ms. The shorter wait gives the other 600 ms.
- Headless Edge, real Live screen, fake microphone, same stubs: OFF turns 3349 and 3352 ms (wait 1309 ms); ON turn after clear speech 1658 ms (adaptive wait 702 ms); the other ON turn waited 1304 ms (the fake sound started mid-loop, counted as a hesitation) and was interrupted by a tap (`cut: true`). The first voice piece came from the phone's cache there (every fake reply starts with "Nice!").
- The 1.2 s p95 target is NOT reached even in the stub: speech-to-text after the speech ends (about 0.4 s) and the end-of-speech wait (0.7 s) alone use most of it. That is what milestones M3-M5 are for.

## 5. How the owner measures the REAL speed (staging)
1. Deploy this code to the staging server (note: `bolo.bsoft.ltd` still runs the older 1.2.0 code, so this must be deployed first) with real `GROQ_API_KEY` and Mithi.
2. Get a session token: sign in on the staging web app, then in the browser console: `JSON.parse(localStorage['bolo-v1']).state.token`.
3. Run (from the `app` folder, on any computer with Node 20+):
   ```
   node qa/v6-voice-speed.mjs --base-url https://<staging-host> --token <token> --turns 20 --mode off --post-events
   ```
   Then set `VOICE_STREAMING=1` on staging, restart, and run again with `--mode on` (or `--mode both`).
4. It prints p50/p95 per phase. `--post-events` also puts the turns on the admin "Voice speed" card.
5. Cost: per turn 1 speech-to-text, 1 chat and 1-2 voice uses of that account's daily allowance (plus one voice use per scripted line, 5 in total). 20 turns x 2 modes stays well inside the default caps (400 chat, 400 stt, 1200 tts).
6. Also do 20 real spoken turns on a real phone with streaming on: the card then shows the true phone numbers (real microphone, real network).

## 6. How to switch streaming on safely
1. Deploy. Nothing changes while `VOICE_STREAMING=0` (default): the capability answers `{ stream: false }`, `POST /api/chat/stream` answers 404 before counting anything, the app keeps the old loop.
2. Measure OFF first (section 5) so there is a "before".
3. Set `VOICE_STREAMING=1`, restart. Phones pick it up at their next app start; no app update needed for the server part (the app part ships with the next APK).
4. Watch the admin "Voice speed" card (streaming on vs off) and `llm failed` lines. If anything looks wrong: `VOICE_STREAMING=0` and restart; phones fall back at once (404 -> old loop).
5. nginx: nothing to add (the server sends `X-Accel-Buffering: no`). If another proxy buffers, the pieces arrive together at the end (slower, still correct).

## 7. Tests (all passed)
| Suite | Result |
|---|---|
| `qa/v6-voice-speed.mjs` (stub) | 37 / 0: switch off/on, sign-in, final JSON identical to `/api/chat` (same and switched-off server), pieces = final chunks (also 8 reply shapes x 3 token sizes: Hindi, escapes, lone "Great!", long sentences), first piece before the answer is finished, allowance counted once, unsafe sentence never sent + degraded end, provider failure = same degraded answer, interrupt stops the model call and is not a provider failure, breaker not tripped, OFF vs ON speed, no text in timing events (sneaked props dropped), admin p50/p95 = independent maths, admin key, bad ranges, page size |
| `qa/v6-ai.mjs` | 121 / 0 (ports remapped to 8840-8848 in a scratch copy) |
| `qa/v6-missions.mjs` (stub + degraded server) | 35 / 0; plus the stream under the stub gives the same `missionsDone` |
| `qa/v6-events.mjs` | 63 / 0 |
| `qa/v6-ops.mjs` | 105 / 0 |
| `qa/v5-backend-crash.mjs` | 77 / 0 |
| `npx tsc --noEmit`, `node --check` on every changed server file | clean |
| Live screen in headless Edge, fake mic, stubs, OFF and ON | works: talk, correction card, tap to interrupt, `voice_turn` events stored, 0 page errors |

## 8. Not measured / known limits
- Real latency of Groq, Whisper, Mithi and the phone network: needs keys, staging and a phone (section 5).
- Real phones: the adaptive wait uses simple loudness rules; noisy rooms or slow speakers may cut in early (the floor and the 1.3 s hesitation wait limit this). Tune with the card's `silenceMs` and real feedback.
- Pausing while a streamed answer arrives: on resume the whole reply is said again from the start.
- `cut` (interrupted) is counted only for streamed turns; `provider` / `model` / `ttftMs` only for streamed turns (OFF turns have them in the existing `ai_call` events).
- `src/lib/events.ts` (owned by the consent work) does not list `voice_turn` in its `EventName` type; `voice.ts` calls `logEvent` with a cast. Add `'voice_turn'` there and a row in `server/ANALYTICS.md` when convenient.
- Mithi returns whole WAV pieces; streaming audio out of Mithi is still unverified.

## 9. Next milestones (design)
**M3 barge-in (talk over Kai):** keep the microphone open while Kai speaks (`getUserMedia` already asks for `echoCancellation`, `noiseSuppression`, `autoGainControl`). During playback raise the voice threshold (the echo floor is measured while Kai talks) and require about 200 ms of voice before it counts. Then: `stopSpeaking()`, abort the stream (the same path as tap to interrupt, already built), start recording at once (keep the 300 ms of audio before the trigger in a small ring buffer so the first word is not lost). Test on real phones with speaker and earphones; keep tap to interrupt as the fallback and a per-phone off switch if echo makes Kai interrupt himself.

**M4 streaming speech-to-text:** the biggest remaining cost after the wait is "upload + speech to text" after the speech ends. Step 1 (cheap): send the recording in pieces while the learner talks (MediaRecorder `timeslice` is already 250 ms) and transcribe the first part early, so only the last second is left at the end. Step 2: a provider with true streaming STT (partial words, server-side end of turn), chosen by the owner on price (decision 1 in the brief).

**M5 the gateway:** one WebSocket (or WebRTC) per talk: audio up in 100-250 ms frames, voice detection and end of turn on the server (400-600 ms), streamed STT -> `ai.chatStream` (built) -> sentence pieces (built) -> Mithi -> audio frames down, `interrupt` frame cancels everything. Needs the one-line fix in `community.js` (its `upgrade` handler destroys every path other than `/api/ws`) and an nginx block. The structured extras (correction, suggestions) can move to a second, non-blocking call so the voice never waits for JSON.

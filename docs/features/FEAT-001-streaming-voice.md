# FEAT-001: Streaming, interruptible voice conversation

| | |
|---|---|
| **ID** | FEAT-001 |
| **Status** | In progress — M1 (measure) and M2 (streamed reply) built, streaming off by default (2026-12-04) |
| **Effort** | L (about 15-25 working days for one developer; the first usable version in about 8-10 days) |
| **Priority** | Highest product priority, but start it only after real-key latency is measured (see "The first small step"). It is the biggest gap between Bolo today and the "futuristic" goal. |

## 1. In one minute
- Today a talk with Kai is turn-based: you speak, wait, Kai answers, you wait again.
- We want Kai to start answering within about one second and to stop talking the moment you speak, like a phone call.
- Users care: it feels like a real person, not a voice-note bot.
- The business cares: this is the "wow" in the first 60 seconds, the main reason someone tells a friend.
- Plan target (from the Bolo plan PDF): first sound in under 0.8 s. We will aim for under 1.5 s first and measure honestly.

## 2. The problem today
The loop lives in `app/src/lib/voice.ts` (`useConversation`, `listenOnce`) and `app/server/index.js`.

| Step | What the code does | Time (verification report estimate, NOT measured) |
|---|---|---|
| 1 | Phone waits for **1.3 s of quiet** (`endSilenceMs = 1300` in `listenOnce`) | 1.3 s |
| 2 | Uploads the whole recording to `POST /api/stt` (Groq `whisper-large-v3-turbo`) | 0.2-0.5 s upload + 0.5-1 s |
| 3 | `POST /api/chat` returns one full JSON answer (`maxTokens: 900`, last 16 turns, each cut to 800 characters) | 1-2 s |
| 4 | Server cuts the reply with `chunkSpeech`; the phone fetches `POST /api/tts` WAV pieces (Mithi, cached) | 0.3-0.8 s for the first piece |
| 5 | Mic is closed while Kai talks; the user taps to interrupt (`interrupt()` calls `stopSpeaking()`) | n/a |

- Total estimate: **about 3.5-5.5 s per reply** (report Part C2). Nobody has measured it with real keys yet.
- The reply is JSON (reply, correction, teach, suggestions, newWords, memory). It cannot be spoken until the whole JSON is finished, because we need the `reply` field first.
- `qa/v4-latency.mjs` only measures local server cost, not real network or AI time.

## 3. What the user will see
Before: tap, speak, 1.3 s of nothing, "Thinking...", about 4 s later Kai speaks. To interrupt you must tap.

After:
1. You speak. Live words appear as you talk (subtitles fill in).
2. About 0.5 s after you stop, Kai starts with a short reaction ("Nice!"), then the rest.
3. If you start talking while Kai speaks, Kai stops within about 0.2 s and listens.
4. The correction card and suggestions appear a moment later (they arrive after the voice, not before).

```
[ You: "I go to market yesterday" ]  -> live subtitle
[ Kai (speaking): "Nice! Yesterday you went..." ]  <- you talk -> Kai stops at once
```
The existing "tap mode" (three tappable replies) stays as the fallback.

## 4. How it works (explained simply)
**Analogy:** today is sending voice notes on WhatsApp. The goal is a phone call: one open line, both sides can talk, nobody waits for the other to "finish the file".

**Technical shape**
- Add one new server file `server/voicegw.js` that opens a WebSocket (library `ws` is already a dependency, used in `server/community.js`).
- The phone streams small audio pieces (about 100-250 ms) over that socket.
- The server runs voice-activity detection (VAD = detecting when someone is speaking) and decides end of turn after about 400-600 ms of quiet instead of 1300 ms.
- Server sends audio to a streaming speech-to-text provider and gets partial words back.
- The final text goes to the model with `stream: true`; tokens are cut into sentences with the same `chunkSpeech` rule (`server/tts.js`, must stay identical to `src/lib/voice.ts`).
- Each sentence goes to Mithi TTS (`server/tts.js` `speech()`); audio pieces are pushed back over the same socket and played in order.
- Barge-in (interrupt by talking): the phone detects your voice while Kai plays, stops playback at once and sends `{type:"interrupt"}`; the server cancels the model and TTS work.
- The structured extras (correction, suggestions, newWords, memory) come from a **second, non-blocking** model call after the spoken reply, so the voice never waits for JSON.
- Echo: use the browser echo cancellation already requested in `ensureMic()`; test on real phones with speaker and earphones.

| Item | Proposal |
|---|---|
| Route | `GET /api/voice` upgraded to WebSocket (nginx needs a block like `/api/ws` in `server/DEPLOY.md` section 3) |
| Auth | first frame `{type:"auth", token}` within 5 s (same pattern as `AUTH_MS = 5000` in `community.js`) |
| Frames up | `audio` (binary), `interrupt`, `config` (lang, companion, voice, mode, context, profile) |
| Frames down | `partial` (text), `final` (text), `audio` (binary), `reply_json` (extras), `error`, `done` |
| Limits | max frame 16 KB like calls; one voice socket per account; max 30 s per utterance (same as `maxMs = 30000`); same daily caps via `usage.js` |
| Heads-up (verified) | the `upgrade` handler in `community.js` calls `socket.destroy()` for any path other than `/api/ws`. It must be changed to ignore other paths, or the voice socket will be killed. |

## 5. Decisions the OWNER must make
1. **Which streaming speech-to-text?** Groq Whisper (used today) takes whole files; whether it can stream is to be verified. Options: chunked Whisper (cheap, a bit slower), a provider with true streaming (faster, costs per minute), or a self-hosted model. Recommended: try chunked Groq first, measure; pay for streaming only if clearly better. Cost: unknown, get real prices first (none estimated here).
2. **Build the gateway ourselves, or use a framework (LiveKit Agents, Pipecat, a provider real-time API)?** (general knowledge, not verified today.) Ourselves = full control, fewer new bills, 2-3 weeks. Framework = faster start, new monthly cost, a new server to run. Recommended: our own small gateway first, keep Mithi as the voice.
3. **Is "good enough" 1.5 s, or must it be under 1 s?** Under 1 s may need a nearer server and a faster model. Recommended: ship at 1.5 s p50, improve later.
4. **Hosting region:** voice quality depends on distance to the phone. Decide the server region (India).
5. **Free-minutes impact:** streaming talk uses more AI per minute. Decide the free cap together with FEAT-006.

## 6. Milestones
| # | Milestone | Done when | Files | Smallest useful release? |
|---|---|---|---|---|
| M1 | **Measure first.** Add timing marks (end of speech, STT done, first token, first audio) logged per turn | A log of at least 20 real turns with p50/p95 per step | `src/lib/voice.ts`, `src/lib/api.ts`, `server/index.js` | Yes (everything needs it) |
| M2 | **Cheap wins on the old loop:** end-silence 1300 to about 700 ms (a setting), stream the chat answer, speak the first sentence early | p50 drops by at least 1 s in the M1 numbers | `src/lib/voice.ts`, `server/index.js` | **Yes: first release** |
| M3 | WebSocket gateway skeleton: auth, frames, echo test, nginx block | A test page streams audio up and gets text back | new `server/voicegw.js`, `server/community.js` (upgrade fix), `DEPLOY.md` | No |
| M4 | Streaming STT, streamed LLM, sentence TTS over the socket | Kai speaks the first sentence before the model has finished | `server/voicegw.js`, `server/tts.js`, `server/index.js` (shared `llm`) | No |
| M5 | Barge-in on the phone and cancel on the server | You can interrupt Kai in under 300 ms on a real phone | `src/lib/voice.ts` (new streaming hook), `src/screens/Live.tsx` | No |
| M6 | Switch on by a flag, fall back to the old loop on any error | Flag `voice_stream` per user; old path still works | `src/lib/config.ts`, `Live.tsx` | Yes (safe rollout) |

## 7. The first small step (one week)
- Day 1-2: M1 timing logs (no behaviour change). Run 20 real calls on a phone with a real `GROQ_API_KEY`.
- Day 3-5: M2 cheap wins. Show the owner the before/after numbers.
- Day 5-7: a throw-away prototype WebSocket route that proves partial STT plus token streaming. Measure first-audio time.

## 8. Test plan
- Unit: the sentence cutter stays identical on both sides (add cases; none verified here).
- Automated: a script that plays a recorded WAV into the socket and records timings (like `qa/v4-latency.mjs`).
- Manual, needs a real phone: speaker echo, earphones, noisy room, 4G/3G, Wi-Fi to data switch mid-call, an incoming phone call, screen lock.
- Cannot be checked here: real latency, real provider limits, Mithi streaming behaviour. Needs real keys, a real phone, and 20+ real calls.

## 9. Risks and how to undo
- Echo makes Kai hear itself and "interrupt" itself: headset test, higher VAD threshold, barge-in only after 200 ms of voice.
- Cost per minute rises. Daily caps exist (`DAILY_CHAT=400`, `DAILY_STT=400`, `DAILY_TTS=1200`); count one streamed turn as one chat plus one stt.
- Provider outage: the old path stays; the flag `voice_stream` (server-side, per user, default off) is the kill switch.
- Rollback: flip the flag off; phones fall back to `useConversation` with no app update.

## 10. Production checklist
- Security: auth frame required, origin check like `wsOriginOk` in `community.js`, frame size limit, rate limit new sockets per IP.
- Privacy/DPDP: audio is not stored (keep it so); partial text is not logged; name the streaming provider in the privacy policy.
- Cost: per-user minutes counted by the server, not the phone; alert when daily AI spend passes a number you set (needs FEAT-003 and FEAT-020).
- Performance: one Node process holds many sockets; load test 50 parallel talks before launch.
- Accessibility: keep subtitles; keep tap mode for people who cannot or do not want to talk.
- Failure paths: socket drops, reconnect once, then fall back to the old loop and show the existing calm message ("No answer from Bolo").

## 11. How we will know it worked
- Metric: p50 and p95 "end of speech to first audio" (target p50 under 1.5 s, p95 under 3 s), and average turns per talk.
- Admin panel: **not available yet**. Needs FEAT-003 to store the timings; until then read the log file.
- Secondary: share of talks over 3 minutes; share that used tap mode (should fall).

## 12. Dependencies
- Needs first: none to start M1/M2. For M4 onward it is safer after FEAT-019 (provider layer) and FEAT-003 M1 (timing events).
- FEAT-009, FEAT-012, FEAT-013, FEAT-014 depend on this brief.

## 13. Open questions
- Does Mithi support streaming audio out, or only a whole WAV per sentence? (`TTS-API.md` shows whole WAV responses with `X-Synth-Ms`; streaming is not mentioned. Unverified.)
- Does the Capacitor WebView record at a rate the provider accepts without conversion?
- Should group rooms (FEAT-013) reuse this gateway?

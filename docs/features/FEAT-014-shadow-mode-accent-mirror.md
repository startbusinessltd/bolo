# FEAT-014: Shadow mode and accent mirror

| | |
|---|---|
| **ID** | FEAT-014 |
| **Status** | Not started |
| **Effort** | M (about 6-9 working days; shadow mode alone about 4 days) |
| **Priority** | Medium. A practical, well-known technique (repeat right after the speaker) that fits the existing pronounce quiz. Build shadow mode first; accent mirror needs real audio analysis. |

## 1. In one minute
- Shadow mode: the learner listens to a short line and repeats it in time, like an echo, then hears both voices.
- Accent mirror: the app shows how close the learner's rhythm and melody are to the model voice.
- Users care: it is a fast, low-pressure way to sound more natural, with no conversation needed.
- The business cares: a clear daily exercise that is cheap to run (no AI model needed per turn).

## 2. The problem today
- There is no shadowing exercise. The report suggests reusing the pronounce quiz with slow playback and a waveform (roadmap item 8).
- `src/lib/voice.ts` has what is needed: `speak(text, { rate })` with a playback rate (setting `speed` 0.6-1.2; "Repeat slowly" in `replay()` uses 0.8); `playWav()` drives `outLevel`; `listenOnce()` records the learner and `micLevel` gives live volume.
- `src/screens/parts/QuizVoice.tsx` runs the pronounce quiz: learner says the line, Whisper transcribes (`/api/stt`), and a word match of about 70 percent decides (report C1). That checks words, not sound.
- Mithi voices are cached WAV pieces (`server/tts.js`): a fixed "model line" can be synthesised once and cached, so shadowing has no repeated cost.
- A Mithi-only voice exists for 11 languages (`MITHI_LANGS`); other languages fall back to the phone's own voice, which has no cache or consistent timing.
- Pronunciation scores are text-based today (FEAT-008).

## 3. What the user will see
Before: only "say this sentence" quizzes.
After:
1. Pick a line (from your recent talk's corrections, or a daily set).
2. "Listen": the model voice plays at 0.8x with a waveform.
3. "Shadow": the line plays again and you speak along (or one beat behind); your live level is drawn under the model waveform.
4. "Compare": both recordings play one after the other. A simple meter shows timing match and, with accent mirror, melody (rising or falling) match.

```
Model   ~~^^~~__^^~~
You     ~~^^~~_^^^~~     Timing 82%   Melody 74%
[Again]  [Slower]  [Next line]
```

## 4. How it works (explained simply)
**Analogy:** karaoke for speaking. The words and tune play, you sing along, and the app shows how close your tune was.

**Technical shape**
- Shadow mode needs no server change: fetch the model line from `/api/tts` (cached), play it with `speak`, record the learner with `listenOnce` while it plays (use headphones to avoid echo; on speaker, record only after the line), store both audio blobs in memory for the comparison, then discard them (not saved to disk or server).
- Timing score (phone, cheap): compare the two loudness envelopes (the shapes of volume over time) after aligning the start; a simple correlation gives a 0-100 "rhythm" score.
- Accent mirror (melody): estimate pitch over time on the phone (autocorrelation on the `AnalyserNode` data or a small JS library) for both clips and compare the contours (rising or falling), not absolute pitch (men, women and children differ).
- Real phoneme-level scoring comes from FEAT-008 via `POST /api/pron` (optional upgrade).
- Content: lines come from the learner's own `fixes` (stored in sessions) and a curated daily set (a JSON file shipped with the app).

| Item | Detail |
|---|---|
| New files | `src/screens/Shadow.tsx` (route `/shadow`), `src/lib/shadow.ts` (envelope and pitch helpers), `src/data/shadowLines.ts` |
| Server | none for the first release; later `POST /api/pron` |
| Data | per line: `id`, `text`, `lang`, `level`; result stored as `{ lineId, timing, melody, at }` in the session record (numbers only) |
| Limits | line length up to 12 words; record up to 8 s; 10 lines per set |

## 5. Decisions the OWNER must make
1. **Which languages first?** Recommended: English (the main learning language) and Hindi, both with Mithi voices.
2. **Accent target:** Indian English, neutral, or choice of voices? Recommended: use the companion's voice the learner picked; never tell a learner their accent is "bad", only whether rhythm and melody are close.
3. **Free or Pro?** Cost per use is near zero; recommended free (a retention feature).
4. **Where it lives:** a button on the Recap correction card ("Shadow this line") and a tile on Games. Recommended both.
5. **Headphones required?** Recommended: suggested, not forced.

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | Static shadow screen: listen at 0.8x, repeat, hear your recording, no scores | Works with 10 hard-coded lines on a real phone | new `src/screens/Shadow.tsx`, `src/App.tsx`, `src/screens/Games.tsx` | **Yes: first release** |
| M2 | Waveform view of both clips (model and you) | Two aligned waveforms drawn at 30 fps | `Shadow.tsx`, `src/lib/shadow.ts` | No |
| M3 | Timing score from envelope correlation | Two same-speed readings score high, a late one scores low (automated test with synthetic audio) | `src/lib/shadow.ts` | No |
| M4 | Lines from the learner's own corrections (Recap button) | Tapping on a correction opens shadow with that sentence | `src/screens/Recap.tsx`, `src/lib/store.ts` | No |
| M5 | Melody contour compare (accent mirror) | A flat monotone reading scores lower than a natural one in tests | `src/lib/shadow.ts` | No |
| M6 | Optional phoneme scores through FEAT-008 | Words that were off are marked | `Shadow.tsx`, `server/pron.js` | No |

## 7. The first small step (one week)
- M1 and M2: a simple working screen with 10 lines, no scores. Test echo with speaker versus earphones on two phones.

## 8. Test plan
- Automated: synthetic signals for timing and pitch helpers (pure functions).
- Manual on real phones: speaker echo, earphones, noisy room, different voices (male, female, child).
- Cannot be verified here: scoring fairness for different accents and voices; microphone differences. Needs real learners and a teacher to say whether the scores match their ear.

## 9. Risks and how to undo
- Echo breaks the recording: recommend headphones, offer "listen first, then record" mode.
- Scores that look precise but are rough: label as "rhythm match" and "melody match", not "accent score".
- Rollback: hide the tile with a flag `shadow_off`; the screen is separate and does not touch the talk loop.

## 10. Production checklist
- Security: no new route in M1-M5; audio never leaves the phone.
- Privacy/DPDP: recordings are not stored or uploaded; say so on the screen.
- Cost: model lines are cached in `tts-cache` (150 MB limit, `TTS_CACHE_MB`); a fixed set of lines is few.
- Performance: pitch tracking on the main thread can jank; use `requestAnimationFrame` sparingly or a Web Worker.
- Accessibility: provide a no-waveform mode (listen, repeat, then a spoken "close" or "try again"); large buttons.
- Failure paths: no mic -> "Listen only" mode; TTS down -> the device voice (timing score disabled).

## 11. How we will know it worked
- Metrics: shadow sessions per week per active user, average timing score change over 10 sessions, return rate of shadow users.
- Admin panel: **not available yet** (needs FEAT-003 events `shadow_done`).

## 12. Dependencies
- Needs first: none for M1-M5. FEAT-008 for phoneme scoring. FEAT-004 for translated instructions.

## 13. Open questions
- Does Android WebView give clean per-frame microphone data while audio plays on the speaker? (Needs a device test.)
- Is the existing pronounce quiz screen a good base, or a clean new one?

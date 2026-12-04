# FEAT-022: Phase 3 "more advanced" (honest pronunciation, FSRS review, talk-over Kai, server memory, offline start)

| | |
|---|---|
| **ID** | FEAT-022 |
| **Status** | Built, waiting for owner review (branch `phase3-advanced`; Parts 1, 2, 4, 5 committed there, Part 3 and final fixes not committed) |
| **Effort** | L (five parts, each about 1-3 days) |
| **Builds on** | FEAT-008 (pronunciation brief), FEAT-001 (voice loop), FEAT-010 (memory brief), FEAT-021 (beginner path), FEAT-002 (MySQL) |
| **Switches** | `PRON_PROVIDER` (server, default off), `MEMORY_SERVER` (server, default on), `VITE_BARGE_IN` (app build, default on; the phone still falls back to tap), localStorage `bolo-barge-in` = `off` (one phone) |

## 1. In one minute

A tech review found six weak spots. Phase 3 fixes five of them:

1. **Pronunciation score is not real.** The analysis model only reads the transcript. Now the score comes from what the speech service *heard*: how sure it was about each word, and whether the word matches the sentence the learner was asked to say.
2. **Word review is fixed boxes** (0/1/3/7/16/35 days) and **mistakes are never re-scheduled**. Now every word card and every mistake (a missed lesson item, a tutor correction) gets an FSRS schedule. "Fix my mistakes" shows what is due.
3. **Kai can only be interrupted by a tap.** Now the mic keeps listening while Kai talks, and an on-phone voice detector (Silero VAD, no internet needed) stops Kai when the learner starts speaking. Weak phones keep the tap.
4. **Memory is phone-only** (30 facts, the first 8 sent). Now it is kept per account on the server (JSON file or MySQL), tidied over time, and only the facts that fit the topic are sent. 13-17 accounts keep no personal details. Erase and export include it.
5. **Nothing works offline.** Now the first beginner units, their lessons and their audio can be saved on the phone; progress made offline waits in a queue and is sent later.

Out of scope: the sixth finding is covered by other phases. No paid service is signed up for.

## 2. The problem today (real files)

| Part | Today | File |
|---|---|---|
| 1 | `/api/analyze` asks the model for `pronunciation` and a `heat` list from text only; `/api/stt` returns text only (`response_format: json`) | `server/index.js` analyze route; `server/ai/index.js` `sttOne` |
| 1 | Lesson say steps and the pronounce quiz pass on fuzzy text match; Whisper "fixes" mumbled words, so they pass | `src/screens/parts/LessonSteps.tsx`, `QuizKit.tsx` |
| 2 | `BOX_DAYS = [0,1,3,7,16,35]`, a wrong answer sends the card to box 0 | `src/lib/store.ts` `reviewVocab` |
| 2 | Missed lesson items are a flat list (newest 40); corrections from talks are never practised | `store.ts` `noteMiss`, `course.misses` |
| 3 | Interrupt = tap only; speech is found by a loudness threshold | `src/lib/voice.ts` `interrupt`, `listenOnce` |
| 4 | `memory: string[]` (30 kept, 8 sent, newest first) | `store.ts` `addMemory`, `tutorProfile` |
| 5 | Lesson fills cached only after first open (non-English); TTS audio only in a memory map (lost on restart) | `src/lib/course/loader.ts`, `voice.ts` `ttsCache` |

## 3. What the learner will see

1. After saying a sentence in a lesson, each word is green / amber / red, and a red word says "not clear" even when the text matched. The talk summary's pronunciation number is shown only when it was measured, with "based on how clearly the speech service heard you".
2. "Fix my mistakes" on the path shows a count of items **due today** (words missed in lessons, and sentences Kai corrected). A right answer pushes the item further out; it leaves the list once it is well learned. Word cards show "next review in N days".
3. In a call, the learner can just start talking while Kai speaks: Kai stops and listens. On a weak phone, nothing changes (tap).
4. Kai remembers things across phones; a 13-17 learner sees no remembered personal facts.
5. Path screen: "Save for offline" for units 1-2 (size shown, about 2-6 MB). Offline, saved lessons play with sound, and the stars/XP are sent when the internet is back.

## 4. How it works

### Part 1: honest pronunciation
- **Step 1 (built, on):** `/api/stt` asks the provider for `verbose_json` with word timestamps. The result is turned into `words: [{ w, start, end, p }]`. `p` is the provider's per-word probability when it gives one (faster-whisper, whisper.cpp, Deepgram-style), otherwise it is worked out from the segment's `avg_logprob` and `no_speech_prob` plus word speed (a word squeezed into under 60 ms or stretched past 1.5 s is less sure). When the app sends `target` (the sentence the learner should say), the server aligns heard words to target words (edit distance per word) and returns `pron: { score, words: [{ w, s, p, heard }] }` with `s` 0 = good, 1 = unclear, 2 = wrong / missing. A word that matched the text but has low `p` gets `s = 1`: this is the mumbled-word case.
- Talks: each user turn's word confidences are kept with the turn (numbers only, never audio). `/api/analyze` computes `pronunciation` and `heat` from these measured words; the model no longer invents them. No measured words = no pronunciation number (honest).
- Honest wording: this is "how clearly the speech service heard you", not a per-sound accent score.
- **Step 2 (designed, off):** `PRON_PROVIDER` = `azure` | `speechace` | `off` (default off). A small adapter `server/pron/` calls the provider with the audio and the target, maps its phoneme scores to our `{ w, s, p, sounds: [{ ph, score }] }` and adds an Indian-English hints table (v/w, z/j, th/t-d, sh/s). Keys only from environment variables. Options and costs for the owner: `docs/features/FEAT-022-pron-providers.md`.

### Part 2: FSRS review
- `src/lib/srs.ts`: FSRS-5 with the published default weights (no dependency). Card: `{ s, d, reps, lapses, last, due, state }`. Grades: again / good (tap and voice only, so two buttons; "easy" when right first try and fast in a lesson).
- Word cards: `box` is kept (older app versions and older servers read it) and now means "rough bucket" worked out from stability. Migration: an old card with `box` b and `due` gets `s = [0.4,1,3,7,16,35][b]`, `d = 5`, `reps = b`, `due` kept. Runs on load (store `merge`) and on cloud merge; safe to run twice.
- Mistakes: `course.misses[]` items gain an optional FSRS card; tutor corrections become `fixes[]` (`{ id, wrong, right, note, at, card }`, newest 60). "Fix my mistakes" = due misses + due fixes (say the right sentence, scored with Part 1). Graduation: stability ≥ 21 days after a right answer → removed.
- Cloud: `server/userdata.js` keeps the new fields (cut to type and size); merge picks the card with the newer `last` review.

### Part 3: talk over Kai
- `src/lib/vad.ts`: Silero VAD (v5 ONNX, about 2 MB) run by `onnxruntime-web` (WASM, files copied into the app at build time so it works offline). Only loaded once a call starts.
- While Kai speaks, the mic stays open (echo cancellation and noise suppression already on). The VAD runs on 32 ms frames; speech probability above 0.6 for about 250 ms (and not explained by Kai's own voice level) = barge-in: Kai stops, the stream is cut (as a tap does), and recording starts at once with the frames already heard kept.
- Fallback to tap: no WebAssembly, model failed to load, phone memory under 3 GB or fewer than 4 cores, or frames taking too long. Switch: `VITE_BARGE_IN=0` at build or `bolo-barge-in=off` on a phone.

### Part 4: learner memory on the server
- `server/memory.js` + repository (`server/db/repos/memory.js`, migration `004_create_learner_memory.sql`; store name `memory` in `DB_STORES`). Per account: up to 60 facts `{ id, text, topic, at, uses }`.
- Write: `/api/chat` reply `memory` is saved on the server (not only on the phone); exact and near duplicates are merged. Over 40 facts → the oldest little-used ones are summarised into a few by the model (`task: plan`), or simply the oldest dropped when the model is off.
- Read: the tutor prompt gets up to 8 facts chosen by word overlap with the topic / last turns, then newest.
- 13-17 (`isMinor`): nothing is saved, nothing is sent, the existing facts are deleted on the first call after the age is known.
- Erase (`server/erase.js` ERASERS) and export (`/api/account/export` `memory`). The phone's `memory` list is shown and can be deleted as before; deleting syncs to the server (`DELETE /api/memory/:id`).

### Part 5: offline beginner path
- `src/lib/offline.ts`: "Save for offline" downloads units 1-2 (8 lessons): lesson fills (non-English target from the server) and the TTS audio of every word, phrase and fixed Kai line in the learner's voice. Audio goes in the browser Cache Storage (`bolo-audio-v1`), lessons in the existing lesson cache. The size is shown first; it is refused when the phone reports under 200 MB free (`navigator.storage.estimate`). An LRU cap (40 MB) and a "Remove offline lessons" button.
- `fetchTts` reads the Cache Storage first, so saved audio plays offline.
- Progress: lessons already save stars locally and owe XP through the outbox (`owed.ts`); the cloud document syncs when online. New: the course path does not need the server to open, and a banner says "Offline: your progress will be sent later".

## 5. Decisions the OWNER must make
1. Pronunciation provider for Step 2 (or none): see `FEAT-022-pron-providers.md`.
2. OK to add about 6 MB to the APK for on-phone voice detection (Part 3)? (measured: 17.2 MB unpacked in `dist/vad/`, about 6 MB zipped; not yet checked in a real APK)
3. How many units to offer offline (built: 2 units = 8 lessons, needs 200 MB free, audio kept under 40 MB).
4. Offline lessons earn no lesson XP today: the XP ticket needs the server, so a lesson finished offline sends `NO_TICKET` and only its new-word XP arrives later. Give offline lessons XP on reconnect (needs a server change), or keep it as is?

## 6. Milestones (one commit each)
| M | What | Main files | Test |
|---|---|---|---|
| M1 | STT word confidence + target scoring, analyze from measured words, lesson word colours | `server/ai/index.js`, `server/pron.js`, `server/index.js`, `src/lib/api.ts`, `LessonSteps.tsx`, `Recap.tsx` | `qa/v8-pron.mjs` |
| M2 | Pron provider design (off) + owner doc | `server/pron/`, `FEAT-022-pron-providers.md` | `qa/v8-pron.mjs` (switch off = no call) |
| M3 | FSRS cards, migration, mistakes + corrections in "Fix my mistakes" | `src/lib/srs.ts`, `store.ts`, `cloud.ts`, `server/userdata.js`, `Lesson.tsx`, `LearnPath.tsx` | `qa/v8-srs.mjs` |
| M4 | Voice barge-in with Silero VAD, tap fallback | `src/lib/vad.ts`, `voice.ts`, `vite.config.ts`, `public/vad/` | `qa/v8-bargein.mjs` |
| M5 | Server memory (JSON + MySQL), minors, erase, export | `server/memory.js`, `server/db/repos/memory.js`, migration 004, `erase.js`, `account.js` | `qa/v8-memory.mjs` (+ `v6-db`, `v6-erase-all`) |
| M6 | Offline beginner path | `src/lib/offline.ts`, `loader.ts`, `voice.ts`, `LearnPath.tsx` | `qa/v8-offline.mjs` |

## 7. Test and undo
- Every part has its own `qa/v8-*.mjs` suite (ports 8950-8979) and the touched v6/v7 suites must still pass.
- Undo: Part 1 old behaviour = the app ignores `pron`, the analyze route falls back to "not measured"; Part 3 = `VITE_BARGE_IN=0`; Part 4 = `MEMORY_SERVER=0` (the phone list is sent as before); Part 5 = the button is not shown. Part 2 keeps `box` and `due`, so an older app still reads every card.

## 8. How we know it worked
- Pronunciation: share of talks with a measured score; learners who replay a red word.
- Review: words reviewed per active learner per week; share of "Fix my mistakes" items that graduate in 30 days.
- Barge-in: `voice_turn` events with `cut` by voice vs tap.
- Offline: lessons finished while offline (owed events sent later).

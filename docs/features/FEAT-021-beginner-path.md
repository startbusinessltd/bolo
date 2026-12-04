# FEAT-021: Start from zero (Level 0 beginner path)

| | |
|---|---|
| **ID** | FEAT-021 |
| **Status** | Briefed (2026-12-04) → In build |
| **Switches** | `VITE_BEGINNER_PATH` (app build, default ON); `COURSE_AI` (server, default ON; `off` stops only AI lesson writing) |
| **Reference** | Owner: "kids ke liye Duolingo reference, usse best karo". We take the genre mechanics, not Duolingo's identity. |

## 1. Brief

**Problem.** Bolo assumes the learner can already talk:

- Someone who knows nothing faces a 90-second spoken level check they cannot do.
- If they skip it, the level stays unmeasured, and the tutor prompt then quietly treats them as B1 (`server/index.js` tutorSystem: `|| 'B1'`).
- There is no course and there are no can-do goals (Analysis-3 P8 and P9).

**Who.** Complete beginners aged 13 and up, and adults (for example a parent learning English). Any of the 16 languages. Explanations come in the learner's explain language.

**Success number.** At least 40% of the learners who tap "I'm completely new" finish all of Unit 1 within 7 days.

- Measured from `quiz_finished` events whose `id` starts with `l0-`.
- No new counter is needed.
- The baseline today is 0.

**In scope:**

- The "I'm completely new / मैं बिल्कुल नया हूँ" choice on the level check.
- A Home card "Start from zero", shown when the level is unmeasured or A1.
- A unit path: 10 units × 4 lessons of 3-5 minutes each, and a talk with Kai at the end of every unit.
- Lesson steps that use only tap and voice.
- Rewards and progress:
  - stars and a "Perfect run" replay;
  - XP, streak and the daily goal;
  - new words go into the word cards;
  - a "Fix my mistakes" lesson;
  - a weekly "What you learned" card.
- Content: a built-in, reviewed English course, and AI-written draft lessons for the other 15 languages, with an honest "did not load / try again" when that fails.
- Kai's slow beginner mode.

**Out of scope:**

- Hearts or lives, and leagues.
- Sharing the weekly card.
- Courses for A1 and above, and a certificate.
- Offline packs.
- An admin review tool for the AI drafts.
- Translating the rest of the UI.
- Changing `levelFromXp`.
- The general "unmeasured level means B1" default outside beginner mode (a separate small fix).

## 2. Better than the reference

These are genre mechanics with Bolo's own twist. We do not copy Duolingo's mascot, names, art, colours, sounds or layouts.

| Mechanic | Bolo twist | M |
|---|---|---|
| Unit path, nodes light up | Sky-styled path; Kai's orb sits on the current node and speaks the can-do line | M6 |
| Bite-size lessons | 3-5 min, with **at least 2 speaking steps in every lesson** | M5 |
| Instant feedback | Our own Web Audio tones, haptic, a spring animation, and Kai saying "Shabash!" | M5 |
| XP / streak / daily goal | The existing server XP (game ticket) and the existing daily-goal ring | M4, M6 |
| Celebration | The existing Celebration overlay, with stars and the words just learned | M5 |
| Mistakes review | "Fix my mistakes", built from the learner's own misses | M8 |
| Spaced review | The existing word cards | M5 |
| Perfect replay | "Perfect run": 3 stars, and a gold ring on the node | M8 |
| Hearts / lives | **None.** A wrong answer shows the right one, and the item comes back later. Nothing blocks learning. | M5 |
| Real conversation | A unit-end talk with Kai: TTS rate 0.8, mostly the explain language, one new word per turn | M7 |
| Indian contexts | Chai, roti, auto-rickshaw, cricket, Diwali/Eid/Holi, rupees, shown as emoji | M2 |
| Explain language | Hindi + English built in; other explain languages are AI drafts | M2, M3 |
| Parent card | "This week: 6 lessons, 23 new words, 14 min speaking": real numbers only, with an honest zero state | M8 |

**Kid-friendly UI rules:**

- Tap targets of 56 px or more.
- Step text of 20 px or more.
- One instruction line per step.
- Emoji at 64 px or more.
- Light and dark themes.

## 2b. Illustrations for kids (owner request, 2026-12-04)

The owner wants real pictures for every word, like the reference app has, instead of emoji only.

- **Style:**
  - Bolo's own original style, never the reference app's characters, mascot or art.
  - Flat, rounded and friendly, using the Sky palette.
  - Indian everyday context.
  - One consistent set, with Kai and a small family of characters appearing again and again.
- **Contract:**
  - A concept can have an optional `image` field. The file lives at `app/public/course/img/<conceptId>.webp`, is 512×512 and about 30-60 KB.
  - The emoji stays as the fallback: if the image is missing or fails to load, the emoji shows.
  - Alt text is the meaning in the explain language.
  - In "pick the picture" steps the four choices are pictures; the phrase steps show a scene picture for the whole unit.
- **Size:**
  - About 149 word pictures plus 10 unit scenes.
  - At about 40 KB each that is roughly 6-7 MB. This roughly doubles the APK size.
  - Alternative: download the pictures per unit on first use and cache them.
- **Production:** the owner decides how the pictures are made: AI-generated (paid credits), an illustrator, or a licensed pack. The lesson player supports pictures from day one, and emoji are used until the pictures exist.

## 3. Decisions

- **D1: content is a language-neutral skeleton plus a fill for each language.**
  - `skeleton.json` holds the concepts, each with a fixed emoji and an English gloss.
  - The English fill is reviewed; the other languages are filled by AI.
  - The server reads the same file.
- **D2: a new `POST /api/course/lesson` route in `server/course.js`.**
  - The server builds the prompt; the phone sends no prompt text.
  - The server validates the answer's shape and script, runs the safety check, and caches the result.
  - `COURSE_AI=off` is the undo.
- **D3: two caches.**
  - Server: a shared file cache at `DATA_DIR/course-cache/<skelVer>/<lang>-<explain>-<lessonId>.json`. It holds no personal data.
  - Phone: localStorage `bolo-course-cache-v1`, capped at 60 lessons / 400 KB, and **not** in the cloud document.
- **D4: progress lives in the store field `course` and syncs in the cloud document.**
  - XP goes through the existing game ticket: `startGame('l0-<lessonId>')` plus `owe({kind:'quiz'…})`.
  - `progress.js` does not change.
- **D5: the streak comes from a new `markActive(seconds)`.** Lessons do not call `addSession`, because its 60-item cap would push out real talks.
- **D6: beginner tutor mode is `mode:'beginner'` plus `context`.**
  - `server/beginner.js` exports `beginnerRules()`.
  - The level is "A0", and `memory` is forced to null (no personal facts are stored).
  - The voice option `rate` is 0.8.
- **D7: speaking is scored leniently.**
  - A word passes with an edit distance of 1 or less (5 letters or fewer), otherwise 2 or less.
  - A phrase passes with `scoreSpeech` of 50 or more.
  - Romanised text is accepted for non-Latin scripts.
  - After 3 tries the learner hears "Good try!", the lesson moves on, and the item is recorded as a miss.
  - With no microphone, the step becomes "Listen and repeat".
- **D8: an old server returns 404 on `/api/course/*`.** The app handles it locally with an honest "needs a server update" message. English works fully on an old server.
- **D9: text.** UI chrome uses new keys in `locales/en.ts` and `hi.ts`. Course text lives in the data files.

## 4. Contract

### Skeleton (`src/lib/course/skeleton.json`, `v:1`)

- `units[10]` = `{id:'u01', emoji, titleGloss, canDoGloss, lessons[4], talk:{goalGloss, conceptIds[]}}`
- `lesson` = `{id:'u01l1', titleGloss, concepts[3-5]:{id, emoji, gloss, kind:'word'}, phrases[1-2]:{id, gloss, tiles:2..4}}`

### Lesson fill (built-in or AI)

`{lessonId, lang, status:'reviewed'|'draft', words:[...], phrases:[...]}`

- Each word: `{id, text 1-40, roman? 0-40, meaning: Partial<Record<LangCode, 1-80>>}`
- Each phrase: `{id, tiles: string[2-4] (1-24 each), distractors[0-2], meaning}`

The phone derives the steps, always in the same way:

1. For each word: hear it, pick its emoji from 4, then say it.
2. For each phrase: build it from tiles, then say it.
3. A recap at the end.

### `POST /api/course/lesson`

- **Who may call:** signed-in users only.
- **Limits:**
  - `limit('course', 20)` per minute.
  - The daily `other` allowance is charged only on a cache miss.
- **Body:** `{lang, explain, lessonId}`
  - `lang`: one of the 15 non-English languages, or `en` only when `explain` is neither `en` nor `hi`. In that case only the meanings are generated.
  - `explain`: must be in `EXPLAIN_LANGS`.
  - `lessonId`: must exist in the skeleton.
- **Replies:**
  - 200 `{ok:true, lesson, status:'draft', cached}`
  - 200 `{ok:false, reason:'AI_FAILED'|'REFUSED'|'OFF'}`
  - 400, 401 or 429
- **Validation:**
  - The ids and counts match the skeleton exactly.
  - The text uses the right script for the language.
  - For Latin-script languages, no more than 30% of the words may equal the English gloss.
  - `unsafeAnswer` must be false.
- **Model use:** one try, plus one retry if validation fails. Up to 1400 tokens, 20 s per try.
- **Cache:** atomic writes, at most 5,000 files.
- **Test hook** (`BOLO_TEST_LLM=stub`, not in production): `es` returns a valid lesson, `fr` returns junk, `de` throws an error.

### Store `course` (synced; server `cleanCourse` in `userdata.js`)

`{v:1, chosen, done: Record<lessonId,{stars 0-3, perfect, at, secs 0-1800}>, talks: Record<unitId, at>, misses:[{l,i,at}] (cap 40)}`

- Ids must match `/^u\d\dl\d$|^u\d\d$/`.
- The worst case is about 6 KB.
- When two phones merge, the higher stars and the newer `at` win, and the misses are combined.

### Beginner prompt

- Kai's reply is at most 2 short sentences, mostly in the explain language.
- Each reply has exactly one new target word, said more than once.
- Kai asks the learner to say a word or a short phrase.
- `suggestions` holds 3 words from the unit.
- `teach` and `memory` are null.

### Files and routes

- **New app files:**
  - `src/lib/course/{skeleton.json, types.ts, en-u01-05.ts, en-u06-10.ts, progress.ts, loader.ts, feedback.ts}`
  - `src/screens/{LearnPath, Lesson, UnitTalk}.tsx`
  - `src/screens/parts/{LessonSteps, PathParts, WeekCard}.tsx`
- **New server files:** `server/{course.js, beginner.js}`
- **New tests:** `qa/v7-*.mjs`
- **Routes:** `/learn`, `/learn/:lessonId`, `/learn/talk/:unitId` (all behind Gate).

## 5. English Level 0 syllabus

| Unit | Title | Can-do | ~Words |
|---|---|---|---|
| 1 | Hello! | I can say hello, thank you and goodbye. | 10 |
| 2 | About me | I can say my name, my age and my city. | 10 |
| 3 | Numbers 1-20 | I can count to 20 and say how many rupees. | 20 |
| 4 | My family | I can name the people in my family. | 12 |
| 5 | Chai and food | I can ask for chai, roti and water. | 14 |
| 6 | My home | I can name things in my home. | 14 |
| 7 | My day | I can say what I do every day. | 12 |
| 8 | Going out | I can take an auto, go left or right, and pay. | 12 |
| 9 | Simple questions | I can ask what, where, how much and when. | 10 |
| 10 | Festivals and feelings | I can say how I feel and talk about Diwali, Eid or Holi. | 12 |

In total: about 126 words, 40 lessons and 10 talks. The Hindi meanings are an AI draft and must be reviewed by a Hindi speaker.

## 6. Milestones (one writer per file)

| # | Milestone | Owns | Depends | Done when |
|---|---|---|---|---|
| M1 | Switch, skeleton, types | `src/lib/config.ts`, `src/lib/course/skeleton.json`, `types.ts`, `qa/v7-course-content.mjs` | — | Skeleton is valid: 10 × 4, unique ids |
| M2a | English units 1-5 | `src/lib/course/en-u01-05.ts` | M1 | Content check passes |
| M2b | English units 6-10 | `src/lib/course/en-u06-10.ts` | M1 | Same |
| M3 | Server | `server/course.js`, `server/beginner.js`, `server/index.js` (mount + tutor hook), `.env.example`, `qa/v7-course-api.mjs` | M1 | API script green |
| M4 | Progress and sync | `src/lib/store.ts`, `src/lib/course/progress.ts`, `src/lib/cloud.ts`, `server/userdata.js`, `qa/v7-course-sync.mjs` | M1 | Two-phone merge works; an old server is safe |
| M5 | Lesson player | `Lesson.tsx`, `parts/LessonSteps.tsx`, `course/loader.ts`, `course/feedback.ts`, `src/lib/api.ts` | M2a, M4 | An English lesson can be finished by tap; XP and word cards are updated |
| M6 | Path, entry points, routes | `LearnPath.tsx`, `parts/PathParts.tsx`, `Assessment.tsx`, `Home.tsx`, `App.tsx`, `locales/en.ts`, `locales/hi.ts` | M5 | "I'm new" → Home card → path; with the flag off, everything is hidden |
| M7 | Unit talk with Kai | `UnitTalk.tsx`, `src/lib/voice.ts` (`rate`) | M3, M6 | The talk works with the stub; when the AI is down, there is an honest message and the unit still completes |
| M8 | Week card, mistakes lesson, Perfect run | `parts/WeekCard.tsx`; `Home.tsx` and `LearnPath.tsx` after M6 | M6 | The numbers match a recount; misses get cleared |
| M9 | QA and docs | `qa/v7-beginner-ui.mjs`, `CHANGELOG.md`, `docs/CODE-MAP.md` | all | Every test is green |

**Shared with FEAT-007, sequenced by the main assistant:**

- `src/lib/store.ts`
- `src/App.tsx`
- `server/index.js` (the tutor hook sits next to the minors line)
- `server/userdata.js`
- `src/lib/api.ts`
- `src/locales/*`

## 7. Test plan

Ports:

- 8884: course API
- 8888: sync API and the browser test's API
- 8889: Vite

Every test uses a fresh temp `DATA_DIR` and runs with `BOLO_TEST_LLM=stub`.

- **`v7-course-content`:** every concept has an emoji, text, and `en`/`hi` meanings; tiles are 2-4; no duplicates.
- **`v7-course-api`:**
  - Bad requests: 401, and 400 for bad inputs.
  - `es` returns a draft, then `cached` on the next call, and the cached call is not charged.
  - `fr` and `de` return `ok:false`.
  - The `COURSE_AI=off` switch works, the 429 limit works, hostile bodies are rejected, and the cache stays inside `DATA_DIR`.
- **`v7-course-sync`:** cleaning, the 600 KB cap, the merge, and an old server.
- **`v7-beginner-ui`** (headless Edge at 360 px, light and dark, `en` and `hi`):
  - The "I'm new" button is 56 px or more.
  - An English lesson can be finished by tap.
  - Stars appear, and the word cards are updated.
  - The week card matches the store.
  - A Spanish learner whose lesson fails sees "did not load", never English.
  - A 404 shows the update message.
  - No text overflow and no console errors.
  - With the flag off, everything is hidden.
- **Also re-run:** typecheck, build, v6-honesty, v6-i18n, v6-userdata, quizbank-check.

**Cannot be verified here:**

- STT on single words, children's voices and Indian accents.
- The phone voice for es/fr/de/ja/ko/ar.
- The quality of the AI drafts (needs a native review).
- The Hindi review of the English course.
- Real learning outcomes.
- Smoothness on low-end phones.

## 8. Risks

1. **STT is weak on single words and children's voices.** Mitigation: lenient matching, 3 tries, nothing blocks, and a tap fallback.
2. **Wrong AI lessons.** Mitigation: a "Draft" badge, the cache can be purged, `COURSE_AI=off`, and never falling back to English.
3. **Minors.**
   - The audience depends on FEAT-007.
   - Beginner mode stores no memory.
   - "About me" is only practised, never saved.
4. **AI cost.** Thanks to the shared cache, each language pair costs about 40 calls in total.
5. **Word-card cap.** The cap is 300 cards, and the path adds about 126.
6. **Merge clashes with FEAT-007 in shared files.** Mitigation: one writer at a time.

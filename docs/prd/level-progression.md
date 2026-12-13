# Level-based learning plans (20 / 30 / 45 days)

Status: **approved and built (2026-12-13), `LEVELS_ON` off. Tested on a computer with stub AI; not on a real phone, microphone or AI, and not deployed.**
Date: 2026-12-13. Paths are under `app/`.

## 1. What exists today

| Area | Today |
|---|---|
| Plans | `p20` (20 days, 45-60 min/day), `p30` (30, 30-45), `p45` (45, 30). `server/learning/content/programs/*.json`, day themes in `content/days/en/` |
| Day blocks | warm-up, vocabulary, listening, grammar, speaking, role-play, wrap-up (p30 no grammar; p45 no warm-up or grammar, optional extra). Quizzes are exercises inside blocks |
| Required | Only speaking and role-play |
| Tests | Milestones: p20 days 5/10/15/20; p30 6/13/17/20/30; p45 9/18/27/36/45. Per-skill targets 60-75 |
| Gates | p20, p30 soft (never block). p45 hard (blocks after a failed test only) |
| Weakness data | topic mastery, skill scores, error patterns, spaced revision, planner rules: all rule-based |
| Storage | MySQL: `enrollments`, `enrollment_days`, `day_blocks`, `enrollment_gates`, `assessments`, `topic_mastery`, `revision_items` |
| Screens | `src/screens/journey/*` (server state only, nothing cached offline) |
| Switches | `PROGRAMS_ON`, `LEARNER_ON` are off; all content is `draft`. The live server does not have these APIs |

Problems that a level system must fix:
1. A later day can be opened by address, and started without finishing earlier days.
2. Speaking and role-play can be completed **with no speech**.
3. Block completion needs no minimum answers.
4. Speech text and timings come from the phone, so the server cannot prove the learner spoke.
5. The final can stay locked for p45 learners with credited or missed days, because only days done are counted.
6. A second lesson day on the same date, or being 2 days behind, is blocked (calendar rule).

Reused as they are: lessons, exercise player, tutor chat, assessment engine, revision, planner, celebration parts, progress bar and ring.
The other learning areas (`/learn`, `/path`, `/plan`) are separate and are not touched.

## 2. Level mapping (5 lesson days = 1 level, by day number)

**p20**

| Level | Days | Name | Hindi |
|---|---|---|---|
| 1 | 1-5 | Foundation | बुनियाद |
| 2 | 6-10 | Daily Life | रोज़मर्रा की ज़िंदगी |
| 3 | 11-15 | Real Situations | असली स्थितियाँ |
| 4 | 16-20 | Confidence and Conversation | आत्मविश्वास और बातचीत |

The name "Confidence & Fluency" is changed because the app does not claim fluency.

**p30**

| Level | Days | Name | What it covers |
|---|---|---|---|
| 1 | 1-5 | First Words | greetings, about me, introduction, word order, things and places |
| 2 | 6-10 | Family and Routine | family, review, daily routine, time |
| 3 | 11-15 | Asking, Food and Shopping | questions, food, shopping, listening for key words |
| 4 | 16-20 | Getting Around | pronunciation, listening lab, directions, health, travel and hotel |
| 5 | 21-25 | Past, Plans and Opinions | photo review, past, future, opinions, phone |
| 6 | 26-30 | Real Conversations | open talk, work and study, repair, mock, final |

**p45**

| Level | Days | Name | What it covers |
|---|---|---|---|
| 1 | 1-5 | Hello and About Me | greetings, numbers, introduction, this and that |
| 2 | 6-10 | Family and Routine | family, routine, stage check, questions |
| 3 | 11-15 | Everyday Places | food, shopping, directions, transport, health |
| 4 | 16-20 | Past and Opinions | phone, past, stage check, describing, opinions |
| 5 | 21-25 | Telling Stories | future, stories, follow-up questions, connected speech |
| 6 | 26-30 | Interviews and Work | comparing, stage check, interviews, workplace |
| 7 | 31-35 | Speaking at Work | group discussion, presentations, customers, advice |
| 8 | 36-40 | Problems and Debate | stage check, travel problems, new city, debate |
| 9 | 41-45 | Advanced Talk and Final | explaining, misunderstandings, news, mock, final |

Hindi names for p30 and p45 are written during the build and reviewed with the content.
Extra rows (welcome-back, mini check, repair day) belong to the level of the lesson day they sit next to and never count as one of its five.

## 3. Completion and unlocking

A level is **passed** only when the server sees all of these:
1. **Lessons and practice:** vocabulary, listening and grammar blocks of its days are complete, with every exercise answered. Accuracy and attempts are stored.
2. **Speaking:** speaking and role-play blocks each have real spoken turns (at least 5 words and 1.5 s of speech; the minimum turn count comes from the block's target).
3. **Checkpoint:** overall score of 70 or more (`LEVEL_PASS_PCT`, per plan override). It opens only after 1 and 2.

Warm-up, wrap-up and extra blocks stay optional. A high score never replaces 1 or 2.

- Level 1 is open. Level N+1 opens when level N is passed. A passed level never goes back.
- The server checks this on **every** day, block and checkpoint request. A locked day answers `403 LEVEL_LOCKED` and returns no lesson content.
- **Fail:** the learner gets a revision set made only from the weak topics and mistakes, plus one short talk with the tutor. The retry opens when the revision is done. Lessons already mastered are not repeated.
- The last level's checkpoint is the plan's existing final test.
- The old per-plan milestones stay for enrolments already running; in the level system the level checkpoints take their place.

**"Speaking" honesty:** when the app uses the server's speech-to-text, the server will issue a short signed receipt with the text, and the speaking turn must carry it. When a phone uses its own speech recognition, the server cannot prove it; such turns are marked "not verified". Pronunciation is shown only when audio was really measured.

## 4. Database and API changes

**Migration `046_level_progress`** (new table only; no existing table changes):
`level_progress(enrollment_id, level_no, status locked|current|passed, attempts, best_score, last_scores JSON, revision JSON, source earned|migrated, passed_at, updated_at)`, unique on `(enrollment_id, level_no)`.
Checkpoint attempts use the existing `assessments` table with key `level-N`.

**API** (all need sign-in, 18+, ownership):

| Route | Purpose |
|---|---|
| `GET /api/enrollments/:id/levels` | levels, days, status, what is pending, scores, weak areas, next action |
| `POST /api/enrollments/:id/levels/:n/checkpoint/start` and `/submit` | the test; refuses with `REQUIREMENTS_PENDING` |
| existing day and block routes | add the level check (`LEVEL_LOCKED`) |

Duplicate protection: unique level row, versioned assessment submit (exists), request ids (exist).
New switch `LEVELS_ON` (default off). Off = today's behaviour, no data deleted.

**Adaptive revision:** uses stored mastery, mistakes, hesitation and listening results. No new AI call for progress; AI is used only for the speaking rubric (already there) and when the learner asks for extra practice.

## 5. Existing learners

The live server has none of this, so only test data exists. The backfill is still written:
- Runs once per enrolment, when its levels are first read; safe to run again.
- A level whose five lesson days are done or credited, with no failed test inside it, becomes `passed (migrated)`, without a score.
- Otherwise it is `current` or `locked`; finished blocks stay finished, so a half-done day continues where it was.
- Missed or merged days count as not done. Earlier results stay in their tables.
- Rollback: set `LEVELS_ON=0`; if needed drop `level_progress`. Take a database backup before the migration.

## 6. Screens

- The roadmap screen becomes the **level journey**: a path of level cards: completed (tick and score), current (highlighted, **Continue learning**), locked (lock and what opens it), failed (revision and retry).
- Level page: goals, its five days, progress bar, pending items, checkpoint status, weak areas, next step.
- After passing: celebration, result, what was achieved, next level button.
- Home card shows the current level and Continue.
- Reuses the progress bar, ring, sheet and path node parts. All text in Hindi and English. Fits 360 px.

## 7. Testing

- `qa/v20-levels.mjs` on a real MySQL database and a real server: new learner; locked access by API for day, block and checkpoint; lessons alone do not unlock; speaking without speech does not count; pass unlocks; fail does not; revision then retry; duplicate submits; plan switch keeps progress apart; sign-out and sign-in; a second device; backfill of half-done enrolments; `LEVELS_ON=0`.
- `qa/v20-ui-levels.mjs` in a real browser, both languages.
- Existing `v19` suites stay green.
- Still needs a person: a real phone, real microphone, real AI scoring, content review.

## Build order (after approval)
1. Migration and level mapping. 2. Server rules and locks. 3. Server tests. 4. Screens. 5. Revision and recommendations. 6. End-to-end tests. 7. Documents.

## Decisions for the owner (recommendation first)

1. **Pass rule:** overall 70 or more. (Other: every skill 70 or more; stricter, many more failures.)
2. **Calendar limits:** remove the "one day per date" and "2 days behind" locks for level plans; daily AI limits still apply. (Other: keep them.)
3. **Plan switching:** lessons already mastered count as done, but each level's checkpoint must still be passed in the new plan. (Other: no credit at all.)
4. **Speaking without verification** (phone's own speech recognition): accept and mark "not verified". (Other: require server speech-to-text; a learner without it cannot finish a level.)
5. **Required blocks:** vocabulary, listening and grammar become required. This makes a p20 day about 50 minutes of must-do work.

## Known limits
Content is draft, mostly without Hindi (p30 has no Hindi day titles, p45 no Hindi speaking tasks) and English-learning only. It needs review before any launch.

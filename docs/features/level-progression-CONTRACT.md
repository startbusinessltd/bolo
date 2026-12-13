# Level progression: contract (Stage 2)

PRD: `docs/prd/level-progression.md` (approved 2026-12-13 with all five recommendations). Paths under `app/`.

## Switches
- `LEVELS_ON=1` turns the level rules and routes on (needs `PROGRAMS_ON=1`). Default off: today's behaviour, routes answer 404.
- `LEVEL_PASS_PCT` (default 70, 1-100); `LEVEL_PASS_PCT_P20|P30|P45` override per plan.

## Rules
- Level n = lesson days (`day_no`) 5n-4 .. 5n. p20 4, p30 6, p45 9.
- Requirements of a level: (lessons) vocab, listening, grammar blocks of its days complete with every exercise answered, where the day has that block; (speaking) speaking and roleplay blocks complete with real counted spoken turns, at least the block target's minimum; (checkpoint) overall score >= pass percent. Warm-up, wrap-up, extra are optional.
- Days credited by placement or plan switch count for lessons and speaking. The checkpoint is never credited.
- Level n+1 opens when n is passed. Passed never reverts.
- The last level's checkpoint is the plan's final test.
- With levels on: no "one program day per date" and no "2 days behind" lock. Daily AI limits stay. Old hard/soft milestone gates do not lock and are not offered.
- Speech receipt: `POST /api/stt` adds `receipt` (HMAC over account, text, time; valid 30 min). A tutor turn may send it; a turn with a valid receipt is `verified`, others are accepted and marked not verified.

## Migration `046_level_progress`
`level_progress(enrollment_id, level_no, status ENUM('locked','current','passed'), attempts, best_score, last_scores JSON, revision JSON, source ENUM('earned','migrated'), passed_at, updated_at, PRIMARY KEY(enrollment_id, level_no))`, deleted with the enrolment / account like the other learner tables.

## Backfill (first read of an enrolment's levels; idempotent)
A level whose five lesson days are all done or credited, with no milestone gate inside it in status `below`, becomes passed/`migrated` without a score, in order from level 1. The first level not passed is `current`.

## Routes (sign-in, 18+, ownership, rate limit)

`GET /api/enrollments/:id/levels`
```json
{ "enrollmentId": 1, "program": "p20", "passPct": 70, "current": 1,
  "levels": [ { "n": 1, "key": "foundation", "title": "Foundation", "status": "current",
    "days": [ { "seq": 1, "dayNo": 1, "title": "Greetings", "state": "planned", "lessonsDone": false, "speakingDone": false } ],
    "progress": { "done": 3, "total": 17 },
    "pending": { "lessons": 2, "speaking": 3, "checkpoint": true },
    "checkpoint": { "status": "locked|ready|revision|passed", "attempts": 0, "best": null, "scores": null },
    "weak": [ { "kind": "topic|skill", "key": "greetings", "label": "Greetings" } ],
    "unverifiedSpeech": 0, "passedAt": null, "source": null } ],
  "next": { "type": "block|checkpoint|revision|done", "level": 1, "seq": 1, "block": "vocab" } }
```
Titles and labels follow the request language (`server/applang.js`).

`POST /api/enrollments/:id/levels/:n/checkpoint/start` `{clientRequestId}` -> the assessment (same shape as milestone start). Errors: `LEVEL_LOCKED` 403, `REQUIREMENTS_PENDING` 409 `{pending}`, `REVISION_PENDING` 409.
`POST /api/enrollments/:id/levels/:n/checkpoint/submit` -> `{passed, score, passPct, scores, weak, revision, next}`. Safe to repeat.

Revision: after a fail, `revision` lists the weak topics; it is complete when the learner has done the listed revision items and one tutor talk (reuse the existing revision review and tutor turn). The plain rule and its data must be real, not a button that only marks it done.

Existing day and block routes (`server/learning/programs/day.routes.js`): when levels are on, `GET` day, start, tier, block start/answer/turn/complete and day complete check the level and answer `403 LEVEL_LOCKED {level}` with no lesson content.

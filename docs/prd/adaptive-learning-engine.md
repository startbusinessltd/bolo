# PRD: Adaptive Learning Engine (20, 30, 45-day paths)

**Status:** Briefed   **Date:** 2026-12-10   **Feature brief:** `docs/features/adaptive-learning.md`   **Contract:** `docs/features/adaptive-learning-CONTRACT.md` (the exact tables, routes and formulas live there; this PRD says what and why)

## Overview
One learning engine runs three paths: 20-day Intensive (55 min a day), 30-day Balanced (40 min, recommended), 45-day Complete (30 min plus 15 optional). Lessons come from a shared library of Topic Units written once as JSON, checked, and copied into MySQL. The engine plans each day, adapts it with ten rules, brings words back for revision, tests at milestones and writes an honest report. It is off by default, needs MySQL, and is for adults (18+) at launch.

## Business Requirements
- Students and job seekers first. English first.
- The learner always knows why a lesson looks the way it does ("Why this lesson").
- No promise of fluency or a certificate. Levels are "estimated".
- Missing days must feel safe: clear options, nothing lost.
- Owner can fix content and tune rules without a code release.
- Costs stay inside daily limits; library content costs nothing.

## Technical Requirements
**Database:** 27 new MySQL tables, migrations 008 to 034 (contract section 3). Content tables: `programs`, `topic_units`, `program_days`, `content_releases`, `adaptation_rule_sets`, `rule_overrides`, `assessment_items`. Learner tables: `learner_profiles`, `learner_skill_history`, `learner_error_patterns`, `enrollments`, `enrollment_days`, `day_blocks`, `topic_mastery`, `revision_items`, `assessments`, `plan_adjustments`, `enrollment_gates`, `learning_reports`, `path_switches`, `learning_admin_audit`, `learner_signals`, `learner_recommendations`.
**API:** contract section 8.1 to 8.2 (programs, assessments, enrollments, roadmap, days, blocks, tutor turn, revision, milestones, catch-up, switch, pause, report).
**UI:** contract section 12 `/journey/*` screens (M7).
**Content:** JSON files in `app/server/learning/content/`, formats in contract section 4, unit catalogue and day maps in section 5.
**Flow:** language, explain language, goal, time and deadline, mic just in time, optional assessment, recommendation, choose path, enrollment, roadmap, daily lesson, milestones, final report.

## Implementation Phases
- ⏳ Phase 1 (M1): foundation, migrations, validator, seed, switches.
- ⏳ Phase 2 (M2, M3): content, units and day cards, in parallel.
- ⏳ Phase 3 (M4): recommendation, enrollment, roadmap, assessment.
- ⏳ Phase 4 (M5): daily lesson, tutor, scoring, planner R1 to R10.
- ⏳ Phase 5 (M6): revision, catch-up, milestones, report, switching.
- ⏳ Phase 6 (M7): journey screens.
- ⏳ Phase 7 (M12): integration, security, CI.

## Technical Implementation Details
- Blocks per path (contract 4.3): p20 warmup 5, vocab 8, speaking 12, listening 8, grammar 7, roleplay 10, wrapup 5; p30 warmup 5, vocab 6, speaking 10, listening 7, roleplay 8, wrapup 4; p45 vocab 5, listening 5, speaking 10, roleplay 7, wrapup 3, extension 15 optional.
- Rules R1 to R10 are numbers in `adaptation.rules.json` (contract 4.6, 7.3). Code never holds a threshold.
- Scores: six skills, topic mastery, EWMA update (contract 6). The server grades choices; the AI rubric runs once per block through the existing `assess` task.
- Revision uses `src/lib/srs.ts` on the phone and `revision_items` on the server with the path ladder (contract 6.7, decision D-12).
- Catch-up and Option A/B: contract 7.8. Milestones and gates: 7.7. Switching: 7.9.
- AI failure never creates fake results (contract 7.11).
- Parallel safety: loader finds `*.routes.js`; shared files have one owner (contract 11).

## Success Criteria
Brief AC-01 to AC-10 pass. A learner can finish a 30-day path on stub AI in the integration test and get a report. Roadmap row counts and milestone days match the contract.

## Troubleshooting
- Feature says `MYSQL_NOT_CONFIGURED`: set MySQL env, run migrations (`DB_MIGRATE=1` in production), run the seed.
- `CONTENT_NOT_READY`: no published release for the language; run the seed, validate, publish in admin.
- Lesson shows "practice prompt" instead of tutor: AI failed (degraded mode); check AI provider status.
- `409 ONE_DAY_ONLY`: a lesson was already completed today (IST).
- Seed refuses: file changed but `version` not raised.

## Future Enhancements
More languages, calendar reminders, teen version, teacher dashboard, more paths, learner-written goals, spaced listening, offline packs.

## Dependencies
MySQL (decision D-01), AI gateway, `/api/stt`, `/api/tts`, `srs.ts`, age gate, usage and billing, events, erase and export.

## Risks
Content workload; AI cost; STT limits; over-adaptation confusing learners (mitigated by the "why" list); hard gating frustration (help offer).

## Notes for AI Agents
Read the contract first. Do not invent routes or columns. Do not edit `tutorprompt.js`, `ai/config.js`, `srs.ts`. Add prompts only in `server/learning/prompts.js`. Follow the standing rules in the milestone plan. If the contract is unclear, stop and write the question in the report; do not guess.

## Current Status
Briefed. Nothing built.

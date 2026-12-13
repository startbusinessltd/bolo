# Feature Brief: Adaptive Learning (20, 30, 45-day paths) with Smart Vision, Human Exchange and Learner Intelligence

**Status:** Beta-ready (not launched)   **Date:** 2026-12-11 (briefed 2026-12-10)   **Owner approval:** Blueprint v3 approved as a whole
**Contract:** `adaptive-learning-CONTRACT.md`   **Milestones:** `adaptive-learning-MILESTONES.md`   **Tests:** `adaptive-learning-TEST-PLAN.md`   **Decisions:** `adaptive-learning-DECISIONS.md`
**PRDs:** `docs/prd/adaptive-learning-engine.md`, `smart-vision-learning.md`, `human-language-exchange.md`, `shared-learner-intelligence.md`

## Summary (5 sentences)
1. A learner picks a language and goal, takes a short optional level check, and gets a 20, 30 or 45-day path recommended with a clear reason.
2. All three paths run on one shared engine and one library of reusable Topic Units; every day has a plan, an AI speaking lesson, listening, revision and homework.
3. The engine adapts each day with ten written rules (R1 to R10), handles missed days kindly, tests progress at milestones and ends with an honest report.
4. A camera feature (Smart Vision) and a Human Language Exchange with real partners plug into the same learner profile; the camera works as a screen and a safe contract but shows "provider pending" until the owner picks a vision model.
5. Admin can manage content releases, tune rules, watch analytics and handle exchange reports; everything is off by default, needs MySQL, and is for 18+ at launch.

## In scope
Adaptive engine (programs, assessment, roadmap, daily lessons, R1 to R10, revision with the existing FSRS, catch-up, milestones and gates, final report, path switching with credit, pause). Content system (JSON, validator, seed, releases). Smart Vision camera UI, image validation, usage, provider-independent contract. Human Language Exchange (profiles, reciprocal matching, availability, invitations, mutual accept, voice and video on existing WebRTC, live captions with consent, hints, topic cards, post-call report, block, report, leave, admin moderation). Shared learner profile and recommendations. Admin management and analytics.

## Out of scope
Choosing or connecting a vision model. Other languages authored (English first). Teen users. Certificates, fluency or exam claims. Calendar booking of exchange sessions. Audio or photo storage. Push reminders. Changes to existing Chat, Learn, Missions screens.

## Existing parts reused
`src/lib/srs.ts` (FSRS), `/api/stt`, `/api/tts`, `/api/chat` path via `server/ai`, `server/pron.js`, `community.js` (WebRTC, matching, blocks, reports, moderation), usage and billing, events, erase and export, admin gate, age gate, the MySQL layer (migrations 001 to 004).

## Build plan
12 milestones, see the milestone plan. New migrations: 005, 006 (calls), 008 to 034 (learning, M1), 035 to 041 (exchange); 007 stays reserved for camera lessons.

## Definition of Done
All items below pass in `qa/v19-all.mjs` on real MySQL, plus the manual checks and owner items listed in the test plan.

| ID | Acceptance criterion |
|---|---|
| AC-01 | Every new switch is OFF by default. With a switch on but MySQL not configured, the server starts, routes answer 404 and `GET /api/features` gives the reason. Non-adult or AGE_GATE-off accounts cannot use any new route. |
| AC-02 | The recommendation follows rules P1 to P7, returns the reason and the two other paths, and says "no starting point" when the assessment is skipped. |
| AC-03 | Enrollment creates exactly 20, 30 or 45 days with no gap, milestone days exactly as the contract says, one active program per language, and (45-day only) placement credit by the 3-item 80% rule that never credits checkpoint, stage or final days. |
| AC-04 | The content validator enforces rules V1 to V20; the seed is idempotent, versioned, checksum-guarded and has a dry run; publishing a release needs a passing validator report. |
| AC-05 | The planner applies R1 to R10 from config with the contract numbers, logs each change, and "Why this lesson" shows them. Admin can change a whitelisted number without a deploy. |
| AC-06 | Skill and topic scores use the contract formulas exactly. Items are graded by the server. AI failure gives a degraded or "not measured" result, never an invented one. |
| AC-07 | Revision uses the existing FSRS; server strength equals the `srs.ts` value; the path ladder (p20 1,3; p30 1,3,6; p45 1,3,7,14) is applied; bad cards are refused. |
| AC-08 | Missed days are handled for 1, 2 to 3, 4 to 7 and 8 or more days; Option A extends; Option B is path-specific (p20 lighter merge, p30 absorb, p45 not offered); previews are exact and stale previews are refused. |
| AC-09 | Checkpoints, listening check, stage tests and final work with soft and hard gates, targeted revision, 48-hour retest, repair row, help offer after 3 fails, and final unlock by progress. |
| AC-10 | The final report is built only from stored data, is traceable, never says "fail", carries the estimate note; path switching credits units and loses nothing; pause and resume rebase dates. |
| AC-11 | Camera: `GET /api/vision/status` says PENDING; the screen explains it and does not upload; no fake detection anywhere. |
| AC-12 | `POST /api/vision/scan` validates type, size and JPEG bytes first, then answers 503 `VISION_PENDING` without charge; with the test stub the full pipeline works. |
| AC-13 | A photo is never stored or logged (tested by grep of data folder, stdout and DB); consent is phone-local; adults only. |
| AC-14 | Exchange matching returns only reciprocal, adult, enabled, unblocked, unsuspended people, with reason codes; no mobile number ever appears. |
| AC-15 | A call starts only after both accept and both join in the window; decline, expiry and cancel never start; one open invitation per pair (DB-enforced). |
| AC-16 | Video is off by default; live captions need both consents; caption errors never end a call; hints are private unless both share. |
| AC-17 | Block (either way), report and leave work during and after calls; a report opens an admin case; appeals create a case event. |
| AC-18 | The post-call report shows talk share, topic, own corrections, saved words and next lesson, and is available only to the two participants. |
| AC-19 | One learner profile is read by programs, vision and exchange; signals feed recommendations (max 3 open, deduped, 7-day expiry); "AI before Human" order is kept. |
| AC-20 | "Delete my account" removes all new data from every new table; export lists the learner's own data only. |
| AC-21 | Retention jobs purge error samples after 30 days and signals after 180 days. |
| AC-22 | Admin can list content, preview it, validate, move a release through draft, reviewed, published, retired; every change is audited. |
| AC-23 | Admin analytics return all series in contract 8.10, with groups under 5 shown as "<5" and no mobile numbers. |
| AC-24 | Admin exchange workflow: case list, detail, action (warning, suspend, ban, dismiss, appeal outcome) changes case and moderation state together. |

## Risks
Content volume and quality (needs a human educator). AI cost at 28 turns a day. STT daily limit too low for program days. Hard gating may frustrate; help offer exists. Exchange safety needs live moderation capacity. No vision provider yet.

## Owner items
Pick vision provider later. Set `MIN_AGE=18`, `AGE_GATE=1`. Arrange an English educator review. Provide production MySQL. Decide STT limits.

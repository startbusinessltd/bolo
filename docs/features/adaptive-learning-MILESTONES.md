# Milestone Plan: Adaptive Learning, Smart Vision, Human Exchange, Learner Intelligence

**Brief:** `adaptive-learning.md`   **Contract:** `adaptive-learning-CONTRACT.md` (v1)   **Tests:** `adaptive-learning-TEST-PLAN.md`   **Decisions:** `adaptive-learning-DECISIONS.md`
**Status:** M1-M12 built; Beta-ready (not launched)   **Date:** 2026-12-11

## Summary for the Owner
12 milestones. M1 first (foundation). Then content writing (M2, M3) can run at the same time as the backend (M4 to M6). Camera (M8), exchange (M9, M10) and admin (M11) can run in parallel with the journey work. M12 checks everything at the end. Content needs a human English educator review before it is published (owner item).

## Standing rules for every agent (copy into every brief)
1. Never run git commit, branch, reset or push unless the owner asks.
2. Tests use their own port (range 8970-8999, never 8787 or 5199) and a fresh temp `DATA_DIR`. Never touch `app/data`.
3. Never kill all node processes. Stop only your own process by port or pid.
4. Tests that need MySQL use ONLY the user `bolo_test` and databases named `bolo_test_*`, loaded from the env file at `C:\Users\ankit\AppData\Local\Temp\claude\cfa8233ac7fce18c\be8bf4db-ff08-41e2-b1a4-78f90b40719d\scratchpad\bolo-test-mysql.env`. Load it in code. Never print its contents. Never ask for the MySQL root password.
5. No demo accounts or fake data in the product. Test mobile numbers are `90000xxxxx` only. Never send SMS to a real number.
6. No new npm package without writing it in the report. Prefer none.
7. Stack stays React + Node. All 16 languages stay in the app.
8. No fluency or certificate claims in any text. No photo is ever stored or logged on the server.
9. Edit only the files your milestone owns (contract section 11).
10. Report in simple English: what was done, what was tested, what is not done.

## Dependency picture
```
M1 foundation
 |-- M2-A, M2-B, M2-C   (units, parallel)  --\
 |-- M3-A, M3-B, M3-C   (day cards, parallel; need unit set names from contract 5, not the unit files)  --> seeded after both
 |-- M4 -> M5 -> M6     (backend, in order)
 |        \-> M7 (frontend, starts after M4 API is stable; finishes after M6)
 |-- M8 vision (needs M1; UI needs the M7 route stub)
 |-- M9 exchange backend (needs M1) -> M10 exchange frontend (needs M9 and the M7 stub)
 |-- M11 intelligence + admin (needs M4-M6 data shapes; exchange admin needs M9)
all -> M12
```
Parallel groups: **G-A** = M2-A, M2-B, M2-C, M3-A, M3-B, M3-C, M4 (after M1). **G-B** = M5 (after M4), M8, M9 (after M1). **G-C** = M6 (after M5), M7 (after M4), M10 (after M9 and M7 stub). **G-D** = M11 (after M6 and M9). **G-E** = M12.

## M1 Foundation
- **Do:** migrations 008 to 034 (contract 3); `server/learning/` skeleton (config, gate, loader, rules, llm with stub, signals, repo layer, erase); `registerEraser` and `registerExporter`; usage kinds `lesson` and `vision`; events allow-list; `GET /api/features`; `.env.example`; content validator and seed script (contract 4.5, 4.8) with the three program files, rules file and banned-phrase file; test library `qa/_v19-lib.mjs`.
- **Owns:** contract section 11 row M1.
- **Needs:** nothing.
- **Done when:** all migrations apply and roll forward on a fresh `bolo_test_*` DB; server starts with every switch off and `GET /api/features` says why; with `PROGRAMS_ON=1` and no MySQL it starts, routes answer 404, features says `MYSQL_NOT_CONFIGURED`; validator passes on the program and rules files and fails (tested) on every rule V1 to V20 with a bad fixture; seed twice writes nothing the second time; changed file with same version refused; usage `lesson`/`vision` limits work and refund works; events accepted only with consent.
- **Tests:** `qa/v19-foundation.mjs`, `qa/v19-content.mjs` (validator and seed against fixtures in `qa/fixtures/v19/`).

## M2 Content: Topic Units (3 parallel batches)
- **Batches:** A = GREET PERSON OBJECTS FAMILY SENTENCE ROUTINE QUESTIONS RESCUE; B = FOOD SHOP DIRECT HEALTH PHONE PAST FUTURE OPINION; C = TRAVELP WORKSTUDY STORY DISCUSS CLARIFY ADVICE LISTENSKILL PRONUN OPENCONV (contract 5.1 for the sizes, 4.2 for the format).
- **Needs:** M1 validator (to self-check). Authors may start from the contract before M1 is finished and run the validator when it lands.
- **Done when:** the validator passes for every file of the batch; each unit has the sets named in contract 5.2 to 5.4; Hindi meaning on every item; examples in Indian everyday settings; no banned phrase. A human English educator review sheet (`docs/content/review-<batch>.md`, written by the author as a list of what to check) is handed to the owner.
- **Tests:** `node server/learning/tools/validate-content.mjs --units`.

## M3 Content: Day cards and assessment bank (3 parallel batches)
- **Batches:** A = `p20.days.json`; B = `p30.days.json` + `assessment.items.json`; C = `p45.days.json`.
- **Needs:** contract 4.4, 5.2 to 5.4 (unit set names). Final validator pass needs M2.
- **Done when:** validator rules V2 to V12, V15, V17 pass over all three paths together with the M2 units; cross-path rules (average new items 20 > 30 > 45, minutes 55 > 40 > 30) pass; the bank meets the coverage in contract 4.7.
- **Tests:** `qa/v19-content.mjs` full run on the real content (`--real`).

## M4 Enrollment, roadmap, recommendation, assessment backend
- **Do:** `POST /api/programs/recommend`, `GET /api/programs`, learner profile routes, assessment routes (start, answer, submit, skip) with adaptive staircase and scoring of the initial assessment (scoring module is M5; M4 ships `scoring.js` stub functions for deterministic parts used by the assessment and M5 completes them, see note), enrollment create, roadmap generation, placement (45-day), current enrollment, roadmap GET.
- **Note on scoring.js:** M4 creates `scoring.js` with the deterministic functions of contract 6.3 only (graded items, skill score, overall, band); M5 adds spoken measures and the rubric (6.2, 6.4, 6.5). Both sections are in different exported functions; M5 may append but not rewrite M4's functions.
- **Needs:** M1; seeded test content (a small fixture release, `qa/fixtures/v19/mini-release/`, written by M1 so M4 does not wait for M2/M3).
- **Done when:** AC-01 to AC-03 of the brief pass on real MySQL: recommendation matrix covers every rule P1 to P7; roadmap has exactly 20/30/45 rows with correct milestone days; one active enrollment per language (second create gets 409); initial assessment never shows pass/fail; skipped assessment gives "no starting point"; placement credits per rule and never credits milestone days.
- **Tests:** `qa/v19-enroll.mjs`, `qa/v19-assess.mjs`, `qa/v19-scoring.mjs` (deterministic part).

## M5 Daily lesson, tutor, block results, mastery, planner, skill scores
- **Do:** day start with planner (R1 to R9 as config), blocks start/answer/complete, tutor turn (prompts in `prompts.js`, degraded fallback), spoken measures and rubric, topic mastery, skill EWMA and history, error patterns, day complete, why-this-lesson, tier switch.
- **Needs:** M4.
- **Done when:** AC-04 to AC-06 pass: every R-rule has a test with the numbers in contract 7.3 (R1 worked example gives vocab 1, speaking 15); R9 trimming keeps required blocks; AI failure returns degraded fallback and the day can still finish; rubric failure gives `partial`, no fake score; one program day per IST day; usage `lesson` counts and refunds; the day plan is the same on a second `start`.
- **Tests:** `qa/v19-planner.mjs` (pure), `qa/v19-scoring.mjs` (full), `qa/v19-day.mjs` (HTTP, LLM stub).

## M6 Revision, catch-up, milestones, gates, report, switching, pause
- **Do:** revision ladder and routes, catch-up (levels 0 to 4, Option A/B per path, previews with hash), milestones and gates (soft/hard, R10, retest, repair row), final unlock, final report, path switching, pause/resume, stop.
- **Needs:** M5.
- **Done when:** AC-07 to AC-10: server strength equals `srs.ts` retrievability over 1000 cards; ladder per path; missed 1, 2 to 3, 4 to 7, 8+ behave as contract 7.8 with dates asserted; Option B differs per path; stale preview hash refused; 45-day stage failure locks and repair row is inserted; 3 failed attempts give help offer; final report built only from stored rows and `result` is never "fail"; switch credits by contract 7.9 and loses nothing; pause rebases dates.
- **Tests:** `qa/v19-revision.mjs`, `qa/v19-catchup.mjs`, `qa/v19-milestones.mjs`, `qa/v19-report.mjs`, `qa/v19-switch.mjs`.

## M7 Frontend: journey screens
- **Do:** all `/journey/*` and `/learner` screens (contract 12), phrase book `learning.ts` (en, hi), API client, home card, route manifests, stubs for vision and exchange manifests. Mic permission just in time.
- **Needs:** M4 API (start), M5 and M6 APIs (finish). Can build against the contract with a mock-free approach: screens show "Not available" when the API answers 404.
- **Done when:** every screen has loading, empty, error and off states; no hard-coded English strings outside `learning.ts`; works at 360 px width; screen tests (`qa/v19-ui-*.mjs`, puppeteer-core against the built app on an own port) cover start flow, one lesson day, catch-up, report; `npx tsc --noEmit` clean.

## M8 Smart Vision: contract backend and camera UI
- **Do:** `GET /api/vision/status`, `POST /api/vision/scan` with validation, PENDING 503 and test stub adapter; `/camera` screen with all states; Explore tile; contextual entry on optional vision days; phone-local consent.
- **Needs:** M1 (switch, usage kind), M7 stub for routes.
- **Done when:** AC-11 to AC-13: with provider unset the status says PENDING and the UI shows the explanation and does not upload; invalid, empty, non-JPEG and over-1 MB bodies get 400/413/415 before the PENDING check; with `BOLO_TEST_VISION=stub` the whole flow works (usage counted, result shown); no photo bytes in `DATA_DIR` or logs (test greps); no fake detection anywhere.
- **Tests:** `qa/v19-vision.mjs` (+ one UI test).

## M9 Human Language Exchange backend
- **Do:** migrations 005, 006, 035 to 041; human-practice-call phases (captions, translate, correct, report) per that PRD; exchange profile, availability, matching, invitations with mutual accept, `xjoin` start, plan, hints, session stats, report, rating, appeals; hooks in `community.js`; cases and moderation workflow data; erase and export registrations.
- **Needs:** M1.
- **Done when:** AC-14 to AC-18: reciprocal matching returns only reciprocal, unblocked, adult, enabled users with reasons; block either way hides; invitation needs both accepts then both `xjoin` before a call starts; expired/declined/cancelled never start; one open invitation per pair (DB unique); video off by default; captions only with both consents and errors use `captions_state`; a report from an exchange call opens a case; suspend/ban via `modApply`.
- **Tests:** `qa/v19-exchange.mjs` (HTTP + DB), `qa/v19-exchange-ws.mjs` (WS with two test sockets).

## M10 Human Language Exchange frontend
- **Do:** exchange screens (contract 12), call overlay (topic card, plan countdown, hint button, consent for captions), post-call report, safety screen; changes in `CallLobby.tsx`, `CallRoom.tsx`, `rtc.ts`.
- **Needs:** M9; M7 stub.
- **Done when:** video starts off; turning captions on asks the other side and shows state; report/block/leave reachable in one tap in a call; all states exist; `tsc` clean; UI test for profile and invitation screens.

## M11 Learner intelligence, admin management, analytics
- **Do:** `/api/learner/summary`, recommendations, patterns dismiss, retention jobs; admin routes (content list/preview/validate/release status, rule overrides, analytics, exchange cases, overview); Learning and Exchange tabs in `adminui.js`.
- **Needs:** M6 (data), M9 (exchange admin).
- **Done when:** AC-19 to AC-24: one profile read by program, vision and exchange; recommendations capped at 3 and deduped; publish needs a passing validator report; rule override only for editable keys and audited, reset works; analytics returns every series in contract 8.10 with `"<5"` bucketing; admin responses contain no mobile numbers; case action changes status and moderation state together.
- **Tests:** `qa/v19-admin.mjs`, `qa/v19-intelligence.mjs`.

## M12 Integration, security, CI
- **Do:** end-to-end run (new learner to final report on stub AI), security tests (S1 to S12), copy test, erase test over all tables, CI job, update CODE-MAP, fill TEST-PLAN results, list of known gaps.
- **Needs:** all.
- **Done when:** `node qa/v19-all.mjs` passes on a fresh test DB; no regression in the existing qa suites that were green before (list them in the report); owner checklist in the TEST-PLAN "could not verify here" section is filled.

## Test script names
`qa/v19-foundation.mjs`, `v19-content.mjs`, `v19-enroll.mjs`, `v19-assess.mjs`, `v19-scoring.mjs`, `v19-planner.mjs`, `v19-day.mjs`, `v19-revision.mjs`, `v19-catchup.mjs`, `v19-milestones.mjs`, `v19-report.mjs`, `v19-switch.mjs`, `v19-vision.mjs`, `v19-exchange.mjs`, `v19-exchange-ws.mjs`, `v19-admin.mjs`, `v19-intelligence.mjs`, `v19-ui-*.mjs`, `v19-integration.mjs`, `v19-security.mjs`, `v19-copy.mjs`, `v19-erase.mjs`, runner `v19-all.mjs`. Ports: 8970 to 8999, one fixed port per script (listed in `_v19-lib.mjs`).

## Owner items (cannot be decided or done by agents)
1. Vision model/provider (when chosen, a new small milestone adds an adapter and migration 007).
2. Set `MIN_AGE=18` and `AGE_GATE=1` in the production env.
3. English educator review of content before any release is `published`.
4. Production MySQL must exist before any switch is turned on.
5. STT daily limit numbers (contract 9.3).

# Test Plan: Adaptive Learning, Smart Vision, Human Exchange, Learner Intelligence

**Brief:** `adaptive-learning.md`   **Contract:** `adaptive-learning-CONTRACT.md`   **Milestones:** `adaptive-learning-MILESTONES.md`
**Status:** M12 results filled in (test setup only)   **Date:** 2026-12-11

## How tests run
- Plain node scripts `app/qa/v19-*.mjs`, one port each in 8970 to 8999 (never 8787, 5199), fresh temp `DATA_DIR` per run. Never touch `app/data`.
- Real MySQL: only user `bolo_test`, databases `bolo_test_<random>` created and dropped by the test, settings from the env file path in the standing rules (never printed). Pattern copied from `qa/v6-db.mjs`.
- AI: `BOLO_TEST_LLM=stub` and `BOLO_TEST_VISION=stub` (non-production only). The stub steers its answer by markers so failure paths are testable (`[[fail]]`, `[[bad-json]]`, `[[slow]]`).
- Test users: mobiles `90000xxxxx`, dev sign-in as in `qa/v5-backend-lib.mjs`, age set with `POST /api/me/age` (AGE_GATE=1, MIN_AGE=18). Time travel: the test lib sets `BOLO_TEST_NOW` (non-production) read by `server/learning/clock.js`, so missed-day tests do not wait.
- Runner `qa/v19-all.mjs` runs everything and prints one line per script.

## Test list by acceptance criterion
Acceptance criteria are in `adaptive-learning.md`.

| AC | What is proved | Script |
|---|---|---|
| AC-01 | switches OFF by default; no MySQL = features off with reason; age rule; 404 on routes | `v19-foundation` |
| AC-02 | recommendation matrix P1 to P7, alternatives, skipped assessment | `v19-enroll` |
| AC-03 | roadmap: exactly 20/30/45 days, no gap, milestone days, one active enrollment, placement credit rules | `v19-enroll`, `v19-content` |
| AC-04 | content validator rules V1 to V20 (each with a bad fixture), seed idempotent/versioned/dry-run | `v19-content` |
| AC-05 | planner R1 to R10 numbers; "why this lesson" lists each rule | `v19-planner`, `v19-day` |
| AC-06 | scoring formulas with fixed inputs and exact outputs; AI failure = `partial`/degraded, never fake | `v19-scoring`, `v19-day` |
| AC-07 | revision: server strength = `srs.ts` retrievability (1000 random cards), ladder per path, bad card refused | `v19-revision` |
| AC-08 | catch-up levels 0 to 4, Option A/B per path, dates exact, stale preview refused | `v19-catchup` |
| AC-09 | checkpoints/stages/final: pass, below, retest in 48h, hard-gate lock, help offer, final unlock | `v19-milestones` |
| AC-10 | final report traceable to stored rows, `not_yet` wording, switching credit, pause/resume | `v19-report`, `v19-switch` |
| AC-11 to 13 | vision: PENDING state, validation order, stub pipeline, no photo kept | `v19-vision` |
| AC-14 to 18 | exchange: matching, block both ways, mutual accept + `xjoin`, video off, captions consent, cases | `v19-exchange`, `v19-exchange-ws` |
| AC-19 to 21 | one learner profile across modules; recommendations cap and dedupe; erase/export over all tables | `v19-intelligence`, `v19-erase` |
| AC-22 to 24 | admin: release gate, rule overrides audited, analytics series and `<5` rule, no mobile numbers | `v19-admin` |
| UI | each screen has loading/empty/error/off states; start flow; one lesson; catch-up; report; camera states; exchange profile and invite | `v19-ui-*` |
| Security | S1 to S12 of the contract | `v19-security`, `v19-copy` |

## Special tests (named, so nobody skips them)
1. **Photo never kept:** send a scan in stub mode, then grep `DATA_DIR`, the process stdout and the DB for the test image's bytes or base64.
2. **No mobile leak:** call every exchange and admin route and scan the JSON for `90000` followed by 5 digits.
3. **Erase completeness:** the test reads all table names from `information_schema` that have a `mobile`-like column in the new set and fails if one has no eraser or still has rows after erase.
4. **Concurrency:** two parallel `complete` calls for the same day change state once (409 for the second); two parallel invitations for one pair leave one open row (DB unique).
5. **Idempotency:** same `clientRequestId` twice returns the same body and counts usage once.
6. **Switch off:** with each switch off, a route answers 404 and an existing row stays unchanged.
7. **Banned phrases:** scan all new phrase books and content.
8. **Config not constants:** override `rules.R1.gapPoints` through admin and see the planner change on the next day.

## Manual checks by a person (after M12)
Phone UI at 360 px; one full 30-day path on a real phone with the test number; call between two phones; screen reader labels on the camera and exchange screens.

## Could not verify here (needs real world)
1. Real phone: microphone permission, camera permission, Android back button, background audio, battery.
2. Real SMS sign-in (never sent in tests).
3. Real AI quality: tutor tone, rubric fairness, report summary text. Stubs prove the plumbing only. Needs a person to read 20 sample lessons.
4. Real vision provider: not chosen, nothing to verify. Only the PENDING state and the contract are tested.
5. Real WebRTC across mobile networks and TURN servers; live captions accuracy.
6. Hindi and English content quality (needs an educator); other languages have no authored content.
7. Production MySQL load and backup behaviour.
8. Learning outcomes: the app cannot prove anyone improved; scores are estimates.

## Results
Run on 2026-12-11 on a Windows development PC: real MySQL (user `bolo_test`, throwaway `bolo_test_*` databases), stub AI and stub vision, headless Chrome for the UI scripts. `npm run test:v19` (`qa/v19-all.mjs`) runs the scripts one after another. The script names differ a little from the plan above: `v19-intel` (intelligence), `v19-paths` (report and switch), `v19-planner`, `v19-scoring`; there is no separate `v19-copy`, `v19-erase`, `v19-integration` (their checks live in `v19-security`, `v19-admin`, `v19-exchange`, `v19-ui-*`).

| Script | Result | Passed | Failed |
|---|---|---|---|
| foundation | PASS | 69 | 0 |
| content | PASS | 53 | 0 |
| scoring | PASS | 143 | 0 |
| planner | PASS | 109 | 0 |
| enroll | PASS | 191 | 0 |
| assess | PASS | 84 | 0 |
| day | PASS | 98 | 0 |
| revision | PASS | 36 | 0 |
| catchup | PASS | 62 | 0 |
| milestones | PASS | 81 | 0 |
| paths | PASS | 32 | 0 |
| vision | PASS | 84 | 0 |
| exchange | PASS | 140 | 0 |
| exchange-ws | PASS | 70 | 0 |
| intel | PASS | 92 | 0 |
| admin | PASS | 90 | 0 |
| security (new in M12) | PASS | 56 | 0 |
| ui-journey | PASS | 92 | 0 |
| ui-day | PASS | 109 | 0 |
| ui-m6 | PASS | 154 | 0 |
| ui-exchange | PASS | 119 | 0 |
| **Total** | **21 scripts** | **1,964** | **0** |

Notes: the one-run table showed `vision` red once because a stray Edge browser from a side test was holding port 8976; it was stopped and `vision` passed (84/0) on re-run. `paths` takes about 2 minutes (it waits for real timers).

Older suites touched by this work (run with ports moved into 8970-8999): v5-backend-ws 29/0, v5-backend-suspend 2/0, v5-backend-reconnect 8/0, v14-cost 36/0, v6-userdata 42/0, v11-billing 52/0, v6-db 101/0 (after updating the stale expectations 4 migrations -> 40 and 5 tables -> 37), v6-events 63/0 (after raising the admin page size limit 175 -> 200 KB because the Learning and Exchange tabs grew the page, and a Chrome-first browser path because headless Edge exits at once on this PC). v5-backend-authz 56/1: the failure "imported XP is on the all-time board only, not the weekly one" is old and known (FEAT-017 D13, allowed to fail in CI); the learning code never touches progress or leaderboards. `tsc --noEmit` and `npm run build` are clean.

### Could not verify here (owner checklist)
Real phone (microphone, camera permission, back button, background audio, battery); real SMS sign-in; real AI quality (read 20 sample lessons); real vision provider (not chosen); WebRTC across mobile networks and TURN, live caption accuracy; Hindi and English content quality and the educator review (`docs/content/REVIEW-INDEX.md`); production MySQL load and backups; learning outcomes (scores are estimates); accessibility with a screen reader; speed on a slow phone. Known data gaps for the owner to decide: see `adaptive-learning-DB.md` (export of exchange sessions and cases, `call_reports` retention, unused `retentionDays`).

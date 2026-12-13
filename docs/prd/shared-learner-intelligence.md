# PRD: Shared Learner Intelligence, Admin Management and Analytics

**Status:** Briefed   **Date:** 2026-12-10   **Brief:** `docs/features/adaptive-learning.md`   **Contract:** sections 3.3, 3.4, 8.3, 8.4, 8.8, 8.10

## Overview
One learner profile on the server (keyed by mobile) is read and fed by the programs, the camera and the exchange. It holds level estimates, six skill scores, topic mastery, error patterns and preferences. It produces a small set of recommendations. Admin gets screens to manage content releases and rules, see analytics and handle exchange cases.

## Business Requirements
- The learner sees what Bolo thinks about them and can say "this is wrong" (dismiss a pattern).
- Recommendations are few, useful, explained and easy to ignore (max 3 open).
- Owner can see how paths perform and where learners drop off without seeing personal numbers.
- Data is private, erasable and exportable.

## Technical Requirements
**Database:** `learner_profiles`, `learner_skill_history`, `learner_error_patterns`, `topic_mastery`, `learner_signals`, `learner_recommendations` (+ admin audit `learning_admin_audit`); DDL in contract 3.3, 3.4.
**API:** `GET /api/learner/summary`, pattern dismiss, recommendation act (8.3). Admin routes 8.4: overview, content list and preview, validate, release status, rules read, override, reset, analytics, audit, exchange cases and overview.
**Signals** (8.8): modules write through `signals.record`; unknown keys ignored.
**Recommendation rules:** grammar_drill, ai_speaking_first, exchange_ready, vision_scan (READY only), next_challenge, revision_add; config in rules `intelligence` block.
**Analytics:** series listed in contract 8.10, SQL only, IST days, buckets under 5 shown as "<5".
**Admin UI:** two tabs in `adminui.js`: Learning (content, releases, rules, analytics) and Exchange (cases, overview).
**Retention:** error samples 30 days, signals 180 days (daily job).

## Implementation Phases
- ⏳ M1: tables, signals module, erase and export registration.
- ⏳ M4, M5: profile and skills written by assessments and days.
- ⏳ M11: summary route, recommendations, jobs, admin routes and tabs.
- ⏳ M12: erase and security tests.

## Technical Implementation Details
Skills update by EWMA (contract 6.5). `self_level` and `ai_level` stay separate. Admin rule override keys are whitelisted in `ADMIN_EDITABLE` and checked for range; every change writes the audit table without any mobile. Publishing a release requires a stored passing validator report. Admin responses mask mobiles. Admin routes use the existing `adminGate` and are not CORS-callable.

## Success Criteria
Brief AC-19 to AC-23. Changing `rules.R1.gapPoints` in admin changes the next planned day.

## Troubleshooting
Summary empty: no assessment or day done yet (expected). Recommendation not appearing: cap of 3 reached, dismissed, or expired. Analytics shows "<5": too few learners in that group by design. Publish refused: run validate and fix failures.

## Future Enhancements
Cross-language profile, teacher view, exportable reports, A/B tests of rule values, cohort comparison.

## Dependencies
M1 tables, M4 to M6 data, M9 for exchange parts, admin gate and `adminui.js`.

## Risks
Profile mistakes feeling unfair (dismiss option, "estimated" wording); analytics privacy (bucketing, no mobiles); admin editing wrong numbers (whitelist, ranges, audit, reset).

## Notes for AI Agents
Do not add free-text learner fields. Do not put learner text in signals. Do not edit `admin.js` and `adminui.js` outside M11. Keep all numbers in config.

## Current Status
Briefed. Nothing built.

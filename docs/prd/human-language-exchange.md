# PRD: Human Language Exchange

**Status:** Briefed   **Date:** 2026-12-10   **Brief:** `docs/features/adaptive-learning.md`   **Contract:** sections 3.5, 8.6, 11
**Relation to `human-practice-call.md`:** EXTEND, do not duplicate. That PRD (live captions, translate, correct, post-call report, migrations 005 and 006, `CALL_CAPTIONS_ON`) is built INSIDE milestone M9 exactly as written. This PRD adds the exchange layer on top: profiles, reciprocal matching, availability, invitations, session plan, hints, topic cards, cases and appeals. Existing WebRTC, queue, blocks, reports, strikes and moderation in `community.js` stay and are extended through hooks.

## Overview
Two adults who each want to learn the other's language practise together by voice (video optional) in a structured 25 or 15 minute session. They find each other through reciprocal matching, invite, both accept, both join, talk with a topic card, get optional hints, and receive a post-call report. Safety tools are always one tap away.

## Business Requirements
- 18+ only at launch. AI practice comes first (a learner with low speaking is nudged to AI first, D-29).
- Video is off by default. Captions only with both consents. Hints private unless both share.
- Block, report, leave always available. Admin can review cases, act and handle appeals.
- No mobile number ever shown to another person. Public id is the community `uid`.

## Technical Requirements
**Database:** 005 `call_feature_daily`, 006 `call_reports` (from the call PRD), 035 `exchange_profiles`, 036 `exchange_availability`, 037 `exchange_invitations` (generated unique `open_pair`), 038 `exchange_sessions`, 039 `exchange_session_stats`, 040 `exchange_cases`, 041 `exchange_case_events` (DDL in contract 3.5).
**API:** profile, matches, invitations (create, list, accept, decline, cancel), topic cards, hints, session report, rating, appeals (contract 8.6); admin routes in 8.4.
**WS frames (new):** `xjoin`, `xstate`, `sharehint`; server `xjoin_state`, `hint`, and `start` carries `exchange` data. Existing frames unchanged.
**community.js hooks (M9 owns the file):** `joinExchange`, `onReport`, `exchangeGate`, blocked-mobiles helper.
**UI:** contract 12 `/exchange/*` screens, call overlay (topic card, countdown, hint button, consent) in `CallRoom.tsx`, `rtc.ts` (M10).
**Matching:** reciprocal languages, not blocked either way, adult, enabled, not suspended; score by level closeness, shared topics, goal, call preference, availability (contract 8.6). Result is an ordered list with reasons.
**Plan:** 25 min = 3 warm-up, 10 + 10 swap, 2 wrap-up; 15 min = 2, 5, 5, 3.

## Implementation Phases
- ⏳ M9: backend (call PRD phases, exchange tables, matching, invitations, `xjoin`, hints, cases, appeals, erase and export).
- ⏳ M10: frontend and call overlay.
- ⏳ M11: admin cases screen and analytics.
- ⏳ M12: security and WS tests.

## Technical Implementation Details
Invitation states: pending, ready, declined, expired, cancelled, started, completed, failed. Inviting counts as accepting; invitee accept makes `ready`; call starts when both send `xjoin` within 10 minutes. Limits: 10 invitations a day, 3 a week per person. Blocked or hidden people get a generic `NOT_AVAILABLE`. Reports from exchange calls open `exchange_cases` rows by public uid; suspend and ban go through the existing `modApply`. Caption errors use `captions_state.why`, never `t:'error'`. Talk time is measured on each phone with the VAD and sent as numbers only. Nothing is recorded.

## Success Criteria
Brief AC-14 to AC-18, AC-24. Two test sockets complete a full exchange; a blocked pair never sees each other.

## Troubleshooting
"Complete your community profile first": exchange needs a nickname profile. No matches: language pair needs a partner who teaches your target and wants your native language; widen topics and availability. Call did not start: one side did not join within 10 minutes. Captions off: one side did not consent or `CALL_CAPTIONS_ON=0`.

## Future Enhancements
Calendar booking and reminders, group exchange, rating-based matching, verified teachers, shared notebook after calls.

## Dependencies
Existing `community.js`, `rtc.ts`, TURN config, moderation, age gate, learner profile (M1, M11), `human-practice-call.md`.

## Risks
Abuse and harassment (limits, blocks, cases, appeal); small user pool (empty match lists need an honest empty state); WebRTC reliability on mobile networks; admin moderation capacity.

## Notes for AI Agents
Edit `community.js` only in M9 and only to add hooks and frames. Never expose a mobile. Never auto-enable video. Never end a call because of a caption or hint failure. Read `human-practice-call.md` in full before M9.

## Current Status
Briefed. Nothing built.

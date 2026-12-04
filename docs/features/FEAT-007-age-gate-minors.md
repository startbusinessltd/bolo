# FEAT-007: Age gate and minors policy (DPDP parental consent, Kids mode decision)

| | |
|---|---|
| **ID** | FEAT-007 |
| **Status** | Built, but switched off (`AGE_GATE=0`). Waiting for the lawyer and the DLT consent template. Plan: [FEAT-007-PLAN.md](FEAT-007-PLAN.md) |
| **Effort** | M (about 4-7 working days of engineering) plus legal advice time you cannot shorten |
| **Priority** | Before public launch. The report lists "minors and DPDP" as risk #3 and a Play launch blocker. Decide the policy now even if you build later. |

## 1. In one minute
- Today the app asks "I am 18 or older" on a switch and uses it only to unlock calls with strangers.
- Under-18 users can still use the AI tutor with no parental consent.
- We will ask for age properly, treat minors differently (safer, parent consent where the law needs it) and decide whether to build a Kids mode.
- Users and parents care about safety; the business cares about legal risk and Play approval.
- This brief is not legal advice. Everything about the law below is general knowledge and must be checked by a lawyer.

## 2. The problem today
- `src/screens/Identity.tsx`: a switch "I am 18 or older" (`adult`), saved with `api.saveMe({ username, avatar, adult, interests, learnLang, level, gender })`. Nobody checks it.
- `callReady()` in `src/lib/store.ts` needs `username`, `adult` and `gender` before the Bolo Connect human calls open. An account without 18+ sees "Set up my call profile" and no matching button (report A4). So **human calls are adults only, by self-declaration**.
- The AI tutor has no age rule. The system prompt in `server/index.js` (`tutorSystem`) says replies must be "suitable for adults and teenagers" and has safety rules (no sexual content, self-harm steering to 112 and Tele-MANAS 14416).
- Moderation: "Seems under 18" report puts the person on a 24 hour hold at once (`community.js`, tested in the report); `server/moderation.js` and the admin Reports tab handle cases.
- Sign-in is by phone number only; there is no date of birth anywhere (verified: `server/auth.js` stores mobile, name, createdAt, token version).
- The Membership page lists "Kids mode, parent view" under Family but it is not built (D3).
- Leaderboard is opt-in (`privacy.onLeaderboard` default false), usernames are checked so they do not reveal real names.

## 3. What the user will see
1. New neutral question in setup: "When were you born?" (day, month, year pickers, no typing). Not a tick-box.
2. Age 18 or more: the app works as today.
3. Age 13-17 (the exact lines depend on the law, decision 1): the tutor works in a safer mode; human calls, leaderboard and public usernames are off; a screen asks for a parent's phone to give consent (if required).
4. Under 13 (or the lower limit in law): "Ask a parent to help you" and the app does not collect data until consent.

```
When were you born?   [ 14 ] [ Mar ] [ 2011 ]
Because you are under 18, some features stay off. [ Ask a parent ]
```

## 4. How it works (explained simply)
**Analogy:** a cinema asks your age at the counter. For some films you need a parent to sign. The age is checked once, the ticket (a flag on your account) remembers it, and the guards (the server) look at the ticket, not at what you say each time.

**Technical shape**
- Store `birthYearMonth` (not the full date, if the lawyer agrees) or an `ageBand` ('under13' | '13-17' | '18+') on the server profile (`community.js` profile or the `users` record), written once and changed only through support.
- New route `POST /api/me/age` `{ year, month }` (rate limit 5 per hour); the server computes the band; the phone never sends the band.
- Server rules by band, enforced in routes, not only in the UI: calls (`/api/ws` find), leaderboard, username publishing, tutor prompt variant (`tutorSystem` gets `minor: true`), no marketing push (FEAT-005), no purchase (FEAT-006).
- Parent consent (if the law needs it, general knowledge: DPDP requires verifiable consent of a parent for under-18s; the exact method is a legal question): the parent's phone gets an OTP through the existing Fast2SMS flow (`server/auth.js`) with consent text; store `consent: { parentMobileHash, at, version }`.
- Data for minors: no tracking beyond essentials (FEAT-003 events switched to a minimum set), no targeted ads (there are none).

| Item | Detail |
|---|---|
| New routes | `POST /api/me/age`, `POST /api/me/consent/send`, `POST /api/me/consent/verify` |
| Fields | `ageBand`, `consent.at`, `consent.version`, `consent.parentHash` |
| Limits | consent code like OTP: 6 digits, 5 minutes, 5 tries |
| Enforcement points | `community.js` (calls, leaderboard, username), `progress.js` (leaderboard rows), `index.js` (`tutorSystem`), `events.js` |
| Kids mode | not in M1 to M5; see decision 2 |

## 5. Decisions the OWNER must make
1. **The age rule:** minimum age for the app and for the tutor without a parent. Recommended: ask a lawyer familiar with India's DPDP Act and Play's Families policy first. A simple safe option: **app for 18+ only** (and say so in the listing). Cost of 18+ only: you lose teenage learners, who are likely a big group for English learning. Cost of allowing minors: consent flow, restrictions, legal review.
2. **Kids mode:** build, postpone, or drop? Recommended: drop "Kids mode" from all copy now (it is not built), and decide after launch. A real Kids mode (child-directed apps have stricter Play rules) is its own large project.
3. **How to verify a parent?** OTP to a parent's number (simple, weak) versus stronger methods (costly). Recommended: ask the lawyer what is acceptable for your risk.
4. **Birth date storage:** full date, or only year and month, or just a band. Recommended: the least that works (band plus year).
5. **What to do with existing users** who ticked 18+ before: leave them, or ask once more. Recommended: ask once at next sign-in.

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | **Policy page and decisions** written with the lawyer (one page for the team) | Owner signs the age rule and consent method | `docs/` only | **Yes (no code)** |
| M2 | Remove "Kids mode / parent view" from Membership copy and plan text | No unbuilt promise in the app | `src/screens/Membership.tsx`, `src/lib/data.ts` | **Yes** |
| M3 | Age question screen replacing the tick-box; server computes the band | New accounts have a band; old accounts are asked at next sign-in | `src/screens/Identity.tsx`, `server/community.js`, `server/userdata.js` | No |
| M4 | Server enforcement for minors: calls, leaderboard, username, safer tutor prompt | Tests: a minor cannot reach `find` even with a forged client | `server/community.js`, `server/progress.js`, `server/index.js` | No |
| M5 | Parent consent flow (if required) | A test parent number approves a test child account | `server/auth.js`, new screen, `server/account.js` (export/delete includes consent) | No |
| M6 | Admin: counts by age band (counts only), minors review queue | Admin shows minors count; reports about minors get a higher priority | `server/admin.js`, `adminui.js` | No |

## 7. The first small step (one week)
- Book the lawyer; write down the 5 decisions; do M2 (copy fix). Sketch the age screen in `Identity.tsx` without shipping it.

## 8. Test plan
- API tests: a forged `adult: true` from a minor is ignored (the server sets it from the band); each restricted route answers 403 for minors.
- Manual: all three age paths on a phone; try changing the device clock; try deleting and re-registering to change the age (the same number must keep its band).
- Cannot be verified here: legal sufficiency, Play Families review. Needs a lawyer and Play Console review.

## 9. Risks and how to undo
- Lying about age is easy; this reduces risk, it does not remove it. Keep the existing "report: seems under 18" hold.
- Teenagers lost to friction: keep the question friendly and short.
- Flag `age_gate` (server) lets you switch back to the tick-box in an emergency (not recommended after launch).
- Rollback of a mistaken band: support action in admin (audit logged, like moderation actions).

## 10. Production checklist
- Security: the band is server-side only; consent codes rate limited; parent numbers hashed.
- Privacy/DPDP: privacy notice written for children and parents in plain language (and Hindi, FEAT-004); data export and deletion include the age and consent records; ability for a parent to withdraw consent and delete.
- Cost: lawyer fees (unknown); OTP SMS cost per consent (existing Fast2SMS).
- Performance: none.
- Accessibility: date pickers usable by screen readers, large targets.
- Failure paths: if consent SMS fails, the child can wait or try again; the app stays in restricted mode.
- Play: Data Safety form and target-audience answers must match this policy.

## 11. How we will know it worked
- Metrics: share of accounts by band; zero minors reaching human calls (an audit query); reports "seems under 18" per 1,000 calls (existing hold logic).
- Admin panel: under-age cases appear in Reports and "Needs attention" today; counts by band are **not available yet**.

## 12. Dependencies
- Needs first: none for M1, M2. FEAT-003 events should respect the band. FEAT-006, FEAT-011 (guest first), FEAT-013, FEAT-017 must follow the rule.

## 13. Open questions
- Does the guest flow (FEAT-011) need the age question before the first talk? (Recommended: yes, as one soft step.)
- Are the Mithi cloned voices and the AI tutor fine for teenagers under Play's policies? (Ask Play support.)
- Who in the company owns child-safety cases?

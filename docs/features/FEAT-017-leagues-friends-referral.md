# FEAT-017: Leagues, friends, streak freeze, referral

| | |
|---|---|
| **ID** | FEAT-017 |
| **Status** | Not started |
| **Effort** | M (about 8-12 working days for all four parts; each part can ship alone: streak freeze 2-3 days, leagues 3-4, friends 3-4, referral 3-4) |
| **Priority** | Medium-late. Helps retention and growth, but all four parts depend on trust in the XP system, a database, and the minors policy. |

## 1. In one minute
- Four small social and habit features: weekly leagues (compete with about 30 people), friends (see who practised), a streak freeze (skip one day without losing the streak), and referral (invite a friend, both get a reward).
- Users care: a reason to come back and to bring a friend; a safety net for a missed day.
- The business cares: referral is the cheapest growth channel; leagues and streaks are proven retention tools (general knowledge, not verified for Bolo).

## 2. The problem today
- Leaderboard: `GET /api/leaderboard?range=week|all` in `server/progress.js` returns the top 50 of people who switched on `privacy.onLeaderboard` (default **false**), with rank, username, avatar, xp, level; `me` is returned even if not in the top. `src/screens/Leaderboard.tsx` (152 lines) shows it. No leagues, no buckets, no promotion or relegation (report C1: "no leagues, freeze or friends").
- A known suite failure: "imported XP is on the all-time board only, not the weekly one" (D13, `qa/v5-backend-authz.mjs`).
- Streak: in `progress.js` line about 182 `r.streak = r.lastDay === yesterday ? r.streak + 1 : 1` when XP is earned on a new India day; the streak shown is 0 if `lastDay` is older than yesterday. A 30-day cap applies on import. There is no freeze.
- XP safeguards exist: `DAILY_CAP = 600`, game tickets, minimum 2 s per quiz question, 30 s minimum for a talk (`SESSION_MIN_S`), 60 s minimum for a call (`CALL_MIN_S`).
- Friends: none. `community.js` has blocks (up to `BLOCKS_MAX = 500`) and `uid` handles, but no friend list. Bolo shows only usernames, never real names or numbers; usernames that reveal real names go into review (`usernameReview`).
- Referral: nothing. Accounts are created by SMS only; one phone number is one account.
- Rewards screen exists (`src/screens/Rewards.tsx`, badges and medals).

## 3. What the user will see
1. **Streak freeze:** "You missed yesterday. A freeze saved your 12-day streak." Users earn a freeze (for example every 7-day streak, max 2 stored; amounts are suggestions).
2. **Leagues:** Monday to Sunday. You are put in a group of about 30 with similar level; top 5 move up a league, bottom 5 move down. Shown in the Leaderboard screen.
3. **Friends:** share an invite link or code; accepted friends see each other's streak and weekly XP only. No chat, no calls from this list.
4. **Referral:** "Invite a friend. When they finish their first 5-minute talk, you both get a streak freeze and 100 XP" (amounts are a guess for the owner to set).

```
League: Silver   Week ends in 2 days
1  Ravi   420 XP
2  Anu    390 XP
...
12 You    210 XP     [ Invite a friend ]
```

## 4. How it works (explained simply)
**Analogy:** a school sports day: you race in a small heat of similar runners, not against the whole country, and the best move up to the next heat. The streak freeze is a "free pass" for one missed day. Referral is a coupon you hand to a friend.

**Technical shape**
- Streak freeze: a counter `freezes` in the progress record; when a new day is credited and `lastDay` is exactly two days ago (one missed day), spend one freeze and keep the streak. Server only; the phone shows it (extend `Progress` in `src/lib/store.ts`). Earned by rule (streak multiples) and by referral.
- Leagues: a weekly job (at Monday 00:00 India time) makes groups of up to 30 from users who opted in and earned XP in the last 2 weeks; same level band; store `leagueId`, `tier` in the progress record or in MySQL tables (`leagues`, `league_members`; unique key on `(week, user_id)` so nobody sits in two leagues). Weekly XP comes from the existing `daily` record (`last7`). Promote and relegate at week end.
- Friends: friend code or link `bolo.bsoft.ltd/i/<code>`; `POST /api/friends/request`, `/accept`, `/remove`, `GET /api/friends` (returns uid, username, avatar, streak, week XP). Both sides must opt in; blocks always win; minors excluded by default (FEAT-007).
- Referral: each user gets a code; the new user enters it after sign-up (`POST /api/referral/claim { code }`); the reward is granted only when the new account completes the qualifying action (a talk of at least 5 minutes with credited XP), to fight fake accounts. One reward per phone number; max 10 referrals per person (suggestion).

| Item | Detail |
|---|---|
| New routes | `GET /api/league`, `GET/POST /api/friends...`, `POST /api/referral/claim`, `GET /api/referral` |
| Fields | `freezes` (0-2), `leagueId`, `tier`, `friends[]` (uids), `refCode`, `referredBy` |
| Limits | friend requests 20 per day; claims 3 attempts per hour; list sizes capped (friends 100) |
| Storage | needs the MySQL database for league queries (FEAT-002): weekly XP from `xp_events` grouped by `user_id` for the India week, `league_members` with an index on `(league_id, week_xp)` for ranking, one transaction for the weekly promote/relegate job |

## 5. Decisions the OWNER must make
1. **Which of the four first?** Recommended: streak freeze (small, popular) then referral; leagues and friends after you have enough users to fill groups of 30 (below a few hundred active users leagues feel empty).
2. **Rewards and their cost:** XP and freezes cost nothing in cash; free premium days cost AI minutes (unknown price). Recommended: freezes and XP only until pricing is decided (FEAT-006).
3. **Fraud policy:** referral for phone-number sign-ups invites fake numbers. Recommended: reward only after a real 5-minute talk, cap per person.
4. **Leagues for minors / strangers:** recommended: adults only at first, or fully anonymous usernames with no chat (as the leaderboard is today).
5. **Do friends see each other's streak without asking?** Recommended: opt in on both sides.

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | Streak freeze: server counter, earn rule, auto-use, tests with India day edges | Test: a 10-day streak survives one missed day once, not two | `server/progress.js`, `src/lib/store.ts`, `src/screens/Home.tsx` | **Yes: first release** |
| M2 | Fix D13 (weekly board import case) and add weekly boundaries test | The authz suite passes 57/57 | `server/progress.js`, `qa/v5-backend-authz.mjs` | No |
| M3 | Referral codes and claim with the 5-minute rule | A test pair: both get the reward only after the talk | new `server/referral.js`, `src/screens/Profile.tsx` | **Yes** |
| M4 | Leagues (weekly job, groups, promote/relegate) | A seeded 100-user test yields groups of at most 30 and correct moves | new `server/leagues.js`, `Leaderboard.tsx` | No |
| M5 | Friends (request, accept, list, remove) | Two accounts see each other's streak after accepting; blocks hide everything | `server/community.js` or new `server/friends.js`, new screen | No |
| M6 | Admin tools: referral abuse list, league counts | Admin shows referrals per person and flags more than 5 in a day | `server/admin.js`, `adminui.js` | No |

## 7. The first small step (one week)
- M1 (streak freeze) plus M2 (fix D13). It touches one file mostly (`progress.js`) and has clear tests.

## 8. Test plan
- Server tests with a fake clock (the progress code uses `dayOf()` and `IST`; make it injectable) for midnight and week boundaries.
- Abuse tests: self-referral with a second number, claiming twice, claiming after deleting the account.
- Two-browser-context tests for friends and blocks.
- Cannot be verified here: real social behaviour, whether leagues fill, real fraud patterns.

## 9. Risks and how to undo
- Gaming XP for leagues (cheating): existing XP guards stay; add a weekly league XP cap (the daily cap is 600).
- Referral fraud: reward only after a real talk; admin can revoke.
- Loss aversion pushes users to burnout: freeze exists; no shame messages.
- Kill switches: flags `leagues_on`, `friends_on`, `referral_on`.
- Rollback: hide the screens; keep data.

## 10. Production checklist
- Security: friend and referral routes need auth and rate limits; codes are random 8 characters; no enumeration of users (never return a phone number, as `leaderboard` already drops `mobile`).
- Privacy/DPDP: usernames only; friends are opt-in; account deletion removes friend links and referral records (add to `account.js`); no contact-book upload.
- Cost: none unless rewards use AI minutes.
- Performance: the weekly league job must run in a quiet minute and be idempotent.
- Accessibility: rank shown as text, not only colour; large rows.
- Failure paths: league job fails -> keep last week's group and retry; show "updating".
- Moderation: reports against friends feed the existing queue.

## 11. How we will know it worked
- Metrics: streak length median, share of missed days saved by freeze, invites sent per active user, referral conversion (invited who finish a 5-minute talk), league participation.
- Admin panel: **not available yet**; D1/D7 retention exists today. Needs FEAT-003 events.

## 12. Dependencies
- Needs first: FEAT-002 (queries), FEAT-007 (minors), FEAT-003 (measure). Streak freeze alone can start now.

## 13. Open questions
- Should a freeze be buyable later (FEAT-006) or never?
- Do referral links work for installs from Play (needs the Play install referrer, general knowledge) or only by typed code at first?

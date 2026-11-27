# BOLO PROJECT DEVELOPMENT REPORT

Date: 25 November 2026
Development phase: v4, cycle 1 — community calls, games and rewards, tutor coaching, voices, learning plan

Deliverable: `C:\D Drive\B-Soft\bolo\Bolo-20261125-v4.apk` (also in Downloads) — `ltd.bsoft.bolo` 1.0.3 (code 4), 5.9 MB,
signed with the key supplied on 25 Nov (SHA-256 `80:E5:5E:0A…`), API base `https://bolo.bsoft.ltd`.

**The new features in this APK do not work until the v4 server code is deployed to bolo.bsoft.ltd** (see Blockers).

## 1. Overall progress

| | |
|---|---|
| Total modules | 10 |
| Completed and verified locally | 6 — identity/profile, community calling, games and quizzes, rewards and leaderboard, progress and analytics, backend |
| Built, verified only in fallback mode (no AI key / speech server on this PC) | 3 — AI tutor coaching, voice selection, learning plan |
| Blocked | 1 — voice cloning by users (no clone-creation API on the speech server) |
| Pending | production deploy, TURN server, on-device Android test |

## 2. Agent reports

| Agent | Task | Status | Work completed | Main files | Testing |
|---|---|---|---|---|---|
| Manager | Requirements, contract, shared foundation, integration | Done | `CONTRACT-V4.md` (spec, API, file ownership); call engine; server sync; API client; routes; 5-tab navigation; integration fixes | `src/lib/rtc.ts`, `sync.ts`, `api.ts`, `store.ts`, `data.ts`, `App.tsx` | tsc, production build, browser check of 6 screens |
| UI/UX | Screens in the existing "Obsidian Neural" design system, zero-typing rule kept | Done | 11 new screens, 8 changed | `src/screens/*` | 46/46 layout checks at 360×740 and 412×880, 186 screenshots |
| Auth and profile | Username, avatar, gender, 18+ confirmation, interests, privacy, blocked users | Done | `/identity`, `/privacy`, Profile rows; sign-out now clears the previous person's data | `Identity.tsx`, `Privacy.tsx`, `Profile.tsx`, `Login.tsx` | sign-out suite 8/8 |
| AI voice tutor | Voice picker with preview; honest failure when audio cannot play | Done, voices not heard | 18 voices (10 built-in, 8 studio); selection applies to every tutor line | `VoiceSelect.tsx`, `voice.ts`, `server/index.js` | failure path 3/3; real audio not testable here |
| Conversation coach | 4 correction modes, supportive wording, detailed answers to language questions, topic guidance, no invented news | Done, AI behaviour not verified | Prompt rules on the server; "A more natural way" card, "Explained" card, end-of-talk notes | `server/index.js`, `Live.tsx`, `Recap.tsx`, `Tutor.tsx` | fallbacks only (no AI key locally) |
| Anonymous calling | Matching, real WebRTC audio, accept/skip, mute, speaker, next, report, block, feedback, suspension | Done | Registered users only; usernames only; gender preference; blocks; one call per account; rate limits | `server/community.js`, `CallLobby.tsx`, `CallRoom.tsx`, `rtc.ts` | real two-browser call 84/84 |
| Games and quiz | 16 games, 6 playable engines, offline question bank (252 questions), leaderboard, rewards | Done | Results, explanations, medals, badges; no XP for unjudged or unattempted rounds | `Games.tsx`, `Quiz.tsx`, `quizbank.ts`, `Leaderboard.tsx`, `Rewards.tsx` | games 64/65, bank 21,441 checks |
| Progress and analytics | Server-side XP, streak, stats by skill, 7-day chart, next-step suggestion, 7-day plan | Done | Plan adapts to the weakest skill; fluency trend from saved scores | `server/progress.js`, `Progress.tsx`, `Plan.tsx` | plan 9/10, API suite |
| Backend | APIs, JSON storage, signaling, moderation, anti-abuse | Done | 20 new endpoints + WebSocket; game tickets; call XP from the server's call log | `server/community.js`, `progress.js`, `index.js`, `auth.js` | API suite 225/225 |
| QA | Independent testing, bug list, regression | Done | 93 features tested, 19 bugs filed, all High/Medium fixed and re-tested | `qa/v4-*.mjs`, `qa/V4-QA-REPORT.md` | see below |

## 3. QA report

First pass: 93 features — 68 passed, 18 failed, 7 not testable locally. No Critical bugs.

| Severity | Found | Fixed and re-tested | Open |
|---|---|---|---|
| Critical | 0 | – | 0 |
| High | 3 | 3 | 0 |
| Medium | 7 | 7 | 0 (one reduced, not eliminated: see below) |
| Low | 9 | 8 | 1 (React Router warnings, harmless) |

High bugs fixed: previous user's data left on the phone after sign-out; screens drawn on top of each other after
sign-out → sign-in; recap showing invented scores when analysis failed.

Regression after fixes (local server restarted with the new code):

| Suite | Result |
|---|---|
| Backend API | 225 passed, 0 failed |
| Real two-browser call (audio, mute, end, next, report, block, gender preference, anonymity scan) | 84 passed, 0 failed |
| Sign-out / stacked screens | 8 passed, 0 failed |
| Audio failure handling | 3 passed, 0 failed |
| Leaderboard | 8 passed, 0 failed |
| Layout survey, 17 routes × 2 phone sizes | 46 passed, 0 failed |
| Games (fresh account, XP through game tickets) | 64 passed, 1 failed |
| Screens | 57 passed, 1 failed |
| Plan | 9 passed, 1 failed |

The three remaining failures are in the test scripts (a text match that does not recognise the leaderboard podium, an
unreliable click helper, and a check written for the old "degraded" answer), not in the app.

Measured locally: partner found in 7–9 ms when one is waiting; accept → audio connected in about 0.3 s (1 s on the
first call); API calls 15 ms p50. These are single-machine numbers and say nothing about real networks.

Not tested, and why:
- AI tutor answers, corrections, explanations, AI-built plans and quizzes — no AI key on this PC.
- Tutor voice, previews, listening clips as actual sound; speech recognition — no speech server or key on this PC.
- Calls across real mobile networks, and anything on an Android device — one machine, no device, no TURN server.
- The APK itself was built and its signature verified; it was not installed on a phone.

## 4. Blockers (need a decision or someone else's access)

1. **Deploy the server.** `bolo.bsoft.ltd` still runs the old API (`/api/voices` → 404). Needs: code-only deploy,
   `npm install` on the box (new package `ws`), and the `/api/ws` WebSocket block in nginx (`app/server/README-V4.md`).
2. **Signing key mismatch.** The supplied key is not the one that signed `Bolo-20261118-v3-final.apk`
   (`16:6C:8C:90…`). Phones with v3 installed must uninstall before installing this APK.
3. **TURN server.** Without one, calls between users on mobile data will often fail to connect.
4. **Voice cloning by users.** The speech server has no clone-creation API; the app offers licensed studio voices only.
5. **Accents.** All available voices are Indian English / Indian languages. Other accents need another voice provider.

## 5. Known limits

- Quiz answers are scored in the app. XP needs a server ticket and a minimum play time, and medals are capped at 12 a
  day, but a modified app could still report a perfect score. Fully closing this means serving questions from the server.
- Gender and the 18+ confirmation are self-declared. No audio is recorded, so moderation relies on reports
  (3 reporters in 7 days suspend calling for 24 hours; reports are logged for human review).
- Matching and calls live in one server process's memory; fine for the current single server, not for several.
- The "Speaker" button lowers the volume; routing to the earpiece needs a native Android plugin.
- The tutor has no news feed, so for "today's news" it asks what the learner has heard instead of inventing headlines.
- Voice names, genders and personalities are labels; nobody has listened to them against the real voices yet.

## 6. Next development phase, in priority order

1. Deploy the server, then test the APK on two phones on different networks.
2. Verify the tutor with the real AI: correction modes, explanations, tone. Listen to all 18 voices and fix labels.
3. Install a TURN server (coturn) and set `TURN_URLS` / `TURN_SECRET`.
4. Move quiz questions and scoring to the server.
5. Admin view for the reports log; native earpiece routing; Android back-button confirm inside games.
6. Put the project under git (there is no repository yet).

## 7. Manager summary

The app went from an AI-tutor-only client to a five-tab product with real user-to-user voice calls, sixteen games with
server-side rewards, a personalised plan and coaching controls. Everything that can run on this PC was run: the call
path with real audio between two browsers, the full API, every quiz engine, and the layouts. The AI-dependent
behaviour (how the tutor actually corrects and explains, how the voices sound) is implemented but unverified, because
this machine has no AI key or speech server. Nothing is deployed, and the APK has not been on a phone.

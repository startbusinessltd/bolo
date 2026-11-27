# Bolo v4 — independent QA report

Run on 2026-11-25 against the local dev stack (web `http://127.0.0.1:5199`, API `http://127.0.0.1:8787`) and, for
clean-state API cases, a throwaway API started by the test itself (temp `DATA_DIR`, `AUTH_REQUIRED=true`).
Browser: installed Chrome, headless, driven by puppeteer-core, fake microphone (`--use-fake-device-for-media-stream`).
No LLM key, no speech-to-text key and no Mithi TTS server were configured, so AI answers, real voice output and real
speech recognition are **not testable locally** and are never counted as passed.

Nothing in `src/**` or `server/**` was edited. All logs of the runs quoted here are in `qa/shots-v4/logs/`, all
screenshots (186) in `qa/shots-v4/`.

## How to repeat

| Script | What it does | Result of this run |
|---|---|---|
| `node qa/v4-api.mjs http://127.0.0.1:18987 --relax=2500` (developer's suite; start the API as its header says) | community, signaling, progress, plan, voices | **155 passed, 0 failed** (the hand-over said 156 checks; the script prints 155) |
| `node qa/quizbank-check.mjs` | built-in quiz bank | **21441 checks, 0 failed** |
| `node qa/v4-api-extra.mjs` | my extra API cases; starts and stops its own API | 169 passed, **15 failed** |
| `node qa/v4-call.mjs` | real two-browser WebRTC call, all call flows, anonymity scan | 83 passed, **1 failed** |
| `node qa/v4-games.mjs` | one full game per engine, XP/medals vs `/api/progress` | 63 passed, **2 failed** (1 real, 1 was my own row-matching regex, re-checked in `v4-leaderboard.mjs`), 3 not testable |
| `node qa/v4-leaderboard.mjs` | leaderboard screen vs API | 7 passed, **1 failed** |
| `node qa/v4-screens.mjs` | tutor, live, recap, plan, voices, privacy, identity, profile, sign-out, shared phone | 52 passed, **6 failed** (1 was an unreliable click heuristic of mine, redone properly in `v4-plan.mjs`), 3 not testable |
| `node qa/v4-plan.mjs` | every plan day opens the promised activity | 8 passed, **2 failed** |
| `node qa/v4-noaudio.mjs` | what the learner is told when no audio can be played | 0 passed, **3 failed** |
| `node qa/v4-ghost.mjs` | screens stacked after sign-out → sign-in | 5 passed, **3 failed** |
| `node qa/v4-survey.mjs` | 17 routes × 360×740 and 412×880: screenshots + layout audit | 42 passed, **4 failed** |
| `node qa/v4-latency.mjs` | API p50/p95 | numbers below |

`qa/v4-lib.mjs` holds the shared helpers. Test accounts on the dev data: mobiles `9000041101`–`9000041107`
(usernames starting `Qa…`; one was renamed by the `/identity` test). Their tokens are cached in the OS temp folder.
Scripts that sign an account out (`v4-screens`, `v4-ghost`) cost one new OTP per account on the next run; the server
allows 5 codes per number per 15 minutes and 30 per IP per hour.

## Totals

Features (numbered rows of the tables below): **93 — 68 Pass, 18 Fail, 7 Not testable locally / not tested.**
A row is Pass only when every part of it was exercised; partial coverage is said in the row. The UI audit (section E)
is not a numbered row; its one failure is bug 17.

## Feature table

### A. API (throwaway server, `qa/v4-api-extra.mjs` unless another script is named)

| # | Feature | Result | Evidence |
|---|---|---|---|
| 1 | Developer API suite re-run | Pass | `logs/v4-api.log`: 155 passed, 0 failed |
| 2 | Quiz bank check | Pass | `logs/quizbank.log`: 21441 checks, 0 failed |
| 3 | Signed-out, forged, expired, tampered, garbage tokens rejected over HTTP (7 endpoints) | Pass | 401 each; expired/forged tokens were signed with the test server's own secret |
| 4 | A socket opened before sign-out is cut off by sign-out | **Fail** | still answers `{t:"queued"}` after `POST /api/auth/signout` → bug 8 |
| 5 | Every v4 endpoint without a token → 401 `SIGN_IN` (20 endpoints, `AUTH_REQUIRED=true`) | Pass | 20 PASS lines |
| 6 | Public endpoints leak nothing | **Fail** | no mobile/secret, but `/api/health` publishes auth mode, SMS flag, TTS counters, live queue and call counts → bug 14 |
| 7 | Malformed JSON / 3 MB body | **Fail** | status 400 / 413 are right; the body is an HTML page with a stack trace and absolute server paths, not `{error}` → bug 13 |
| 8 | Field sanitising: 500 interests → 12, `<>` stripped, unknown privacy keys ignored, `uid`/`suspendedUntil`/`blocked` not writable | Pass | PASS lines |
| 9 | Username rules (18 format cases), case-insensitive uniqueness, race (exactly one winner), rename frees old name, suggestions | **Fail** | all pass except: a real name saved **after** the username is not re-checked (`Priyanka_S` + name "Priyanka Sharma") → bug 12 |
| 10 | Blocks / reports / feedback ownership: self-block, self-report, unknown uid, made-up callId, outsider feedback, outsider report, report naming a third user, bad ratings | Pass | all 404 / 400 as expected |
| 11 | Block → not matched (both search orders, past relax time) → unblock → matched | Pass | PASS lines |
| 12 | Gender preference: man+opposite vs man (no), vs woman (yes), same, both-directions rule | Pass | 5 PASS lines |
| 13 | Gate errors: `PROFILE_INCOMPLETE` (adult false), `CALLS_OFF`, `PREF_NEEDS_GENDER`, invalid find fields → `BAD_STATE` | Pass | PASS lines |
| 14 | Profile changed while waiting in the queue | **Fail** | account that switched calls off, or 18+ off, after `find` was still matched → bug 7 |
| 15 | Socket abuse: frame before auth (AUTH + close 4001), silent socket closed ~5 s, binary → 1003, >16 KB frame closed, 8 malformed frames → BAD_STATE, flood of 450 frames → 1008, re-auth cannot switch identity, max 20 unauthenticated sockets per IP | Pass | PASS lines |
| 16 | Limit on authenticated sockets per account | **Fail** | 300 of 300 sockets of one account stayed open → bug 10 |
| 17 | Signal to a non-peer; ending/accepting someone else's call by naming its `callId`; second socket of an account in a call → `BUSY` | Pass | outsider frames never reached the call; 3 × BAD_STATE |
| 18 | `find` rate limit (31st in 10 min → `RATE_LIMIT`) | Pass | 30 ok, then RATE_LIMIT |
| 19 | Progress events with hostile numbers: negative, 1e9, 1e12, "NaN", "Infinity", null, object, array/null/string bodies, missing/long/numeric id, unknown kind | Pass | clamped or 400; no NaN in `Progress` |
| 20 | XP maths and caps: 9 quiz cases, call 59/60/1800 s, 5 rewarded calls a day, vocab 20 a day, session, daily cap 600, import capped 20000/365 once | Pass | all match CONTRACT-V4 |
| 21 | Strict validation of enum/number fields | **Fail** | unknown `difficulty` silently counts as medium (30 XP); `plan/done {day:[3]}` is accepted → bug 15 |
| 22 | Rewards cannot be farmed | **Fail** | +40 platinum medals in ~1 s after the XP cap, grammar badge and weekly "3 medals" with it; an id replayed after 200 other events earned 20 XP + gold again → bugs 9, 11 |
| 23 | Leaderboard API: row shape, rank order, `onLeaderboard:false` (me null, absent for me and others), no username (absent), bad `range`, no mobile / real name | Pass | PASS lines |
| 24 | Plan API: 7 days, 10 bad `day` values → 400, other account untouched, refresh sanitises + resets, refresh limited to 6/min | Pass | PASS lines (except the array case in row 21) |
| 25 | Rate limits on writes: POST `/api/me` 30/min, leaderboard 60/min, progress event 120/min, reports 10/h, OTP resend 30 s, OTP 5 wrong tries then locked | Pass | exact counts hit |
| 26 | Rate limits on reads | **Fail** | 300 consecutive `GET /api/me` and `GET /api/progress` all 200 → bug 19 |
| 27 | Data at rest: `calls.json` holds no signaling payload | Pass | key whitelist check |

### B. Community call, two real browsers (`qa/v4-call.mjs`, `logs/call.log`)

| # | Feature | Result | Evidence |
|---|---|---|---|
| 28 | 18+/username gate: lobby locked, only "Set up my call profile", opens `/identity`; server refuses `find` | Pass | `call-01-gate-locked-360.png`; frame `PROFILE_INCOMPLETE` |
| 29 | Lobby setup at 412 and 360, Community rules sheet | Pass | `call-02-*.png`, `call-03-rules-sheet-412.png` |
| 30 | Man + "Opposite gender" is not matched with a man (16 s in one queue), is matched with a woman | Pass | `call-04-searching-412.png`, `call-05-matched-*.png` |
| 31 | Reload mid-search: page returns to setup, server queue drops the account | Pass | health `queue` 2 → 1 |
| 32 | Matched screen (other username, language, level, countdown), Accept → "Waiting", both reach `/community/call` | Pass | `call-05-matched-360.png` |
| 33 | WebRTC reaches `connected` on both sides and audio flows | Pass | inbound-rtp after 4 s: A 11661 bytes / 203 packets, B 11549 / 204, both growing; inbound `totalAudioEnergy` growing (fake-mic beep) |
| 34 | Call screen: Live pill, timer runs, no bottom nav, six controls on screen at 360×740, starter chip opens an idea | Pass | `call-06-live-360.png`, `call-07-starter-412.png` |
| 35 | Mute / unmute | Pass | muted: receiver's audio energy stops growing, sender media-source level 0, UI "You are muted"; 129 silence packets / 378 bytes in 2.5 s still sent (normal for Chrome); unmute restores |
| 36 | Speaker toggle really changes loudness | Not testable locally | only the label switch (Speaker ↔ Low) was verified; a headless browser has no speaker |
| 37 | End call: summary on both sides, right reasons, call length, microphone released | Pass | `call-09-ended-*.png`, mic tracks `ended` |
| 38 | Call XP from the server: 65 s call → +3 XP, calls +1, callSeconds +~65 on both accounts | Pass | `GET /api/progress` before/after |
| 39 | Rating the call | Pass | "Thanks for the rating." |
| 40 | Report from the ended screen: 6 reasons, confirmation, server block, line in `reports.jsonl` | Pass | `call-10-report-sheet-360.png`, `call-11-reported-360.png` |
| 41 | Next match re-queues both; "Few learners online" hint after 20 s | Pass | `call-12-search-20s-412.png` |
| 42 | Blocked pair is not matched again (36 s in the same queue, past the 30 s recent-partner hold) | Pass | both still searching |
| 43 | Cancel mid-search: setup screen, microphone released, server queue empty | Pass | mic tracks `ended`, health `queue` 0 |
| 44 | Block from inside the call: ends for both, blocker told, other side sees only "They left the call" | Pass | `call-13-block-sheet-412.png`, `call-14-blocked-summary-412.png` |
| 45 | Report from inside the call: ends for both, neutral message for the reported side | Pass | `reports.jsonl` line with reason `harassment` |
| 46 | Challenge mode: both see the same topic | Pass | `call-16-challenge-live-360.png` |
| 47 | Recent partners held apart ~30 s, then matched | Pass | matched after 30929 ms |
| 48 | Accept timeout | **Fail** | the side that accepted is told ("That match did not go ahead"); the side that did not answer lands on the setup screen with no message → bug 16; mic released |
| 49 | Skip: both back to searching, same pair not proposed again | Pass | text checks |
| 50 | Tab closed mid-call: other side gets "The connection dropped", mic released, server clean | Pass | 50 ms; `call-18-peer-dropped-360.png` |
| 51 | Leaving the lobby through the bottom nav while searching frees mic and queue | Pass | mic `ended`, queue 0 |
| 52 | Anonymity: other users' mobile number and real name (full, first, last) in DOM + localStorage snapshots, every WebSocket frame (CDP), every HTTP body | Pass | 0 hits on both remaining pages; `matched` frame carries only uid, username, avatar, lang, level; token not in the socket URL |
| 53 | Suspension after 3 reports as seen in the lobby ("Calls are paused") | Not tested | would suspend a shared dev account for 24 h; the API side passes in the developer's suite |
| 54 | 30-minute cap as seen in the call screen | Not tested | needs a 30-minute call on the dev stack; API side passes in the developer's suite with `CALL_MAX_MS` |
| 55 | Calls between two real networks / NAT / TURN, Android WebView (permission prompt, wake lock, audio routing, Bluetooth) | Not testable locally | both peers were on one loopback host; no TURN server, no device |

### C. Games (`qa/v4-games.mjs`, `v4-leaderboard.mjs`, `v4-noaudio.mjs`)

| # | Feature | Result | Evidence |
|---|---|---|---|
| 56 | Games hub at 360 and 412 | Pass | `games-hub-*.png` |
| 57 | mcq `/quiz/grammar`, easy, 8/8 → +32 XP, gold | Pass | server delta = screen value; `game-grammar-result-412.png` |
| 58 | timed mcq `/quiz/rapid`, hard, 9/12 with one real timeout ("Out of time") → +81 XP, silver | Pass | `game-rapid-*-360.png` |
| 59 | listen `/quiz/listen`, medium, 4/6 → +24 XP, bronze (scoring) | Pass | scoring only; the clip itself: row 60 |
| 60 | listen: the clip is audible | Not testable locally | `/api/tts` 503 (no Mithi) |
| 61 | listen / spell tell the learner when no audio could be played | **Fail** | with TTS down and no device voice the card says "Now answer" after 133 ms and scores the question → bug 5; `noaudio-listen-360.png` |
| 62 | order `/quiz/rearrange`, medium, 5/6 → +30 XP, silver | Pass | `game-rearrange-result-360.png` |
| 63 | spell `/quiz/spell`, hard, 6/6 → +54 XP, platinum | Pass | `game-spell-result-412.png` |
| 64 | All wrong (vocab easy 0/8) → 0 XP, no medal, review list all wrong | Pass | server medals unchanged |
| 65 | say `/quiz/pronounce` without STT: "We did not hear anything" / "We could not turn your voice into text", skip only, result "Nothing to save", no XP, no event | Pass | `game-pronounce-stt-failed-412.png` |
| 66 | say scoring maths with the transcript stubbed in the browser: 5 matching lines + one 33 % line → 5/6, +20 XP, silver, pronunciation stats +6 | Pass | STT answer faked by request interception; everything after it is real |
| 67 | say / speak with real speech recognition and real coach | Not testable locally | no STT key, no LLM key |
| 68 | speak `/quiz/daily` without STT: honest note, skip, nothing saved | Pass | `game-daily-stt-failed-412.png` |
| 69 | speak when the coach is unreachable does not hand out wins | **Fail** | transcript stubbed as 70 × "banana": score 100, 2 of 2 wins, +18 XP → bug 4; `game-story-limited-feedback-412.png` |
| 70 | No double XP on refresh / back / forward; exactly one `/api/progress/event` per finished game | Pass | xp, quizzes, medals unchanged |
| 71 | Quit mid-game (in-app arrow → confirm sheet; browser Back) awards nothing | Pass | `game-quit-sheet-412.png` |
| 72 | Review list rows and marks for every game | Pass | counts match per game |
| 73 | Celebration overlay, and the XP in the app equals the server total after it closes | Pass | local store xp = server xp after each game |
| 74 | Leaderboard screen: every API row with rank, username, level, XP; own row; week and all time; hidden notice after a fresh load; no mobile or real-name word of the other 7 accounts | Pass | `logs/leaderboard.log`, `leaderboard-*-check-360.png` |
| 75 | Leaderboard refreshes when you come back to it | **Fail** | leave and return within 0.5 s: no new request, old list shown → bug 18 |
| 76 | Rewards: four medal counts equal the server, six badges listed | Pass | `rewards-360.png` |

### D. Tutor, plan, profile, session (`qa/v4-screens.mjs`, `v4-plan.mjs`, `v4-ghost.mjs`)

| # | Feature | Result | Evidence |
|---|---|---|---|
| 77 | `/tutor`: content, correction-mode sheet (4 modes), choice persists after reload, language sheet, recent talks | Pass | `tutor-correction-sheet-360.png` |
| 78 | `/live` starts; without an LLM the tutor line says it is having trouble; correction sheet opens mid-session; a hint chip gives a turn without typing; End call → `/recap/:id` | Pass | `live-02-started-360.png` … `live-05-after-turn-360.png` |
| 79 | Session XP: 17 s → server +11 = recap "+11 XP" = local total | Pass | `/api/progress` delta |
| 80 | `/recap` is honest without an LLM | **Fail** | shows Fluency 68, Grammar 62, Pronunciation 66 for a 4-word session; the numbers are a hard-coded server fallback → bug 3; `recap-360.png` |
| 81 | `/recap/:id` unknown id → empty state | Pass | `recap-unknown-360.png` |
| 82 | Tutor answer quality, corrections, teach cards, tutor voice, understanding speech | Not testable locally | no LLM, TTS or STT |
| 83 | `/plan`: loads the server plan, Mark done (server + reload), "Adjust my plan" builds week +1 | Pass | `plan-after-done-360.png`, `plan-adjusted-360.png` |
| 84 | `/plan`: each day opens the activity it names | **Fail** | "At the airport" opens the Job interview scenario; "Words for Cricket" opens the generic word-practice screen (empty for a new learner) → bug 6; `plan-day4-scenario-target-360.png`, `plan-day2-vocab-target-360.png` |
| 85 | `/home` and `/progress` numbers equal the server | Pass | "Level 1 · 11 / 500 XP", XP 11 |
| 86 | `/voices`: 18 voices listed, Select stores and persists, shown on `/tutor`, Female filter, about sheet | Pass | `voices-selected-360.png` |
| 87 | `/voices`: preview failure is clear without Mithi | **Fail** | `/api/tts` 503 twice; nothing on screen changes → bug 5; `voices-preview-failed-360.png`, `noaudio-voice-preview-360.png` |
| 88 | `/privacy`: three switches change the server, survive reload, "Level hidden", calls-off lobby screen, switch back | Pass | `privacy-toggled-360.png`, `call-calls-off-360.png` |
| 89 | `/privacy`: blocked list (username only) and Unblock | Pass | `privacy-blocked-list-360.png` |
| 90 | `/identity` for real: suggestions, More names, name taken in the meantime → notice + fresh names, save (server values), 18+ off keeps the lobby locked with only that line missing | Pass | `identity-username-taken-360.png`, `call-gate-18-off-360.png` |
| 91 | `/profile` rows open their screens; Sign out → `/login`; old token 401; protected routes redirect; invalid token → `/login`; 15 routes without a token → `/login` | Pass | `profile-360.png`, `login-after-invalid-token-360.png` |
| 92 | Sign-out leaves nothing of the person on the phone / a second person signing in sees nothing of the first | **Fail** | name, mobile, username, gender, 18+, tutor sessions, XP stay in localStorage; the next account's `/privacy` shows the previous username, `/tutor` lists the previous talks → bug 1; `shared-phone-*.png` |
| 93 | Screens render cleanly after sign-out → sign-in | **Fail** | 2 screens drawn on top of each other after a plain sign-out/sign-in, 5 after Back + two links while signed out → bug 2; `ghost-*.png`, `identity-step2-360.png` |

### E. UI quality at 360×740 and 412×880 (`qa/v4-survey.mjs`, audits inside the other scripts)

Covered in rows above where a screenshot is named. Across 17 routes × 2 sizes (`survey-*.png`, `survey.json`):
no horizontal page scroll, no control off screen, no text clipped without ellipsis, **no text input on any v4 screen**
(the sign-in keypad is buttons), bottom nav always the 5 tabs Home, Tutor, Call, Games, Profile with the right tab lit on
`/home`, `/tutor`, `/community`, `/games`, `/profile`; sub-screens (`/plan`, `/progress`, `/voices`, `/privacy`,
`/identity`, `/leaderboard`, `/rewards`, `/quiz/*`) have a Back arrow and no nav; `/explore` shows the nav with no tab lit.
Console: no page errors; the only console errors are the expected failed requests (503 `/api/tts` and `/api/stt`, the
409 of the taken-username case, 404 `/favicon.ico`); two React Router "future flag" warnings on every load.
Touch targets under 44 px are bug 17. Not forced: the offline / server-down state of each screen (only the states that
occur naturally were seen: plan and leaderboard loading skeletons, empty blocked list, hidden-from-leaderboard,
unknown quiz, unknown recap, calls off, STT failure).

## Measured latency (local loopback, one machine)

| What | Value | Source |
|---|---|---|
| Second searcher's `find` sent → `matched` received (partner already waiting) | 8 ms, 7 ms, 9 ms | `v4-call.mjs`, page-side timestamps |
| Recent partners: both searching → matched | 30.2 s and 30.9 s (the 30 s hold) | `v4-call.mjs` |
| Last Accept sent → `RTCPeerConnection` connected | first call 954 ms (both sides); later calls 217 / 171 ms and 270 / 269 ms; median 270 ms | `v4-call.mjs` |
| `start` frame → connected | 953 / 950 ms, 215 / 162 ms, 268 / 260 ms | `v4-call.mjs` |
| Tab closed → other side shows "Call ended" | 50 ms | `v4-call.mjs` |
| `GET /api/me`, 50 calls | direct :8787 p50 15.3 ms, p95 16.6 ms; through the Vite proxy p50 5.0 ms, p95 8.2 ms | `v4-latency.mjs` |
| `POST /api/progress/event`, 50 calls | direct p50 15.4 ms, p95 16.3 ms; proxy p50 4.3 ms, p95 6.7 ms | `v4-latency.mjs` |
| `GET /api/leaderboard`, 50 calls | direct p50 15.5 ms, p95 16.6 ms; proxy p50 3.7 ms, p95 5.3 ms | `v4-latency.mjs` |

The direct numbers sit on a flat ~15 ms for every endpoint while the proxied ones are 4–5 ms; a flat step like that is a
client-side timer / connection effect of Node's `fetch` on this Windows machine, not server work. The data set was 8
accounts, so the leaderboard number says nothing about a large user base (the route sorts every account on each call).
AI reply time, time to first tutor audio and speech-recognition time were **not measured**: none of those services ran.

## Bugs

Severity: Critical = data loss / security breach / feature unusable for everyone; High = wrong or misleading result
or broken screen in a normal flow; Medium = wrong in a reachable but narrower flow, or an abuse path; Low = polish.
No Critical bug was found.

### 1. High — Sign-out leaves the previous person's data on the phone; the next account inherits it
- Steps: sign in as account 1 (has a username, a tutor session). Profile → Sign out. On the same phone sign in with a
  different mobile number that has no community profile yet. Open `/privacy`, `/tutor`, `/identity`.
- Expected: a clean app for account 2.
- Actual: after sign-out localStorage still holds `name`, `phone`, `username`, `uid`, `gender`, `adult`, `sessions`
  (full transcripts), `progress`, `xp`. Account 2's Privacy screen shows account 1's username under "What others can
  see", Tutor lists account 1's talks (their recap opens), Identity preselects account 1's username and gender and the
  18+ switch is already on. (The server still refuses calls for account 2, so there is no 18+ bypass.)
- Evidence: `logs/screens.log` lines "sign out: the previous person's data…" and "shared phone…"; `shared-phone-privacy-360.png`.
- Where: `src/screens/Profile.tsx:57` (`s.set({ token: '' })` only); `src/lib/api.ts:48` (`keepMe` returns early when the
  server profile has no username, so stale identity is kept); `src/screens/Login.tsx:91`.
- Fix: on sign-out reset the store (keep only theme/settings); on sign-in, if the stored `phone` differs from the new
  one, reset before saving the token; make `keepMe` always overwrite identity fields with the server's values.

### 2. High — Screens are drawn on top of each other after sign-out → sign-in
- Steps (shortest): Profile → Sign out → sign in again. Or: sign out, press Back, sign in.
- Expected: one screen.
- Actual: the Profile screen that was open at sign-out stays mounted under every later screen (2 `<main>` elements
  visible); each protected route touched while signed out adds another (5 screens measured). Screens have no opaque
  background, so their text shows through (`ghost-identity-360.png`, `ghost-after-signin-360.png`). They also keep
  fetching, and 3 bottom navs exist in the DOM. Only a full reload clears it.
- Evidence: `logs/ghost.log`.
- Where: `src/App.tsx:57-63` (`Gate` swaps the screen for `<Navigate>` when the token goes away) inside
  `<AnimatePresence>` at `src/App.tsx:82`: the leaving route element no longer contains a motion component, its exit
  never finishes, the element is kept, and it renders the screen again when a token returns.
- Fix: do not let a leaving route re-evaluate the gate — e.g. key the `AnimatePresence`/`Routes` block on signed-in
  state so it remounts on sign-out, or freeze `Gate`'s decision when `useIsPresent()` is false, or hard-navigate
  (`location.replace('/login')`) on sign-out and session expiry.

### 3. High — Recap shows invented scores when the analysis model is unavailable
- Steps: with no LLM reachable, Tutor → Start talking → Start talking → Hint → tap the suggested line → End call.
- Expected: "could not analyse this talk" with a retry, no numbers.
- Actual: "Your scores 68 Fluency · 62 Grammar · 66 Pronunciation — Nice session", for a 17-second talk with four
  tapped words. The same three numbers appear for every session.
- Evidence: `recap-360.png`; `/api/analyze` body in `logs/screens.log` (`"degraded":true` is sent and ignored).
- Where: `server/index.js:230-234` (hard-coded fallback, also merged under a partial model answer on line 233);
  `src/screens/Recap.tsx:114-116` (rings rendered without looking at `degraded`). Same pattern, read in code and seen at
  API level only: `server/index.js:216` `/api/assess` answers level B1, confidence 70 with `degraded:true`, and no file
  under `src/screens` reads `degraded`.
- Fix: send no scores when degraded; in Recap show the existing "Try again" state instead of rings; never merge
  fallback numbers into a real answer.

### 4. Medium — Speaking games give a perfect score and XP for anything when the coach is unreachable
- Steps: `/quiz/storytelling`, Hard, with speech-to-text working and the LLM down (STT was stubbed in the test to
  return 70 × "banana").
- Expected: no win and no XP without a real judgement (the screen already says "Feedback is limited").
- Actual: score 100, "Well spoken", 2 of 2 wins, +18 XP, quiz stats +2.
- Where: `src/screens/parts/QuizVoice.tsx:159` (length-only score) feeding `correct` in the round's `finish`.
- Fix: when `limited`, report the round as not judged (skipped) so no event is sent, or cap it below the win line.

### 5. Medium — No message when audio cannot be played (listening game, spelling game, voice preview)
- Steps: speech server down (as locally) on a device without a built-in voice (`speechSynthesis` missing — simulated;
  common in Android WebViews). Open `/quiz/listen` → Start; `/quiz/spell` → Start; `/voices` → Preview.
- Expected: "could not play the clip" with a retry, the round not scored; "preview unavailable".
- Actual: listening card switches to "Now answer" 133 ms after the round opens, the question ("How old is Ravi?") is
  scored and earns XP; spelling still says "Spell the word you hear"; the voice preview shows nothing at all.
  When the device does have a voice, `speak()` falls back to it, so a preview of a named voice plays the phone's own
  voice instead (read in code, not heard).
- Evidence: `logs/noaudio.log`, `noaudio-*.png`, `voices-preview-failed-360.png`.
- Where: `src/screens/parts/QuizRounds.tsx:22` (failure swallowed, `heard` set); `src/lib/voice.ts:101` and `:124`
  (silent resolve); `src/screens/VoiceSelect.tsx:66-69`.
- Fix: let `speak()` report whether real audio played and which source; listen round: show the failure, offer Replay
  and "skip, not counted"; preview: say it is unavailable and never use the device voice for a named voice.

### 6. Medium — Learning-plan days open the wrong activity
- Steps: `/plan` → open day 4 "At the airport" (or the default "Ordering food") → Start; open day 2 "Words for …" → Start.
- Expected: the airport / café scenario; words about the named topic.
- Actual: every scenario day opens **Job interview**; the vocabulary day opens the generic word-practice screen, which
  is the empty state "All caught up — talk to learn more" for a new learner.
- Where: `server/progress.js:123` sends slugs (`airport-check-in`, `ordering-food`, `job-interview`, …) that do not
  exist in `SCENARIOS` (`src/lib/data.ts:86-91`: `interview`, `airport`, `cafe`, …); `src/screens/parts/TutorParts.tsx:154`
  falls back to `interview`; `TutorParts.tsx:151` ignores the topic.
- Fix: use one id list on both sides (or map slugs on the client and start a free talk with the title when there is no
  scenario); open vocabulary days as a talk or word round on `d.ref`.
- Not exercised: finishing the day-7 assessment from the plan (it opens the onboarding `/assessment` screen; where it
  goes afterwards was not followed).

### 7. Medium — Switching calls off or 18+ off while waiting does not take you out of the queue
- Steps: `find`; then `POST /api/me {privacy:{allowCalls:false}}` (or `{adult:false}`); another user searches.
- Expected: removed from the queue (`CALLS_OFF` / `PROFILE_INCOMPLETE`).
- Actual: matched.
- Where: `server/community.js:337-366` (profile save never looks at `queue`); `tryMatch` (`:173`) does not re-check.
- Fix: after saving, drop the account's queue entry when it is no longer call-ready (same helper as `dropFromQueue`).

### 8. Medium — Sign-out does not end the account's signaling socket
- Steps: open the socket and authenticate; `POST /api/auth/signout`; send `find`.
- Expected: socket closed or `AUTH`.
- Actual: `{t:"queued"}` — the signed-out session can still be matched and talk.
- Where: `server/community.js:270` (token checked once); `server/auth.js:177`.
- Fix: on sign-out close every socket of that mobile (export a `kick(mobile)` from community.js), or compare the token
  version again on `find`.

### 9. Medium — Rewards trust whatever the client reports (XP-trust), and medals/badges have no cap at all
- Concrete abuse, measured on a brand-new account with no activity:
  - 1 request `POST /api/progress/import {xp:999999,streak:9999}` → 20000 XP, level 41, streak 365, Confidence badge,
    **all-time rank 1**.
  - 2 requests `{kind:'quiz',correct:50,total:50,difficulty:'hard'}` → the 600 XP daily cap, weekly rank 1.
  - 40 requests `{correct:5,total:5,difficulty:'hard',skill:'grammar'}` in about a second → **+40 platinum medals**,
    the Grammar badge and the weekly "Win 3 medals" challenge, all after the XP cap was already reached.
  - By the same route (read in code, not run): Vocabulary badge with one `{kind:'vocab',words:50}`, Speaking badge with
    two `{kind:'session',seconds:1800}`, Conversation with 20 session events, Pronunciation with 5 quiz events, and call
    XP for calls that never happened (`kind:'call'` is not compared with `calls.json`).
- What the caps do limit: 600 XP a day, 20000 imported XP once, 5 rewarded calls and 20 rewarded words a day.
  What they do not limit: medals, badges, weekly challenges, stats, level via import.
- Where: `server/progress.js:49-58` (medal per event, no limit), `:225` (import), `:107` (see bug 11).
- Fix: issue game sessions on the server (`start` returns a nonce and the items; `finish` is accepted once, after a
  plausible time), cap medals per game per day, credit calls from the server's own call log, drop or shrink the import
  and keep imported XP off the all-time board.

### 10. Medium — One account can hold unlimited authenticated sockets
- Steps: open 300 sockets with one token (15 at a time).
- Expected: a small per-account limit.
- Actual: 300 of 300 stay open; the only ceiling is the global 5000 (`community.js:443`), which one account can fill and
  so stop every new connection.
- Fix: per-account cap (3) at auth, and close idle authenticated sockets after a few minutes.

### 11. Low — A progress event id can be replayed after 200 newer ids
- Steps: send an event, send 201 other events (0-XP ones are enough), send the first again → 20 XP and a gold medal again.
- Where: `server/progress.js:107-108` (only the last 200 ids are kept). Fix: keep ids with their day and reject any
  id seen in the last N days, or derive ids on the server.

### 12. Low — Username is not re-checked when the real name is saved later
- Steps: set username `Priyanka_S` while the account has no name; `POST /api/auth/profile {name:'Priyanka Sharma'}`.
- Actual: the username stays. In the normal onboarding the name is saved first, so this needs a later name change.
- Where: `server/community.js:343` (rule applied only on username save), `server/auth.js:169`.

### 13. Low — Malformed or oversized bodies answer with an HTML error page and a stack trace
- Steps: `POST /api/me` with body `{"username": ` → 400 HTML with `SyntaxError …` and absolute paths under
  `node_modules`; a 3 MB body → 413 HTML. (Express hides the stack only when `NODE_ENV=production`; the answer is HTML
  either way, not `{ error: CODE }` as the contract says.)
- Where: `server/index.js:28` — no error-handling middleware. Fix: add one that answers `{error:'BAD_REQUEST'}` / `{error:'TOO_LARGE'}`.

### 14. Low — `/api/health` is public and shows operations data
- Body: `auth` mode, `sms` flag, TTS counters, `community:{queue,calls}` (how many people are waiting / talking).
- Where: `server/index.js:69-72`. Fix: public answer `{ok,llm,stt,mithi}` only; the rest behind a token or localhost.

### 15. Low — Loose validation
- Unknown `difficulty` counts as medium (`server/progress.js:49`) instead of 400; `plan/done {day:[3]}` marks day 3
  (`server/progress.js:255`, `Number([3]) === 3`). Fix: check type and enum, answer 400.

### 16. Low — Accept timeout says nothing to the person who missed it
- Steps: get matched, do not tap Accept for 15 s.
- Actual: back on the setup screen with no explanation (`call-17-accept-timeout-nonanswerer-412.png`).
- Where: `src/lib/rtc.ts:193` (`ended` with reason `timeout` → `idle`). Fix: keep the reason and show "You did not
  answer in time".

### 17. Low — Touch targets under 44 px
- Switches are 52×32 px: Privacy (3), Profile (4), Identity "I am 18 or older" (`src/components/ui.tsx:107`, the row
  around it is not tappable). One-letter word tiles in Sentence Rearrangement are 39×48 px ("I").
- Fix: give the switch a 44 px hit area (padding or make the row the button); `min-w-[48px]` on wide tiles.

### 18. Low — Coming back to a screen within about half a second shows the old instance
- Steps: Leaderboard → Home → Leaderboard quickly. No new `/api/leaderboard` request; the earlier list stays.
- Where: route screens keyed by pathname inside `AnimatePresence` (`src/App.tsx:82-83`): a re-added key revives the
  leaving element. Fix: refetch on `useIsPresent()` becoming true again, or key by `location.key`.

### 19. Low — Polish
- "Next match" wraps to two lines at 360 px (`call-09-ended-360.png`).
- Home at 360 px: "Minutes sp…" is cut (`survey-home-360.png`).
- `/voices` lists the raw code "OR" among language names (`survey-voices-360.png`).
- Recap says "1 min with Kai" for a 17-second talk.
- `/explore` shows the bottom nav with no tab lit.
- `GET /api/me` and `GET /api/progress` have no rate limit (300 calls in a row answered).
- Two React Router v7 future-flag warnings on every load.
- The hand-over counted 156 API checks; the suite runs 155.

## Read in code, not exercised

- `server/community.js:378`: the block list keeps 500 entries and drops the oldest, so the 501st block silently
  unblocks the first person.
- A report only needs a *match*, not a conversation (README says so): three accounts that each get matched with a
  target can suspend it for 24 h without talking.
- Deployment: `devCode` in the OTP answer and open tutor endpoints depend only on `NODE_ENV=production`
  (`server/auth.js:7,21`); a production start without it lets anyone sign in as any number. `/api/generate` passes a
  caller-written system prompt to the LLM for any signed-in user (40/min).
- Memory: per-key limiter maps, `finds`, `recent`, OTP maps are pruned on timers; `calls` is capped at 5000; no
  unbounded structure was found apart from the socket count in bug 10.

## Not tested, and why

- AI tutor replies, corrections, teach cards, plan written by the model, quiz rounds written by the model: no LLM key.
- Tutor voice, voice previews, listening clips as sound: no Mithi server; a headless browser has no speaker.
- Speech recognition (pronunciation scoring, speaking games, live tutor hearing the learner): no STT key. The say and
  speak scoring code was reached only by faking the `/api/stt` answer in the browser, and is labelled so above.
- Calls across real networks, NAT, TURN, mobile data, and anything Android (Capacitor shell, permission prompt, wake
  lock, earpiece/speaker routing, hardware Back inside a call): one machine, no device, no TURN server.
- Suspension screen after three reports and the 30-minute cap in the call screen: see rows 53–54.
- The first-run onboarding chain (welcome → language → goal → permission → assessment → DNA → account → companion →
  rhythm → identity): pages were signed in by writing the token into localStorage, as the brief allowed; only the
  keypad sign-in and `/identity` were walked for real. `/assessment` reached from the plan was opened, not completed.
- Offline / server-down states of each screen were not forced.
- Light theme, screen readers, reduced motion, landscape, sizes other than 360×740 and 412×880.
- Load: nothing was measured beyond 3 concurrent callers and 8 accounts.

## State left behind

- Dev stack untouched and still running (ports 5199 and 8787). The throwaway APIs (ports 18987, 18988) are stopped;
  every browser the scripts launched was closed.
- Dev data (`app/data/`): 7 QA accounts (`90000411xx`), their XP/medals, a few call log rows and two report lines
  (`QaBraveLotus` reported `QaCalmFalcon` and `QaSwiftTiger` once each — one report each, far from the 3 needed for a
  suspension). Blocks made by the tests were removed. Account `9000041104` now has a username and gender (18+ off).

# Bolo code map

A guide for newcomers. Every path below is relative to the app folder `bolo-app/app/` unless it starts with `docs/`. It was built by listing the real folders and reading the top comment of each file. If a file has changed since, trust the file and fix this map.

Bolo = a React web app (also wrapped as an Android app with Capacitor) that talks to one small Node server. Data is kept in JSON files, not a database. A MySQL database is decided and planned (`docs/features/FEAT-002-mysql-database.md`, `docs/decisions/ADR-001-database-mysql.md`); until it ships, read the JSON-file rows below as the truth. Future new files: `server/db.js` (pool and migrations), `server/repo/`, `server/migrations/`, `server/tools/`.

## 1. Top-level folders

| Path | What it is |
|---|---|
| `src/` | The app: screens, shared parts, logic. |
| `server/` | The Node/Express API and the admin panel page. |
| `data/` | Runtime data of the DEV server (users, progress, cache). Never commit or share it. |
| `qa/` | Test and check scripts and old QA reports. |
| `android/` | The Android project (Capacitor). `android/app/build.gradle` has signing and version rules. Native code: `android/app/src/main/java/ltd/bsoft/bolo/` (`MainActivity.java`, `BoloAutofillPlugin.java`, `BoloThemePlugin.java`). |
| `android-assets/`, `public/` | Icons, splash sources, static images (`public/img/` has companions, flags, games, hero, scenes). |
| `dist/` | Output of the web build. Generated; do not edit. |
| `../docs/` | This playbook, templates, feature briefs (repo root `docs/`). |
| `../plan/` | The original product plan (`Bolo-Language-Tutor-Plan.pdf`, `Bolo-Plan.html`). |

Other loose files: `README.md` (start here), `DESIGN-BRIEF.md` and `STYLE.md` (look and feel), `CONTRACT.md` and `CONTRACT-V4.md` (old build contracts), `CHANGELOG.md`, `.env.example` (all server settings), `Start Bolo.bat` and `dev-preview.cmd` (start the dev stack on Windows).

## 2. The app (`src/`)

Entry: `src/main.tsx` loads `src/native.ts` (Capacitor setup) and `src/App.tsx` (all the routes). `src/index.css` and `tailwind.config.js` hold the Sky theme tokens.

### Shared parts (`src/components/`)

| File | What it does |
|---|---|
| `ui.tsx` | The UI kit: Screen, Button, Card, Chip, Ring, Bar, Sheet, Toggle and more. Every screen uses it. Do not restyle per screen. |
| `Orb.tsx` | The living tutor orb and the small avatar (`MiniOrb`). |
| `Flag.tsx` | Flag for each language. |
| `Safety.tsx` | Error boundary and one wording for "why did this not load". |
| `BrandLine.tsx` | Small company line at the bottom of some screens. |

### The logic layer (`src/lib/`)

| File | What it does |
|---|---|
| `config.ts` | `API_BASE`, `APP_VERSION`, the `LEGAL` links, the `PLAY_BUILD` build flag, the auth token holder. Add new app switches here. |
| `api.ts` | Every call to the server, with time limits and error types (`ApiError`). |
| `store.ts` | The one app state (zustand), saved on the phone under the key `bolo-v1`. |
| `sync.ts` | Keeps the phone and server in step: sign-out cleanup (`clearAccount`), progress reporting, starts cloud saving. |
| `cloud.ts` | Cloud saving: merge, pull, push (see `docs/WORKED-EXAMPLE.md`). |
| `owed.ts` | The "outbox": progress results waiting for the server, kept so nothing is lost offline. |
| `voice.ts` | The voice loop: microphone, silence detection, speech playback (see section 5). |
| `rtc.ts` | Human-to-human calls: WebSocket signaling and WebRTC audio (the `useCall` store). |
| `data.ts` | Static catalogue: languages, companions, scenarios, games, stories, skills. |
| `quizbank.ts` | The quiz questions (loaded lazily). |
| `autofill.ts` | Android phone-number picker and SMS code reader (absent on the web). |
| `report.ts` | Anonymous crash reports sent to the server. |
| `age.ts` | Age gate (FEAT-007), app side: keeps what the server says about age, and picks the age or consent screen. The server decides; no `age` from the server = gate off. |

### Screens (`src/screens/`, one file per route in `src/App.tsx`)

| Group | Screens (route) and what each does |
|---|---|
| Start and sign-in | `Splash` (`/`), `Welcome` (`/welcome`), `Login` (`/login`: phone number and 6-digit code; the only text field in the app) |
| Setup | `LanguagePick` (`/language`), `Goal` (`/goal`), `Permission` (`/permission`, microphone), `Assessment` (`/assessment`, level check), `LearningDna` (`/dna`, result), `Account` (`/account`, say your name), `CompanionSelect` (`/companion`), `Rhythm` (`/rhythm`, daily slots), `Identity` (`/identity`, public username and avatar), `VoiceSelect` (`/voices`) |
| Daily use | `Home` (`/home`), `Live` (`/live`, the tutor talk), `Recap` (`/recap/:id`, after a talk), `Vocab` (`/vocab`, word cards), `Plan` (`/plan`, weekly plan), `Tutor` (`/tutor`) |
| Explore | `Explore` (`/explore`), `ScenarioBrief` (`/scenario/:id`), `Story` (`/story`), `CompanionProfile` (`/companion/:id`) |
| Games and rewards | `Games` (`/games`), `Quiz` (`/quiz/:id`), `GameArena` (`/game/:id`), `Leaderboard` (`/leaderboard`), `Rewards` (`/rewards`) |
| Progress | `Progress` (`/progress`), `Timeline` (`/timeline`), `Galaxy` (`/galaxy`, skills) |
| Community calls | `CallLobby` (`/community`, match), `CallRoom` (`/community/call`, the live call), `IncomingCall` (`/call`, call preview) |
| You | `Profile` (`/profile`, settings, sign-out, delete account), `Privacy` (`/privacy`), `Membership` (`/membership`, hidden when `PLAY_BUILD`) |
| Age gate (FEAT-007) | `AgeCheck` (`/age`, birth month and year, tap only), `ParentConsent` (`/consent`, parent's code for 13-17). Only shown when the server has the gate on. |
| Growth (Phase 4, `src/screens/growth/`) | `Certificate` (`/certificate`), `Tracks` (`/tracks`), `Track` (`/track/:id`), `IeltsMock` (`/track/ielts/mock`), `Friends` (`/friends`), `FriendInvite` (`/f/:code`, no Gate), `GrowthCards` (tiles dropped into Home, Explore, LearningDna). Logic in `src/lib/growth/` (api, tracks, qr, certImage, share, links, text); text in `src/locales/growth.ts`. Each shows only when the server switch is on. |
| Overlay | `Celebration` (drawn by `App.tsx` on top of every screen) |

Larger screens keep their pieces in `src/screens/parts/` (for example `QuizKit.tsx`, `QuizRounds.tsx`, `QuizVoice.tsx`, `QuizResult.tsx`, `CallParts.tsx`, `ExploreParts.tsx`, `OnboardParts.tsx`, `ProgressCharts.tsx`, `TutorParts.tsx`). Routes marked `Authed` need sign-in; routes marked `Gate` also need setup finished.

## 3. Store, sync and cloud saving

- **Store** (`src/lib/store.ts`): one zustand store, saved to the phone as `bolo-v1`. Holds the token, name, languages, goals, vocab cards, sessions, memory, settings, XP, streak and the outbox.
- **Progress sync** (`src/lib/sync.ts`, `src/lib/owed.ts`): the server decides all XP and streak numbers. The phone only reports what happened, with an id so a repeat is safe. Reports wait in the outbox until the server answers.
- **Cloud saving** (`src/lib/cloud.ts` and `server/userdata.js`): lessons, words, memory, level check, goals and settings are saved to the account and merged on a new phone. Never uploaded before the server copy was read. Audio is never saved.

## 4. The server (`server/`)

Start: `node server/index.js` (API on port 8787). It listens on `127.0.0.1` only; nginx sits in front (see `server/DEPLOY.md`).

| File | What it does |
|---|---|
| `index.js` | Starts Express, security, CORS, `/api/health`, speech to text (`/api/stt`), tutor chat (`/api/chat`), `/api/assess`, `/api/analyze`, `/api/explain`, `/api/generate`, text to speech (`/api/tts`), `/api/voices`. Mounts all other modules. Shuts down cleanly. |
| `auth.js` | Sign-in: mobile number + SMS code (Fast2SMS), signed tokens, rate limits (`limit()`), `requireAuth()`, the `users.json` file. |
| `community.js` | Public profiles (`/api/me`), blocks, reports, call feedback, TURN config (`/api/rtc/config`), and the WebSocket (`/api/ws`) for matching and call signaling. |
| `progress.js` | XP, streak, medals, badges, leaderboard, weekly plan (`/api/progress*`, `/api/leaderboard`, `/api/plan*`). Quiz and game XP needs a server ticket. |
| `userdata.js` | One private saved document per account (`GET` and `PUT /api/me/data`). |
| `moderation.js` | Admin review queue and actions: dismiss, pause, ban, lift (`/api/admin/mod/*`). |
| `modcore.js` | Shared moderation pieces: `moderation.json`, the audit log, ban-evasion fingerprint, webhook alert. |
| `moderate.js` | A light check of what the AI wrote, before a learner sees it. |
| `growth/` | Phase 4 (`index.js` mounts it): `cert.js` (level certificate, `/api/cert*`, `/c/:id`), `tracks.js` (`/api/track/band`), `friends.js` (`/api/friends*`, `/f/:code`, shared streak and quest via `onXpCredited`), `common.js` (switches `CERTS`/`TRACKS`/`FRIENDS`, `GET /api/growth`). |
| `admin.js` | Admin gate (key, wrong-key limit), sign-in log, growth numbers (`/api/admin/growth`), serves the admin page. |
| `adminui.js` | The whole admin page as one string (HTML, CSS, JS). No libraries. |
| `age.js` | Age gate rules (FEAT-007): the `AGE_GATE` switch and `AGE_*` settings, the age band, `isMinor()`, the guard reason, admin counts and reset. |
| `ageroutes.js` | Age routes (`POST /api/me/age`, `GET /api/admin/age`, `POST /api/admin/age/reset`) and the guard that blocks a 13-17 account until a parent says yes. |
| `consent.js` | Parent consent by OTP (`/api/me/consent/send`, `/verify`). Codes in memory only; the parent's number only as a fingerprint. |
| `account.js` | Delete account (`/api/account/delete`), data export (`/api/account/export`), crash-report intake (`/api/log`). |
| `usage.js` | Daily AI allowance per account (cost protection), resets at midnight India time. |
| `security.js` | Production start checks (refuses to start with missing secrets), security headers, allowed origins. |
| `store.js` | `jsonStore()`: the JSON files in `DATA_DIR`, atomic writes, `.bak` copies, the "damaged file is never overwritten" rule. |
| `safe.js` | Typed readers for request fields (`text`, `obj`, `list`) and handler guards so a bad request cannot end the process. |
| `tts.js` | Speech: Mithi voice server behind a cache; cuts replies into speakable pieces. |
| `mithi/mithi_server.py` | The optional local Python voice engine. |
| `DEPLOY.md`, `README-V4.md` | Deploy guide and v4 server notes. |

### Adaptive Learning (`server/learning/`, all switches off by default; contract `features/adaptive-learning-CONTRACT.md`)
| File | What it does |
|---|---|
| `index.js` | `mountLearning(app, deps)`: `GET /api/features`, registers the eraser and exporter, mounts the route files of every feature that is on. |
| `config.js`, `gate.js` | The switches (`PROGRAMS_ON`, `LEARNER_ON`, `VISION_ON`, `EXCHANGE_ON`) and `featureState()` (`OFF_BY_SWITCH`, `MYSQL_NOT_CONFIGURED`, `AGE_GATE_REQUIRED`, `OK`); `adultsOnly` (launch 18+). |
| `loader.js` | Loads every `*.routes.js` under `server/learning/**` and calls `mount(router, deps)` only for features that are on. |
| `rules.js` | The rules and program files plus admin overrides (`ADMIN_EDITABLE`, ranges). No threshold is written in code. |
| `clock.js` | `now()` / `istDay()`; `BOLO_TEST_NOW` moves time outside production. |
| `llm.js`, `prompts.js` | The only door to the AI (`ai.chat()`), with a test stub (`BOLO_TEST_LLM=stub`); prompt templates (skeleton). |
| `signals.js`, `erase.js` | Learner signals (allowed keys only); delete and export of this account's learning rows. |
| `repo/*.js` | One small repository per table group (content, learner, enrollment, assessment and audit). |
| `content/` | `programs/`, `rules/`, `banned-phrases.json` (M1) and the units, day cards and bank (M2/M3). |
| `programs/*.routes.js` + `programs/*.js` | Guided 20/30/45-day programs: recommend and enroll (`roadmap.js`, `recommend.js`), level check (`assessment.js`), the daily plan (`planner.js`, rules R1-R10), lesson blocks and tutor turn (`day.routes.js`, `blocks.js`, `tutor.js`), revision (`revision.js`, FSRS), missed days (`catchup.js`, `extra-days.js`), checkpoints and stage tests (`milestones.js`, `gates.js`), final report (`report.js`), path switch and pause (`switch.js`). |
| `scoring.js` | Skill and topic score formulas (contract 6). The only place scores are computed; the server grades every answer. |
| `learner/*.js` | One learner profile for programs, camera and exchange: profile, summary, recommendations (max 3), error patterns, retention jobs (`jobs.js`). |
| `vision/*.js` | Smart Vision: `vision.routes.js` (status, scan, ask, lessons, wrong), `strikes.js` (refused photos, camera pause), `lessons.js` (shared word explanations), `adapters/cloudflare.js`, image checks, adapter registry, test stub. The photo lives in memory for one request only; `VISION_PROVIDER=cloudflare`, or `pending`. Release checklist: `prd/smart-camera-vision-release.md`. |
| `exchange/*.js` | Human Language Exchange: profile and matching, invitations (one open per pair), sessions and report, hints, call captions and corrections, cases and appeals, erase/export, topic cards. Call hooks into `community.js`. |
| `admin/*.routes.js` | Admin Learning and Exchange tabs routes (content, releases, rules, analytics, learners, exchange cases). Behind `X-Admin-Key`. |
| `src/screens/journey/`, `src/screens/vision/`, `src/screens/exchange/`, `src/lib/learning*.ts`, `src/lib/exchange-api.ts`, `src/lib/vision/` | Web app screens and API clients for the journey (start, day, catch-up, report, learner summary), the camera and the exchange. Shown only when `GET /api/features` says the part is on. |
| `tools/validate-content.mjs`, `tools/seed-content.mjs`, `tools/lib/` | Content validator (rules V1-V20) and the idempotent, versioned seed into MySQL (`--dry-run`, `--env-file`). |

### Minor safe mode (FEAT-007): where it is enforced

Only with `AGE_GATE=1`, for a 13-17 account. The server enforces; the screens only explain.

| Spot | What happens |
|---|---|
| `server/ageroutes.js` `ageGuard` | 13-17 without consent: tutor, speech, plan, progress, calls config, saving answer 403 `CONSENT_REQUIRED`. |
| `server/index.js` (`isMinor`, `MINOR_RULES`) | Safer tutor rules added after the tutor prompt. |
| `server/index.js` `setEventGuard(isMinor)` + `server/events.js` | No analytics events kept for minors (counted as `minor` in `eventStats`). |
| `server/community.js` (`onAgeSet`, `hideMinor`, call check) | No public username, off the leaderboard, no calls with strangers. |
| `server/progress.js` leaderboard | A minor is never listed. |
| `src/screens/Identity.tsx`, `CallLobby.tsx`, `Leaderboard.tsx`, `Profile.tsx`, `Privacy.tsx` | Explain what is off and why (look for `minor`). |
| `server/adminui.js` System page, Age gate card | Counts only, and a reset for a wrong age tap. |

## 5. The voice loop (talk with the tutor)

`src/lib/voice.ts` and `src/screens/Live.tsx` on the phone; `/api/stt`, `/api/chat`, `/api/tts` on the server.

1. The phone records until about 1.3 seconds of silence.
2. It uploads the recording to `/api/stt` (speech to text, Groq Whisper).
3. `/api/chat` returns one full tutor answer as JSON (Groq, with OpenRouter as fallback).
4. The server cuts the answer into pieces; the phone fetches each piece from `/api/tts` (the Mithi voice) and plays it.
5. The microphone is closed while the tutor speaks; the learner taps to interrupt.

It is turn-based, not streaming (see `Bolo-Verification/REPORT.md`, Part C). Human calls are separate: `src/lib/rtc.ts` + `server/community.js`.

## 6. Data files (`DATA_DIR`, default `data/`)

| File | Holds |
|---|---|
| `users.json` | Accounts (keyed by mobile number). |
| `community.json` | Public profiles, blocks, reports state. |
| `progress.json` | XP, streak, medals, plan per account. |
| `userdata.json` | The saved learner document per account (cloud saving). |
| `usage.json` | Today's AI counters. |
| `calls.json` | The call log. |
| `moderation.json` | Moderation decisions and ban-evasion records. |
| `certs.json` | FEAT-030: the last level check per account and the certificates made from it. |
| `friends.json` | FEAT-032: open invites, friend pairs with shared streak, finished weekly quests. |
| `activity.json` | Sign-ins and "used the app" days (90 days kept) for admin growth. |
| `*.bak` | Copy made at each server start. |
| `reports.jsonl`, `moderation-actions.jsonl`, `admin-access.jsonl`, `client-errors.jsonl` | Append-only logs (reports, admin audit, admin sign-ins, crash reports). The first two are named in `DEPLOY.md`; only `admin-access.jsonl` and `client-errors.jsonl` were seen in the dev `data/` folder. |
| `tts-cache/` | Cached speech audio. |
| `.secret` | Auto-made signing secret when `AUTH_SECRET` is not set (dev only; production requires `AUTH_SECRET`). |

## 7. QA scripts (`qa/`) and what each proves

Run from the app folder: `node qa/<name>.mjs`. Read the top comment first; some change data. Browser scripts need Chrome at `C:/Program Files/Google/Chrome/Application/chrome.exe`.

| Script | What it proves |
|---|---|
| `v6-userdata.mjs` | Cloud saving API: revisions, 409 conflict, cleaning, size cap, privacy, delete, export. Needs your own API on port 8899 (see its top). |
| `v6-moderation.mjs` | Moderation: strikes, under-age fast track, admin actions, alerts, ban record. |
| `v6-growth.mjs` | `GET /api/admin/growth` numbers vs numbers recomputed from seed files. Starts its own servers. |
| `v6-growth-ui.mjs` | The growth card in the real admin page (headless browser). |
| `v7-age.mjs`, `v7-consent.mjs`, `v7-minors.mjs` | Age gate on the server: bands, guard, under-13 erase, parent OTP, minor safe mode (ports 8875-8877). |
| `v7-age-app.mjs`, `v7-age-ui.mjs`, `v7-minor-ui.mjs` | Age gate in the app, headless Edge (ports 8878-8881). |
| `v7-age-admin.mjs` | The Age gate card in the admin page: counts, reset with confirm, no full numbers, switch off (port 8890, headless Edge). |
| `v8-growth-api.mjs`, `v8-growth-ui.mjs`, `v8-growth-unit.mjs` | Phase 4 growth: certificate, tracks/IELTS band, friends API (ports 8953/8954); the screens in headless Edge at 360 px (8951/8952); QR maker vs python `qrcode` and the track catalogue. |
| `v5-backend-crash.mjs` | Hostile input never kills the server. |
| `v5-backend-authz.mjs` | One account cannot read or change another's data; privacy leaks; OTP abuse. |
| `v5-backend-xp.mjs` | Game tickets, XP cheating, idempotency. |
| `v5-backend-ws.mjs` | WebSocket matching and signaling edge cases. |
| `v5-backend-restart.mjs` | Files under parallel writes, restart mid-call, damaged file. |
| `v5-backend-fuzz.mjs` | Wrong types in every route and frame. |
| `v5-backend-reconnect.mjs`, `v5-backend-shutdown.mjs`, `v5-backend-suspend.mjs`, `v5-backend-clock.mjs` | Network loss in a call, clean SIGTERM stop, repeat suspensions, time-dependent XP rules. |
| `v5-backend-lib.mjs` | Shared helpers: starts a throwaway server on port 8811 (`QA_PORT`) with a fresh temp folder. |
| `v4-api.mjs`, `v4-api-extra.mjs` | Community, progress, plan, voices API suite. |
| `v4-games.mjs`, `v4-call.mjs`, `v4-screens.mjs`, `v4-plan.mjs`, `v4-survey.mjs`, `v4-leaderboard.mjs`, `v4-noaudio.mjs`, `v4-ghost.mjs`, `v4-latency.mjs`, `v4-lib.mjs` | Older real-browser and latency checks for games, calls, screens, plan and leaderboard. `v4-lib.mjs` is the shared helper. |
| `v5-flow-*.mjs`, `v5-cg-*.mjs`, `v5-int-*.mjs` | Real-browser flows, design rules, calls and games, sign-out integration. Reports: `V5-QA-FLOWS.md`, `V5-QA-CALLS-GAMES.md`, `V5-REGRESSION.md`. |
| `flow.mjs`, `login.mjs`, `langs.mjs`, `live.mjs`, `livecall.mjs`, `stuck.mjs` | Quick smoke tests: full first run, sign-in, every language tile, tutor talk, community call. |
| `_v19-lib.mjs`, `_v19-seed.mjs`, `_v19-exchange-lib.mjs`, `_v19-m6.mjs` | Shared helpers of the Adaptive Learning tests: ports 8970-8999 only, fresh temp data folders, throwaway MySQL database `bolo_test_*`, test accounts 90000xxxxx. |
| `v19-foundation`, `-content`, `-scoring`, `-planner`, `-enroll`, `-assess`, `-day`, `-revision`, `-catchup`, `-milestones`, `-paths`, `-vision`, `-exchange`, `-exchange-ws`, `-intel`, `-admin`, `-security` | Adaptive Learning API and unit tests, one script per area (see `features/adaptive-learning-TEST-PLAN.md`). |
| `v19-ui-journey`, `-ui-day`, `-ui-m6`, `-ui-exchange` | Adaptive Learning screens in a headless Chrome or Edge at 360 px (needs `puppeteer-core` and a browser). |
| `v19-all.mjs` (`npm run test:v19`) | Runs all of the above one after another, waits for ports, prints one table, exit 1 on any failure. `--no-ui`, `--only a,b`, `--env-file`. |
| `api-check.py` | End-to-end check of an API: sign-in, tutor reply, time to first sound, speech to text. |
| `quizbank-check.mjs` | Validates `src/lib/quizbank.ts`. |
| `admin-load.mjs`, `admin-bigui.mjs`, `admin-shots.mjs`, `admin-growth-*.mjs`, `seed-admin-demo.mjs`, `seed-growth-cases.mjs` | Admin speed and screenshots, and fictional demo data seeds. Seed into a fresh folder, never real data. |
| `shots.mjs`, `take.py`, `take2.py`, `restyle.py`, `upload-server.mjs`, `kit_extra.tsx.txt` | Screenshot and image helpers. Not tests. (Roles read from top comments only; `take*.py` and `restyle.py` not opened.) |

## 8. Build and release scripts

| File | What it does |
|---|---|
| `npm run dev` | API on 8787 and web on 5199 (`http://127.0.0.1:5199`). |
| `npm run typecheck` | `tsc --noEmit` only. |
| `npm run build` | Typecheck, then `vite build` into `dist/`. |
| `build-debug-apk.ps1` | Debug APK for testing on a phone. No release key. |
| `build-apk.ps1` | Signed release APK for sideloading. Stops if the key is missing. |
| `build-aab.ps1` | Signed Play Store bundle. `-DryRun` only checks tools and key. |
| `capacitor.config.ts` | Capacitor settings. |
| `package.json` `version` | The one version number. Keep `APP_VERSION` in `src/lib/config.ts` equal by hand. |

Build scripts set `VITE_API_BASE` (default `https://bolo.bsoft.ltd`). They do not set `VITE_PLAY_BUILD`; set it yourself in the shell before building if you want the Play build (not verified end to end).

## 9. Other documents to know

| Document | Use |
|---|---|
| `README.md` | Run, build, Play checklist. |
| `server/DEPLOY.md` | Put the server online, nginx, TURN, backups, admin panel, moderation runbook. |
| `CHANGELOG.md` | What changed. |
| `DESIGN-BRIEF.md`, `STYLE.md` | Visual rules. Older: `DESIGN-BRIEF.md` is the Sky restyle brief; `STYLE.md` is the "Clean Pro" brief. |
| `Bolo-Verification/REPORT.md` (in the folder that holds the `bolo-app` folder, next to it) | The full verification report, with the "wow" roadmap and "foundations first". |
| `../BOLO-V4-REPORT.md` | Historical v4 report. Not kept up to date. |

## App language

`app/src/lib/i18n.ts` + `app/src/locales/` (screen text), `app/src/lib/dataText.ts` + `locales/app-data.ts` (data.ts text), `app/server/applang.js` (server text). New screen text goes in a phrase book; `node qa/i18n-check.mjs` fails otherwise.

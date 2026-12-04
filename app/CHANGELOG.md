# Changelog

## Unreleased

Improvements made after 1.0.4:

- FEAT-001 voice speed, milestones 1-2 (streaming off by default): every spoken turn sends a `voice_turn` timing event (milliseconds only, honours the analytics opt-out), admin System page "Voice speed" card (`GET /api/admin/voice-speed`, p50/p95, target 1.2 s), benchmark `qa/v6-voice-speed.mjs` (stub or a real server), `ai.chatStream()`, `POST /api/chat/stream` (server-sent events, safety check per sentence, same answer/allowance/limits as `/api/chat`), and in the app the first sentence is spoken while the model still writes plus an adaptive end-of-speech wait (700/1300 ms); switch `VOICE_STREAMING=1`. Progress: `docs/features/FEAT-001-PROGRESS.md`.

- FEAT-002 database layer (MySQL, first release, off by default): `server/db/` (pool, umzug migrations with plain `.sql` files, repositories with json/dual/mysql adapters, startup check, keyed `/api/health` `db` field), the AI counters and cloud saving can run on MySQL store by store (`DB_MODE`, `DB_STORES`, `DB_MODE_<STORE>`; atomic counters fix D12; `UPDATE ... WHERE rev = ?` for the 409 rule), `backfill.mjs` and `verify.mjs` tools, guide `server/DATABASE.md`, test `qa/v6-db.mjs` and a MySQL 8 CI job. With the default `DB_MODE=json` nothing changes.

- Account deletion (N1, privacy): "Delete my account" now also removes the phone number from the admin sign-in log `activity.json` (every sign-in and every "used the app" day, written at once, plus any `.bak`/temp copy); all erasers now run from one place, `server/erase.js` (every new per-account store must add its eraser there); test `qa/v6-erase-all.mjs` searches every file in the data folder after a deletion. Old nightly backups still hold the data until they expire (about 5 weeks).
- App language (N2): a brand-new install now opens in the phone's language (Hindi phone -> Hindi, another language the app can explain in -> that one, anything else -> English) instead of Hindi for everyone; one-tap "English / हिन्दी" pill on Welcome and an "App language" row in Profile; a saved or restored (cloud) choice always wins over the phone default (test `qa/v6-applang.mjs`).
- Analytics consent (N3, DPDP): new "Help improve Bolo" switch on the Privacy screen (on by default, plain explanation, privacy policy link). Off stops usage events on the phone and on the server for that account (talks, calls, quizzes), deletes the account's earlier raw events, survives app and server restarts, and follows the account to a new phone (`POST /api/events/optout`; test `qa/v6-consent.mjs`).
- FEAT-020 production operations: `deploy/` tools (read-only live check, nightly backup, restore into a new folder, a local restore drill that passed 25/25, safe deploy with health check and automatic rollback, staging/production envs, pluggable process manager), GitHub Actions CI, TURN kit (hardened coturn config generator, phone test page, runbook; server credentials verified against coturn's scheme), ops alerts to a chat webhook (start/stop, disk, error and AI spikes, daily AI budget) and admin System cards for AI use and cost, disk, backup age and TURN.
- FEAT-019 AI provider layer (`server/ai/`): providers, models and fallback order set by environment, per-task routing, circuit breaker, call events without any text; 39-case rule-based evaluation set with `--compare`.
- FEAT-003 analytics: privacy-first events (no names, numbers, text or audio; keyed hash only), 90-day raw retention, erased with the account; admin Product page (funnel, activation, minutes spoken, calls, quizzes, AI cost estimate).
- FEAT-004 Hindi UI (first release): string table and the five onboarding screens in Hindi (AI draft, needs native review); English unchanged.
- FEAT-005 reminders (first release): real local "Kai is ready to talk" notifications at the chosen daily slots; permission asked only after a tap; snooze works; no exact-alarm or SMS permission.
- Database decision: MySQL (docs/decisions/ADR-001), FEAT-002 brief rewritten for MySQL.
- Fix: Android window, status bar and navigation bar now follow the light/dark theme (new BoloTheme plugin); the app shows its real version (read from package.json).
- Fix: scenario missions tick only when the tutor judges the learner really did them (no more turn counting); with no AI nothing advances.
- Honesty: no Pro badges or locks in the Play build, honest "Pro preview" wording otherwise, Membership lists only features that exist; clearer "answered too fast" quiz message; quick consecutive privacy toggles all save; 44 px scenario options; cut-off text fixed; paused and banned accounts are no longer reported as ready to call.
- Docs: feature playbook (docs/FEATURE-WORKFLOW.md, templates, code map, glossary, worked example), 20 feature briefs (docs/features) and the feature-workflow skill.
- Admin: the Overview chart is now an App growth card (Growth, New accounts, Sign-ins, Daily active, Stickiness, Retention) with 14/30/90 days, Bars/Line/Area/Table, Day/Week/Month, compare with the previous period, running total, new-vs-returning sign-ins, full screen and CSV download, backed by the new key-protected GET /api/admin/growth (counts only).
- Moderation: a Reports page next to the Logins admin page (/api/admin/moderation, same ADMIN_KEY) to review reported people and Dismiss, Pause 24 h, Pause 7 days, Ban or Lift. Pauses grow with each strike (24 h, then 7 days, then 7 days with review); only an admin can ban for good. One under-age report puts calls on hold at once for review. Optional alerts to a chat webhook (MOD_WEBHOOK_URL). A ban survives deleting the account. Every admin action is written to an audit log.
- Learners see a clear, kind message when calls are paused or turned off, with a help link.
- Learner data is saved to the account on the server (lessons, word cards, memory, level check, goals, settings) and restored on a new phone, after a reinstall or after signing out. It is merged, never overwritten, and uploaded only after the server copy was read. Audio is never saved. Included in "Delete my account" and the data export.
- Fix: double blue outline on the login phone-number field.
- Fix: the "Use my phone number" button (Google phone-number sheet) now opens.
- Login uses the phone's own keyboard (the page moves up instead of being covered).
- Self-hosted fonts and a faster start (no waiting on outside font servers).
- Account deletion inside the app.
- Daily limits on AI use per user.
- Safety rules for the AI tutor.
- Crash reports.
- Safer Android release build: a release or Play bundle can no longer be made unsigned (it stops with a clear message); one version number (`package.json`) feeds the Android version; new `build-aab.ps1` for the Play Store; scripts no longer depend on one person's PC paths; light status bar and splash that match the Sky theme; key files are git-ignored.

## 1.0.4

The "Sky" redesign:

- New blue Sky theme.
- New Explore tab.
- New Home screen.
- Games redesigned.
- Flags and photos.

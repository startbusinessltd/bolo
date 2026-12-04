# FEAT-003 progress: event and analytics pipeline (first release)

Status: done and switched on in the app (`useRouteEvents()` is in `App.tsx`), with the "Help improve Bolo" consent switch (2026-12-04).

## 1. The brief in 8 lines
1. The owner cannot answer simple questions today: how many new people really talked, how many minutes were spoken, what AI costs per person.
2. We record small, anonymous events: setup screens reached, talks, calls, quizzes, AI calls.
3. Important events are written by the server so a phone cannot fake them; a few (screens, first talk) come from the phone.
4. Nothing personal is stored: no words, voice, names, numbers or IP. A person is a keyed hash, not the phone number.
5. Raw events are kept as plain daily files for 90 days; daily totals (counts only) are kept 730 days.
6. Deleting an account deletes that person's raw events.
7. A new admin page "Product" shows the onboarding funnel, activation, minutes spoken, talks, calls, quiz plays and an AI cost estimate.
8. Everything has an off switch, and the storage shape is ready to move to MySQL later (FEAT-002).

## 2. The contract
**Envelope** (every stored line): `{ id, name, at, day, uidHash, session, app, platform, props }`
- `at` = server time in milliseconds (phone time is ignored). `day` = India day of `at`.
- `uidHash` = first 16 hex characters of an HMAC of the account with the server secret. Empty for anonymous lines (`ai_call`, `account_deleted`).
- `session` = random per app start (phone only). `app` = version. `platform` = web, android, ios, or server.
- `props` = small, allow-listed per event name (wrong types and unknown props are dropped).

**Events** (full table in `app/server/ANALYTICS.md`): from the phone `app_opened`, `onboarding_step {step}`, `first_talk_started`, `reminder_enabled`; from the server `signup`, `talk_ended {seconds, kind, degraded}`, `call_matched`, `call_started`, `call_ended {seconds}` (each with `side` a or b so one call counts once and minutes count both people), `quiz_finished {id, score}`, `ai_call {task, provider, model, latencyMs, ok, degraded, tokensIn, tokensOut}`, `account_deleted`.

**Never recorded:** transcripts, audio, names, phone numbers, usernames, free text, IP addresses.
**Retention:** raw 90 days (`EVENTS_RETENTION_DAYS`), totals 730 days. **Deletion:** account deletion removes the raw lines of its `uidHash`; totals are anonymous counts.
**Limits:** body 16 KB, 20 events per batch, 30 batches per minute per account, 1,500 phone events per account per day, 5,000 events waiting to be written.

## 3. What was built
- `app/server/events.js`: allow-list, `track()`, `recordAiCall()`, `POST /api/events`, queue and daily files, totals, pruning, `eraseEvents()`, `productSummary()`.
- Hooks (one or two lines each): `auth.js` (signup), `progress.js` (talk credited, quiz result), `community.js` (call matched, started, ended), `account.js` (erase events, count the deletion), `index.js` (mount and start). AI calls arrive by themselves from `server/ai` (`ai.on('call')`).
- `admin.js`: `GET /api/admin/product?days=` (key protected, cached 10 s). `adminui.js`: the **Product** tab (re-uses the growth chart helpers, adds about 12 KB).
- `src/lib/events.ts` (phone), one line in `Live.tsx` (first talk), `app/.env.example` (`EVENTS_ENABLED`, `EVENTS_RETENTION_DAYS`).
- `app/server/ANALYTICS.md` (guide), `app/qa/v6-events.mjs` (tests).

## 4. Tests (all run here)
- `node qa/v6-events.mjs`: 63 checks, 0 failed (API, files, privacy search of every stored file, roll-up equals an independent recomputation for 14 and 30 days, pruning, deletion, kill switch, admin gate, 200,000 events speed, page rules, headless Edge on the Product page).
- Regression runs (ports moved into 8870-8874 with temporary copies): `v6-growth` 157 passed, `v6-ops` 105 passed, `v6-moderation` 131 passed, `v6-userdata` 42 passed, `v5-backend-crash` 77 passed. `node --check` on every server file, `npx tsc --noEmit` clean.
- Admin page size: about 132 KB of the 150 KB allowed.

## 5. Not tested here
Real traffic, a real phone or Android build sending events, the `VITE_EVENTS=off` build itself (checked in the source only), real AI price lists, many days of real history (activation needs accounts older than 24 hours).

## 6. Still to do (small)
- Done: added to `app/src/App.tsx` (inside the component that calls `useLocation()`): `import { useRouteEvents } from '@/lib/events';` and the line `useRouteEvents();`.
- Owner decisions: see the report (definition of "activated", retention days, own tool or third party, a Privacy toggle).

# Bolo analytics: what is counted, what is never counted

Plain language. This is the guide to the product events (FEAT-003). Code: `server/events.js` (server), `src/lib/events.ts` (phone), the admin **Product** page (`server/adminui.js`, route `GET /api/admin/product`). Test: `qa/v6-events.mjs`.

## 1. What it is, in one minute
Every time something small happens (someone opens a setup screen, finishes a talk, ends a call) Bolo writes one short line with the time and a scrambled id. At night (and when you open the Product page) the lines are added up per day. You read the totals on the admin **Product** page. Nobody's words, voice, name or number are in those lines.

## 2. The events

| Event | Written by | Props (the only things kept) | Meaning |
|---|---|---|---|
| `app_opened` | phone | none | A signed-in person opened the app (once per app start). |
| `onboarding_step` | phone | `step`: welcome, login, language, goal, mic, assessment, account, companion, rhythm, identity, home | This person reached that screen. Stored once per person and step, so every count is people. |
| `first_talk_started` | phone | none | The person's very first tutor talk began. |
| `reminder_enabled` | phone | none | The person turned daily reminders on (will be wired when FEAT-005 ships). |
| `signup` | server | none | A new account was created (first sign-in). |
| `talk_ended` | server | `seconds` (0 to 1800), `kind` (tutor), `degraded` (optional yes/no) | A tutor talk of 30 seconds or more was credited. Written when the progress is credited, so the phone cannot fake it. |
| `call_matched`, `call_started` | server | `side` (a or b) | Two people were matched / a call began. One line per person. |
| `call_ended` | server | `seconds`, `side` | A call ended. Side `a` is the call itself (counts calls), both sides together count minutes. |
| `quiz_finished` | server | `id` (quiz name), `score` (0 to 100) | A quiz or game result arrived. |
| `ai_call` | server (from the AI layer) | `task`, `provider`, `model`, `latencyMs`, `ok`, `degraded`, `tokensIn`, `tokensOut` | One AI call. Numbers and names only. Written without any account id. |
| `account_deleted` | server | none | An account was deleted. Written without any account id. |

The phone may only send the first four. Anything else from a phone is dropped. Unknown names, unknown props and wrong types are dropped silently.

Every stored line has the same nine fields: `id`, `name`, `at` (server time, never the phone's), `day` (India day), `uidHash`, `session`, `app`, `platform`, `props`.

## 3. What is NEVER recorded
No conversation text, no transcripts, no audio, no names, no phone numbers, no usernames, no free text of any kind, no IP address, no device id, no location. The account is a `uidHash`: a keyed hash (HMAC with the server secret) of the account, cut to 16 characters. It is not the phone number and cannot be turned back into one. Props are an allow-list per event name (see `SPEC` in `events.js`).

`session` is a random id made at every app start; it is not stored on the phone and is not linked to the account. `app` is the app version, `platform` is web / android / ios.

## 4. Where it is stored and for how long
- Raw lines: `DATA_DIR/events/YYYY-MM-DD.jsonl` (one file per India day). **90 days** (`EVENTS_RETENTION_DAYS`, 7 to 365). Older files are deleted at start and every hour.
- Daily totals: `DATA_DIR/events-daily.json`: counts per day, no ids at all. Kept **730 days**. A day that has closed is never changed again.
- Deleting an account removes every raw line with that account's `uidHash` (all files). The totals are anonymous counts and stay. The deletion itself is counted as one anonymous `account_deleted` line.
- Rotating `AUTH_SECRET` changes every `uidHash` (old lines then belong to nobody). Keep the secret.
- Switch off: `EVENTS_ENABLED=0` on the server (the phone then gets `{ ok: true, dropped: true }` and nothing is written), `VITE_EVENTS=off` when building the app, or `setEventsEnabled(false)` in the app (for a future Privacy toggle).
- If a write fails the event is dropped and counted; the app and the server never stop because of it.

## 5. How the numbers are worked out
- **Onboarding funnel:** different people who reached each setup screen in the range. Each step is stored once per person, so the count is people, not visits. "Dropped off" = how many of the people on the step before did not reach this one. It includes returning people who sign in again, so the top step can be larger than the number of new accounts.
- **Activated (activation):** a new account that had a tutor talk of at least 60 seconds within 24 hours of signing up. Only accounts whose first 24 hours are over are counted. Shown as "13 of 75 new accounts".
- **Minutes spoken:** (tutor talk seconds + call seconds) / 60. In a call both people count.
- **Talks per person:** talks divided by person-days (one person who talked on a day counts once for that day).
- **Calls started / completed:** calls are counted once (side `a`). Completed = lasted at least 30 seconds. Average length = call seconds / calls ended.
- **Quiz plays:** finished quizzes and games, with or without a prize ticket.
- **AI cost:** an ESTIMATE. The AI uses counted by the server (`usage.js`, the same numbers as the System page) times your own prices (`AI_COST_*_INR`). Not a bill.
- Days before the first recorded day are empty, not zero. Under 20 people the page says the percentages are rough.

## 6. How to read the Product page
Open the admin, then **Product**. Top: six tiles for the chosen range (14, 30 or 90 days). Middle: day by day chart with tabs (Minutes spoken, Talks, Calls, Quiz plays, AI cost) and a Table view that shows every number. Bottom: the onboarding funnel. Hover or use the arrow keys on the chart to read a day. Fresh numbers appear within about 10 seconds.

## 7. The sentence for the privacy policy
"We count simple, anonymous usage events (for example that a setup screen was reached, that a talk or call ended and for how long, or that a quiz was finished) linked to a random code that we cannot turn back into your phone number. We never record what you say or write, your voice, your name or your number in these events. Raw events are deleted after 90 days, only anonymous daily totals are kept longer, and when you delete your account your events are deleted too."

## 8. Moving to MySQL later (FEAT-002)
- `events` table: `day` = `day`, `at` = `at` (as `DATETIME(3)`), `user_h` = `uidHash` (empty for anonymous lines), `name` = `name`, `props` = `props` (JSON). `session`, `app`, `platform` can go into `props` or three small columns. Partition by month and drop old partitions for the 90-day rule; erase with `DELETE ... WHERE user_h = ?`.
- `events_daily` is one row per day and name in the sketch; today's `events-daily.json` holds more per-day numbers (people, steps, talk seconds, call counts, activation, AI sums). Either keep one JSON column per day, or turn each number into a row `(day, name, n, users, sum_seconds)`: the functions `rollDay()` and `productSummary()` in `events.js` are the only code that reads the totals.
- The `final` flag of a day maps to "do not recompute this day again".

## 9. Hooking the AI layer
`events.js` subscribes itself to `ai.on('call', ...)` from `server/ai/index.js`: no change to `index.js` is needed. The AI layer sends `inputTokens` and `outputTokens`; they are stored as `tokensIn` and `tokensOut`. If the AI layer is ever moved, call `recordAiCall({ task, provider, model, latencyMs, ok, degraded, tokensIn, tokensOut })` from `events.js` once per call.

## 10. App side
One line in `src/App.tsx`, inside the router component that already uses `useLocation()` (for example next to it): `useRouteEvents();` with `import { useRouteEvents } from '@/lib/events';`. Until it is added only the first-talk event is sent from the phone, plus `app_opened` once a screen that imports the file has loaded.

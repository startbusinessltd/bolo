# FEAT-003: Event and analytics pipeline, and the matching admin pages

| | |
|---|---|
| **ID** | FEAT-003 |
| **Status** | Done — first release built and tested, plus consent switch (2026-12-04) |
| **Effort** | M (about 6-8 working days) |
| **Priority** | Start now. Every other decision (pricing, what to build next, whether voice got faster) needs numbers we do not have. |

## 1. In one minute
- Today the admin panel only knows who signed in and who "used the app" each day.
- We will record small events (app opened, call started, call finished, minutes spoken, AI cost) and show them in the admin.
- Users care: indirectly; we fix the right problems faster.
- The business cares: activation, minutes spoken, funnel drop-offs and AI cost per user decide whether the app can pay for itself.

## 2. The problem today
- `app/server/admin.js` builds everything from `activity.json`: `logins` and `days` (who used the app each day), 90 days kept (`KEEP_DAYS = 90`).
- Verified admin numbers: accounts, new, sign-ins, DAU, stickiness, D1/D7 retention, paused/banned, open reports, System health. Report B3 lists what is **missing**: activation, minutes spoken, AI cost per user, calls completed and ratings, conversion, churn, onboarding funnel, support load.
- `app/server/usage.js` counts AI calls per user per day (chat, stt, tts, other) but keeps only today.
- `progress.js` keeps `stats.speakSeconds`, `sessions`, `calls` per user and a `daily` record, but no event history.
- `src/lib/` has no event logger (`api.track` exists but only sends XP/progress events); there is no analytics SDK (good for privacy: the test saw 0 external hosts).

## 3. What the user will see
Nothing. The owner sees new admin cards, for example:
```
Funnel (last 14 days)
Opened app -> Signed in -> Chose language -> First talk -> Came back next day
```
(Layout only. No real numbers exist yet.)

## 4. How it works (explained simply)
**Analogy:** a shop counter with a tally sheet. Each time something happens we make one tick with the time. At night we add up the ticks.

**Technical shape**
- One function `logEvent(name, props)` (not `track`: `api.track` in `src/lib/api.ts` already sends XP progress events) on the phone (`src/lib/events.ts`, new) and `recordEvent(userId, name, props)` on the server (`server/events.js`, new).
- Phone events are batched and sent to `POST /api/events` (max 50 per request, max 4 KB per event, rate limited like `/api/log`, which allows 20 per hour).
- The important events (call finished, XP credited, AI cost) are written by the **server**, so the phone cannot fake them.
- Storage first: append-only `events.jsonl` in `DATA_DIR`, rotated by size like `admin-access.jsonl` (512 KB then `.1`). Later moves to the `events` table in MySQL (FEAT-002, ADR-001; sketch below).
- Events carry a hashed user id, not the phone number (`fingerprint()` in `auth.js` already makes a keyed hash). No audio, no transcript text.
- Admin gets `GET /api/admin/events/summary?days=14` (counts only, cached about 10 s like `growth`).

| Event | Created by | Key props |
|---|---|---|
| `app_open` | phone | version, platform |
| `onboard_step` | phone | step name (language, goal, mic, level, companion, rhythm, identity) |
| `talk_end` | server (when `/api/progress/event` credits a session) | mode, seconds |
| `call_end` | server (`community.js`) | seconds, reason, rating |
| `ai_use` | server (`usage.js`) | kind (chat/stt/tts/other), provider, ms, tokens when known |
| `error_shown` | phone | kind (net, limit, tutor) |
| `paywall_seen`, `plan_started` | phone, server | used by FEAT-006 |

Limits: names come from a fixed list (unknown names rejected), at most 10 props, short values.

**Storage in MySQL (M6, sketch, not final).** Events are many, small, written once and never changed, so they get their own table and a plan to keep it small:
```sql
-- sketch, not final
CREATE TABLE events (
  id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  day     DATE NOT NULL,                       -- India day of "at" (app computes it)
  at      DATETIME(3) NOT NULL,                -- UTC
  user_h  CHAR(16) CHARACTER SET ascii NOT NULL, -- keyed hash, never the phone number
  name    VARCHAR(24) CHARACTER SET ascii NOT NULL,
  props   JSON NULL,                           -- at most 4 KB, allow-listed keys only
  PRIMARY KEY (id, day),                       -- a partition key must be part of every unique key
  KEY ix_events_name_day (name, day),
  KEY ix_events_user_day (user_h, day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
PARTITION BY RANGE COLUMNS (day) (
  PARTITION p202612 VALUES LESS THAN ('2027-01-01'),
  PARTITION pmax    VALUES LESS THAN (MAXVALUE)
);
CREATE TABLE events_daily (                    -- the "daily totals" kept after the raw rows expire
  day DATE NOT NULL, name VARCHAR(24) CHARACTER SET ascii NOT NULL,
  n INT UNSIGNED NOT NULL, users INT UNSIGNED NOT NULL, sum_seconds BIGINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (day, name)
) ENGINE=InnoDB;
```
- **Retention without slow deletes:** once a month a job adds next month's partition (`ALTER TABLE events REORGANIZE PARTITION pmax INTO (...)`) and drops partitions older than the retention (`ALTER TABLE events DROP PARTITION p202606`, instant, unlike a huge `DELETE`). Before a drop, the job writes that month's totals with `INSERT ... ON DUPLICATE KEY UPDATE` into `events_daily`. Decision 2 below sets the number of days (suggested 180).
- If partitioning feels too heavy, the simple alternative is the per-day roll-up table alone plus a nightly `DELETE FROM events WHERE day < ? LIMIT 10000` repeated until nothing is left.
- Partition limits to know: partitioned InnoDB tables cannot have foreign keys, and every unique key must include `day`; **MariaDB 10.6** supports the same `PARTITION BY RANGE COLUMNS` syntax.
- Account erasure: events carry a hashed id, so erasing a person means `DELETE FROM events WHERE user_h = ?` (a scan on the `user_h` index; fine at our size) and removing the person from future roll-ups.

## 5. Decisions the OWNER must make
1. **Own pipeline or a vendor (PostHog, Mixpanel, Firebase)?** A vendor gives charts and funnels at once but sends user data to a third party (a privacy and Play Data Safety matter) and may cost money beyond a free tier (prices not verified). Own = more work, full privacy, fits the existing admin. Recommended: own, small, inside the existing admin.
2. **How long to keep raw events?** Recommended 180 days raw, then daily totals (`events_daily`); in MySQL this is the partition drop described above.
3. **What counts as "activated"?** Recommended: a talk of at least 60 seconds within 24 h of sign-up. (The server already ignores talks under 30 s, `SESSION_MIN_S = 30`.)
4. **Consent wording** in the app and privacy page (legal read for DPDP).
5. **AI prices per provider.** You must supply the real price per 1,000 tokens or per minute; none are assumed here.

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | Server `events.js` with `recordEvent`, a file store, and server-side events for talk end, call end and AI use | After a test talk the file has the rows; no phone numbers inside | new `server/events.js`, `server/usage.js`, `server/progress.js`, `server/community.js` | **Yes** |
| M2 | Phone `logEvent()` and `POST /api/events`; onboarding step events | Funnel events appear for a test account; offline events are queued and sent later | new `src/lib/events.ts`, `src/lib/api.ts`, onboarding screens | No |
| M3 | Admin "Product" tab: activation, minutes spoken per day, talks per user, calls and ratings | Cards match numbers counted by hand on a test set | `server/admin.js`, `server/adminui.js` | **Yes (owner-visible)** |
| M4 | AI cost per user and per day (needs a price table) plus an alert when a day passes a limit | Admin shows cost per active user; the `MOD_WEBHOOK_URL`-style alert fires in a test | `server/events.js`, `server/admin.js`, `.env.example` | No |
| M5 | Funnel view and CSV download (counts only, same rules as the growth CSV) | CSV equals the API row by row | `server/adminui.js` | No |
| M6 | Move storage to the MySQL `events` table (monthly partitions + `events_daily`), after FEAT-002 | Same numbers after the switch; the partition-drop job ran once on a copy | `server/events.js`, a new migration in `server/migrations/` | No |

## 7. The first small step (one week)
- Write `events.js`; record `talk_end`, `call_end` and `ai_use` from the server only. Add one admin card "Minutes spoken per day". No phone change at all.

## 8. Test plan
- Unit: unknown event names rejected, props trimmed, no phone number ever in a row (a grep-style test).
- API: rate limit returns 429; an array body returns 400 (the global rule in `index.js`).
- Admin: compare totals with a hand-counted seed (like `qa/seed-admin-demo.mjs`).
- Cannot be verified here: real traffic volume; real provider prices.

## 9. Risks and how to undo
- Disk growth: size rotation; the flag `EVENTS=off` turns `recordEvent` into a no-op (kill switch).
- Privacy slip (a transcript in props): an allow-list of props per event name; a code review rule.
- Wrong funnel numbers lead to wrong decisions: show the sample size; hide numbers under 20 people.
- Rollback: `EVENTS=off`; delete `events.jsonl`. After M6: `EVENTS=off`, and the `events` table can be dropped (it feeds nothing else).

## 10. Production checklist
- Security: `POST /api/events` needs sign-in (decide about the pre-login `app_open`; if allowed, a strict per-IP limit).
- Privacy/DPDP: hashed ids, no content, a retention rule; account deletion must erase the user's events (add to `account.js`).
- Cost: events are tiny; AI cost tracking is the point.
- Performance: batching; admin summary built in one pass and cached.
- Accessibility: not applicable (no user screen).
- Failure paths: if `/api/events` fails the phone drops events after 3 tries; it never blocks the UI.

## 11. How we will know it worked
- The owner can answer in one minute: how many new people made a 60-second talk, how many minutes were spoken yesterday, and what the AI cost per active user was.
- Admin panel: a **new "Product" tab** (not built yet). Existing growth tabs stay.

## 12. Dependencies
- Needs first: none. Better with FEAT-002 (MySQL) later. FEAT-001, FEAT-006 and FEAT-011 need this to prove they worked.

## 13. Open questions
- Should signed-out visitors (guest mode, FEAT-011) be counted with a random device id?
- Do Groq and OpenRouter return token usage in every reply? (Common for OpenAI-style APIs, but `llm()` in `index.js` ignores it today; verify.)

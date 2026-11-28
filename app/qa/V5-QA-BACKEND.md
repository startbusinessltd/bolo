# Bolo v5 — backend / security QA report

Run on 2026-11-28 on this PC (Windows 11, Node 24.19.0, express 4.22.3, ws 8.23.0). Nothing under `src/` or `server/`
was edited. The shared API on port 8787 was not used, restarted or written to. Every test ran against a throwaway API
started by the test itself (ports 8811–8813, a fresh `DATA_DIR` in the OS temp folder, `AUTH_REQUIRED=true`,
`HEALTH_KEY=qa-health`, no SMS / LLM / STT key, no Mithi). All of them are stopped.

Logs of the runs quoted here: `qa/v5-logs/*.log` (mobile numbers masked).

## What was run

| Script | What it covers | Result |
|---|---|---|
| `node qa/v4-api.mjs http://127.0.0.1:8811 --relax=2500` (server started as its header says) | developer suite | **224 passed, 0 failed** |
| `node qa/v4-api-extra.mjs` (own instance, `QA_PORT=8812`) | previous QA cycle | 159 passed, **25 failed — all 25 are stale assertions**, see below |
| `node qa/v5-backend-crash.mjs` | wrong types, prototype-pollution keys, long / deep bodies, error shapes, honest AI fallbacks | 58 passed, **20 failed** |
| `node qa/v5-backend-authz.mjs` | cross-account access, username rules, avatar, block list, suspension, block during match / call, leaderboard, OTP, limits, leak scan | 31 passed, **20 failed** |
| `node qa/v5-backend-xp.mjs` | tickets, XP / call-XP cheating, idempotency, badges (production 2 s floor) | 35 passed, **4 failed** |
| `node qa/v5-backend-ws.mjs` | second socket of an account, accept-window races, both sides Next, gender preference, suspended user, junk frames, lost network | 27 passed, **2 failed** |
| `node qa/v5-backend-restart.mjs` (about 12 min) | 720 parallel writes, kill after an acknowledged write, restart mid-session and mid-call, 500-row call log, damaged data file | 15 passed, **7 failed** |
| `node qa/v5-backend-suspend.mjs` | repeat report with an old `callId` | 1 passed, **1 failed** |
| `node qa/v5-backend-clock.mjs` | IST day change, caps resetting, ticket age, 30-day ids, Monday week (functions of `server/progress.js` with a made-up clock, no HTTP) | **13 passed, 0 failed** |

New checks in total: **180 passed, 54 failed.** A FAIL line is behaviour I consider a defect or a contract deviation;
several FAIL lines often belong to one bug below. `qa/v5-backend-lib.mjs` holds the helpers. Accounts are seeded into
the instance's own `users.json` and tokens are signed with the instance's own `AUTH_SECRET`, so runs do not use the
OTP budget; three scripts also seed `community.json` / `calls.json` to reach states that need days of real time
(said in each bug).

**The 25 failures of `v4-api-extra.mjs` are not regressions.** That script still asserts the rules from before the
v4 fixes: XP for a quiz result without a ticket (8 medal-threshold lines, daily-cap, replay and parallel-id lines),
hostile numbers being clamped instead of answered 400 (6 lines), call XP from client-reported seconds (3 lines), the
20000 XP import, and a username being renamed when the real name is saved later (now `needsUsername`). The
developer suite covers the new rules and passes. The script should be updated or retired; it was not changed here.

**Fixes of the v4 report re-checked, no regression found:** sign-out closes the sockets (v4 bug 8), profile save
takes you out of the queue (7), 2 sockets per account (10), JSON errors for bad / oversized JSON (13), public
`/api/health` has booleans only (14), strict `difficulty` / `day` validation (15), medal cap and 30-day ids (9, 11),
`needsUsername` (12), read limits on `/api/me` and `/api/progress` (19), no invented scores from `/api/analyze` and
`/api/assess` (3).

## What held up (new tests that passed)

- **Cross-account access**: no endpoint lets A read or change B's profile, blocks, progress or plan; `uid`, `mobile`,
  `suspendedUntil`, `blocked`, `usernameReview` in a body are ignored; B cannot lift A's block; reports, feedback and
  call XP need a call the caller was really in.
- **Leaks**: 1 400+ response bodies and socket frames received by 15 accounts were scanned for every other account's
  mobile number, real-name words and token: none. `matched.peer` is exactly `uid, username, avatar, lang, level`.
- **Prototype pollution**: `__proto__` / `constructor` keys in 13 endpoints and in socket frames changed nothing.
- **Tickets**: reuse, another account's ticket, another game's ticket, a made-up ticket, 10 parallel results on one
  ticket (exactly one paid), a result sent too early (id spent, ticket kept), difficulty taken from the ticket, 21st
  ticket drops the oldest, 31st start in a minute → 429, all invalid numbers → 400.
- **Call XP**: unstarted match, running call, someone else's call → `NO_CALL`; client `seconds` ignored; one credit
  per call whatever id is sent.
- **Sockets**: a second socket of the same account cannot accept, reject, end, signal or search while the first is
  matched or in a call; cancel / disconnect / sign-out / one-sided accept in the accept window all leave both sides
  and the queue in the right state; both sides pressing Next at once gives each exactly one `ended` and one `queued`;
  gender preference holds in both directions; a suspended account gets `SUSPENDED`; 17 junk frames answered
  `BAD_STATE` with the socket and the server intact; queue and call counters back to 0 after every case.
- **JSON files under load**: 720 parallel writes from 30 accounts: nothing lost, nothing duplicated, disk equals API,
  no failed save, no leftover `.tmp`. Tokens, XP, credited ids and open tickets survive a restart.
- **Honest fallbacks without AI keys**: `/api/chat` `degraded: true` with no correction and no teach card,
  `/api/analyze` `degraded` / `tooShort` with no scores, `/api/assess` exactly `{ degraded: true }`, `/api/explain`
  `degraded`, `/api/generate` `ok: false, data: null`, `/api/tts` 503 `fallback: true`, `/api/stt` 503.
- **Clock rules**: IST midnight, streak, daily / medal / call caps resetting, 2 h ticket life, exact 2 s floor,
  30-day id memory, Monday weekly challenges.

## Bugs

Severity as in the v4 report: Critical = data loss / security breach / feature unusable for everyone; High = wrong
result or broken behaviour in a normal flow; Medium = narrower flow or an abuse path; Low = polish / hardening.
**Critical 1 · High 0 · Medium 8 · Low 12.** Every entry was reproduced unless it says otherwise.

### B5-01 · Critical · One request without a token stops the whole API process

- Reproduce (no `Authorization` header needed):
  `POST /api/auth/otp/send` with body `{"mobile":{"toString":1}}`
  → the client gets a connection reset; the server process exits with code 1:
  `TypeError: Cannot convert object to primitive value … at national (server/auth.js:57:11)`.
- Same result, each one reproduced (`qa/v5-logs/v5-crash.log`, lines `KILLED BY`):

  | Request | Token | Dies at |
  |---|---|---|
  | `POST /api/auth/otp/send {"mobile":{"toString":1}}` | none | `server/auth.js:57` (called from `:135`) |
  | `POST /api/auth/otp/verify {"mobile":{"toString":1},"code":"123456"}` | none | `server/auth.js:57` (from `:161`) |
  | `POST /api/auth/otp/verify {"mobile":"9876543210","code":{"toString":1}}` | none | `server/auth.js:162` |
  | `POST /api/auth/profile {"name":{"toString":1}}` | any account | `server/auth.js:179` |
  | `POST /api/assess {"profile":null}` | any account (none when `AUTH_REQUIRED` is false, the default outside `NODE_ENV=production`) | `server/index.js:223` |
  | `POST /api/analyze {"profile":null}` | same | `server/index.js:237` |
  | `POST /api/explain {"profile":null}` | same | `server/index.js:253` |
  | `POST /api/tts {"text":{"toString":1},"lang":"en"}` | same | `server/index.js:102` |

- Expected: 400 `{ "error": "BAD_REQUEST" }` (or 500 `{ "error": "SERVER" }`), server keeps running.
- Actual: the process is gone. Every signaling socket closes with code 1006, every live call and the whole queue
  are lost, pending OTP codes are lost, rate limits reset, calls in progress are never credited (B5-08), and writes
  answered in the last ~2 ms are not on disk (B5-17). Until something restarts the process the API answers nothing.
  Whether production has a supervisor that restarts it was not checked; with one, a loop of this request keeps the
  service down.
- Cause: these routes are `async` handlers on Express 4, which does not catch a rejected handler promise; the throw
  happens outside the handler's own `try` (`String(x)` on an object whose `toString` is not a function; `profile = {}`
  as a default does not apply to `null`). Node 24 ends the process on an unhandled rejection. The error middleware at
  `server/index.js:278` never sees it. There is no `process.on('unhandledRejection')`.
- Fix direction: wrap every async route (one small `wrap(fn)` helper or Express 5), validate types before `String()`,
  use `const profile = body.profile && typeof body.profile === 'object' ? body.profile : {}`.

### B5-02 · Medium · One earlier reporter can suspend a user again and again with the old `callId`

- State (seeded into the test instance exactly as the server writes it; real time cannot be advanced): T was reported
  by R1, R2, R3 two days ago about three old calls, was suspended 24 h, the suspension is over
  (`GET /api/me` → `suspendedUntil: 0, callReady: true`).
- Reproduce: R1 alone sends `POST /api/reports {"uid":"<T>","callId":"<the 2-day-old callId>","reason":"spam"}`
  → `200 {"ok":true}`. `GET /api/me` as T → `suspendedUntil` = now + 24 h. `reports.jsonl` line says
  `"suspended":true`. No new call is needed (R1 has T blocked and can never meet T again).
  Also reproduced with a fresh match instead of the old id (`v5-backend-authz.mjs`): T, while on the accept screen,
  gets `error SUSPENDED`.
- Expected: a suspension needs 3 distinct reporters about new incidents; a repeat from someone who already reported
  does not count again.
- Actual: the repeat replaces R1's entry with a fresh timestamp, the list still has 3 entries, T is not currently
  suspended, so a new 24 h starts. Stored after the repeat: ages 2.0, 2.0, 0.0 days.
  Not reproduced, follows from the same lines: if all three repeat inside each 7-day window the entries never age out
  and T stays suspended for as long as the old calls are in the call log.
- Cause: `server/community.js:444-447` — the filter drops only the reporter's own old entry, then
  `reports.length >= 3 && !suspended(...)` is evaluated on every report; reports that already caused a suspension are
  not cleared or marked, and the same `callId` can be reported any number of times.

### B5-03 · Medium · A block (or a report, which blocks) does not stop a match or call that already exists

- Reproduce 1 (accept window): A and D are matched. A sends `{t:'accept'}`, then `POST /api/blocks {"uid":"<D>"}`
  → `200`. D sends `{t:'accept'}`. A receives `{t:'start', …}`; A's `{t:'signal'}` is relayed to D.
  Frames A got: `ready, queued, matched, start`.
- Reproduce 2 (in a call): C and D are in a call. `POST /api/blocks {"uid":"<D>"}` as C → `200`. Afterwards D gets no
  `ended`, and C's next `{t:'signal',data:{ice:'after-block'}}` still reaches D.
- Expected: blocking ends the pending match (`declined` for the other side, like a profile save does) and ends a
  running call for both sides.
- Actual: the block only affects future matching. The README says a user can be reported from the accept screen;
  after "accept, then report" the reported person can still start the call. In a call the server relies on the app
  to hang up.
- Cause: `server/community.js:422-427` (and the block inside `/api/reports`, `:443`) never looks at `live` /
  `matches`; `dropFromQueue` (`:346`) is only called for the account's own profile changes and for a suspension.

### B5-04 · Medium · `avatar` accepts free text and it is shown to other users

- Reproduce: `POST /api/me {"avatar":"9876543210"}` → `200`, `avatar: "9876543210"`.
  `POST /api/me {"avatar":"insta-id_bravelotus-22"}` → `200`. The next person matched with that account receives
  `{"t":"matched","peer":{"uid":"…","username":"BraveLotus22","avatar":"insta-id_bravelotus-22","lang":"en","level":"B1"}}`.
  The same string is in every leaderboard row and block-list row of that user.
- Expected (CONTRACT-V4 §1): `avatar` is an id from `AVATARS`; anything else → 400.
- Actual: any 1–32 characters of `[A-Za-z0-9_-]` are stored and sent to strangers: a phone number or a social handle
  fits. Whether the app prints an unknown avatar id was not checked (client is out of scope here); the server sends it.
- Cause: `server/community.js:390` checks only the character set.

### B5-05 · Medium · Staff / brand names and profanity are accepted as usernames

- Reproduce: `POST /api/me {"username":"<name>"}` → `200` for each of `Admin`, `Administrator`, `Moderator`,
  `BoloSupport`, `Bolo_Official`, `BoloTeam`, `Support`, `System`, `Bolo`, and for `Fuck_You1`, `SexyBitch99`,
  `Madarchod1`.
- Expected: reserved words and an abuse word list are refused (`BAD_USERNAME`). The contract says names are chosen
  from server suggestions, but the API takes any string that fits the pattern.
- Actual: a stranger in a voice call can appear as "BoloSupport" or "Moderator" (asking for an OTP is the obvious
  use), and abusive names reach the matched screen and the leaderboard.
- Cause: `server/community.js:79-83` — format, 5 digits and real name only; no reserved list, no word list.

### B5-06 · Medium · The 2 s-a-question floor is per ticket, so a day's medals and XP take 10 seconds

- Reproduce (production default `QUIZ_MIN_MS_PER_Q`, fresh account): 13 × `POST /api/progress/start
  {"gameId":"grammar","difficulty":"hard"}`; wait 10 s; 13 × `POST /api/progress/event {"id":"<new>","kind":"game",
  "gameId":"grammar","ticket":"<ticket i>","total":5,"correct":5,"skill":"grammar"}` (all 13 answered in 154 ms).
- Observed: **+585 XP, 12 platinum medals, the `grammar` badge, weekly "Win 3 medals" 3/3** — 11 s after the first
  ticket was opened. That is 65 "answered" questions; at 2 s each they need 130 s.
- Expected: the time floor counts across the account's open tickets (or one running game per account / per game),
  so "how fast" is really limited.
- Cause: `server/progress.js:57-63` compares each ticket only with its own start time; `:52` allows 20 open tickets.
  (The answers themselves are still trusted — the README says so; this bug is that the one check that exists is
  bypassed by opening tickets in parallel.)

### B5-07 · Medium · After a lost network the same account gets `BUSY` for about 26 s (up to ~40 s)

- Reproduce: socket 1 of an account sends `find` (→ `queued`), then stops reading (the test pauses its TCP socket:
  no pong, no close — a phone that changed network). A new socket of the same account authenticates and sends `find`
  every ~4.5 s.
- Observed: `error BUSY` on 10 tries in a row; the first `queued` came **25.5 s** later (two runs: 25.6 s, 25.5 s).
- Expected: the newer socket of the same account replaces the stale queue entry (or the old socket is probed at
  once), so the user can search again within a few seconds.
- Actual: the dead socket keeps the account's one `live` slot until the 20 s ping round finds it (20–40 s). The
  3-socket rule only replaces *idle* sockets. Not run but the same code path: when the network is lost during a call,
  the reconnected socket can do nothing and the peer hears silence until the ping round ends the call.
- Cause: `server/community.js:251-252` (`BUSY` whenever another socket of the account is live) and the only liveness
  check being the 20 s interval at `:501`.

### B5-08 · Medium · A call that is cut by a server restart or crash is never credited

- Reproduce: two accounts in a call for 62 s; the server process is killed and started again; then
  `POST /api/progress/event {"id":"c-<callId>","kind":"call"}`.
- Observed: `{"gained":0,"reason":"NO_CALL",…}`; `stats.calls` 0 → 0, `callSeconds` 0 → 0. The row in `calls.json` is
  `{start: <set>, seconds: 0}` with no `end`. Rating and reporting that call still work (they need only `start`).
- Expected: 3 XP, calls +1, about 62 s (at least the time up to the last save).
- Actual: every call that is live at a deploy, a restart or a crash (see B5-01) is lost for XP, the "Speak 30
  minutes" challenge, the `confidence` and `speaking` badges, for both people, for good.
- Cause: `server/community.js:113` (`callFor` needs `c.end`); `end` and `seconds` are written only in `endCall`
  (`:235-236`); nothing closes open rows when the log is loaded (`:98`) and there is no shutdown handler.

### B5-09 · Medium · An unreadable data file is treated as "first run" and then overwritten

- Reproduce: stop the server; cut `progress.json` to half its length (a copy that was interrupted, a bad restore);
  start the server.
- Observed: it starts with its normal one-line log. `GET /api/progress` for an account that had 150+ XP → `xp: 0,
  level: 1`. After the next event from any account `progress.json` is 868 bytes with 2 accounts (before: 46 247 bytes,
  30 accounts); no copy of the damaged file is kept. The same with `users.json` cut by 20 bytes: every token answers
  `401 SIGN_IN`, and the next sign-in rewrites the file with that one account.
- Expected: refuse to start (or at least log loudly and move the bad file aside) — never replace a file that could
  not be parsed.
- Cause: `server/community.js:18` and `server/auth.js:43` — `catch { /* first run */ }` does not tell "file missing"
  from "file unreadable". (The server's own writes are atomic — the 720-write test and the kill tests left no torn
  file — so this needs damage from outside the process.)

### B5-10 · Low · Look-alike usernames are accepted; a freed name can be taken at once

- Reproduce: A is `TalkStar27`. Another account: `POST /api/me {"username":"TaIkStar27"}` (capital i) → `200`; also
  `Ta1kStar27`, `TalkStar_27`, `Talk_Star27`, `TalkStarZ7` → `200`. (`TALKSTAR27` / `talkstar27` → 409, correct;
  Cyrillic `Аdmin77` → 400, correct.) A renames to `TalkComet55`; a second account takes `TalkStar27` in the same
  second → `200`.
- Expected: names that differ only by `l/I/1`, `O/0` or underscores are treated as taken; a freed name has a
  cool-down. Actual: none of that. Cause: `server/community.js:384` compares only the lower-cased string; `:403`
  frees the old name immediately.

### B5-11 · Low · The real-name and phone-number rules are bypassed with underscores

- Reproduce (real name "Chirag Vohra"): `Chirag99`, `xVOHRAx`, `ChiragVohra` → 400 (correct); `Chi_rag_V`,
  `C_h_i_r_a_g`, `Vohr_a`, `Ch1rag_V0hra` → `200`. The account's own number `P<10 digits>` → 400 (correct); the same
  digits as `P9718_5930_02` → `200`.
- Cause: `server/community.js:80-82` — `includes()` on the raw name and `\d{5,}`, with `_` not stripped first.

### B5-12 · Low · The 501st block silently unblocks the first blocked person

- State: K has 500 blocked uids, L is the oldest (seeded; 500 real blocks need 500 accounts and 17 minutes of rate
  limit). Reproduce: `POST /api/blocks {"uid":"<M>"}` as K → `200 {"ok":true}`. `GET /api/blocks` no longer lists
  L, and K and L are matched with each other on the next search (`matched` frame received).
- Expected: 400 "block list full", or keep everyone. Cause: `server/community.js:421` (`p.blocked.shift()`).
  (The v4 report listed this as read in code; it is reproduced now.)

### B5-13 · Low · A username that gives away the real name stays on the leaderboard while "under review"

- Reproduce: username `LuckyRiver71`, some XP, then `POST /api/auth/profile {"name":"Lucky Sharma"}` →
  `needsUsername: true, callReady: false`. `GET /api/leaderboard?range=week` as another account still lists
  `LuckyRiver71`.
- Expected: hidden from other users until a new username is saved (calls are already locked for the same reason).
- Cause: `server/progress.js:302` checks `username` and `onLeaderboard`, not `usernameReview`.

### B5-14 · Low · Equal XP gets different ranks

- Reproduce: two accounts with 15 XP each → `GET /api/leaderboard` rows `rank 2` and `rank 3` (alphabetical).
- Expected: shared rank. Cause: `server/progress.js:305-307` (rank = array index).

### B5-15 · Low · Changing gender while waiting with `pref: 'opposite'` leaves the socket queued for nothing

- Reproduce: a man sends `find` with `pref:'opposite'` (→ `queued`); `POST /api/me {"gender":"other"}`; a woman
  starts searching. No frame reaches the first socket, the queue holds 2, they are never matched. A fresh `find` with
  the same values answers `PREF_NEEDS_GENDER`.
- Expected: `error PREF_NEEDS_GENDER` and out of the queue, like `CALLS_OFF`. Cause: `server/community.js:409-410`
  — `gate()` (`:63`) does not look at the queued preference.

### B5-16 · Low · The `confidence` badge is earned with ten 1-second calls between two accounts

- Reproduce: two accounts match, accept, end after ~0.6 s, claim `c-<callId>`, ten times (33 s in the test, with
  `MATCH_RELAX_MS` shortened; about 5 minutes with the production 30 s hold). `GET /api/progress` → `calls: 10,
  callSeconds: 10, xp: 0, badges: ["confidence"]`.
- Expected: only calls of 60 s or more count toward the badge (the XP rule already says so).
- Cause: `server/progress.js:95` (`sec > 0` → `calls++`), `:111`.

### B5-17 · Low · A write is acknowledged before it is on disk

- Reproduce: `POST /api/progress/event` → `200` with the new totals → kill the process at once → restart → `GET`:
  the event is gone in **12 of 12** trials (profile saves: 8 of 8). With a pause of 2 ms or more between the answer
  and the kill: 0 of 24 lost.
- Impact: small window, but it is exactly the window of a crash caused by another request (B5-01). The client keeps
  the id as "sent", so the XP is not retried.
- Cause: `server/community.js:21-31` — `save()` is not awaited by the routes (only `users.json` is, `auth.js:173`),
  and there is no flush on `SIGTERM`.

### B5-18 · Low · Only 500 matches survive a restart, so an older call cannot be reported, rated or claimed

- Reproduce (`FIND_MAX` and `MATCH_RELAX_MS` raised for speed): a real call; 505 further matches (not accepted);
  restart. `POST /api/reports` / `/api/calls/feedback` / call event for the first call → `404 NO_CALL`, `404 NO_CALL`,
  `reason: NO_CALL`. Before the restart the report still worked (memory holds 5000).
- Impact: every *match* is a row (accepted or not), so on a busy day 500 rows are minutes, and after a restart a
  harassment report about a call from a little earlier is refused.
- Cause: `server/community.js:103` (`slice(-500)`).

### B5-19 · Low · Error answers that are not `{ error: CODE }` or carry the wrong status

- `GET /api/does-not-exist`, `POST /api/me/extra`, `PUT /api/me` → 404 with Express's HTML page (`text/html`),
  not JSON (contract: every error is JSON).
- A client mistake answered as `500 {"error":"SERVER"}`: `Content-Type: application/json; charset=klingon`;
  `Content-Encoding: bogus`; a multipart upload to `/api/stt` with the file in a field not named `audio`.
  Expected 415 / 400.
- Degraded answers carry internal error text: `/api/chat` → `"error":"no provider configured"`, `/api/tts` →
  `"error":"fetch failed"`. Not reproduced (no keys here), read at `server/index.js:52` and `:213`: with a provider
  configured the same field forwards up to 200 characters of the provider's own error body to the app.
- Cause: no JSON 404 handler; `server/index.js:278-284` maps only two error types and ignores `err.status`.

### B5-20 · Low · Real-name field takes any type; four endpoints have no rate limit

- `POST /api/auth/profile {"name":{"a":1}}` stores the name `[object Object]`; `{"name":["Zed","Q"]}` stores
  `Zed,Q`; `{"name":12345}` stores `12345` (`GET /api/auth/me` shows it). These then feed the username rule.
  Cause: `server/auth.js:179` (`String(...)`, no type check).
- 300 parallel calls, 0 answered 429: `POST /api/auth/profile` (rewrites `users.json` every time),
  `GET /api/blocks`, `GET /api/rtc/config`, `GET /api/auth/me`. Public `GET /api/health` is also unlimited and makes
  an outbound request to the speech server on every call (100 parallel calls answered in 130 ms here, with Mithi
  down). Cause: no `limit(...)` on `server/auth.js:178`, `:191`, `server/community.js:416`, `:467`,
  `server/index.js:72`.

### B5-21 · Low · Anyone can void the code a number is waiting for

- Reproduce: the owner asks for a code; a stranger sends `POST /api/auth/otp/verify` with a wrong code 5 times; the
  owner's correct code now answers `429 {"error":"TOO_MANY","retryIn":30}`. Second way: the stranger calls
  `/api/auth/otp/send` for that number 31 s later (→ `200`); the owner's first code answers `400 WRONG_CODE`.
- Impact: with the 5 sends per 15 minutes per number, a script can keep one number from signing in. No account can
  be taken over this way (the lock itself is right); the limits are per number only, so the attacker is not slowed.
- Cause: `server/auth.js:166-167` (tries are per number, whoever sends them), `:155` (a new send replaces the code).

## Documented limits, measured again (not filed as new bugs)

`server/README-V4.md` "Honest limits" says session length and vocabulary counts are trusted. Measured on a fresh
account, so the size of it is known:

- 60 × `{"kind":"session","seconds":0}` in **0.76 s** → 600 XP (the daily cap), level 2, `conversation` badge, top of
  the weekly board. A session of 0 seconds still earns the flat 10 XP (`server/progress.js:74-76`).
- One `{"kind":"vocab","words":50}` → `vocabulary` badge. Two `{"kind":"session","seconds":1800}` → `speaking` badge
  and "Speak 30 minutes" 30/30.
- Results refused with `NO_TICKET` still count in `stats` (19 quizzes, 90/90 after 2 paid results in the test); that
  is the contract, and it only changes the account's own numbers and plan focus.
- A `0/0` result uses its ticket up (0 XP, no `reason`); the real result sent afterwards is `NO_TICKET`.
- Three colluding accounts can suspend someone (README); B5-02 is the part that goes beyond that.

## Inferred from the code, not reproduced

- B5-01 in production mode: whether a supervisor restarts the process, and how fast, is unknown.
- B5-02 kept up forever by three reporters; B5-07 during a call (only the queued case was run).
- Provider error bodies reaching the client (in B5-19); `/api/stt` buffers a 20 MB upload before it checks that
  speech-to-text is configured (`server/index.js:80-83`).
- The suggestion pool is 18 × 18 × 90 = 29 160 names (`server/community.js:84-94`); when most are taken
  `/api/username/suggest` returns fewer than 6, possibly none, and the app has no typed fallback.
- A token with a third segment appended (`<token>.junk`) is accepted (`server/auth.js:71`); harmless, noted only.

## Not tested, and why

- AI answer quality, real speech recognition, real TTS: no keys, no Mithi. Only the fallback paths ran.
- Real SMS delivery and anything with `NODE_ENV=production` (no `devCode`, tutor endpoints behind auth): every
  instance ran in dev mode with `AUTH_REQUIRED=true`.
- Real time: the 24 h suspension, the 7-day report window, 30-day id memory and the 2 h ticket life were reached by
  seeded files or a made-up clock, never by waiting. The 30-minute call cap was not re-run (the developer suite
  covers it with `CALL_MAX_MS`).
- TURN credentials (`TURN_URLS` / `TURN_SECRET` unset), nginx / `TRUST_PROXY=1` (so the per-IP limits were only seen
  from 127.0.0.1), more than one server process, TLS.
- Load: the largest run was 30 accounts / 720 parallel requests and 505 matches by one pair. Nothing about
  thousands of users (leaderboard sort, whole-file rewrites) was measured.
- What the app does with any of this (an unknown avatar id, `BUSY` after a reconnect, `NO_CALL`): client code was
  out of scope.

## State left behind

- New files: `qa/v5-backend-lib.mjs`, `qa/v5-backend-crash.mjs`, `-authz`, `-xp`, `-ws`, `-restart`, `-suspend`,
  `-clock`, the logs in `qa/v5-logs/`, this report.
- The dev stack on port 8787 and `app/data/` were not touched. Ports 8811–8813 are free again. The throwaway data
  folders (`bolo-qa5-*` in the OS temp folder) were deleted.

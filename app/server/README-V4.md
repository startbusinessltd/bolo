# Bolo API v4 — community calls, progress, voices

Spec: `CONTRACT-V4.md` sections 1–3. Code: `server/community.js` (profiles, blocks, reports, `/api/ws` signaling and
matchmaking), `server/progress.js` (XP, medals, badges, leaderboard, plan), `server/index.js` (voices, tutor prompt),
`server/store.js` (the JSON files: load, atomic save, damaged-file rule), `server/safe.js` (typed readers for request
fields, the wrapper that sends any handler failure to the error path, the last-resort process handlers).
Tests: `qa/v4-api.mjs` (developer suite), `qa/v4-api-extra.mjs`, `qa/v5-backend-*.mjs` (each starts its own
throwaway instance; `QA_PORT` picks the port; `v5-backend-fuzz.mjs` sends wrong types to every route and frame).

## Environment variables added

| Variable | Default | Meaning |
|---|---|---|
| `TURN_URLS` | – | Comma-separated TURN urls, e.g. `turn:turn.example.org:3478,turns:turn.example.org:5349` |
| `TURN_SECRET` | – | coturn `static-auth-secret` (`use-auth-secret`). With both set, `/api/rtc/config` adds 1-hour credentials: username `<expiry>:<uid>`, credential base64 HMAC-SHA1 |
| `MATCH_RELAX_MS` | `30000` | Queue time after which a recent partner (last 5, past 30 min) may be matched again |
| `MATCH_LEVEL_RELAX_MS` | `12000` | Queue time after which any CEFR level is accepted |
| `MATCH_ACCEPT_MS` | `15000` | Time both sides have to accept a match |
| `CALL_MAX_MS` | `1800000` | Call length cap (30 min) |
| `FIND_MAX` | `30` | `find` frames allowed per account per 10 min |
| `QUIZ_MIN_MS_PER_Q` | `2000` | Least time per question between `POST /api/progress/start` and the result for the game ticket to count |
| `HEALTH_KEY` | – | When set, `GET /api/health` with header `X-Health-Key: <value>` also returns `tts` (speech cache counters) and `community` (`queue`, `calls`). Without it those counters are not served at all |

The six from `MATCH_RELAX_MS` to `QUIZ_MIN_MS_PER_Q` exist for tests; leave them unset in production. Existing variables (`DATA_DIR`, `AUTH_REQUIRED`,
`TRUST_PROXY`, `GROQ_API_KEY`, …) are unchanged. The community and progress endpoints always need a signed-in
account, also when `AUTH_REQUIRED=false`.

## Data files (all in `DATA_DIR`, written atomically, mode 600)

| File | Content |
|---|---|
| `community.json` | mobile → `{ uid, username, gender, adult, avatar, level, learnLang, interests, privacy, blocked[uid], reports[{by, at, reason}], suspendedUntil, oldNames[{k, until}] }` (`oldNames`: usernames the account left, held for it for 14 days) |
| `calls.json` | The last 5000 matches/calls: `{ id, a, b (mobiles), at, start, seconds, lang, mode, end, fb }`. Used to prove two users shared a call (reports, feedback, call XP). Over 5000, matches nobody accepted are dropped first. While a call runs, `seconds` is its length so far (written every 10 s) and `end` is missing; `end: 'restart'` = it was running when the server stopped. No audio, no signaling data |
| `reports.jsonl` | One line per report for human review: time, callId, reason, call length, reporter and reported (mobile, uid, username), `counted` (did it count toward a suspension), whether it caused a suspension |
| `progress.json` | mobile → XP, streak, per-day counters (20 days), medals, badges, stats, open game tickets (5), `playedUntil` (where the account's paid game time ends), `longCalls` (calls of 60 s or more), credited event ids (30 days, 5000) and the last 200 other ids, current plan |
| `userdata.json` | mobile → `{ rev, updatedAt, data }`: the learner's saved document (lessons, vocabulary, memory, level check, settings), at most 600 KB each. A plain JSON file: a database is needed for many thousands of users |
| `<name>.json.bak` | For each of `users.json`, `community.json`, `calls.json`, `progress.json`: a copy of the file as it was read at the last successful start |
| `<name>.json.corrupt-<time>` | Appears only when a file could not be parsed at start: the damaged file, untouched (see below) |

These files hold mobile numbers; nothing from them is sent to another user except uid, username, avatar, lang, level.
Back them up together with `users.json`. The `.bak` and `.corrupt-*` copies hold the same kind of data: keep them as
private as the originals and delete `.corrupt-*` copies once they are dealt with.

### Durability and damaged files (`server/store.js`)

- A write is tmp file + `fsync` + rename. Every route that changes an account, a profile, a block list, a report or
  progress answers only after that write is done, so what the app was told is on disk even if the process is killed
  right after the answer. If the write fails the route answers 500 `SERVER` and the log says `<file> SAVE FAILED`.
- On `SIGTERM` / `SIGINT` the server ends the running calls in the call log (both sides get `ended`, reason `drop`),
  writes every file synchronously and exits 0. A crash or `kill -9` cannot do that: there the 10 s heartbeat of the
  call log limits what a call loses.
- A data file that exists but is not valid JSON (cut short by a bad restore, a full disk, an interrupted copy), or
  that holds the wrong kind of value, is **never** treated as "first run" and never overwritten. The server copies it
  to `<file>.corrupt-<the file's own change time>` (one copy, however often the start is retried), logs
  `DATA FILE DAMAGED: …` with the path of the copy and of the `.bak`, and **exits with code 1**. To recover: restore
  the file from a backup (or from `<file>.bak`, the state at the previous start), or move it away to start empty on
  purpose, then start again. The same holds for an unreadable `users.json` and for a `.secret` that is cut short.
  A supervisor that restarts the process will loop on this until the file is fixed; that is intended.
- No request can end the process: every handler (sync or async) fails through the Express error path, body fields
  are type-checked before use, WebSocket frame handlers are guarded, and `uncaughtException` /
  `unhandledRejection` are logged (`UNCAUGHT EXCEPTION (still serving)`) instead of ending the process. Watch the
  log for those two lines: each one is a bug to fix, not normal noise.

## nginx

`/api/ws` is a WebSocket on the same port as the HTTP API. It needs the upgrade headers and a read timeout longer
than a call (the server pings every 20 s, the app may send `{t:'ping'}`):

```nginx
location /api/ws {
    proxy_pass http://127.0.0.1:8787;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
    proxy_buffering off;
}
```

Keep `TRUST_PROXY=1` so the per-IP limit on sockets that have not signed in yet (20) counts real clients. The token
travels in the first frame, never in the URL, so it does not reach the access log.

## Behaviour worth knowing (where the contract left room)

- A match is written to the call log when it is made, so a user can be reported from the accept screen (for example
  for a username). Call feedback needs a call that really started.
- `reject` and `next`: the other side gets `declined` and stays queued; the one who said no gets `queued` again. A pair
  that said no is not matched again during the same search. `cancel` or `end` while matched leaves the queue.
- Accept timeout: whoever did not accept gets `ended` with reason `timeout` (0 s) and leaves the queue; a side that
  did accept gets `declined` and keeps searching.
- `signal` outside a call is dropped silently (late ICE after a hang-up is normal), not answered with an error.
- A suspended account that is waiting in the queue is removed with `error SUSPENDED`; a running call is not cut.
- A block or a report ends what the two have going: a pending match is cancelled (the blocker's socket gets `ended`
  reason `you`, the other side `declined` and keeps searching), a running call ends for both. A full block list (500)
  answers 400 `BLOCK_LIST_FULL`; a report is still filed when the reporter's list is full.
- Reports: one per reporter per 7 days counts, about a match of the last 7 days; a repeat is filed with
  `counted: false` and keeps the first report's date. Reports made up to the start of the last suspension are not
  counted again, so one earlier reporter cannot renew a suspension.
- Usernames: staff / brand words and abuse are refused, look-alikes of a taken name count as taken, a name its owner
  left is held 14 days (`community.js`: `RESERVED`, `RUDE`, `nameKey`, `NAME_HOLD_MS`). Accounts that already have a
  name the new rules would refuse keep it until they change it. `avatar` is one of `a1` … `a8` (the list `AVATARS` in
  `community.js` must match `AVATARS` in `src/lib/data.ts`).
- A new socket of an account replaces an older one that no longer answers a ping within 1.5 s (lost network), with
  its queue entry, match or call, instead of waiting for the 20 s ping round. An `end` that crosses with the server
  ending the same call is ignored for 3 s.
- Sign-in codes: `otp/send { bind: true }` returns a `sid`; such a code is checked only with that `sid` and cannot be
  voided by other people's wrong guesses or by a new send for the number. Without `bind` the old behaviour stays, so
  the protection starts when the app sends `bind` and passes `sid` to `otp/verify`.
- `matched.peer.level` is `''` when that user switched off `privacy.showLevel`, and also when that user searched
  without a level (`find` with `level: ''`: not measured). Such a search matches every level from the first second. A
  new profile is created with `level: ''`; `/api/me` returns `''` until the app saves a measured level.
- `POST /api/progress/event` adds `capped` (`xp`, `medals`, `calls`, `words`), `due` and `medalDue` when a daily limit
  reduced or withheld a reward (CONTRACT-V4, "Why a reward was reduced or withheld"). Nothing else in the answer changed.
- Invalid values in `POST /api/me` (other than the username) answer `400 BAD_REQUEST`; unknown uid in
  `POST /api/blocks` answers `404 NO_USER`.
- `POST /api/progress/import` a second time changes nothing and answers the current `Progress`. It adds at most
  5000 XP and a streak of at most 30; the XP is not on the weekly board (it does count for level and the all-time board).
- A profile save that makes an account not call-ready (calls off, 18+ off, username under review) takes it out of the
  queue or cancels its pending match at once; a running call is left to finish, as with a suspension.
- Sign-out closes the account's signaling sockets at once. A reconnect while two sockets are open closes the oldest
  idle one, so a phone that lost its network and came back never locks itself out.
- A real name saved after the username: the username is not changed; the profile is marked `usernameReview`,
  `/api/me` says `needsUsername: true` and calls are locked until a new username is saved. Saving the name again so
  that the username no longer contains it clears the mark.
- `/api/health` is public with booleans only (`ok, llm, stt, mithi, auth, sms`; the deploy check and `qa/api-check.py`
  read `auth` and `sms`). The counters need `HEALTH_KEY`.
- Errors raised before a route runs (bad JSON, body too large, an unexpected exception) are answered as
  `{ error: 'BAD_JSON' | 'TOO_LARGE' | 'SERVER' }`; the message of an unexpected one goes to the server log only.
- Weekly challenges count from Monday (IST); the leaderboard week is the last 7 IST days.
- Plan `ref`: topic text for `talk`/`vocab`, a skill name for `quiz`, a slug such as `job-interview` for `scenario`,
  `weekly` for `assessment`.

### Saved learner data (`server/userdata.js`)

- `GET /api/me/data` → `{ rev, updatedAt, data }` (`rev 0, updatedAt 0, data null` when nothing is saved), `Cache-Control: no-store`. 600 reads per hour.
- `PUT /api/me/data` body `{ baseRev, data }`. `baseRev` must equal the stored `rev`, else **409** `{ error:CONFLICT, rev, updatedAt, data }`
  (the current document, nothing written; the app merges and retries). Success: **200** `{ rev, updatedAt }` after the file is on disk.
  **400** `BAD_REQUEST` (not an object with numeric `baseRev` >= 0 and object `data`), **413** `TOO_BIG` (cleaned document over 600 KB).
  120 saves per hour. The revision check and the in-memory write happen with no `await` in between, so two requests cannot both win.
- Only a fixed list of keys is stored, cut to type and size; unknown keys (and `settings.theme` / `settings.haptics`) are dropped;
  at most 60 sessions, and only the 20 newest (by `date`) keep their transcript.
- Account deletion erases it (file and `.bak`); `GET /api/account/export` includes it as `savedData`.

## Honest limits

- **One process.** The queue, live calls, recent-partner lists and rate limits are in memory. A restart drops every
  socket (clients must reconnect and search again) and it cannot run as several instances behind a load balancer
  without a shared store.
- **TURN is required for some users.** Only STUN is configured by default. Two users behind symmetric NAT or strict
  mobile-carrier NAT will match and then fail to connect audio until a coturn server is set through `TURN_URLS` and
  `TURN_SECRET`.
- **Gender and age are self-declared.** Nothing verifies them; the "opposite/same" preference and the 18+ gate are
  only as good as what people tap.
- **No audio is recorded or heard by the server** (media is peer-to-peer), so moderation relies on user reports, the
  auto-block, and the 3-reporters-in-7-days suspension. Three colluding accounts can suspend someone for 24 h;
  `reports.jsonl` needs a human to read it.
- **What XP still trusts the client for.** Checked by the server: that a game was started (ticket), that the result
  did not arrive faster than 2 s a question counted per account (tickets opened side by side pay one after the other;
  5 open tickets at most), one result per ticket, 12 medals a day, 600 XP a day, and call XP (taken
  from the server's own call log, never from the client). **Not** checked:
  - the answers themselves: questions are scored on the phone, so a modified client can start a game, wait
    `2 s × total` and report a perfect score. The ticket limits how fast and how often, not whether it is true;
  - tutor session length (`kind: 'session'`): seconds are client-reported, capped at 30 min per event (a session of
    30 s or more earns the flat 10 XP on top; a shorter one earns and counts nothing). They feed the "Speak 30 minutes" challenge and the `speaking` and
    `conversation` badges;
  - vocabulary counts (`kind: 'vocab'`): client-reported, 20 rewarded words a day; they feed the `vocabulary` badge and
    the "Learn 20 words" challenge;
  - the one-time import (5000 XP, streak 30): an imported streak of 7+ gives the `confidence` badge at once, and
    imported XP counts for level and the all-time leaderboard.
  The 2 s floor can also refuse an honest result: a learner who answers a timed round faster than 2 s a question on
  average earns nothing for it (`NO_TICKET`).
- The JSON files are rewritten whole on change; fine for thousands of users, not for hundreds of thousands.
- The voice catalog's names, genders and personalities are labels written for the app; they were not checked by
  listening to each voice.

## Moderation (v6)

Reports are no longer only appended to `reports.jsonl`: `GET /api/admin/moderation` (admin key) is a review page with
Dismiss / Pause 24 h / Pause 7 days / Ban / Lift. Suspensions escalate by strike (24 h, then 7 days, 3rd strike also
flags "needs review"); only an admin can ban; one `underage` report puts a 24 h hold at once for a human to decide.
Optional Slack-style alert through `MOD_WEBHOOK_URL`. The data export has `moderation: { suspendedUntil, banned, strikes }`.
A banned person who deletes the account stays banned when the number registers again (a hashed record, no number).
Details, the escalation table and backup notes: `DEPLOY.md` section 9. Tests: `qa/v6-moderation.mjs`.

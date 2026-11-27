# Bolo API v4 — community calls, progress, voices

Spec: `CONTRACT-V4.md` sections 1–3. Code: `server/community.js` (profiles, blocks, reports, `/api/ws` signaling and
matchmaking), `server/progress.js` (XP, medals, badges, leaderboard, plan), `server/index.js` (voices, tutor prompt).
Test: `qa/v4-api.mjs`.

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
| `community.json` | mobile → `{ uid, username, gender, adult, avatar, level, learnLang, interests, privacy, blocked[uid], reports[{by, at, reason}], suspendedUntil }` |
| `calls.json` | The last 500 matches/calls: `{ id, a, b (mobiles), at, start, seconds, lang, mode, end, fb }`. Used to prove two users shared a call (reports, feedback). No audio, no signaling data |
| `reports.jsonl` | One line per report for human review: time, callId, reason, call length, reporter and reported (mobile, uid, username), whether it caused a suspension |
| `progress.json` | mobile → XP, streak, per-day counters (20 days), medals, badges, stats, open game tickets (20), credited event ids (30 days, 5000) and the last 200 other ids, current plan |

These files hold mobile numbers; nothing from them is sent to another user except uid, username, avatar, lang, level.
Back them up together with `users.json`.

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
- `matched.peer.level` is `''` when that user switched off `privacy.showLevel`.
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
  did not arrive faster than 2 s a question, one result per ticket, 12 medals a day, 600 XP a day, and call XP (taken
  from the server's own call log, never from the client). **Not** checked:
  - the answers themselves: questions are scored on the phone, so a modified client can start a game, wait
    `2 s × total` and report a perfect score. The ticket limits how fast and how often, not whether it is true;
  - tutor session length (`kind: 'session'`): seconds are client-reported, capped at 30 min per event (and every
    session event earns the flat 10 XP). They feed the "Speak 30 minutes" challenge and the `speaking` and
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

# Bolo v4 — build contract (community calls, games, rewards, voices, correction modes)

Read `CONTRACT.md` and `STYLE.md` first: every rule there still holds (zero typing, tokens only, lucide icons,
one primary Button per screen, real behaviour with loading + fallback states). This file adds the v4 scope.

Stack is unchanged: React 18 + Vite + TS + Tailwind 3 + Framer Motion + zustand, Node/Express API in `server/`,
JSON files in `DATA_DIR` for storage, Capacitor Android shell. New server dependency: `ws` only.

## 1. Identity and privacy (applies everywhere)

- An account is keyed by mobile number on the server. **The mobile number and the real name (`users[m].name`) must never
  leave the server in any community, call, leaderboard or signaling payload.** Other users only ever see:
  `uid` (random public id), `username`, `avatar` (an id from `AVATARS`), `lang`, `level`.
- Username: 3–16 chars, `[A-Za-z0-9_]`, starts with a letter, unique case-insensitively, must not contain the user's real
  name or 5+ consecutive digits. Chosen from server suggestions (zero typing).
- Community calls need: username set, `adult === true` (self-declared 18+), gender set (`male|female|other|na`).
- `pref: 'opposite'` is only valid for gender `male` or `female`.

## 2. HTTP API (all need `Authorization: Bearer <token>`; errors are `{ error: CODE }`)

Every error is JSON, also the ones made before a route runs: malformed JSON → 400 `BAD_JSON`, body over 2 MB → 413
`TOO_LARGE`, a path or method that does not exist → 404 `NOT_FOUND`, an unknown charset or content-encoding → 415
`UNSUPPORTED`, a JSON body that is an array → 400 `BAD_REQUEST`, anything unexpected → 500 `SERVER` (the server keeps
running; the reason is only in its log). Numbers must be JSON numbers: a string, array, `null` or negative
value where a number is expected answers 400 `BAD_REQUEST`. A field of the wrong type (an object where a string
belongs, …) is refused by the account, community and progress routes (400 `BAD_REQUEST` or the route's own code such
as `BAD_NUMBER`, `NO_USER`, `NO_CALL`) and is read as "not sent" by the tutor routes; it never ends the process. `GET /api/me`, `GET /api/progress` and `GET /api/auth/me` allow 120 calls a
minute per account, `GET /api/leaderboard`, `GET /api/blocks` and `GET /api/rtc/config` 60, `POST /api/auth/profile`
10, public `GET /api/health` 600 per IP (429 `TOO_MANY` with `retryIn` seconds).

Sign-in (v5 addition, old calls still work): `POST /api/auth/otp/send { mobile, bind: true }` answers
`{ ok, resendIn, sid }`; that code can then be checked only with `POST /api/auth/otp/verify { mobile, code, sid }`
and has its own 5 tries, so wrong guesses or a new send by somebody else for the same number cannot void it. Without
`bind` the old rule holds (the newest code, 5 tries per number). `POST /api/auth/profile { name }`: `name` must be a
string (400 `BAD_REQUEST` otherwise).

### Community profile — `server/community.js`
| Method | Path | Body | Answer |
|---|---|---|---|
| GET | `/api/me` | – | `Me` |
| POST | `/api/me` | any of `{ username, gender, adult, avatar, level, learnLang, interests, privacy }` | `Me` · 400 `BAD_USERNAME` · 409 `USERNAME_TAKEN` · 400 `BAD_REQUEST` |
| GET | `/api/username/suggest` | – | `{ names: string[] }` (6 free names like `TalkStar27`) |
| GET | `/api/blocks` | – | `{ blocked: PublicUser[] }` |
| POST | `/api/blocks` | `{ uid }` | `{ ok: true }` · 404 `NO_USER` · 400 `BLOCK_LIST_FULL` (500 blocked already; nobody is dropped to make room) |
| POST | `/api/blocks/remove` | `{ uid }` | `{ ok: true }` |
| POST | `/api/reports` | `{ uid, callId, reason }` reason ∈ `harassment, inappropriate, spam, underage, personal_info, other` | `{ ok: true }` (also blocks; 404 `NO_CALL` unless caller and `uid` really shared `callId`) |
| POST | `/api/calls/feedback` | `{ callId, rating: 1..5 }` | `{ ok: true }` |
| GET | `/api/rtc/config` | – | `{ iceServers: RTCIceServer[] }` |

```ts
type Me = { uid: string; username: string; gender: 'male'|'female'|'other'|'na'|''; adult: boolean; avatar: string;
  level: string; learnLang: string; interests: string[];
  privacy: { showLevel: boolean; allowCalls: boolean; onLeaderboard: boolean };
  callReady: boolean; needsUsername: boolean; suspendedUntil: number };   // never mobile, never real name
type PublicUser = { uid: string; username: string; avatar: string };
```
`level` is a CEFR level (`A1` … `C2`) or `''`: **not measured**. A new profile has `''` (the server never guesses a
level); `POST /api/me { level: '' }` clears it; any other value is 400 `BAD_REQUEST`. The app sends a level only when
its level check really produced one. Profiles written by an older server keep the `B1` they were created with (it
cannot be told from a measured B1) until the app saves a level again.

`needsUsername` is `true` when the real name was saved (`POST /api/auth/profile`) after the username and the username
now contains it. Nothing is renamed silently: the old username stays, `callReady` is `false` and `find` answers
`PROFILE_INCOMPLETE` until the user saves a new username (send them to `/identity`). Saving the old one again answers
400 `BAD_USERNAME`.

`avatar` must be one of the ids of `AVATARS` (`a1` … `a8`); anything else is 400 `BAD_REQUEST`. A value stored by an
older server that is not an id is sent to other users as `''`.

Username, on top of section 1 (all checked without underscores and with digits read as letters, so `Adm1n`,
`Chi_rag` and `P9718_5930_02` are caught):
- 400 `BAD_USERNAME` also for a name that reads as staff or the brand (`admin`, `moderator`, `support`, `official`,
  `bolo`, `staff`, `system`, …) or contains abuse, in English or Hindi.
- 409 `USERNAME_TAKEN` also when another account has a look-alike (the names are the same after dropping case and
  underscores and reading `I`/`1` as `l`, `0` as `o`, `2` as `z`, `5` as `s`, `8` as `b`), and for 14 days after
  another account renamed away from the name. The owner can go back to it at any time.
- Sending the username the account already has, together with other fields, is not a change and is always accepted
  (unless `needsUsername`).

Blocking or reporting somebody while matched with them or in a call with them ends it at once: on the accept screen
the blocker's socket gets `ended` (reason `you`, 0 s) and the other side `declined`; in a call both get `ended`
(`you` / `peer`). The app does not have to hang up itself.

Moderation: 3 reports from distinct reporters within 7 days ⇒ calls suspended 24 h (`suspendedUntil`). A report
counts once per reporter in 7 days and only about a match from the last 7 days; a repeat by the same reporter (about
the old call or a new one) answers `{ ok: true }`, still blocks and is filed, but does not count again and does not
renew the first one. Reports that already led to a suspension are not counted for the next one. Reports are
appended to `DATA_DIR/reports.jsonl` for human review (`counted` says whether it counted).

`/api/rtc/config`: always Google STUN; when `TURN_URLS` + `TURN_SECRET` are set, add time-limited coturn REST
credentials (username `<expiry>:<uid>`, credential = base64 HMAC-SHA1).

### Progress and rewards — `server/progress.js`
| Method | Path | Body | Answer |
|---|---|---|---|
| GET | `/api/progress` | – | `Progress` |
| POST | `/api/progress/start` | `{ gameId, difficulty }` | `{ ticket: string }` · 400 `BAD_REQUEST` |
| POST | `/api/progress/event` | `ProgressEvent` | `{ gained, reason?, capped?, due?, medalDue?, progress: Progress, newBadges: string[], medal: Medal \| null }` · 400 `BAD_REQUEST` |
| POST | `/api/progress/import` | `{ xp, streak }` (once per account, xp capped at 5000, streak at 30) | `Progress` |
| GET | `/api/leaderboard?range=week\|all` | – | `{ top: Row[], me: Row \| null }` |
| GET | `/api/plan` | – | `{ plan: Plan }` (creates one on first call) |
| POST | `/api/plan/refresh` | `{ profile }` | `{ plan: Plan }` (new 7-day plan from profile + stats) |
| POST | `/api/plan/done` | `{ day }` | `{ plan: Plan }` |

```ts
type ProgressEvent = { id: string;                       // client idempotency key; a repeated id earns nothing
  kind: 'session'|'quiz'|'game'|'call'|'vocab';
  ticket?: string;                                       // quiz / game: the ticket from /api/progress/start
  callId?: string;                                       // call: the callId of the `ended` frame (or send id `c-<callId>`)
  seconds?: number; gameId?: string; skill?: 'vocabulary'|'grammar'|'pronunciation'|'listening'|'speaking'|'conversation';
  difficulty?: 'easy'|'medium'|'hard'; correct?: number; total?: number; words?: number };
type Medal = 'bronze'|'silver'|'gold'|'platinum';
type Progress = { xp: number; level: number; into: number; need: number; streak: number; todayXp: number;
  badges: { id: string; at: number }[]; medals: Record<Medal, number>;
  stats: { speakSeconds: number; sessions: number; words: number; quizzes: number; quizCorrect: number; quizTotal: number;
           calls: number; callSeconds: number; bySkill: Record<string, { correct: number; total: number }> };
  week: number[];                                          // xp per day, index 6 = today
  weekly: { id: string; title: string; goal: number; done: number }[] };
type Row = { rank: number; uid: string; username: string; avatar: string; xp: number; level: number };
type Plan = { week: number; createdAt: number; focus: string;
  days: { day: number; title: string; kind: 'talk'|'vocab'|'quiz'|'scenario'|'assessment'; ref: string; minutes: number; done: boolean }[] };
```
XP is decided by the server, never the client: session 5 XP/min (max 30 min per event) + 10, and a session under
30 s is not a session (200, `gained: 0`, nothing counted); quiz/game
`correct × (easy 4 | medium 6 | hard 9)`; call 3 XP/min for calls ≥ 60 s (max 20 min, max 5 rewarded calls a day);
vocab 2 XP per word (max 20 a day). Daily cap 600 XP. Medal per quiz/game with `total ≥ 5`: ≥60 % bronze, ≥75 % silver,
≥90 % gold, 100 % on hard = platinum; at most 12 medals a day (later results that day still earn XP, `medal: null`).

**Why a reward was reduced or withheld (`capped`, v5 addition).** When a daily limit took something away, the answer
says which: `capped: ('xp' | 'medals' | 'calls' | 'words')[]` — `xp`: the 600 XP a day (then `due` = the XP the
result was worth before the limit, and `gained < due`); `medals`: the 12 medals a day (then `medalDue` = the medal
that was held back, and `medal` is `null`); `calls`: a call of 60 s or more after the 5 rewarded calls of the day;
`words`: vocabulary beyond the 20 rewarded words of the day. The three fields are absent when nothing was held back,
so an answer without them reads exactly as before; a client that does not know them loses nothing. They are not sent
with `reason` (`NO_TICKET`, `NO_CALL`) or for a repeated `id`.

**Game tickets (quiz and game results).** A result earns XP, a medal, badge credit and weekly-challenge credit only
with a ticket:

1. When a game starts (the first question is shown): `POST /api/progress/start { gameId, difficulty }` →
   `{ ticket }`. `gameId` is 1–40 chars of `[A-Za-z0-9_-]`, `difficulty` is `easy | medium | hard`; anything else is
   400 `BAD_REQUEST`. 30 starts a minute per account. An account keeps its 5 newest open tickets; a ticket lives 2 h.
2. When the game ends: `POST /api/progress/event { id, kind: 'quiz' | 'game', gameId, ticket, correct, total, skill?,
   difficulty? }`. `total` is an integer 0–30 and `correct` an integer 0–`total`, else 400 `BAD_REQUEST`; a
   `difficulty` that is sent must be one of the three (400 otherwise) but the XP and the medal use the difficulty the
   ticket was started with.
3. The ticket counts when it exists for this account, was not used before, was started for the same `gameId`, and was
   issued at least `2 s × total` ago (server env `QUIZ_MIN_MS_PER_Q`, default 2000) and at most 2 h ago. It is then
   used up: one result per ticket. The `2 s × total` is per account, not per ticket: the time one paid result was
   played in cannot be used by another one, so several tickets opened side by side pay one after the other, each
   after its own `2 s × total` (one game after the other, as the app plays them, is never affected, also when the
   results are delivered late and together).
4. Without such a ticket the answer is 200 `{ gained: 0, reason: 'NO_TICKET', progress, newBadges: [], medal: null }`:
   the result is kept in `stats` (quizzes, accuracy per skill) and nothing else. A result that came too early does not
   use the ticket up, but its event `id` is spent; a retry needs a new `id`.

**Call XP.** `{ id, kind: 'call', callId }` (or `id: 'c-<callId>'`, which the app already sends). The server looks the
call up in its own call log: the caller must have been in that call, the call must have started and ended, and the
length is the server's (`seconds` in the body is ignored). One credit per call per account, whatever `id` is sent.
Unknown call, someone else's call, or a match that never started → 200 `{ gained: 0, reason: 'NO_CALL', … }` and
nothing is recorded. A call that was running when the server stopped or crashed counts as ended, with the length the
server had saved (it saves every 10 s), so it can be claimed, rated and reported after the restart.

Idempotency: an `id` that was credited (XP, a medal or a call) is refused for 30 days (the newest 5000 per account);
other ids for the next 200 events. Badges: `vocabulary` (50 words), `speaking` (60 min spoken), `confidence`
(7-day streak or 10 calls of 60 s or more; `stats.calls` still counts every call), `pronunciation` (5 pronunciation
results ≥ 80 %), `grammar` (10 grammar results ≥ 80 %), `conversation` (20 sessions). Leaderboard lists only users
with a username and `privacy.onLeaderboard`; an account whose username is under review (`needsUsername`) is not
listed (its own `me` is `null` too). Equal XP shares a rank (1, 2, 2, 4).

### Tutor — `server/index.js`
- `POST /api/analyze` (recap) never invents numbers. It answers 200 with one of:
  `{ tooShort: true, wpm, userWords }` when the learner said fewer than 8 words or the talk was under 20 s (the model
  is not asked); `{ degraded: true, wpm, userWords }` when the model failed or gave no usable scores (no `fluency`,
  `grammar`, `pronunciation`, `summary`: show "could not analyse" with a retry); otherwise the full analysis.
- `POST /api/assess` answers 200 `{ degraded: true }` and nothing else (no `level`, no `skills`) when the model failed.
- `GET /api/health` (public, no token) → `{ ok, llm, stt, mithi, auth, sms }`, booleans only.
- Degraded answers carry no error text: `/api/chat` → `degraded: true` (no `error` field), `/api/generate` →
  `{ ok: false, data: null }`. `/api/tts` failures are `{ error: CODE, fallback: true }` with `BAD_REQUEST` (400, no
  text or a field that is not a string), `LANG_UNSUPPORTED` (422), `TTS_DOWN` (503), `TTS_FAILED` (502). `/api/stt`
  failures are `{ error: CODE }` with `STT_OFF` (503, checked before the upload is read), `NO_AUDIO` /
  `BAD_REQUEST` (400), `TOO_LARGE` (413), `STT_FAILED` (502). The app only needs the status, as before.
- `POST /api/chat` `profile` gains `correctionMode: 'immediate'|'after'|'important'|'summary'` and `interests: string[]`.
  The answer's `correction` gains optional `better` (more natural alternative) and `say` (pronunciation tip), and the
  answer gains optional `teach: { title, points: string[], examples: string[], practice: string } | null` when the
  learner asked a language question.
- `GET /api/voices` → `{ voices: Voice[] }`
  `type Voice = { id: string; name: string; gender: 'male'|'female'; accent: string; personality: string; style: string; langs: string[]; cloned: boolean; sample: string }`
  Preview = the existing `POST /api/tts` with `{ text: sample, lang, voice: id }`.

## 3. WebSocket signaling — `GET /api/ws` (upgrade), JSON text frames

The token is sent in the first frame, never in the URL.

Client → server: `{t:'auth',token}` · `{t:'find',lang,level,pref:'any'|'opposite'|'same',mode:'talk'|'challenge'}`
(`level`: `A1` … `C2`, or `''` = not measured / any level; the field must be sent) ·
`{t:'cancel'}` · `{t:'accept'}` · `{t:'reject'}` · `{t:'signal',data}` · `{t:'end'}` · `{t:'next'}` · `{t:'ping'}`

Server → client: `{t:'ready',uid,username}` · `{t:'error',code}` · `{t:'queued',waiting}` ·
`{t:'matched',callId,peer:{uid,username,avatar,lang,level},expires:15}` · `{t:'start',callId,initiator,topic?}` ·
`{t:'declined'}` (the other side said no or timed out; you are back in the queue) · `{t:'signal',data}` ·
`{t:'ended',callId,reason:'you'|'peer'|'drop'|'timeout',seconds}` · `{t:'pong'}`

Error codes: `AUTH`, `PROFILE_INCOMPLETE`, `SUSPENDED`, `RATE_LIMIT`, `BUSY` (this account already has a live socket in a
call or queue), `PREF_NEEDS_GENDER`, `CALLS_OFF` (privacy.allowCalls false), `BAD_STATE`.

`PROFILE_INCOMPLETE`, `CALLS_OFF`, `SUSPENDED` and `PREF_NEEDS_GENDER` can also arrive unasked while searching or on
the accept screen: the profile was saved (calls off, 18+ off, username under review, gender no longer male / female
while searching with `pref: 'opposite'`) or the account was suspended, and the server took it out of the queue or
cancelled the pending match (the other side gets `declined`). The socket is idle again.

`ended` with reason `you` and 0 s can arrive on the accept screen without an `end` from the app: the user blocked or
reported the matched person (section 2). An `end` that crosses with the server ending the same call or match (both
people hang up at once) is ignored for 3 s instead of being answered `BAD_STATE`.

An account may hold 2 signed-in sockets; a 3rd closes the oldest idle one (close code 4002; if none is idle the new
one gets `BUSY` and is closed). When a new socket of an account signs in or sends `find` while an older socket of
the account is queued, matched or in a call, the server pings the older one: if it does not answer within 1.5 s (the
phone changed network) it is closed (4002) with whatever it held, and the `find` goes ahead (`queued` about 1.5 s
later). `BUSY` is answered only when the older socket really is alive. `POST /api/auth/signout` closes every socket of the account (`error AUTH`, close code
4001) and a call it was in ends for the other side with reason `drop`. The token is checked again on every `find`.

Matching (both directions must hold): same `lang`, same `mode`; level within one CEFR band (any level after 12 s of
waiting; a side that searches with `level: ''` has no measured level and matches every level at once, in both
directions, and its `matched.peer.level` is `''` for the other side: nobody is shown a level that was not measured); each side's gender `pref` satisfied by the other's gender; neither has blocked the other; not one of each
other's last 5 partners in the past 30 min (relaxed after 30 s of waiting); not the same account. Rate limit: 30 `find`
per 10 min. One live call per account. A dropped socket ends the call for the peer (`reason:'drop'`). Calls are capped
at 30 min (`timeout`). `mode:'challenge'` sends both sides the same `topic` string in `start`.

## 4. File ownership

| Owner | Files |
|---|---|
| Foundation (manager) | `src/lib/*`, `src/components/*`, `src/App.tsx`, `vite.config.ts`, this file |
| Backend agent | `server/community.js`, `server/progress.js`, `server/index.js`, `server/auth.js` (exports only), `package.json` (`ws`), `qa/v4-api.mjs` |
| Identity + voices agent | `src/screens/Identity.tsx`, `VoiceSelect.tsx`, `Privacy.tsx`, `Profile.tsx`, `Rhythm.tsx` |
| Community call agent | `src/screens/CallLobby.tsx`, `CallRoom.tsx`, `parts/Call*.tsx` |
| Games agent | `src/screens/Games.tsx`, `Quiz.tsx`, `Leaderboard.tsx`, `Rewards.tsx`, `parts/Quiz*.tsx`, `src/lib/quizbank.ts` |
| Tutor agent | `src/screens/Tutor.tsx`, `Live.tsx`, `Recap.tsx`, `Home.tsx`, `Plan.tsx`, `Progress.tsx`, `parts/Tutor*.tsx` |
| QA agent | `qa/*` only; reports bugs, does not fix |

Nobody edits a file they do not own. Need a shared change? Put a helper in your own file and say so in your report.

## 5. Routes added (registered in App.tsx)

`/identity` (onboarding step: username, gender, 18+) · `/voices` · `/privacy` · `/tutor` · `/plan` ·
`/community` (lobby + matching) · `/community/call` (live call) · `/games` · `/quiz/:id` · `/leaderboard` · `/rewards`

Bottom tabs: Home `/home` · Tutor `/tutor` · Call `/community` · Games `/games` · Profile `/profile`.
`/explore`, `/progress`, `/call` (AI incoming call) stay reachable from inside those tabs.

## 6. Agent report format (required at the end of your work)

Task assigned · Files created · Files modified · Features completed · APIs implemented/used · Dependencies ·
Issues encountered · Remaining work / anything stubbed · Testing performed (with the commands and their real output).
Do not report something as done that you did not run.

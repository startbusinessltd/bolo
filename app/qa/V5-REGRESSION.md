# Bolo v5 — integration and full regression on the merged tree

Run on 2026-11-28 on this PC (Windows 11, Node 24.19.0, installed Chrome headless through puppeteer-core).
App version is now **1.0.4 (versionCode 5)**.

## How it was run (read this first)

- **The shared dev stack (web 5199, API 8787) was not stopped or restarted, and was not used for the regression.**
  Part 1 changed server code (`server/community.js`, `server/progress.js`), and the API on 8787 still runs the code
  from before those changes. So everything below ran against my own instances:
  - API: `node server/index.js` on **port 8851**, `HEALTH_KEY=qa-health`, `QUIZ_MIN_MS_PER_Q=20`, with `DATA_DIR` =
    a **copy** of `app/data` in the OS temp folder (`bolo-int-data-8851`). I copied instead of starting empty so the
    cached QA accounts and their tokens kept working; `app/data` itself was never written. It was restarted twice
    (once to clear the in-memory "recent partner" list, once to pick up the last server change and because the 30
    OTP sends an hour were used up).
  - Web: a built snapshot served by `vite preview` on **port 5211**, proxied to 8851 (`BOLO_API_TARGET`, a new env
    read by `vite.config.ts`).
  - Backend suites start their own throwaway API each (ports 8852–8859).
- **`vite build` was run, WITHOUT `VITE_API_BASE`, and into the OS temp folder** (`--outDir %TEMP%\bolo-int-dist`),
  nine times. **`app/dist` was not touched**: it is still the 25 Nov build that was made for the APK. The Android
  build needs a fresh `vite build` with `VITE_API_BASE` either way, because `src/` changed.
- **The shared dev stack needs a restart of the API** to get the Part 1 server changes. Until then the web on 5199
  (new client, hot-reloaded) talks to the older API on 8787, and one thing does not work there: a search from the Call
  lobby with "Any level" sends `level: ''`, which the older API answers `BAD_STATE` ("Something went wrong"). The
  Vite dev server restarted itself once when I edited `vite.config.ts` (it came back on 5199 by itself).
- Screenshots of the suites went to a scratch folder (`QA_SHOTS`, new env) so the QA cycle's evidence in
  `qa/shots-v4` / `qa/shots-v5` was not overwritten again by the regression (my first two runs, before I added the
  switch, did overwrite the `v4-*` and `cg-leaderboard-*` shots). The manual-look screenshots are in
  `qa/shots-v5/int-*.png` (48 files).
- No git command that changes history was run. All servers and previews I started are stopped and their temp data
  is deleted (see the end).

## Part 1 — leftovers, item by item

| # | Item | Result |
|---|---|---|
| 1 | F5-07 remainder: honest failure states, no action that cannot work | **Done.** |
| 2 | F5-11 remainder: screens survive odd-but-200 answers | **Done**, and it found four more crashes that are fixed (below). |
| 3 | F5-12 remainder: an unmeasured level stays unmeasured end to end | **Done** (client, server, contract, API suites). |
| 4 | C5-10: the server says why a reward was reduced or withheld | **Done** (`capped`, `due`, `medalDue`), client uses it, old shape still inferred. |
| 5 | QA scripts and the sign-out sheet | **Done** (shared helper `signOutTap`; 5 scripts). |
| 6 | games2 "leaderboard updates after a game" + favicon | **Done.** App: the own entry in the top three now says "You". Server: `me` no longer depends on call order. Favicon added. |
| 7 | Sign-out flushes unsent results first | **Done** and tested (8 checks). |
| 8 | Version 1.0.4 / versionCode 5 | **Done** (gradle, package.json + lock, shown on Profile). APK not built. |

### 1. F5-07 — three honest states, nothing offered that cannot work

Three wordings everywhere, never mixed: **"Your phone is offline"** (the browser reports no network) · **"Cannot reach
Bolo"** (no answer came: phone internet or server, we cannot tell) · **"Not available … Your internet is fine"** (the
server answered but does not have the feature).

- `src/lib/rtc.ts`: the call engine no longer has one "OFFLINE" for everything. New codes `UNREACHABLE` and
  `UNAVAILABLE`; when the signaling socket cannot be opened the reason is worked out within 4 s (`whyNoSocket`:
  offline → old server → one `/api/me` probe); a lost socket says `OFFLINE` only when the phone really is offline,
  else `UNREACHABLE`. New: if the phone goes offline in the middle of a search, the search stops after 4 s, frees the
  microphone and says so (before, it sat on "Looking for a partner…" until the socket timed out).
- `src/screens/CallLobby.tsx`: on the old server the lobby is replaced by "Calls are not available yet … Your
  internet is fine", primary button "Talk to your tutor", a "Check again" chip. No "Start matching". With the phone
  offline, "Start matching" is disabled and a card says why.
- `src/screens/parts/CallParts.tsx`: new copy for the three codes; Report / Block failures no longer say "check your
  connection" when the server refused.
- `src/screens/Games.tsx`: the sync note names the real reason; on the old server Leaderboard, Rewards and the
  multiplayer duel are not offered. `Leaderboard.tsx`, `Rewards.tsx`: new `FailBlock` (in `Safety.tsx`), no "Try
  again" on the old server, no "pick a username" prompt there either.
- Same class, fixed on the way: `QuizResult.tsx` ("Saved on this phone" no longer blames the connection on the old
  server), `Recap.tsx`, `CallRoom.tsx` (call credit "later"), `Identity.tsx`, `QuizVoice.tsx` (a failed transcription
  is not a connection problem).
- Verified: `v5-flow-prod-walk`, `v5-flow-prod-deep` (old server), `v5-flow-resilience` O2/O4/E1, `v5-cg-calls`
  `offline` and `sockDrop`, `v5-int-shots` (old-server lobby, games hub, leaderboard, rewards; phone-offline lobby).

### 2. F5-11 — odd answers cannot blank a screen

- At the boundary (`src/lib/api.ts`): an answer that passed the shape check is now stored and handed on with every
  field forced to its promised type (`tidyMe`, `tidyResult`, `rowOf` for leaderboard rows, `voiceRow`, the blocked
  list); `keepProgress` stores a normalised progress (`soundProgress` in `store.ts`); a saved store is read through
  the same function. `rtc.ts` checks the `matched` frame (a match without a usable person is passed, not drawn), frame
  numbers, and ignores a frame that is not an object.
- In the screens: Call, Games, Leaderboard and Rewards read progress through `soundProgress` and guard `privacy`.
- New test `qa/v5-int-odd.mjs` (the existing `weird` mode answers `{}`, which the API layer already refused; this
  one gets past that check on purpose). **It found four real crashes, all fixed**: Privacy went to the error
  boundary on a blocked-list entry with `username: null`; Voices on a voice entry without a name; Progress showed
  "NaN days" from an odd saved progress; Rewards showed "120 / 0 XP" and "Earned Jan 1, 1970". Now 8 / 8.
- Not exercised by any test (code reading only): the `matched`-frame guard and the non-object-frame guard.

### 3. F5-12 — no invented "B1"

- Server: a new profile has `level: ''`; `POST /api/me { level: '' }` is accepted; `find` accepts `level: ''`
  (the field must still be sent); such a searcher matches every level at once in both directions and is shown to the
  partner with `level: ''`. Profiles written before keep their stored `B1` (it cannot be told from a measured B1).
- Client: the lobby preselects the measured level, else **"Any level"** (new chip under the six CEFR buttons, with a
  line saying no level is shown). `FindOptions.level` may be `''`.
- `CONTRACT-V4.md` (Me, find, matching, event answer) and `server/README-V4.md` updated; `qa/v4-api.mjs` +6 checks,
  `qa/v4-api-extra.mjs` +4 checks.
- Verified end to end: `v5-flow-real` N1 at 360 and 412 (level check unavailable → server `/api/me` now says
  `"level":""`; it said `"B1"` in the QA cycle); `v4-call` and `v5-int-shots` (the partner of an unmeasured learner
  sees no level, a measured A2 is shown as "Level A2").

### 4. C5-10 — the server names the limit

- `POST /api/progress/event` adds, only when something was held back: `capped: ('xp'|'medals'|'calls'|'words')[]`,
  `due` (XP before the daily limit, with `xp`), `medalDue` (the withheld medal, with `medals`). Absent otherwise, so
  the old shape is unchanged.
- Client: quiz result (`Quiz.tsx`), call summary (`CallRoom.tsx` via `rtc.ts`) and tutor recap (`Recap.tsx` via
  `sync.ts`, new `session.xpCapped`) use it; the old working-out from the fixed rules stays as the fallback.
- Verified: unit and HTTP checks in `v4-api.mjs`; `v5-cg-fixes` (daily XP limit and medal limit texts);
  `v5-cg-calls` `reload` (a 6th rewarded call of the day: "No XP this time: up to 5 calls a day earn XP").
  `words` is covered by a unit check only: no screen shows it.

### 5. Sign-out sheet in the QA scripts

`signOutTap(page)` in `qa/v4-lib.mjs` (re-exported by `v5-flow-lib.mjs`): taps "Sign out", waits for the sheet, taps
the sheet's "Sign out". Used in `v4-ghost.mjs` (2 places), `v5-flow-prod-more.mjs` (P2), `v5-flow-real.mjs` (N3),
`v5-flow-back.mjs` (B3) and also `v4-screens.mjs` (same tap, not on your list).

### 6. games2 leaderboard check, favicon

- The check passed on the merged tree as it was. Two real causes for it to fail were found and fixed in the app:
  1. **App**: with tied ranks the learner can be one of the top three, and the top-three block marked "you" by ring
     colour only, with no text. It now says **"You"** under the name (`Leaderboard.tsx`); the row regexes of
     `v5-cg-games2.mjs`, `v4-games.mjs`, `v4-leaderboard.mjs` accept that form.
  2. **Server**: `GET /api/leaderboard` answered `me: null` for an account with a username but no progress record
     yet, and a ranked row a moment later once any other call had created the record. The screen then showed no own
     row while the API (asked second) had one. The asker now always has a record (`server/progress.js`).
- Favicon: `public/favicon.png` (the 192 px launcher icon) and `public/favicon.ico`, linked from `index.html`.
  `/favicon.ico` answers 200; no suite reports the 404 line any more.

### 7. Sign-out and unsent results

`flushBeforeLeaving(3000)` in `src/lib/owed.ts`, called by Profile's sign-out: one more send of everything in the
outbox, only when signed in, online and not on the old server; at most 3 s; the sheet shows "Signing out" with both
buttons disabled meanwhile. `qa/v5-int-signout.mjs`: delivered and counted when the server answers (+15 XP, one
send); 3.6 s when the server never answers; immediate when offline or when nothing waits. 8 / 8.

### 8. Version

`android/app/build.gradle` (versionCode 5, versionName 1.0.4), `package.json` and `package-lock.json` (1.0.4, was
0.1.0), `APP_VERSION` in `src/lib/config.ts`, shown as "Version 1.0.4" under the brand line on Profile. Nothing
stored the version before; nothing does now.

## Part 2 — regression results

The source changed in small steps while the suites ran (each step is a fix a suite found). Fixes made during the
regression, in order: (a) a search stops when the phone goes offline · (b) leaderboard `me` (server) · (c) "You" in
the top three · (d) boundary hardening found by `v5-int-odd` · (e) wording: quiz result, recap, identity, voice
games; recap uses `capped` · (f) Home: "Talk to collect words" was cut at 360 px · (g) Home hero prompt gets three
lines; no username prompt on the old server's leaderboard.

The last column says which tree a suite's quoted run used:
- **final** = the final tree.
- **T3** = final without (g).
- **T2** = final without (e) for the recap, (f), (g), and for `v4-call` / `cg-calls` group 2 also without the
  second half of (d) (blocked list, voices, saved progress).
- **T1** = the tree after Part 1 plus (a): without (b)–(g).
Suites on T1–T3 were not repeated after the later steps; those steps do not touch what these suites exercise, but
that is my reading, not a re-run.

### Static

| Check | Result | Tree |
|---|---|---|
| `npx tsc --noEmit` | 0 errors | final |
| `node --check` on `server/*.js` | 7 / 7 files | final |

### Backend (each starts its own API)

| Suite | Passed | Failed | Tree |
|---|---|---|---|
| `qa/v4-api.mjs` | 233 | 0 | final server code |
| `qa/v4-api-extra.mjs` | 190 | 0 | final server code |
| `qa/v5-backend-crash.mjs` | 77 | 0 | final server code |
| `qa/v5-backend-authz.mjs` | 57 | 0 | final server code |
| `qa/v5-backend-xp.mjs` | 40 | 0 | final server code |
| `qa/v5-backend-ws.mjs` | 29 | 0 | final server code |
| `qa/v5-backend-restart.mjs` | 25 | 0 | final server code |
| `qa/v5-backend-suspend.mjs` | 2 | 0 | final server code |
| `qa/v5-backend-clock.mjs` | 17 | 0 | final server code |
| `qa/v5-backend-fuzz.mjs` | 39 | 0 | final server code |
| `qa/v5-backend-shutdown.mjs` | 8 | 0 | final server code |
| `qa/v5-backend-reconnect.mjs` | 8 | 0 | final server code |
| **Total** | **725** | **0** | (run twice; same numbers both times) |

### Browser suites with pass / fail counts

| Suite | Passed | Failed | Not testable | Tree |
|---|---|---|---|---|
| `qa/v4-call.mjs` | 85 | 0 | 0 | T2 |
| `qa/v4-games.mjs` | 65 | 0 | 3 | T2 |
| `qa/v4-leaderboard.mjs` | 8 | 0 | 0 | final |
| `qa/v4-ghost.mjs` | 8 | 0 | 0 | T3 |
| `qa/v4-noaudio.mjs` | 3 | 0 | 0 | T3 |
| `qa/v4-plan.mjs` | 11 | 0 | 0 | T3 |
| `qa/v4-screens.mjs` | 58 | 0 | 3 | T3 |
| `qa/v4-survey.mjs` | 46 | 0 | 0 | final |
| `qa/v5-cg-calls.mjs --group=1` (all 8 scenarios) | 45 | 0 | 0 | T3 |
| `qa/v5-cg-calls.mjs --group=2` (all 9 scenarios) | 54 | 0 | 0 | T2 |
| `qa/v5-cg-games.mjs easy` (27 full games) | 29 | 0 | 0 | final |
| `qa/v5-cg-games.mjs medium` (27 full games) | 29 | 0 | 0 | final |
| `qa/v5-cg-games.mjs hard` (27 full games) | 29 | 0 | 0 | final |
| `qa/v5-cg-games2.mjs` | 45 | 0 | 1 | T3 |
| `qa/v5-cg-rewards-calls.mjs` | 4 | 0 | 0 | T3 |
| `qa/v5-cg-fixes.mjs` | 17 | 0 | 0 | final |
| `qa/v5-int-odd.mjs` (new) | 8 | 0 | 0 | final |
| `qa/v5-int-signout.mjs` (new) | 8 | 0 | 0 | final |
| `qa/v5-int-shots.mjs` (new, the manual look as checks) | 54 | 0 | 0 | final |

Not testable (7, all for the same reason as in the QA cycle): no AI, speech-to-text or speech key on this PC, so the
tutor's answers, real pronunciation scoring, the coach's judging and whether a clip is audible cannot be checked
(3 in `v4-games`, 3 in `v4-screens`); and 1 in `v5-cg-games2`: the Grammar badge cannot "arrive" a second time on an
account that earned it in the run before.

### Walk scripts (`qa/v5-flow-*.mjs`: they print what is on screen, they have no pass / fail count)

Each ran to the end (exit 0). I read each log for: more or fewer than one screen drawn, page errors, raw values, and
the behaviour of the bugs the QA report filed. Result: **no step with 0 or 2 screens, no page error in any walk.**

| Script | Mode | Tree | What the log shows |
|---|---|---|---|
| `v5-flow-prod-onboard.mjs` (fresh number) | old server | T1 | first launch → sign-in → 9 onboarding steps → Home; identity save says "Could not save", "Finish later" works |
| `v5-flow-prod-walk.mjs` | old server | final | 21 routes, one screen each; Call: "Calls are not available yet … Your internet is fine", no Start matching; Games / Leaderboard / Rewards / Plan / Voices / Progress all say "not available", none says offline |
| `v5-flow-prod-deep.mjs` A–H | old server | T1 | quiz result "Saved on this phone. This server cannot save scores yet. Your internet is fine."; recap "XP not saved yet" (no invented XP); reload on 18 routes fine |
| `v5-flow-prod-more.mjs` P1–P3 | old server → new | T1 | P1: no fake XP, the kept talk is sent after the server "upgrade"; P2: sign-out through the sheet, sign-in again; P3: tap mode with the microphone refused |
| `v5-flow-resilience.mjs` O1–O5, S1–S3, E1 | offline, 9 s answers, 500 | T1 | offline: "Cannot reach Bolo" / the tutor talk says "Not connected", no fake conversation, no XP; slow: skeletons then data, one request per tap; 500: "Not available right now … Your internet is fine" |
| `v5-flow-state.mjs` V1–V3, W1, H1 | real, `{}` answers, hang | T1 | v3 store imported once (1200 XP / 6 days); 7 odd stores start clean; `{}` answers: all 17 routes draw; hang: sign-in gives up after 15 s with a message, keypad usable |
| `v5-flow-design.mjs` D1 (34 routes × 2 sizes) | real | T3 | no text input, no second primary button, no text under 12 px on any route. Still reported, all known and deliberate (see "Still open"): a one-line talk title with an ellipsis on Tutor and Timeline, the scrolling skill map, the companion carousel |
| `v5-flow-design.mjs` D2–D4 | real | T1 | Back during a talk saves the talk (1 session kept); a double tap on "Save and finish", quiz "Start" and "Talk to Kai" acts once; a 37-letter name is cut with an ellipsis on Home and Profile only |
| `v5-flow-design.mjs` D5 | real | T2 | returning learner: XP and identity come back, level "Not measured yet", lobby on "Any level" |
| `v5-flow-back.mjs` B1–B3 | real | T2 | B1 Back on identity step 3 goes one step back and keeps the choices; B2 Back in the level check frees the microphone; B3 first Back after sign-out leaves |
| `v5-flow-real.mjs` at 360 and at 412 (fresh numbers) | real | T2 | full first launch to Home; server profile `level: ""`; sign-out; a second person signs in and finds nothing of the first |

### Final manual look (`qa/shots-v5/int-*.png`, 360×740)

`qa/v5-int-shots.mjs` takes the screenshots and checks each screen by rule (one screen drawn, at most one primary
button, no text input, no target under 44 px, nothing clipped / off screen / scrolling sideways, the expected wording).
I also opened the images: sign-in, name step, identity (2 steps), Home (top and end), Tutor, live talk, recap, Call
lobby (measured level, unmeasured level, old server, old server after "Check again", phone offline), searching,
partner found, live call, call summary (both sides), Games hub, game start / round / result, Leaderboard, Rewards,
Plan, Privacy, Profile, sign-out sheet, and Games hub / Leaderboard / Rewards on the old server.

- One primary button per screen: yes on every screen (0 on screens that have none by design: live talk, live call,
  quiz round, Games hub, Leaderboard, Rewards, Privacy, Profile).
- Clipped: one real case found and fixed, **Home "Talk to collect wo…" at 360 px** (f). The Home hero line "Tell me
  more about: Lives in…" was cut at two lines; it now gets three.
- Not photographed: the **code-entry step of sign-in**. On a dev server the code comes back with the answer and the
  app verifies it at once, so the step is on screen for under half a second.

## Checks changed because behaviour was changed on purpose

| Script | Check | Why |
|---|---|---|
| `v4-call.mjs` | "matched screen … and level" split in two: B picks B1 (shown to A); A is unmeasured (B sees no level) | F5-12: no default B1 |
| `v4-plan.mjs` | day title is found by `.line-clamp-2` (was `.truncate`) | design fix: titles wrap instead of being cut |
| `v4-plan.mjs` | `/api/analyze` "degraded" check sends a talk long enough to analyse; new check for `tooShort` | backend rule: under 8 words / 20 s is answered `tooShort` |
| `v4-screens.mjs` | talk XP: under 30 s earns 0 and is not counted | backend rule (contract) |
| `v4-screens.mjs` | plan day: the card opens first; the next day is started from the footer | plan screen was changed that way |
| `v5-cg-calls.mjs` | "No connection" → "Your phone is offline" (phone offline) / "Cannot reach Bolo" (socket lost, phone online) | F5-07 |
| `v5-cg-calls.mjs` | peer of a dropped call: "The connection dropped" **or** "The connection failed" | which one shows depends on what notices first (own audio watchdog after 8 s, or the server's `drop`); the QA cycle had counted this line as a harness problem |
| `v5-cg-calls.mjs` | call XP on a re-run: +3 XP, or 0 XP **with the daily limit named on the summary** | the 5-rewarded-calls-a-day rule; the script only knew the XP limit |
| `v5-cg-calls.mjs` | waits 31 s before signing account A in again at the end of `second` | harness: one code per number per 30 s |
| `v5-cg-games2.mjs`, `v4-games.mjs`, `v4-leaderboard.mjs` | own row may read "#1 Name You Level …" | (c) |
| `v5-cg-games2.mjs` | leaderboard offline: "Your phone is offline" + Try again (was "could not be loaded") | F5-07 |
| `v5-cg-games2.mjs` | Grammar badge: not testable when the account already has it | a badge is given once |
| `v5-flow-resilience.mjs` | the wait for the sign-in message also matches "reach" / "offline" | wording; the old pattern waited out its 15 s |
| `v4-ghost`, `v4-screens`, `v5-flow-prod-more`, `v5-flow-real`, `v5-flow-back` | sign-out goes through the sheet | F5-05 |

Additions to the QA library: `signOutTap`, `QA_CG_FRESH=1` (the eight `cg` people on fresh numbers 9000042400–07 with
usernames `Cx…`, for a day when the cycle's accounts are at their limits), `QA_SHOTS` (screenshot folder).

## Failures seen on the way, and their cause

Every one is closed; none is left failing.

| Where | What failed | Cause | Closed by |
|---|---|---|---|
| `v4-call` run 1 | reports.jsonl check | my instance writes to its own `DATA_DIR`; `QA_DATA_DIR` was not set | env |
| `v4-call` run 2 | A and B not matched (5 checks) | second run within 30 min on the same instance: the "recent partner" rule | restart of my instance |
| `v4-plan` | 6 day checks + analyze | stale selector, `tooShort` rule | checks updated |
| `v4-screens` | talk XP; plan day 1 | 30 s rule; card opens first (and one mistake of mine in the script: a lost backslash) | checks updated |
| `v5-cg-calls` g1 | end of `second` | harness: OTP sent twice in 30 s | script waits |
| `v5-cg-calls` g1 (2nd run) | reloaded side got 0 XP | 6th rewarded call of the day; the app said so correctly | check knows the limit |
| `v5-cg-calls` g2 | peer line after a drop | see table above | check accepts both lines |
| `v5-cg-games2` | own row missing at first load | **server**: `me` depended on call order | fix (b) |
| `v5-cg-games2` | offline wording; badge on 2nd run | F5-07 wording; badge given once | checks updated |
| `v5-int-odd` | Privacy and Voices crashed, Progress "NaN", Rewards "/ 0 XP" | **app**: odd list entries and odd saved progress | fix (d) |
| `v5-int-shots` | Home label cut | **app** | fix (f) |
| `v5-int-signout`, `v5-int-shots` (first versions) | my own scripts: seeding order; the code step | scripts fixed |
| several | `429 TOO_MANY` on OTP send | 30 sends an hour per IP reached on my instance | restart, re-run |

## Still open

Nothing is failing. Known and left as they are:

- **One-line ellipsis on a past talk's title** ("Weekend plans with the family") on Tutor → Recent talks and on
  Timeline, at 360 px. A list row cut on purpose; was there in the QA cycle and was not filed.
- **Companion picker**: the "Hear voice" button of the side cards measures 130×41 px because the side cards are
  drawn smaller; the centre card's button is 44 px. The carousel and the skill map scroll sideways by design.
- **Legacy "B1"**: profiles created before today keep `level: "B1"` on the server (not shown to call partners
  unless the learner picks B1 in the lobby, but `/api/me` still returns it). A one-time clean-up of stored
  profiles was not done because a measured B1 cannot be told from the old default.
- **A very long real name** (37 letters) is cut with an ellipsis in the Home greeting and in Profile's "Your name"
  row (`v5-flow-design` D4). Not changed.
- `capped: 'words'` is sent by the server; no screen uses it.

## Not verified

- **No Android build and no device.** `android/app/build.gradle` says 1.0.4 / 5, but no APK was built or installed.
  Hardware Back (including "Back on the sign-in screen leaves the app", which is `src/native.ts`; in a browser the
  `v5-flow-real` N3 walk still stays on `/login` for four Backs because the test's own page loads are in the history),
  the permission dialog, the WebView, the favicon inside the APK: not checked.
- **The real production server.** The old server is simulated in the browser (404 HTML on the v4 endpoints, no
  socket), as in the QA cycle.
- **AI, speech-to-text, tutor voice.** No keys here; in the walks those endpoints were answered by the test.
- **The call engine's "UNAVAILABLE" error screen** (server answers, socket refused, lobby does not know yet that the
  server is old): the lobby's old-server screen appears first in every walk, so that screen was never reached.
  "OFFLINE" and "UNREACHABLE" were both reached and checked.
- **Guards read in code only**: odd `matched` frame, non-object frame.
- Two real networks, NAT / TURN, the 30-minute call limit, suspension after three reports in the browser (the
  backend suite covers the rule), light theme, landscape, screen readers, sizes other than 360×740 and 412×880.
- The shared stack on 5199 / 8787 after the changes: not exercised (see the top).

## State left behind

- Shared dev stack: running, untouched except that Vite reloaded the changed client files and restarted once for
  `vite.config.ts`. `app/data` not written. `app/dist` not touched.
- Stopped and removed: my API (8851), the preview (5211), `%TEMP%\bolo-int-data-8851`, `%TEMP%\bolo-int-dist`, the
  throwaway data folders of the backend suites.
- QA token caches in the OS temp folder (`bolo-qa-v4-accounts.json`, `bolo-qa-cg-accounts.json`,
  `bolo-qa-v5-flow-accounts.json`, new `bolo-qa-cgx-accounts.json`) now hold tokens issued by my instance. They are
  signed with the same secret, so they work on the shared stack for accounts that exist there; accounts created only
  on my copy (9000042400–07, 20–24, 30–39, 40–47) do not exist on the shared stack and will be signed in again by
  the scripts when needed.

## Files changed by the integration

- Server: `server/community.js`, `server/progress.js`, `server/README-V4.md`, `CONTRACT-V4.md`
- Client: `src/lib/api.ts`, `config.ts`, `owed.ts`, `rtc.ts`, `store.ts`, `sync.ts` · `src/components/Safety.tsx` ·
  `src/screens/CallLobby.tsx`, `CallRoom.tsx`, `Games.tsx`, `Leaderboard.tsx`, `Rewards.tsx`, `Profile.tsx`,
  `Quiz.tsx`, `Recap.tsx`, `Home.tsx`, `Identity.tsx`, `parts/CallParts.tsx`, `parts/QuizResult.tsx`,
  `parts/QuizVoice.tsx`
- Build: `index.html`, `public/favicon.png`, `public/favicon.ico`, `vite.config.ts`, `package.json`,
  `package-lock.json`, `android/app/build.gradle`
- QA: `qa/v4-lib.mjs`, `v4-api.mjs`, `v4-api-extra.mjs`, `v4-call.mjs`, `v4-games.mjs`, `v4-leaderboard.mjs`,
  `v4-ghost.mjs`, `v4-plan.mjs`, `v4-screens.mjs`, `v5-flow-lib.mjs`, `v5-flow-prod-more.mjs`, `v5-flow-real.mjs`,
  `v5-flow-back.mjs`, `v5-flow-resilience.mjs`, `v5-cg-calls.mjs`, `v5-cg-games2.mjs` · new: `v5-int-shots.mjs`,
  `v5-int-signout.mjs`, `v5-int-odd.mjs`, `V5-REGRESSION.md`, `shots-v5/int-*.png`

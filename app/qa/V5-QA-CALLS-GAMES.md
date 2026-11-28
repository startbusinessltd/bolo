# Bolo v5 — QA report: community calls, games, rewards

Run on 2026-11-28 against the shared dev stack (web `http://127.0.0.1:5199`, API `http://127.0.0.1:8787`, started with
`QUIZ_MIN_MS_PER_Q=20`; no LLM, speech-to-text or TTS key). The stack was not stopped or restarted. Browser: installed
Chrome, headless, puppeteer-core, fake microphone. Nothing under `src/` or `server/` was edited.

Accounts created: 8 (mobiles `9000042300`–`9000042307`, usernames `Cg…`), about 11 OTP sends in total.
Screenshots: `qa/shots-v5/cg-*.png` (140). Logs: `qa/shots-v5/logs/cg-*.log`.

Result in one line: **15 new bugs — 0 Critical, 1 High, 6 Medium, 8 Low.** Everything the v4 report lists as fixed
that falls in this scope was re-checked and has not regressed (section 3).

## 1. What was run

| Script | What it does | Result |
|---|---|---|
| `QA_SET=cg node qa/v4-call.mjs` | existing two-browser call suite | **84 passed, 0 failed** |
| `QA_SET=cg node qa/v4-games.mjs` | existing games suite | 1st run **hung** (test script, see below). 2nd run **64 passed, 1 failed, 3 not testable**; the 1 failure was the leaderboard text match (fixed afterwards, see below) |
| `QA_SET=cg node qa/v4-leaderboard.mjs` | existing leaderboard suite | 6 passed, 2 failed (text match) → after the fix **8 passed, 0 failed** |
| `node qa/v5-cg-calls.mjs --group=1` (+ re-runs `reload`, `relay simEnd`) | call edge cases, accounts A/B/C | 37 passed, 8 failed · re-runs 16/3 and 11/3 |
| `node qa/v5-cg-calls.mjs --group=2` (+ `sockDrop`) | call edge cases, accounts E/H/G | 34 passed, 12 failed · `sockDrop` 12/2 |
| `node qa/v5-cg-games.mjs easy\|medium\|hard` | 9 tap games × 3 difficulties × {all right, mixed, all wrong} = **81 full games** | 29/0, 28/1, 28/1 (the 2 "failures" are the expected `503 /api/tts` and `404 /favicon.ico` console lines; all 81 games passed every check) |
| `node qa/v5-cg-games2.mjs` (3 parts) | word-order alternatives, quit / re-enter / replay, timer, offline submit, voice fallbacks, badge, Rewards, Leaderboard, layout | 11/9, 9/1, 23/1 |
| `node qa/v5-cg-rewards-calls.mjs` | Rewards for a call-only account | 2 passed, 2 failed |
| `node qa/v5-cg-explore.mjs`, `v5-cg-listen.mjs` | exploration (non-quiz games, listening clip states) | no pass/fail |

Failures that are **not** product bugs (my harness), so the counts above are not misread:
- group 1, first run: 2 timer-accuracy lines (stale timestamp in my script; re-run passed: 30 s → 30.2 s real, 62 s → 62.0 s real), 1 OTP re-send throttled at the very end.
- group 2: 3 "console" lines (dev-server and signaling sockets failing while I had the page offline), and 6 lines of the
  `offline` scenario, which turned out not to be a clean network cut (see section 5). The same behaviours were then
  reproduced cleanly by `sockDrop`, `mediaLost` and `reload`.
- games2 part a: 1 line where my script reused the old result screen (re-run in part b: passed); `favicon.ico` 404 lines.

Test scripts changed (all under `qa/`):
- `qa/v4-lib.mjs`: `QA_SET=cg` selects this cycle's accounts (9000042300+), its own token cache and `qa/shots-v5/cg-*`. Unset = unchanged.
- `qa/v4-games.mjs`: (1) leaderboard row match now knows the podium ("C #1 Name Level 2 600 XP") and the "· You" suffix of
  the own row; (2) `bringToFront()` before each game — the suite keeps two tabs open and a hidden tab never gets the
  speech callback, so with the new "clip must really play" rule the listening game sat on "Getting the clip…" and the
  script looped for ever; (3) the round loop now stops when there is no Next button. Not re-run after fix (1): by then
  account G was at the daily caps, which that script does not model. The identical match in `v4-leaderboard.mjs` passes.
- `qa/v4-leaderboard.mjs`: same "· You" fix.
- The "check written for an old degraded answer" did not fail in this scope any more (the speak game now answers "Not judged"; the existing check passes).

## 2. Coverage and results by scope item

**Calls** (two or three real browsers, real WebRTC audio between them):

| Case | Result |
|---|---|
| Mic permission denied (simulated: `getUserMedia` rejects `NotAllowedError`) | Pass: "Microphone is blocked", Back / Try again, nothing queued, Try again works |
| No microphone (simulated `NotFoundError`) | **Fail → C5-08** (same "blocked, allow permission" text) |
| Reload mid-call | Peer: pass ("The connection dropped", mic released, server clean). Reloader: **Fail → C5-04** |
| Tab closed mid-call | Pass (v4-call: 48 ms to the summary, mic released, server clean) |
| Network drop mid-call / recovery | **Fail → C5-01, C5-04, C5-05**; see section 5 for what could be simulated |
| Both press Next at the same moment (120 ms simulated latency) | Pass: both searching, server queue 2, still consistent 6 s later |
| Both press End at the same moment (120 ms simulated latency) | **Fail → C5-03** (2 of 2 runs) |
| One accepts, the other lets the 15 s run out | Pass (v4-call; the v4 bug 16 message "You did not answer in time" is there) |
| Browser Back while searching / matched / live | Pass ×5: queue left, peer told and keeps searching, call ended for the peer, mics released, peer connection closed, Forward shows a clean setup |
| Search → other tab in the app → back | Pass: after 1.5 s the search is dropped (setup screen, queue 0, mic released); within 0.15 s it continues (queue 1). Screen and server always agree. Note: the search is dropped without a word |
| Second device signs in during a call | Pass: call stays live; second device gets "Already in a call", mic released there. Sign-out on the second device ends the call (partner: "The connection dropped"; first device lands on `/login`, mic released) |
| Block mid-call, then both search again | Pass: 37 s in one queue, never re-matched. (Report → search again: v4-call, pass) |
| Gender preference, three accounts | Pass: man+Same never matched with a woman, matched with the second man; woman+Opposite, other+Same and n/a+Anyone 16 s in one queue, nobody matched; n/a cannot choose Opposite and is told why; "Search Anyone" chip widens |
| 30-minute cap message | **Not tested** (needs `CALL_MAX_MS`, i.e. a restart) |
| Mic released after every way a call ends | Pass for: End, peer End, both End, Next, Block, Report, Cancel, accept timeout, Back, leaving by the nav, tab close, peer reload, audio never connecting, sign-out elsewhere, "Already in a call". **Fail → C5-05** when the signaling socket is lost |
| Mute state on the muted side | Pass ("You are muted", Unmute, pressed state; partner gets silence; partner's screen says nothing about it). After Next person: **C5-06** |
| Call timer accuracy | Pass: 30 s shown at 30.2 s, 62 s at 62.0 s after audio connected, both sides equal; summary 01:0x |
| Call XP once, only for a real call | Pass: 62 s call → +3 XP, +1 call; second event for the same call → 0; a stranger → `NO_CALL`; a match that was skipped → `NO_CALL`. **Fail → C5-02** (a "call" whose audio never connected is counted) and **C5-04** (a real call is not credited to the side that reloaded / dropped) |
| Anything of the partner beyond username + avatar | Pass: 0 hits for the partners' mobile, full name, first or last name in DOM + localStorage + sessionStorage snapshots, every WebSocket frame and every HTTP body of 7 pages (up to 128 frames / 47 bodies each); `matched.peer` has only `uid, username, avatar, lang, level`; with "show my level" off the level is empty in the frame and on screen |

**Games** — the 16 entries of `QUIZ_GAMES`:

| Game(s) | How tested | Result |
|---|---|---|
| vocab, meaning, grammar, complete, guess, rapid, listen, rearrange, spell | 81 complete games (3 difficulties × right / mixed / wrong). Per answer: the option the app marks right = the bank's key; the explanation shown = that item's `why`; per game: no duplicate question, round count as promised, score = answers given, XP on screen = server `gained` = rule (incl. daily cap), medal on screen = server medal = rule, one event per game, stats +1 game, review list marks, local XP = server XP | **All 81 pass.** Rapid-fire time-out measured 7.7 s incl. polling (8 s limit) |
| Bank read critically (all 468 items) | answer keys | No wrong MCQ / listening key found. Word-order items: **C5-09** |
| pronounce, daily, picture, storytelling | no speech-to-text here: fallback paths only | Pass: honest "could not turn your voice into text", skip only, "Nothing to save", no event, no XP (v4-games + games2). Daily with the transcript stubbed and the coach down: "Not judged", no XP, not marked "Done today". Scoring maths with transcript (and coach) stubbed: pass. Polish: **C5-15** |
| conversation | opened from the hub, started, ended | No XP for an empty talk (pass). **C5-14** |
| reallife | opened only (brief screen, `/scenario/cafe`) | Not played (tutor scope, no LLM) |
| duel | = `/community?mode=challenge` | Pass via v4-call (same topic on both sides) |
| Quit (in-app Back sheet, Keep playing, browser Back), re-enter, replay | Pass: nothing saved for the quit game, re-entry starts at round 1 with a clean score, replay is a new draw with its own event. Timer: **C5-12** |
| Daily cap / medal cap | reached on 4 accounts | Numbers correct. Messaging: **C5-10** |
| Result submit fails (offline at the last question) | Honest "Score not saved". **C5-11** (no retry). Offline at the start, online at the end → "could not be registered", 0 XP, `NO_TICKET`: pass |
| Medals / badges in Rewards | Pass: 12 medals and the Grammar badge (earned after the 10th 80 %+ grammar result) on the result screen, celebration, hub and Rewards = server, at both sizes. **C5-13** for minutes spoken |
| Leaderboard | Pass: all 14 rows = API at both ranges, own row marked; after a game weekly XP 6 → 78 and rank 11 → 7 on screen; offline state + Try again |

**Layout and console**: 53 layout audits at 360×740 and 412×880 (lobby, rules sheet, searching, matched, live, muted,
challenge, summary, report and block sheets, error screens, games hub, quiz setup / round / feedback / result for each
engine, quit sheet, leaderboard, rewards): no horizontal page scroll, no off-screen control, no clipped text, no touch
target under 44 px, nothing under the nav (the only flagged elements are the intended sideways chip rows). Console: no
page error on any screen; only the expected `503 /api/tts`, `404 /favicon.ico` and the React Router future-flag warnings.

## 3. v4 fixes re-checked (no regression)

Accept-timeout message (v4 bug 16) · speak games give nothing without a judge (4) · "Audio is not available / Skip, not
counted" when a clip does not start (5; seen 4 times under load, counted correctly as 5 of 5 scored) · leaderboard
reloads when you come back (18) · game tickets: no ticket → no XP / medal (9, 11) · call XP only from the server's call
log (9) · sign-out closes the account's sockets (8) · JSON errors and the rest of the v4 API list were not re-run (other scope).

## 4. New bugs

Severity as in the v4 report: Critical = data loss / security / unusable for everyone; High = wrong or misleading
result or broken screen in a normal flow; Medium = narrower flow or abuse path; Low = polish.

### C5-01 · High · When the audio path is lost mid-call, the person still connected is dropped on the lobby with no summary, and the call is not credited
- Steps: A and B in a live call. B's audio path dies while signaling is still up (in the test: B's `RTCPeerConnection`
  closed under the app; also seen when B's page was put offline with DevTools emulation after 62 s of talking).
- Expected: A sees the summary ("The connection failed", call length, rating, Next match) and the call counts.
- Actual: about 15 s later (5 s ICE + the 8 s grace) A's call screen is replaced by the plain "Talk to a learner" setup
  screen. No "Call ended", no reason. For the 75 s call neither side got XP or `calls +1`.
- Evidence: `cg-calls-media-lost-detecting-side.png`, `cg-calls-offline-live-peer.png`; `logs/cg-calls-g1.log` ("media lost: 15.5s C: /community …"), `logs/cg-calls-g2.log` ("network drop mid-call … credited").
- Cause: `src/lib/rtc.ts:137-145` `failCall()` sends `end` and sets `status:'ended'` (reason `failed`). The server answers
  that `end` with an `ended` frame; `rtc.ts:189-198` then sees a status that is no longer `live`/`joining`, falls into
  the last `else` (`:197`) and sets `status:'idle'`; `src/screens/CallRoom.tsx:42` navigates to `/community`. The credit is
  only sent when the status is still `live`/`joining` (`rtc.ts:193`).
- This is the normal outcome of the commonest real failure (the other person loses network): the media check fires
  before the server notices the dead socket.

### C5-02 · Medium · A call whose audio never connects: one side is silently sent back to setup, the other is told "They left the call" and gets a call counted
- Steps: A and B accept a match; no audio path can be made (test: A limited to relay candidates, no TURN here — the
  strict-NAT case). Wait for the 20 s limit.
- Expected: both see "Could not connect audio" (that screen exists: `ERROR_COPY.CONNECT_FAILED`); nothing is counted.
- Actual (2 of 2 runs): the side whose timer fires is on the setup screen with no message; the other side shows
  "Call ended · 00:20 · They left the call" with rating, Report and Block for a partner who did nothing; that side's
  stats get `calls +1, callSeconds +20` (counts towards "Community calls", the Confidence badge and "Speak 30 minutes").
- Evidence: `cg-calls-no-audio-path-A.png` (setup), `cg-calls-no-audio-path-B.png` (summary); `logs/cg-calls-g1-relay2.log`.
- Cause: same hand-over as C5-01 — `rtc.ts:144` sets `error: CONNECT_FAILED`, the server's `ended` then resets to `idle`
  (`rtc.ts:197`). Counting: `rtc.ts:193` reports a call that was only `joining`; `server/progress.js:95` counts any
  started call with `seconds > 0` (the server cannot know audio never flowed; the client should not report it).

### C5-03 · Medium · Both people tap End at the same moment: one of them gets "Something went wrong" instead of the call summary
- Steps: live call; both tap **End call** together. Reproduced 2 of 2 with 120 ms of simulated signaling latency on both
  pages and synchronised taps (loopback has ~1 ms, so the natural window here is too small; not tried without the delay).
- Expected: both see "Call ended".
- Actual: the side whose `end` reaches the server second shows the error screen "Something went wrong — The call service
  did not accept that step" with Back / Try again. No summary, no rating, no Report / Block for that call.
- Evidence: `cg-calls-simEnd-B-360.png`; frames in `logs/cg-calls-g1.log` (`out end`, `in ended reason peer`, `in error BAD_STATE`).
- Cause: `server/community.js:315-318` answers `BAD_STATE` to an `end` for a call that just ended; `src/lib/rtc.ts:200-203`
  turns any `error` frame into the error screen, even right after `ended`. Not reproduced, same code: End against Next,
  and Report / Block (they call `end()` too, `CallRoom.tsx:95`).

### C5-04 · Medium · A real call is only credited if the app receives the `ended` frame: reload, or losing the connection, and your call is gone
- Steps: 62 s live call between B and C. B reloads the page (same result when B's signaling socket drops).
- Expected: both get +3 XP and +1 call; B is told the call ended.
- Actual: C: +3 XP, +1 call. B: +0 XP, +0 calls, +0 seconds, and after the reload just the lobby setup screen with no
  word about the call. The server has the call: sending the event by hand afterwards answered `gained: 3`.
- Evidence: `logs/cg-calls-g1-reload2.log` lines "call XP, side that reloaded" and "late credit by hand"; `cg-calls-reload-reloader-360.png`.
- Cause: the only credit request is in the `ended` handler (`src/lib/rtc.ts:193`); nothing catches up later (lobby open,
  socket `ready`, `/api/me`). Fix idea: credit on the server when the call ends, or return un-credited calls on `ready`.

### C5-05 · Medium · The microphone stays open after the search or the call is over when the signaling socket is lost
- Steps: (a) Start matching, then the socket closes (test: closed in the page; a lost connection does the same).
  (b) Live call, the socket closes.
- Expected: microphone released as soon as the "No connection" screen / the summary is shown.
- Actual: (a) "No connection" screen, microphone track still `live`. (b) "Call ended · The connection failed" summary,
  microphone still `live`; it is only released by Done / Next match / Back. A phone left on that screen keeps recording-indicator on.
- Evidence: `cg-calls-socket-lost-searching-360.png`, `cg-calls-socket-lost-live-360.png`; `logs/cg-calls-g2-sockdrop.log`.
- Cause: `src/lib/rtc.ts:238-239` (`onclose`): `closePeer()` without `freeMic()` on both branches.

### C5-06 · Low · Mute is carried into the next call after "Next person"
- Steps: in a call tap Mute, then Next person; accept the next partner.
- Expected: a new call starts with the microphone on (or a clear warning on the "Partner found" screen).
- Actual: the new call starts muted; the new partner hears silence. The in-call label does say "You are muted", the
  "Partner found" screen says nothing.
- Evidence: `cg-calls-mute-carried-to-next-call.png`; `logs/cg-calls-g2.log` ("muteNext").
- Cause: `src/lib/rtc.ts:194` (re-queue after `next` keeps `muted`; only `find()` resets it, `:253`) and `:103`.

### C5-07 · Low · Error screen: Back and then Start matching within about 150 ms shows a false "No connection" while the account is really queued
- Steps: any lobby error screen after a search had been made (test: mic error) → tap Back and Start matching 60 ms later
  (a double tap: the two buttons share the footer).
- Expected: searching.
- Actual: "No connection" although the server has the account in the queue; "Try again" then gives "Something went
  wrong" (the server answers `BAD_STATE` because it is already queued). With 400 ms between the taps it works.
- Evidence: `cg-calls-back-then-start-60ms-360.png`, `cg-calls-back-then-start-60ms-retry-360.png`; `logs/cg-calls-g2.log` ("fastRetry").
- Cause: `src/lib/rtc.ts:279` closes the old socket 150 ms after `reset()`; `connect()` (`:218`) has set `closing = false`
  again by then, so the old socket's `onclose` (`:227-239`) is treated as a network loss of the current search.

### C5-08 · Low · A device without a microphone is told "Microphone is blocked … allow Microphone"
- Steps: `getUserMedia` fails with `NotFoundError` (simulated) → Start matching.
- Actual: the permission text; following it cannot help.
- Evidence: `cg-calls-mic-NotFoundError-360.png`. Cause: `src/lib/rtc.ts:258` maps every `getUserMedia` error to `MIC` (`CallParts.tsx:168`).

### C5-09 · Medium · Sentence Rearrangement marks other correct sentences as wrong
- Steps: `/quiz/rearrange`. The tiles have no capital letter and no punctuation, so statement and question (or two
  normal word orders) cannot be told apart. Build the other correct sentence, tap Check.
- Reproduced (5): "I have rarely seen such a beautiful sunset" (bank: "Rarely have I seen …") · "are they playing in the
  park" · "is this a big house" · "you could tell me where the station is" · "until next week the meeting has been postponed".
  Read in the bank, not played: "you can open the window", "we go by bus to school", "never have I been to London",
  "is she my best friend", "has he been waiting for an hour" and the other be / have / can sentences.
- Actual: "Not quite", the answer counts as wrong (XP and the medal are lost).
- Evidence: `cg-games-order-valid-sentence-marked-wrong-412.png`; `logs/cg-games2-a.log`.
- Cause: `src/lib/quizbank.ts:552` (`tileOf` strips punctuation and lower-cases the first word) + exact comparison in
  `src/screens/parts/QuizRounds.tsx:156`; affected items `quizbank.ts:357-398`. Fix: keep the capital and the final mark
  on the tiles, or store accepted alternatives.

### C5-10 · Low · The daily XP limit and the medal limit are never explained on the result screen
- Steps: play past 600 XP in a day (about 15–20 games), or win more than 12 medals.
- Actual: "6 / 6 · Perfect round · XP earned **+4**" (24 were due), then "+0 — No XP was added for this round."; a perfect
  hard game shows no medal at all. Nothing mentions a daily limit. The numbers themselves match the server.
- Evidence: `logs/cg-games-matrix-*.log` ("DAILY CAP in play", "MEDAL CAP in play", 17 games).
- Cause: `src/screens/parts/QuizResult.tsx:66` (generic line); the server gives no reason for a capped result (`server/progress.js:90`, `:158`).

### C5-11 · Medium · A finished game is lost when the result cannot be sent: no retry, even seconds later
- Steps: play a game to the last question, lose the connection, tap See results; connection returns.
- Expected: the result is sent when the network is back (the ticket lives 2 h), or a "Try again" on the result.
- Actual: "Score not saved … Play again when you are back online." 6 s after the network returned nothing was sent
  (server stats unchanged); the only actions are Back to games / Play again. An 8 / 8 game, its XP and medal are gone.
  The message itself is honest (no XP is shown).
- Evidence: `cg-games-offline-result-412.png`; `logs/cg-games2-b.log`.
- Cause: `src/screens/Quiz.tsx:96-101` — `r.sent` is set before the request and a failed `api.track` (`null`) ends in `offline` with no retry path.

### C5-12 · Low · Rapid-Fire: the 8 s countdown keeps running behind the "Quit this game?" sheet
- Steps: `/quiz/rapid`, tap Back (sheet opens), wait, tap Keep playing.
- Actual: the question is already "Out of time" (counted wrong).
- Evidence: `cg-games-timer-ran-out-under-quit-sheet-360.png`. Cause: `src/screens/parts/QuizRounds.tsx:66-75` knows nothing of the sheet (`Quiz.tsx:123`, `:190`).

### C5-13 · Low · Rewards "Minutes spoken" ignores call time, the weekly challenge and the Speaking badge count it
- Steps: an account with 136 s of community calls and no tutor talk → `/rewards`, `/games`.
- Actual: Rewards "0 min Minutes spoken", milestone "10 minutes spoken 0 / 10"; the hub shows "Speak 30 minutes 2 / 30" for the same account.
- Evidence: `cg-rewards-call-only-account-360.png`; `logs/cg-rewards-calls.log`.
- Cause: `src/screens/Rewards.tsx:16`, `:145` use `stats.speakSeconds` only; `server/progress.js:95`, `:110` add call seconds.

### C5-14 · Low · "Conversation Challenge — keep a real chat going for 3 minutes" has no challenge in it
- Steps: Games → Conversation Challenge → Start talking → End call after a few seconds.
- Actual: it is the ordinary tutor call with the title "Conversation challenge": no 3-minute goal or progress on screen,
  and ending early returns to Home without any result. (Seen with the tutor model down; no XP was given for the empty talk, which is right.)
- Evidence: `cg-explore-conversation-2.png`, `cg-explore-conversation-3.png`. Cause: `src/screens/Games.tsx:16` only links to `/live?mode=chat&topic=…`.

### C5-15 · Low · Voice games that could not be attempted still show "0 / 2 · Keep practising · 0% correct"
- Steps: Picture Description or Storytelling with speech-to-text unavailable → each round "could not turn your voice into text" → Skip this one.
- Actual: headline "0 / 2 · Keep practising · 0% correct" above the correct note "Nothing to save". Nothing was the learner's fault.
- Evidence: `cg-games-picture-result-nothing-360.png`. Cause: `src/screens/Quiz.tsx:89` counts every skipped round of the speak family as a miss, also a forced skip.

## 5. Not tested, or only simulated — and why

- **30-minute cap** in the call screen: needs `CALL_MAX_MS`, i.e. a server restart. Skipped as instructed.
- **Real permission prompt**: Chrome runs with `--use-fake-ui-for-media-stream`; "denied" and "no microphone" were simulated by making `getUserMedia` reject.
- **Real network loss**: DevTools "offline" does not cut an already open WebSocket (so my "offline while searching" lines
  prove nothing), it did cut the media path, and the Vite dev client reloads the page when the network returns. The
  findings were therefore re-taken with cleaner triggers: socket closed in the page (C5-05), peer connection closed
  (C5-01), relay-only ICE (C5-02), page reload (C5-04). Two real networks, NAT, TURN and Android were not available.
- **Both press End without added latency**: not tried; C5-03 needed 120 ms of simulated latency.
- **Whether a listening / spelling clip is audible**: no TTS server, and headless Chrome reports "speech started" with 0 voices. Scoring was tested, sound was not.
- **Real speech recognition, real coach, AI-written quiz rounds**: no keys. "Play again" asks the model, gets nothing and falls back to the bank (verified: a new draw).
- **Suspension after 3 reports** (would suspend a shared account for 24 h), the **5 rewarded calls a day** limit, the **2-socket limit** per account: not run.
- **Real-Life Scenario** game: opened only. **Voice games** under `/game/*` are not among the 16 and were not tested.
- `v4-games.mjs` was not re-run after its last text-match fix (see section 1).
- Light theme, screen readers, landscape, other sizes.

## 6. State left behind

- Dev stack untouched, queue 0, calls 0. All browsers closed.
- Accounts `9000042300`–`9000042307` (`CgCalmFalcon`, `CgBraveLotus`, `CgSwiftTiger`, one without identity, `CgJollyRobin`,
  `CgKindOwl`, `CgEagerKite`, `CgWittyMaple`): no blocks, calls allowed, level shown, on the leaderboard, none suspended.
  Four of them are at today's 600 XP cap (they fill the top of the weekly board), `CgJollyRobin` holds the Grammar badge.
- `data/reports.jsonl`: two lines from `v4-call.mjs` (`CgBraveLotus` reported `CgCalmFalcon` and `CgSwiftTiger`, one each).

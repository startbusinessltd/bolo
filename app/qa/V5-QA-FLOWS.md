# Bolo v5 QA — app flow and resilience

Run on 2026-11-28 against the shared dev stack (web `http://127.0.0.1:5199`, API `http://127.0.0.1:8787`), which was
not stopped, restarted or reconfigured. Browser: installed Chrome, headless, puppeteer-core, 360×740 and 412×880.
Nothing under `src/` or `server/` was edited. Scripts are `qa/v5-flow-*.mjs`, screenshots (454) are in
`qa/shots-v5/` with the prefix `flow-`, run logs in `qa/shots-v5/logs/flow-*.log`.

The source in `src/` is what the released APK contains: every file in `src/` is older than `dist/` (25 Nov 02:08), and
`Bolo-20261125-v4.apk` was built two minutes later with `VITE_API_BASE=https://bolo.bsoft.ltd`.

## How the network situations were simulated

All in the browser with puppeteer request interception (`qa/v5-flow-lib.mjs`):

| Mode | What the app sees |
|---|---|
| `prod` (released APK, old server) | `/api/me`, `/api/voices`, `/api/progress*`, `/api/plan*`, `/api/leaderboard`, `/api/blocks*`, `/api/rtc/config`, `/api/username/suggest`, `/api/reports`, `/api/calls/feedback` answer **404 with an HTML body**; the `/api/ws` socket fails to open; auth OTP and `/api/health` go to the dev API |
| `offline` | every `/api` call fails with `ERR_INTERNET_DISCONNECTED`, the socket fails; the app shell still loads (as in the APK) |
| `slow` | every `/api` call is held 9 s, then answered by the dev API |
| `hang` | every `/api` call gets no answer for 90 s, then fails |
| `e500` | every v4 endpoint answers 500 `{"error":"SERVER"}` |
| `weird` | every v4 endpoint answers 200 with the body `{}` |
| `real` | untouched dev API |

Two things in the `prod` walk are **stand-ins, not the real services**: this PC has no AI or speech keys, so
`/api/stt`, `/api/chat`, `/api/assess`, `/api/analyze` and `/api/tts` were answered by the test with fixed "working"
replies (a fixed transcript, a fixed tutor line, old-style scores, a silent clip), to reproduce "the old endpoints
work". In the `real` walks only `/api/stt` was answered by the test (otherwise nobody can pass the "Say your name"
step here, see F5-03); the tutor, level check, analysis and voices ran their real no-key fallbacks.
The fake microphone played a looped tone so the app's own speech detection fired; no real speech was recognised.

## What was run

| Script | What it does | Result |
|---|---|---|
| `v5-flow-prod-onboard.mjs` | `prod`: first launch → keypad sign-in (real OTP) → language → goal → mic → level check → DNA → "Say your name" | completed; stopped at "Say your name" with the default fake mic (silence) |
| `v5-flow-prod-walk.mjs` | `prod`: name → companion → rhythm → identity (save fails, "Finish later") → Home → 21 routes | no blank screen, no endless spinner, 1 screen drawn everywhere |
| `v5-flow-prod-deep.mjs` | `prod`: Start matching, privacy switches, a full quiz, a tutor talk → recap → Home/Progress/Games/Profile → restart, plan, voices, identity edit, a v3 store, reload on 18 routes | F5-02, F5-07 |
| `v5-flow-prod-more.mjs` | `prod`: XP then server upgrade; sign out / sign in; microphone refused | F5-01, F5-03, F5-04, F5-05 |
| `v5-flow-resilience.mjs` | `offline` first launch, cold start on 15 routes, talk + recap + back online, actions on other screens; `slow` cold start, taps while waiting, sign-in; `e500` cold start | F5-02, F5-06 |
| `v5-flow-state.mjs` | v3 store migrated on the real API; 7 odd contents of `bolo-v1`; half-finished installs; deep links; `weird`; `hang` | F5-10, F5-11 |
| `v5-flow-real.mjs` | `real`: full first launch at 360 and at 412, Back along the way, a talk, sign-out, another person signs in | F5-08, F5-13 |
| `v5-flow-design.mjs` | 34 routes × 2 sizes: inputs, touch targets, cut text, font size, sideways scroll, primary buttons; Back in a talk; double taps; long name; same person signs in again | F5-05, F5-08, F5-12, F5-14 … F5-20 |
| `v5-flow-back.mjs` | hardware/browser Back on identity step 3, in the level check, on the sign-in screen after sign-out | F5-09, F5-13 |

Accounts used: 9000042200–9000042206 (7 created, 9 OTP sends in total).

## What held up (no bug filed)

- **Old server (`prod`)**: no screen is blank, raw or spinning for ever. Sign-in, the whole onboarding, the level
  check and the AI tutor (Tutor tab → Start talking → live talk → recap) are reachable and work. Identity cannot be
  saved, says "Could not save right now", keeps the choices on the phone and lets the learner "Finish later". Privacy
  switches undo themselves with a message. A finished quiz says "Score not saved … no XP was earned". Leaderboard,
  Rewards, Voices show an error with "Try again". Reload on 18 routes: one screen each, correct content.
- **`offline`, `e500`**: same picture as `prod`. Sign-in offline answers after 0.7 s with "Something went wrong. Check
  your connection." Signed-out deep links to 5 protected routes go to `/login`; an unknown path goes to `/`.
- **`slow`**: every data screen shows a skeleton or the saved numbers and fills in after 9 s. Sign-in shows
  "Sending" / "Checking" and sends exactly one request for a double tap.
- **v3 store on the real API**: the app opens on Home signed in, 1200 XP and a 6-day streak are imported once
  (server shows 1200 / 6), old talks open in Recap, the missing v4 fields get their defaults, the light theme is kept.
  17 routes rendered. `bolo-v1` holding invalid JSON, `{}`, `null` or `{state:null}` → the app starts clean at Welcome.
- **Fixed in the last cycle, still fixed**: sign-out clears the person's data and the `bolo-*` keys; the next person
  finds nothing of the previous one (store searched for name, username, mobile, uid: 0 hits); one screen in the DOM
  after sign-out → sign-in and after Back; the old token answers 401; the recap shows no numbers when the analysis
  could not be done; switches are 44 px high. Not re-checked: plan day targets, leaderboard refresh, call screens.
- **Zero typing**: no text input, textarea or contenteditable on any of the 34 routes at either size.
- **Real double taps** (two finger taps 120–150 ms apart) on Save and finish, Mark done, quiz Start, Talk to Kai,
  Send code: one request / one navigation each. (Two clicks in the same JavaScript tick send "Save and finish"
  twice; a finger cannot do that, so it is not filed.)
- **Console**: no uncaught error in any normal walk. Only the failed requests of the simulated modes, 503 from
  `/api/tts` (no speech server here), the two known React Router future-flag warnings, and 404 `/favicon.ico`.

## Bugs

Severity: Critical = data loss / security breach / feature unusable for everyone; High = wrong or misleading result,
lost data or a dead end in a normal flow; Medium = the same in a narrower flow; Low = polish.
**Critical 0 · High 3 · Medium 9 · Low 8.** Every bug below was reproduced unless a line says "not reproduced".

### F5-01 · High — A new learner's XP and streak are wiped the day the server is upgraded
- Steps: `prod` mode. Sign in as a new learner, finish onboarding, have one tutor talk (recap "+11 XP", Home shows
  XP 11, streak 1). Now let the v4 endpoints work (mode switched to `real`) and reopen the app.
- Expected: the XP and streak earned on the phone are uploaded once (that is what `/api/progress/import` is for).
- Actual: Home shows XP 0, streak 0; the server still has 0. `xpImported` was already `true` before any XP existed:
  the very first sync after sign-in found 0 XP and marked the import as done **although `/api/me` and
  `/api/progress` had both just failed**. Later XP is therefore never imported and the first successful
  `/api/progress` overwrites it. Affects every learner who signs in on the released APK before the server is
  updated (and anyone whose first sync happens offline). A v3 learner who already had XP is not affected: the import
  fails, stays pending and worked in the migration test.
- Evidence: `logs/flow-prod-more-P1P3.log` ("after first sync on old API: xp 0 xpImported true progress null" →
  "after one talk: xp 11 streak 1" → "after server upgrade + app restart: xp 0 streak 0"),
  `flow-prod-P1-2-home-on-old-api.png`, `flow-prod-P1-3-home-after-server-upgrade.png`.
- Cause: `src/lib/sync.ts:31-32` (`else if (!s.xpImported) set({ xpImported: true })` runs without knowing whether the
  server was reached); `src/lib/api.ts:64` (`keepProgress` replaces local `xp` / `streak`).
- Fix idea: set `xpImported` only after `/api/progress` (or the import) really answered.

### F5-02 · High — A talk the server could not credit says "+13 XP … Your XP and streak are saved", then the XP disappears
- Steps: signed-in learner on the real API. Lose the connection (`offline`). Tutor → Start talking → answer with
  three hint chips → End call. Read the recap, go Home. Get the connection back and reopen the app.
- Expected: either the XP is sent later, or the recap says it could not be saved.
- Actual: recap "You earned +13 XP … Analysis is not available right now … **Your XP and streak are saved.**" and
  "Nothing to polish this time. That was a smooth talk." (nothing was checked). Home: XP 13, streak 1. After
  reconnecting: XP 0, streak 0; the server never received the session (`/api/progress/event` failed once, is never
  sent again). The talk itself stays in "Recent talks". The same happens on the old server (`prod`): the event
  answers 404 and the recap still says saved (`flow-prod-P1-1-recap-on-old-api.png`).
- Evidence: `logs/flow-resilience-O5.log`, `flow-off-O5-3-recap-offline.png`, `flow-off-O5-4-home-offline-after-talk.png`,
  `flow-off-O5-5-home-back-online.png`.
- Cause: `src/lib/sync.ts:50` + `src/lib/api.ts:86` (`track` swallows the failure, no queue / retry);
  `src/screens/Recap.tsx:111` (shows the client's own `session.xp`), `:135`, `:142` (fixed "saved" sentence), `:200`;
  `src/lib/api.ts:64`.
- Not reproduced, read in code: the recap number is the client's formula, so it will also disagree with the server
  after the 600 XP daily cap or a session longer than 30 min.

### F5-03 · High — Onboarding dead-ends at "Say your name" when the microphone is refused or speech is not understood
- Steps: new learner, any server. On "Your voice" refuse the microphone → "Continue in tap mode" → finish the level
  check with tap replies → "Save my progress". On "Say your name" tap the mic.
- Expected: a way to go on without the microphone (the app itself offered tap mode two screens earlier).
- Actual: "Mic is off. Allow it in your browser settings, then tap again." `Continue` stays disabled; there is no
  skip. Back only walks back through onboarding; `/home`, `/tutor` redirect to `/welcome` because onboarding is not
  finished. The learner can never reach the tutor. The same screen blocks everyone whenever speech-to-text gives
  nothing: with a silent microphone it says "Didn't catch that. Tap and say it again." for ever
  (`flow-prod-onb-15-account-named.png`), and on this PC (no speech key) nobody can pass it at all.
- Evidence: `logs/flow-prod-more-P1P3.log` (section P3), `flow-prod-P3-1-permission-denied.png`,
  `flow-prod-P3-6-account-mic-refused.png`.
- Cause: `src/screens/Account.tsx:56` (`disabled={!name}`, name only ever comes from `listen()` at `:35-48`);
  `src/screens/Permission.tsx:37`.

### F5-04 · Medium — On the old server a returning learner has to repeat the whole onboarding
- Steps: `prod`. A learner with 645 XP, a level and talks signs out and signs in again with the same number (the same
  happens after a reinstall or on a new phone).
- Expected: straight to Home.
- Actual: `/language`, step 1 of onboarding; `/home`, `/tutor`, `/live` redirect to `/welcome`. All ten onboarding
  screens (language, goal, microphone, level check, DNA, name, companion, rhythm, three identity steps) must be done
  again before the tutor can be opened.
- Evidence: `logs/flow-prod-more-P2.log`, `flow-prod-P2-3-after-sign-in-again.png`, `flow-prod-P2-4-returning-learner-lands-on.png`.
- Cause: `src/screens/Login.tsx:99-103`: "already set up" is taken only from `GET /api/me` → `username`; a failed call
  counts as "new". On the v4 server the same applies to an account that never saved a username ("Finish later").

### F5-05 · Medium — Sign out is one tap, asks nothing, and permanently deletes the learner's talks, words, level and settings
- Steps: `real`. A learner with a finished level check, talks, word cards, daily goal 15 min and three reminder
  slots taps Profile → Sign out, then signs in again with the same number.
- Expected: a confirmation that says what will be lost, or the data comes back.
- Actual: no confirmation. After signing in again only XP, streak and the community identity return (they are on the
  server). Talks 0 ("Your conversations will line up here"), level gone, goals `[]`, daily goal back to 10, reminders
  back to default, companion back to Kai, microphone step forgotten. On the old server XP and streak are lost as well
  (645 XP → 0, `logs/flow-prod-more-P2.log`).
- Evidence: `logs/flow-design-D3D5.log` (D5 store line), `flow-design-D5-2-timeline.png`, `flow-design-D5-2-progress.png`.
- Cause: `src/screens/Profile.tsx:59` and `:197` (no confirm); `src/lib/sync.ts:15-20` + `src/lib/store.ts:141-145`
  (everything is cleared; none of it is stored on the server).

### F5-06 · Medium — With no connection the tutor talk pretends to be live
- Steps: `offline`, signed in. Tutor → Start talking → Start talking. Speak, or tap hint chips.
- Expected: "No connection" (as the Call tab says) and no fake conversation.
- Actual: "Live 00:32", Kai's built-in greeting, "Listening…". Every utterance is dropped without a word (7 failed
  `/api/stt` calls) and after two the screen says "Sensed hesitation — slowing down" and shows "Try saying" chips,
  blaming the learner. A tapped reply gets "Sorry, I lost you for a second. Could you say that again?" every time
  (4 failed `/api/chat` calls). The timer keeps counting, and the recap then awards XP for it (F5-02).
- Evidence: `logs/flow-resilience-O3O4.log`, `logs/flow-resilience-O5.log`, `flow-off-O3-2-live-35s.png`,
  `flow-off-O5-1-live-after-tapped-reply.png`.
- Cause: `src/lib/voice.ts:263` (fixed reply when chat fails), `:281-283` (a failed transcription is counted as a
  "miss" like silence), `:296-297` (greeting falls back to `companion.intro`); `src/screens/Live.tsx:67`.

### F5-07 · Medium — A missing or failing server is reported as the learner's internet problem
- Steps: `prod` (also `e500`). Open Plan, Games, Call, Leaderboard, Rewards, Voices, Progress.
- Expected: something like "not available right now"; on the old server the Call tab should not invite a search.
- Actual: Plan: "**You are offline** … Your personal plan loads when you are back online" (a sample week is shown).
  Call: full lobby with "Start matching" → after 3 s "**No connection** — We could not reach Bolo. Check your
  internet and try again"; "Try again" gives the same. Games: "Could not reach the server". Leaderboard, Rewards,
  Voices: "Check your connection and try again". The learner is online and the tutor works; no retry can succeed.
  Home still advertises "Anonymous call — Practise with a real person" and "Your weekly plan".
- Evidence: `logs/flow-prod-walk.log`, `logs/flow-prod-deep-ABC.log`, `flow-prod-walk-r-plan.png`, `flow-prod-deep-A3-result.png`.
- Cause: the HTTP status is known but dropped: `src/lib/api.ts:13`, `:21` (`ApiError.status`), then
  `src/screens/Plan.tsx:26`, `:84`; `src/screens/parts/CallParts.tsx:169`; `src/lib/rtc.ts:239`, `:260`;
  `src/screens/Games.tsx:82`; `src/screens/Leaderboard.tsx:113`; `src/screens/Rewards.tsx:75`; `src/screens/VoiceSelect.tsx:127`.

### F5-08 · Medium — Back during a tutor talk throws the talk away
- Steps: `real`. Tutor → Start talking → talk for 30 s (the learner's line is on screen) → press the phone's Back
  button (browser Back in the test).
- Expected: a "leave this talk?" question, or the talk is saved like "End call" does. The quiz screens ask
  "Quit this game?".
- Actual: straight back to the Tutor tab. No recap, no session saved (`sessions: 0`), no XP on the server (0 → 0),
  nothing in "Recent talks". The microphone is released correctly.
- Evidence: `logs/flow-design-D2D3D4.log` (D2), `flow-design-D2-1-live-with-turns.png`, `flow-design-D2-2-after-back.png`.
- Cause: `src/screens/Live.tsx:71-73` (unmount only stops the engine); saving happens only in `end()` at `:111-122`;
  `src/native.ts:9-13` sends the hardware Back to `history.back()`.

### F5-09 · Medium — Phone Back on step 2 or 3 of "Your identity" loses every choice
- Steps: onboarding, identity screen: pick a name and avatar → Continue → gender, 18+ → Continue → pick interests.
  Press the phone's Back button.
- Expected: one step back inside the screen (what the arrow at the top does, choices kept — verified).
- Actual: the whole screen is left for "Daily rhythm". Continue opens the identity screen at step 1 with nothing
  picked: name, avatar, gender, 18+ and interests are gone (store: all empty).
- Evidence: `logs/flow-back.log` (B1), `flow-back-B1-1-identity-step3-filled.png`, `flow-back-B1-3-identity-again.png`.
- Cause: `src/screens/Identity.tsx:36-44` (the step and all choices are component state, the three steps are one
  history entry), `:93` (only the header arrow knows about steps); `src/native.ts:9-13`.

### F5-10 · Medium — No time limit on any request: sign-in sticks on "Sending" with a dead keypad
- Steps: `hang` (the server accepts the connection and never answers). Enter a number → Send code.
- Expected: give up after 10–15 s with the usual message and a retry.
- Actual: after 20 s still "Sending", all 11 keypad keys disabled, no cancel (it stays so until the network stack
  gives up; 90 s in the test). Same mode elsewhere after 20 s: "Save and finish" shows "Saving" and the Back arrow
  does nothing; Plan, Leaderboard and Voices are skeletons only; Privacy's blocked list is a skeleton.
- Evidence: `logs/flow-state-H1.log`, `flow-hang-H1-1-login-20s.png`, `flow-hang-H1-2-identity-saving-20s.png`,
  `flow-hang-H1-3-plan-20s.png`.
- Cause: `src/lib/api.ts:9-23` (`fetch` without `AbortController` / timeout); `src/screens/Login.tsx:35`, `:216`
  (keypad disabled while busy); `src/screens/Identity.tsx:93` (`if (saving) return`).

### F5-11 · Medium — One unexpected server answer blanks whole tabs (no error boundary, server JSON is not checked)
- Steps: `weird` (v4 endpoints answer 200 `{}`; a proxy, a captive Wi-Fi page that returns JSON or a half-updated
  server could do this — the old production server as described answers 404, which is handled). Open the app signed in.
- Expected: treated like any failed call.
- Actual: Home shows "XP NaN", Profile "Level NaN"; the locally stored username is wiped (Profile: "No community name
  yet"); **Call, Games, Privacy, Leaderboard and Rewards are a black screen with no bottom nav** (uncaught
  `Cannot read properties of undefined (reading 'allowCalls')`, `'showLevel'`, `'onLeaderboard'`,
  `Cannot convert undefined or null to object`). Only killing the app gets out; it recovers once the server
  answers properly again.
- Evidence: `logs/flow-state-W1.log`, `flow-state-W1-1-launch.png`, `flow-state-W1-community.png`.
- Cause: no error boundary anywhere (`src/main.tsx:24-30`, `src/App.tsx:118-171`); `src/lib/api.ts:57-64` writes
  whatever arrives into the store (`privacy: me.privacy`, `progress: p`, `xp: p.xp`); readers:
  `src/screens/CallLobby.tsx:29`, `src/screens/Privacy.tsx:75`, `src/screens/Leaderboard.tsx:58`,
  `src/screens/Games.tsx:57`, `src/screens/Rewards.tsx:53`.
- Same weakness with a made-up old store (**hypothetical shapes, not known to exist on any phone**): `sessions: null`
  blanks the whole app at launch; `dna` without `skills` blanks Progress (`src/screens/Progress.tsx:39`) and every
  screen opened after it (`logs/flow-state-V.log`, section V2).

### F5-12 · Medium — A level that was never measured is shown and shared as "B1"
- Steps: `real` (no AI key, so the level check ends with "Level check is not available right now … we will not guess
  it"). Continue, finish onboarding. Open Progress, Privacy, the Call tab.
- Expected: no level, or "not measured yet".
- Actual: Progress "Your level **B1** / B2 next"; Privacy "What others can see … Level B1"; the Call lobby has B1
  preselected; the identity save sent `level: "B1"` and the server profile says `"level":"B1"`, which call partners
  see.
- Evidence: `logs/flow-real-360.log` (N1: "not available right now" → "server me … level B1"),
  `flow-design-D5-2-progress.png`, `logs/flow-design-D3D5.log`.
- Cause: `src/screens/Progress.tsx:130`, `src/screens/Privacy.tsx:22`, `src/screens/CallLobby.tsx:46`,
  `src/screens/Identity.tsx:73`, `src/lib/sync.ts:26`, `src/lib/store.ts:164` (all `dna?.level || 'B1'`).

### F5-13 · Low — After sign-out the Back button seems dead on the sign-in screen
- Steps: use five or six tabs, Profile → Sign out. Press Back repeatedly.
- Actual: nothing visible happens: each press uses up one old history entry, which redirects to `/login` again. In
  the test (history length 9) the sign-in screen came back 6 times, the 7th press showed `/welcome`, the 8th left.
- Evidence: `logs/flow-back.log` (B3), `logs/flow-real-360.log` (N3: four Backs, still `/login`).
- Cause: `src/screens/Profile.tsx:59` (`navigate('/login', { replace: true })` keeps the old entries);
  `src/App.tsx:97-102`; `src/native.ts:6-12` (`/login` is not a root screen). Only the browser history was exercised;
  on Android the same path runs through `history.back()` (read in code).

### F5-14 · Low — Companion picker: thumbnail row does not fit at 360 px or 412 px
- Steps: onboarding → "Your companion" (`/companion`), scroll down.
- Actual: the row of 13 thumbnails is 448 px wide (474 at 412), centred and cut on both sides: at 360 the selected
  companion's own thumbnail (Kai) and Ada are off screen on the left, three more on the right. A thumbnail's tap
  area is 38 px wide (drawn 31 px when not selected); the screen can be dragged sideways (`scrollWidth 448 > 360`).
  Every companion is still reachable by swiping the cards.
- Evidence: `flow-design-360-companion-bottom.png`, `logs/flow-design-D1.log`.
- Cause: `src/screens/CompanionSelect.tsx:98-101` (13 × `w-[52px]` squeezed into a non-wrapping flex row).

### F5-15 · Low — The Android app gives browser instructions for a blocked microphone
- Actual: "Tap the lock icon in your browser's address bar, set Microphone to Allow, then try again." and "Mic is off.
  Allow it in your browser settings, then tap again." The APK has no address bar. (The Call tab already has the
  phone wording.)
- Evidence: `flow-prod-P3-1-permission-denied.png`, `flow-prod-P3-6-account-mic-refused.png`.
- Cause: `src/screens/Permission.tsx:69`, `src/screens/Account.tsx:51`.

### F5-16 · Low — Text smaller than 12 px
- Actual: 11 px: the five bottom-nav labels, "of 10 min" on Home, "4 / 6 / 9 XP each" on every quiz start screen,
  "5 / 10 / 20 min" on the goal screen.
- Evidence: `logs/flow-design-D1.log` (lines `TINY 11px`).
- Cause: `src/components/ui.tsx:220`, `:137`; `src/screens/Home.tsx:126`.

### F5-17 · Low — Cut and overlapping text at 360 px
- Actual: Profile header cuts the learner's own 13-letter username to "FlowCalm…" (16 letters are allowed). Skill map:
  the legend "Mastered · Growing · Locked" is overlapped by map labels and the bottom card reads "Present sim… /
  Grammar · 2 cha…". Plan: "Weekly speaking assessment" is cut; Home: "Role-plays, voice games, stories and tutors"
  is cut (also at 412).
- Evidence: `flow-design-360-profile.png`, `flow-design-360-galaxy.png`, `logs/flow-design-D1.log` (lines `CUT`).
- Cause: `src/screens/Profile.tsx:103` (`truncate` next to the fixed "Free" pill); `src/screens/Galaxy.tsx` (legend
  drawn over the canvas, card title `truncate`).

### F5-18 · Low — The onboarding step bar says "Step 4 of 4 · 100%" with three screens still to come
- Actual: steps 1–3 are language, goal, microphone; the level check, DNA, name and companion screens have no bar;
  "Daily rhythm" says "Step 4 of 4 · 100%"; then the three identity steps follow with their own dots.
- Evidence: `flow-real360-N1-12-rhythm.png`. Cause: `src/screens/Rhythm.tsx:37`.

### F5-19 · Low — Closing the app in the middle of onboarding starts it again from the first screen
- Steps: sign in, go as far as "Daily rhythm", close the app, open it again.
- Actual: Welcome → Begin → "Step 1 of 4 · Your language". The earlier answers are still stored, but all screens have
  to be walked again (including the level check intro).
- Evidence: `logs/flow-state-V.log` (V3), `flow-state-V3-2-after-begin.png`.
- Cause: `src/screens/Splash.tsx:14`, `src/screens/Welcome.tsx:45` (only `/home` or `/language` are known targets).

### F5-20 · Low — More than one primary-styled button on a screen
- Actual: "Save your progress": the gradient microphone button and "Continue"; companion profile (`/companion/kai`):
  "Play voice sample" and "Call Kai"; Word practice: "Say the word" and "Got it".
- Evidence: `logs/flow-design-D1.log` (lines `"primary":[…]`), `flow-design-360-account.png`.
- Cause: `src/screens/Account.tsx:65`, `src/screens/CompanionProfile.tsx:79`, `src/screens/Vocab.tsx:156` (`grad-btn`
  on a second control).

## Seen, not filed

- Opening `/identity` by a page reload (not through the app) shows gender, 18+ and interests empty for an account that
  has them, because the screen copies the store before `/api/me` has answered; saving would overwrite them. Not
  reachable by taps in the APK (a relaunch starts at `/`). `src/screens/Identity.tsx:42-44`.
- A persisted store whose `version` is not 0 is discarded by zustand ("couldn't be migrated since no migrate function
  was provided"): the learner is signed out and local data is ignored. The current build writes version 0, so this
  only matters if a later build adds a version without a `migrate`. `src/lib/store.ts:147`.
- After onboarding, browser Back from Home walks back into the onboarding screens (`/rhythm`, `/companion`,
  `/account`). On Android Back at `/home` leaves the app instead (`src/native.ts:6`), so learners do not see this.

## Not tested, and why

- **The real production server and the real APK.** Nothing was sent to `bolo.bsoft.ltd`; the old API is simulated
  from the description (404 HTML, no socket). If the real 404 comes without CORS headers the WebView reports a network
  error instead of a 404; the app treats both the same way (checked: `offline` and `prod` behave alike), but it was
  not observed on a device. The built bundle in `dist/` was not run; the dev server serves the same source in
  development mode (React StrictMode on).
- **Android itself**: hardware Back, the permission dialog, "Don't ask again", app kill and relaunch, WebView
  storage. Back was exercised as browser history Back, which is what `src/native.ts` calls.
- **AI quality, speech recognition, tutor voice**: no keys on this PC. In `prod` those endpoints were stand-ins
  (see above), so "the tutor works on the old server" means the app's flow works when they answer.
- **A real match or call**, the game engines, leaderboard contents: the other QA engineer's scope.
- **Daily XP cap / 30-minute session vs the recap number** (F5-02, last line): read in code only.
- Light theme, landscape, screen readers, sizes other than 360×740 and 412×880.

## State left behind

- Dev stack untouched and running. Every browser the scripts started was closed; the call queue is empty.
- New accounts on the dev data: 9000042200 (name only), 9000042201 `FlowCalmOtter` (plan week 1, 4 days marked done,
  privacy as default), 9000042202 and 9000042204 (signed in only), 9000042203 `MerryRiver98` (11 XP, one talk),
  9000042205 (1200 XP / 6-day streak imported, no username, so not on the leaderboard), 9000042206 `SunnyLion24`.
  `FlowCalmOtter` sat in the real call queue for about 12 s once (hang test, English / A2) and was not matched.
- Tokens are cached in the OS temp folder (`bolo-qa-v5-flow-accounts.json`), next to a generated `bolo-qa-v5-voice.wav`.

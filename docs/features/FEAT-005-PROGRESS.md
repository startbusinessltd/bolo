# Progress report: FEAT-005 Notifications / first release (local daily reminders)

**Status:** partly done (code and logic tests done; needs the phone steps below)   **Date:** 2026-12-03   **Written by:** AI agent

## The brief in 8 lines
1. Learners already pick up to three call times (morning, lunch, night), but nothing ever rings. That is defect D4.
2. This release makes the phone itself show a gentle "Kai is ready to talk" notification at those times, every day.
3. It is local only: the phone's own alarm clock does it. No server, no push token, nothing leaves the phone.
4. Android 13+ asks permission first. We explain why on our own screen, and ask only after a tap, never at app start.
5. Tapping the notification opens the "Kai is calling" screen.
6. If the learner says no, we show one calm note and never nag. Their choice stays saved.
7. The existing "Smart reminders" switch now really turns reminders on and off.
8. Out of this release: the evening streak reminder, push messages from a server, a Profile "ask again" button.

## The contract (what a reminder is)
| Field | Meaning |
|---|---|
| `id` | 5101 morning, 5102 lunch, 5103 night. A one-off "call me in 15 minutes" snooze uses 5110. Same id replaces the old alarm. |
| `slot` | `morning`, `lunch` or `night` (the slot ids already in the store) |
| `time` / `hour` / `minute` | The slot's `HH:MM` on the **phone's own clock** (follows travel and time-zone changes) |
| `title`, `body` | From `NOTIFY_TEXT` (one object at the top of `notify.ts`): "{name} is ready to talk" / "Your {slot} chat is waiting. Two minutes is enough." Name is the real companion. No digits, no emoji, no personal data (lock screens show it). |
| `route` | `/call?slot=morning` (the incoming-call screen). Only `/call` can ever be opened from a notification. |

Rules:
- One repeating daily notification per slot that is ON, at most 3. A slot that is OFF has none.
- Reminders exist only when the learner is signed in AND the "Smart reminders" switch is on AND the slot is on.
- Changing a time, a switch, the companion, sign-in or sign-out replaces the old alarms. Sign-out cancels all.
- Nothing is scheduled without the phone's permission. Scheduling never asks by itself (the plugin would, since its version 8.3, so we check first).
- Only our own ids are ever cancelled.
- On the web every function does nothing and says nothing.

## What you can now do
A learner who sets a call time gets a real daily notification on Android. Tapping it opens Kai's incoming-call screen. The "15 min" button on that screen now really rings again in 15 minutes (before, it did nothing).

## What the learner sees and taps
- **Onboarding step 8 (Rhythm):** under the three call rows, one line: "Bolo will ask once to show notifications, so Kai can call at the times you choose. Reminders stay on your phone." Turning a call on (or Continue) shows the phone's own permission box once. If they refuse: "Reminders are off in your phone settings. Your choice is saved here." Nothing blocks the next step.
- **Profile, "Smart reminders":** really switches reminders on and off. If notifications are blocked, the row's small text becomes the same honest note.
- **Notification:** "Kai is ready to talk / Your morning chat is waiting. Two minutes is enough."
- **Web:** the same screens, no reminder claims and no notes.

## What is automatic
After a restart of the phone the plugin puts the alarms back. When the app starts, it re-sets the alarms once (after the first screen is drawn). While the app is open, any change to times, the switch, the companion or sign-in updates the alarms within half a second (this also covers slots coming back from the cloud on a new phone).

## What changed
| Area | In plain words | Files |
|---|---|---|
| Reminder engine (new) | Builds the list, asks permission, sets and cancels alarms, handles the tap, snooze. Safe on web. | `app/src/lib/notify.ts` |
| Rhythm | Reason line, permission on tap, denied note, saves and sets alarms on Continue. "Smart timing / Learns when you are free" renamed "Reminders / Notify me at these times" because nothing learns anything. | `app/src/screens/Rhythm.tsx` |
| Profile | The Smart reminders row only | `app/src/screens/Profile.tsx` |
| Incoming call | Can be named for the slot from the notification; "15 min" really snoozes | `app/src/screens/IncomingCall.tsx` |
| Plugin | `@capacitor/local-notifications` 8.3.1 (matches Capacitor 8.6.2) | `app/package.json`, `package-lock.json` |
| Android permissions | See below | `app/android/app/src/main/AndroidManifest.xml` |
| Test | Browser logic test | `app/qa/v6-notify.mjs` |

## Android permissions (each justified)
- `POST_NOTIFICATIONS`: Android 13 and newer will not show any notification without it (the learner is asked).
- `RECEIVE_BOOT_COMPLETED`: so alarms come back after the phone restarts (the plugin's own receiver listens for it).
- NOT added: exact-alarm permissions. The plugin adds `SCHEDULE_EXACT_ALARM` by itself, so the manifest carries a `tools:node="remove"` line to take it out of the final app. No SMS permission anywhere.
- Trade-off: inexact alarms may arrive a few minutes late (battery saver: up to about ten). Fine for "your chat is waiting".

## Tests
| Command | Passed | Failed |
|---|---|---|
| `node qa/v6-notify.mjs` (headless Edge, fake Android notification bridge, own servers on 8851/8852; run twice) | 65 | 0 |
| `npx tsc --noEmit` | no errors in my files (it lists errors in the Hindi UI work of another agent: `i18n.ts`, `locales`) | - |
| `gradlew.bat assembleDebug` (before the plugin is synced) | build successful | - |

The test checks: one notification per ON slot at the right hour and minute; new time replaces the old; OFF cancels; switch off cancels all and on restores; sign-out cancels; companion change updates the name; the permission box is never asked at start-up or when just viewing a screen, only inside a tap, only once; the "no" path (note shown, choice saved, nothing scheduled, no second ask); web does nothing; a tap opens `/call` with the app open and freshly started, waits for the splash, ignores a signed-out user, does not interrupt a live talk, and refuses any other route; no page errors. Time maths is checked at midnight, month and year end, exactly-at-the-time, a time-zone change (Kolkata versus Los Angeles), daylight saving in New York (spring forward, fall back), and 365 days in Kolkata.

## What I could NOT check
- Everything on a **real phone**: the permission box on Android 13+, that the notification shows with the app closed and the phone locked, the tap opening the app, delivery after a **reboot**, **Doze and battery saver** delay, and **phone makers that kill background apps** (Xiaomi, Oppo, Vivo, Realme, OnePlus, Samsung "sleeping apps"). Expect some of these learners to need a "keep Bolo awake" setting; we should measure it, not guess.
- The Android compile with the new plugin and the merged manifest (the plugin is not linked until `cap sync`). Before the plugin, the debug build succeeds with my manifest change.
- The notification's small icon: with no icon set, Android uses a generic round "i" icon. A proper white Bolo icon (drawable) should be added.

## Problems found
| Problem | Cause | Fixed? |
|---|---|---|
| The "Smart timing: Learns when you are free" claim was false | Nothing learns timing | Reworded in Rhythm; Profile text now "A nudge at the times you chose" |
| The incoming-call "15 min" button did nothing | It only went home | Now sets a real one-off reminder |
| The plugin adds `SCHEDULE_EXACT_ALARM` on its own | Plugin manifest merges into ours | Removed with `tools:node="remove"` |
| Plugin 8.3+ asks permission by itself when scheduling | New behaviour of the plugin | We check first and only schedule when allowed |

## Needs your decision
1. **Default on or off?** Today new accounts start with morning and lunch ON and the switch ON, but nothing is scheduled until the learner agrees in the phone's box. Recommendation: keep it.
2. **Wording.** "Kai is ready to talk / Your morning chat is waiting. Two minutes is enough." Recommendation: keep (warm, no guilt, no fake urgency).
3. **Which slots.** Morning, lunch, night as now. Recommendation: keep.
4. **Switch label.** The same setting is "Reminders" in onboarding and "Smart reminders" in Profile. Recommendation: rename the Profile row to "Reminders" later when the Hindi strings are done.

## Privacy sentence proposed for the Privacy screen (I did not edit it)
"Reminders are set on your phone only: Bolo sends nothing to any server for them, and you can switch them off in Profile or in your phone settings."

## For the main assistant (not allowed for me to edit)
- **One line in `App.tsx`** (inside `App()`, next to `useServerSync()`): `useEffect(() => { startReminders(); }, []);` with `import { startReminders } from '@/lib/notify';`. It reschedules once, listens for taps and keeps alarms in step with the store. Safe on web, never throws.
- **`cap sync` is needed** after my `npm install`: `npx cap sync android` (links the plugin), then `gradlew.bat assembleDebug` and check the merged manifest (`app/build/intermediates/merged_manifests/debug/.../AndroidManifest.xml`): `POST_NOTIFICATIONS` and `RECEIVE_BOOT_COMPLETED` present, `SCHEDULE_EXACT_ALARM` absent, no SMS.
- Optional: set `plugins.LocalNotifications.smallIcon` in `capacitor.config.ts` and add the drawable.
- FEAT-004: translate `NOTIFY_TEXT` (top of `notify.ts`) and the Rhythm title/sub strings.

## How to turn it off
Learner: the "Smart reminders" switch in Profile, or a slot's switch in Rhythm, or phone Settings. Developer: remove the `startReminders()` line in `App.tsx` (no alarms are set; already-set ones stay until the learner switches off or reinstalls, so also call `cancelAllReminders()` once).

## Next
M3 (a "turn on in settings" button), M4 (evening streak reminder, cancelled after a talk), then push (needs Firebase and a server job).

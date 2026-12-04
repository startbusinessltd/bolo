# FEAT-005: Notifications: daily "Kai is calling" reminders, streak reminders

| | |
|---|---|
| **ID** | FEAT-005 |
| **Status** | In progress — local reminders built; v2 smart reminders planned (section 14); push (M5) later (2026-12-04) |
| **Effort** | M (about 5-7 working days: local notifications 3 days, push 3-4 days) |
| **Priority** | Do soon. The verification report calls the missing reminders the main retention gap (defect D4, major). Start with local notifications: no server needed. |

## 1. In one minute
- The user already picks up to three daily call times in the app, but nothing ever reminds them.
- We will make the phone ring a gentle notification at those times: "Kai is calling".
- Users care: a friendly nudge at their own chosen time; streaks survive.
- The business cares: reminders are the cheapest way to bring people back; day-7 retention depends on it.

## 2. The problem today
- No notification code exists: no `Notification`, no service worker, no `POST_NOTIFICATIONS` permission in `android/app/src/main/AndroidManifest.xml` (verified: it only has INTERNET, RECORD_AUDIO, MODIFY_AUDIO_SETTINGS, VIBRATE).
- `@capacitor/local-notifications` and any push plugin are **not** in `package.json`.
- `src/screens/Rhythm.tsx` lets users set 3 slots (morning 07:00/08:00/09:00, lunch 12:30/13:00/14:00, night 21:00/21:30/22:00) saved in `store.slots` (`{id, on, time}`) and in the cloud document (`slots`, max 3, in `server/userdata.js`).
- The Profile "Smart reminders" switch (`settings.smartReminders`) is not connected to anything (README says so).
- `src/screens/IncomingCall.tsx` (route `/call`) is a "preview a call" screen: it looks like an incoming call but nothing opens it.
- `src/native.ts` only handles the back button.
- Users who set a time are silently let down (D4).

## 3. What the user will see
Before: set a time, nothing happens.
After:
1. After the Rhythm step, Android asks "Allow Bolo to send notifications?" (Android 13 and above asks; explain why first on our own screen).
2. At 08:00 the phone shows "Kai is calling" with a "Talk now" tap.
3. Tapping opens `/call` (the incoming-call screen), then the talk starts.
4. At 20:00 if no talk today and a streak above 0: "Your 6-day streak is safe if you talk for 2 minutes."
5. Profile switch "Smart reminders" really turns them on and off.

```
[Bolo]  Kai is calling
        Morning warm-up - 2 min        [Talk now]
```

## 4. How it works (explained simply)
**Analogy:** setting an alarm clock on your own phone. The app tells Android "ring at 08:00 every day" and Android does it, even when the app is closed. Push is a postman who can wake the phone from outside; we only need him for things the phone cannot know (like a friend's message).

**Technical shape**
- Phase 1, local: add `@capacitor/local-notifications`; a module `src/lib/reminders.ts` (new) reads `store.slots`, `store.settings.smartReminders` and the streak, and (re)schedules repeating daily notifications. It runs at app start, after Rhythm, and when settings change.
- Add `POST_NOTIFICATIONS` (Android 13+) and, if exact times are needed, `SCHEDULE_EXACT_ALARM` handling to the manifest (a Play policy question; inexact is fine for a reminder).
- Notification tap handler routes to `/call` (React Router path already exists).
- Streak reminder: scheduled for the evening of every day; cancelled when a talk is saved that day (`addSession` in `store.ts`).
- Phase 2, push: Firebase Cloud Messaging (FCM) token saved on the server per user (`POST /api/me/push`, new); server scheduler sends "streak at risk" for users who did not talk. Needs a Firebase project, `google-services.json`, and a server job.

| Item | Detail |
|---|---|
| New app files | `src/lib/reminders.ts`, maybe a pre-permission screen in `Rhythm.tsx` |
| New route (phase 2) | `POST /api/me/push` `{ token, platform }`, limit 10 per hour, stored per user (needs FEAT-002 to be tidy) |
| Fields | `slots[].time` ("HH:MM"), `smartReminders` boolean (already stored) |
| Limits | at most 3 slot reminders + 1 streak reminder per day; quiet hours 22:00-07:00 for the streak one |
| Language | text from the string table of FEAT-004 |

## 5. Decisions the OWNER must make
1. **Local only first, or local plus push?** Recommended: local first (free, no server, works offline), push when you want win-back messages. Push needs a Firebase account (free tier exists; check current terms).
2. **How pushy?** Recommended: slot reminders only if the user chose them; one streak reminder a day; never more than 2 notifications a day. More means uninstalls.
3. **Notification wording and tone** (friendly "Kai is calling" versus plain "Time to practise"). Recommended: friendly, no guilt.
4. **Show a full-screen call-style screen** when the phone is locked? Needs extra permission and Play review; recommended: no, normal notification only.
5. **Smart timing** (learn the best time from habits): later, after events (FEAT-003).

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | Add the plugin and permission; schedule the 3 slots as daily repeating notifications | On a real phone a test slot rings 2 minutes from now | `package.json`, `AndroidManifest.xml`, new `src/lib/reminders.ts` | No |
| M2 | Tap opens `/call`; reschedule on settings change and after sign-in on a new phone (slots come back from the cloud) | Changing a time moves the alarm; sign-out cancels all | `src/lib/reminders.ts`, `src/App.tsx`, `src/lib/sync.ts`, `src/screens/Profile.tsx` | **Yes: first release** |
| M3 | Pre-permission screen with a clear reason and a "not now" path | Denying keeps the app working; asking again is possible from Profile | `src/screens/Rhythm.tsx`, `Permission.tsx` pattern | No |
| M4 | Streak reminder (evening) cancelled after a talk | No reminder arrives on days the user already talked | `src/lib/reminders.ts`, `store.ts` | No |
| M5 | Push: FCM token route, server sender, "streak at risk" job | A test push arrives with the app closed | `server/` new `push.js`, `server/index.js`, `.env.example` | No |
| M6 | Admin switch to pause all pushes and a daily send cap | One setting stops sending | `push.js`, `adminui.js` | No |

## 7. The first small step (one week)
- M1 and M2 with a debug button "ring in 1 minute" to test on a real phone. No server work.

## 8. Test plan
- Needs a **real Android phone**: Android 13+ permission, app closed, phone locked, battery saver, Doze, reboot (alarms are cleared on reboot unless handled), time zone change.
- Automated: unit test that the scheduler produces the right list for given `slots` (pure function).
- Cannot be verified here: delivery on real devices, vendor battery killers (some phone makers stop background apps).

## 9. Risks and how to undo
- Too many notifications cause uninstalls: caps above, and a user switch in Profile.
- Wrong time zone: use the phone's local time (slots are local clock times).
- Notifications blocked by the user: show a calm note in Profile with a button to open settings.
- Kill switch: a remote config flag `reminders_off` read at app start (needs a small config route; until then, an app update).
- Rollback: Profile switch off cancels all scheduled items.

## 10. Production checklist
- Security: the notification text must not contain personal data (lock screens show it).
- Privacy/DPDP: push tokens are personal data; delete on account deletion (`account.js`); minors and marketing messages (see FEAT-007): reminders about the user's own plan are service messages, promotions are not.
- Cost: local is free; push provider free tier (verify).
- Performance: scheduling is tiny; reschedule only when something changed.
- Accessibility: notification text clear and short; works with TalkBack.
- Failure paths: permission denied, plugin missing (web build): do nothing, no error shown.
- Play listing: remove the "no reminders" caveat only after this ships (report says do not promise reminders).

## 11. How we will know it worked
- Metric: share of notified users who open a talk within 30 minutes; D7 retention of users with reminders on versus off.
- Admin panel: D1/D7 retention exists today (Overview, Retention tab); reminder opens are **not available yet** (needs FEAT-003 events `reminder_shown`, `reminder_opened`).

## 12. Dependencies
- Needs first: none for local. Text follows FEAT-004. Push works best after FEAT-002 (token storage) and FEAT-020 (monitoring).

## 13. Open questions
- Does the Capacitor 8 local-notifications plugin need extra Gradle setup? (not verified here.)
- Should the Rhythm "smart timing" claim be reworded until it is real?

## 14. v2 plan: smart reminders (owner request 2026-12-04, "like Duolingo as a reference")

We take the proven mechanics but keep Bolo's own tone: Kai is kind and never guilt-trips, and there are no mascot memes. Everything is **local** (no push server yet). Push (M5) stays a later step, because it needs a Firebase project from the owner.

**What the learner gets**

1. **Daily reminder at their time.** This exists today. When no slot is chosen, the time is learned from their last 14 days (the median hour of practice).
2. **Streak at risk, 20:00.** It goes out only if they have not practised today and their streak is above 0, for example: "Your 6-day streak is safe with 2 minutes. Kai is ready." It is cancelled as soon as they practise.
3. **Re-engagement ladder.** If they stop, reminders come 1, 2, 3, 5, 7 and 14 days after the last practice, **then they stop completely** (no spam). Any practice resets the ladder. The messages get gentler, ending with: "Whenever you're ready, Kai is here."
4. **Personal, varied messages.**
   - About 12 messages per kind, in English and Hindi, never the same message twice in a row.
   - They are filled with the tutor's name, the streak, and the next beginner lesson ("Chai and food, lesson 2 is ready").
   - They contain no personal data, because lock screens show them.
5. **Streak freeze.**
   - The learner earns 1 freeze for every 7-day streak and can hold at most 2.
   - A freeze is used automatically on one missed day.
   - The next app open shows "Your streak was saved by a freeze".
   - Kept on the server side in `progress.js` (the streak's source of truth), with the phone showing it.
6. **Celebrations.** Streak milestones (3, 7, 14, 30, 50, 100) are celebrated in the app, which exists today, and the next day's reminder mentions them.

**Limits**

- **Per day:** at most 2 notifications.
- **Quiet hours:** 22:00-07:00.
- **Minors (FEAT-007 band 13-17):** nothing after 20:30, and no streak-pressure wording.

**Settings in Profile**

- Reminders on/off.
- Streak reminder on/off.
- Time.
- Ask for permission again if it was denied.

**Measuring**

- Events: `reminder_scheduled` (counts only), and `reminder_opened` with its kind.
- The analytics opt-out applies.

**Files (sequenced after FEAT-021 M4 frees `store.ts`):**

- `src/lib/notify.ts` and the new `src/lib/reminderText.ts`
- `server/progress.js` (freeze)
- `src/lib/store.ts` (freeze display)
- `src/screens/Profile.tsx` (after FEAT-007 M6)
- `src/locales/*`
- `qa/v7-reminders.mjs` (a pure scheduling test with a fake clock: ladder, cancel-on-practice, quiet hours, minors, max 2/day, freeze)

**Cannot be verified here**

- Delivery on Xiaomi, Vivo and Oppo phones, which kill background alarms (we will document a "battery: no restrictions" tip).
- Real open rates.

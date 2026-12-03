# FEAT-016: Widgets and lock-screen streak

| | |
|---|---|
| **ID** | FEAT-016 |
| **Status** | Not started |
| **Effort** | M (about 6-10 working days for an Android home-screen widget; lock-screen on Android is limited, see below) |
| **Priority** | Later, after notifications (FEAT-005). A widget is a quiet daily reminder that lives on the phone's home screen. |

## 1. In one minute
- A small tile on the phone's home screen shows "Day 6 streak" and a button "Talk to Kai".
- Users care: one tap to start, and a visible streak to protect.
- The business cares: a visible icon reminds people without a notification, which is less annoying and costs nothing per message.

## 2. The problem today
- No widget code exists. `android/app/src/main/java/ltd/bsoft/bolo/` has only `MainActivity.java` and `BoloAutofillPlugin.java` (verified). The manifest has no `AppWidgetProvider` receiver.
- The app is a web app in a Capacitor WebView (Capacitor 8). Widgets must be native Android code (Java or Kotlin); the web layer cannot draw them.
- Streak data lives in two places: the phone store (`streak`, `lastActiveDay`, `minutesToday`, `todayKey` in `src/lib/store.ts`) and the server (`progress.json`, `r.streak`, `r.lastDay`, India days). The server is the source of truth (`Progress.streak` is "last progress received from the server").
- Days are Indian calendar days on the server (`IST` offset in `progress.js`); the phone uses local days (`dayKey()` in `store.ts`). They can differ for a user outside India (an edge case).
- Reminders and notifications do not exist yet (D4, FEAT-005).
- The report also lists "lock-screen streak": Android has no general third-party lock-screen widgets on current versions (general knowledge; some phone makers allow it). iOS is not a target now (the repo has an Android project only).

## 3. What the user will see
Before: nothing on the home screen.
After:
1. Long-press the home screen, add "Bolo". Sizes: small (2x1) and medium (4x2).
2. Small: flame, "6 days", ring for today's goal.
3. Medium: the same plus today's minutes and a "Talk to Kai" button that opens the app straight into a talk.
4. At midnight the widget shows "Keep your streak: talk today" if no talk yet.

```
+-----------------------+
| 6-day streak   (ring) |
| 4 / 10 min today      |
| [ Talk to Kai ]       |
+-----------------------+
```

## 4. How it works (explained simply)
**Analogy:** a small noticeboard outside your door. The app writes today's numbers on a card whenever they change; the noticeboard only reads the card and has a doorbell button.

**Technical shape**
- Native piece: an Android `AppWidgetProvider` (new Java files in `android/app/src/main/java/ltd/bsoft/bolo/`), layout XML in `res/layout`, widget info in `res/xml`, a receiver entry in `AndroidManifest.xml`.
- Data bridge: a small Capacitor plugin (like `BoloAutofillPlugin`) with `updateWidget({ streak, minutesToday, goal, doneToday, lastActive })` that writes to Android `SharedPreferences`, then asks the widget to redraw. The app calls it after every saved session and at app start, using the same numbers the Home screen shows.
- The button opens `MainActivity` with an intent extra; the app routes it to `/live` (or `/call`).
- No server work and no new network calls: the widget never fetches by itself in version 1 (so no battery or privacy cost). It can be stale until the app opens; show "Open Bolo to refresh" when older than 24 h.
- Later: refresh by a daily alarm (WorkManager, general knowledge) that reads a cached value only.

| Item | Detail |
|---|---|
| New app files | `src/lib/widget.ts` (calls the plugin), `android/.../BoloWidgetPlugin.java`, `BoloWidgetProvider.java`, layouts |
| Fields shared | `streak`, `minutesToday`, `dailyGoal`, `doneToday`, `updatedAt` |
| Limits | widget refresh at most every 30 minutes by the system; our updates only on events |
| Play | no new permissions needed for a widget |

## 5. Decisions the OWNER must make
1. **Android only for now?** Recommended yes (the repo only has an Android project). iOS widgets need a separate native build and an Apple developer programme (not planned).
2. **Show the streak number publicly on the lock screen?** Android does not allow it broadly; recommended: home-screen widget only.
3. **What does the button do?** Recommended: open straight into a talk with the user's chosen companion.
4. **Design:** one size first (medium) or two. Recommended: medium first, small later.
5. **Is it worth the effort now?** Recommended: after notifications and the first retention numbers; if D7 is already good, widgets matter less.

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | Static widget with the Bolo look and a button that opens the app | Added on a real phone, tap opens Bolo | new Java files, `res/layout`, `res/xml`, `AndroidManifest.xml` | No |
| M2 | Plugin `updateWidget` and `src/lib/widget.ts` | Finishing a talk updates the number within seconds | `BoloWidgetPlugin.java`, `src/lib/widget.ts`, `src/lib/sync.ts` | **Yes: first release** |
| M3 | Deep link into `/live` and the correct companion | One tap starts Kai (mic permission handled) | `MainActivity.java`, `src/native.ts`, `src/App.tsx` | No |
| M4 | "Streak at risk" state after 18:00 and a missed-day state | Colours and text change as designed (with colour-independent cues) | layouts, `widget.ts` | No |
| M5 | Dark and light themes, small size | Both look right on two phones | `res/layout*`, `res/values-night` | No |
| M6 | Daily refresh by WorkManager from cached data; stale label | Widget never shows a wrong streak after 24 h without the app | Java | No |

## 7. The first small step (one week)
- M1 and M2: a minimal medium widget and the plugin call. Test on one real Android phone. (Needs the Android SDK and a device: this environment cannot build or run it.)

## 8. Test plan
- Needs real phones from at least two makers (widget behaviour differs), Android 10 and 14 at least.
- Check: add and remove the widget, rotate, dark mode, restart the phone, app signed out (the widget must clear on sign-out: call `updateWidget` with empty data in `clearAccount()` in `sync.ts`).
- Cannot be verified here: everything on a device.

## 9. Risks and how to undo
- Stale data shows a wrong streak: show "updated at", refresh on app open.
- Private data on a visible surface: only the streak and minutes, no name or number.
- Rollback: remove the receiver from the manifest in a release; the plugin call becomes a no-op on the web build.

## 10. Production checklist
- Security: the widget only reads local values; its intent opens a fixed activity; no exported data beyond the widget.
- Privacy/DPDP: nothing leaves the phone; clear on sign-out and account deletion.
- Cost: none.
- Performance: updates only on events; no background polling in v1.
- Accessibility: content descriptions on the button and numbers; contrast in both themes; not colour-only.
- Failure paths: plugin missing (web) -> no-op; no data yet -> "Start your streak".
- Play: screenshots of the widget in the store listing are optional.

## 11. How we will know it worked
- Metric: share of active Android users who add the widget (needs a one-time event `widget_added` from the plugin), and the D7 retention difference of widget users (careful: self-selected).
- Admin panel: **not available yet** (needs FEAT-003).

## 12. Dependencies
- Needs first: none technically; value is higher after FEAT-005 (reminder habit) and FEAT-003 (measure). `Progress` stays the source of truth.

## 13. Open questions
- Should the widget show the server streak (India days) or the local one? (Recommended: server value once synced; local when offline.)
- Is Kotlin preferred over Java for new native files? (the repo uses Java now.)

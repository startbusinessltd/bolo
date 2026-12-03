# FEAT-011: Instant first call, account later (guest first)

| | |
|---|---|
| **ID** | FEAT-011 |
| **Status** | Not started |
| **Effort** | M (about 6-9 working days) |
| **Priority** | High for growth, but only after the cost caps and age question are settled (FEAT-007, FEAT-003). A guest call costs money without an account to protect. |

## 1. In one minute
- Today a new user must type a phone number and wait for an SMS code before they hear Kai.
- We want: open the app, tap once, Kai says hello within seconds. Ask for the phone number after the first good moment.
- Users care: they feel the product before any form.
- The business cares: the plan said 60 seconds to the first call; today it is about 3.5-5 minutes, and sign-in before value is the biggest drop-off risk (report B2).

## 2. The problem today
- The order in `src/App.tsx`: Splash `/`, `/welcome`, `/login`, then `Authed` setup screens (`/language`, `/goal`, `/permission`, `/assessment`, `/dna`, `/companion`, `/rhythm`, `/identity`), then `Gate` screens. Login comes first (report A1: "different from the plan").
- Time to first call: about 3.5-5 min (about 2.5 if the level check is skipped); drop-off risks: SMS delay, mic prompt, 90 s check (report B2).
- Server: `AUTH_REQUIRED` defaults to true in production (`server/auth.js`); `requireAuth()` lets requests through when it is false. `usage.js` already counts unsigned requests by a hash of the IP (`keyOf`), and `daily()` limits apply. But `requireAuth(true)` is used for progress, userdata, account routes (`requireAuth(true)` in `progress.js`, `userdata.js`, `account.js`), so a guest cannot save progress.
- Accounts are keyed by **mobile number** everywhere (`users.json`, `progress.json`, `userdata.json`, `usage.json`). A guest has no number, so there is no key to merge into later. The store has a `guest: true` initial flag (`src/lib/store.ts`) but it is not an account.
- The AI cost of an unsigned user is capped only by the per-IP hash allowance and per-minute limits (`limit()` keys by IP when there is no user).
- Android only gets auto-fill for the SMS code through `BoloAutofillPlugin` (Google Phone Hint and SMS User Consent).

## 3. What the user will see
Before: Welcome, number, code, 8 setup screens, first call.
After:
1. Open the app, one screen: "Talk to Kai. 3 minutes, free." One tap (mic permission appears here).
2. Kai greets and talks. A quiet timer shows 3 minutes.
3. After the talk: a recap card and "Save your progress: add your number" (the normal SMS sign-in).
4. The other setup screens (goals, level check, companion, rhythm) become small optional cards on Home instead of a wall before the first call.

```
[ Talk to Kai - 3 min, no sign-up ]
...talk...
Great first talk! You learned 3 words.   [ Save my progress ]
```

## 4. How it works (explained simply)
**Analogy:** a shop lets you try the sample at the door before asking you to sign up for the loyalty card. When you sign up, your sample purchase goes on your card.

**Technical shape**
- New route `POST /api/guest/start` returns a short-lived **guest token** (signed like `sign()` in `auth.js`, claim `g: true`, no mobile, expires in 24 h). Rate limit per IP (for example 5 per hour; a guess to tune).
- Guest requests are allowed only on `/api/stt`, `/api/tts`, `/api/chat`, with a small separate daily allowance (new kind `guest` in `usage.js`: for example 20 chats, 20 stt, 60 tts per day; guesses, set by cost) and a total cap per day for all guests (a global switch).
- The guest's talk is kept on the phone only. On sign-up (`/api/auth/otp/verify`), the phone sends its local session to the usual progress import (`POST /api/progress/import` exists for the one-time import of device XP) so first XP is not lost.
- Moves the order in `App.tsx`: a new `/start` screen before `/login`; `Authed` setup screens become optional after sign-in.
- Abuse: global cap, per-IP cap, refuse VPN-heavy patterns? (no, too much); a daily spend alert (FEAT-003/020).

| Item | Detail |
|---|---|
| New route | `POST /api/guest/start` -> `{ token, expiresIn, minutes }` |
| Token | claim `g:true`, expires 24 h, accepted only by a `guestOk` guard |
| Limits | per-IP starts 5/hour; guest talk 3 minutes; global guest cap `GUEST_DAILY_MAX` (owner sets) |
| Merge | existing `/api/progress/import` and the cloud document pull/push in `src/lib/cloud.ts` |
| Phone | new `/start` screen, `store.guest` becomes real |

## 5. Decisions the OWNER must make
1. **How much free guest time?** Recommended 3 minutes (about 6-8 turns). Cost: AI + voice per guest minute; the plan estimate was Rs 1-3 per spoken minute (plan estimate, not verified); 1,000 guests x 3 min could be Rs 3,000-9,000 (a guess based on that estimate). Set a global daily cap.
2. **Is the age question needed before the guest talk?** Recommended yes, one soft step (FEAT-007).
3. **Do we keep setup screens before the first call?** Recommended no: keep only the language choice (one tap) and mic.
4. **Fraud:** accept some abuse (cap total spend) or add a device check (more work). Recommended: cap total spend first.
5. **Marketing metric:** is "first call within 60 seconds" the target? Recommended yes.

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | Server guest token, guard, guest allowance kinds, global cap, tests | A guest can chat and speak up to the limits and is refused after; no write to progress or userdata | `server/auth.js`, `server/usage.js`, `server/index.js` | No |
| M2 | `/start` screen and a 3-minute guest talk in `Live.tsx` (no save to account) | A new install talks to Kai in under 30 seconds without a number | `src/App.tsx`, new `src/screens/Start.tsx`, `src/screens/Live.tsx` | No |
| M3 | "Save my progress" sign-in after the talk; local session imported to the new account | XP and words from the guest talk appear after sign-in | `src/screens/Recap.tsx`, `src/lib/sync.ts`, `src/lib/cloud.ts`, `server/progress.js` import | **Yes: first release** |
| M4 | Setup screens become optional cards on Home; default values chosen | A signed-in user without setup sees a sensible Home | `src/screens/Home.tsx`, onboarding screens | No |
| M5 | Admin: guests per day, guest-to-account conversion, guest AI cost | Admin Product tab (FEAT-003) shows it | `server/admin.js`, `adminui.js` | No |
| M6 | Kill switch and spend alert | Setting `GUEST_DAILY_MAX=0` stops guests at once | `.env.example`, `usage.js` | No |

## 7. The first small step (one week)
- M1: guest token and guest allowances in the server with tests; no UI. Write the cost estimate with real provider prices.

## 8. Test plan
- Server: a guest cannot call progress, userdata, calls, account routes (all return 401 as today); caps return 429 `DAILY_LIMIT`; a stolen token expires in 24 h.
- Flow: new profile -> start -> talk -> save progress -> account has the XP (use the two-browser-context method from the report).
- Cannot be verified here: real conversion, real AI cost, abuse patterns. Needs real keys and real new users.

## 9. Risks and how to undo
- Cost drain by bots: global cap, per-IP cap, `GUEST_DAILY_MAX=0` kill switch, spend alert.
- Minors: age soft-step; guests have no calls and no community.
- Data without consent: say plainly "we do not save your voice"; privacy page update.
- Rollback: guests off sends users to `/login` as today.

## 10. Production checklist
- Security: guest tokens cannot be used on any route that writes personal data; no CORS widening.
- Privacy/DPDP: a guest has no identity stored except the IP hash in `usage.json`; keep that short-lived (today only today's counters are kept; in MySQL, delete guest rows of `usage_daily` older than 2 days).
- Cost: set caps from real prices; a daily alert.
- Performance: no change.
- Accessibility: one large button; works with screen readers; tap mode available.
- Failure paths: when guests are off or capped: "Sign in to talk" with the normal login, no dead end.

## 11. How we will know it worked
- Metrics: time to first Kai reply (target under 30 s), share of installs that reach a talk, guest-to-account conversion, D1 retention of guest-origin users.
- Admin panel: **not available yet** (needs FEAT-003 events and the Product tab).

## 12. Dependencies
- Needs first: FEAT-003 (cost and funnel), FEAT-007 (age policy). Helps from FEAT-002 (MySQL: a `users` row with an auto-number id and no phone number lets a guest become an account later without a key clash; `usage_daily.user_key` already allows an IP hash for guests). FEAT-001 makes the first call feel better.

## 13. Open questions
- Should Google one-tap sign-in replace SMS later (report notes it is missing)?
- Do guests need a TURN server? (No, guests only talk to the AI; TURN is only for human calls.)

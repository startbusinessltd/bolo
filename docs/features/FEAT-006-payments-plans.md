# FEAT-006: Payments and plans (Google Play Billing, server-side entitlement, or an explicit "free launch")

| | |
|---|---|
| **ID** | FEAT-006 |
| **Status** | In progress — Play build hides prices; billing M2-M6 not started (2026-12-04) |
| **Effort** | S for the "free launch" option (1-2 days); L for paid plans (about 10-15 working days plus Play review time) |
| **Priority** | The owner must decide the model first. A paid launch should come after events (FEAT-003) and a database (FEAT-002), so we can see what people use before charging. |

## 1. In one minute
- Today the app shows Free, Pro and Family plans with prices, but nobody can pay and nothing is limited.
- Either we launch free and remove the price labels, or we build real payments with Google Play and check the plan on the server.
- Users care: honest pricing, no surprise charges, easy refund and cancel.
- The business cares: a free app has no income; a half-built paid app damages trust (defect D3, D5).

## 2. The problem today
- `src/lib/data.ts` `PLANS`: Free (line "15 min a week of voice, 1 language, 2 companions"), Pro Rs 349/month or Rs 2,499/year, Family Rs 599/month or Rs 4,999/year ("4 seats, Kids mode, parent view"). The Bolo plan PDF priced Family at Rs 599 per month; the yearly Rs 4,999 vs the plan is a mismatch noted in the report.
- `src/screens/Membership.tsx`: choosing a plan only sets a local flag (`setStore({ plan })`); the page says "Payments are not live yet" and still lists Kids mode and exam practice, which do not exist (D3).
- PRO tags are labels only: `/scenario/salary` and `/companion/veer` open for a Free account; "Make Veer my main companion" works.
- The server enforces **only** daily AI caps per account (`usage.js`: chat 400, stt 400, tts 1200, other 150 a day, resets at midnight India time). It has no concept of a plan. (`plan` in `progress.js` is the weekly study plan, not a subscription: use another name such as `entitlement`.)
- `VITE_PLAY_BUILD=true` (`src/lib/config.ts`) already hides paid plans: the store sets `plan` to `'pro'` for everyone and `/membership` redirects to `/home` (verified in `App.tsx`). Google's rule: digital subscriptions in a Play app must use Play Billing.
- Free-launch costs: every free user can use up the daily AI caps.

## 3. What the user will see
**Option A, free launch (small):** no prices anywhere, no PRO tags, no Membership page; a line "Free while we grow".

**Option B, paid:**
1. A calm upgrade card appears when the weekly free minutes are used up: it lets the current talk finish first (plan promise), then offers Pro.
2. Tapping opens the Google Play purchase sheet (real price, tax shown by Play).
3. Back in Bolo: "Pro is on". Cancel, refund and restore live in the Play app; Bolo offers "Restore purchase".

```
You used your 15 free minutes this week.
[ See Pro ]     [ Continue tomorrow ]
```

## 4. How it works (explained simply)
**Analogy:** a cinema. Google Play is the ticket counter (takes the money, gives a ticket). Bolo's server is the usher who checks the ticket is real before letting you into the Pro screen. The phone alone cannot be trusted to say "I have a ticket".

**Technical shape (Option B)**
- App: a Capacitor Play Billing plugin (to be chosen and verified) buys a subscription product id (for example `pro_month`, `pro_year`).
- App sends the purchase token to `POST /api/billing/verify` (new). Server calls the Google Play Developer API (needs a service account) to confirm, then stores `entitlement` per user: `{ plan, status, expiresAt, source: 'play', orderId }`.
- Server also listens to Google "real-time developer notifications" (a push from Google when a subscription renews, expires or is refunded) at `POST /api/billing/rtdn`.
- Every costly route checks the entitlement: `daily()` in `usage.js` gets different limits per plan; Pro content routes check it; the phone only reads it from `GET /api/me`.
- Weekly free minutes: a counter per user per India week (like `weekStart` in `progress.js`).

| Item | Detail |
|---|---|
| Routes (new) | `POST /api/billing/verify` `{ productId, purchaseToken }`, `POST /api/billing/rtdn` (Google only), `GET /api/me` adds `entitlement` |
| Fields | `entitlement.plan` (free/pro/family), `status`, `expiresAt`, `orderId` |
| Limits | verify: 10 per hour per user; store purchase tokens, never card data |
| Secrets | Google service account JSON path in `.env` (new: `PLAY_SERVICE_ACCOUNT`) |
| India tax | see decision 3 |

## 5. Decisions the OWNER must make
1. **Free launch or paid launch?** Recommended: **free launch first** (Option A) while retention and cost per user are measured (needs FEAT-003); then add Pro with real numbers. Cost of waiting: no income. Cost of paying early: engineering time and support load before you know what people value.
2. **Prices and plans:** keep Rs 349 / 2,499 / 599 / 4,999? These are the current screen values, not tested with users. Recommended: decide after 4-8 weeks of cost data. Do not copy competitor prices from memory.
3. **Tax and invoices:** GST on digital services in India (general knowledge: 18 percent; not verified, ask an accountant). Google Play collects and shows prices; you need a GST registration and a merchant profile. This is an owner/accountant task.
4. **Refund and cancel policy:** Play refunds within its own rules; state yours (suggest: cancel any time, refund per Play policy).
5. **Family plan:** requires Kids mode and parent view, which do not exist; recommended: remove Family until FEAT-007 decides.
6. **Which features are Pro?** Recommended: more minutes, all companions, stories; never safety or the human-call safety tools.

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | **Free launch cleanup:** hide PRO tags and prices when `PLAY_BUILD`; remove Kids mode / exam practice from the Membership copy | No price or unbuilt feature is visible in the release build | `src/screens/Membership.tsx`, Explore/Scenario/Companion screens, `src/lib/data.ts` | **Yes (Option A)** |
| M2 | Server `entitlement` field, `GET /api/me` returns it, plan-aware limits in `usage.js` (still everyone free) | Tests show a Pro test user has higher limits | `server/usage.js`, `server/community.js` (me), `server/progress.js` | No |
| M3 | Weekly free-minute counter and the upgrade card (card only, no purchase) | After 15 minutes the card shows; talk in progress is not cut | `server/usage.js`, `src/screens/Live.tsx`, `Home.tsx` | No |
| M4 | Play Billing in the app (test track, test cards) | A tester buys a test subscription | `package.json`, `src/screens/Membership.tsx`, new `src/lib/billing.ts` | No |
| M5 | Server verify + RTDN, renewals, expiry, refunds | A cancelled test subscription loses Pro at expiry | new `server/billing.js`, `.env.example` | No |
| M6 | Restore purchase, admin view of plans, GST paperwork, Play listing | Admin Overview shows paying count and revenue | `server/admin.js`, `adminui.js` | No |

## 7. The first small step (one week)
- Owner decides A or B. Do M1 (1-2 days) either way, because it removes false promises. Then M2 groundwork.

## 8. Test plan
- Server: unit tests for entitlement states (active, grace, expired, refunded); a forged purchase token must be refused; replaying one token on two accounts must be refused.
- Play: licence testers and test cards in the Play Console; closed test track.
- Cannot be verified here: real purchases, RTDN delivery, GST treatment. Needs a Play developer account, a service account and an accountant.

## 9. Risks and how to undo
- Billing bug charges wrongly: refunds in Play Console; the feature flag `billing_on` (server) hides purchase buttons.
- Policy rejection (unbuilt features advertised, wrong billing): do M1 first.
- Entitlement drift: a nightly job re-checks active subscriptions with Google.
- Rollback: set everyone to free, hide the card; purchases already made must be honoured or refunded.

## 10. Production checklist
- Security: purchase tokens verified server-side only; webhook authenticated (Google pub/sub signature); never trust the phone's `plan` (today the phone stores it locally and anyone could edit it).
- Privacy/DPDP: store only what is needed (product, status, dates); delete on account deletion except records the law requires you to keep (ask legal).
- Cost: Play service fee (general knowledge: a percentage of price; check current rate); AI cost per paying user.
- Performance: entitlement read from memory/DB on each request; cached 60 s.
- Accessibility: clear price, period and renewal text; no dark patterns.
- Failure paths: if Google API is down, keep the last known status for 24 h.
- Never charge under-18s without parent consent: see FEAT-007.

## 11. How we will know it worked
- Metrics: free-to-paid conversion, monthly churn, revenue per active user, AI cost per paying user (should be below price).
- Admin panel: **not available yet** (the report says conversion and churn are missing); needs FEAT-003 plus M6.

## 12. Dependencies
- Needs first: FEAT-003 (numbers), FEAT-002 (a proper place for entitlements), FEAT-007 (minors), FEAT-020 (backups, monitoring). Option A (free launch) has no dependencies.

## 13. Open questions
- Is a UPI route outside Play allowed for this app type? (Play policy: not verified here; do not assume.)
- Does the legal entity (BSoft Digital Private Limited per `BRAND_LINE`) have a Play merchant profile and GST number?
- Free tier numbers (15 min a week) came from the plan PDF; are they still right?

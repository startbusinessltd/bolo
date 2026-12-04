# FEAT-033: India pricing with UPI autopay and a Family plan (on top of FEAT-006)

| | |
|---|---|
| **ID** | FEAT-033 |
| **Status** | Briefed — waiting for the owner's answers (section 5). Nothing built. |
| **Effort** | L (10-15 working days after the answers, plus Google Play review) |
| **Priority** | After FEAT-006 M2 (server entitlement) and FEAT-003 numbers. Do not charge before you know cost per active user. |

## 1. In one minute
- Indian learners pay in small amounts and by UPI. Today's screen prices (Rs 349/month, Rs 2,499/year Pro; Rs 599/month Family) were never tested and nothing can be paid (FEAT-006).
- Plan: India prices set in the Play Console, monthly and yearly Pro, a **Family plan** (one payer, up to 4 learners), and UPI **autopay** (UPI mandate) for renewals.
- The phone never decides the plan; the server checks every purchase (FEAT-006 design).

## 2. The problem today
- `src/lib/data.ts` `PLANS` and `src/screens/Membership.tsx` only set a local flag; `VITE_PLAY_BUILD` hides prices.
- No server `entitlement`, no Play Billing plugin, no family grouping.

## 3. What the user will see
1. A plans page in rupees with "per day" maths (for example "Rs 8 a day"), a 7-day free trial (if chosen), yearly saving.
2. Pay sheet = Google Play's own sheet, where UPI (incl. autopay mandate), cards and Play balance appear. One tap UPI app approval, no typing of card numbers in Bolo.
3. Family: the payer taps "Add a family member" → shares a join link (same tap-only pattern as FEAT-032 invites); the member taps Accept. Payer sees the 4 seats; can remove a seat.
4. Teen seats (13-17) join only with the parent's consent (FEAT-007), and the payer must be that consenting parent.

## 4. How it works (explained simply)
**Analogy:** a cinema family pass. Google is the ticket counter (takes UPI money, renews monthly), Bolo's server is the usher who checks the pass and lets in up to 4 named people.
- **Play Billing** subscription products: `pro_month`, `pro_year`, `family_month`, `family_year`, India price points set in Play Console. Google Play in India supports UPI and UPI autopay for subscriptions inside its own sheet (general knowledge; check current Play Console docs).
- Server: FEAT-006 M2/M5 (`entitlement`, `POST /api/billing/verify`, RTDN). New: `family` record `{ ownerMobile, seats: [mobile], productId, expiresAt }`; seats inherit `pro` while the owner's purchase is active.
- **Alternative billing** (owner question 2): Google's "user choice billing" in India lets an app offer its own payment (for example Razorpay UPI autopay) next to Play Billing, with a reduced Google fee. More work (two payment paths, GST invoices by us, refunds by us).

## 5. Decisions the OWNER must make (questions with my recommended answer)
1. **Prices?** Recommended to test: Pro Rs 199/month, Rs 1,499/year; Family (4 seats) Rs 299/month, Rs 2,199/year; a 7-day free trial on yearly only. Decide after 4 weeks of AI cost data (FEAT-003 cost dashboard). *(Numbers are a proposal, not market research.)*
2. **Payment route?** Recommended: **Google Play Billing only** at launch (UPI + autopay work inside it, Google handles GST collection for the sale, refunds and mandates). Revisit user-choice billing with Razorpay when revenue justifies the extra work and fee saving.
3. **Family size and who counts?** Recommended: 4 seats including the payer; any adult or a consented teen; no age limit on adult seats.
4. **Free tier limits?** Recommended: 15 minutes of AI voice a week, all games and quizzes, 1 level certificate a month, 1 IELTS mock a week (FEAT-031), friends free (FEAT-032).
5. **Student discount?** Recommended: not at launch (verification costs money).
6. **Refund and cancel policy text?** Recommended: cancel any time in Play, refund per Google Play policy; written by your lawyer.
7. **GST and merchant setup**: does BSoft Digital Private Limited have a Play merchant profile and GST registration? (Owner/accountant task; needed before any paid launch.)
8. **Paid services needed** (cost, need your yes): Google Play developer account (have?), Play merchant account; optional later Razorpay account (fees per transaction).

## 6. Milestones (after the answers)
| # | Milestone | Files |
|---|---|---|
| M1 | FEAT-006 M2: server `entitlement`, plan-aware limits | `server/usage.js`, new `server/billing.js` |
| M2 | Weekly free minutes + calm upgrade card | `server/usage.js`, `Live.tsx` |
| M3 | Play Billing plugin, products, purchase + verify | `package.json`, `src/lib/billing.ts`, `Membership.tsx` |
| M4 | RTDN renewals, UPI mandate failures (grace period), refunds | `server/billing.js` |
| M5 | Family seats (join link, remove, teen rules) | new `server/growth/family.js`, new screen |
| M6 | Admin: paying users, revenue, churn | `server/admin.js`, `adminui.js` |

## 8. Test plan
- Play licence testers and test cards (no real money), forged token refused, one token on two accounts refused, family seat removal, owner refund removes seats at expiry.
- Not verifiable here: real UPI mandates, GST invoices, Play review.

## 9. Risks and how to undo
- Charging wrongly: `BILLING=0` hides purchases; Play Console refunds.
- Teen charged without parent: teens never see purchase buttons; only the consenting parent pays.

## 12. Dependencies
- FEAT-006 (M2, M5), FEAT-003 (cost per user), FEAT-007 (teens), FEAT-002 (entitlements in MySQL: table `entitlements`, `family_seats`).

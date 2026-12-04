# FEAT-034: Parent dashboard and opt-in weekly report (13-17 accounts)

| | |
|---|---|
| **ID** | FEAT-034 |
| **Status** | Briefed — waiting for the owner's answers (section 5). Nothing built. |
| **Effort** | M (6-9 working days after the answers) |
| **Priority** | After FEAT-007 goes live (`AGE_GATE=1`). Parents pay for teens (FEAT-033 Family), so they want to see progress. |

## 1. In one minute
- A parent who gave consent (FEAT-007 OTP) can see their teen's **learning progress only**: minutes practised this week, streak, level and certificate, tracks done, words learned.
- Never shown: what the teen said (transcripts), Kai's memory, friends' names, or anything about other people.
- Optional **weekly report** every Sunday evening: a short summary in the app (and by SMS or WhatsApp only if the owner pays for it).

## 2. The problem today
- Consent stores only a fingerprint of the parent's number (`users[m].consent.parentMobileHash`), so Bolo cannot message the parent today, and the parent has no account view.
- FEAT-007-PLAN item 7: a parent cannot withdraw consent in the app.

## 3. What the user will see
1. Parent opens Bolo, signs in with **their own number** (the one that consented) and picks "I am a parent". The server matches the number's fingerprint to the teen's consent record: the teen appears as a card ("Your child's progress"), no searching or typing.
2. Card: this week's minutes (bar per day), streak, level and certificate, current track and step, words learned. A button **"Stop consent"** (this locks the teen's account, as FEAT-007 requires) and **"Weekly report: on/off"**.
3. Teen sees in Profile: "Your parent can see your progress (not your conversations)."

## 4. How it works (explained simply)
**Analogy:** the school's parent-teacher diary: marks and attendance, not your child's private notebook.
- New `server/growth/parents.js`: `GET /api/parent/children` (signed-in parent; finds teens whose consent fingerprint = fingerprint('parent:' + own number)), `GET /api/parent/child/:uid/summary` (numbers from `progress.js`, `cert.js`, tracks from the cloud document's session list — topic names only), `POST /api/parent/child/:uid/consent/withdraw`, `POST /api/parent/report {on}`.
- Weekly report: a Sunday 19:00 India job builds the summaries; in-app the parent sees it as a card (local notification on the parent's phone). SMS/WhatsApp delivery needs the parent's number in clear text, which today is never stored (decision 3).

## 5. Decisions the OWNER must make (questions with my recommended answer)
1. **What may a parent see?** Recommended: minutes, streak, level/certificate, tracks, words count. Never transcripts, memory, friends, calls. (Ask your lawyer: DPDP "verifiable consent" covers processing, not necessarily showing everything to the parent.)
2. **Who switches the report on?** Recommended: the parent switches it on and the teen is told in the app (no secret monitoring).
3. **Delivery channel?** Recommended: **in-app only** at first (free). SMS via Fast2SMS or WhatsApp Business API cost money per message and need the parent's number stored in clear text (a new consent text and DLT template). Need your yes before any paid channel.
4. **Withdraw consent from the parent view?** Recommended: yes (required for a fair consent; the teen account is locked and can be deleted after 30 days if not re-consented).
5. **Several children per parent?** Yes, up to `AGE_PARENT_MAX_CHILDREN` (5, already a FEAT-007 setting).
6. **Parent as a learner too?** A parent account is a normal Bolo account; the parent view is a section inside Profile.

## 6. Milestones (after the answers)
| # | Milestone | Files |
|---|---|---|
| M1 | Server parent lookup + summary + withdraw (switch `PARENT_VIEW`, default off) | `server/growth/parents.js`, `server/age.js` (withdraw helper) |
| M2 | Parent screens (Profile section, child card) | new `src/screens/growth/ParentView.tsx` |
| M3 | Weekly summary job + in-app report + local notification | `server/growth/parents.js`, `src/lib/notify.ts` |
| M4 | (Only with yes on Q3) SMS/WhatsApp delivery | `server/growth/parents.js`, DLT template |

## 8. Test plan
- Real routes with test numbers (90000xxxxx): a parent sees only their own consented child; another adult gets nothing; withdraw locks the teen; deleted teen disappears; no transcript fields in any answer.

## 9. Risks and how to undo
- A wrong person sees a teen's data: lookup only by the server's own fingerprint of the signed-in number; never by a typed number.
- Undo: `PARENT_VIEW=0`.

## 12. Dependencies
- FEAT-007 live, FEAT-030/031 (things worth showing), FEAT-005 (notifications), FEAT-033 (Family payer = parent).

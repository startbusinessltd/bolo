# FEAT-010: Memory graph with follow-ups

| | |
|---|---|
| **ID** | FEAT-010 |
| **Status** | Not started |
| **Effort** | M (about 6-10 working days; the first release, dated facts with follow-ups, about 4 days) |
| **Priority** | Medium. High emotional value ("Kai remembered my exam!") and cheap to start on today's code. |

## 1. In one minute
- Today Kai remembers a short list of one-line facts. They are not linked and have no dates.
- We will keep facts with dates and meaning (people, plans, topics) and let Kai follow up: "How did your interview go?"
- Users care: it feels like a friend who remembers, and they can still see and delete everything.
- The business cares: this is a reason to come back tomorrow, and it is hard for a competitor to copy once a user has history.

## 2. The problem today
- The tutor returns one optional `memory` string per reply (`/api/chat`, cut to 200 chars). The phone calls `useStore.getState().addMemory(reply.memory)` in `useConversation` (`voice.ts`).
- `store.ts` `addMemory` keeps at most **30** facts (`.slice(0, 30)`) and ignores exact duplicates. The cloud document allows up to **50** facts of 300 characters (`cleanUserData` in `server/userdata.js`). The report says "at most 50 facts" (cloud limit).
- Only the first **8** are sent to the tutor (`tutorProfile()` in `store.ts` does `memory.slice(0, 8)`), and the server reads at most 20 of 200 characters (`words(profile.memory, 20, 200)` in `tutorSystem`). So most facts are never used.
- There is no date, no kind, no link between facts, no "ask about this later".
- The Home screen shows only `memory[0]` as an opener: "Tell me more about: <fact>" (`src/screens/Home.tsx` line about 177).
- Users can view and delete facts in Profile ("Kai remembers N things, You decide what stays", `Profile.tsx`). Good, keep it.
- The system prompt forbids storing passwords, OTPs, card numbers, ID numbers and addresses in memory.

## 3. What the user will see
Before: a plain list; the same fact shown on Home forever.
After:
1. Facts have a small tag (Family, Work, Plans, Likes) and a date.
2. When you mentioned something upcoming ("interview on Friday"), Kai asks about it after that day.
3. Home says: "Kai wants to hear about your interview."
4. Profile shows facts grouped, with "Forget this" on each and "Forget everything".

```
Kai remembers
[Plans] Interview at a bank, Fri 12 Dec   (Forget)
[Family] Sister Meera is getting married  (Forget)
```

## 4. How it works (explained simply)
**Analogy:** a friend's notebook with sticky notes. Each note has a date and a colour, and a few have a reminder: "ask about this next week". Notes about the same person are stapled together (the "graph").

**Technical shape**
- Replace the plain string with a small record: `{ id, text, kind, entities, createdAt, lastUsedAt, followUpOn, done }`. `kind` is one of `person`, `plan`, `work`, `like`, `place`, `other`.
- The model returns `memory` as an object instead of a string (`{ text, kind, entities, followUpDays }`); the server cleans it like `cleanCorrection` does (allow-list, max lengths).
- A tiny graph: `entities` (names such as "Meera") link facts; start with a simple "same entity" link in code, no graph database.
- Selection for the prompt: the server picks at most 8 relevant facts per turn (due follow-ups first, then recent, then topical match by keywords) instead of "the first 8".
- Home chooses the top due follow-up for the opener; `followUpOn` is a date. Notification (FEAT-005) can use it later.
- Storage: stays in the cloud document first (`memory` field, bigger objects, within the 600 KB limit). Moves to the `memory_facts` table in MySQL after FEAT-002 (text columns are `utf8mb4`, so Hindi and other Indian scripts are stored correctly; the follow-up date is a `DATE` in India days, created and changed times are UTC `DATETIME(3)`).
- Safety: a filter refuses facts that look like secrets (digits patterns, "password", "OTP"), in addition to the prompt rule; sensitive categories (health, religion, politics) are not stored by default.

| Item | Detail |
|---|---|
| Phone fields | `memory: MemoryFact[]` replaces `string[]` (migration: strings become `{text, kind:'other'}`) |
| Cloud limits | up to 100 facts, text 300 chars, entities up to 5 of 40 chars |
| Chat request | `profile.memory` becomes selected facts (max 8 sent) |
| Chat answer | `memory` object or null (old string still accepted) |
| Routes | none new; later `DELETE` through the cloud doc (user deletes on the phone, the document syncs) |

## 5. Decisions the OWNER must make
1. **What may Kai remember?** Recommended: study-related and everyday facts (family names, jobs, plans, likes). Never health, religion, politics, money, children's details. Cost of remembering more: privacy risk and trust.
2. **Server copy or only on the phone?** Today the phone keeps the list and syncs it in the saved document. Server-side selection needs the server to see them (it does already, in `profile.memory`).
3. **Follow-up timing:** how long after the event (suggest next day) and how often (once, max 1 follow-up per talk). Recommended: gentle, once.
4. **"Forget everything" and export:** keep it one tap; the data export (`/api/account/export`) already includes saved data.
5. **For minors (FEAT-007):** memory off or limited. Recommended: limited.

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | New fact shape, migration of old strings, cloud cleaning, tests | Old data loads with no loss; export still works | `src/lib/store.ts`, `src/lib/cloud.ts`, `server/userdata.js` | No |
| M2 | Chat returns a structured `memory` and the prompt asks for `kind` and `followUpDays`; secret filter | Test replies produce clean facts; secrets are dropped | `server/index.js` (`tutorSystem`, `/api/chat`) | No |
| M3 | Select the 8 most useful facts per turn (due, recent, topical) | A test with 40 facts sends the due follow-up first | `src/lib/store.ts` (`tutorProfile`), `server/index.js` | **Yes: first release (with M4)** |
| M4 | Home opener uses due follow-ups; Kai asks once and marks `done` | After the date, the opener asks about the event once | `src/screens/Home.tsx`, `src/lib/voice.ts` | **Yes** |
| M5 | Profile: grouped list, per-fact forget, forget all | Deleting syncs to the cloud document | `src/screens/Profile.tsx` | No |
| M6 | Entity links and "Kai remembers Meera" view; move to the MySQL `memory_facts` table | Facts about Meera group together | `Profile.tsx`, `server/` after FEAT-002 | No |

## 7. The first small step (one week)
- M1 to M3 behind a flag `memory2`: facts with dates, chosen 8 per turn. Check with 10 test conversations that Kai uses a fact naturally.

## 8. Test plan
- Unit: migration of strings; selection order; secret filter (phone numbers, OTP-like digits, "password").
- Cloud test: the merge rules in `mergeDocs` (`src/lib/cloud.ts`) still keep the newest copy and never overwrite (existing suites cover cloud save; extend them).
- Manual with real keys: 10 talks over 3 days; does Kai bring up the right thing without being creepy?
- Cannot be verified here: AI quality of fact extraction. Needs real keys and an evaluation set (FEAT-019).

## 9. Risks and how to undo
- Creepy or wrong memories ("you said you are sad"): conservative categories; user can forget any fact; show Kai's source session.
- Sensitive data stored by mistake: filter plus the prompt rule; the user can delete; admin cannot read facts (keep it so).
- Flag `memory2` off returns to string facts (the old field still accepted).
- Rollback: keep the old `string[]` path for two releases.

## 10. Production checklist
- Security: clean and cap every field server-side (`safe.js` readers); the facts are inside the 600 KB limit.
- Privacy/DPDP: users can see, edit and delete; export includes facts; deletion removes them; the privacy page states what is remembered.
- Cost: a slightly longer prompt (8 facts x up to 200 chars); fact extraction costs nothing extra (same reply).
- Performance: selection is local and cheap.
- Accessibility: grouped list with real headings; delete buttons labelled.
- Failure paths: when the model returns an old-style string it is still accepted.

## 11. How we will know it worked
- Metrics: share of sessions where Kai used a remembered fact; D7 retention of users with 3+ facts versus others; deletions per user (high means creepy).
- Admin panel: **not available yet** (needs FEAT-003 `memory_used`, `memory_deleted`; the admin must never show fact text).

## 12. Dependencies
- Needs first: none to start. Better with FEAT-002 (table), FEAT-019 (evaluation), FEAT-005 (follow-up reminders).

## 13. Open questions
- Should facts be per companion (Kai versus Ada) or shared?
- Does the AI model return entities reliably in Hindi and other languages?

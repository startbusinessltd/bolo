# Worked example: "Save the learner's data on the server" (cloud saving)

This is a finished Bolo feature, told through every step of `docs/FEATURE-WORKFLOW.md`. It was built before the playbook existed, so the early documents below are **rebuilt from the code, the changelog and the deploy guide**, not copied from original papers. Anything we could not confirm is marked **(not recorded)**.

Real files: `server/userdata.js` (server), `src/lib/cloud.ts` (app), `src/lib/api.ts` (calls), `src/lib/sync.ts` and `src/screens/Login.tsx` and `src/screens/Profile.tsx` (where it is started and used), `server/account.js` (delete and export), `qa/v6-userdata.mjs` (tests). Paths are under `app/`.

## Step 0. Big or small?

Big, on all three tests: it touches several areas (store, login, profile, server, account deletion, backups), it is more than 2 days of work, and it needed decisions (what to save, what never to save, how to merge).

## Step 1. The Feature Brief

- **Problem.** A learner who reinstalls the app, signs out, or gets a new phone loses lessons, word cards, memory, the level check, goals and settings. (Before this feature, only XP, streak and medals lived on the server.)
- **Who is helped.** Every signed-in learner who changes or resets a phone. Also the Owner: "restore on a new phone" is a trust feature.
- **Success number.** Not recorded. A good one would be "share of new-phone sign-ins that land on Home with their data restored". The Verification report tested it by hand: a new browser profile signing in with the same number got name, companion, goals and daily goal back (Part A1).
- **In scope** (from `CHANGELOG.md`): lessons, word cards, memory, level check, goals, settings; restore on a new phone, after reinstall, after sign-out; merge, never overwrite; included in "Delete my account" and the data export.
- **OUT of scope** (visible in the code): audio is never saved; theme and haptics stay on the phone; XP, streak, progress and the outbox are not in this document (the progress module owns XP); a real database (see Decision 1; the owner has since chosen MySQL for the future, `docs/decisions/ADR-001-database-mysql.md`).

## Step 2. Understand first

Areas touched: the store (`src/lib/store.ts`), login flow, profile and sign-out, a new server module, account deletion and export, the backup notes.

What could break, and how the design answers it:

| Risk | Answer in the code |
|---|---|
| A new phone with empty data overwrites good server data | The app never uploads until it has read the server copy once (`readyFor` / `isReady()` in `cloud.ts`). |
| Two phones save at the same time | A save names the revision it is based on; a stale save gets 409 and the server's copy back. |
| A bad or hostile client stores junk | The server cleans every field itself (`cleanUserData` in `userdata.js`). |
| The document grows without limit | 600 KB cap; the app shrinks transcripts first. |
| The account is deleted but the data stays | `eraseUserData` is called from `account.js`, wiping memory, file and `.bak`. |
| Old servers without the route | `/api/me/data` matches the app's `NEW_API` list; an old server answers 404 and the app stays silent and keeps local data. |
| Sign-out then sign-in as someone else | `resetCloud()` and a per-account saved state keyed by a hash of the phone. |

## Step 3. Decide (Decision Records, reconstructed)

| # | Question | Pick | Why | Undo |
|---|---|---|---|---|
| 1 | Database or JSON file? | JSON file `userdata.json` through `jsonStore` | Same as every other data file; few users now. `DEPLOY.md` section 8 says a real database is needed before many thousands of users. (Later, MySQL: the document becomes one row in `user_data` with a `rev` column; see FEAT-002.) | Export the file, import to a database. |
| 2 | Last save wins, or merge? | Merge. Lists are joined, single values come from the copy that changed last, an empty value never replaces a real one. | Nothing the learner did is lost on either phone. | Switch `mergeDocs` to last-write-wins (loses data; not advised). |
| 3 | Whole document or per-field saves? | Whole document, one revision number | Simple to reason about and to protect. | Add per-field routes later. |
| 4 | What is never saved? | Audio, theme, haptics, token, phone, XP, streak, progress, outbox | Privacy, and some belong to the phone. | n/a |

## Step 4. Contract first

Source of truth: the comment at the top of `server/userdata.js` and `src/lib/api.ts`.

| Route | Who | Limit | Request | Reply | Errors |
|---|---|---|---|---|---|
| `GET /api/me/data` | signed in | 600 reads per hour per account | none | `200 { rev, updatedAt, data }`. A new account gets `rev: 0, updatedAt: 0, data: null`. Header `Cache-Control: no-store`. | `401` |
| `PUT /api/me/data` | signed in | 120 saves per hour per account | `{ baseRev: number >= 0, data: object }` | `200 { rev, updatedAt }` (rev goes up by one) | `400 BAD_REQUEST` (bad body), `409 CONFLICT { error, rev, updatedAt, data }` (stale; carries the server's copy), `413 TOO_BIG`, `500 SERVER` (not written to disk), `401` |

Rules:

1. **409 merge rule.** If `baseRev` is not the server's current `rev`, the server changes nothing and answers 409 with its current document. The app merges its own copy with that one (`mergeDocs`), then tries again (up to 4 tries). If the merged result equals the server copy, the app stops: the server already has everything.
2. **600 KB cap.** `MAX_BYTES = 600 * 1024`, measured on the cleaned document. The app aims lower (`SAFE_BYTES = 520_000`) and drops transcripts from the oldest talks first. A 413 makes it retry once with fewer transcripts.
3. **Cleaning.** Unknown keys are dropped; strings are cut; numbers are clamped; at most 60 sessions, 300 vocab cards, 50 memory lines; only the 20 newest sessions keep their transcript.
4. **No `await` between the revision check and the write**, so two simultaneous saves see either the old or the new revision, never a mix.
5. **Not on disk means not saved.** If the file write fails, the server restores the old value and answers 500.
6. Privacy: one document per account, keyed by mobile number inside the server only; included in the export under `savedData`; erased on account deletion.

## Step 5. Split the work

Disjoint files, so server and app could be built at the same time against the contract:

| Milestone | Owns | Done when |
|---|---|---|
| M1 Server document store | `server/userdata.js`, mount line in `server/index.js` | GET/PUT answer per the contract |
| M2 Cleaning and limits | `server/userdata.js` | Junk is dropped, 413 and 400 work |
| M3 Account integration | `server/account.js` | Delete erases it, export includes `savedData` |
| M4 App merge and sync | `src/lib/cloud.ts`, `src/lib/api.ts` | Merge is correct, pull-before-push holds |
| M5 App wiring | `src/lib/sync.ts`, `src/screens/Login.tsx`, `src/screens/Profile.tsx` | Restore on login, "saved to your account" on sign-out |
| M6 Tests and docs | `qa/v6-userdata.mjs`, `CHANGELOG.md`, `server/DEPLOY.md` | Suite green, docs updated |

(The real split is **not recorded**; this is how the files divide naturally.)

## Step 6. The switch

Honest note: cloud saving has **no off switch** in the code today. The app side is "silent on failure" (an older server or no connection just keeps local data). Under the new playbook this feature would get a server variable such as `CLOUD_SAVE=0` that makes both routes answer 404 (the app already copes with that), and the 404 path would be tested. This is a good example of why Step 6 exists.

## Step 7. Tests

`qa/v6-userdata.mjs` (plain Node, no framework) starts against your own API (`PORT=8899 DATA_DIR=<fresh folder> node server/index.js`, then `node qa/v6-userdata.mjs`). It uses the dev OTP code to sign in two accounts. It has 36 check calls in the file; the Verification report ran it on a copy and recorded **42/42 passed** (some checks run in loops). It covers:

| Group | Checks |
|---|---|
| Basics | empty GET gives rev 0 and `data: null`; `no-store`; first PUT gives rev 1 |
| Cleaning | unknown keys dropped; theme and haptics dropped; unknown slot id dropped; dna clamped; correction keeps only strings |
| Conflict | stale PUT gets 409 with the current document and changes nothing; two simultaneous PUTs on one rev give one 200 and one 409 |
| Limits | 61 sessions gives 60 kept; exactly 20 newest keep transcripts; over 600 KB gives 413 and changes nothing; bad bodies give 400 |
| Privacy | another account sees rev 0 and no data and cannot write; no token or forged token gives 401 |
| Account | export contains `savedData`; delete gives 200, old token 401, re-register sees rev 0; the other account is untouched |

Not covered by a script (checked: no other file in `qa/` mentions cloud saving): `mergeDocs` and the pull/push logic in `cloud.ts` have no automated unit test in the repo. The Verification report checked the end result by hand in a real browser (restore on a "new phone", sign-out and sign-in again). **Gap: a unit test for `mergeDocs` would be a good next step** because it is pure and easy to test.

Not verified here: a real phone on a bad network; behaviour at thousands of users (the file is rewritten whole on each save).

## Step 8. Reports

No milestone reports exist for this feature, **(not recorded)**. The only record is the `CHANGELOG.md` line: "Learner data is saved to the account on the server ... merged, never overwritten, and uploaded only after the server copy was read. Audio is never saved. Included in 'Delete my account' and the data export." Under the playbook each milestone above would have ended with `docs/templates/PROGRESS-REPORT.md`.

## Step 9. Production checklist

| Area | Result |
|---|---|
| Security | Routes behind `requireAuth(true)`; per-account limits; a second account cannot read or write (tested); body cleaned by type and size. |
| Privacy | Included in deletion and export; no audio; `DEPLOY.md` section 8 tells you to back up `userdata.json` and notes `userdata.json.bak`. |
| Speed | One read at sign-in with a 4 second wait (`restoreForLogin(4000)`); the read continues in the background. Pushes wait 6 seconds after a change. |
| Failure paths | Every cloud failure is silent and keeps local data. Retries back off from 60 s up to 10 minutes. Sign-out tries to save for up to 3 seconds and tells the learner whether it is saved. |
| Cost | No AI cost. Storage grows with users (limit 600 KB each). |
| Rollback | No switch (see Step 6). Data safe either way. |

## Step 10. Rollout and Step 11. Learn

Not recorded. Under the playbook: internal, then the closed beta, watching sign-in and retention in the admin panel. The success number "restored on new phone" is **not measurable today** because the admin panel has no event for it; it would need a small counter.

## Problems the design solves (and what we do not know)

| Problem | How it was solved (visible in the code) |
|---|---|
| A fresh phone could wipe server data | Pull before push; `ready` rule; "a finished setup is never undone" in `applyToStore`. |
| Race between two saves | No `await` between revision check and write (comment in `userdata.js`); tested with two simultaneous PUTs. |
| Disk write fails | Roll back the in-memory value, answer 500. |
| Document too big | App shrinks transcripts; server answers 413. |
| Writing into the store looked like new activity and caused a loop | `applying` flag and `isRestoring()`; the store watcher ignores restores. |
| A late answer for a previous account | A generation counter `gen`; stale results are dropped. |
| Hostile or odd input | Server never stores the client's object as sent; unknown keys (the test sends `secretAdminFlag` and `__proto__x`) are dropped. |
| What bugs were found during the build | **(not recorded)**. |

## Lessons to copy into the next feature

1. Write the contract and the cap numbers first; they drove both sides.
2. Make the safety rule explicit ("never upload before reading").
3. Test the server with a script that starts from nothing and uses two accounts.
4. Add a switch and a unit test for the pure logic, the two things this feature lacked.

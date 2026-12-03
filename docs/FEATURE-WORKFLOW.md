# Feature Workflow: how a BIG feature gets built in Bolo

This is the main playbook. It goes from an idea to launch to learning. Read it once, then use the templates in `docs/templates/`.

Three kinds of readers use it:

| Role | Who | What they do in this process |
|---|---|---|
| **Owner** | The non-technical founder | Decides what and why. Approves scope, trade-offs and the launch. Reads plain-language reports. |
| **Developer** | A person who writes code | Understands the code, writes the contract, builds, tests, ships. |
| **AI agent** | A coding assistant (Claude Code or similar) | Builds one slice of the work inside strict file limits, then reports in plain language. |

One more helper: the **main assistant**. It is the one AI session that talks to the Owner, hands out work to other agents and puts the pieces together (see "How to work with AI agents here").

Words in **bold** are explained in `docs/GLOSSARY.md`.

---

## The idea in one picture

```
Idea -> Brief -> Understand -> Decide -> Contract -> Split -> Build (behind a switch)
     -> Test -> Report -> Production checklist -> Rollout -> Learn -> Done
```

Every step produces a short document. Documents are the memory of the project. If it is not written down, it did not happen.

---

## Step 0. Is this a "big feature"?

It is big if **any one** of these is true:

- It touches more than one area (for example the app screens AND the server AND the admin panel).
- It will take more than 2 days.
- It needs a decision (a choice between options, a price, a policy, a new service).

If none is true, it is a small change. Just do it, add a line to `app/CHANGELOG.md`, and move on.

| Who | What |
|---|---|
| Owner | Says "this is big" or "this is small". When unsure, call it big. |
| Developer | Checks the rule of thumb and says which areas are touched. |
| AI agent | Applies the same rule and asks the Owner when unsure. |

---

## Step 1. The Feature Brief (फ़ीचर ब्रीफ़)

One page, plain words. Template: `docs/templates/FEATURE-BRIEF.md`. Save it as `docs/features/<short-name>.md`.

It must answer:

1. **The problem** in plain words. What hurts today? Who says so?
2. **Who is helped.** Which learner, which admin, which new user?
3. **The success number.** One number that tells us it worked (for example "day-7 retention goes from 12% to 18%").
4. **In scope.** What we will build.
5. **OUT of scope.** What we will NOT build now. This list stops the feature from growing.
6. **Status line** at the top: `Idea`, `Briefed`, `In build`, `Beta`, `Live`, `Learned`, or `Dropped`.

| Who | What |
|---|---|
| Owner | Owns the problem, the success number and the out-of-scope list. |
| Developer | Checks the brief is possible and adds risks. |
| AI agent | Drafts the brief from the Owner's words, then reads it back in plain language for approval. |

**Gate:** the Owner says "yes, this brief is right".

---

## Step 2. Understand first

Before any decision, learn the code that will be touched. Do not guess.

1. Open `docs/CODE-MAP.md`. Find the screens, store, server modules and data files involved.
2. List the exact files you expect to read and the exact files you expect to change.
3. Write down **what could break**: other screens that use the same store field, other routes that read the same data file, tests that cover this area, the Android build.
4. Check the real code. The code map is a guide, not the truth. The code is the truth.

Output: a short "Understanding" section inside the brief (files, data, risks).

| Who | What |
|---|---|
| Owner | Nothing, except answering questions about intent. |
| Developer | Reads the code, writes the file list and the risk list. |
| AI agent | Does the same with read-only commands. Never edits in this step. |

---

## Step 3. Decide (Decision Record)

When there is more than one way to do it, write a Decision Record. Template: `docs/templates/DECISION-RECORD.md`.

It has: the question, 2 or 3 options, the pick, why, the cost, and **how to undo it**. Keep it to half a page.

Example from Bolo: "Keep learner data in the existing JSON file store, or move to a database now?" Pick: JSON file (`userdata.json`) now, database later, because the number of users is small. Undo: export the file and import into a database. (The "database later" is now decided: MySQL, see `docs/decisions/ADR-001-database-mysql.md`. Finished Decision Records are kept in `docs/decisions/`.)

| Who | What |
|---|---|
| Owner | Makes the decisions that are about money, policy, product feel, or risk to users. |
| Developer | Gives options, costs and the technical recommendation. |
| AI agent | Prepares the options table. Does NOT make owner decisions. Asks the Owner one clear question at a time. |

**Gate:** every open decision has an answer, or a safe default the Owner accepted.

---

## Step 4. Contract first (पहले समझौता)

Before anyone builds, write down **exactly** what the parts agree on. Template: `docs/templates/CONTRACT.md`.

A contract lists:

- Every API route: method, path, who may call it, the request body, the reply, every error code.
- Every data shape: field names, types, limits (for example "600 KB maximum").
- Rules that must hold (for example "a save names the revision it is based on").
- Which files own which side (server side, app side).

Why this matters: when several people or agents build at the same time, the contract is the single source of truth. The server agent and the app agent never need to talk to each other. They both just obey the contract. This is how Bolo's earlier work (`app/CONTRACT.md`, `app/CONTRACT-V4.md`) let many agents build screens in parallel without clashing.

| Who | What |
|---|---|
| Owner | Does not need to read the details. Reads the one-paragraph summary at the top. |
| Developer | Writes and owns the contract. Changes to it are announced to everyone. |
| AI agent | Writes the first draft, and must stop and ask if the contract seems wrong. Never silently changes it. |

**Gate:** the contract is saved in `docs/features/<short-name>.md` (or next to it) before the first line of code.

---

## Step 5. Split the work (Milestone Plan)

Cut the feature into **milestones** that each finish in about **one day**. Template: `docs/templates/MILESTONE-PLAN.md`.

Rules for a good split:

- Each milestone can be tested alone.
- Each milestone lists the **files it owns**. Two milestones that run at the same time must own **disjoint files** (no file appears in both). That way nobody overwrites anybody.
- A shared file (for example `src/lib/api.ts`) has ONE writer per milestone. If two milestones need it, run them one after the other.
- Each milestone says what it depends on and a "done when" sentence that anyone can check.
- Put the risky part first. Put the switch (Step 6) in milestone 1.

| Who | What |
|---|---|
| Owner | Approves the order (what the learner sees first). |
| Developer | Draws the split and checks the file ownership. |
| AI agent | Each agent gets one milestone, its files, and nothing else (see `docs/templates/AGENT-TASK-PROMPT.md`). |

---

## Step 6. Build behind a switch (स्विच के पीछे बनाओ)

Every big feature gets a **switch** (feature flag, also called a kill switch). Off means the old behaviour. On means the new feature. If something goes wrong, we turn it off in minutes, without rebuilding.

Bolo has no flag service yet (the verification report lists "Feature flags and A/B: None"). We use two simple switches that already exist as patterns:

| Switch | Where it lives | Example in this project | How to add yours |
|---|---|---|---|
| **Server switch** (environment variable) | Read in `server/*.js` through `process.env`. Set in `/etc/bolo.env` on the server (see `app/.env.example` and `app/server/DEPLOY.md`). Needs a server restart. | `AUTH_REQUIRED`, `DAILY_CHAT`, `MOD_WEBHOOK_URL` | Read it once at the top of your module, for example `const ON = (process.env.FEATURE_X || '') === '1';`. When off, your routes answer `404` or do nothing. Add a documented line to `app/.env.example`. |
| **App switch** (build flag) | Read in `src/lib/config.ts`. Set when the web app is built. Needs a new app build. | `VITE_PLAY_BUILD` (exported as `PLAY_BUILD`) hides the Membership screen in `src/App.tsx` | Add `export const FEATURE_X = (import.meta.env.VITE_FEATURE_X \|\| '') === 'true';` in `src/lib/config.ts`. Wrap the new screen or button in `FEATURE_X ? ... : null`. |

Rules:

- Default is **off**. A new feature must not appear for anyone by accident.
- Off must be safe: the old screens still work, no errors, no half-shown buttons.
- If the feature stores data, turning it off must NOT delete data. It only stops using it.
- The switch name goes in the brief, the contract and the rollout plan.
- A server switch can be turned off at once. An app switch cannot (users keep the old build). So the **server** switch is the real kill switch. Always give a feature a server-side off.

| Who | What |
|---|---|
| Owner | Knows the switch name and who is allowed to flip it. |
| Developer | Adds the switch in milestone 1 and tests both on and off. |
| AI agent | Adds the switch exactly as described, and reports how to turn it off. |

---

## Step 7. Write the test plan BEFORE building

Template: `docs/templates/TEST-PLAN.md`. Write it from the contract, before the code exists. It has five levels plus one honest list.

| Level | What it proves | How it is done in Bolo | Example |
|---|---|---|---|
| 1. Unit | One function is right | Pure functions tested alone | `mergeDocs` in `src/lib/cloud.ts` is "pure" (no side effects), so it can be tested alone |
| 2. API | A route answers correctly, including errors | A Node script in `app/qa/` that starts its own throwaway server and calls it | `qa/v6-userdata.mjs` (36 checks on `/api/me/data`) |
| 3. Real browser | The screen really works | `puppeteer-core` scripts in `app/qa/` drive Chrome or Edge | `qa/flow.mjs`, `qa/v6-growth-ui.mjs` |
| 4. Real phone | It works on a real Android device on mobile data | A person with a debug APK (`build-debug-apk.ps1`) | Microphone, calls on mobile networks |
| 5. Failure paths | It fails gracefully | Offline, server down, bad input, double tap | `qa/v5-backend-crash.mjs`, `qa/v5-backend-fuzz.mjs` |
| 6. **Could not verify here** | The honest list of what the tester could not check | Written in every report | "Real SMS", "TURN on mobile data", "the live server" |

Rules:

- Each test says: what it proves, how to run it, and the expected result.
- A test must use its **own** data folder and **own** port. Never real data.
- Tests are named by area: `qa/v<N>-<area>.mjs`.
- "It worked on my machine" is not a test result. Write the exact command and the pass count.

| Who | What |
|---|---|
| Owner | Reads only the "could not verify" list and decides what is acceptable. |
| Developer | Writes the plan and the test scripts. |
| AI agent | Writes tests first when asked. Reports the real pass and fail counts, never rounded up. |

---

## Step 8. Plain-language report (सरल भाषा में रिपोर्ट) after every milestone

Template: `docs/templates/PROGRESS-REPORT.md`. Short, written for the Owner.

```
Milestone: <name>        Status: done / blocked / partly done
What you can now do:      <one or two plain sentences>
What changed:             <files, in plain words>
Tests:                    <command> -> <N passed, M failed>
What I could NOT check:   <honest list>
Problems found:           <what, and how it was fixed or what is still open>
Needs your decision:      <only if truly yours>
How to turn it off:       <the switch>
Next:                     <next milestone>
```

Rules: no jargon without a meaning; numbers must be real; "I could not check" is mandatory, even if the list is short.

| Who | What |
|---|---|
| Owner | Reads it. Replies "go on", or asks for a change. |
| Developer | Writes it for human milestones. |
| AI agent | Writes it at the end of every task. The main assistant spot-checks the claims. |

---

## Step 9. Production checklist

Before any real user sees the feature, tick every line of `docs/templates/PRODUCTION-CHECKLIST.md`. It covers:

| Area | Question to answer |
|---|---|
| Security | Is every route behind sign-in? Can user A read user B's data? Is every input cleaned and limited? |
| Privacy | Is any phone number, name or speech stored or logged? Is it in "Delete my account" and the data export? |
| Speed | Is it fast on a slow phone and Fast 4G? Is the app bundle still small? |
| Accessibility | Tap targets at least 44 px, named buttons, works in light and dark, reduced motion respected? |
| Failure paths | Offline, slow server, server error, expired session: what does the learner see? |
| Logs | Can we tell what went wrong without logging personal data? |
| Docs | `CHANGELOG.md`, `server/DEPLOY.md`, `.env.example`, the code map and the brief are updated. |
| Cost | What does one user cost per day? Is there a daily cap (see `server/usage.js`)? |
| Rollback | Can we turn it off in minutes? Can we go back to the old version? Is data safe either way? |

| Who | What |
|---|---|
| Owner | Signs the checklist off. |
| Developer | Does the checks. |
| AI agent | Runs the checks it can, marks the rest "not verified here". Never ticks a line it did not check. |

---

## Step 10. Rollout

Template: `docs/templates/ROLLOUT-PLAN.md`. Go in small steps. Never to everyone at once.

| Stage | Who sees it | How long | Move on when |
|---|---|---|---|
| 1. Internal | The team only (own phones, test accounts) | 1 to 2 days | No crash, checklist done |
| 2. Closed beta | A small invited group (for example 20 people) | About 1 week | Success number moving the right way, no serious bug |
| 3. 10% | A tenth of users | 3 to 7 days | Errors, cost and complaints are flat |
| 4. 100% | Everyone | Ongoing | Review at 2 weeks (Step 11) |

**The stop rule.** Write it BEFORE the rollout. For example: "Turn the switch off if crash reports double, or if more than 2 serious bug reports arrive in a day, or if daily AI cost per user goes above Rs X." One named person may press the switch (usually the Owner, by asking the developer). No debate at the moment of trouble. The rule decides.

Note: Bolo today has no way to show a feature to only 10% of users. For stage 3, decide how (for example a server switch that takes a percentage of accounts). If that is not built, say so and skip to a closed beta group. Mark this in the rollout plan.

---

## Step 11. Learn

Launching is not the end. Check whether the success number moved.

Where to look: the **admin panel** (`/api/admin`, page "Overview", card "App growth"). It shows accounts, sign-ins, daily active people, stickiness and day-1 / day-7 retention. See `app/server/DEPLOY.md` section 9a. Also use the System page (health), Reports (moderation load), and `client-errors.jsonl` (crash reports).

Honest limit: the admin panel has no event tracking for single features, minutes spoken, or AI cost per user (the verification report says so). If the success number needs data that is not collected, say so in the brief and build the counter as part of the feature.

At **2 weeks** after 100%, fill in `docs/templates/POST-LAUNCH-REVIEW.md`: the success number then and now, what surprised us, what to fix, keep, or drop. Update the brief status to `Learned`.

| Who | What |
|---|---|
| Owner | Leads the review and decides: keep, change, or switch off for good. |
| Developer | Brings the numbers and the bug list. |
| AI agent | Prepares the numbers and a plain summary. Does not decide. |

---

## Step 12. Definition of Done

A feature is done only when ALL are true:

- [ ] The brief's success number has a measured result (or a dated plan to measure it).
- [ ] Every milestone has a plain-language report.
- [ ] Tests pass (the real counts are written down) and "could not verify here" is written down.
- [ ] The production checklist is fully ticked or each open line has an Owner-accepted reason.
- [ ] The switch works on and off, and the off path is tested.
- [ ] `app/CHANGELOG.md`, `app/server/DEPLOY.md`, `app/.env.example`, `docs/CODE-MAP.md` and the brief are updated.
- [ ] The rollout reached the planned stage and the stop rule was never hit (or was handled).
- [ ] The post-launch review is written.
- [ ] The brief status says `Live` or `Learned`.

---

## Swimlane (who does what, step by step)

| Step | Owner | Developer | AI agent | Main assistant |
|---|---|---|---|---|
| 0 Big or small? | Decides | Checks rule | Applies rule | Asks if unsure |
| 1 Brief | Owns problem and success number | Checks feasibility | Drafts and reads back | Gets Owner's yes |
| 2 Understand | Answers questions | Reads code, lists risks | Reads code (read-only) | Merges findings |
| 3 Decide | Chooses | Gives options | Prepares options | Asks one question at a time |
| 4 Contract | Reads summary | Writes and owns | Drafts, never silently changes | Publishes it to all agents |
| 5 Split | Approves order | Draws split | Takes one milestone | Hands out disjoint files |
| 6 Switch | Knows the name | Adds and tests on/off | Adds as described | Verifies off works |
| 7 Test plan | Reads "not verified" list | Writes tests | Writes and runs tests | Re-runs key tests |
| 8 Report | Reads, replies | Writes | Writes plain report | Spot-checks claims |
| 9 Production checklist | Signs off | Checks | Checks what it can | Collects evidence |
| 10 Rollout | Presses go / stop | Flips switch | Prepares monitoring | Watches stop rule |
| 11 Learn | Leads review | Brings numbers | Summarises | Updates brief |
| 12 Done | Final yes | Final checks | Final docs | Closes the brief |

```mermaid
flowchart TD
    A[Idea] --> B{Step 0: big feature?}
    B -- no --> S[Just do it + CHANGELOG line]
    B -- yes --> C[1 Feature Brief]
    C --> G1{Owner says yes?}
    G1 -- no --> C
    G1 -- yes --> D[2 Understand first: code map, files, risks]
    D --> E[3 Decide: Decision Record]
    E --> F[4 Contract first]
    F --> H[5 Split into one-day milestones, disjoint files]
    H --> I[6 Build behind a switch]
    I --> J[7 Test plan written first, then tests]
    J --> K[8 Plain-language report]
    K --> L{More milestones?}
    L -- yes --> I
    L -- no --> M[9 Production checklist]
    M --> N[10 Rollout: internal, beta, 10%, 100%]
    N --> O{Stop rule hit?}
    O -- yes --> P[Turn the switch off, fix, restart rollout]
    P --> N
    O -- no --> Q[11 Learn: admin numbers, 2-week review]
    Q --> R[12 Definition of Done]
```

---

## How to work with AI agents here

These rules were learned the hard way in this project. They are short on purpose.

| # | Rule | Why |
|---|---|---|
| 1 | **Own files only.** Each agent gets a list of files it may edit and a list it must not touch. Anything else is read-only. | Past UI work (`app/DESIGN-BRIEF.md`) said: "edit ONLY the files assigned to you". Two agents on one file means lost work. |
| 2 | **One writer per file.** At any moment, one agent (or person) may write a given file. Shared files (`src/lib/*`, `src/components/*`, `App.tsx`, configs) are changed by the main assistant or by one named milestone. | No merge fights. |
| 3 | **Contract first.** Give every agent the same contract. If the contract looks wrong, the agent stops and reports. It does not invent. | Parallel work needs one truth. |
| 4 | **Ports for tests.** Each agent gets its own port (for example 8811 for the v5 backend tests via `QA_PORT`, 8899 for v6 tests, 8880 to 8889 for growth tests). The dev stack uses 8787 (API) and 5199 (web). Never reuse another agent's port. | Two servers on one port crash both tests. |
| 5 | **Never touch real data.** Tests use a fresh temp `DATA_DIR`. Never point a test at `app/data/` or a live server. Never send SMS to real numbers (the QA scripts refuse non-local servers without a demo number). | `data/` holds phone numbers. |
| 6 | **Never run git unless asked.** Agents do not commit, branch, reset or push. The Owner or the main assistant does that on request. | One bad `git` command can erase a day of work. |
| 7 | **Stop test servers by port.** When a test is done, stop the server you started, find it by its port, and stop only that process. Never kill "all node". | Do not kill someone else's server. |
| 8 | **Read-only verifiers.** A verification or review agent only reads and runs checks. It changes no product file. Its findings go to the report. | An independent check has to stay independent. |
| 9 | **The main assistant integrates.** Builders report; the main assistant merges the pieces, runs the whole test set on the combined result, and talks to the Owner. | Pieces that pass alone can fail together (see `app/qa/V5-REGRESSION.md`). |
| 10 | **Ask for a plain-language report.** Every agent ends with the report format of Step 8. | The Owner must be able to follow. |
| 11 | **Spot-check claims yourself.** After an agent says "done, 42/42 pass", re-run one or two checks, or read the changed lines. The Verification report did this for four findings. | AI reports can be confident and wrong. |
| 12 | **Keep behaviour; change only what was asked.** No drive-by refactors, no new dependencies without a decision, no fake data to fill a gap. | Small diffs are easy to review and undo. |
| 13 | **Say what was not verified.** "Simulated AI replies" prove a screen, not the AI. Write that down. | Honesty keeps trust. |

Use `docs/templates/AGENT-TASK-PROMPT.md` for every agent task. The Claude Code skill `.claude/skills/feature-workflow/SKILL.md` makes an AI assistant follow this playbook.

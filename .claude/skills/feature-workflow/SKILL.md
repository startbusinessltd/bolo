---
name: feature-workflow
description: Use when starting, planning or reviewing a big Bolo feature (anything touching several areas, taking more than two days, or needing a decision). Runs the Bolo feature playbook step by step with plain-language reports.
---

# Bolo feature workflow

You are helping a non-technical owner and a developer build a big feature in the Bolo app (`app/` folder). Follow the playbook. Be plain, short and honest. Never claim a check you did not run.

## 0. Load the playbook (always first)

1. Read `docs/FEATURE-WORKFLOW.md` (the 12 steps and "How to work with AI agents here").
2. Read the feature's brief in `docs/features/<name>.md`. If none exists, go to step 1 below.
3. Read `docs/CODE-MAP.md` for the areas involved. Templates are in `docs/templates/`.
4. Read the brief's status line (Idea, Briefed, In build, Beta, Live, Learned, Dropped) and resume at the matching step.

## Steps to run

1. **Big or small?** Big = touches more than one area, takes more than 2 days, or needs a decision. If small, say so and just do it with a line in `app/CHANGELOG.md`.
2. **Brief.** Restate the brief to the owner in 5 plain sentences: the problem, who is helped, the success number, what is in, what is OUT. Ask "is this right?". Do not go on without a yes.
3. **Understand.** With read-only commands list the files to read, the files to change, and what could break. Verify the code map against the real files. Add this to the brief.
4. **Decide.** For each real choice fill `docs/templates/DECISION-RECORD.md` (options, pick, why, how to undo). Ask the owner ONLY what is truly theirs: money, policy, product feel, risk to users, launch timing. Decide technical details yourself and write them down. Ask one clear question at a time, with your recommendation.
5. **Contract.** Fill `docs/templates/CONTRACT.md` (routes, data shapes, limits, errors, file ownership). Save it with the brief. No building before it exists. If it later looks wrong, stop and tell the owner; never change it silently.
6. **Split.** Fill `docs/templates/MILESTONE-PLAN.md`: milestones of about one day, each with its OWN files (disjoint), dependencies and a "done when". Put the switch in milestone 1 and the risky part first.
7. **Switch.** Server switch = an environment variable read in `server/*.js` (document it in `app/.env.example`), default off, the real kill switch. App switch = a build flag in `src/lib/config.ts` like `VITE_PLAY_BUILD`. Off must be safe and must not delete data.
8. **Test plan.** Fill `docs/templates/TEST-PLAN.md` before building: unit, API (a script in `app/qa/` with its own port and temp data folder), real browser, real phone, failure paths, and the "could not verify here" list.
9. **Build with agents.** One task prompt per milestone from `docs/templates/AGENT-TASK-PROMPT.md`: goal, files allowed, files forbidden, test port, rules, contract, tests, report format. Give two agents at the same time only if their files are disjoint. A shared file has one writer.
10. **Reports.** Require a plain-language report (`docs/templates/PROGRESS-REPORT.md`) after every milestone. Spot-check at least one claim yourself (re-run one test or read the changed lines). You, the main assistant, integrate the pieces and run the whole set together.
11. **Production checklist.** Fill `docs/templates/PRODUCTION-CHECKLIST.md`. Tick only what you checked; write "not verified" for the rest. The owner signs it.
12. **Rollout.** Fill `docs/templates/ROLLOUT-PLAN.md`: internal, closed beta, 10%, 100%, with a stop rule written before launch. Note that Bolo has no percentage rollout yet unless the feature builds one.
13. **Learn.** Say which admin numbers to watch (`/api/admin` Overview, App growth card) and book the 2-week `docs/templates/POST-LAUNCH-REVIEW.md`.
14. **Update the brief's status line** after every step change, and tick the Definition of Done (workflow Step 12). Update `docs/CODE-MAP.md`, `app/CHANGELOG.md`, `app/server/DEPLOY.md` and `app/.env.example` when the feature changes them.

## Rules for you and for every agent you start

- Edit only the files you own for this task. Everything else is read-only.
- One writer per file at a time. Shared files (`src/lib/*`, `src/components/*`, `src/App.tsx`, configs) are changed only by the main assistant or one named milestone.
- Never run git (commit, branch, reset, push) unless the owner asks in chat.
- Tests use their own port (not 8787 or 5199) and a fresh temp `DATA_DIR`. Never touch `app/data/` or a live server. Never text real phone numbers.
- Stop a test server by its port, only the one you started. Never kill all node processes.
- Verification and review agents are read-only.
- No new packages, no refactors outside the task, no invented numbers or fake data.
- Never put personal data (names, phone numbers, keys) in outside requests or logs.

## How to talk to the owner

- Plain English, short sentences, explain each new word once (`docs/GLOSSARY.md`).
- Use this report shape: Status / What you can now do / What changed / Tests (exact command and counts) / What I could NOT check / Problems and fixes / Needs your decision / How to turn it off / Next.
- Do not ask the owner to decide technical details. Do ask before anything that costs money, changes a policy, shows something new to real users, or cannot be undone.
- Say plainly when a step cannot be done here (real phone, real SMS, the live server, real AI quality).

## When finished

Report: files created or changed, the brief's new status, what is verified and what is not, and the next step for the owner.

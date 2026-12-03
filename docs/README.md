# Bolo docs

Start here. This folder is the team's shared memory: how we build big features, a map of the code, and one brief per feature.

## What is in this folder

| Path | What it is | Read it when |
|---|---|---|
| `FEATURE-WORKFLOW.md` | The main playbook: idea to launch to learning, 12 steps, who does what. | You start or review a big feature. |
| `CODE-MAP.md` | A map of the code: screens, store, server modules, data files, tests, build scripts. | You are new, or need to find where something lives. |
| `WORKED-EXAMPLE.md` | The finished "cloud saving" feature retold through every step. | You want to see the playbook on a real feature. |
| `GLOSSARY.md` | Plain meanings of 51 project words (including the database words). | A word is new to you. |
| `templates/` | Ready-to-copy templates: brief, decision record, contract, milestone plan, test plan, agent prompt, progress report, production checklist, rollout plan, post-launch review. | You reach that step of the playbook. |
| `decisions/` | Finished Decision Records (ADRs), indexed in `decisions/README.md`. First one: MySQL as the database. | You wonder why something was chosen, or want to revisit it. |
| `features/` | One brief per feature (written by the team; each has a status line). | You pick up a feature. |

Other places: `app/README.md` (run and build), `app/server/DEPLOY.md` (put the server online, admin panel, moderation), `app/CHANGELOG.md`, `app/.env.example` (server settings), `Bolo-Verification/REPORT.md` next to the repo folder (the full verification report and the "wow" roadmap), and the AI skill `.claude/skills/feature-workflow/SKILL.md`.

## How to find things

- "Where is the code for X?" Open `CODE-MAP.md`, then search the folder named there.
- "What is feature Y and where is it up to?" Open `features/<name>.md` and read the status line.
- "How do I write a brief, contract or report?" Copy the file from `templates/`.
- "What does this word mean?" `GLOSSARY.md`.
- "How do I turn a feature off?" The brief and the rollout plan name its switch.

## How we work (10 lines)

1. A big feature touches several areas, takes more than 2 days, or needs a decision. Small changes just go in `CHANGELOG.md`.
2. Write a one-page **Feature Brief** (फ़ीचर ब्रीफ़) first: the problem, who is helped, one success number, what is IN and what is OUT.
3. Read the code and write down what could break before you decide anything.
4. Write a short Decision Record for every real choice. The Owner decides what is about money, policy or product feel.
5. **Contract first** (पहले समझौता): write the exact data and API shapes before building, so many people or agents can work at once.
6. Split into one-day milestones. Each owns its own files. One writer per file.
7. **Build behind a switch** (स्विच के पीछे बनाओ): default off, with a server-side off we can flip in minutes.
8. Write the test plan before the code. Say honestly what could not be verified.
9. After every milestone, a **plain-language report** (सरल भाषा में रिपोर्ट). Check claims yourself.
10. Production checklist, then roll out in steps (internal, closed beta, 10%, 100%) with a stop rule, then review after 2 weeks. If it goes wrong, **rollback** (वापस लो): switch it off.

## Rules that never change

- Never use real user data in tests. Never run git unless the Owner asks. Never edit files you do not own.
- Every number in a report must be real. "Not verified" is an allowed and expected answer.

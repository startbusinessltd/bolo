# Prompt for a coding agent (copy, fill in, send)

A good prompt is short, exact and has hard limits. Use these headings in this order.

## Goal
<One or two plain sentences. What exists after this task that does not exist now?>

## Read first (do not skip)
- `docs/FEATURE-WORKFLOW.md` (section "How to work with AI agents here")
- The brief: `docs/features/<name>.md`   The contract: <path>
- Code to understand: <paths>

## Files you may create or edit (ONLY these)
- `<path>`
- `<path>`

## Files you must NOT touch
- Everything else. Especially shared files: `src/lib/*` (unless listed above), `src/components/*`, `src/App.tsx`, configs, `server/index.js` (unless listed above).
- Real data in `app/data/`.

## Ports and servers
- Your test API port: <e.g. 8811>. Use a fresh temp DATA_DIR. Do not use 8787 or 5199.
- Stop only the server you started, found by its port.

## Rules
- Do not run git. Do not install new packages. No fake data or invented numbers.
- Keep existing behaviour; change only what this task says.
- Obey the contract exactly. If it looks wrong, stop and say so in the report.
- The feature must be behind the switch <name>, default off.

## The contract (paste the relevant part, or give the path)
<routes and shapes>

## Tests to write and run
- <file and command>; report the real pass and fail counts.
- Also run: `npx tsc --noEmit` (app) or the existing suite <name> to prove nothing else broke.

## Report format (plain language, for a non-technical owner)
Milestone / Status / What you can now do / What changed (files) / Tests (command and counts) / What I could NOT check / Problems found and fixes / Needs the Owner's decision / How to turn it off / Next.

Example (Bolo): "Goal: the server keeps one saved document per account. Files allowed: `server/userdata.js`, `qa/v6-userdata.mjs`. Forbidden: `src/*`. Port 8899. Contract: GET/PUT `/api/me/data`."

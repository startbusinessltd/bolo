# Decision: <one-line question>

**Date:** <yyyy-mm-dd>   **Decided by:** <Owner / Developer>   **Feature:** <brief path>   **Status:** Proposed | Accepted | Replaced

## The question
<What must be chosen, and why now?>

## Options
| Option | What it means | Good | Bad / cost |
|---|---|---|---|
| A | | | |
| B | | | |
| C (do nothing) | | | |

## The pick
<Option X.>

## Why
<Two or three plain sentences. Name what we give up.>

## How to undo it
<The exact steps to go back, and what happens to data.>

## Review date
<When do we check this was right?>

Finished records go in `docs/decisions/` (index: `docs/decisions/README.md`); a real one is `ADR-001-database-mysql.md`.

Example (Bolo): "Where to keep the learner's saved document? A: JSON file (`userdata.json`) like the other data. B: a database. Pick A: few users now. Limit: 600 KB per account. Undo: export the file and import it elsewhere. Review: before many thousands of users (see `server/DEPLOY.md` section 8)."

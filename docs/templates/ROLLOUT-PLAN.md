# Rollout plan: <feature>

**Switch(es):** <server env var / app build flag>   **Who may flip it:** <name>   **How long it takes to turn off:** <minutes>

## Stages
| Stage | Who sees it | How chosen | Start | Move on when |
|---|---|---|---|---|
| 1 Internal | team phones, test accounts | by hand | | checklist done, no crash |
| 2 Closed beta | about <n> invited people | invite list / test numbers | | success number moves the right way, no serious bug |
| 3 10% | a tenth of users | <how? If not built, say so> | | errors, cost, complaints flat for <days> |
| 4 100% | everyone | switch on | | 2-week review |

## Stop rule (decided BEFORE launch)
Turn the switch off if ANY of these happens:
- <e.g. crash reports more than double>
- <e.g. more than 2 serious bug reports in a day>
- <e.g. AI cost per user above Rs X a day>

## What we watch (admin panel and logs)
| Signal | Where | How often |
|---|---|---|
| Daily active, stickiness, D1/D7 retention | `/api/admin` Overview, App growth card | daily |
| Crash reports | `<DATA_DIR>/client-errors.jsonl` | daily |
| Reports and pauses | `/api/admin` Reports | daily |
| Health | `/api/health`, admin System page | every few minutes (uptime monitor) |

## Message to users (if any)
<plain words>

## Rollback steps
1. <set the switch off and restart the server: see `server/DEPLOY.md` section 7>
2. <check health>
3. <tell the Owner>

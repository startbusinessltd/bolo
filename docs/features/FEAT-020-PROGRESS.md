# FEAT-020 progress: production operations (tooling built, live server not yet done)

Status: **In progress.** The deploy, backup, restore and check tools are built in `deploy/`. TURN is not installed and not yet deployed on the server. The live server still runs older Bolo 1.2.0 code. Brief: `FEAT-020-production-operations.md`. Date: 2026-12-04 (commit 2e6d104).

## 1. In plain words
- The tools to keep the server running are written: one command to deploy, one to back up, one to restore, one to check the live server.
- Nothing new has been switched on on the live server yet. The owner's read-only check (2026-12-03) found the live site is the old 1.2.0 code, so it needs a deploy.
- Calls on mobile data still need the TURN relay. The kit is written, but it is not installed.

## 2. What was built
| Part | File | What |
|---|---|---|
| Live check (read-only) | `deploy/check-live.mjs` | Shows the version and health flags of a server. Changes nothing. |
| Checklist | `deploy/CHECKLIST.md` | Step-by-step "is the server set up right" list (milestone M1). |
| Deploy with rollback | `deploy/deploy.sh` | New release folder from a git tag, start check, switch, health check, rollback to the previous release if health fails. `--dry-run` available. |
| Promote guide | `deploy/PROMOTE.md` | How to move a tested version from staging to production. |
| Backup | `deploy/backup.sh`, `backup.cron`, `backup.env.example` | Encrypted backup of the JSON data folder (restic or tar), writes `.last-backup`. Covers JSON files only, not a database. |
| Restore | `deploy/restore.sh`, `deploy/RESTORE.md` | Restores only into a new empty folder. The runbook is written. |
| Restore drill | `deploy/restore-drill.mjs` | Throwaway end-to-end backup and restore test on your own computer. |
| TURN kit | `deploy/turn/README.md` | Guide for the voice-call relay. Not installed. |
| CI | `.github/workflows/ci.yml` | Typecheck, build and server tests on each pull request. |
| Ops guide | `app/server/OPS.md` | Alerts, uptime monitor and AI cost card guide. |

## 3. Milestones
| # | Milestone | Status |
|---|---|---|
| M1 | Check the live server | In progress. Owner checked the outside (2026-12-03): live code is 1.2.0 (no cloud saving, no new admin panel). Server-side items in `CHECKLIST.md` section C still to tick. |
| M2 | TURN installed and tested on two phones on mobile data | Not started on the server. Kit is ready in `deploy/turn/`. |
| M3 | Nightly backup scheduled and restore drill passed | Tools built. Not yet scheduled on the server, and no drill run there. |
| M4 | Uptime monitor and alert channel | Not started (guide in `app/server/OPS.md`). |
| M5 | `deploy.sh` with health check and rollback, run twice | Script built. Not yet run twice on a real server. |
| M6 | Cost dashboard and daily spend alert | Not started (needs FEAT-003, which is done). |

## 4. Not tested here
Everything on the live server: the deploy, the backup schedule, the restore drill, TURN reachability on mobile data, and alert delivery to a person.

## 5. Still to do (in order)
1. Run `node deploy/check-live.mjs https://bolo.bsoft.ltd --label=staging` and tick `deploy/CHECKLIST.md` section B and C with the owner.
2. Deploy current code to staging with `deploy/deploy.sh <tag> --env staging`. Fixes the 1.2.0 gap.
3. Install TURN from `deploy/turn/README.md`; test with two phones on mobile data (M2).
4. Schedule `deploy/backup.sh`, then run the restore drill and write the date in the checklist (M3).
5. Owner decisions still open: hosting, who is on call, alert channel, backup place, TURN host.

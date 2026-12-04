# FEAT-020: Production operations: deploy pipeline, TURN server, monitoring and alerts, backups with tested restore, cost dashboard

| | |
|---|---|
| **ID** | FEAT-020 |
| **Status** | In progress — tooling built (deploy, backup, restore drill, check-live, TURN kit, CI); TURN not installed and not yet deployed on server (2026-12-04) |
| **Effort** | M (about 5-8 working days; the beta-blocking part, deploy check + TURN + backup test, about 2-4 days) |
| **Priority** | **Do first.** The verification report lists these as conditions for even the closed beta (B5a) and as launch blockers (B5b). Nothing else matters if the app is down or a call cannot connect. |

## 1. In one minute
- This is the "keep the shop open" work: a repeatable deploy, a relay server so voice calls connect on mobile data, alerts when something breaks, backups you have actually restored once, and a screen that shows AI spending.
- Users care: the app is up, calls connect, their progress is never lost.
- The business cares: one outage, one lost database, or one surprise AI bill can end a small launch.

## 2. The problem today
- Deploy is manual. `app/server/DEPLOY.md` documents one Linux server: install, `systemd` service `bolo`, nginx with a WebSocket block for `/api/ws`, certbot, `coturn`, a nightly `restic` backup, an uptime check, and "after a deploy" steps. There is no CI file in the repo (no `.github` folder; there is a `.git` folder). Android builds use local PowerShell scripts (`build-aab.ps1`, `build-apk.ps1`).
- **Live server state is unverified.** The report says "the live server's deploy state is unchecked" and "the live server older than the repo" is risk #10. Production start refuses missing secrets (exit 1): `AUTH_SECRET` (32+ chars), `FAST2SMS_API_KEY`, `TRUST_PROXY` (verified in `DEPLOY.md`; report A8).
- **TURN:** `/api/rtc/config` hands out STUN (Google) and TURN only when `TURN_URLS` and `TURN_SECRET` are set. No TURN server is installed (report risk #6: calls fail on many mobile networks; audio over mobile networks was not verifiable).
- Monitoring: `GET /api/health` shows booleans (`llm`, `stt`, `mithi`, `auth`, `sms`); with `HEALTH_KEY` it adds speech-cache and community counters. The admin System page shows tiles, uptime, queue, live calls, accounts and data file sizes. Alerts: `MOD_WEBHOOK_URL` (a chat webhook) only for moderation events, and it is unset by default. No uptime monitor is wired. Crash reports from phones go to `client-errors.jsonl` (about 2 MB then rotated).
- Backups: the documented nightly `restic` job (14 daily + 4 weekly kept) is not verified to be running, and a restore has never been tested (report B3). Files also keep a `.bak` copy made at each start. The repo now has `deploy/backup.sh` (restic or tar mode, encrypted, writes `.last-backup`), `deploy/backup.cron`, `deploy/backup.env.example`, `deploy/restore.sh` (restores only into a new empty folder) and `deploy/restore-drill.mjs` (a throwaway end-to-end drill); these cover the **JSON data files** that exist today, not a database.
- Cost: caps per user per day (`DAILY_CHAT=400`, `DAILY_STT=400`, `DAILY_TTS=1200`, `DAILY_OTHER=150`) exist, but nothing totals AI spend or shows cost per user (needs FEAT-003).
- Android: D1 (dark window forced) and D6 (version string 1.0.4 vs package 1.2.0) are being fixed separately.

## 3. What the user will see
Nothing new, which is the point: calls connect on mobile data, the app does not go down, and an incident is fixed in minutes instead of hours. The owner sees:
- A phone alert (SMS, WhatsApp or chat) when the API is down, the disk is almost full, or AI errors spike.
- An admin card "AI cost today / this month".
- A one-page "how to restore" that someone other than the developer has followed.

## 4. How it works (explained simply)
**Analogy:** a restaurant's fire exits, fridge thermometer and spare keys. Boring until the day you need them.

**Technical shape (small pieces, each independent)**
1. **Deploy script** `deploy/deploy.sh` (new): pull the tag, `npm ci --omit=dev`, build the web assets, restart `bolo`, call `/api/health`, roll back to the previous folder if health fails. Run by hand first; add a CI job later (GitHub Actions: typecheck, server suites, build).
2. **TURN:** install coturn as in `DEPLOY.md` section 4 on a small VPS with a public IP; set `TURN_URLS` and `TURN_SECRET`; test with a trickle-ICE page and with a real phone on mobile data.
3. **Monitoring:** external uptime check on `/api/health` every 1-5 minutes (UptimeRobot, Better Stack or healthchecks.io are named in `DEPLOY.md`); disk, memory and process alerts from the hosting provider; log shipping optional. Alert channel: the existing `MOD_WEBHOOK_URL` style webhook is reused for ops alerts (a new `OPS_WEBHOOK_URL` is cleaner).
4. **Backups:** schedule the `deploy/backup.sh` job (restic or tar), then do a **restore drill**: restore into a fresh folder with `deploy/restore.sh`, start a second API on another port with `DATA_DIR` pointing there, log in with a test account, check the admin numbers (`deploy/restore-drill.mjs` automates this on throwaway data). Repeat monthly.
   **When FEAT-002 (MySQL) lands, the backup grows a database part** (not built yet; the JSON-file part above stays until M6 of FEAT-002 switches JSON writes off):
   - *Logical dump, the baseline:* `mysqldump --defaults-extra-file=/etc/bolo-mysql-backup.cnf --single-transaction --routines --triggers --events --default-character-set=utf8mb4 --no-tablespaces bolo | gzip` run by `backup.sh` into the same private stage folder, so the dump is encrypted and kept 14 daily + 4 weekly with the rest. `--single-transaction` gives a consistent picture of InnoDB tables without locking the app. The password lives only in the `.cnf` file (mode 600), never on the command line. Add `--source-data=2` (MySQL 8.0.26+; `--master-data=2` on older versions and on MariaDB) to write the binary-log position into the dump. **MariaDB:** the tool is `mariadb-dump`; `--set-gtid-purged` does not exist there.
   - *Point-in-time recovery:* switch on binary logs (`log_bin`, `binlog_expire_logs_seconds=604800`, 7 days) and copy them off the server (`mysqlbinlog`/rsync) at least hourly. To restore "to 14:32": restore the last dump, then replay `mysqlbinlog --start-position=<from the dump> --stop-datetime="2026-12-10 14:32:00" binlog.000123 binlog.000124 | mysql`. Times in binary logs follow the server time zone, which we set to UTC.
   - *Bigger data or faster restores:* Percona XtraBackup (MySQL; `mariabackup` for MariaDB) takes a physical hot copy. Not needed until the dump takes too long (a guess: beyond a few tens of GB).
   - *Managed service:* use its automatic snapshots and point-in-time restore feature, and still keep a nightly logical dump off the provider (another account or region), because a snapshot in the same account can be lost with the account. Check what the vendor offers and costs.
   - *Restore drill (extended):* restore the newest dump into a scratch database (`CREATE DATABASE bolo_restore CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; mysql --default-character-set=utf8mb4 bolo_restore < dump.sql`), run `server/tools/verify-migration.js` style counts against it, start a second API pointed at it with `MYSQL_URL` and log in with a test account, then drop the scratch database. Monthly. The restore into the live database is never done by a script; a person does it, after a fresh dump of the broken state.
5. **Cost dashboard:** from FEAT-003 `ai_use` events and a price table; shown in the admin System or Product tab; plus a daily threshold alert.

| Item | Detail |
|---|---|
| New files | `deploy/deploy.sh`, `deploy/RESTORE.md` (a short runbook), optional `.github/workflows/ci.yml` |
| New env | `OPS_WEBHOOK_URL`, `AI_COST_*` price table (with FEAT-003) |
| Ports | TURN: UDP+TCP 3478, TCP 5349, UDP 49152-65535 (from `DEPLOY.md`) |
| Health | `/api/health` public flags; add `disk`, `db` (MySQL reachable, migrations applied), `lastBackupAt` flags later (keep them out of the public answer) |

## 5. Decisions the OWNER must make
1. **Where do we host?** The report did not check the live server. Decide: one VPS (cheap, you maintain it) or a managed platform (costs more, less upkeep). Recommended for now: one VPS in India plus a managed MySQL later (FEAT-002; cloud vendors, names and prices are general knowledge and must be checked). Money: unknown, ask hosting quotes.
2. **Who is on call?** Name a person who gets the alerts and who can restart or roll back. (Moderation also has no named owner: report risk #7.)
3. **Alert channel:** SMS, WhatsApp, or chat. Recommended: a chat channel plus one SMS for "API down".
4. **Backup location and encryption** (the data folder holds phone numbers; `DEPLOY.md` says to send it only to a place you control, encrypted). Recommended: an object storage bucket in India with `restic` encryption; keep the password in a password manager.
5. **TURN host:** the same server or separate? Recommended: separate small server (it relays audio and is bandwidth heavy).

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | Check the live server: version, `NODE_ENV=production`, health, admin key set, secrets present; write down findings | A checklist with every item ticked or a fix list | docs only (`deploy/CHECKLIST.md`) | **Yes (beta-blocking)** |
| M2 | TURN installed and tested on two phones on mobile data | A two-account call connects with Wi-Fi off on both | server config, `/etc/bolo.env`, `DEPLOY.md` notes | **Yes (beta-blocking)** |
| M3 | Nightly backup scheduled and a **restore drill** passed; runbook written | A second person restores the data and logs in | `deploy/RESTORE.md`, cron file | **Yes (beta-blocking)** |
| M4 | Uptime monitor and alert channel; disk and memory alerts | A deliberate stop of the service sends an alert within 5 minutes | hosting settings, `OPS_WEBHOOK_URL` | No |
| M5 | `deploy.sh` with health check and rollback, run twice successfully | Deploy takes under 5 minutes and a bad build rolls back by itself | `deploy/deploy.sh` | No |
| M6 | Cost dashboard and daily spend alert | Admin shows AI cost per day and per active user; alert fires in a test | `server/admin.js`, `adminui.js` (needs FEAT-003 M4) | No |

## 7. The first small step (one week)
- M1, M2 and M3 in that order. These are the report's "2-4 days" of closed-beta conditions together with the legal pages (outside this brief).

## 8. Test plan
- TURN: use a trickle-ICE test page and a real two-phone call on mobile data; test with a firewall that only allows 443 (`turns:` on 5349 may need 443; unverified).
- Backup: the restore drill is the test. Also corrupt a copy of a data file and check the server refuses to start with the documented message (this behaviour is verified in the code: `load()` in `store.js`).
- Deploy: break the build on purpose; check the rollback.
- Alerts: stop the service; fill a test disk; confirm the message reaches a human.
- Cannot be verified here: everything on the live server; TURN reachability; alert delivery.

## 9. Risks and how to undo
- A bad deploy: rollback step in `deploy.sh`, previous release folder kept.
- TURN misconfiguration opens a relay to the world: `use-auth-secret`, `denied-peer-ip` ranges and `total-quota` from `DEPLOY.md`; monitor bandwidth.
- Backups that contain phone numbers leak: encryption and a short retention (14 + 4 weeks); document in the privacy policy that deleted accounts age out of backups.
- Alert fatigue: only alerts someone must act on.
- Rollback of this feature: not applicable; each piece is independent.

## 10. Production checklist
- Security: `/etc/bolo.env` mode 600, root-owned; SSH keys only; firewall rules; admin key 16+ characters (the admin switches off otherwise); keep `.secret` or `AUTH_SECRET` safe.
- Privacy/DPDP: backup retention and deletion statement; logs contain no phone numbers (the code logs masked numbers or none; keep it so); access to the admin is logged (`admin-access.jsonl`).
- Cost: hosting, TURN bandwidth, monitoring tools, backup storage; AI spend caps.
- Performance: nginx timeouts for `/api/ws` already 3600 s; load test before launch (the report did not).
- Accessibility: not applicable.
- Failure paths: a runbook for "API down", "AI provider down", "SMS not arriving", "disk full", "restore".

## 11. How we will know it worked
- Metrics: uptime percentage (target 99.5 percent for beta; a guess), time to detect an outage (under 5 minutes), restore drill passes monthly, call connect rate on mobile data, AI cost per day versus the budget.
- Admin panel: System page shows service tiles and uptime now; **call connect success, backup age and AI cost are not available yet**.

## 12. Dependencies
- Needs first: none. FEAT-002 (MySQL) adds a database dump (`mysqldump`) and binary logs to the backup method. FEAT-003 provides cost data. FEAT-001 and FEAT-013 rely on a good server and TURN.

## 13. Open questions
- Where does the live API run today, and which version?
- Is the Mithi speech server on the same box? Its failure would silence Kai (the app falls back to the phone voice for unsupported languages only).
- Does anyone currently receive the moderation webhook?

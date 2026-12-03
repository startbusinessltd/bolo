# Decision: Which real database should Bolo use when it leaves the JSON files?

**Date:** 2026-12-03   **Decided by:** Owner (product owner)   **Feature:** `docs/features/FEAT-002-mysql-database.md`   **Status:** Accepted

## The question
Bolo keeps all user data in JSON files read and rewritten by one Node process (`app/server/store.js`). `DEPLOY.md` section 8 already says a real database is needed "before many thousands of users", and the verification report names data loss and the one-process limit as risk #8. Which database do we move to, and do we move at all? Earlier documents (written before this decision) named a different database (option C below); the original business plan had listed MySQL.

## Options
| Option | What it means | Good (for this project) | Bad / cost (for this project) |
|---|---|---|---|
| A. MySQL 8.x (InnoDB, utf8mb4) | The classic, very widely used database. Run it ourselves or buy a managed service. | Matches the original business plan. Very common in India and with hosting providers; many people can administer it; managed offers from every big cloud and many local hosts. Fast for our simple reads and writes. `mysqldump`, binary-log point-in-time recovery and replicas are well understood. `INSERT ... ON DUPLICATE KEY UPDATE` fits our "increment a counter" and "get or create" needs. | Table changes cannot be undone inside a transaction (a failed migration can be half applied). No `RETURNING` clause. `JSON` fields cannot be indexed directly (use generated columns). Character-set and collation pitfalls (`utf8` vs `utf8mb4`). No partial indexes. |
| B. MariaDB 10.6+ | A community fork that is mostly compatible with MySQL. | Free of one vendor; some hosts offer it by default. Same tools mostly work. | `JSON` is only text with a check; no `utf8mb4_0900_ai_ci`; a few SQL and tool differences (for example `mariadb-dump` options, the `VALUES()` form of upsert). Keeping both means testing on both. Kept as a **compatible fallback**, not the target. |
| C. PostgreSQL | The other major open-source database. | Technically very strong: real `jsonb` indexing, `RETURNING`, partial indexes, table changes inside transactions, rich features if we later need maps, search or heavy analytics. Equally available as a managed service. For Bolo's plain tables it would have worked well too. | Not what the owner chose and not in the original plan; the team and hosting contacts are more familiar with MySQL; its extra power is not needed for the first years. All earlier drafts written for it had to be redone (this change). |
| D. Stay on files (do nothing) | Keep JSON files and `store.js`. | Zero work, zero cost; fine for a small closed beta. | Whole-file rewrites, one process, no real queries, data-loss and scale risk (#8), analytics (FEAT-003) and leagues (FEAT-017) stay hard. Not acceptable for a public launch. |

## The pick
**Option A: MySQL 8.x with InnoDB and `utf8mb4`.** Owner decision on **2026-12-03**. SQL and tools are kept compatible with **MariaDB 10.6+** where practical (Option B is the fallback if a host only offers it); the known places where they differ are listed in FEAT-002.

## Why
The owner chose it, it was in the original business plan, and for Bolo's simple tables (users, progress, daily counters, one JSON document per account, an event log) MySQL does everything we need and is easy to hire for, host and back up. We give up option C's extra features (in-place `jsonb` indexing, transactional table changes, `RETURNING`), and we accept MySQL's habits (strict `sql_mode` to be kept on, `utf8mb4` everywhere) by writing them into the migrations, the settings checklist and the tests.

## Consequences
- Good: one well-known database, standard backup tools (`mysqldump`, binary logs, snapshots), cheap managed options, a clear upgrade path (bigger instance, replica).
- Cost: someone must administer it (decision 7 of FEAT-002); a managed service costs money every month (prices must be checked with vendors; none are assumed in the docs).
- Migrations: one table change per file, a dump before each run, because MySQL cannot roll a table change back.
- Backups change: FEAT-020 adds a `mysqldump` step to `deploy/backup.sh` and a database part to the restore drill; the JSON-file backups that exist today stay until FEAT-002 M6.
- Time: all times stored in UTC (`DATETIME(3)`); the India day logic stays in the app (`dayOf()` in `progress.js`).
- Privacy: account erasure must cover every table; old dumps and binary logs age out and a short `deleted_accounts` list replays erasures after a restore.
- Documents: FEAT-002 was rewritten and renamed (`FEAT-002-mysql-database.md`); FEAT-003, FEAT-010, FEAT-011, FEAT-013, FEAT-015, FEAT-017, FEAT-020, the glossary, code map and indexes were updated.

## How to undo it
- **Before the switch (FEAT-002 M1 to M5):** set `DB_MODE=json` and restart. JSON files are still written (dual write) and stay the source of truth; nothing is lost. Delete the MySQL tables when you like.
- **After the switch (M6):** restore the last dump (plus binary logs) into MySQL and keep running, or export every table to JSON with a script written for that day (a reverse of `server/tools/import-json.js`) and go back to files. The old JSON copy is kept 30 days (suggested) after the switch.
- **To change database product later (for example to option C):** the repository layer (`server/repo/`) hides SQL from the routes, so only that layer, the migrations and `db.js` change; data moves with an export/import script and a verification run, the same way as this migration. Plan about 2-3 weeks (a guess).

## What this changes in the code (suggestions; names are not final)
| Area | Change |
|---|---|
| New module `app/server/db.js` | `mysql2` promise pool, `query()`, `tx(fn)` with one retry on deadlock, `health()`, migration runner (`umzug`, ledger table `schema_migrations`) |
| New folder `app/server/repo/` | one repository per store: `users.js`, `profiles.js`, `progress.js`, `userdata.js`, `usage.js`, `activity.js`, `calls.js`, `moderation.js`; each with a JSON and a MySQL implementation behind one interface |
| New folder `app/server/migrations/` | `001_users.sql`, `002_usage_activity.sql`, ... numbered, one change each |
| New folder `app/server/tools/` | `import-json.js` (dry-run, `--apply`), `verify-migration.js` (counts and checksums) |
| Changed modules | `usage.js`, `activity` code in `admin.js`, `auth.js`, `community.js`, `progress.js`, `userdata.js` (the 409 rule becomes `UPDATE ... WHERE rev = ?`), `account.js` (erasure in every table), `moderation.js`, `modcore.js`, `index.js` (`/api/health` gets a `db` flag, 503 when the DB is down) |
| `package.json` | add `mysql2` and `umzug` |
| Settings (`.env.example`, `/etc/bolo.env`) | `DB_MODE=json` (`json`, `dual`, `mysql`); `DB_STORES=usage,activity` (which stores follow `DB_MODE`); `MYSQL_URL=mysql://bolo_app:CHANGE_ME@127.0.0.1:3306/bolo`, or `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`; `MYSQL_POOL_MAX=10`; `MYSQL_SSL_CA` (path to the provider's CA file); `MYSQL_CONNECT_TIMEOUT_MS=5000`. Placeholders only: real values live in `/etc/bolo.env` (mode 600), never in the repo or in chat |
| Backups (`deploy/`) | `backup.sh` gains a `mysqldump` step and its own settings file `/etc/bolo-mysql-backup.cnf` (mode 600); the restore drill gets a database part (FEAT-020) |
| Server settings (MySQL itself) | `character_set_server=utf8mb4`, `collation_server=utf8mb4_unicode_ci`, `default_time_zone='+00:00'`, strict `sql_mode`, `max_allowed_packet` at least 16M, `log_bin` on, `binlog_expire_logs_seconds=604800` |
| Docs still to update when code ships | `app/server/DEPLOY.md` (database section, backups), `app/README.md`, `app/CHANGELOG.md` |

## Review date
Before public launch, and again when the app passes about 10,000 active users or the first managed-service bill arrives, whichever is first. Questions then: is the instance size right, is the restore drill passing monthly, do we still need MariaDB compatibility.

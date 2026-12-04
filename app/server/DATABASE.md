# The database (MySQL) - a plain guide

FEAT-002. Decision: MySQL 8 (`docs/decisions/ADR-001-database-mysql.md`). Brief: `docs/features/FEAT-002-mysql-database.md`.

## In one minute
- Today every piece of user data lives in JSON files in `DATA_DIR`. That still works and is still the default.
- The server now has a **database layer** (`server/db/`). Two stores can already live in MySQL: **usage** (the daily AI counters and the 90-day AI totals) and **userdata** (cloud saving of the learner document).
- One switch decides: `DB_MODE=json` (default, nothing changes), `dual` (write both, answer from JSON, compare) or `mysql` (MySQL is the truth). `DB_STORES` says which stores follow the switch.
- You move **one store at a time**: json -> dual -> (backfill, verify for some days) -> mysql. Going back is one setting and a restart.

## The pieces
| File | What it does |
|---|---|
| `server/db/config.js` | Reads `DB_MODE`, `DB_STORES` and the `MYSQL_*` settings. A wrong value stops the start with a clear message. |
| `server/db/pool.js` | The `mysql2` connection pool: utf8mb4, UTC, strict SQL mode, `?` placeholders only. Opened only when a store needs MySQL. |
| `server/db/migrate.js` | The migration runner (umzug + plain `.sql` files in `server/migrations/`, remembered in `schema_migrations`). |
| `server/db/index.js` | `startDatabase()` (the startup check) and `dbHealth()` (the `db` part of the keyed `/api/health`). |
| `server/db/repos/usage.js`, `repos/userdata.js`, `repos/memory.js` | The repositories (`memory` = what Kai remembers per learner, FEAT-022, table `learner_memory`, migration 004): one async interface, a JSON adapter (today's code, unchanged), a MySQL adapter. |
| `server/db/mirror.js` | The dual adapter: writes to two stores, compares, logs differences. |
| `server/db/backfill.mjs`, `verify.mjs` | Copy JSON into MySQL; compare JSON with MySQL. |
| `server/migrations/001..003_*.sql` | The tables `usage_daily`, `usage_totals`, `user_data`. |

## 1. Create the database and a user with the least rights
Run once as the MySQL administrator (with a managed service: in its console or with its admin user). Pick a long random password and keep it only in `/etc/bolo.env` (mode 600).

```sql
CREATE DATABASE bolo CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- the app: read and write rows, and create/alter its own tables (needed for the migrations)
CREATE USER 'bolo_app'@'127.0.0.1' IDENTIFIED BY 'a-long-random-password';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, DROP ON bolo.* TO 'bolo_app'@'127.0.0.1';

-- backups (mysqldump): read only, plus what --single-transaction needs
CREATE USER 'bolo_backup'@'127.0.0.1' IDENTIFIED BY 'another-long-random-password';
GRANT SELECT, SHOW VIEW, TRIGGER, LOCK TABLES, PROCESS ON *.* TO 'bolo_backup'@'127.0.0.1';
```
- Never give the app `SUPER`, `FILE` or rights on other databases. If you prefer, run migrations with a separate "owner" user and give `bolo_app` only `SELECT, INSERT, UPDATE, DELETE` on `bolo.*`.
- Use the host the server really connects from (`127.0.0.1` on the same machine, the private address with a managed database). No public port.
- Server settings to check: `character_set_server=utf8mb4`, `collation_server=utf8mb4_unicode_ci`, `default_time_zone='+00:00'`, strict `sql_mode` (the default), `max_allowed_packet` at least `16M` (a document can be 600 KB), `log_bin` on, `binlog_expire_logs_seconds=604800`, `innodb_flush_log_at_trx_commit=1`.

## 2. The settings
In `/etc/bolo.env` (see `.env.example`, section "database"):

| Setting | Meaning | Default |
|---|---|---|
| `DB_MODE` | `json`, `dual` or `mysql` | `json` |
| `DB_STORES` | which stores follow `DB_MODE`: `usage`, `userdata`, `memory` | empty (all on JSON) |
| `DB_MODE_USAGE`, `DB_MODE_USERDATA` | optional per-store mode, wins over the two above | unset |
| `DB_JSON_SHADOW` | in `mysql` mode keep writing the JSON files too (lossless rollback) | `1` |
| `MYSQL_URL` | `mysql://bolo_app:PASSWORD@127.0.0.1:3306/bolo` (or the parts below) | - |
| `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE` | the parts, used when `MYSQL_URL` is empty | `127.0.0.1`, `3306`, `bolo_app`, -, `bolo` |
| `MYSQL_SSL` / `MYSQL_SSL_CA` | TLS: `on` (system CA list) / path to the provider's CA file | off |
| `MYSQL_SERVER_PUBLIC_KEY` | path to the MySQL server's RSA public key file; needed without TLS, or the first login after every MySQL restart fails with `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED` (get it with `SHOW STATUS LIKE 'Caching_sha2_password_rsa_public_key'` or copy `public_key.pem` from the data folder) | none |
| `MYSQL_POOL_MAX`, `MYSQL_QUEUE_LIMIT` | connections per process / waiting requests | `10`, `100` |
| `MYSQL_CONNECT_TIMEOUT_MS`, `MYSQL_QUERY_TIMEOUT_MS` | timeouts | `5000`, `10000` |
| `DB_MIGRATE` | `1` only for one migration run in production | unset |

With `DB_MODE=json` (or no setting at all) none of the `MYSQL_*` values is read and the server never contacts MySQL.

## 3. Run the migrations
```bash
cd /srv/bolo/app
node server/db/migrate.js status          # what is applied, what is waiting (exit 3 when something waits)
# take a dump first (section 6), then:
DB_MIGRATE=1 node server/db/migrate.js up # NODE_ENV=production refuses without DB_MIGRATE=1
```
- Each file runs once, in order; a second `up` says "nothing to do". Two processes cannot migrate at once (a MySQL lock).
- **Never edit an applied file.** The runner stores a checksum; an edited file stops the server start. Add a new numbered file instead.
- MySQL cannot undo a table change, so each file holds one change and a `-- down:` note saying how to undo it by hand.

## 4. Switch one store at a time: json -> dual -> mysql
The order: `usage` first (simple; also fixes the old "a crash can lose up to 2 s of counters"), then `userdata`.

1. **Migrate** (section 3).
2. **Dual:** `DB_MODE=dual`, `DB_STORES=usage`, restart. The server refuses to start (exit 1, clear message) if MySQL is unreachable or a migration is waiting. Users see nothing new: every answer still comes from JSON; MySQL is written too.
3. **Backfill** what the JSON files already hold: `node server/db/backfill.mjs --store usage` (add `--dry-run` to only count). Safe to repeat.
4. **Verify:** `node server/db/verify.mjs` prints `json rows / mysql rows / checksums / EQUAL or DIFFERENT` per table and exits 1 on a difference. During dual mode also watch the server log for `dual MISMATCH` lines and the keyed health answer (`db.mismatches`, `db.mirrorFailures`). Run verify daily; the brief asks for 7 equal days before a switch. (On a busy server a usage number can differ for 2 seconds because `usage.json` is written every 2 s: run it again.)
5. **Switch reads:** `DB_MODE=mysql` and restart. MySQL is now the truth. The JSON files are still written (`DB_JSON_SHADOW=1`) so a rollback loses nothing.
6. Next store: repeat from step 2 for it. To have stores in different modes, use the per-store override, for example `DB_MODE_USAGE=mysql` and `DB_MODE_USERDATA=dual` (it wins over `DB_MODE`/`DB_STORES` for that store).

**Before `userdata` goes to `mysql` mode:** the data export in `account.js` must say `savedData: await exportUserData(mobile)` (done 2026-12-04; a database error answers 503 `DB_DOWN`).

What users notice in each mode: nothing. Same answers, same 409 on a stale save, same 413 over 600 KB, same 429 at the daily limit. New only in mysql mode: if MySQL goes down, a save or an AI call answers `503 DB_DOWN` instead of working (in dual mode a MySQL failure is only logged).

## 5. Roll back
- From `dual`: set `DB_MODE=json`, restart. Nothing is lost (JSON was the truth).
- From `mysql` with `DB_JSON_SHADOW=1`: set `DB_MODE=json` (or `dual`), restart. Nothing is lost (JSON was written too).
- After `DB_JSON_SHADOW=0` (final switch, M6): restore the last dump and binary logs (section 6), or export to JSON with a script written for that day.
- Drop the tables only when you are sure: see each migration's `-- down:` note.

## 6. Backups
```bash
mysqldump --defaults-extra-file=/etc/bolo-mysql-backup.cnf --single-transaction --routines --triggers \
  --default-character-set=utf8mb4 --set-gtid-purged=OFF bolo | gzip > /var/backups/bolo/bolo-$(date +%F).sql.gz
```
- `/etc/bolo-mysql-backup.cnf` (mode 600) holds `[client] user=bolo_backup password=...`, never the command line.
- `--single-transaction` gives a consistent copy without locking InnoDB tables.
- Keep 14 daily + 4 weekly dumps and 7 days of binary logs (restore to a minute). Test a restore every month on a spare machine. FEAT-020 adds this step to `deploy/backup.sh` and the restore drill.
- Restore into a new, empty database: `gunzip -c bolo-DATE.sql.gz | mysql --default-character-set=utf8mb4 bolo_restore`, then point `MYSQL_DATABASE` at it.
- Deleted accounts: old dumps still hold them until they expire. After any restore, repeat the deletions made since the dump before opening the app (brief, "Account erasure").

## 7. Health and failures
- `/api/health` public answer: unchanged (no database field).
- With `X-Health-Key`: `db: { mode, stores, ok, pingMs, mirrorWrites, mirrorFailures, compares, mismatches, ... }`. `ok:false` = MySQL did not answer.
- Start-up: json mode never fails because of the database. dual/mysql mode refuses to start (exit 1) when MySQL is unreachable, a migration is waiting, or an applied migration file was edited.
- Usage in mysql mode: the limit check and the +1 are one atomic statement (`UPDATE ... WHERE chat < limit`), so two processes can never both pass the limit and a crash never loses a use. `/api/me` and the admin AI card read a cache in the process (exact with one process; a few seconds behind with several).
- Cloud saving in mysql mode: one atomic `UPDATE user_data ... WHERE mobile = ? AND rev = ?`; 0 rows = 409 with the current document. The document is stored as its exact JSON text (MEDIUMTEXT), so the phone gets back exactly what it got from the JSON file.

## 8. Tests
- `node qa/v6-db.mjs --env-file <file with MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE_PREFIX>` runs everything against a real MySQL using throwaway databases `<prefix>_<random>` that it drops at the end. Add `--suites` to also run `v6-userdata` in all three modes and `v5-backend-crash`. Without MySQL settings only the json-mode checks run (the rest are reported as SKIPPED; `--require-mysql` makes that a failure).
- CI (`.github/workflows/ci.yml`, job "Database tests (MySQL 8)") runs the same against a `mysql:8.0` service container.

## 9. What is left (next milestones)
| Store | Today | Next |
|---|---|---|
| `progress` (XP, streak, plan) | JSON | M3 with `users`, `community_profiles`, `xp_events` |
| `community` (profiles, blocks, calls, reports) | JSON | M3 / M5 |
| `activity` (admin sign-ins, "used the app" days, `admin.js`) | JSON | M2b: `activity_logins`, `activity_days` |
| `events` (product events, `.jsonl`) | files | FEAT-003 on MySQL, partitioned or rolled up |
| `users` (accounts, `auth.js`) | JSON | M3; then `user_data` gets a `user_id` foreign key |
| Account erase across tables | per-store erasers (`server/erase.js`) | each new MySQL table adds its eraser and a test |
| Final switch | - | M6: `DB_JSON_SHADOW=0`, `mysqldump` in `deploy/backup.sh`, restore drill, `DEPLOY.md` |

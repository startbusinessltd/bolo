# FEAT-002: Real database (MySQL) replacing the JSON files

| | |
|---|---|
| **ID** | FEAT-002 |
| **Status** | In progress — first release built, off by default (2026-12-04) (database choice decided: MySQL, see `docs/decisions/ADR-001-database-mysql.md`) |
| **Effort** | L (about 10-15 working days; the first safe step, about 3 days) |
| **Priority** | Do before public launch or before the app has a few thousand users. Not needed for a small closed beta. It unlocks events (FEAT-003), memory (FEAT-010), leagues (FEAT-017). |

Version target: **MySQL 8.x, InnoDB, character set `utf8mb4`**. Where practical the same SQL also works on **MariaDB 10.6+**; every place where it does not is marked "MariaDB:" below. Vendor names, prices and limits are general knowledge and must be checked before you buy.

## 1. In one minute
- Today all user data sits in JSON files that are rewritten whole on every save.
- A real database (MySQL) stores each fact in its own row, can be queried, backed up and restored properly, and handles many users.
- Users care: their progress never gets lost and the app stays fast as it grows.
- The business cares: data loss and the one-process limit are launch risks (report risk #8), and analytics need real queries.

## 2. The problem today
- `app/server/store.js` (`jsonStore`) keeps each file fully in memory and writes the whole file atomically (tmp, fsync, rename), merging queued saves. It refuses to start if a file is damaged. Careful, but one process on one machine.
- Files in `DATA_DIR` (verified in `app/data/`): `users.json`, `progress.json`, `userdata.json`, `community.json`, `calls.json`, `moderation.json`, `usage.json`, `activity.json`, `.bak` copies, `admin-access.jsonl`, `client-errors.jsonl`, and `tts-cache/`.
- `userdata.js` stores one document per account, limit `MAX_BYTES = 600 * 1024`, saved by a revision number (a stale save gets 409). `DEPLOY.md` section 8 already says a database is needed "before many thousands of users".
- `usage.js` writes the daily AI counter at most every 2 s: a hard crash can lose it (defect D12).
- `admin.js` computes everything from `activity.json` (`KEEP_DAYS = 90`) in memory.
- The call matching queue is in memory (`community.js`); it stays in memory.
- Report risk #8: data loss or scale limit, "Low now, High later".
- Backups today copy the data folder (`deploy/backup.sh`, restic or tar, restored with `deploy/restore.sh`, proven by `deploy/restore-drill.mjs`). They know nothing about a database yet (see FEAT-020).

## 3. What the user will see
Nothing changes on screen. After the migration:
- Sign-in, progress, sessions and settings behave as before.
- No "lost progress" after a server crash.
- The owner can ask questions like "how many people spoke more than 10 minutes this week".

## 4. How it works (explained simply)
**Analogy:** today every customer is a paper folder, and to change one page we re-copy the whole filing cabinet. A database is a proper cabinet with one drawer per kind of thing and a clerk who changes only the page you ask for.

### Before and after
| | Before (today) | After (MySQL) |
|---|---|---|
| Where data lives | JSON files in `DATA_DIR`, whole file in memory | Tables in MySQL (InnoDB); the server holds no copy |
| A save | Rewrite the whole file (tmp, fsync, rename) | Change only the rows that changed, inside a transaction |
| Crash in the middle | Lose up to about 2 s of usage counters (D12) | A committed change survives; an unfinished one is rolled back |
| More than one server process | Not safe | Safe (rows are locked by the database) |
| Backups | Copy the data folder | `mysqldump` or snapshot, plus binary logs for "restore to 14:32 yesterday" (FEAT-020) |
| Questions ("who spoke more than 10 minutes") | Code that loops over everything | A query |
| Matching queue, rate limiters, TTS cache | Memory / files | Unchanged (not moved) |

### Technical shape
- **Driver:** `mysql2` (promise API) with a connection pool: `const pool = mysql.createPool({ uri: MYSQL_URL, connectionLimit: MYSQL_POOL_MAX, waitForConnections: true, queueLimit: 100, charset: 'utf8mb4', timezone: 'Z', supportBigNumbers: true, namedPlaceholders: true })`. Always use `?` placeholders (prepared parameters), never string-built SQL.
- **New module `server/db.js`:** the pool, `query()`, `tx(fn)` (begin, run, commit, roll back on error, one retry on a deadlock), `health()`, and the migration runner. On every new connection run `SET time_zone = '+00:00'` and `SET SESSION sql_mode = 'STRICT_ALL_TABLES,NO_ENGINE_SUBSTITUTION,...'` (keep the server default strict mode; do not turn it off).
- **Migrations tool: `umzug`** with plain `.sql` files in `server/migrations/NNN_name.sql` (applied ones are listed in a table `schema_migrations`). Why: we only need "run each numbered file once, in order, and remember it"; `knex` would also bring a query builder we do not want, and hand-written SQL stays readable for a non-expert reviewer. MySQL cannot undo a table change inside a transaction (DDL commits by itself), so **one change per file** and a written "down" note per file.
- **Repository layer** `server/repo/` (`users.js`, `profiles.js`, `progress.js`, `userdata.js`, `usage.js`, `activity.js`, `calls.js`, `moderation.js`) between routes and storage. Routes keep calling the same functions, so the existing tests still apply. Each repo has a JSON implementation (today's code) and a MySQL implementation behind the same functions.
- Keep the existing validation (`cleanUserData` in `userdata.js`) and the 409 revision rule.
- **Settings (names are a suggestion; values are placeholders, no secrets here):** `DB_MODE=json|dual|mysql` (default `json`), `DB_STORES=usage,activity` (which stores follow `DB_MODE`; the rest stay on JSON), `MYSQL_URL=mysql://bolo_app:CHANGE_ME@127.0.0.1:3306/bolo` (or `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`), `MYSQL_POOL_MAX=10`, `MYSQL_SSL_CA=/path/to/ca.pem` (managed service), `MYSQL_CONNECT_TIMEOUT_MS=5000`.
- Phone numbers are personal data: see decision 3.

### Safe migration plan
1. **Add the layer, change nothing** (`DB_MODE=json`): code ships, behaviour is identical.
2. **Dual write, one store at a time** (`DB_MODE=dual`, `DB_STORES=usage`): every write goes to the JSON file and to MySQL. **Reads still come from the JSON files** until the numbers are verified. A failed MySQL write is logged and counted, never shown to the user.
3. **Verification script** `server/tools/verify-migration.js`: for each store compares row counts and a checksum per table (for example a hash of the sorted `id:rev:updated_at` lines, or for `usage_daily` the sums of every counter), and prints a table `store / json count / mysql count / checksum equal`. It exits 1 on any difference. Run it daily during dual write and before every switch.
4. **Backfill:** `server/tools/import-json.js` copies the history already in the JSON files into MySQL (dry-run by default, `--apply` to write, safe to run again because it uses `INSERT ... ON DUPLICATE KEY UPDATE`).
5. **Switch reads** for that store (`DB_MODE=mysql` for it), JSON writes continue for a while so a rollback is possible.
6. **Next store**, same steps. Order: `usage`, `activity` (simple, and fixes D12), then `users`/`community_profiles`/`progress`, then `user_data`, then `calls`, `reports`, `moderation_reviews`, `admin_audit`.
7. **Cut-over rehearsal on a copy:** copy the real data folder to a spare machine, run import and verify there, run all server suites against it, time it, and write the real cut-over steps from what happened. Only then do the real cut-over.
8. **Rollback switch:** `DB_MODE=json` (or `dual`) and restart. While JSON writes are still on, it loses nothing. After the JSON writes are switched off (end of M6), rollback means restoring the last dump and the JSON backup (kept 30 days, decision 4).

### Schema sketch (sketch, not final)
Every table: `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`. All times are **UTC** (`DATETIME(3)`, millisecond precision, filled by the app from `Date.now()`); calendar days are the **India day** computed by the app (`dayOf()` in `progress.js`, IST) and stored as a plain `DATE`, so the database never needs time-zone tables.

```sql
-- sketch, not final
CREATE TABLE users (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mobile        VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,  -- see decision 3 (plain vs hashed+encrypted)
  name          VARCHAR(80)  NOT NULL DEFAULT '',
  created_at    DATETIME(3)  NOT NULL,
  token_version INT UNSIGNED NOT NULL DEFAULT 0,        -- "v" in auth.js
  banned        TINYINT(1)   NOT NULL DEFAULT 0,
  suspended_until DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_mobile (mobile)
) ENGINE=InnoDB;

CREATE TABLE community_profiles (
  user_id   BIGINT UNSIGNED NOT NULL,
  uid       CHAR(12)    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  username  VARCHAR(30) COLLATE utf8mb4_bin NOT NULL,          -- exact compare; the app lowercases first
  avatar    VARCHAR(40) NOT NULL DEFAULT '',
  gender    VARCHAR(12) NOT NULL DEFAULT '',
  adult     TINYINT(1)  NOT NULL DEFAULT 0,
  privacy   JSON NOT NULL,                                     -- e.g. {"onLeaderboard":false}
  interests JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_profiles_uid (uid),
  UNIQUE KEY uq_profiles_username (username),
  CONSTRAINT fk_profiles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE blocks (
  blocker_id BIGINT UNSIGNED NOT NULL,
  blocked_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id),
  KEY ix_blocks_blocked (blocked_id),
  CONSTRAINT fk_blocks_a FOREIGN KEY (blocker_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_blocks_b FOREIGN KEY (blocked_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE calls (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_a     BIGINT UNSIGNED NOT NULL,
  user_b     BIGINT UNSIGNED NOT NULL,
  started_at DATETIME(3) NOT NULL,
  ended_at   DATETIME(3) NULL,
  seconds    INT UNSIGNED NOT NULL DEFAULT 0,
  end_reason VARCHAR(24) NOT NULL DEFAULT '',
  rating_a   TINYINT UNSIGNED NULL,
  rating_b   TINYINT UNSIGNED NULL,
  PRIMARY KEY (id),
  KEY ix_calls_a (user_a, started_at),
  KEY ix_calls_b (user_b, started_at)
) ENGINE=InnoDB;

CREATE TABLE reports (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  reporter_id BIGINT UNSIGNED NULL,                  -- NULL after the reporter's account is erased
  reported_id BIGINT UNSIGNED NULL,
  call_id     BIGINT UNSIGNED NULL,
  reason      VARCHAR(24)  NOT NULL,
  note        VARCHAR(500) NOT NULL DEFAULT '',
  status      ENUM('open','reviewed','actioned','dismissed') NOT NULL DEFAULT 'open',
  created_at  DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_reports_status (status, created_at),
  KEY ix_reports_reported (reported_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE progress (
  user_id    BIGINT UNSIGNED NOT NULL,
  xp         BIGINT UNSIGNED NOT NULL DEFAULT 0,
  streak     INT UNSIGNED NOT NULL DEFAULT 0,
  last_day   DATE NULL,                              -- India day
  stats      JSON NOT NULL,
  plan       JSON NULL,
  imported   TINYINT(1) NOT NULL DEFAULT 0,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (user_id),
  KEY ix_progress_xp (xp),                           -- leaderboard (FEAT-017); revisit with real queries
  CONSTRAINT fk_progress_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE xp_events (                             -- new: today only a "daily" record exists
  id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  at      DATETIME(3) NOT NULL,
  day     DATE NOT NULL,                             -- India day of "at"
  kind    VARCHAR(16) NOT NULL,                      -- talk, quiz, lesson, bonus ...
  amount  INT NOT NULL,
  ref     VARCHAR(64) NULL,                          -- id of the session/quiz: stops double credit
  PRIMARY KEY (id),
  UNIQUE KEY uq_xp_ref (user_id, kind, ref),         -- several NULL refs are allowed in a UNIQUE index
  KEY ix_xp_user_day (user_id, day),
  KEY ix_xp_day (day)
) ENGINE=InnoDB;

CREATE TABLE usage_daily (                           -- user_key = user id, or a hash of the IP for guests
  user_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  day      DATE NOT NULL,
  chat     INT UNSIGNED NOT NULL DEFAULT 0,
  stt      INT UNSIGNED NOT NULL DEFAULT 0,
  tts      INT UNSIGNED NOT NULL DEFAULT 0,
  other    INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (user_key, day),
  KEY ix_usage_day (day)
) ENGINE=InnoDB;

CREATE TABLE activity_logins (
  id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  at      DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_logins_at (at),
  KEY ix_logins_user (user_id, at)
) ENGINE=InnoDB;

CREATE TABLE activity_days (                         -- "used the app" days, kept 90 days (KEEP_DAYS)
  user_id BIGINT UNSIGNED NOT NULL,
  day     DATE NOT NULL,
  PRIMARY KEY (user_id, day),
  KEY ix_activity_day (day)
) ENGINE=InnoDB;

CREATE TABLE user_data (                             -- cloud saving (userdata.js)
  user_id    BIGINT UNSIGNED NOT NULL,
  rev        INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME(3) NOT NULL,
  data       JSON NOT NULL,                          -- cap 600 KB, enforced by the app (MAX_BYTES), not by SQL
  PRIMARY KEY (user_id),
  CONSTRAINT fk_userdata_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE moderation_reviews (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    BIGINT UNSIGNED NULL,
  report_id  BIGINT UNSIGNED NULL,
  kind       VARCHAR(24) NOT NULL,                   -- ban, pause, warn, dismiss, evasion ...
  decided_by VARCHAR(40) NOT NULL DEFAULT '',        -- admin label, never a secret
  details    JSON NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_modrev_user (user_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE admin_audit (                           -- append only: give the app user INSERT and SELECT, never UPDATE/DELETE
  id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  at        DATETIME(3) NOT NULL,
  actor     VARCHAR(40) NOT NULL,
  action    VARCHAR(40) NOT NULL,
  target_id BIGINT UNSIGNED NULL,
  ip_hash   CHAR(16) CHARACTER SET ascii NULL,
  details   JSON NULL,
  PRIMARY KEY (id),
  KEY ix_audit_at (at)
) ENGINE=InnoDB;
```
Later tables (not sketched here): `sessions`, `memory_facts` (FEAT-010), `events` (FEAT-003), `leagues` and `league_members` (FEAT-017). The older draft table `progress_daily` is replaced by `xp_events` plus a query per day.

**Type choices, in plain words**
- `BIGINT UNSIGNED` ids: never run out, never negative. `mysql2` returns them as numbers unless they are above 2^53; the option `supportBigNumbers: true` keeps them exact.
- `JSON` columns for documents we do not search inside (`stats`, `plan`, `data`). MySQL stores them in a compact binary form and checks they are valid JSON. If we later search inside one, add a **generated column** and index that (MySQL cannot index "inside" JSON directly). **MariaDB:** `JSON` is only an alias for `LONGTEXT` with a validity check; the SQL above still works, JSON functions differ a little.
- `DATETIME(3)` in UTC, not `TIMESTAMP`: `TIMESTAMP` stops at the year 2038 and changes meaning with the connection's time zone. We store UTC and the pool sets `time_zone = '+00:00'`; the India day logic stays in the app.
- `utf8mb4`, **not** `utf8`: in MySQL, `utf8` is a broken 3-byte version that cannot store emoji, and some rare Indic and historic characters; `utf8mb4` is real UTF-8. Hindi, Tamil, Bengali and every other Indian script need 3 bytes per letter, and emoji need 4, so one `VARCHAR(255)` column can need 1,020 bytes.
- Collation `utf8mb4_unicode_ci` (works on MySQL 8 and MariaDB 10.6+). On MySQL 8 only, `utf8mb4_0900_ai_ci` is the newer default and is a little faster; **MariaDB does not have it**, so we pin `unicode_ci` in the migrations to keep both options open. Sorting Hindi words in true dictionary order needs a language-specific collation; not needed now.

### How today's atomic behaviours map
| Today (JSON files) | MySQL |
|---|---|
| Atomic whole-file write (tmp, fsync, rename) | One transaction; the redo log is flushed at commit (`innodb_flush_log_at_trx_commit = 1`, the default; keep it) |
| Refuse to start if a file is damaged | `db.health()` fails at startup (cannot connect, migrations not applied) so the server refuses to start; `/api/health` shows `db:false` |
| `.bak` copy at each start | Backups and binary logs (FEAT-020); not a copy at start |
| Queued saves merged, write at most every 2 s (D12) | Not needed: `usage_daily` is changed in place by `INSERT ... ON DUPLICATE KEY UPDATE chat = chat + 1`; a short in-memory batch may stay as an optimisation |
| 409 when `baseRev` is stale (`userdata.js`) | `UPDATE user_data SET rev = rev + 1, data = ?, updated_at = ? WHERE user_id = ? AND rev = ?`; **affected rows 0 means conflict**: re-select the row and answer 409 with its `rev`, `updatedAt`, `data`. The first save (`baseRev = 0`) is an `INSERT`; a duplicate-key error (1062) also means conflict |
| Get-or-create (find the row, or add it) | `INSERT ... ON DUPLICATE KEY UPDATE`, then read back |
| "Insert and return the new row" | There is no `RETURNING`: use `result.insertId` (that is `LAST_INSERT_ID()`), or select the row again inside the same transaction |
| Single process, so no two writers | Rows are locked by InnoDB; for read-then-write steps use `SELECT ... FOR UPDATE` inside `tx()` (kept short; retry once on deadlock error 1213) |
| 90-day activity trim (`KEEP_DAYS`) | Nightly `DELETE FROM activity_days WHERE day < ?` (in small batches of, say, 5,000 rows) or partition drop (FEAT-003) |

**Transactions and isolation.** InnoDB defaults to `REPEATABLE READ`: a transaction sees one consistent picture, and plain `SELECT`s do not block writers. That is right for us. The revision check needs no special level because the `WHERE rev = ?` makes the check and the write one atomic statement; use `SELECT ... FOR UPDATE` only where code must read, decide, and then write several rows (for example crediting XP and the streak together).

**Limits to remember.** Max index key 3,072 bytes (InnoDB `DYNAMIC` row format, the default in MySQL 8 and MariaDB 10.6), so an indexed `utf8mb4` column should be at most about 750 characters; ours are far shorter. A row (all columns except `JSON`/`TEXT`/`BLOB`, which are stored off to the side) can be at most 65,535 bytes. A 600 KB `JSON` value is fine for the row, but each save sends it through `max_allowed_packet` (64 MB by default in MySQL 8; **MariaDB 10.6: 16 MB**), so keep the setting at least 16 MB. `MAX_BYTES` is measured on the JSON text; MySQL's stored form differs a little, so do not rely on SQL to enforce the cap.

**Character-set and collation pitfalls**
1. Every table, every connection (`charset: 'utf8mb4'` in the pool) and the dump must use `utf8mb4`; one table left in `latin1` turns Hindi into `????`.
2. `*_ci` collations compare without case and accents (`'a' = 'A'`, and under `_ai_` also `'a' = 'á'`). Fine for search, wrong for "is this username taken" unless that is what we want: unique name columns use `utf8mb4_bin` and the app lowercases first.
3. `utf8mb4_unicode_ci` ignores trailing spaces when comparing (`'ab' = 'ab '`); `0900` collations do not. Trim in the app.
4. `CHARACTER SET ascii` for ids and hashes keeps indexes small.
5. Sorting is by Unicode rules, not by the Hindi dictionary; do not promise "alphabetical in Hindi".

**Connection limits and pooling.** MySQL allows `max_connections = 151` by default (managed services often set it by memory size and it can be small on cheap plans). Our pool is `MYSQL_POOL_MAX = 10` per Node process, so with a few processes we stay far below. A connection is not free (about a few MB of memory on the server), so do not set it to 100 "to be safe". No separate connection-pooling tool is needed at our size; if many processes appear later, ProxySQL or the managed service's proxy can pool connections. Set a `wait_timeout` above the pool's idle time and let `mysql2` reconnect.

## 5. Decisions the OWNER must make
1. **Where does MySQL run?** Same server (cheapest, one more thing to run and to back up yourself) or a managed cloud MySQL service (monthly cost; backups, patching and failover mostly handled). Recommended: a managed MySQL in an Indian region if the budget allows; otherwise the same box with a nightly dump and binary logs. Price: get quotes (not estimated here; vendor offers and prices change).
2. **When?** Before public launch (recommended) or after the beta proves demand. Waiting risks a rushed migration under load.
3. **Phone number storage:** plain (as now), or hashed for lookup with the real number encrypted. Recommended: encrypted at rest, never in logs. Needs legal advice under DPDP.
4. **How long to keep the old JSON as a backup after the switch** (suggested 30 days, then delete).
5. **Downtime window** for the final switch (suggested: 10 minutes at night).
6. **Backup retention for the database** (suggested: 14 daily dumps + 4 weekly, same as the file backups today, plus 7 days of binary logs for restore-to-a-minute).
7. **Who administers the database** (updates, users, backups, restore drills, alerts). Name one person and one backup person; with a managed service this job is smaller but not zero.

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | Add the DB layer behind a flag: `db.js`, `umzug` migration runner, local MySQL, `DB_MODE`/`DB_STORES`, `schema_migrations`, `users` table, `/api/health` `db` flag, tests | A migrate command creates tables; a test inserts and reads a user; with `DB_MODE=json` nothing changes | new `server/db.js`, `server/migrations/`, `package.json` (`mysql2`, `umzug`), `.env.example` | No |
| M2 | Repository for `usage` and `activity` first (simplest; also fixes D12): dual write, `verify-migration.js`, then read from MySQL | Daily counter survives `kill -9`; admin numbers equal the old ones; verify script prints "equal" for 7 days | `server/usage.js`, `server/admin.js`, new `server/repo/`, new `server/tools/verify-migration.js` | **Yes (small, safe)** |
| M3 | `users`, `community_profiles`, `progress` (+ `xp_events`) dual write, then read from DB | Existing suites pass against MySQL | `server/auth.js`, `server/community.js`, `server/progress.js` | No |
| M4 | `user_data` (and `sessions` when FEAT-010 needs them), keep the 409 logic with `WHERE rev = ?` | Restore on a new phone still works; the export file is unchanged; two saves with the same revision: one gets 409 | `server/userdata.js`, `server/account.js` | No |
| M5 | `calls`, `blocks`, `reports`, `moderation_reviews`, `admin_audit`; one-time import script JSON to MySQL with dry-run and count report; cut-over rehearsal on a copy | Counts and checksums match for every table on a copy of real data | new `server/tools/import-json.js`, `server/moderation.js`, `server/modcore.js` | No |
| M6 | Switch (`DB_MODE=mysql`); remove JSON writes; add the database to `deploy/backup.sh` (`mysqldump`) and the restore drill; update `DEPLOY.md` | A restore on a clean machine passes the suites; the drill restores the dump | `server/DEPLOY.md`, `.env.example`, `deploy/` (FEAT-020) | No |

## 7. The first small step (one week)
- Install MySQL 8 locally (or a Docker container), write `db.js`, the migration runner and `usage_daily`.
- Run `usage.js` on the database behind `DB_MODE=dual` and `DB_STORES=usage`; run the existing authz and crash suites.
- Draft a plain-English "how to restore the database" page and give it to FEAT-020.

## 8. Test plan
- Run the existing server suites unchanged on MySQL (they live in `app/qa/`; report numbers: user data 42/42, moderation 131/131, growth 157/157, crash 77/77, authz 56/57).
- New: an import test with a fake copy of all JSON files and row counts and checksums compared (`verify-migration.js`); a crash test (kill mid-write); a concurrency test (two saves with the same revision: one gets 409; two saves at the same millisecond do not both win); a Hindi/Tamil/emoji round-trip test (write and read back `utf8mb4` text, including a 4-byte emoji, in names and in `user_data`); a test that a 600 KB document saves and a 601 KB one gets 413 as today; a test with the database down (503, not a crash).
- Run the same suite once on MariaDB 10.6 to learn the differences (not required for release).
- Needs real data: the live server's real files (not checked in the report). Needs a restore drill on a second machine.

## 9. Risks and how to undo
- Import mismatch: dry-run first; keep JSON read-only for 30 days; `DB_MODE=json` returns to JSON while dual write has kept it current.
- Slow queries: indexes on `user_id, day`; `EXPLAIN` the admin queries; load test with 5,000 fake accounts.
- Connection limits: pool size setting `MYSQL_POOL_MAX`; check the managed plan's `max_connections`.
- Half-applied migration (MySQL cannot undo table changes in a transaction): one change per file, test on a copy first, take a dump before every migration run.
- Character-set bugs (see pitfalls above): tests and `SHOW CREATE TABLE` check in the production checklist.
- Silent data change by a loose `sql_mode`: keep strict mode on (too-long text is an error, not a quiet cut).
- Rollback: `DB_MODE=json` until M6; after M6, restore from the last dump (and binary logs) plus the 30-day JSON copy.

## 10. Production checklist
- Security: DB user `bolo_app` with only the needed rights on the one database (no `SUPER`, no `FILE`), a separate read-only user for reports, a separate backup user; `MYSQL_URL` (or `MYSQL_PASSWORD`) only in `/etc/bolo.env` (mode 600), backup password only in `/etc/bolo-mysql-backup.cnf` (mode 600); TLS to a managed DB (`MYSQL_SSL_CA`); no public port (bind to `127.0.0.1` or a private network); `admin_audit` is insert-only.
- Privacy/DPDP: account deletion must remove rows in every table (see below); backups age out and binary logs expire; say so in the privacy page.
- Cost: managed DB monthly price (decision 1), plus backup storage.
- Performance: indexes, `EXPLAIN` on admin queries, keep the admin cache (about 10 s); InnoDB buffer pool sized for the machine (the main memory setting, often about half to 70 percent of the RAM on a dedicated database server).
- Failure paths: if the DB is down the API answers a clear 503 and `/api/health` shows `db:false` (kept out of the public answer when the health key is set, as for other counters).
- Settings to check: `character_set_server=utf8mb4`, `collation_server=utf8mb4_unicode_ci`, `default_time_zone='+00:00'`, `sql_mode` strict, `max_allowed_packet` at least 16M, `log_bin` on, `binlog_expire_logs_seconds=604800`, `innodb_flush_log_at_trx_commit=1`.
- Backups: nightly `mysqldump` (inside `deploy/backup.sh`) plus a monthly tested restore (links with FEAT-020).

### Account erasure (data deletion)
- `account.js` calls erase functions today; the MySQL versions run in **one transaction**: delete from `user_data`, `progress`, `xp_events`, `usage_daily` (by `user_key`), `activity_logins`, `activity_days`, `blocks`, `community_profiles`, then `users` (the `ON DELETE CASCADE` keys do most of it, but list every table explicitly in a test so a new table cannot be forgotten).
- `calls`, `reports`, `moderation_reviews`: set the user's id to `NULL` (or delete) according to the legal advice on what safety records may be kept; default in this brief: detach the id, keep the safety facts, delete free text the person wrote.
- **Backups age out:** the data in old dumps and binary logs disappears when they expire (14 daily + 4 weekly dumps, 7 days of binary logs). Keep a tiny `deleted_accounts` list (user id and date only, no personal data) outside the database so that after any restore the erasure is replayed before the app is opened again. Write this in the privacy page.

### Capacity notes (rough guesses, to be measured)
- One modest MySQL 8 instance (for example 2 vCPU and 8 GB RAM, SSD) can usually serve hundreds to a few thousand simple queries per second. Bolo at 10,000 active users makes a handful of queries per user action, so the average is likely tens per second, with evening peaks several times higher. Expect one instance to be enough for the first tens of thousands of users; this is a guess to confirm with the load test.
- Size guess: `user_data` is the biggest table: worst case 600 KB x 10,000 = about 6 GB, typical documents are much smaller (a guess: 20-100 KB, so 0.2-1 GB). `events` (FEAT-003) can grow faster than everything else and is the one to partition or roll up.
- When to worry: slow-query log shows many queries over 100 ms, CPU stays above 60 percent, or the buffer pool hit rate falls. First fixes: indexes, a bigger instance, a read replica for the admin and reports. Sharding is far away.
- **Replica:** a second MySQL that copies the first one's changes. Useful for reports and as a hot spare; **not** a backup (a mistaken delete is copied too).

## 11. How we will know it worked
- Zero data-loss incidents; the restore drill passes; `verify-migration.js` shows equal counts and checksums for 7 days before each switch; admin numbers equal the old numbers on switch day; p95 API time not worse than before (measure first).
- Admin panel: the System page lists files today. A "database: ok, size, last backup" tile is **not built**; add it in M6.

## 12. Dependencies
- Needs first: none. Helps FEAT-003, FEAT-010, FEAT-015, FEAT-017.
- Do the FEAT-020 backup drill first so a bad migration can be undone. FEAT-020 then adds the database dump to the same backup job.

## 13. Open questions
- Is the live server single-process? (deploy state not verified in the report.)
- Do we keep transcripts server-side? (Today only the newest 20 sessions keep text, `TRANSCRIPT_SESSIONS = 20`; decide in FEAT-010.)
- Should the matching queue and rate limiters move to Redis later? (Not needed until more than one server process.)
- MariaDB support: promise or "best effort"? (This brief says best effort: the SQL avoids MySQL-only features where practical; the one known difference is the `VALUES()`/row-alias form of `ON DUPLICATE KEY UPDATE`. Use `VALUES(col)`, which works on both, and accept the deprecation notice on MySQL 8.0.20+.)

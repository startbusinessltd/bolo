# Progress report: FEAT-002 Real database (MySQL) / milestones M1 + M2 (usage) + M4 (userdata), first release

**Status:** done (off by default)   **Date:** 2026-12-04   **Written by:** database agent (Claude)

## 1. The brief in 8 lines
1. Today all user data lives in JSON files that are rewritten whole on every save; one process, no real queries.
2. The owner chose MySQL 8 (ADR-001). We move store by store, never all at once, and every step can be undone.
3. One switch: `DB_MODE=json` (default, nothing changes), `dual` (write both, answer from JSON, compare), `mysql` (MySQL is the truth).
4. `DB_STORES` says which stores follow the switch; this release covers `usage` (AI counters + 90-day totals) and `userdata` (cloud saving).
5. Routes call repositories only; each repository has a JSON adapter (today's code), a MySQL adapter and the dual adapter.
6. Counters become one atomic SQL statement (fixes D12, "a crash can lose 2 s of counters"); cloud saving keeps its 409 rule as `UPDATE ... WHERE rev = ?`.
7. Tables come from numbered plain `.sql` migrations (umzug); the server refuses to start in dual/mysql mode if MySQL is down or a migration waits.
8. Tools copy JSON into MySQL (backfill) and compare them (verify); a guide explains setup, switching, rollback and backups.

## 2. The contract
**Settings** (`app/.env.example`, `app/server/DATABASE.md`): `DB_MODE=json|dual|mysql` (default `json`), `DB_STORES=usage,userdata`, optional `DB_MODE_USAGE` / `DB_MODE_USERDATA` (per-store, wins), `DB_JSON_SHADOW=1` (mysql mode keeps writing the JSON files), `MYSQL_URL` or `MYSQL_HOST/PORT/USER/PASSWORD/DATABASE`, `MYSQL_SSL` / `MYSQL_SSL_CA`, `MYSQL_POOL_MAX=10`, `MYSQL_QUEUE_LIMIT=100`, `MYSQL_CONNECT_TIMEOUT_MS=5000`, `MYSQL_QUERY_TIMEOUT_MS=10000`, `DB_MIGRATE=1` (one production migration run only).

**Modes per store**
| Mode | Writes go to | Answers come from | A MySQL failure means |
|---|---|---|---|
| `json` | JSON file | JSON | nothing (MySQL is never contacted, the driver is not even loaded) |
| `dual` | JSON, then MySQL | JSON | logged + counted, user not affected (erase: fails, so it can be repeated) |
| `mysql` | MySQL, then JSON while `DB_JSON_SHADOW=1` | MySQL | `503 DB_DOWN` for that request |

**Repository interface** (all async; `server/db/repos/`)
- userdata: `get(mobile)`, `update(mobile, baseRev, data, now)` -> `{ok:true, doc}` or `{ok:false, current}`, `put(mobile, doc, {force})` (lower rev ignored unless force), `erase(mobile)`, `list({after, limit})`; sync `peek(mobile)` on the JSON adapter only.
- usage: `count(key, day, kind, max, mirror?)` -> `{ok, first, value}`, `markAlerted(day)` -> true for exactly one caller, `put(key, day, row)`, `putTotals(day, row)`, `erase(key)`, `list(day)`, `history(fromDay)`, `alertedDays()`; sync `peekDay/peekRow/peekHistory/peekToday/peekAlerted` (JSON: the file in memory; MySQL: a cache in the process).
- Exported names kept, same meaning in every mode: `eraseUsage`, `eraseUserData`, `usageOf`, `usageHistory`, `daily`, `exportUserData` (mysql mode: returns a promise, see "Needs another agent").

**Startup** (`startDatabase()`, one line in `index.js`): json -> nothing. dual/mysql -> MySQL must answer, no migration waiting, no applied file edited; else a clear message and exit 1. **Health:** keyed `/api/health` gets `db: {mode, stores, ok, pingMs, mirrorWrites, mirrorFailures, compares, mismatches, ...}`; the public answer is unchanged.

## What you can now do
Nothing changes for learners today. The owner can now turn on MySQL for the AI counters and for cloud saving, one store at a time, check that MySQL and the files agree, and switch back with one setting.

## What changed
| Area | In plain words | Files |
|---|---|---|
| Database layer | Connection pool (utf8mb4, UTC, strict), settings, startup check, health | `app/server/db/config.js`, `pool.js`, `index.js` |
| Migrations | Runner with checksum, lock and production guard; 3 tables | `app/server/db/migrate.js`, `app/server/migrations/001..003_*.sql` |
| Repositories | JSON / MySQL / dual adapters for usage and userdata | `app/server/db/repos/usage.js`, `repos/userdata.js`, `mirror.js`, `canon.js` |
| Stores switched to repositories | Same routes, same answers | `app/server/usage.js`, `app/server/userdata.js` |
| Server start + health | 1 import, 1 startup line, `db` in the keyed health | `app/server/index.js` |
| Tools | Copy JSON to MySQL; compare | `app/server/db/backfill.mjs`, `verify.mjs`, `jsonfiles.js` |
| Tests + CI | Real-MySQL test; CI job with a `mysql:8.0` service | `app/qa/v6-db.mjs`, `.github/workflows/ci.yml` |
| Docs | Guide, settings, changelog | `app/server/DATABASE.md`, `app/.env.example`, `app/CHANGELOG.md` |
| Packages | `mysql2` 3.26, `umzug` 3.8 | `app/package.json`, `package-lock.json` |

Design notes: `user_data.data` is `MEDIUMTEXT` holding the exact JSON text (the MySQL `JSON` type re-orders keys and refuses half an emoji, which the existing suite caught); keyed by `mobile` until the `users` table arrives (M3). Usage rows of earlier days are deleted, totals kept 90 days, as with the files.

## Tests
REAL MySQL ran here: the owner's local MySQL 8.0.41 (Windows service), test-only user `bolo_test`, throwaway databases `bolo_test_<random>`, all dropped after each run. (Earlier in the work a private throwaway `mysqld` on port 8839 with its own temp data folder was used for a smoke test; it was shut down.)

| Command | Passed | Failed |
|---|---|---|
| `node qa/v6-db.mjs --env-file <test settings> --require-mysql --suites` (real MySQL 8.0.41; json, dual, mysql) | 103 | 0 (2 skipped: the known export gap below) |
| - inside it: migrations from empty, re-run, production guard, edited-file guard, utf8mb4 / DATETIME(3) checks | all | 0 |
| - inside it: 50 parallel uses with limit 30 -> exactly 30 counted, values 1..30, no lost update (repository and HTTP `/api/chat`) | all | 0 |
| - inside it: two phones saving on the same rev -> one 200, one 409 with the winner's document (json, dual, mysql) | all | 0 |
| - inside it: ~560 KB saves, >600 KB gets 413; Hindi/Tamil/Bengali/emoji/half-emoji exact round trip | all | 0 |
| - inside it: erase in json, dual, mysql (files and MySQL rows gone, anonymous totals stay); dual mismatch logged with no phone number | all | 0 |
| - inside it: backfill (dry run, copy, repeat) + verify (EQUAL, DIFFERENT after a change, exit codes 0/1/2) | all | 0 |
| - inside it: `v6-userdata` json 42/42, dual 42/42, mysql 40/42 (the 2 = export, known gap) ; `v5-backend-crash` 77/77 (json) | - | - |
| `node qa/v6-db.mjs --modes json` with NO MySQL settings at all (json never contacts MySQL) | 22 | 0 |
| `node qa/v6-userdata.mjs` against a json-mode server | 42 | 0 |
| `node qa/v6-ops.mjs` (json mode) | 105 | 0 |
| `node qa/v6-ai.mjs` (json mode) | 121 | 0 |
| `node --check` on every server and db file | all | 0 |

Every throwaway database was dropped (checked: 0 `bolo_test_*` left). The test password never appears in any output (checked).

## What I could NOT check
- The GitHub Actions job has not run on GitHub yet (it is written; the first run may need a small fix).
- MariaDB 10.6 (best effort only, not tested).
- A managed cloud MySQL with TLS (`MYSQL_SSL_CA`), and several server processes at once against one database.
- MySQL going down while the server runs (the code answers 503 `DB_DOWN` in mysql mode and only logs in dual mode; not exercised by a test).
- A copy of the real live data (backfill + verify on real files): needs the cut-over rehearsal (brief step 7).

## Problems found
| Problem | Cause | Fixed? How? |
|---|---|---|
| The existing v6-userdata suite failed in mysql mode: object keys came back in another order | MySQL's `JSON` type stores keys sorted its own way | Yes: `user_data.data` is `MEDIUMTEXT` with the exact JSON text |
| Saving a document with half an emoji failed in MySQL | MySQL refuses a lone surrogate in `JSON` and in `JSON_VALID` | Yes: same column change; exact text round-trip is tested |
| The data export shows `savedData: {}` in mysql mode | `account.js` calls `exportUserData()` without `await` | Not mine to fix (account.js belongs to the erase work): one word, `await`. Test reports it as a KNOWN GAP (skipped) |
| A half-finished edit briefly made the server try MySQL in json mode | a line-join slip in `storeMode()` during the work | Yes, fixed; test section 1 proves json mode never contacts MySQL |

## Needs your decision (only if truly yours)
1. **Where MySQL runs:** a managed MySQL in an Indian region (recommended: backups and patching mostly handled; needs a monthly budget, get quotes) or the same server (cheapest; you run backups yourself).
2. **Who administers it:** one named person plus a backup person (users, backups, monthly restore test, alerts).
3. **When to start dual mode** for `usage` on the live server (recommended: after FEAT-020's backup drill passes, before public launch).

## How to turn it off
`DB_MODE=json` (and empty `DB_MODE_USAGE` / `DB_MODE_USERDATA`) in `/etc/bolo.env`, restart. That is also the default.

## Next
- One word in `account.js` (`await exportUserData`) before `userdata` may run in mysql mode.
- Live: create the database and users (DATABASE.md section 1), migrate, then `usage` in dual mode, backfill, 7 days of equal verify, then mysql mode.
- M2b `activity` (admin sign-ins, used-the-app days), M3 `users` / `community_profiles` / `progress` / `xp_events`, `events` (FEAT-003), then M5/M6 (final switch, `mysqldump` in `deploy/backup.sh`).

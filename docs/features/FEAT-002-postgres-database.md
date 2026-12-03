# FEAT-002: Real database (Postgres) replacing the JSON files

| | |
|---|---|
| **ID** | FEAT-002 |
| **Status** | Not started |
| **Effort** | L (about 10-15 working days; the first safe step, about 3 days) |
| **Priority** | Do before public launch or before the app has a few thousand users. Not needed for a small closed beta. It unlocks events (FEAT-003), memory (FEAT-010), leagues (FEAT-017). |

## 1. In one minute
- Today all user data sits in JSON files that are rewritten whole on every save.
- A real database (PostgreSQL) stores each fact in its own row, can be queried, backed up and restored properly, and handles many users.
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

## 3. What the user will see
Nothing changes on screen. After the migration:
- Sign-in, progress, sessions and settings behave as before.
- No "lost progress" after a server crash.
- The owner can ask questions like "how many people spoke more than 10 minutes this week".

## 4. How it works (explained simply)
**Analogy:** today every customer is a paper folder, and to change one page we re-copy the whole filing cabinet. A database is a proper cabinet with one drawer per kind of thing and a clerk who changes only the page you ask for.

**Technical shape**
- Add `pg` (node-postgres) and one module `server/db.js` (connection pool, `query()`, a simple migration runner reading `server/migrations/NNN_name.sql`).
- Put a thin **repository layer** between routes and storage for `users`, `progress`, `userdata`, `community`, `usage`, `activity`. Routes keep calling the same functions, so the existing tests still apply.
- Migrate **one store at a time** with "dual write": write to both JSON and Postgres, read from JSON, compare, then switch reads, then stop JSON writes.
- Keep the existing validation (`cleanUserData` in `userdata.js`) and the 409 revision rule.
- Phone numbers are personal data: see decision 3.

Draft tables (to be reviewed):

| Table | Main columns |
|---|---|
| `users` | id, mobile (unique), name, created_at, token_version (`v` in `auth.js`), banned, suspended_until |
| `profiles` | user_id, uid, username, avatar, gender, adult, privacy (json), interests |
| `progress` | user_id, xp, streak, last_day, stats (json), plan (json), imported |
| `progress_daily` | user_id, day, xp, speak_s, words, calls, medals |
| `userdata` | user_id, rev, updated_at, data (jsonb) |
| `sessions` | id, user_id, started_at, seconds, kind, companion_id, topic, scores, summary (transcripts: see FEAT-010) |
| `memory_facts` | id, user_id, text, created_at, source_session_id, follow_up_on (FEAT-010) |
| `events` | id, user_id, name, at, props jsonb (FEAT-003) |
| `calls`, `reports`, `blocks`, `mod_actions` | community and moderation data |
| `usage_daily` | user_id, day, chat, stt, tts, other |

## 5. Decisions the OWNER must make
1. **Where does Postgres run?** Same server (cheapest, one more thing to run) or a managed service (monthly cost, backups and restore handled). Recommended: managed Postgres in an Indian region if the budget allows; otherwise the same box with a nightly dump. Price: get a quote (not estimated here).
2. **When?** Before public launch (recommended) or after the beta proves demand. Waiting risks a rushed migration under load.
3. **Phone number storage:** plain (as now), or hashed for lookup with the real number encrypted. Recommended: encrypted at rest, never in logs. Needs legal advice under DPDP.
4. **How long to keep the old JSON as a backup after the switch** (suggested 30 days, then delete).
5. **Downtime window** for the final switch (suggested: 10 minutes at night).

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | `db.js`, migration runner, local Postgres, the `users` table, tests | A migrate command creates tables; a test inserts and reads a user | new `server/db.js`, `server/migrations/`, `package.json` | No |
| M2 | Repository for `usage` and `activity` (simplest; also fixes D12) | Daily counter survives `kill -9`; admin numbers equal the old ones | `server/usage.js`, `server/admin.js` | **Yes (small, safe)** |
| M3 | `users`, `profiles`, `progress` dual write, then read from DB | Existing suites pass against Postgres | `server/auth.js`, `server/community.js`, `server/progress.js` | No |
| M4 | `userdata` and `sessions`, keep the 409 logic | Restore on a new phone still works; the export file is unchanged | `server/userdata.js`, `server/account.js` | No |
| M5 | One-time import script JSON to Postgres, with a dry-run and a count report | Counts match for every table on a copy of real data | new `server/tools/import-json.js` | No |
| M6 | Switch; remove JSON writes; update `DEPLOY.md` backups (`pg_dump`) and a tested restore | A restore on a clean machine passes the suites | `server/DEPLOY.md`, `.env.example` (`DATABASE_URL`) | No |

## 7. The first small step (one week)
- Install Postgres locally, write `db.js`, the migration runner and `usage_daily`.
- Run `usage.js` on the database behind a flag `USE_DB=1`; run the existing authz and crash suites.
- Draft a plain-English "how to restore" page.

## 8. Test plan
- Run the existing server suites unchanged on Postgres (they live in `app/qa/`; report numbers: user data 42/42, moderation 131/131, growth 157/157, crash 77/77, authz 56/57).
- New: an import test with a fake copy of all JSON files and row counts compared; a crash test (kill mid-write); a concurrency test (two saves with the same revision: one gets 409).
- Needs real data: the live server's real files (not checked in the report). Needs a restore drill on a second machine.

## 9. Risks and how to undo
- Import mismatch: dry-run first; keep JSON read-only for 30 days; `USE_DB=0` returns to JSON while dual write has kept it current.
- Slow queries: indexes on `user_id, day`; load test with 5,000 fake accounts.
- Connection limits: pool size setting `PG_POOL_MAX`.
- Rollback: `USE_DB=0` until M6; after M6, restore from the last dump.

## 10. Production checklist
- Security: DB user with least rights, `DATABASE_URL` only in `/etc/bolo.env` (mode 600), TLS to a managed DB, no public port.
- Privacy/DPDP: account deletion must remove rows in every table (`account.js` calls erase functions; mirror them); backups age out (14 days + 4 weeks in the current `restic` example); say so in the privacy page.
- Cost: managed DB monthly price (decision 1).
- Performance: indexes, `EXPLAIN` on admin queries, keep the admin cache (about 10 s).
- Failure paths: if the DB is down the API answers a clear 503 and `/api/health` shows `db:false`.
- Backups: nightly `pg_dump` plus a monthly tested restore (links with FEAT-020).

## 11. How we will know it worked
- Zero data-loss incidents; the restore drill passes; admin numbers equal the old numbers on switch day.
- Admin panel: the System page lists files today. A "database: ok, size, last backup" tile is **not built**; add it in M6.

## 12. Dependencies
- Needs first: none. Helps FEAT-003, FEAT-010, FEAT-015, FEAT-017.
- Do the FEAT-020 backup drill first so a bad migration can be undone.

## 13. Open questions
- Is the live server single-process? (deploy state not verified in the report.)
- Do we keep transcripts server-side? (Today only the newest 20 sessions keep text, `TRANSCRIPT_SESSIONS = 20`; decide in FEAT-010.)
- Should the matching queue and rate limiters move to Redis later? (Not needed until more than one server process.)

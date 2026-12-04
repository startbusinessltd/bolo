// Database migrations: every file server/migrations/NNN_name.sql runs once, in order, and is remembered in the table
// `schema_migrations` (name, when, a checksum of the file). Built on umzug. MySQL cannot undo a table change inside a
// transaction, so each file holds ONE change and a written "-- down:" note saying how to undo it by hand.
//
//   node server/db/migrate.js status    what is applied and what is waiting (changes nothing)
//   node server/db/migrate.js up        applies what is waiting
//
// Safety: refuses `up` when NODE_ENV=production unless DB_MIGRATE=1 is set for that one run (take a dump first, see
// server/DATABASE.md). Two processes cannot migrate at the same time (a named MySQL lock). An applied file that was
// edited afterwards is reported and stops the server start.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mysqlOptions, SESSION_SETUP } from './pool.js';

export const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const LEDGER = `CREATE TABLE IF NOT EXISTS schema_migrations (
  name       VARCHAR(190) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  checksum   CHAR(64) CHARACTER SET ascii NOT NULL,
  applied_at DATETIME(3) NOT NULL,
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

/** The .sql files in order: [{ name, file, sql, checksum }]. Only NNN_name.sql is accepted. */
export function migrationFiles(dir = MIGRATIONS_DIR) {
  return fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((name) => {
    if (!/^\d{3}_[a-z0-9_]+\.sql$/.test(name)) throw new Error(`migration file name not allowed: ${name} (use NNN_lower_case.sql)`);
    const sql = fs.readFileSync(path.join(dir, name), 'utf8');
    return { name, file: path.join(dir, name), sql, checksum: crypto.createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex') };
  });
}

/** The statements of a file: comments removed, split at a `;` that ends a line. */
export function statementsOf(sql) {
  const body = sql.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  return body.split(/;\s*(?:\n|$)/).map((s) => s.trim()).filter(Boolean);
}

async function connect() {
  const mysql = (await import('mysql2/promise')).default;
  const o = await mysqlOptions();
  for (const k of ['waitForConnections', 'connectionLimit', 'queueLimit', 'maxIdle', 'idleTimeout', 'enableKeepAlive']) delete o[k];
  const conn = await mysql.createConnection(o);
  await conn.query(SESSION_SETUP);
  return conn;
}

async function ledger(conn) {
  await conn.query(LEDGER);
  const [rows] = await conn.query('SELECT name, checksum, applied_at FROM schema_migrations ORDER BY name');
  return rows;
}

/** What is applied, what is waiting, and applied files whose text changed since. Never changes anything but the ledger table. */
export async function migrationStatus({ conn: given } = {}) {
  const conn = given || await connect();
  try {
    const files = migrationFiles();
    const done = await ledger(conn);
    const byName = new Map(done.map((r) => [r.name, r]));
    return {
      applied: done.map((r) => r.name),
      pending: files.filter((f) => !byName.has(f.name)).map((f) => f.name),
      changed: files.filter((f) => byName.has(f.name) && byName.get(f.name).checksum !== f.checksum).map((f) => f.name),
      unknown: done.filter((r) => !files.some((f) => f.name === r.name)).map((r) => r.name),
    };
  } finally { if (!given) await conn.end(); }
}

/** Applies every waiting file, in order. Returns the names applied (empty when there was nothing to do). */
export async function migrateUp({ log = console.log } = {}) {
  if (process.env.NODE_ENV === 'production' && process.env.DB_MIGRATE !== '1') {
    throw new Error('Not migrating: NODE_ENV=production. Take a database dump first, then run again with DB_MIGRATE=1 (see server/DATABASE.md).');
  }
  const { Umzug } = await import('umzug');
  const conn = await connect();
  try {
    const [[lock]] = await conn.query("SELECT GET_LOCK('bolo_schema_migrations', 60) AS got");
    if (lock.got !== 1) throw new Error('another process is migrating right now (lock not free after 60 s); try again later');
    try {
      const st = await migrationStatus({ conn });
      if (st.changed.length) throw new Error(`these applied migration files were edited afterwards: ${st.changed.join(', ')}. Never edit an applied file; add a new one.`);
      const files = migrationFiles();
      const umzug = new Umzug({
        migrations: files.map((f) => ({
          name: f.name,
          up: async () => { for (const s of statementsOf(f.sql)) await conn.query(s); },
          down: async () => { throw new Error(`${f.name}: undo by hand, see its "-- down:" note (MySQL cannot roll a table change back)`); },
        })),
        storage: {
          executed: async () => (await ledger(conn)).map((r) => r.name),
          logMigration: async ({ name }) => { await conn.query('INSERT INTO schema_migrations (name, checksum, applied_at) VALUES (?, ?, ?)', [name, files.find((f) => f.name === name).checksum, new Date()]); },
          unlogMigration: async ({ name }) => { await conn.query('DELETE FROM schema_migrations WHERE name = ?', [name]); },
        },
        logger: undefined,
      });
      umzug.on('migrating', ({ name }) => log(`migration ${name}: applying ...`));
      umzug.on('migrated', ({ name }) => log(`migration ${name}: done`));
      const ran = await umzug.up();
      if (!ran.length) log('migrations: nothing to do, the database is up to date');
      return ran.map((m) => m.name);
    } finally { await conn.query("SELECT RELEASE_LOCK('bolo_schema_migrations')"); }
  } finally { await conn.end(); }
}

// ---------------------------------------------------------------- command line
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await import('dotenv/config');
  const cmd = process.argv[2] || 'status';
  try {
    if (cmd === 'up') {
      const ran = await migrateUp();
      console.log(ran.length ? `applied ${ran.length} migration(s)` : 'up to date');
    } else if (cmd === 'status') {
      const s = await migrationStatus();
      console.log(`applied: ${s.applied.length ? s.applied.join(', ') : '(none)'}`);
      console.log(`waiting: ${s.pending.length ? s.pending.join(', ') : '(none)'}`);
      if (s.changed.length) console.log(`EDITED AFTER APPLYING (fix this): ${s.changed.join(', ')}`);
      if (s.unknown.length) console.log(`in the database but not in server/migrations: ${s.unknown.join(', ')}`);
      process.exitCode = s.pending.length || s.changed.length ? 3 : 0;
    } else {
      console.log('usage: node server/db/migrate.js status|up');
      process.exitCode = 2;
    }
  } catch (e) {
    console.error(`migrations FAILED: ${e.code ? `${e.code}: ` : ''}${e.message}`);
    process.exitCode = 1;
  }
}

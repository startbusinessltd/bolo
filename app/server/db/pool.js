// The MySQL connection pool (mysql2/promise). Opened on first use only, so with DB_MODE=json the driver is never
// even loaded. Every connection talks utf8mb4, in UTC, in strict SQL mode. Always `?` placeholders, never SQL built
// from user text.
import fs from 'node:fs';
import { dbConfig } from './config.js';

let pool = null;
let opening = null;

/** The mysql2 options for the settings in the environment (no secret is ever logged). */
export async function mysqlOptions(overrides = {}) {
  const c = dbConfig();
  const base = {
    waitForConnections: true, connectionLimit: c.poolMax, queueLimit: c.queueLimit, maxIdle: c.poolMax, idleTimeout: 60000,
    connectTimeout: c.connectTimeoutMs, enableKeepAlive: true,
    charset: 'utf8mb4_unicode_ci', timezone: 'Z', dateStrings: ['DATE'], supportBigNumbers: true, bigNumberStrings: false,
    multipleStatements: false,
  };
  let where;
  if (c.url) {
    const u = new URL(c.url);
    if (!/^mysql:$/.test(u.protocol)) throw new Error('MYSQL_URL must start with mysql://');
    where = { host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: decodeURIComponent(u.pathname.replace(/^\//, '')) || undefined };
  } else {
    where = { host: c.host, port: c.port, user: c.user, password: c.password, database: c.database };
  }
  let ssl;
  if (c.sslCa) ssl = { ca: await fs.promises.readFile(c.sslCa, 'utf8'), rejectUnauthorized: true };
  else if (['1', 'on', 'true', 'yes', 'required'].includes(c.ssl)) ssl = { rejectUnauthorized: true };
  // Without TLS, MySQL 8 (caching_sha2_password) needs its RSA public key for the first login after each MySQL restart.
  // mysql2 never fetches it over plain TCP (a fake key could steal the password), so we read the trusted key from disk.
  if (c.serverPublicKey) base.serverPublicKey = await fs.promises.readFile(c.serverPublicKey, 'utf8');
  return { ...base, ...where, ...(ssl ? { ssl } : {}), ...overrides };
}

/** Run on every new connection: UTC and strict mode, whatever the server default is. */
export const SESSION_SETUP = "SET time_zone = '+00:00', SESSION sql_mode = 'STRICT_ALL_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION,ONLY_FULL_GROUP_BY'";

/** The shared pool (opened on first call). */
export async function getPool() {
  if (pool) return pool;
  if (!opening) {
    opening = (async () => {
      const mysql = (await import('mysql2/promise')).default;
      const p = mysql.createPool(await mysqlOptions());
      // `conn` is the callback-style connection here; the setup is queued before any other statement on it
      p.on('connection', (conn) => { conn.query(SESSION_SETUP, (err) => { if (err) console.error('db: session setup failed', err.code || err.message); }); });
      pool = p;
      return p;
    })().finally(() => { opening = null; });
  }
  return opening;
}

/** One statement with `?` placeholders. Returns [rows or result, fields] like mysql2. */
export async function query(sql, params = []) {
  const p = await getPool();
  return p.query({ sql, timeout: dbConfig().queryTimeoutMs }, params);
}

const RETRY = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);
/** Runs fn(conn) inside one transaction: commit at the end, roll back on any error, one retry on a deadlock. */
export async function tx(fn) {
  const p = await getPool();
  for (let attempt = 0; ; attempt++) {
    const conn = await p.getConnection();
    try {
      await conn.beginTransaction();
      const out = await fn({ query: (sql, params = []) => conn.query({ sql, timeout: dbConfig().queryTimeoutMs }, params) });
      await conn.commit();
      return out;
    } catch (e) {
      try { await conn.rollback(); } catch { /* the connection may be gone */ }
      if (attempt === 0 && RETRY.has(e?.code)) continue;
      throw e;
    } finally { conn.release(); }
  }
}

/** True when the database answers within the connect timeout. */
export async function ping() {
  const started = Date.now();
  await query('SELECT 1');
  return Date.now() - started;
}

/** Closes the pool (tools and tests; the server simply exits). */
export async function closePool() {
  const p = pool; pool = null;
  if (p) await p.end();
}

/** An error that means "the database cannot be used right now" (as opposed to a bug in our SQL). */
export function isDbUnavailable(e) {
  const c = String(e?.code || '');
  return ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EHOSTUNREACH', 'ECONNRESET', 'EPIPE', 'PROTOCOL_CONNECTION_LOST', 'PROTOCOL_SEQUENCE_TIMEOUT',
    'ER_CON_COUNT_ERROR', 'ER_ACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR', 'ER_SERVER_SHUTDOWN', 'ER_LOCK_WAIT_TIMEOUT', 'POOL_CLOSED', 'POOL_ENQUEUELIMIT'].includes(c)
    || /queue limit|pool is closed|timeout/i.test(String(e?.message || ''));
}

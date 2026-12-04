// The database layer's front door for the server (FEAT-002). See server/DATABASE.md.
//
//   startDatabase()  called once by index.js before the server listens.
//                    json mode (the default): does nothing at all, never fails, never loads the MySQL driver.
//                    dual / mysql mode: checks MySQL is reachable and every migration is applied, then fills the
//                    repositories' caches. Any problem: a clear message and exit 1 (like the production secret checks),
//                    so the server never runs half-connected.
//   stopDatabase()   a wanted stop (SIGTERM / SIGINT): closes the MySQL pool.
//   dbHealth()       the `db` part of the keyed /api/health answer (never in the public one).
import { dbConfig, needsMysql, storeMode, KNOWN_STORES } from './config.js';
import { dbStats } from './mirror.js';

const repos = new Map();
/** Each store module registers its repository here (for the startup warm-up and the health answer). */
export function registerRepo(name, repo) { repos.set(name, repo); return repo; }

let started = false;
let lastPing = { at: 0, ok: null, ms: null, error: null };

function modes() { return Object.fromEntries(KNOWN_STORES.map((s) => [s, storeMode(s)])); }

export async function startDatabase({ exit = (code) => process.exit(code) } = {}) {
  let cfg;
  try { cfg = dbConfig(); } catch (e) {
    console.error(`DATABASE SETTING WRONG: ${e.message}. Not starting. See server/DATABASE.md.`);
    return exit(1);
  }
  if (!needsMysql()) { started = true; return; }                 // json: nothing to do, nothing can fail
  const where = cfg.url ? 'MYSQL_URL' : `${cfg.host}:${cfg.port}/${cfg.database}`;
  try {
    const { ping } = await import('./pool.js');
    const ms = await ping();
    lastPing = { at: Date.now(), ok: true, ms, error: null };
    const { migrationStatus } = await import('./migrate.js');
    const st = await migrationStatus();
    if (st.pending.length || st.changed.length) {
      console.error(`DATABASE NOT READY: ${st.pending.length ? `migrations waiting: ${st.pending.join(', ')}` : ''}${st.changed.length ? ` applied files edited afterwards: ${st.changed.join(', ')}` : ''}. Run "node server/db/migrate.js up" (take a dump first). Not starting.`);
      return exit(1);
    }
    for (const [name, repo] of repos) if (storeMode(name) !== 'json') await repo.warm?.();
    started = true;
    console.log(`database: ${Object.entries(modes()).map(([s, m]) => `${s}=${m}`).join(', ')} (MySQL answered in ${ms} ms, ${st.applied.length} migrations applied)`);
  } catch (e) {
    console.error(`DATABASE UNREACHABLE (${where}): ${e.code ? `${e.code}: ` : ''}${String(e.message || e).split('\n')[0]}. The stores ${Object.entries(modes()).filter(([, m]) => m !== 'json').map(([s, m]) => `${s}=${m}`).join(', ')} need MySQL. Fix the connection, or set DB_MODE=json (and clear DB_MODE_<STORE>). Not starting.`);
    return exit(1);
  }
}

/** For the keyed health answer. Pings MySQL at most every 5 s. ok:false means the database did not answer. */
export async function dbHealth() {
  const cfg = (() => { try { return dbConfig(); } catch { return null; } })();
  if (!cfg) return { mode: 'invalid', ok: false };
  const out = { mode: cfg.mode, stores: modes(), started };
  if (!needsMysql()) return { ...out, ok: true };
  if (Date.now() - lastPing.at > 5000) {
    try {
      const { ping } = await import('./pool.js');
      lastPing = { at: Date.now(), ok: true, ms: await ping(), error: null };
    } catch (e) { lastPing = { at: Date.now(), ok: false, ms: null, error: String(e?.code || 'ERROR') }; }
  }
  return { ...out, ok: lastPing.ok === true, pingMs: lastPing.ms, ...(lastPing.error ? { error: lastPing.error } : {}), jsonShadow: cfg.mode === 'mysql' ? cfg.jsonShadow : undefined, ...dbStats };
}

/** A wanted stop: closes the MySQL pool after the last query (json mode: nothing to do, the driver is never loaded). Never throws. */
export async function stopDatabase() {
  try {
    if (!needsMysql()) return;
    const { closePool } = await import('./pool.js'); await closePool();
  } catch (e) { console.error('database pool not closed', e?.code || e?.message); }
}

/** True when a repository error means "the database is not available" (the route answers 503 DB_DOWN). */
export { isDbUnavailable } from './pool.js';

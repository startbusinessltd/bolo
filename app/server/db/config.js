// Database settings (FEAT-002). Read once from the environment; nothing here opens a connection.
//
//   DB_MODE   json | dual | mysql   (default json: the JSON files only, exactly as before)
//   DB_STORES which stores follow DB_MODE, comma separated (known: usage, userdata, memory). Stores not listed stay on JSON.
//   DB_MODE_<STORE>  optional per-store override, e.g. DB_MODE_USAGE=mysql while DB_MODE=dual for the rest
//   DB_JSON_SHADOW  in mysql mode, keep writing the JSON files too so `DB_MODE=json` is a lossless rollback (default 1;
//                   set 0 only at the final switch, FEAT-002 M6)
//
// See server/DATABASE.md for the full list (MYSQL_URL or MYSQL_HOST/PORT/USER/PASSWORD/DATABASE, MYSQL_SSL, pool, timeouts).

export const MODES = ['json', 'dual', 'mysql'];
/** Every store that has a MySQL implementation today. Later milestones add progress, community, activity, events. */
export const KNOWN_STORES = ['usage', 'userdata', 'memory'];

const str = (name, def = '') => String(process.env[name] ?? def).trim();
const int = (name, def, lo, hi) => {
  const raw = str(name);
  if (!raw) return def;
  const v = Number(raw);
  if (!Number.isInteger(v) || v < lo || v > hi) throw new Error(`${name} must be a whole number from ${lo} to ${hi} (it is "${raw}")`);
  return v;
};
const flag = (name, def) => { const v = str(name).toLowerCase(); if (!v) return def; return !['0', 'false', 'no', 'off'].includes(v); };

let cached = null;
/** Throws a plain-language Error when a setting is wrong (the server then refuses to start). */
export function dbConfig() {
  if (cached) return cached;
  const mode = str('DB_MODE', 'json').toLowerCase() || 'json';
  if (!MODES.includes(mode)) throw new Error(`DB_MODE must be json, dual or mysql (it is "${mode}")`);
  const stores = str('DB_STORES').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  const unknown = stores.filter((s) => !KNOWN_STORES.includes(s));
  if (unknown.length) throw new Error(`DB_STORES names a store that has no database version yet: ${unknown.join(', ')} (known: ${KNOWN_STORES.join(', ')})`);
  const perStore = {};
  for (const s of KNOWN_STORES) {
    const v = str(`DB_MODE_${s.toUpperCase()}`).toLowerCase();
    if (v && !MODES.includes(v)) throw new Error(`DB_MODE_${s.toUpperCase()} must be json, dual or mysql (it is "${v}")`);
    if (v) perStore[s] = v;
  }
  cached = {
    mode,
    perStore,
    stores: [...new Set(stores)],
    jsonShadow: flag('DB_JSON_SHADOW', true),
    url: str('MYSQL_URL'),
    host: str('MYSQL_HOST', '127.0.0.1'),
    port: int('MYSQL_PORT', 3306, 1, 65535),
    user: str('MYSQL_USER', 'bolo_app'),
    password: process.env.MYSQL_PASSWORD ?? '',
    database: str('MYSQL_DATABASE', 'bolo'),
    ssl: str('MYSQL_SSL').toLowerCase(),               // '' / off | on (system CAs) | path given in MYSQL_SSL_CA
    sslCa: str('MYSQL_SSL_CA'),
    serverPublicKey: str('MYSQL_SERVER_PUBLIC_KEY'),   // path to the MySQL server's RSA public key (caching_sha2_password without TLS)
    poolMax: int('MYSQL_POOL_MAX', 10, 1, 200),
    queueLimit: int('MYSQL_QUEUE_LIMIT', 100, 0, 100000),
    connectTimeoutMs: int('MYSQL_CONNECT_TIMEOUT_MS', 5000, 500, 120000),
    queryTimeoutMs: int('MYSQL_QUERY_TIMEOUT_MS', 10000, 500, 600000),
  };
  return cached;
}

/** 'json' | 'dual' | 'mysql' for one store: DB_MODE_<STORE> when set; else DB_MODE when the store is listed in DB_STORES; else 'json'. */
export function storeMode(name) {
  let c;
  try { c = dbConfig(); } catch { return 'json'; }               // a wrong setting: startDatabase() says so and stops the start
  if (c.perStore[name]) return c.perStore[name];
  return c.mode !== 'json' && c.stores.includes(name) ? c.mode : 'json';
}

/** True when at least one store needs MySQL (so the pool, the migration check and the startup check are needed). */
export const needsMysql = () => KNOWN_STORES.some((s) => storeMode(s) !== 'json') || (learningSwitchOn() && mysqlConfigured());

/** True when MYSQL_URL / MYSQL_HOST / MYSQL_DATABASE / MYSQL_PASSWORD is set on purpose (the defaults above do not count). */
export const mysqlConfigured = () => ['MYSQL_URL', 'MYSQL_HOST', 'MYSQL_DATABASE', 'MYSQL_PASSWORD'].some((k) => str(k)) || KNOWN_STORES.some((s) => storeMode(s) !== 'json');

/** Adaptive Learning switches (read here, not in server/learning, so this file stays free of cycles). All default off. */
export const LEARNING_SWITCHES = ['PROGRAMS_ON', 'LEARNER_ON', 'VISION_ON', 'EXCHANGE_ON'];
export const switchOn = (name) => ['1', 'true', 'yes', 'on'].includes(str(name).toLowerCase());
export const learningSwitchOn = () => LEARNING_SWITCHES.some(switchOn);

/** For tests only: forget the parsed settings so a changed environment is read again. */
export function resetDbConfigForTests() { cached = null; }

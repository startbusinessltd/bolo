// Shared helpers for the Adaptive Learning tests (qa/v19-*.mjs). Not a test itself.
//   - ports: ONLY 8970-8999 (never 8787 or 5199); a fresh temp DATA_DIR for every server (never app/data)
//   - MySQL: the settings come from a KEY=VALUE file (default: the scratchpad file named below, or --env-file <path>, or MYSQL_* in the
//     environment). Only the user and databases of the test setup are used: databases are named <MYSQL_DATABASE_PREFIX>_<random> (bolo_test_*),
//     created here and DROPPED at the end. The settings are loaded in code and never printed (the password is replaced by *** in any output).
//   - test accounts are 90000xxxxx numbers, signed in through the real OTP path (the dev code the server returns outside production)
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const args = process.argv.slice(2);
export const argOf = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
export const hasArg = (n) => args.includes(n);

/** The test ports. Each test file has its own block so two files can run at the same time. */
export const PORT_BLOCK = { revision: 8990, catchup: 8992, milestones: 8994, foundation: 8970, content: 8985, vision: 8976, day: 8981, uiExchange: 8987, uiDay: 8986, uiM6: 8995, admin: 8999 };   // intel: 8995 (qa/v19-intel.mjs); admin: 8999 only, servers started one after the other (qa/v19-admin.mjs)
export function portOf(block, n) {
  const p = PORT_BLOCK[block] + n;
  if (!(p >= 8970 && p <= 8999) || p === 8787 || p === 5199) throw new Error(`test port ${p} is outside 8970-8999`);
  return p;
}

// ---------------------------------------------------------------- MySQL settings (never printed)
const DEFAULT_ENV_FILE = 'C:\\Users\\ankit\\AppData\\Local\\Temp\\claude\\cfa8233ac7fce18c\\be8bf4db-ff08-41e2-b1a4-78f90b40719d\\scratchpad\\bolo-test-mysql.env';
const fileEnv = {};
{
  const f = argOf('--env-file') || process.env.BOLO_TEST_MYSQL_ENV || (fs.existsSync(DEFAULT_ENV_FILE) ? DEFAULT_ENV_FILE : '');
  if (f && fs.existsSync(f)) {
    for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && !line.trim().startsWith('#')) fileEnv[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}
const setting = (k, d = '') => fileEnv[k] ?? process.env[k] ?? d;
export const MY = {
  host: setting('MYSQL_HOST', '127.0.0.1'), port: Number(setting('MYSQL_PORT', '3306')), user: setting('MYSQL_USER', ''),
  password: setting('MYSQL_PASSWORD', ''), prefix: setting('MYSQL_DATABASE_PREFIX', 'bolo_test'), publicKey: setting('MYSQL_SERVER_PUBLIC_KEY', ''),
};
export const hide = (s) => (MY.password ? String(s).split(MY.password).join('***') : String(s));
if (MY.user && MY.user !== 'bolo_test') throw new Error('the learning tests use only the MySQL user bolo_test');

// ---------------------------------------------------------------- tiny test runner
export function runner(title) {
  const st = { passed: 0, failed: 0, skipped: 0, fails: [] };
  const check = (name, ok, detail = '') => {
    if (ok) { st.passed++; console.log(`PASS  ${name}`); return true; }
    st.failed++; st.fails.push(name);
    console.log(`FAIL  ${name}  -> ${hide(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400)}`);
    return false;
  };
  const skip = (name, why) => { st.skipped++; console.log(`SKIP  ${name}  (${why})`); };
  const section = (t) => console.log(`\n== ${t}`);
  const summary = () => {
    console.log(`\n${title}: ${st.passed} passed, ${st.failed} failed${st.skipped ? `, ${st.skipped} skipped` : ''}`);
    if (st.fails.length) console.log(`failed: ${st.fails.join(' | ')}`);
    process.exitCode = st.failed ? 1 : 0;
  };
  return { check, skip, section, summary, st };
}

// ---------------------------------------------------------------- MySQL test databases
let mysql = null; let admin = null;
const created = [];
/** '' when the throwaway-database connection works, else the reason (never contains the password). */
export async function connectAdmin() {
  if (!MY.user) return 'no MySQL settings (MYSQL_USER is empty)';
  try {
    mysql = (await import('mysql2/promise')).default;
    admin = await mysql.createConnection({ host: MY.host, port: MY.port, user: MY.user, password: MY.password, charset: 'utf8mb4_unicode_ci', timezone: 'Z', dateStrings: ['DATE'], ...(MY.publicKey ? { serverPublicKey: fs.readFileSync(MY.publicKey) } : {}) });
    await admin.query('SELECT 1');
    return '';
  } catch (e) { return `cannot connect: ${e.code || ''} ${hide(e.message).split('\n')[0]}`; }
}
export async function newDb() {
  const name = `${MY.prefix}_${crypto.randomBytes(5).toString('hex')}`;
  if (!/^bolo_test_[a-z0-9_]+$/.test(name)) throw new Error('test databases must be named bolo_test_*');
  await admin.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  created.push(name);
  return name;
}
/** SQL against one test database from the admin connection. `DB.table` is rewritten to the database name. */
export const q = async (db, sql, params = []) => (await admin.query(sql.replace(/\bDB\./g, `\`${db}\`.`), params))[0];
export const myEnv = (db) => ({ MYSQL_URL: '', MYSQL_HOST: MY.host, MYSQL_PORT: String(MY.port), MYSQL_USER: MY.user, MYSQL_PASSWORD: MY.password, MYSQL_DATABASE: db, MYSQL_SERVER_PUBLIC_KEY: MY.publicKey });
export async function dropAll() {
  for (const n of created.splice(0)) { try { if (/^bolo_test_[a-z0-9_]+$/.test(n)) await admin.query(`DROP DATABASE IF EXISTS \`${n}\``); } catch { /* best effort */ } }
  try { await admin?.end(); } catch { /* closed */ }
}

// ---------------------------------------------------------------- child processes
export const CLEAN = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(DB_|MYSQL_|PROGRAMS_ON|LEARNER_ON|VISION_|EXCHANGE_ON|CALL_CAPTIONS_ON|DAILY_|FREE_DAILY_|AI_COST_|BOLO_TEST_|AGE_GATE|MIN_AGE|NODE_ENV)/.test(k)));
export function run(script, argv, env = {}) {
  const r = spawnSync(process.execPath, [script, ...argv], { cwd: APP, env: { ...CLEAN, ...env }, encoding: 'utf8', timeout: 180000 });
  return { code: r.status, out: hide(`${r.stdout || ''}${r.stderr || ''}`) };
}
export const migrate = (db) => run('server/db/migrate.js', ['up'], { ...myEnv(db) });

export const tmpDir = (tag = 'v19') => fs.mkdtempSync(path.join(os.tmpdir(), `bolo-${tag}-`));
const servers = [];
/** Starts server/index.js on `port` with a fresh temp DATA_DIR. env overrides; { expectExit } waits for the process to stop on its own. */
export async function startServer(port, env = {}, { expectExit = false } = {}) {
  const dir = env.DATA_DIR || tmpDir('srv');
  const e = {
    ...CLEAN, PORT: String(port), DATA_DIR: dir, TTS_CACHE_DIR: path.join(dir, 'tts-cache'), NODE_ENV: '', AUTH_REQUIRED: 'true',
    AUTH_SECRET: 'qa-v19-secret-0123456789abcdef0123456789', HEALTH_KEY: 'qa-v19-health', ...env,
  };
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, env: e, stdio: ['ignore', 'pipe', 'pipe'] });
  const s = { port, dir, child, out: '', exited: false, code: null, base: `http://127.0.0.1:${port}` };
  child.stdout.on('data', (d) => { s.out += d; }); child.stderr.on('data', (d) => { s.out += d; });
  child.on('exit', (c) => { s.exited = true; s.code = c; });
  servers.push(s);
  for (let i = 0; i < 100; i++) {
    if (s.exited) break;
    try { if ((await fetch(`${s.base}/api/health`)).ok) break; } catch { /* not yet */ }
    await sleep(250);
  }
  if (expectExit) for (let i = 0; i < 60 && !s.exited; i++) await sleep(250);
  s.log = () => hide(s.out);
  return s;
}
export async function stop(s) {
  if (!s || s.exited) return;
  s.child.kill();
  for (let i = 0; i < 50 && !s.exited; i++) await sleep(100);
  for (let i = 0; i < 40; i++) { try { await fetch(`${s.base}/api/health`, { signal: AbortSignal.timeout(300) }); await sleep(100); } catch { break; } }
}
export async function stopAll() { for (const s of servers.splice(0)) await stop(s); }

export async function call(s, token, method, url, body, headers = {}) {
  const h = { ...headers }; if (token) h.Authorization = `Bearer ${token}`; if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(s.base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const raw = await r.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* not json */ }
  return { status: r.status, json, raw, headers: r.headers };
}

// ---------------------------------------------------------------- test accounts: 90000xxxxx through the real OTP path
let seq = 0;
const stamp = Date.now() % 100000;
export const testMobile = () => `90000${String((stamp + ++seq) % 100000).padStart(5, '0')}`;
export async function signIn(s, mobile = testMobile()) {
  const a = await call(s, '', 'POST', '/api/auth/otp/send', { mobile });
  const v = await call(s, '', 'POST', '/api/auth/otp/verify', { mobile, code: a.json.devCode });
  if (!v.json.token) throw new Error(`sign-in failed ${a.status}/${v.status}`);
  return { mobile, token: v.json.token };
}
/** Answers the age question as an adult (needs AGE_GATE=1 on the server). */
export async function setAdult(s, u) {
  const y = new Date().getUTCFullYear() - 30;
  return call(s, u.token, 'POST', '/api/me/age', { year: y, month: 6 });
}
export const readJsonFile = (dir, name) => { try { return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch { return null; } };
export const copyDir = (from, to) => fs.cpSync(from, to, { recursive: true });

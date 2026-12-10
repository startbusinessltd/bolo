// Bolo v8 QA (FEAT-022 Part 4): what Kai remembers is kept on the server per account.
// Plain Node. Starts its OWN throwaway API server on port 8958 (fresh temp DATA_DIR, stub tutor, no AI or SMS key) and stops it.
//   node qa/v8-memory.mjs                    json mode
//   node qa/v8-memory.mjs --env-file <path>  also the MySQL repository (settings as qa/v6-db.mjs: MYSQL_HOST, MYSQL_PORT, MYSQL_USER,
//                                            MYSQL_PASSWORD, MYSQL_DATABASE_PREFIX; a throwaway database <prefix>_mem_<random>, dropped at
//                                            the end; the password is never printed). Without MySQL settings that part is skipped.
//
// Checks: the pure helpers (personal details refused, near-duplicates merged, the topic picks the facts, summary parsing);
// a talk keeps the model's new fact and moves the phone's old list to the server once; only relevant facts (max 8) reach the
// prompt; forget one / forget all (and an old phone cannot bring a forgotten fact back); over 40 facts are summarised;
// a 13-17 account keeps and sends nothing (and its saved document loses `memory`); the export has it; account deletion
// leaves no fact in the data folder; MEMORY_SERVER=0 goes back to the phone's list.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8958;
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = `mem-qa-${crypto.randomBytes(12).toString('hex')}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-mem-'));
const VERSION = '2026-12-v2';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; let failed = 0; let skipped = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failed++; fails.push(name); console.log(`FAIL  ${name}  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`); } return !!ok; };
const section = (s) => console.log(`\n== ${s}`);
const args = process.argv.slice(2);
const argOf = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };

// ---------------------------------------------------------------- 1. pure helpers (imported with DATA_DIR = the temp folder)
process.env.DATA_DIR = path.join(DATA, 'unit'); fs.mkdirSync(process.env.DATA_DIR);
const M = await import(pathToFileURL(path.join(APP, 'server/memory.js')).href);
section('pure helpers');
check('a phone number is personal', M.personalDetail('My number is 90000 12345'));
check('an email is personal', M.personalDetail('mail me at a.b@example.com'));
check('an Aadhaar mention is personal', M.personalDetail('my aadhaar is pending'));
check('a plain fact is not personal', !M.personalDetail('Works as a nurse in Pune and loves cricket'));
check('cleanText cuts to 200 and one line', M.cleanText(`a\n\n${'x'.repeat(300)}`).length === 200 && !M.cleanText('a\nb').includes('\n'));
let doc = { facts: [], forgotten: [] };
let r = M.addFacts(doc, ['Loves playing cricket on Sundays', 'Works as a nurse in Pune']);
check('addFacts adds two facts', r.changed && r.facts.length === 2, r.facts);
doc = { ...doc, facts: r.facts };
r = M.addFacts(doc, ['Loves playing cricket on Sundays!']);
check('a near-duplicate replaces the old fact (still two)', r.changed && r.facts.length === 2 && r.facts.some((f) => f.text.endsWith('!')), r.facts);
r = M.addFacts(doc, ['Works as a nurse in Pune']);
check('the same text again: no change', !r.changed);
r = M.addFacts(doc, ['Call me on 9000012345']);
check('a personal fact is never added', !r.changed && r.facts.length === 2);
const many = Array.from({ length: 70 }, (_, i) => ({ id: `f${i}`, text: `fact number ${i} about topic${i}`, topic: '', at: i, uses: i % 3 }));
check('trimFacts keeps 60', M.trimFacts(many, 60).length === 60);
const picked = M.pickFacts([...many.slice(0, 20), { id: 'c', text: 'Loves cricket and watches every IPL match', topic: '', at: 0, uses: 0 }], 'Let us talk about the cricket match yesterday');
check('pickFacts: at most 8', picked.length === 8);
check('pickFacts: the relevant (old) fact comes first', picked[0].id === 'c', picked.map((f) => f.id));
check('parseSummary takes a good answer', JSON.stringify(M.parseSummary('{"facts":["Is a nurse","Likes cricket"]}', JSON.parse)) === '["Is a nurse","Likes cricket"]');
check('parseSummary refuses a chat-shaped answer', M.parseSummary('{"reply":"hi"}', JSON.parse) === null);
check('parseSummary drops personal facts', JSON.stringify(M.parseSummary('{"facts":["Phone 9000012345","Likes tea"]}', JSON.parse)) === '["Likes tea"]');
const cd = M.cleanDoc({ facts: [{ id: 'a', text: 'ok fact' }, { id: 'a', text: 'dup id' }, { id: '<bad>', text: 'x' }, { text: 'no id' }, 'junk'], forgotten: ['zz', '0123456789abcdef'] });
check('cleanDoc keeps only good facts and fingerprints', cd.facts.length === 1 && cd.forgotten.length === 1, cd);

// ---------------------------------------------------------------- server
let srv = null;
async function start(extra = {}) {
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'], env: {
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(DB_|MYSQL_)/.test(k))),
    PORT: String(PORT), DATA_DIR: path.join(DATA, 'srv'), TTS_CACHE_DIR: path.join(DATA, 'tts-cache'), AUTH_REQUIRED: 'true', AUTH_SECRET: SECRET, ADMIN_KEY: 'mem-qa-admin-key-0123456789',
    NODE_ENV: '', BOLO_TEST_LLM: 'stub', DB_MODE: 'json', AGE_GATE: '1', AGE_MIN_YEARS: '', AGE_ADULT_YEARS: '', AGE_REQUIRE_KNOWN: '0', AGE_CONSENT_VERSION: VERSION,
    GROQ_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '', FAST2SMS_API_KEY: '', MOD_WEBHOOK_URL: '', MEMORY_SERVER: '', ...extra } });
  const s = { child, out: '', exited: false };
  child.stdout.on('data', (d) => { s.out += d; }); child.stderr.on('data', (d) => { s.out += d; });
  child.on('exit', () => { s.exited = true; });
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* not yet */ } if (s.exited) break; await sleep(150); }
  if (s.exited) throw new Error(`server did not start:\n${s.out.slice(-1500)}`);
  srv = s;
}
async function stop() {
  if (!srv || srv.exited) return;
  const gone = new Promise((res) => srv.child.once('exit', res));
  srv.child.kill();
  await Promise.race([gone, sleep(5000)]);
}
async function call(token, method, url, body) {
  const h = {}; if (token) h.Authorization = `Bearer ${token}`; if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await fetch(BASE + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  const raw = await res.text(); let json = {}; try { json = JSON.parse(raw); } catch { /* not json */ }
  return { status: res.status, json, raw };
}
// DPDP opt-in (server/consentlog.js): these accounts ticked every sign-up box, so events and AI memory are on
const CONSENTS = { service: true, memory: true, analytics: true };
async function signIn(mobile) {
  const s = await call('', 'POST', '/api/auth/otp/send', { mobile });
  if (!s.json.devCode) throw new Error(`no devCode (status ${s.status})`);
  const v = await call('', 'POST', '/api/auth/otp/verify', { mobile, code: s.json.devCode, consents: CONSENTS });
  if (!v.json.token) throw new Error(`sign-in failed ${v.status}`);
  return v.json.token;
}
const IST = new Date(Date.now() + 5.5 * 3600000);
const ago = (years) => { const t = IST.getUTCFullYear() * 12 + IST.getUTCMonth() - years * 12 - 2; return { year: Math.floor(t / 12), month: (t % 12) + 1 }; };
async function adult(mobile) { const t = await signIn(mobile); const a = await call(t, 'POST', '/api/me/age', ago(30)); if (a.json.age?.band !== '18+') throw new Error(`adult setup ${a.status} ${a.raw.slice(0, 120)}`); return t; }
async function teen(mobile, parent) {
  const t = await signIn(mobile);
  const a = await call(t, 'POST', '/api/me/age', ago(15));
  if (a.json.age?.band !== '13-17') throw new Error(`teen setup ${a.status} ${a.raw.slice(0, 120)}`);
  const s = await call(t, 'POST', '/api/me/consent/send', { parentMobile: parent, declared: true, parentBirthYear: 1980 });
  const v = await call(t, 'POST', '/api/me/consent/verify', { code: s.json.devCode, textVersion: VERSION });
  if (v.status !== 200) throw new Error(`consent ${v.status} ${v.raw.slice(0, 120)}`);
  return t;
}
const chat = (tok, say, { memory = [], context = '', mode = 'chat' } = {}) => call(tok, 'POST', '/api/chat', { messages: [{ role: 'user', content: say }], profile: { name: 'Asha', learnLang: 'en', explainLang: 'hi', memory }, mode, context });
const facts = async (tok) => (await call(tok, 'GET', '/api/memory')).json.facts || [];
async function until(fn, ms = 4000) { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(100); } return fn(); }
const MEMFILE = () => path.join(DATA, 'srv', 'memory.json');

const A = '9000081001'; const B = '9000081002'; const T = '9000081003'; const P = '9000081009';
try {
  await start();
  section('adult account: keep, move, pick');
  const tA = await adult(A);
  r = await call(tA, 'GET', '/api/memory');
  check('GET /api/memory: on, empty at first', r.status === 200 && r.json.on === true && r.json.facts.length === 0, r);
  check('GET /api/memory without sign-in: 401', (await call('', 'GET', '/api/memory')).status === 401);
  r = await chat(tA, 'I am fine [[memory:Works as a nurse at a hospital in Pune]]', { memory: ['Has a younger brother called Ravi', 'Loves watching cricket matches'] });
  check('chat answers normally and carries the new fact', r.status === 200 && r.json.memory === 'Works as a nurse at a hospital in Pune', r.json);
  let f = await until(async () => { const x = await facts(tA); return x.length >= 3 ? x : null; });
  check('the phone\'s old list and the new fact are on the server (3 facts)', f?.length === 3, f);
  check('facts have id, text, at', f?.every((x) => typeof x.id === 'string' && typeof x.text === 'string' && typeof x.at === 'number'));
  r = await chat(tA, 'ok [[memory:My mobile number is 9000012345]]');
  await sleep(400);
  check('a personal detail (phone number) is not kept', (await facts(tA)).length === 3);
  r = await chat(tA, 'ok [[memory:Works as a nurse at a hospital in Pune city]]');
  await sleep(400);
  f = await facts(tA);
  check('a near-duplicate replaces, not adds', f.length === 3 && f.some((x) => x.text.endsWith('Pune city')), f);
  // 12 more facts, then a cricket talk: the cricket fact must be in the prompt, at most 8 facts sent
  for (let i = 0; i < 12; i++) await chat(tA, `ok [[memory:Fact ${i}: enjoys hobby${i} with friends${i}]]`);
  await until(async () => (await facts(tA)).length >= 15);
  check('15 facts kept', (await facts(tA)).length === 15);
  const json = JSON.parse(fs.readFileSync(MEMFILE(), 'utf8'));
  check('memory.json holds the account', Array.isArray(json[A]?.facts) && json[A].facts.length === 15);

  section('only relevant facts reach the tutor');
  // the stub cannot show the prompt, so check through the same selection the route uses
  const picked8 = M.pickFacts(json[A].facts, 'Let us talk about the cricket match yesterday');
  check('the topic "cricket" picks the cricket fact first', picked8[0].text.includes('cricket'), picked8.map((x) => x.text));
  check('at most 8 are sent', picked8.length === 8);
  const before = JSON.parse(fs.readFileSync(MEMFILE(), 'utf8'))[A].facts.find((x) => x.text.includes('cricket')).uses;
  await chat(tA, 'Let us talk about the cricket match yesterday [[memory:Supports the Mumbai team in cricket]]', { context: 'Talk about cricket' });
  await sleep(500);
  const after = JSON.parse(fs.readFileSync(MEMFILE(), 'utf8'))[A].facts.find((x) => x.text === 'Loves watching cricket matches');
  check('a fact used in a talk is counted (uses + 1)', after && after.uses === before + 1, { before, after });

  section('forget');
  r = await call(tA, 'POST', '/api/memory/forget', { text: 'Has a younger brother called Ravi' });
  check('forget by text: 200', r.status === 200 && r.json.ok === true, r);
  f = await facts(tA);
  check('the fact is gone', !f.some((x) => x.text.includes('Ravi')));
  await chat(tA, 'hello', { memory: ['Has a younger brother called Ravi'] });
  await sleep(400);
  check('an older phone cannot bring a forgotten fact back', !(await facts(tA)).some((x) => x.text.includes('Ravi')));
  check('memory.json keeps no forgotten text (only a fingerprint)', !fs.readFileSync(MEMFILE(), 'utf8').includes('Ravi'));
  const one = (await facts(tA))[0];
  r = await call(tA, 'POST', '/api/memory/forget', { id: one.id });
  check('forget by id', r.status === 200 && !(await facts(tA)).some((x) => x.id === one.id));
  check('forget with nothing: 400', (await call(tA, 'POST', '/api/memory/forget', {})).status === 400);

  section('summary above 40 facts');
  for (let i = 0; i < 32; i++) await chat(tA, `ok [[memory:Extra note ${i}: visited place${i} and liked food${i}]]`);
  f = await until(async () => { const x = await facts(tA); return x.length <= 40 && x.some((y) => y.text.startsWith('Summary of')) ? x : null; }, 8000);
  check('over 40: the oldest are folded into a summary fact, 40 or fewer left', !!f && f.length <= 40, (await facts(tA)).length);

  // verifier finding: the phone keeps sending its old list; after the move it must never be merged back in (that undid the summary)
  const sumFile = () => JSON.parse(fs.readFileSync(MEMFILE(), 'utf8'))[A];
  const nAfter = (await facts(tA)).length;
  const oldPhone = Array.from({ length: 30 }, (_, i) => `Extra note ${i}: visited place${i} and liked food${i}`);
  await chat(tA, 'hello again', { memory: oldPhone });
  await sleep(500);
  check('after the move, the old phone list is not merged back (no growth, no new summary)', (await facts(tA)).length === nAfter && sumFile().migrated === true, { before: nAfter, after: (await facts(tA)).length });
  const tN = await adult('9000081004');
  await chat(tN, 'hi', { memory: ['Teaches maths at a school'] });
  await until(async () => (await facts(tN)).length === 1);
  await chat(tN, 'hi', { memory: ['Teaches maths at a school', 'Owns a small bakery shop'] });
  await sleep(400);
  check('the phone list is moved only on the first talk', (await facts(tN)).length === 1, await facts(tN));

  section('export and erase');
  r = await call(tA, 'GET', '/api/account/export');
  check('the data export has tutorMemory with the facts', r.status === 200 && Array.isArray(r.json.tutorMemory?.facts) && r.json.tutorMemory.facts.length > 0 && !('forgotten' in r.json.tutorMemory), r.json.tutorMemory);
  const tB = await adult(B);
  await chat(tB, 'hi [[memory:Studies engineering in Nagpur]]');
  await until(async () => (await facts(tB)).length === 1);
  r = await call(tA, 'DELETE', '/api/memory');
  check('forget everything: 200 and empty', r.status === 200 && (await facts(tA)).length === 0);
  await chat(tA, 'hi [[memory:Drinks chai every morning]]');
  await until(async () => (await facts(tA)).length === 1);
  r = await call(tA, 'POST', '/api/account/delete', {});
  check('account deletion: 200', r.status === 200, r);
  const file = fs.readFileSync(MEMFILE(), 'utf8');
  check('memory.json: nothing of the deleted account', !file.includes(A) && !file.includes('chai'));
  const bak = fs.existsSync(`${MEMFILE()}.bak`) ? fs.readFileSync(`${MEMFILE()}.bak`, 'utf8') : '';
  check('memory.json.bak: nothing of the deleted account', !bak.includes(A) && !bak.includes('chai'));
  check('the other account is untouched', (await facts(tB)).length === 1);

  section('13-17 account: nothing kept, nothing sent');
  const tT = await teen(T, P);
  r = await chat(tT, 'hello [[memory:Goes to Kendriya Vidyalaya school in Delhi]]', { memory: ['Lives near the big park'] });
  check('teen chat answers, with the minor rules and no new fact', r.status === 200 && r.json.reply.includes('[[minor]]') && r.json.memory === null, r.json);
  await sleep(400);
  check('teen: nothing on the server', (await facts(tT)).length === 0 && !fs.readFileSync(MEMFILE(), 'utf8').includes(T));
  r = await call(tT, 'PUT', '/api/me/data', { baseRev: 0, data: { name: 'Teen', memory: ['Lives near the big park'] } });
  const saved = await call(tT, 'GET', '/api/me/data');
  check('teen: the saved document keeps no memory', r.status === 200 && saved.json.data && !('memory' in saved.json.data), saved.json);

  section('MEMORY_SERVER=0');
  await stop();
  await start({ MEMORY_SERVER: '0' });
  r = await call(tB, 'GET', '/api/memory');
  check('switched off: on=false, no facts', r.status === 200 && r.json.on === false && r.json.facts.length === 0, r.json);
  r = await chat(tB, 'hi [[memory:Plays the guitar]]');
  check('switched off: chat still works and returns the fact for the phone', r.status === 200 && r.json.memory === 'Plays the guitar');
  await sleep(300);
  const fileOff = JSON.parse(fs.readFileSync(MEMFILE(), 'utf8'));
  check('switched off: the server keeps nothing new', fileOff[B].facts.length === 1);
} catch (e) {
  failed++; fails.push(`crash: ${e.message}`); console.log(`FAIL  crash: ${e.stack || e}`);
  if (srv) console.log(srv.out.slice(-1500));
} finally { await stop(); }

// ---------------------------------------------------------------- 3. MySQL repository (optional)
section('MySQL repository (learner_memory)');
const fileEnv = {};
if (argOf('--env-file')) for (const line of fs.readFileSync(argOf('--env-file'), 'utf8').split(/\r?\n/)) { const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/); if (m) fileEnv[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
const set = (k, d = '') => fileEnv[k] ?? process.env[k] ?? d;
if (!set('MYSQL_USER')) { skipped++; console.log('SKIP  no MySQL settings (pass --env-file with the bolo_test user)'); }
else {
  const prefix = set('MYSQL_DATABASE_PREFIX', 'bolo_test');
  if (!/^bolo_test/.test(prefix) || set('MYSQL_USER') === 'root') throw new Error('MySQL tests only with the bolo_test user and bolo_test_* databases');
  const dbName = `${prefix}_mem_${crypto.randomBytes(4).toString('hex')}`;
  const { createRequire } = await import('node:module');
  const mysql = createRequire(path.join(APP, 'package.json'))('mysql2/promise');
  const conn = { host: set('MYSQL_HOST', '127.0.0.1'), port: Number(set('MYSQL_PORT', '3306')), user: set('MYSQL_USER'), password: set('MYSQL_PASSWORD') };
  const pk = set('MYSQL_SERVER_PUBLIC_KEY'); if (pk) conn.serverPublicKey = fs.readFileSync(pk, 'utf8');
  let admin;
  try {
    admin = await mysql.createConnection(conn);
    await admin.query(`CREATE DATABASE \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    const env = { ...process.env, MYSQL_URL: '', MYSQL_HOST: conn.host, MYSQL_PORT: String(conn.port), MYSQL_USER: conn.user, MYSQL_PASSWORD: conn.password, MYSQL_DATABASE: dbName, MYSQL_SERVER_PUBLIC_KEY: pk, DATA_DIR: path.join(DATA, 'my'), DB_MODE: 'mysql', DB_STORES: 'memory' };
    fs.mkdirSync(env.DATA_DIR, { recursive: true });
    const run = (code) => new Promise((res) => { const c = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: APP, env, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('exit', (st) => res({ st, out })); });
    const mig = await new Promise((res) => { const c = spawn(process.execPath, ['server/db/migrate.js', 'up'], { cwd: APP, env, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('exit', (st) => res({ st, out })); });
    check('migrations up (004 learner_memory included)', mig.st === 0 && /004/.test(mig.out), mig.out.replace(conn.password || '\u0000', '***').slice(-400));
    const t = await run(`
      import { createMemoryRepo } from './server/db/repos/memory.js';
      import { jsonStore, flushAll } from './server/store.js';
      import { closePool } from './server/db/pool.js';
      const store = jsonStore('memory.json', {});
      const out = {};
      for (const mode of ['mysql', 'dual']) {
        const repo = createMemoryRepo(store, mode);
        const k = mode === 'mysql' ? '9000081101' : '9000081102';
        await repo.put(k, { updatedAt: 1765000000123, facts: [{ id: 'a1', text: 'Likes chai ☕ और समोसा', topic: 't', at: 5, uses: 1 }], forgotten: ['0123456789abcdef'] });
        const g = await repo.get(k);
        out[mode + 'Get'] = g && g.facts[0].text === 'Likes chai ☕ और समोसा' && g.forgotten[0] === '0123456789abcdef' && g.updatedAt === 1765000000123;
        out[mode + 'List'] = (await repo.list()).some(([m]) => m === k);
        await repo.erase(k); await repo.erase(k);
        out[mode + 'Erase'] = (await repo.get(k)) === null;
      }
      await flushAll?.(); await closePool();
      console.log('RESULT ' + JSON.stringify(out));`);
    const res = JSON.parse((t.out.match(/RESULT (.*)/) || [, '{}'])[1]);
    check('mysql: put/get keep the text exactly (Hindi, emoji), fingerprints and time', res.mysqlGet === true, t.out.slice(-400));
    check('mysql: list', res.mysqlList === true);
    check('mysql: erase (twice is safe)', res.mysqlErase === true);
    check('dual: put/get', res.dualGet === true);
    check('dual: erase in both', res.dualErase === true);
  } catch (e) { failed++; fails.push(`mysql: ${e.code || e.message}`); console.log(`FAIL  mysql: ${e.code || ''} ${String(e.message).replace(conn.password || '\u0000', '***').split('\n')[0]}`); }
  finally { if (admin) { try { await admin.query(`DROP DATABASE IF EXISTS \`${dbName}\``); } catch { /* reported above */ } await admin.end(); } }
}

fs.rmSync(DATA, { recursive: true, force: true });
console.log(`\nv8-memory: ${passed} passed, ${failed} failed${skipped ? `, ${skipped} skipped` : ''}`);
if (failed) { console.log(fails.map((x) => `  - ${x}`).join('\n')); process.exit(1); }

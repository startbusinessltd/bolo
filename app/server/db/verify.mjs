// Compares the JSON files with MySQL (FEAT-002) and prints a plain table. Changes nothing.
//
//   node server/db/verify.mjs                  both stores
//   node server/db/verify.mjs --store usage    one store
//
// Exit 0: everything equal. Exit 1: a difference (the first few are listed by a short tag, never a phone number).
// Exit 2: could not check (MySQL unreachable, a file unreadable, migrations waiting).
// Note for a live server in dual mode: usage.json is written at most every 2 s, so a count can differ for a moment;
// run it again before you worry. Run it daily during dual mode and always before a switch.
import 'dotenv/config';
import { dbConfig } from './config.js';
import { closePool } from './pool.js';
import { canonical, keyTag, sha256 } from './canon.js';
import { readUsage, readUserdata, dataDir } from './jsonfiles.js';
import { mysqlUserdataRepo, sameDoc } from './repos/userdata.js';
import { mysqlUsageRepo, KINDS } from './repos/usage.js';
import { migrationStatus } from './migrate.js';

const args = process.argv.slice(2);
const i = args.indexOf('--store');
const only = i >= 0 ? args[i + 1] : '';

/** Compares two Maps key -> comparable string. */
function compare(name, json, mysql) {
  const keys = [...new Set([...json.keys(), ...mysql.keys()])].sort();
  const diffs = keys.filter((k) => json.get(k) !== mysql.get(k));
  const sum = (m) => sha256([...m.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('\n')).slice(0, 16);
  return { name, json: json.size, mysql: mysql.size, jsonSum: sum(json), mysqlSum: sum(mysql), equal: diffs.length === 0, diffs };
}

async function userdata() {
  const { rows, skipped } = readUserdata();
  const docSig = (d) => `${d.rev}:${d.updatedAt}:${sha256(canonical(d.data))}`;
  const json = new Map(rows.map(([k, d]) => [k, docSig(d)]));
  const repo = mysqlUserdataRepo();
  const mysql = new Map();
  for (let after = ''; ;) {
    const page = await repo.list({ after, limit: 500 });
    for (const [k, d] of page) mysql.set(k, docSig(d));
    if (page.length < 500) break;
    after = page[page.length - 1][0];
  }
  const out = compare('user_data (documents)', json, mysql);
  out.note = skipped.length ? `${skipped.length} malformed JSON entr(y/ies) not compared` : '';
  return [out];
}

async function usage() {
  const u = readUsage();
  const repo = mysqlUsageRepo({ refreshMs: 0 });
  const line = (r) => KINDS.map((k) => r[k] || 0).join(',');
  const rowsJ = new Map(u.rows.map(([k, r]) => [k, line(r)]));
  const rowsM = new Map((await repo.list(u.today)).map(([k, r]) => [k, line(r)]));
  const dayLine = (r) => `${line(r)},${r.people || 0}`;
  const totJ = new Map(Object.entries(u.days).map(([d, r]) => [d, dayLine(r)]));
  const totM = new Map(Object.entries(await repo.history(u.cut)).map(([d, r]) => [d, dayLine(r)]));
  const alertedM = await repo.alertedDays();
  const a = { name: 'budget alert day', json: u.alerted ? 1 : 0, mysql: alertedM.includes(u.alerted) ? 1 : 0, jsonSum: u.alerted || '-', mysqlSum: alertedM.includes(u.alerted) ? u.alerted : (alertedM[alertedM.length - 1] || '-'), diffs: [] };
  a.equal = !u.alerted || u.alerted < u.cut || alertedM.includes(u.alerted);
  return [compare(`usage_daily (${u.today})`, rowsJ, rowsM), compare('usage_totals (90 days)', totJ, totM), a];
}

async function main() {
  dbConfig();
  const st = await migrationStatus();
  if (st.pending.length) { console.error(`cannot verify: migrations waiting (${st.pending.join(', ')})`); return 2; }
  const results = [];
  if (!only || only === 'usage') results.push(...await usage());
  if (!only || only === 'userdata') results.push(...await userdata());
  if (!results.length) { console.log('usage: node server/db/verify.mjs [--store usage|userdata]'); return 2; }
  console.log(`verify JSON (${dataDir()}) against MySQL`);
  console.log(`${'table'.padEnd(28)} ${'json rows'.padStart(9)} ${'mysql rows'.padStart(10)}  ${'json checksum'.padEnd(16)}  ${'mysql checksum'.padEnd(16)}  result`);
  for (const r of results) {
    console.log(`${r.name.padEnd(28)} ${String(r.json).padStart(9)} ${String(r.mysql).padStart(10)}  ${String(r.jsonSum).padEnd(16)}  ${String(r.mysqlSum).padEnd(16)}  ${r.equal ? 'EQUAL' : `DIFFERENT (${r.diffs.length})`}`);
    if (r.diffs.length) console.log(`   first differences (tags, not numbers): ${r.diffs.slice(0, 5).map((k) => (/^\d{4}-\d{2}-\d{2}$/.test(k) ? k : keyTag(k))).join(', ')}`);
    if (r.note) console.log(`   note: ${r.note}`);
  }
  const ok = results.every((r) => r.equal);
  console.log(ok ? 'RESULT: everything is equal' : 'RESULT: DIFFERENT. Do not switch. Run the backfill again (dual mode) and check the server log for "dual MISMATCH".');
  return ok ? 0 : 1;
}

try { process.exitCode = await main(); } catch (e) {
  console.error(`verify could not run: ${e.code ? `${e.code}: ` : ''}${String(e.message || e).split('\n')[0]}`);
  process.exitCode = 2;
} finally { await closePool().catch(() => {}); }

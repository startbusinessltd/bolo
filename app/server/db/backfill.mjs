// Copies what is already in the JSON files into MySQL (FEAT-002). Safe to run again: every row is an upsert.
//
//   node server/db/backfill.mjs --store usage       today's AI counters + the 90-day totals + the budget-alert day
//   node server/db/backfill.mjs --store userdata    every saved learner document
//   options: --dry-run (count only, write nothing)   --force (see below)
//
// Reads DATA_DIR (default ./data) read-only and the MySQL settings from the environment / .env (server/DATABASE.md).
// userdata: a document is written when its JSON rev is >= the rev in MySQL (a newer MySQL copy is never overwritten);
//           --force overwrites whatever is in MySQL.
// Refuses when that store already runs with DB_MODE=mysql (MySQL is then the truth and the JSON copy may be older),
// unless --force is given. Prints counts only, never a phone number.
import 'dotenv/config';
import { dbConfig, storeMode } from './config.js';
import { closePool } from './pool.js';
import { readUsage, readUserdata, dataDir } from './jsonfiles.js';
import { mysqlUserdataRepo } from './repos/userdata.js';
import { mysqlUsageRepo } from './repos/usage.js';
import { migrationStatus } from './migrate.js';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const store = opt('--store');
const dry = args.includes('--dry-run');
const force = args.includes('--force');

async function main() {
  dbConfig();                                                       // a wrong setting stops here, in plain words
  if (!['usage', 'userdata'].includes(store)) { console.log('usage: node server/db/backfill.mjs --store usage|userdata [--dry-run] [--force]'); return 2; }
  if (storeMode(store) === 'mysql' && !force) {
    console.error(`Not copying: "${store}" already runs in mysql mode, so MySQL holds the newest data. Use --force only if you are sure the JSON files are newer.`);
    return 1;
  }
  const st = await migrationStatus();
  if (st.pending.length) { console.error(`Not copying: migrations waiting (${st.pending.join(', ')}). Run "node server/db/migrate.js up" first.`); return 1; }
  console.log(`backfill ${store} from ${dataDir()}${dry ? ' (dry run: nothing is written)' : ''}`);
  if (store === 'userdata') {
    const { rows, skipped } = readUserdata();
    const repo = mysqlUserdataRepo();
    if (!dry) for (const [mobile, doc] of rows) await repo.put(mobile, doc, { force });
    console.log(`userdata: ${rows.length} document(s) ${dry ? 'would be copied' : 'copied'}${skipped.length ? `, ${skipped.length} malformed entr(y/ies) skipped` : ''}`);
  } else {
    const u = readUsage();
    const repo = mysqlUsageRepo({ refreshMs: 0 });
    if (!dry) {
      for (const [key, row] of u.rows) await repo.put(key, u.today, row);
      for (const [day, row] of Object.entries(u.days)) await repo.putTotals(day, row);
      if (u.alerted && u.days[u.alerted]) await repo.markAlerted(u.alerted);
    }
    console.log(`usage: ${u.rows.length} account counter row(s) for ${u.today} and ${Object.keys(u.days).length} day(s) of totals ${dry ? 'would be copied' : 'copied'}`);
  }
  console.log(dry ? 'dry run finished' : 'done. Now run: node server/db/verify.mjs');
  return 0;
}

try { process.exitCode = await main(); } catch (e) {
  console.error(`backfill FAILED: ${e.code ? `${e.code}: ` : ''}${String(e.message || e).split('\n')[0]}`);
  process.exitCode = 2;
} finally { await closePool().catch(() => {}); }

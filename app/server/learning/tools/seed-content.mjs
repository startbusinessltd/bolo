// Seed script (contract 4.8): copies validated content files into MySQL.
//   node server/learning/tools/seed-content.mjs [--dry-run] [--lang en] [--env-file <path>] [--status draft|reviewed|published]
//        [--root <content folder>] [--minima contract|mini] [--strict]
// 1 validates (any failure: print, exit 1, nothing written); 2 checksum = sha256 of the canonical JSON; 3 compares with the rows
// ((code, version[, language]) missing = insert; same checksum = skip; different checksum = REFUSE, raise the version);
// 4 one transaction; 5 --dry-run changes nothing; 6 running it twice writes nothing the second time; 7 never touches status of an
// existing row or any learner table; 8 same MYSQL_* settings as the server (or --env-file); the password is never printed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const argOf = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const envFile = argOf('--env-file');
if (envFile) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith('#')) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} else { try { await import('dotenv/config'); } catch { /* no dotenv: environment only */ } }

const root = path.resolve(argOf('--root') || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'content'));
const secret = process.env.MYSQL_PASSWORD || '';
const hide = (s) => (secret ? String(s).split(secret).join('***') : String(s));
let code = 0;
try {
  const { seedContent } = await import('./lib/seed.mjs');
  const r = await seedContent({ root, lang: argOf('--lang') || 'en', status: argOf('--status') || 'draft', dryRun: args.includes('--dry-run'), minima: argOf('--minima') || 'contract', strict: args.includes('--strict'), log: (s) => console.log(hide(s)) });
  code = r.ok ? 0 : 1;
} catch (e) {
  console.error(hide(`seed FAILED: ${e.code ? `${e.code}: ` : ''}${e.message}`));
  code = 1;
} finally {
  try { const { closePool } = await import('../../db/pool.js'); await closePool(); } catch { /* no pool */ }
}
process.exitCode = code;

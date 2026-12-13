// Content validator CLI (contract 4.5). Exit code 0 only when every rule passes.
//   node server/learning/tools/validate-content.mjs [--root <content folder>] [--lang en] [--minima contract|mini] [--strict]
//        [--programs] [--rules] [--units] [--days] [--bank] [--json] [--max 300]
// Default root: server/learning/content. A part that has no files yet is not checked unless --strict (all 25 units, 3 days files, bank).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateContent } from './lib/validate.mjs';

export const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'content');

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const argOf = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const only = ['programs', 'rules', 'units', 'days', 'bank'].filter((p) => args.includes(`--${p}`));
  const r = validateContent(argOf('--root') || DEFAULT_ROOT, { lang: argOf('--lang') || 'en', minima: argOf('--minima') || 'contract', strict: args.includes('--strict'), only });
  const max = Number(argOf('--max') || 300);
  if (args.includes('--json')) console.log(JSON.stringify({ ok: r.ok, failures: r.failures, stats: r.stats }, null, 2));
  else {
    for (const x of r.failures.slice(0, max)) console.log(`${x.rule}  ${x.file}  ${x.path}  ${x.msg}`);
    if (r.failures.length > max) console.log(`... ${r.failures.length - max} more`);
    console.log(`${r.ok ? 'PASS' : 'FAIL'}: ${r.failures.length} failure(s)${r.ok ? '' : ` by rule ${JSON.stringify(r.stats.byRule)}`}; units ${r.stats.units}, days files ${r.stats.days}, programs ${r.stats.programs}, bank items ${r.stats.bankItems}`);
  }
  process.exitCode = r.ok ? 0 : 1;
}

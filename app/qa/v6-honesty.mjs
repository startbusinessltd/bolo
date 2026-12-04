// Beta honesty checks (no server, no browser). Run from the app folder: node qa/v6-honesty.mjs
//  1. No invented learner counts: data.ts has no `learners` field and no "2.1M" / "180K" style numbers; LanguagePick
//     and the string tables do not show a learner count.
//  2. A non-English learner never gets English rounds: loadItems with a failing AI (null, junk, throw, hang, too few
//     items) returns no items and source "none" for every written game, in every non-English language. English still
//     falls back to the built-in bank; the speaking games (answer spoken in the target language) may use it too.
//  3. No "heatmap" or similar pronunciation overclaims in user-facing text anywhere in src/.
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('  FAIL ' + msg); } };
const read = (p) => readFileSync(join(root, p), 'utf8');

// ---------------------------------------------------------------- bundle the two modules (api stubbed)
const out = mkdtempSync(join(tmpdir(), 'bolo-honesty-'));
const stub = { name: 'stub-api', setup(b) {
  b.onResolve({ filter: /^\.\/api$/ }, () => ({ path: 'api-stub', namespace: 'stub' }));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const api = { generate: (...a) => globalThis.__generate(...a) };', loader: 'js' }));
} };
await build({ entryPoints: { quizbank: join(src, 'lib/quizbank.ts'), data: join(src, 'lib/data.ts') }, bundle: true, format: 'esm', platform: 'node', outdir: out, logLevel: 'error', plugins: [stub] });
const qb = await import(pathToFileURL(join(out, 'quizbank.js')).href);
const data = await import(pathToFileURL(join(out, 'data.js')).href);
rmSync(out, { recursive: true, force: true });

// ---------------------------------------------------------------- 1. learner counts
console.log('1. No invented learner counts');
const COUNT = /\b\d+(?:\.\d+)?\s?[KkMm]\+?\b/;
ok(data.LANGUAGES.length === 16, `expected 16 languages, found ${data.LANGUAGES.length}`);
for (const l of data.LANGUAGES) {
  ok(!('learners' in l), `${l.code}: still has a "learners" field`);
  for (const [k, v] of Object.entries(l)) ok(!(typeof v === 'string' && k !== 'hello' && COUNT.test(v)), `${l.code}.${k} looks like a made-up count: ${v}`);
}
const dataSrc = read('src/lib/data.ts');
const langBlock = dataSrc.slice(dataSrc.indexOf('export const LANGUAGES'), dataSrc.indexOf('export const langByCode'));
ok(!/learners/.test(langBlock) && !/learners\s*:/.test(dataSrc), 'data.ts still mentions learners in the language list');
ok(!/'\d+(?:\.\d+)?[KM]'/.test(dataSrc), 'data.ts has a quoted "123K" / "2.1M" style number');
const pick = read('src/screens/LanguagePick.tsx');
ok(!/learners/i.test(pick), 'LanguagePick.tsx still shows learners');
for (const f of ['src/locales/en.ts', 'src/locales/hi.ts']) ok(!/language\.learners|\{n\} learners|\{n\} सीखने वाले/.test(read(f)), `${f} still has a learner-count string`);

// ---------------------------------------------------------------- 2. no English rounds for other languages
console.log('2. Quiz loader never swaps in English for another language');
const WRITTEN = ['vocab', 'meaning', 'grammar', 'complete', 'guess', 'rapid', 'listen', 'rearrange', 'spell', 'pronounce'];
const SPEAK = ['daily', 'storytelling'];
const bankKeys = new Set();
for (const g of [...WRITTEN, ...SPEAK, 'picture']) for (const d of ['easy', 'medium', 'hard']) for (let k = 0; k < 4; k++) for (const it of qb.pickItems(g, d, 40)) bankKeys.add(JSON.stringify(it.kind === 'order' ? it.target : it.kind === 'spell' ? it.word : it.q ?? it.text ?? it.prompt));
const isBank = (it) => bankKeys.has(JSON.stringify(it.kind === 'order' ? it.target : it.kind === 'spell' ? it.word : it.q ?? it.text ?? it.prompt));
let calls = 0;
const FAILS = {
  null: async () => { calls++; return null; },
  junk: async () => { calls++; return { items: [{ q: 'x', options: ['a', 'a', 'b', 'c'], answer: 9, why: '' }, 'junk', null] }; },
  throw: async () => { calls++; throw new Error('boom'); },
  hang: () => { calls++; return new Promise(() => {}); },
  // only 2 valid items when 8 are needed: must not be topped up with English
  few: async () => { calls++; return { items: [0, 1].map((i) => ({ q: `q${i} ___`, options: [`a${i}`, `b${i}`, `c${i}`, `d${i}`], answer: 0, why: 'because' })) }; },
};
const others = data.LANGUAGES.filter((l) => l.code !== 'en');
for (const l of others) {
  const opts = { lang: l.code, langName: l.name, explainName: 'English', timeoutMs: 30 };
  for (const [how, fn] of Object.entries(FAILS)) for (const g of WRITTEN) {
    if (how !== 'null' && how !== 'hang' && l.code !== 'hi' && l.code !== 'ja') continue;   // every failure kind on two languages, null + hang on all
    calls = 0; globalThis.__generate = fn;
    const r = await qb.loadItems(g, 'easy', 8, opts);
    ok(r.items.length === 0 && r.source === 'none', `${l.code}/${g}/${how}: expected no rounds, got ${r.items.length} (${r.source}, ${r.lang})`);
    ok(!r.items.some(isBank), `${l.code}/${g}/${how}: built-in English items were returned`);
    ok(calls === 2, `${l.code}/${g}/${how}: expected one retry (2 calls), got ${calls}`);
  }
  for (const g of SPEAK) {
    calls = 0; globalThis.__generate = FAILS.null;
    const r = await qb.loadItems(g, 'easy', 3, opts);
    ok(r.items.every((it) => it.kind === 'speak'), `${l.code}/${g}: speaking fallback must only hold speaking tasks`);
  }
}
// retry that works
{
  let n = 0;
  globalThis.__generate = async () => (++n === 1 ? null : { items: Array.from({ length: 10 }, (_, i) => ({ q: `q${i} ___`, options: [`a${i}`, `b${i}`, `c${i}`, `d${i}`], answer: i % 4, why: 'because' })) });
  const r = await qb.loadItems('vocab', 'easy', 8, { lang: 'es', langName: 'Spanish', explainName: 'English', timeoutMs: 30 });
  ok(r.source === 'ai' && r.items.length === 8 && r.lang === 'es', `second try should be used (got ${r.source}/${r.items.length})`);
}
// English keeps its bank fallback
{
  calls = 0; globalThis.__generate = FAILS.null;
  const r = await qb.loadItems('vocab', 'easy', 8, { lang: 'en', langName: 'English', explainName: 'Hindi', fresh: true, timeoutMs: 30 });
  ok(r.source === 'bank' && r.items.length === 8 && r.lang === 'en', 'English with a failing AI should still use the built-in bank');
  calls = 0;
  const r2 = await qb.loadItems('grammar', 'easy', 8, { lang: 'en', langName: 'English', explainName: 'Hindi', timeoutMs: 30 });
  ok(r2.source === 'bank' && calls === 0, 'English first play should come from the bank without calling the AI');
}

// ---------------------------------------------------------------- 3. pronunciation overclaims
console.log('3. No heatmap / pronunciation overclaims in user-facing text');
const CLAIM = /heat\s?-?maps?|accent score|pronunciation analysis|ai pronunciation|analy[sz]es? your (?:accent|pronunciation)|native[- ]like accent/i;
const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(tsx?|json)$/.test(f)) files.push(p); } };
walk(src);
for (const f of files) {
  const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');   // comments are not shown to anyone
  const strings = [...code.matchAll(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`[^`]*`/g)].map((m) => m[0]);
  const jsxText = [...code.matchAll(/>([^<>{}]+)</g)].map((m) => m[1]);
  for (const s of [...strings, ...jsxText]) ok(!CLAIM.test(s), `${relative(root, f)}: overclaim in text: ${s.trim().slice(0, 90)}`);
}

console.log(`\n${checks - fails}/${checks} checks passed${fails ? `, ${fails} FAILED` : ''}`);
process.exit(fails ? 1 : 0);

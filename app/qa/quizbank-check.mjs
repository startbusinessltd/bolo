// Validates src/lib/quizbank.ts without the app toolchain: bundles it with the project's esbuild (the API module is
// replaced by a stub), then checks the built-in bank, the pickers and the loader's fallbacks.
// Run from the app folder: node qa/quizbank-check.mjs
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'bolo-quizbank-'));
const file = join(out, 'quizbank.mjs');
await build({
  entryPoints: [join(root, 'src/lib/quizbank.ts')], bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'error',
  plugins: [{ name: 'stub-api', setup(b) {
    b.onResolve({ filter: /^\.\/api$/ }, () => ({ path: 'api-stub', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const api = { generate: (...a) => globalThis.__generate(...a) };', loader: 'js' }));
  } }],
});
const qb = await import(pathToFileURL(file).href);
rmSync(out, { recursive: true, force: true });

let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('  FAIL ' + msg); } };
const text = (s) => typeof s === 'string' && s.trim().length > 0;
const LEVELS = ['easy', 'medium', 'hard'];
const MIN = 12;

function checkMcq(it, where) {
  ok(text(it.q) && text(it.why), `${where}: empty q/why`);
  ok(Array.isArray(it.options) && it.options.length === 4 && it.options.every(text), `${where}: needs 4 non-empty options`);
  ok(new Set(it.options.map((o) => o.trim().toLowerCase())).size === 4, `${where}: options not distinct -> ${JSON.stringify(it.options)}`);
  ok(Number.isInteger(it.answer) && it.answer >= 0 && it.answer < 4, `${where}: answer index ${it.answer} out of range`);
}
const uniq = (list, key, where) => ok(new Set(list.map(key)).size === list.length, `${where}: duplicate items`);

const counts = {};
let mcqTotal = 0;
const answerSpread = [0, 0, 0, 0];
for (const [game, byLevel] of Object.entries(qb.BANK.mcq)) for (const d of LEVELS) {
  const list = byLevel[d] ?? [];
  counts[`mcq.${game}.${d}`] = list.length; mcqTotal += list.length;
  ok(list.length >= MIN, `mcq.${game}.${d}: only ${list.length} items`);
  list.forEach((it, i) => { checkMcq(it, `mcq.${game}.${d}[${i}]`); answerSpread[it.answer]++; });
  uniq(list, (it) => it.q + '|' + [...it.options].sort().join('|'), `mcq.${game}.${d}`);
}
for (const d of LEVELS) {
  const li = qb.BANK.listen[d] ?? []; counts[`listen.${d}`] = li.length; mcqTotal += li.length;
  ok(li.length >= MIN, `listen.${d}: only ${li.length}`);
  li.forEach((it, i) => { checkMcq(it, `listen.${d}[${i}]`); ok(text(it.say), `listen.${d}[${i}]: empty say`); answerSpread[it.answer]++; });
  uniq(li, (it) => it.say, `listen.${d}`);

  const or = qb.BANK.order[d] ?? []; counts[`order.${d}`] = or.length;
  ok(or.length >= MIN, `order.${d}: only ${or.length}`);
  or.forEach((it, i) => { ok(Array.isArray(it.words) && it.words.length >= 3 && it.words.every(text), `order.${d}[${i}]: needs 3+ words`); ok(text(it.why), `order.${d}[${i}]: empty why`); });
  uniq(or, (it) => it.words.join(' '), `order.${d}`);

  const sp = qb.BANK.spell[d] ?? []; counts[`spell.${d}`] = sp.length;
  ok(sp.length >= MIN, `spell.${d}: only ${sp.length}`);
  sp.forEach((it, i) => { ok(/^[a-z]{3,12}$/.test(it.word), `spell.${d}[${i}]: bad word "${it.word}"`); ok(text(it.hint) && !it.hint.toLowerCase().includes(it.word), `spell.${d}[${i}]: hint empty or gives the word away`); });
  uniq(sp, (it) => it.word, `spell.${d}`);

  const sy = qb.BANK.say[d] ?? []; counts[`say.${d}`] = sy.length;
  ok(sy.length >= MIN, `say.${d}: only ${sy.length}`);
  sy.forEach((it, i) => ok(text(it.text) && text(it.tip), `say.${d}[${i}]: empty text/tip`));
  uniq(sy, (it) => it.text, `say.${d}`);

  for (const game of ['daily', 'picture', 'storytelling']) {
    const list = qb.BANK.speak[game]?.[d] ?? []; counts[`speak.${game}.${d}`] = list.length;
    ok(list.length >= MIN, `speak.${game}.${d}: only ${list.length}`);
    list.forEach((it, i) => { ok(text(it.prompt), `speak.${game}.${d}[${i}]: empty prompt`); if (game === 'picture') ok(text(it.image) && text(it.caption), `speak.picture.${d}[${i}]: no image/caption`); });
    uniq(list, (it) => it.prompt + '|' + (it.image ?? ''), `speak.${game}.${d}`);
  }
}
console.log('Bank sizes (min per set must be >= 12):');
console.log('  ' + Object.entries(counts).map(([k, v]) => `${k}=${v}`).join('  '));
console.log(`  four-option questions checked: ${mcqTotal}; stored answer index spread A/B/C/D: ${answerSpread.join('/')}`);

// ---- pickers: right count, shuffled options still point at the right answer
const GAMES = { vocab: 8, meaning: 8, grammar: 8, complete: 8, guess: 8, rapid: 12, listen: 6, rearrange: 6, spell: 6, pronounce: 6, daily: 1, picture: 2, storytelling: 2 };
const rightOf = new Map();
for (const byLevel of [...Object.values(qb.BANK.mcq), qb.BANK.listen]) for (const d of LEVELS) for (const it of byLevel[d]) rightOf.set(it.q + '|' + [...it.options].sort().join('|'), it.options[it.answer]);
let picked = 0;
for (const [game, n] of Object.entries(GAMES)) for (const d of LEVELS) for (let rep = 0; rep < 20; rep++) {
  const items = qb.pickItems(game, d, n); picked += items.length;
  ok(items.length === n, `pickItems(${game},${d},${n}) returned ${items.length}`);
  for (const it of items) {
    if (it.kind === 'mcq' || it.kind === 'listen') { checkMcq(it, `pick ${game}.${d}`); ok(rightOf.get(it.q + '|' + [...it.options].sort().join('|')) === it.options[it.answer], `pick ${game}.${d}: answer lost after shuffle (${it.q})`); }
    if (it.kind === 'order') { ok([...it.tiles].sort().join(' ') === [...it.target].sort().join(' '), `pick ${game}.${d}: tiles differ from target`); ok(it.tiles.join(' ') !== it.target.join(' '), `pick ${game}.${d}: tiles arrive already in order`); }
    if (it.kind === 'spell') { ok(it.letters.join('') === it.word, `pick ${game}.${d}: letters do not spell the word`); ok(it.tiles.length === it.letters.length + (d === 'hard' ? 2 : 0), `pick ${game}.${d}: wrong tile count for ${it.word}`); ok(it.letters.every((c) => it.tiles.includes(c)), `pick ${game}.${d}: a letter is missing from the tiles`); }
  }
}
ok(qb.pickItems('nope', 'easy', 5).length === 0, 'unknown game id should return []');
ok(qb.pickItems('daily', 'easy', 1)[0].prompt === qb.pickItems('daily', 'easy', 1)[0].prompt, 'daily topic should be stable within a day');
console.log(`Picker: ${picked} rounds drawn across ${Object.keys(GAMES).length} games x 3 levels x 20 draws`);

// ---- validator + loader fallbacks (api.generate is stubbed)
ok(qb.validMcq({ q: 'a?', options: ['1', '2', '3', '4'], answer: 2, why: 'x' }) !== null, 'validMcq rejects a good item');
ok(qb.validMcq({ q: 'a?', options: ['1', '2', '3', '3'], answer: 2, why: 'x' }) === null, 'validMcq accepts duplicate options');
ok(qb.validMcq({ q: 'a?', options: ['1', '2', '3', '4'], answer: 4, why: 'x' }) === null, 'validMcq accepts answer 4');
ok(qb.validMcq({ q: 'a?', options: ['1', '2', '3'], answer: 0, why: 'x' }) === null, 'validMcq accepts 3 options');
ok(qb.validMcq({ q: ' ', options: ['1', '2', '3', '4'], answer: 0, why: 'x' }) === null, 'validMcq accepts an empty question');
ok(qb.validMcq({ q: 'a?', options: ['1', '2', '3', '4'], answer: '1', why: 'x' }) === null, 'validMcq accepts a string answer');

const opts = { lang: 'hi', langName: 'Hindi', explainName: 'English', timeoutMs: 400 };
let calls = 0;
globalThis.__generate = async () => { calls++; return null; };
let r = await qb.loadItems('vocab', 'easy', 8, opts);
ok(r.source === 'none' && r.items.length === 0 && calls === 2, 'Hindi: null from the model twice should give no rounds (never the English bank)');
globalThis.__generate = async () => ({ items: [{ q: 'x', options: ['a', 'a', 'b', 'c'], answer: 9, why: '' }, 'junk', null] });
r = await qb.loadItems('vocab', 'easy', 8, opts);
ok(r.source === 'none' && r.items.length === 0, 'Hindi: invalid items should give no rounds (never the English bank)');
globalThis.__generate = async () => ({ items: Array.from({ length: 10 }, (_, i) => ({ q: `q${i} ___`, options: [`a${i}`, `b${i}`, `c${i}`, `d${i}`], answer: i % 4, why: 'because' })) });
r = await qb.loadItems('vocab', 'easy', 8, opts);
ok(r.source === 'ai' && r.items.length === 8 && r.lang === 'hi', 'valid items should be used');
ok(r.items.every((it) => it.options[it.answer].startsWith('abcd'[Number(it.q.match(/\d+/)[0]) % 4])), 'model items: answer lost after shuffle');
globalThis.__generate = () => new Promise(() => {});
const t0 = Date.now(); r = await qb.loadItems('listen', 'medium', 6, opts); const waited = Date.now() - t0;
ok(r.source === 'none' && r.items.length === 0 && waited < 1500, `Hindi: a hanging model should time out to no rounds (waited ${waited} ms)`);
globalThis.__generate = async () => { throw new Error('boom'); };
r = await qb.loadItems('spell', 'hard', 6, opts);
ok(r.source === 'none' && r.items.length === 0, 'Hindi: a throwing model should give no rounds (never the English bank)');
calls = 0; globalThis.__generate = async () => { calls++; return null; };
r = await qb.loadItems('grammar', 'hard', 8, { ...opts, lang: 'en', langName: 'English' });
ok(r.source === 'bank' && calls === 0, 'English without `fresh` should not call the model');
console.log(`Loader: fallbacks verified (hang timed out after ${waited} ms with timeoutMs 400)`);

console.log(`\n${checks} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);

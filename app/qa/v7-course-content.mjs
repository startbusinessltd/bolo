// FEAT-021 content check: the course skeleton and the built-in English fill (no server, no browser).
// Bundles src/lib/course/{types.ts, en-u01-05.ts, en-u06-10.ts} with the project's esbuild, then checks them.
// Run from the app folder: node qa/v7-course-content.mjs
import { build } from 'esbuild';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const course = join(root, 'src/lib/course');
const out = mkdtempSync(join(tmpdir(), 'bolo-course-'));
const entry = join(out, 'entry.ts');
const file = join(out, 'course.mjs');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(course, 'types.ts').replace(/\\/g, '/'))};`,
  `export { EN_U01_05 } from ${JSON.stringify(join(course, 'en-u01-05.ts').replace(/\\/g, '/'))};`,
  `export { EN_U06_10 } from ${JSON.stringify(join(course, 'en-u06-10.ts').replace(/\\/g, '/'))};`,
].join('\n'));
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'error' });
const C = await import(pathToFileURL(file).href);
rmSync(out, { recursive: true, force: true });
const skel = JSON.parse(readFileSync(join(course, 'skeleton.json'), 'utf8'));

let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('  FAIL ' + msg); } };
const text = (s) => typeof s === 'string' && s.trim().length > 0;
const DEVANAGARI = /[ऀ-ॿ]/;
const LATIN_ONLY = /^[A-Za-z0-9 '?!.,-]+$/;

// ---------- skeleton ----------
const skelProblems = C.validateSkeleton(skel);
ok(skelProblems.length === 0, `validateSkeleton: ${skelProblems.join(' | ')}`);
ok(skel.v === 1, 'skeleton v must be 1');
ok(skel.units.length === 10, `10 units (got ${skel.units.length})`);
const lessons = skel.units.flatMap((u) => u.lessons);
ok(lessons.length === 40, `40 lessons (got ${lessons.length})`);
skel.units.forEach((u, i) => {
  const uid = `u${String(i + 1).padStart(2, '0')}`;
  ok(u.id === uid, `unit ${i} id ${u.id} != ${uid}`);
  ok(u.lessons.length === 4, `${uid}: 4 lessons`);
  u.lessons.forEach((l, j) => ok(l.id === `${uid}l${j + 1}`, `${uid}: lesson id ${l.id}`));
  ok([u.emoji, u.titleGloss, u.canDoGloss, u.talk?.goalGloss].every(text), `${uid}: emoji/title/canDo/talk goal`);
  const unitIds = new Set(u.lessons.flatMap((l) => l.concepts.map((c) => c.id)));
  ok(u.talk.conceptIds.length >= 3 && u.talk.conceptIds.every((c) => unitIds.has(c)), `${uid}: talk concepts belong to the unit`);
});
const allIds = [...lessons.flatMap((l) => l.concepts.map((c) => c.id)), ...lessons.flatMap((l) => l.phrases.map((p) => p.id))];
ok(new Set(allIds).size === allIds.length, 'concept and phrase ids are unique across the course: ' + allIds.filter((x, i) => allIds.indexOf(x) !== i).join(','));
ok(allIds.every((id) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)), 'all item ids lowercase-kebab');
for (const l of lessons) {
  ok(l.concepts.length >= 3 && l.concepts.length <= 5, `${l.id}: 3-5 concepts`);
  ok(l.phrases.length >= 1 && l.phrases.length <= 2, `${l.id}: 1-2 phrases`);
  const em = l.concepts.map((c) => c.emoji);
  ok(em.every(text), `${l.id}: every concept has an emoji`);
  ok(new Set(em).size === em.length, `${l.id}: emoji distinct in lesson -> ${em.join(' ')}`);
  ok(l.concepts.every((c) => c.kind === 'word' && text(c.gloss)), `${l.id}: concept kind/gloss`);
  ok(l.phrases.every((p) => Number.isInteger(p.tiles) && p.tiles >= 2 && p.tiles <= 4 && text(p.gloss)), `${l.id}: phrase tiles 2-4 and gloss`);
}
// soft note: emoji reused across lessons (allowed by the contract, listed for the reviewer)
const emojiUse = {};
for (const l of lessons) for (const c of l.concepts) (emojiUse[c.emoji] ||= []).push(c.id);
const reused = Object.entries(emojiUse).filter(([, ids]) => ids.length > 1);
if (reused.length) console.log('  note: emoji used by more than one concept: ' + reused.map(([e, ids]) => `${e} ${ids.join('/')}`).join(', '));

// ---------- English fill ----------
const EN = { ...C.EN_U01_05, ...C.EN_U06_10 };
ok(Object.keys(C.EN_U01_05).length === 20 && Object.keys(C.EN_U01_05).every((k) => /^u0[1-5]l\d$/.test(k)), 'en-u01-05 has exactly units 1-5 (20 lessons)');
ok(Object.keys(C.EN_U06_10).length === 20 && Object.keys(C.EN_U06_10).every((k) => /^u(0[6-9]|10)l\d$/.test(k)), 'en-u06-10 has exactly units 6-10 (20 lessons)');
let words = 0, phrases = 0;
for (const l of lessons) {
  const f = EN[l.id];
  ok(!!f, `${l.id}: English fill exists`);
  if (!f) continue;
  const probs = C.validateFill(l, f, ['en', 'hi']);
  ok(probs.length === 0, `${l.id}: validateFill -> ${probs.join(' | ')}`);
  ok(f.lang === 'en' && f.status === 'reviewed', `${l.id}: lang en, status reviewed`);
  for (const c of l.concepts) {
    const wd = f.words.find((x) => x.id === c.id);
    ok(!!wd && text(wd.text) && text(wd.meaning?.en) && text(wd.meaning?.hi), `${l.id}/${c.id}: word with text, en, hi`);
    if (!wd) continue;
    words++;
    ok(LATIN_ONLY.test(wd.text), `${l.id}/${c.id}: English text is plain Latin -> ${wd.text}`);
    ok(DEVANAGARI.test(wd.meaning.hi), `${l.id}/${c.id}: Hindi has Devanagari -> ${wd.meaning.hi}`);
  }
  const texts = f.words.map((x) => x.text.trim().toLowerCase());
  ok(new Set(texts).size === texts.length, `${l.id}: no duplicate words`);
  for (const sp of l.phrases) {
    const ph = f.phrases.find((x) => x.id === sp.id);
    ok(!!ph, `${l.id}/${sp.id}: phrase exists`);
    if (!ph) continue;
    phrases++;
    ok(ph.tiles.length === sp.tiles && ph.tiles.length >= 2 && ph.tiles.length <= 4, `${l.id}/${sp.id}: ${ph.tiles.length} tiles, skeleton ${sp.tiles}`);
    const joined = ph.tiles.join(' ').trim();
    ok(joined.length >= 3 && ph.tiles.every((t) => text(t) && t === t.trim() && LATIN_ONLY.test(t)), `${l.id}/${sp.id}: tiles join to a sensible phrase -> "${joined}"`);
    ok(/^[A-Z]/.test(joined), `${l.id}/${sp.id}: phrase starts with a capital -> "${joined}"`);
    ok(ph.distractors.length <= 2 && ph.distractors.every((d) => !ph.tiles.map((t) => t.toLowerCase()).includes(d.toLowerCase())), `${l.id}/${sp.id}: distractors 0-2, not a tile`);
    ok(text(ph.meaning?.en) && DEVANAGARI.test(ph.meaning?.hi || ''), `${l.id}/${sp.id}: phrase meaning en + Devanagari hi`);
  }
}
ok(Object.keys(EN).length === 40 && Object.keys(EN).every((k) => lessons.some((l) => l.id === k)), 'no English fill for a lesson that is not in the skeleton');
const allTexts = Object.values(EN).flatMap((f) => f.words.map((x) => x.text.toLowerCase()));
ok(new Set(allTexts).size === allTexts.length, 'no English word is taught twice in the course: ' + allTexts.filter((x, i) => allTexts.indexOf(x) !== i).join(','));

// ---------- validateFill: negative cases ----------
const L1 = lessons[0];
const good = EN[L1.id];
const clone = () => JSON.parse(JSON.stringify(good));
const bad = (name, mutate, expect) => {
  const f = clone(); const r = mutate(f) ?? f;
  const probs = C.validateFill(L1, r, ['en', 'hi']);
  ok(probs.length > 0 && (!expect || probs.some((p) => expect.test(p))), `negative "${name}" should fail${expect ? ' with ' + expect : ''}; got ${JSON.stringify(probs)}`);
};
bad('not an object', () => 'hello', /object/);
bad('wrong lessonId', (f) => { f.lessonId = 'u01l2'; }, /lessonId/);
bad('unknown lang', (f) => { f.lang = 'xx'; }, /lang/);
bad('bad status', (f) => { f.status = 'final'; }, /status/);
bad('missing word', (f) => { f.words.pop(); }, /words: \d+ given/);
bad('extra unknown word id', (f) => { f.words[0].id = 'banana'; }, /not a concept/);
bad('repeated word id', (f) => { f.words[1].id = f.words[0].id; }, /repeated/);
bad('duplicate word text', (f) => { f.words[1].text = f.words[0].text.toUpperCase(); }, /repeated in the lesson/);
bad('empty text', (f) => { f.words[0].text = '  '; }, /text must be/);
bad('text too long', (f) => { f.words[0].text = 'x'.repeat(41); }, /text must be/);
bad('meaning missing hi', (f) => { delete f.words[0].meaning.hi; }, /meaning\.hi is missing/);
bad('meaning too long', (f) => { f.words[0].meaning.en = 'y'.repeat(81); }, /meaning\.en/);
bad('meaning unknown key', (f) => { f.words[0].meaning.zz = 'x'; }, /unknown language/);
bad('one tile', (f) => { f.phrases[0].tiles = ['Hello']; }, /tiles/);
bad('five tiles', (f) => { f.phrases[0].tiles = ['a', 'b', 'c', 'd', 'e']; }, /tiles/);
bad('tile count differs from skeleton', (f) => { f.phrases[0].tiles = ['Hello', 'my', 'friend']; }, /skeleton says/);
bad('empty tile', (f) => { f.phrases[0].tiles[1] = ''; }, /tile/);
bad('three distractors', (f) => { f.phrases[0].distractors = ['a', 'b', 'c']; }, /distractors/);
bad('distractor equals tile', (f) => { f.phrases[0].distractors = ['hello']; }, /equals a tile/);
bad('wrong phrase id', (f) => { f.phrases[0].id = 'p-nope'; }, /not a phrase/);
bad('no phrases', (f) => { f.phrases = []; }, /phrases: 0 given/);
bad('words not a list', (f) => { f.words = {}; }, /words must be a list/);
ok(C.validateFill(L1, good).length === 0, 'validateFill without `need` accepts the good fill');
const draft = clone(); draft.status = 'draft'; draft.lang = 'es'; draft.words.forEach((x) => { x.meaning = { hi: x.meaning.hi }; });
draft.phrases.forEach((x) => { x.meaning = { hi: x.meaning.hi }; });
ok(C.validateFill(L1, draft, ['hi']).length === 0, 'a draft fill with only hi meanings passes when only hi is needed');
const sk = JSON.parse(JSON.stringify(skel)); sk.units[0].lessons[0].concepts[1].emoji = sk.units[0].lessons[0].concepts[0].emoji; sk.units[1].lessons[0].concepts[0].id = 'hello';
const sp = C.validateSkeleton(sk);
ok(sp.some((p) => /repeats in the lesson/.test(p)) && sp.some((p) => /used twice/.test(p)), 'validateSkeleton catches a repeated emoji and a repeated id');

console.log(`v7-course-content: ${checks - fails}/${checks} checks passed (${lessons.length} lessons, ${words} words, ${phrases} phrases)`);
process.exit(fails ? 1 : 0);

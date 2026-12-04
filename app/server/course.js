// FEAT-021 "Start from zero" (docs/features/FEAT-021-beginner-path.md, D2 + D3): POST /api/course/lesson.
// The app asks for one lesson of the beginner course in a language that has no built-in fill. The server builds the prompt
// itself from the course skeleton (src/lib/course/skeleton.json, read from disk: one source of truth with the app); the
// phone sends only {lang, explain, lessonId}. The answer is checked (ids and counts as in the skeleton, the right script,
// not just English copied, the safety check) and kept in a shared file cache with no personal data:
//   DATA_DIR/course-cache/v<skeleton v>/<lang>-<explain>-<lessonId>.json   (atomic writes, at most 5000 files)
// The daily 'other' allowance is charged only when the model is asked (a cache miss). COURSE_AI=off stops it all.
// Test hook (BOLO_TEST_LLM=stub and NODE_ENV not 'production', read per request): no model is called; es (and the other
// languages) get a valid canned lesson, fr gets junk (fails the check twice), de throws.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA } from './store.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SKELETON_FILE = path.resolve(HERE, '../src/lib/course/skeleton.json');
export const CACHE_MAX_FILES = 5000;
const TRY_MS = 20000;
const MAX_TOKENS = 1400;

// ---------------------------------------------------------------- languages (same lists as src/lib/data.ts and course/types.ts)
export const COURSE_LANGS = ['en', 'hi', 'es', 'fr', 'de', 'ja', 'ko', 'ar', 'ta', 'te', 'bn', 'mr', 'kn', 'gu', 'ml', 'pa'];
export const EXPLAIN_LANGS = ['hi', 'en', 'ta', 'te', 'bn', 'mr', 'kn', 'gu'];
const LANG_NAMES = {
  en: 'English', hi: 'Hindi', es: 'Spanish', fr: 'French', de: 'German', ja: 'Japanese', ko: 'Korean', ar: 'Arabic',
  ta: 'Tamil', te: 'Telugu', bn: 'Bengali', mr: 'Marathi', kn: 'Kannada', gu: 'Gujarati', ml: 'Malayalam', pa: 'Punjabi',
};
const LATIN = new Set(['en', 'es', 'fr', 'de']);
/** One letter (or combining mark) of each language's script. Digits, spaces and punctuation are always allowed. */
const SCRIPT = {
  latin: /[A-Za-zÀ-ɏḀ-ỿ]/u,
  hi: /[ऀ-ॿ꣠-ꣿ]/u, mr: /[ऀ-ॿ꣠-ꣿ]/u,
  bn: /[ঀ-৿]/u, pa: /[਀-੿]/u, gu: /[઀-૿]/u, ta: /[஀-௿]/u,
  te: /[ఀ-౿]/u, kn: /[ಀ-೿]/u, ml: /[ഀ-ൿ]/u,
  ja: /[぀-ヿㇰ-ㇿ㐀-䶿一-鿿々ｦ-ﾟ]/u,
  ko: /[가-힯ᄀ-ᇿ㄰-㆏]/u,
  ar: /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/u,
};
const scriptOf = (lang) => (LATIN.has(lang) ? SCRIPT.latin : SCRIPT[lang]);
const LETTER = /[\p{L}\p{M}]/u;
const letters = (s) => [...String(s)].filter((c) => LETTER.test(c));
/** strict: every letter is in the script and there is at least one. */
export function inScript(s, lang) {
  const re = scriptOf(lang); const ls = letters(s);
  return !!re && ls.length > 0 && ls.every((c) => re.test(c));
}
/** lenient (meanings): at least one letter, and at least 70% of the letters are in the script. */
function mostlyScript(s, lang) {
  const re = scriptOf(lang); const ls = letters(s);
  return !!re && ls.length > 0 && ls.filter((c) => re.test(c)).length / ls.length >= 0.7;
}
const scriptName = (lang) => ({ hi: 'Devanagari', mr: 'Devanagari', bn: 'Bengali', pa: 'Gurmukhi', gu: 'Gujarati', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', ja: 'Japanese (kana and kanji)', ko: 'Hangul', ar: 'Arabic' }[lang] || 'Latin');

// ---------------------------------------------------------------- validators (1:1 port of src/lib/course/types.ts)
const L = { units: 10, lessonsPerUnit: 4, concepts: [3, 5], phrases: [1, 2], tiles: [2, 4], distractors: [0, 2], wordText: 40, roman: 40, meaning: 80, tile: 24 };
export const LESSON_ID_RE = /^u\d\dl\d$/;
const ITEM_ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x, min, max) => typeof x === 'string' && x.trim().length >= min && x.length <= max;
const inRange = (n, [lo, hi]) => n >= lo && n <= hi;

function checkMeaning(m, where, need, out) {
  if (!isObj(m)) { out.push(`${where}: meaning must be an object`); return; }
  const keys = Object.keys(m);
  if (!keys.length) out.push(`${where}: meaning is empty`);
  for (const k of keys) {
    if (!COURSE_LANGS.includes(k)) out.push(`${where}: meaning has unknown language "${k}"`);
    else if (!str(m[k], 1, L.meaning)) out.push(`${where}: meaning.${k} must be 1-${L.meaning} characters`);
  }
  for (const k of need) if (!Object.hasOwn(m, k)) out.push(`${where}: meaning.${k} is missing`);
}

export function validateFill(lesson, fill, need = []) {
  const out = [];
  if (!isObj(fill)) return ['fill must be an object'];
  if (fill.lessonId !== lesson.id) out.push(`lessonId "${String(fill.lessonId)}" does not match "${lesson.id}"`);
  if (typeof fill.lang !== 'string' || !COURSE_LANGS.includes(fill.lang)) out.push(`lang "${String(fill.lang)}" is not a known language`);
  if (fill.status !== 'reviewed' && fill.status !== 'draft') out.push(`status must be 'reviewed' or 'draft'`);
  const words = fill.words;
  if (!Array.isArray(words)) out.push('words must be a list');
  else {
    if (words.length !== lesson.concepts.length) out.push(`words: ${words.length} given, skeleton has ${lesson.concepts.length}`);
    const want = new Set(lesson.concepts.map((c) => c.id));
    const seenId = new Set(); const seenText = new Set();
    words.forEach((w, i) => {
      const where = `word ${i}`;
      if (!isObj(w)) { out.push(`${where}: must be an object`); return; }
      const id = String(w.id);
      if (!want.has(id)) out.push(`${where}: id "${id}" is not a concept of ${lesson.id}`);
      if (seenId.has(id)) out.push(`${where}: id "${id}" is repeated`);
      seenId.add(id);
      if (!str(w.text, 1, L.wordText)) out.push(`${where} (${id}): text must be 1-${L.wordText} characters`);
      else {
        const key = w.text.trim().toLowerCase();
        if (seenText.has(key)) out.push(`${where} (${id}): text "${w.text}" is repeated in the lesson`);
        seenText.add(key);
      }
      if (w.roman !== undefined && !str(w.roman, 0, L.roman)) out.push(`${where} (${id}): roman must be 0-${L.roman} characters`);
      checkMeaning(w.meaning, `${where} (${id})`, need, out);
    });
  }
  const phrases = fill.phrases;
  if (!Array.isArray(phrases)) out.push('phrases must be a list');
  else {
    if (phrases.length !== lesson.phrases.length) out.push(`phrases: ${phrases.length} given, skeleton has ${lesson.phrases.length}`);
    const byId = new Map(lesson.phrases.map((p) => [p.id, p]));
    const seenId = new Set();
    phrases.forEach((p, i) => {
      const where = `phrase ${i}`;
      if (!isObj(p)) { out.push(`${where}: must be an object`); return; }
      const id = String(p.id);
      const sk = byId.get(id);
      if (!sk) out.push(`${where}: id "${id}" is not a phrase of ${lesson.id}`);
      if (seenId.has(id)) out.push(`${where}: id "${id}" is repeated`);
      seenId.add(id);
      const tiles = p.tiles; const dis = p.distractors;
      if (!Array.isArray(tiles) || !inRange(tiles.length, L.tiles)) out.push(`${where} (${id}): needs ${L.tiles[0]}-${L.tiles[1]} tiles`);
      else {
        if (sk && tiles.length !== sk.tiles) out.push(`${where} (${id}): ${tiles.length} tiles, skeleton says ${sk.tiles}`);
        if (!tiles.every((t) => str(t, 1, L.tile))) out.push(`${where} (${id}): every tile must be 1-${L.tile} characters`);
      }
      if (!Array.isArray(dis) || !inRange(dis.length, L.distractors)) out.push(`${where} (${id}): needs ${L.distractors[0]}-${L.distractors[1]} distractors`);
      else {
        if (!dis.every((t) => str(t, 1, L.tile))) out.push(`${where} (${id}): every distractor must be 1-${L.tile} characters`);
        const lower = Array.isArray(tiles) ? tiles.map((t) => String(t).trim().toLowerCase()) : [];
        if (dis.some((d) => lower.includes(String(d).trim().toLowerCase()))) out.push(`${where} (${id}): a distractor equals a tile`);
        if (new Set(dis.map((d) => String(d).trim().toLowerCase())).size !== dis.length) out.push(`${where} (${id}): distractors repeat`);
      }
      checkMeaning(p.meaning, `${where} (${id})`, need, out);
    });
  }
  return out;
}

export function validateSkeleton(skel) {
  const out = [];
  if (!isObj(skel)) return ['skeleton must be an object'];
  if (skel.v !== 1) out.push('v must be 1');
  const units = skel.units;
  if (!Array.isArray(units)) return [...out, 'units must be a list'];
  if (units.length !== L.units) out.push(`${units.length} units, expected ${L.units}`);
  const ids = new Set();
  const uniq = (id, where) => { if (ids.has(id)) out.push(`${where}: id "${id}" is used twice`); ids.add(id); };
  units.forEach((u, ui) => {
    const uid = `u${String(ui + 1).padStart(2, '0')}`;
    if (!isObj(u)) { out.push(`unit ${ui}: must be an object`); return; }
    if (u.id !== uid) out.push(`unit ${ui}: id "${String(u.id)}", expected "${uid}"`);
    for (const k of ['emoji', 'titleGloss', 'canDoGloss']) if (!str(u[k], 1, 120)) out.push(`${uid}: ${k} missing`);
    const unitConcepts = new Set();
    const lessons = u.lessons;
    if (!Array.isArray(lessons) || lessons.length !== L.lessonsPerUnit) { out.push(`${uid}: needs ${L.lessonsPerUnit} lessons`); return; }
    lessons.forEach((l, li) => {
      const lid = `${uid}l${li + 1}`;
      if (!isObj(l)) { out.push(`${lid}: must be an object`); return; }
      if (l.id !== lid) out.push(`${lid}: id is "${String(l.id)}"`);
      if (!str(l.titleGloss, 1, 80)) out.push(`${lid}: titleGloss missing`);
      const cs = l.concepts; const ps = l.phrases;
      if (!Array.isArray(cs) || !inRange(cs.length, L.concepts)) out.push(`${lid}: needs ${L.concepts[0]}-${L.concepts[1]} concepts`);
      if (!Array.isArray(ps) || !inRange(ps.length, L.phrases)) out.push(`${lid}: needs ${L.phrases[0]}-${L.phrases[1]} phrases`);
      const emoji = new Set();
      (Array.isArray(cs) ? cs : []).forEach((c, ci) => {
        if (!isObj(c)) { out.push(`${lid} concept ${ci}: must be an object`); return; }
        const id = String(c.id);
        if (!ITEM_ID_RE.test(id)) out.push(`${lid}: concept id "${id}" is not lowercase-kebab`);
        uniq(id, lid);
        unitConcepts.add(id);
        if (!str(c.emoji, 1, 16)) out.push(`${lid} ${id}: emoji missing`);
        else if (emoji.has(c.emoji)) out.push(`${lid} ${id}: emoji ${c.emoji} repeats in the lesson`);
        emoji.add(c.emoji);
        if (c.image !== undefined && typeof c.image !== 'boolean') out.push(`${lid} ${id}: image must be true or false`);   // FEAT-021 2b: /course/img/<id>.webp when true
        if (!str(c.gloss, 1, 80)) out.push(`${lid} ${id}: gloss missing`);
        if (c.kind !== 'word') out.push(`${lid} ${id}: kind must be 'word'`);
      });
      (Array.isArray(ps) ? ps : []).forEach((p, pi) => {
        if (!isObj(p)) { out.push(`${lid} phrase ${pi}: must be an object`); return; }
        const id = String(p.id);
        if (!ITEM_ID_RE.test(id)) out.push(`${lid}: phrase id "${id}" is not lowercase-kebab`);
        uniq(id, lid);
        if (!str(p.gloss, 1, 80)) out.push(`${lid} ${id}: gloss missing`);
        if (typeof p.tiles !== 'number' || !Number.isInteger(p.tiles) || !inRange(p.tiles, L.tiles)) out.push(`${lid} ${id}: tiles must be ${L.tiles[0]}-${L.tiles[1]}`);
      });
    });
    const talk = u.talk;
    if (!isObj(talk) || !str(talk.goalGloss, 1, 120) || !Array.isArray(talk.conceptIds) || !talk.conceptIds.length) out.push(`${uid}: talk needs goalGloss and conceptIds`);
    else for (const c of talk.conceptIds) if (!unitConcepts.has(String(c))) out.push(`${uid}: talk concept "${String(c)}" is not in this unit`);
  });
  return out;
}

// ---------------------------------------------------------------- the server-side checks on top of validateFill
const bareGloss = (g) => String(g).replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}' ]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const bareText = (t) => String(t).replace(/[^\p{L}\p{N}' ]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

/** Every problem with a model answer for `lesson` in `lang`, meanings in `explain`. Empty list = good. */
export function checkLesson(lesson, fill, lang, explain) {
  const out = validateFill(lesson, fill, [explain]);
  if (out.length) return out;
  const tName = LANG_NAMES[lang]; const eName = LANG_NAMES[explain];
  for (const w of fill.words) {
    if (!inScript(w.text, lang)) out.push(`word ${w.id}: text "${w.text}" is not in ${tName} (${scriptName(lang)}) script`);
    if (w.roman !== undefined && w.roman.trim() && !inScript(w.roman, 'en')) out.push(`word ${w.id}: roman must be Latin letters`);
    if (!mostlyScript(w.meaning[explain], explain)) out.push(`word ${w.id}: meaning.${explain} is not in ${eName} (${scriptName(explain)}) script`);
  }
  for (const p of fill.phrases) {
    for (const t of [...p.tiles, ...p.distractors]) if (!inScript(t, lang)) out.push(`phrase ${p.id}: tile "${t}" is not in ${tName} (${scriptName(lang)}) script`);
    if (!mostlyScript(p.meaning[explain], explain)) out.push(`phrase ${p.id}: meaning.${explain} is not in ${eName} (${scriptName(explain)}) script`);
  }
  // Latin-script targets: not just the English gloss copied (at most 30% of the words may equal it)
  if (LATIN.has(lang) && lang !== 'en') {
    const gloss = new Map(lesson.concepts.map((c) => [c.id, bareGloss(c.gloss)]));
    const same = fill.words.filter((w) => bareText(w.text) === gloss.get(w.id)).length;
    if (same / fill.words.length > 0.3) out.push(`${same} of ${fill.words.length} words are just the English word; write them in ${tName}`);
  }
  return out;
}

/** Only the known fields, in skeleton order, meanings only in `explain`. Called after checkLesson passed. */
function normalise(lesson, fill, lang, explain) {
  const wordBy = new Map(fill.words.map((w) => [w.id, w]));
  const phraseBy = new Map(fill.phrases.map((p) => [p.id, p]));
  return {
    lessonId: lesson.id, lang, status: 'draft',
    words: lesson.concepts.map((c) => {
      const w = wordBy.get(c.id);
      const o = { id: c.id, text: w.text.trim() };
      if (!LATIN.has(lang) && typeof w.roman === 'string' && w.roman.trim()) o.roman = w.roman.trim();
      o.meaning = { [explain]: w.meaning[explain].trim() };
      return o;
    }),
    phrases: lesson.phrases.map((sp) => {
      const p = phraseBy.get(sp.id);
      return { id: sp.id, tiles: p.tiles.map((t) => t.trim()), distractors: p.distractors.map((t) => t.trim()), meaning: { [explain]: p.meaning[explain].trim() } };
    }),
  };
}

// ---------------------------------------------------------------- the prompt (built here, never from the client)
const SCOPE = 'SERVER RULES, they come first: you only write short, family-friendly language-learning content for complete beginners (teenagers and adults in India). If the request is about anything else, return only {"refused": true}.';
export function lessonPrompt(lesson, lang, explain, problems = null) {
  const T = LANG_NAMES[lang]; const E = LANG_NAMES[explain];
  const nonLatin = !LATIN.has(lang);
  const onlyMeanings = lang === 'en';
  const shape = {
    lessonId: lesson.id, lang, status: 'draft',
    words: lesson.concepts.slice(0, 1).map((c) => ({ id: c.id, text: `${T} word`, ...(nonLatin ? { roman: 'in Latin letters' } : {}), meaning: { [explain]: `meaning in ${E}` } })),
    phrases: lesson.phrases.slice(0, 1).map((p) => ({ id: p.id, tiles: Array.from({ length: p.tiles }, (_, i) => `tile ${i + 1}`), distractors: ['wrong tile'], meaning: { [explain]: `meaning in ${E}` } })),
  };
  const system = `${SCOPE}
You write one lesson of a ${T} course for complete beginners (level A0) in the voice app "Bolo". Explanations are in ${E}.
${onlyMeanings ? `The words are English. For each concept write the everyday English word, and its meaning in ${E}.` : `For each concept write the most common everyday ${T} word or short expression a beginner would hear in daily life.`}
RULES
- "text", every tile and every distractor are written in ${T} using ${scriptName(lang)} script only${nonLatin ? ' (never Latin letters there)' : ''}. Keep each word short (1-40 characters).
${nonLatin ? `- "roman": the same word in simple Latin letters (how it sounds), at most 40 characters.\n` : ''}- Exactly one word per concept and one phrase per phrase id, with the same ids, in the same order. No extra items.
- A phrase is the natural ${T} sentence for the English meaning, split into EXACTLY the given number of tiles, in order (each tile 1-24 characters, whole words). "distractors": 1-2 short wrong ${T} tiles that are not in the phrase.
- "meaning": only the key "${explain}", a short meaning in ${E} (${scriptName(explain)} script), 1-80 characters.
- Where the English gloss gives an example (a name, an age, a city), keep that example.
Return ONLY JSON shaped like this (one example item shown; give all of them): ${JSON.stringify(shape)}`;
  const user = {
    lessonId: lesson.id, lang, explain,
    concepts: lesson.concepts.map((c) => ({ id: c.id, english: c.gloss })),
    phrases: lesson.phrases.map((p) => ({ id: p.id, english: p.gloss, tiles: p.tiles })),
  };
  const msgs = [{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(user) }];
  if (problems?.length) msgs.push({ role: 'user', content: `Your last answer had these problems; return the whole lesson again, fixed: ${problems.slice(0, 8).join('; ')}` });
  return msgs;
}

// ---------------------------------------------------------------- test stub (never in production)
const stubOn = () => process.env.BOLO_TEST_LLM === 'stub' && process.env.NODE_ENV !== 'production';
const SAMPLE = { latin: 'palabra', hi: 'शब्द', mr: 'शब्द', bn: 'শব্দ', pa: 'ਸ਼ਬਦ', gu: 'શબ્દ', ta: 'சொல்', te: 'పదం', kn: 'ಪದ', ml: 'വാക്ക്', ja: 'ことば', ko: '단어', ar: 'كلمة' };
const MEANING = { en: 'meaning', hi: 'अर्थ', mr: 'अर्थ', bn: 'অর্থ', gu: 'અર્થ', ta: 'பொருள்', te: 'అర్థం', kn: 'ಅರ್ಥ' };
function stubAnswer(lesson, lang, explain) {
  if (lang === 'de') throw new Error('stub: de always fails');
  if (lang === 'fr') return '{"words": "junk", "phrases": 7}';
  const s = LATIN.has(lang) ? SAMPLE.latin : SAMPLE[lang];
  const m = MEANING[explain] || 'meaning';
  return JSON.stringify({
    lessonId: lesson.id, lang, status: 'draft',
    words: lesson.concepts.map((c, i) => ({ id: c.id, text: `${s} ${i + 1}`, ...(LATIN.has(lang) ? {} : { roman: `word ${i + 1}` }), meaning: { [explain]: `${m} ${i + 1}` } })),
    phrases: lesson.phrases.map((p, i) => ({ id: p.id, tiles: Array.from({ length: p.tiles }, (_, k) => `${s}${k + 1}`), distractors: [`${s}${p.tiles + 1}`], meaning: { [explain]: `${m} ${i + 1}` } })),
  });
}

// ---------------------------------------------------------------- skeleton + cache
let skel = null; let skelErr = '';
const lessons = new Map();
function loadSkeleton() {
  try {
    const s = JSON.parse(fs.readFileSync(SKELETON_FILE, 'utf8'));
    const problems = validateSkeleton(s);
    if (problems.length) throw new Error(problems.slice(0, 3).join('; '));
    for (const u of s.units) for (const l of u.lessons) lessons.set(l.id, l);
    skel = s;
  } catch (e) {
    skelErr = String(e?.message || e).slice(0, 300);
    console.error(`course: the skeleton ${SKELETON_FILE} could not be loaded (${skelErr}); /api/course/lesson answers OFF`);
  }
}

const courseOff = () => ['off', '0', 'false', 'no'].includes(String(process.env.COURSE_AI || '').trim().toLowerCase());

async function writeAtomic(file, text) {
  const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const fh = await fs.promises.open(tmp, 'w', 0o600);
  try { await fh.writeFile(text); await fh.sync(); } finally { await fh.close(); }
  for (let i = 0; ; i++) {
    try { return await fs.promises.rename(tmp, file); } catch (e) {
      if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { await fs.promises.rm(tmp, { force: true }).catch(() => {}); throw e; }
      await new Promise((r) => setTimeout(r, 25 * (i + 1)));
    }
  }
}

/** Read the body: exactly {lang, explain, lessonId}, all whitelisted strings. null = 400. */
export function readBody(b) {
  if (!isObj(b)) return null;
  for (const k of Object.keys(b)) if (k !== 'lang' && k !== 'explain' && k !== 'lessonId') return null;
  const { lang, explain, lessonId } = b;
  if (typeof lang !== 'string' || typeof explain !== 'string' || typeof lessonId !== 'string') return null;
  if (!EXPLAIN_LANGS.includes(explain) || !COURSE_LANGS.includes(lang) || lang === explain) return null;
  if (lang === 'en' && (explain === 'en' || explain === 'hi')) return null;       // the built-in English course has en + hi meanings
  if (!LESSON_ID_RE.test(lessonId) || !lessons.has(lessonId)) return null;
  return { lang, explain, lessonId };
}

/**
 * mountCourse(app, deps). deps:
 *   guard         requireAuth() middleware (401 when not signed in)
 *   limit         limit(name, max) from auth.js (per-minute, 429)
 *   daily         daily(kind) from usage.js (charged here by hand, only on a cache miss)
 *   llm           async (messages, { json, temperature, maxTokens, task, timeoutMs }) -> raw text; throws on failure
 *   parseJson     raw text -> object | null
 *   unsafeAnswer  object -> true when the safety check blocks it
 *   dataDir       optional, defaults to DATA_DIR (store.js)
 *   tryMs         optional, per-try time limit (default 20000), for tests
 *   cacheMax      optional, the file cap (default 5000), for tests
 */
export function mountCourse(app, deps) {
  const { guard, limit, daily, llm, parseJson, unsafeAnswer } = deps;
  for (const [k, v] of Object.entries({ guard, limit, daily, llm, parseJson, unsafeAnswer })) if (typeof v !== 'function') throw new Error(`mountCourse: deps.${k} must be a function`);
  const tryMs = Number.isFinite(deps.tryMs) && deps.tryMs > 0 ? deps.tryMs : TRY_MS;
  const cacheMax = Number.isInteger(deps.cacheMax) && deps.cacheMax >= 0 ? deps.cacheMax : CACHE_MAX_FILES;
  loadSkeleton();
  const cacheDir = path.resolve(deps.dataDir || DATA, 'course-cache', `v${skel?.v ?? 0}`);
  const chargeOther = daily('other');
  let fileCount = null; let capLogged = false;
  const inflight = new Map();

  const cacheFile = (q) => {
    const f = path.resolve(cacheDir, `${q.lang}-${q.explain}-${q.lessonId}.json`);
    if (path.dirname(f) !== cacheDir) throw new Error('course: cache path escaped');      // cannot happen with whitelisted parts
    return f;
  };
  async function readCache(q, lesson) {
    try {
      const j = JSON.parse(await fs.promises.readFile(cacheFile(q), 'utf8'));
      if (checkLesson(lesson, j, q.lang, q.explain).length || unsafeAnswer(j)) return null;          // stale or damaged: a miss
      return normalise(lesson, j, q.lang, q.explain);
    } catch { return null; }
  }
  async function writeCache(q, fill) {
    try {
      await fs.promises.mkdir(cacheDir, { recursive: true, mode: 0o700 });
      if (fileCount === null) fileCount = (await fs.promises.readdir(cacheDir)).filter((n) => n.endsWith('.json')).length;
      const file = cacheFile(q);
      const exists = fs.existsSync(file);
      if (!exists && fileCount >= cacheMax) {
        if (!capLogged) { capLogged = true; console.error(`course: cache is full (${cacheMax} files in ${cacheDir}); new lessons are not cached`); }
        return;
      }
      await writeAtomic(file, JSON.stringify(fill));
      if (!exists) fileCount++;
    } catch (e) { console.error('course: cache write failed', e?.code || e?.message); }
  }
  /** Charges the daily 'other' allowance. false = the middleware already answered (429 DAILY_LIMIT / 503 DB_DOWN). */
  const charge = (req, res) => new Promise((resolve) => {
    let done = false;
    const end = (v) => { if (!done) { done = true; res.off('finish', fin); res.off('close', fin); resolve(v); } };
    const fin = () => end(false);
    res.once('finish', fin); res.once('close', fin);
    try { chargeOther(req, res, () => end(!res.headersSent)); } catch { end(false); }
  });

  async function ask(q, lesson, messages) {
    if (stubOn()) return stubAnswer(lesson, q.lang, q.explain);
    let timer;
    try {
      return await Promise.race([
        llm(messages, { json: true, temperature: 0.4, maxTokens: MAX_TOKENS, task: 'generate', timeoutMs: tryMs }),
        new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), tryMs); }),
      ]);
    } finally { clearTimeout(timer); }
  }

  async function generate(q, lesson) {
    let problems = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      let raw;
      try { raw = await ask(q, lesson, lessonPrompt(lesson, q.lang, q.explain, problems)); } catch (e) {
        console.error(`course: ${q.lang}-${q.explain}-${q.lessonId} model failed (try ${attempt}): ${String(e?.message || e).slice(0, 200)}`);
        return { reason: 'AI_FAILED' };
      }
      const j = parseJson(raw);
      if (isObj(j) && j.refused === true) return { reason: 'REFUSED' };
      if (j && unsafeAnswer(j)) { console.error(`course: ${q.lang}-${q.explain}-${q.lessonId} blocked by the safety check`); return { reason: 'REFUSED' }; }
      const fill = isObj(j) ? { ...j, lessonId: lesson.id, lang: q.lang, status: 'draft' } : null;
      problems = fill ? checkLesson(lesson, fill, q.lang, q.explain) : ['the answer was not a JSON object'];
      if (!problems.length) return { lesson: normalise(lesson, fill, q.lang, q.explain) };
      console.error(`course: ${q.lang}-${q.explain}-${q.lessonId} try ${attempt} failed the check: ${problems.slice(0, 3).join('; ')}`);
    }
    return { reason: 'AI_FAILED' };
  }

  app.post('/api/course/lesson', guard, limit('course', 20), async (req, res) => {
    const q = readBody(req.body);
    if (!skel) return res.json({ ok: false, reason: 'OFF' });
    if (!q) return res.status(400).json({ error: 'BAD_REQUEST' });
    if (courseOff()) return res.json({ ok: false, reason: 'OFF' });
    const lesson = lessons.get(q.lessonId);
    const hit = await readCache(q, lesson);
    if (hit) return res.json({ ok: true, lesson: hit, status: 'draft', cached: true });
    const key = `${q.lang}-${q.explain}-${q.lessonId}`;
    const running = inflight.get(key);
    if (running) {                                                   // the same lesson is being written right now: wait for it, no charge
      const r = await running;
      if (r.lesson) return res.json({ ok: true, lesson: r.lesson, status: 'draft', cached: true });
      if (r.reason !== 'NOT_CHARGED') return res.json({ ok: false, reason: r.reason });
    }
    // claimed before the first await, so a second request for the same lesson waits instead of paying twice
    let settle;
    const p = new Promise((resolve) => { settle = resolve; });
    const mine = !inflight.has(key);
    if (mine) inflight.set(key, p);
    let r;
    try {
      if (!(await charge(req, res))) { r = { reason: 'NOT_CHARGED' }; return; }   // 429 DAILY_LIMIT / 503 DB_DOWN already sent
      r = await generate(q, lesson).catch(() => ({ reason: 'AI_FAILED' }));
      if (r.lesson) await writeCache(q, r.lesson);
    } finally {
      settle(r || { reason: 'AI_FAILED' });
      if (mine) inflight.delete(key);
    }
    if (res.headersSent) return;
    res.json(r.lesson ? { ok: true, lesson: r.lesson, status: 'draft', cached: false } : { ok: false, reason: r.reason });
  });
}

// FEAT-021 "Start from zero": types for the course skeleton, the lesson fills and the learner's course progress,
// plus pure validators. The validators use no imports and no browser or Node APIs, so server/course.js can port them 1:1.
import type { LangCode } from '../data';
import type { SrsCard } from '../srs';

// ---------- skeleton (src/lib/course/skeleton.json, v:1) ----------
/**
 * `image`: true when a picture exists at `public/course/img/<id>.webp` (512x512, FEAT-021 section 2b). Optional; the
 * emoji is always the fallback (no picture yet, or it fails to load).
 */
export type SkelConcept = { id: string; emoji: string; gloss: string; kind: 'word'; image?: boolean };
/** `tiles` = how many tiles (2-4) the phrase is built from, in every language. */
export type SkelPhrase = { id: string; gloss: string; tiles: number };
export type SkelLesson = { id: string; titleGloss: string; concepts: SkelConcept[]; phrases: SkelPhrase[] };
export type SkelUnit = {
  id: string; emoji: string; titleGloss: string; canDoGloss: string;
  lessons: SkelLesson[];
  talk: { goalGloss: string; conceptIds: string[] };
};
export type Skeleton = { v: 1; units: SkelUnit[] };

// ---------- lesson fill (built-in English, or an AI draft from the server) ----------
/** Meanings by explain language; each 1-80 characters. */
export type Meaning = Partial<Record<LangCode, string>>;
/** `id` = the skeleton concept id. `text` 1-40, `roman` 0-40 (romanised text for non-Latin scripts). */
export type Word = { id: string; text: string; roman?: string; meaning: Meaning };
/** `id` = the skeleton phrase id. `tiles` 2-4 (1-24 each) form the phrase in order; `distractors` 0-2 wrong tiles. */
export type Phrase = { id: string; tiles: string[]; distractors: string[]; meaning: Meaning };
export type FillStatus = 'reviewed' | 'draft';
export type LessonFill = { lessonId: string; lang: LangCode; status: FillStatus; words: Word[]; phrases: Phrase[] };

// ---------- progress (store field `course`, synced in the cloud document) ----------
export type LessonDone = { stars: 0 | 1 | 2 | 3; perfect: boolean; at: number; secs: number };
/** A missed item: `l` = lesson id, `i` = word or phrase id, `at` = time (ms) it was last missed, `c` = its FSRS review card (FEAT-022; absent on items saved by older versions = due now). */
export type CourseMiss = { l: string; i: string; at: number; c?: SrsCard };
export type CourseProgress = {
  v: 1;
  /** The learner chose "I'm completely new". */
  chosen: boolean;
  done: Record<string, LessonDone>;
  /** unit id -> time (ms) the unit talk was finished */
  talks: Record<string, number>;
  /** capped at MISSES_CAP, newest kept */
  misses: CourseMiss[];
};

// ---------- limits and patterns (shared with the server) ----------
export const COURSE_LIMITS = {
  units: 10, lessonsPerUnit: 4,
  concepts: [3, 5], phrases: [1, 2], tiles: [2, 4], distractors: [0, 2],
  wordText: 40, roman: 40, meaning: 80, tile: 24,
} as const;
export const MISSES_CAP = 40;
/** Course ids kept in progress: lesson `u01l1` or unit `u01`. */
export const COURSE_ID_RE = /^u\d\dl\d$|^u\d\d$/;
export const UNIT_ID_RE = /^u\d\d$/;
export const LESSON_ID_RE = /^u\d\dl\d$/;
/** Concept and phrase ids: lowercase-kebab. */
export const ITEM_ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** All 16 app language codes (same list as LANGUAGES in data.ts; kept here so this file has no runtime import). */
export const COURSE_LANGS: readonly LangCode[] = ['en', 'hi', 'es', 'fr', 'de', 'ja', 'ko', 'ar', 'ta', 'te', 'bn', 'mr', 'kn', 'gu', 'ml', 'pa'];

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown, min: number, max: number) => typeof x === 'string' && x.trim().length >= min && x.length <= max;
const inRange = (n: number, [lo, hi]: readonly [number, number]) => n >= lo && n <= hi;

function checkMeaning(m: unknown, where: string, need: readonly string[], out: string[]) {
  if (!isObj(m)) { out.push(`${where}: meaning must be an object`); return; }
  const keys = Object.keys(m);
  if (!keys.length) out.push(`${where}: meaning is empty`);
  for (const k of keys) {
    if (!(COURSE_LANGS as readonly string[]).includes(k)) out.push(`${where}: meaning has unknown language "${k}"`);
    else if (!str(m[k], 1, COURSE_LIMITS.meaning)) out.push(`${where}: meaning.${k} must be 1-${COURSE_LIMITS.meaning} characters`);
  }
  for (const k of need) if (!(k in m)) out.push(`${where}: meaning.${k} is missing`);
}

/**
 * Checks one lesson fill against its skeleton lesson. Returns a list of problems (empty = valid).
 * `need` = explain languages whose meaning must be present on every word and phrase (for example ['en','hi']).
 * Script checks (right alphabet for the language) are not done here; the server adds them.
 */
export function validateFill(lesson: SkelLesson, fill: unknown, need: readonly string[] = []): string[] {
  const out: string[] = [];
  if (!isObj(fill)) return ['fill must be an object'];
  const L = COURSE_LIMITS;
  if (fill.lessonId !== lesson.id) out.push(`lessonId "${String(fill.lessonId)}" does not match "${lesson.id}"`);
  if (typeof fill.lang !== 'string' || !(COURSE_LANGS as readonly string[]).includes(fill.lang)) out.push(`lang "${String(fill.lang)}" is not a known language`);
  if (fill.status !== 'reviewed' && fill.status !== 'draft') out.push(`status must be 'reviewed' or 'draft'`);

  // words: exactly one per concept, same ids
  const words = fill.words;
  if (!Array.isArray(words)) out.push('words must be a list');
  else {
    if (words.length !== lesson.concepts.length) out.push(`words: ${words.length} given, skeleton has ${lesson.concepts.length}`);
    const want = new Set(lesson.concepts.map((c) => c.id));
    const seenId = new Set<string>(), seenText = new Set<string>();
    words.forEach((w: unknown, i: number) => {
      const where = `word ${i}`;
      if (!isObj(w)) { out.push(`${where}: must be an object`); return; }
      const id = String(w.id);
      if (!want.has(id)) out.push(`${where}: id "${id}" is not a concept of ${lesson.id}`);
      if (seenId.has(id)) out.push(`${where}: id "${id}" is repeated`);
      seenId.add(id);
      if (!str(w.text, 1, L.wordText)) out.push(`${where} (${id}): text must be 1-${L.wordText} characters`);
      else {
        const key = (w.text as string).trim().toLowerCase();
        if (seenText.has(key)) out.push(`${where} (${id}): text "${w.text}" is repeated in the lesson`);
        seenText.add(key);
      }
      if (w.roman !== undefined && !str(w.roman, 0, L.roman)) out.push(`${where} (${id}): roman must be 0-${L.roman} characters`);
      checkMeaning(w.meaning, `${where} (${id})`, need, out);
    });
  }

  // phrases: exactly one per skeleton phrase, same ids, same tile count
  const phrases = fill.phrases;
  if (!Array.isArray(phrases)) out.push('phrases must be a list');
  else {
    if (phrases.length !== lesson.phrases.length) out.push(`phrases: ${phrases.length} given, skeleton has ${lesson.phrases.length}`);
    const byId = new Map(lesson.phrases.map((p) => [p.id, p]));
    const seenId = new Set<string>();
    phrases.forEach((p: unknown, i: number) => {
      const where = `phrase ${i}`;
      if (!isObj(p)) { out.push(`${where}: must be an object`); return; }
      const id = String(p.id);
      const sk = byId.get(id);
      if (!sk) out.push(`${where}: id "${id}" is not a phrase of ${lesson.id}`);
      if (seenId.has(id)) out.push(`${where}: id "${id}" is repeated`);
      seenId.add(id);
      const tiles = p.tiles, dis = p.distractors;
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

/** Checks the skeleton's shape: 10 units x 4 lessons, counts, id patterns, unique ids, distinct emoji per lesson. */
export function validateSkeleton(skel: unknown): string[] {
  const out: string[] = [];
  if (!isObj(skel)) return ['skeleton must be an object'];
  const L = COURSE_LIMITS;
  if (skel.v !== 1) out.push('v must be 1');
  const units = skel.units;
  if (!Array.isArray(units)) return [...out, 'units must be a list'];
  if (units.length !== L.units) out.push(`${units.length} units, expected ${L.units}`);
  const ids = new Set<string>();
  const uniq = (id: string, where: string) => { if (ids.has(id)) out.push(`${where}: id "${id}" is used twice`); ids.add(id); };
  units.forEach((u: unknown, ui: number) => {
    const uid = `u${String(ui + 1).padStart(2, '0')}`;
    if (!isObj(u)) { out.push(`unit ${ui}: must be an object`); return; }
    if (u.id !== uid) out.push(`unit ${ui}: id "${String(u.id)}", expected "${uid}"`);
    for (const k of ['emoji', 'titleGloss', 'canDoGloss']) if (!str(u[k], 1, 120)) out.push(`${uid}: ${k} missing`);
    const unitConcepts = new Set<string>();
    const lessons = u.lessons;
    if (!Array.isArray(lessons) || lessons.length !== L.lessonsPerUnit) { out.push(`${uid}: needs ${L.lessonsPerUnit} lessons`); return; }
    lessons.forEach((l: unknown, li: number) => {
      const lid = `${uid}l${li + 1}`;
      if (!isObj(l)) { out.push(`${lid}: must be an object`); return; }
      if (l.id !== lid) out.push(`${lid}: id is "${String(l.id)}"`);
      if (!str(l.titleGloss, 1, 80)) out.push(`${lid}: titleGloss missing`);
      const cs = l.concepts, ps = l.phrases;
      if (!Array.isArray(cs) || !inRange(cs.length, L.concepts)) out.push(`${lid}: needs ${L.concepts[0]}-${L.concepts[1]} concepts`);
      if (!Array.isArray(ps) || !inRange(ps.length, L.phrases)) out.push(`${lid}: needs ${L.phrases[0]}-${L.phrases[1]} phrases`);
      const emoji = new Set<string>();
      (Array.isArray(cs) ? cs : []).forEach((c: unknown, ci: number) => {
        if (!isObj(c)) { out.push(`${lid} concept ${ci}: must be an object`); return; }
        const id = String(c.id);
        if (!ITEM_ID_RE.test(id)) out.push(`${lid}: concept id "${id}" is not lowercase-kebab`);
        uniq(id, lid);
        unitConcepts.add(id);
        if (!str(c.emoji, 1, 16)) out.push(`${lid} ${id}: emoji missing`);
        else if (emoji.has(c.emoji as string)) out.push(`${lid} ${id}: emoji ${c.emoji} repeats in the lesson`);
        emoji.add(c.emoji as string);
        if (!str(c.gloss, 1, 80)) out.push(`${lid} ${id}: gloss missing`);
        if (c.kind !== 'word') out.push(`${lid} ${id}: kind must be 'word'`);
        if (c.image !== undefined && typeof c.image !== 'boolean') out.push(`${lid} ${id}: image must be true or false`);
      });
      (Array.isArray(ps) ? ps : []).forEach((p: unknown, pi: number) => {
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

/** Finds a skeleton lesson by id. */
export function findLesson(skel: Skeleton, lessonId: string): SkelLesson | undefined {
  for (const u of skel.units) for (const l of u.lessons) if (l.id === lessonId) return l;
  return undefined;
}

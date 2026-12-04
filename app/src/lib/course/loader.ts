// FEAT-021 M5: where one lesson's words and phrases come from (docs/features/FEAT-021-beginner-path.md, D3 + D8).
//   English target  -> the built-in reviewed fill (en-u01-05 / en-u06-10). When the explain language is not en/hi, the
//                      server's en draft is asked for ONLY its meaning[explain]; the reviewed English text is kept.
//   Other targets   -> this phone's cache (localStorage 'bolo-course-cache-v1', at most 60 lessons / 400 KB, least
//                      recently used goes first), else POST /api/course/lesson (25 s). Every lesson from the server or the
//                      cache is checked with validateFill before use.
// FEAT-022 Part 5: lessons saved for offline are pinned ('bolo-course-pin-v1'): the cache never drops them.
// A non-English target NEVER gets English content: when its lesson cannot be had, the answer is 'failed' or 'old-server'.
import skeletonJson from './skeleton.json';
import { EN_U01_05 } from './en-u01-05';
import { EN_U06_10 } from './en-u06-10';
import { COURSE_LANGS, findLesson, validateFill, type LessonFill, type Meaning, type SkelLesson, type SkelUnit, type Skeleton } from './types';
import { api } from '../api';
import type { LangCode } from '../data';

export const SKELETON = skeletonJson as unknown as Skeleton;
/** The explain languages the server can write meanings in (same list as data.ts EXPLAIN_LANGS / server EXPLAIN_LANGS). */
const EXPLAIN: readonly string[] = ['hi', 'en', 'ta', 'te', 'bn', 'mr', 'kn', 'gu'];
const EN_FILLS: Record<string, LessonFill> = { ...EN_U01_05, ...EN_U06_10 };

export type LoadResult =
  /** `meaningLang` = the language the meanings are shown in (the explain language, or 'en' when it could not be had). */
  | { status: 'ok'; fill: LessonFill; skel: SkelLesson; unit: SkelUnit; draft: boolean; meaningLang: LangCode }
  | { status: 'failed'; reason: string }
  | { status: 'old-server' }
  | { status: 'missing' };

/** The skeleton lesson and its unit, or null for an unknown id. */
export function lessonOf(lessonId: string): { skel: SkelLesson; unit: SkelUnit } | null {
  const skel = findLesson(SKELETON, lessonId);
  const unit = skel && SKELETON.units.find((u) => u.lessons.some((l) => l.id === lessonId));
  return skel && unit ? { skel, unit } : null;
}

/** The explain language the server is asked for: the learner's when it can be written and differs from the target, else English. */
export function explainFor(lang: string, explain: string): LangCode {
  return (EXPLAIN.includes(explain) && explain !== lang ? explain : 'en') as LangCode;
}

/** The built-in English fill of a lesson (reviewed), or undefined. */
export const builtInEnglish = (lessonId: string): LessonFill | undefined => EN_FILLS[lessonId];

// ---------------------------------------------------------------- phone cache (D3), not in the cloud document
const CACHE_KEY = 'bolo-course-cache-v1';
const CACHE_MAX = 60;
const CACHE_BYTES = 400 * 1024;
type Entry = { k: string; used: number; fill: LessonFill };
const keyOf = (lang: string, explain: string, lessonId: string) => `v${SKELETON.v}:${lang}-${explain}-${lessonId}`;

function readCache(): Entry[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const list = raw ? JSON.parse(raw) as unknown : [];
    return Array.isArray(list) ? list.filter((e): e is Entry => !!e && typeof e === 'object' && typeof (e as Entry).k === 'string' && typeof (e as Entry).used === 'number' && !!(e as Entry).fill) : [];
  } catch { return []; }
}
// lessons saved for offline (FEAT-022 Part 5): kept whatever the caps say (8 lessons, a few KB)
const PIN_KEY = 'bolo-course-pin-v1';
function pinned(): Set<string> {
  try { const x = JSON.parse(localStorage.getItem(PIN_KEY) || '[]') as unknown; return new Set(Array.isArray(x) ? x.filter((k): k is string => typeof k === 'string') : []); } catch { return new Set(); }
}
/** Keep these lessons in the phone cache whatever the caps say (null = pin nothing). Replaces the earlier pins. */
export function pinLessons(lang: string, explain: string, lessonIds: string[] | null) {
  const ex = explainFor(lang, explain);
  try {
    if (lessonIds?.length) localStorage.setItem(PIN_KEY, JSON.stringify(lessonIds.map((id) => keyOf(lang, ex, id))));
    else localStorage.removeItem(PIN_KEY);
  } catch { /* storage off */ }
}
/** True when the lesson's fill is in the phone cache (it plays without the server). English with en/hi meanings is built in. */
export function lessonCached(lang: string, explain: string, lessonId: string): boolean {
  const ex = explainFor(lang, explain);
  if (lang === 'en' && (ex === 'en' || ex === 'hi')) return !!EN_FILLS[lessonId];
  const k = keyOf(lang, ex, lessonId);
  return readCache().some((e) => e.k === k);
}
function writeCache(list: Entry[]) {
  // pinned lessons always stay; of the others the newest use first, dropping the oldest until both caps hold
  const pins = pinned();
  const fixed = list.filter((e) => pins.has(e.k));
  let rest = list.filter((e) => !pins.has(e.k)).sort((a, b) => b.used - a.used).slice(0, Math.max(0, CACHE_MAX - fixed.length));
  let s = JSON.stringify([...fixed, ...rest]);
  while (rest.length && s.length > CACHE_BYTES) { rest = rest.slice(0, -1); s = JSON.stringify([...fixed, ...rest]); }
  try { localStorage.setItem(CACHE_KEY, s); } catch { /* storage full or off: the lesson still plays from memory */ }
}
function cacheGet(k: string): LessonFill | null {
  const list = readCache();
  const hit = list.find((e) => e.k === k);
  if (!hit) return null;
  writeCache(list.map((e) => (e.k === k ? { ...e, used: Date.now() } : e)));
  return hit.fill;
}
function cachePut(k: string, fill: LessonFill) {
  writeCache([{ k, used: Date.now(), fill }, ...readCache().filter((e) => e.k !== k)]);
}
function cacheDrop(k: string) { writeCache(readCache().filter((e) => e.k !== k)); }

/** A fill is usable for `lang` when it passes the shared check, is in that language and (for a non-English target) is not English. */
function usable(skel: SkelLesson, fill: unknown, lang: string, explain: string): fill is LessonFill {
  if (validateFill(skel, fill, [explain]).length) return false;
  return (fill as LessonFill).lang === lang && (COURSE_LANGS as readonly string[]).includes(lang);
}

/** Merge the server's meanings (one language) into the reviewed English fill; the English text is never replaced. */
function withMeanings(base: LessonFill, extra: LessonFill, explain: string): LessonFill {
  const m = (list: { id: string; meaning: Meaning }[], id: string) => list.find((x) => x.id === id)?.meaning[explain as LangCode];
  return {
    ...base,
    words: base.words.map((w) => { const v = m(extra.words, w.id); return v ? { ...w, meaning: { ...w.meaning, [explain]: v } } : w; }),
    phrases: base.phrases.map((p) => { const v = m(extra.phrases, p.id); return v ? { ...p, meaning: { ...p.meaning, [explain]: v } } : p; }),
  };
}

/**
 * One lesson for a learner of `lang` who reads explanations in `explain`. Never throws.
 */
export async function getLesson(lang: string, explain: string, lessonId: string): Promise<LoadResult> {
  const found = lessonOf(lessonId);
  if (!found || !(COURSE_LANGS as readonly string[]).includes(lang)) return { status: 'missing' };
  const { skel, unit } = found;
  const ex = explainFor(lang, explain);

  if (lang === 'en') {
    const base = EN_FILLS[lessonId];
    if (!base || validateFill(skel, base, ['en']).length) return { status: 'failed', reason: 'BUILT_IN' };
    if (ex === 'en' || ex === 'hi') return { status: 'ok', fill: base, skel, unit, draft: false, meaningLang: base.words.every((w) => w.meaning[ex]) ? ex : 'en' };
    // another explain language: only its meanings come from the server; without them the English meanings are shown
    const k = keyOf('en', ex, lessonId);
    let extra = cacheGet(k);
    if (extra && !usable(skel, extra, 'en', ex)) { cacheDrop(k); extra = null; }
    if (!extra) {
      const r = await api.courseLesson('en', ex, lessonId, 10000);   // shorter: the lesson plays without them
      if (r.ok && usable(skel, r.lesson, 'en', ex)) { extra = r.lesson; cachePut(k, extra); }
    }
    return extra ? { status: 'ok', fill: withMeanings(base, extra, ex), skel, unit, draft: true, meaningLang: ex } : { status: 'ok', fill: base, skel, unit, draft: false, meaningLang: 'en' };
  }

  const k = keyOf(lang, ex, lessonId);
  const hit = cacheGet(k);
  if (hit && usable(skel, hit, lang, ex)) return { status: 'ok', fill: hit, skel, unit, draft: hit.status !== 'reviewed', meaningLang: ex };
  if (hit) cacheDrop(k);
  const r = await api.courseLesson(lang, ex, lessonId);
  if (!r.ok) return r.reason === 'OLD_SERVER' ? { status: 'old-server' } : { status: 'failed', reason: r.reason };
  if (!usable(skel, r.lesson, lang, ex)) return { status: 'failed', reason: 'BAD_LESSON' };
  cachePut(k, r.lesson);
  return { status: 'ok', fill: r.lesson, skel, unit, draft: r.lesson.status !== 'reviewed', meaningLang: ex };
}

/** All concepts of a unit in skeleton order (used for the extra picture choices). */
export const unitConcepts = (unit: SkelUnit) => unit.lessons.flatMap((l) => l.concepts);

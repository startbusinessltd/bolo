// FEAT-021 "Start from zero" (M4): pure helpers for the learner's course progress (store field `course`).
// No store, no browser and no Node APIs here: the store, the cloud merge, the screens and the tests all use the same code.
//
// Unlock rule (kept simple on purpose, "nothing blocks learning"):
//   - u01l1 is always open.
//   - Lesson N of a unit opens when lesson N-1 of the same unit is done.
//   - Lesson 1 of unit U opens when every lesson of unit U-1 is done. The unit talk with Kai is NOT required: a talk that
//     failed (AI down, no microphone) or was skipped never locks the path.
//   - A done lesson always stays open (replay / "Perfect run"), even if an older lesson was somehow never done (an old
//     copy merged from another phone).
// A unit is "done" when all its lessons are done; `talkDone` says separately whether its talk was finished.
import {
  LESSON_ID_RE, MISSES_CAP, UNIT_ID_RE, ITEM_ID_RE,
  type CourseMiss, type CourseProgress, type LessonDone, type SkelLesson, type SkelUnit, type Skeleton,
} from './types';
import { cleanCard } from '../srs';

const DAY = 86400000;
/** Most lessons and talks a progress copy may hold (the skeleton has 40 and 10; the room is for later units). */
export const COURSE_DONE_CAP = 60;
export const COURSE_TALKS_CAP = 20;
/** Longest lesson time kept (seconds). */
export const LESSON_SECS_MAX = 1800;
const ITEM_ID_MAX = 40;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A fresh, empty progress copy. */
export const emptyCourse = (): CourseProgress => ({ v: 1, chosen: false, done: {}, talks: {}, misses: [] });

/** One lesson result made sound, or null when it is unusable. */
function cleanDone(v: unknown): LessonDone | null {
  if (!isObj(v)) return null;
  const at = fin(v.at) ? Math.max(0, v.at) : 0;
  const stars = fin(v.stars) ? (clamp(Math.floor(v.stars), 0, 3) as LessonDone['stars']) : 0;
  const secs = fin(v.secs) ? clamp(Math.round(v.secs), 0, LESSON_SECS_MAX) : 0;
  return { stars, perfect: v.perfect === true, at, secs };
}
const okMiss = (m: unknown): m is CourseMiss => isObj(m) && typeof m.l === 'string' && LESSON_ID_RE.test(m.l)
  && typeof m.i === 'string' && m.i.length <= ITEM_ID_MAX && ITEM_ID_RE.test(m.i) && fin(m.at);

/** When this miss last changed: missed again (`at`) or reviewed (`c.last`). */
const touched = (m: CourseMiss) => Math.max(m.at, m.c?.last ?? 0);
/** Newest first, one entry per (lesson, item), at most MISSES_CAP. Of two copies the one changed last wins (its review card with it). */
function tidyMisses(list: CourseMiss[]): CourseMiss[] {
  const best = new Map<string, CourseMiss>();
  for (const m of list) {
    const k = `${m.l}|${m.i}`;
    const have = best.get(k);
    const c = cleanCard((m as { c?: unknown }).c);
    const x: CourseMiss = { l: m.l, i: m.i, at: Math.max(0, m.at), ...(c ? { c } : {}) };
    if (!have || touched(x) > touched(have)) best.set(k, x);
  }
  return Array.from(best.values()).sort((a, b) => b.at - a.at).slice(0, MISSES_CAP);
}

/**
 * Any value (a saved store, a cloud document, an old build) made into a sound progress copy: unknown keys and ids are
 * dropped, stars 0-3, secs 0-1800, misses deduped and capped. Never throws. The server's `cleanCourse` in
 * server/userdata.js follows the same rules.
 */
export function cleanCourse(v: unknown): CourseProgress {
  const out = emptyCourse();
  if (!isObj(v)) return out;
  out.chosen = v.chosen === true;
  if (isObj(v.done)) {
    for (const [id, d] of Object.entries(v.done)) {
      if (Object.keys(out.done).length >= COURSE_DONE_CAP) break;
      if (!LESSON_ID_RE.test(id)) continue;
      const c = cleanDone(d);
      if (c) out.done[id] = c;
    }
  }
  if (isObj(v.talks)) {
    for (const [id, at] of Object.entries(v.talks)) {
      if (Object.keys(out.talks).length >= COURSE_TALKS_CAP) break;
      if (UNIT_ID_RE.test(id) && fin(at)) out.talks[id] = Math.max(0, at);
    }
  }
  if (Array.isArray(v.misses)) out.misses = tidyMisses(v.misses.slice(0, 400).filter(okMiss));
  return out;
}

/**
 * Two copies of the progress (two phones) made into one: for each lesson the higher stars, the newer `at` (and the
 * time of that newer run), `perfect` if either had it; for each talk the newer time; misses combined (newest kept).
 * `chosen` if either chose. Either side may be missing or broken (an old server that dropped `course`).
 */
export function mergeCourse(a: unknown, b: unknown): CourseProgress {
  const A = cleanCourse(a), B = cleanCourse(b);
  const out = emptyCourse();
  out.chosen = A.chosen || B.chosen;
  for (const id of new Set([...Object.keys(A.done), ...Object.keys(B.done)])) {
    const x = A.done[id], y = B.done[id];
    if (!x || !y) { out.done[id] = { ...(x || y) }; continue; }
    const newer = y.at > x.at ? y : x;
    out.done[id] = { stars: Math.max(x.stars, y.stars) as LessonDone['stars'], perfect: x.perfect || y.perfect, at: newer.at, secs: newer.secs };
  }
  for (const id of new Set([...Object.keys(A.talks), ...Object.keys(B.talks)])) out.talks[id] = Math.max(A.talks[id] ?? 0, B.talks[id] ?? 0);
  out.misses = tidyMisses([...A.misses, ...B.misses]);
  return cleanCourse(out);                                  // caps again after the union
}

// ---------------------------------------------------------------- path

export type LessonState = 'done' | 'open' | 'locked';

export const isLessonDone = (c: CourseProgress, lessonId: string) => !!c.done[lessonId];
export const talkDone = (c: CourseProgress, unitId: string) => !!c.talks[unitId];
/** True when every lesson of the unit is done (the talk is not needed). */
export const unitDone = (c: CourseProgress, unit: SkelUnit) => unit.lessons.length > 0 && unit.lessons.every((l) => !!c.done[l.id]);

/** done / open / locked for one lesson (see the unlock rule at the top). Unknown lesson ids are 'locked'. */
export function lessonState(c: CourseProgress, skel: Skeleton, lessonId: string): LessonState {
  if (c.done[lessonId]) return 'done';
  for (let u = 0; u < skel.units.length; u++) {
    const unit = skel.units[u];
    const li = unit.lessons.findIndex((l) => l.id === lessonId);
    if (li < 0) continue;
    if (li > 0) return c.done[unit.lessons[li - 1].id] ? 'open' : 'locked';
    if (u === 0) return 'open';
    return unitDone(c, skel.units[u - 1]) ? 'open' : 'locked';
  }
  return 'locked';
}
export const lessonUnlocked = (c: CourseProgress, skel: Skeleton, lessonId: string) => lessonState(c, skel, lessonId) !== 'locked';
/** A unit is open when its first lesson is open (or anything in it is done). */
export const unitUnlocked = (c: CourseProgress, skel: Skeleton, unit: SkelUnit) =>
  unit.lessons.some((l) => lessonState(c, skel, l.id) !== 'locked');

/** The lesson to play next: the first lesson (in path order) that is open and not done; null when the course is finished. */
export function nextLesson(c: CourseProgress, skel: Skeleton): { unit: SkelUnit; lesson: SkelLesson } | null {
  for (const unit of skel.units) for (const lesson of unit.lessons) if (lessonState(c, skel, lesson.id) === 'open') return { unit, lesson };
  return null;
}

/** The unit the learner is in: the unit of nextLesson, or the last unit when everything is done. */
export function currentUnit(c: CourseProgress, skel: Skeleton): SkelUnit | null {
  return nextLesson(c, skel)?.unit ?? skel.units[skel.units.length - 1] ?? null;
}

// ---------------------------------------------------------------- week card

export type WeekSummary = {
  /** lessons whose newest finish is inside the window (a lesson replayed twice counts once) */
  lessons: number;
  /** word cards added inside the window */
  newWords: number;
  /** whole minutes: finished talks (`sessions`) plus the newest run of each lesson counted above */
  speakingMinutes: number;
  /** units whose last lesson (or talk) was finished inside the window and that are now done */
  canDos: number;
  /** the ids of those units, path order */
  canDoUnits: string[];
};

/**
 * The real numbers for the weekly "What you learned" card, from stored data only (an empty store gives all zeros).
 * Window: the last 7 days up to `now` (rolling, `now - 7 days < t <= now`).
 * `sessions` = anything with `date` (ms) and `seconds` (the store's sessions); `vocab` = anything with `added` (ms).
 * `skel` is needed for canDos; without it canDos is 0.
 */
export function weekSummary(
  c: CourseProgress,
  vocab: readonly { added: number }[],
  sessions: readonly { date: number; seconds: number }[],
  now: number,
  skel?: Skeleton,
): WeekSummary {
  const from = now - 7 * DAY;
  const inWeek = (t: unknown) => fin(t) && t > from && t <= now;
  const doneIn = Object.values(c.done).filter((d) => inWeek(d.at));
  const lessonSecs = doneIn.reduce((s, d) => s + d.secs, 0);
  const talkSecs = (Array.isArray(sessions) ? sessions : []).reduce((s, x) => s + (x && inWeek(x.date) && fin(x.seconds) && x.seconds > 0 ? x.seconds : 0), 0);
  const newWords = (Array.isArray(vocab) ? vocab : []).filter((v) => v && inWeek(v.added)).length;
  const canDoUnits: string[] = [];
  for (const unit of skel?.units ?? []) {
    if (!unitDone(c, unit)) continue;
    const last = Math.max(...unit.lessons.map((l) => c.done[l.id].at), c.talks[unit.id] ?? 0);
    if (inWeek(last)) canDoUnits.push(unit.id);
  }
  return { lessons: doneIn.length, newWords, speakingMinutes: Math.floor((lessonSecs + talkSecs) / 60), canDos: canDoUnits.length, canDoUnits };
}

/** Total stars over all lessons (for the path header). */
export const totalStars = (c: CourseProgress) => Object.values(c.done).reduce((s, d) => s + d.stars, 0);

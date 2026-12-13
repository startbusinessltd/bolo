// Daily-lesson helpers (M7-B): the real shapes the server sends for a day, its blocks and the tutor turn (programs/day.routes.js, blocks.js),
// a small request helper for the calls the typed client does not cover, the "which enrollment am I in" hook, and plain-word labels.
// Nothing about a learner's progress is kept on the phone except the day's start time (this tab only, to tell the server how long it took).
import { useEffect, useState } from 'react';
import { ApiError, timedFetch } from '@/lib/api';
import { authHeaders, sessionExpired } from '@/lib/config';
import { learningApi, LearningError, problemOf, type Enrollment, type LastCompleted, type Problem } from '@/lib/learning-api';
import { hasLearningKey } from '@/lib/learning/text';

// ------------------------------------------------------------------ what the server sends
export interface ItemView { itemKey: string; type: string; text: string; pos?: string | null; gloss?: string; meaning: string | null; example: { text: string; meaning: string | null } | null; taught?: boolean }
export interface BlockRow { key: string; plannedMin: number; tier: 'support' | 'core' | 'stretch'; state: string; scoreState?: string; flags?: Record<string, unknown> }
export interface DayCardView {
  title: string | null; objective: string | null; unitRefs?: { unit: string; role: string }[];
  vocabPhrases?: { newItems: ItemView[]; exposureItems: ItemView[] };
  speaking: { task: string | null; pronunciationFocus: string | null; targetSeconds?: number } | null;
  listening: { task: string | null } | null; grammar: { pattern: string | null } | null;
  roleplay: { scenario: string | null; aiPersona: string | null; turns?: number } | null;
  homework: { task: string | null; extensionTask: string | null } | null; expectedOutcome: string | null;
  milestone: { key?: string; [k: string]: unknown } | null; optional: { vision: { task?: string; unit?: string | null } | null; humanPartner: boolean };
}
export interface DayView {
  seq: number; dayNo: number | null; kind: string; type: string; state: string; plannedOn: string;
  locked: null | { reason: string; gate?: string }; card: DayCardView | null;
  plan?: { minutesToday?: number; tier?: string; blocks?: unknown[] } | null; blocks?: BlockRow[]; why?: { ruleKey: string; msgKey: string; msgParams?: Record<string, string | number> }[];
}
export interface StartView {
  plan: { minutesToday?: number } | null; state?: string; tier: 'support' | 'core' | 'stretch'; blocks: BlockRow[];
  adjustments: { ruleKey: string; msgKey: string; msgParams?: Record<string, string | number> }[]; dueRevision: { itemKey: string; type: string; text: string; meaning: string }[];
}
export interface ExerciseView {
  id: string; kind: 'mcq_meaning' | 'gap_fill' | 'listen_pick' | 'listen_q' | 'order_words' | 'match_pairs' | 'say_it' | 'read_aloud' | string;
  skill: string; tier: string; unit: string; prompt: string | null; stem?: string; options?: string[]; tokens?: string[]; target?: string; pairs?: [string, string][]; itemRefs?: string[];
  /** match_pairs: item keys `<UNIT>.<itemId>` parallel to `pairs` ('' when unknown). Join with the block's items. */
  itemKeys?: string[];
}
export interface PatternView { id: string; unit: string; title: string | null; formula: string; explain: string | null; examples: { text: string; meaning: string | null }[] }
export interface ScriptView { id: string; unit: string; title: string | null; script: { speaker: string; text: string }[]; speeds?: unknown; questions: ExerciseView[] }
export interface PromptView { id: string; unit: string; text: string | null; frames: string[]; targetItems: ItemView[]; expectedTurns: number | null }
export interface RoleplayView {
  id: string; title: string | null; aiRole: string; learnerRole: string; situation: string | null; openingLine: string;
  tier: { aiSpeed?: string; hints?: boolean; turns?: number; twist?: string | null }; objectives: string[];
}
export interface BlockContentView {
  items?: ItemView[]; spoken?: boolean; exercises?: ExerciseView[]; patterns?: PatternView[]; revision?: ItemView[];
  scripts?: ScriptView[]; slowFirst?: boolean; transcriptAfterFirst?: boolean; drills?: unknown[]; skipOptionalDrills?: boolean;
  prompts?: PromptView[]; tutor?: { maxTurns: number | null; frames?: boolean; shorterTargets?: boolean; slowAi?: boolean };
  microDrills?: { sound: string; pairs: { id: string; a: string; b: string }[] }[]; focus?: unknown[];
  roleplay?: RoleplayView | null; requirePatterns?: string[]; homework?: { task: string | null; extensionTask: string | null } | null; tomorrow?: { title: string | null; objective: string | null } | null;
}
export interface BlockStarted { block: { key: string; state: string; plannedMin: number; tier: string; flags?: Record<string, unknown> }; content: BlockContentView }
/** What the server really credited for one answer or for the finished day (always present on a new server; all zero when nothing was earned). Never estimated on the phone. */
export interface Reward { gained: number; bonus?: { streak: number; perfect: number }; capped: boolean; badges: string[]; streak?: number }
/** One tap pair of a matching exercise: indexes in the ORIGINAL pair order (l === r is a right match). */
export interface MatchAttempt { l: number; r: number }
export interface AnswerOut { correct: boolean | null; /** match_pairs: longest first-try run, missed item keys, pairs that used a hint */ best?: number; misses?: string[]; hinted?: number; explain?: string | null; answerShown?: boolean; answer?: number | number[]; unmeasured?: boolean; duplicate?: boolean; v?: number | null; reward?: Reward }
export type TurnOut =
  | { degraded: false; reply: string; correction: { wrong: string; right: string; tip?: string } | null; suggestions: string[]; blockDone: boolean; turn?: number; maxTurns?: number; /** level plans: spoken turns the server counted, and how many the block needs */ spoken?: { counted: number; needed: number } }
  | { degraded: true; retry?: boolean; reason?: string; fallback: { kind: string; promptId: string | null; text: string; frames?: string[] } };
export interface BlockDoneOut { block: { key?: string; state: string; scoreState: string; metrics: unknown }; observations: Record<string, { n: number; score: number }>; retryRubric?: boolean; rubricBlocked?: string; dayCompletable: boolean }
export interface DayDoneOut {
  day: { seq: number; dayNo: number | null; state: string; completedOn: string }; skills: Record<string, number | null>; deltas: Record<string, number>; overall?: number | null;
  masteries: { unit: string; mastery: number; change: number }[]; nextSeq: number | null; milestoneDue: null | { key: string };
  homework: { task: string | null; extensionTask: string | null } | null; tomorrow: { title: string | null; objective: string | null } | null;
  adjustmentsPreview: { msgKey: string; msgParams?: Record<string, string | number> }[];
  /** the +20 for finishing the day (once), XP of today, how the measured answers went, and the day clock in seconds: each only when the server sent it */
  reward?: Reward; xpToday?: number; accuracy?: { correct: number; total: number }; seconds?: number;
}

// ------------------------------------------------------------------ request helper (same rules as the typed client: timeout, token, 401, errors with extra fields)
const BASE_TIMEOUT = 15000;
export async function rawCall<T>(method: 'GET' | 'POST', url: string, body?: unknown, ms = BASE_TIMEOUT): Promise<T> {
  const auth = authHeaders();
  const init: RequestInit = method === 'GET' ? { headers: auth } : { method, headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body ?? {}) };
  const r = await timedFetch(url, init, ms);
  if (r.status === 401 && auth.Authorization && auth.Authorization === authHeaders().Authorization) sessionExpired();
  const data = (await r.json().catch(() => undefined)) as (Record<string, unknown> & { error?: string }) | undefined;
  if (!r.ok) throw new LearningError(url, r.status, data ?? null);
  if (data === undefined) throw new LearningError(url, r.status, { error: 'BAD_ANSWER' });
  return data as T;
}

// The item cards of the blocks opened in this tab (word, meaning, clue, example), by item key. The matching game joins them to its pairs for
// hints and "learn more" without the block screens having to pass them down. Content only (no learner data); gone on reload.
const seenItems = new Map<string, ItemView>();
function rememberItems(c?: BlockContentView | null) { for (const it of [...(c?.revision ?? []), ...(c?.items ?? [])]) if (it && it.itemKey) seenItems.set(it.itemKey, it); }
/** Every item card this tab has seen, to join with an exercise's `itemKeys` (never throws, may be empty). */
export const seenItemList = (): ItemView[] => [...seenItems.values()];

/** The typed client returns loose shapes for the day routes; these are the same calls with the real shapes. */
export const dayApi = {
  day: (id: number, seq: number) => rawCall<DayView>('GET', `/api/enrollments/${id}/days/${seq}`),
  start: (id: number, seq: number, b: { minutesToday: number; tier?: string }) => rawCall<StartView>('POST', `/api/enrollments/${id}/days/${seq}/start`, b, 45000),
  setTier: (id: number, seq: number, tier: string) => rawCall<StartView>('POST', `/api/enrollments/${id}/days/${seq}/tier`, { tier }),
  startBlock: (id: number, seq: number, key: string, clientRequestId: string) => rawCall<BlockStarted>('POST', `/api/enrollments/${id}/days/${seq}/blocks/${encodeURIComponent(key)}/start`, { clientRequestId }).then(
    (d) => { rememberItems(d.content); return d; },
    (e: unknown) => { rememberItems((e as { extra?: { content?: BlockContentView } } | null)?.extra?.content); throw e; }),   // a block that was started before answers 409 with the same content
  answer: (id: number, seq: number, key: string, b: Record<string, unknown>) => rawCall<AnswerOut>('POST', `/api/enrollments/${id}/days/${seq}/blocks/${encodeURIComponent(key)}/answer`, b, 30000),
  turn: (id: number, seq: number, key: string, b: Record<string, unknown>) => rawCall<TurnOut>('POST', `/api/enrollments/${id}/days/${seq}/blocks/${encodeURIComponent(key)}/tutor/turn`, b, 45000),
  complete: (id: number, seq: number, key: string, b: Record<string, unknown>) => rawCall<BlockDoneOut>('POST', `/api/enrollments/${id}/days/${seq}/blocks/${encodeURIComponent(key)}/complete`, b, 45000),
  finish: (id: number, seq: number, actualSec: number, clientRequestId: string) => rawCall<DayDoneOut>('POST', `/api/enrollments/${id}/days/${seq}/complete`, { clientRequestId, actualSec }, 45000),
  miniStart: (enrollmentId: number, lang: string) => rawCall<{ assessmentId: number; kind: string; items: unknown[]; total?: number; limits: { maxMinutes: number | null }; day?: { seq: number; state: string; kind: string } }>('POST', '/api/assessments', { lang, kind: 'mini', enrollmentId }, 45000),
};

// ------------------------------------------------------------------ what went wrong, with the two cases the day screens treat kindly
export type DayProblem = Problem | 'daily' | 'oneday' | 'notyet' | 'locked' | 'paused' | 'catchup' | 'full' | 'toolong' | 'levellocked';
export function dayProblem(err: unknown): DayProblem {
  if (err instanceof ApiError) {
    if (err.status === 429 && err.code === 'DAILY_LIMIT') return 'daily';
    if (err.status === 403 && err.code === 'LEVEL_LOCKED') return 'levellocked';   // level plans: the level before is not passed
    if (err.status === 409) {
      if (err.code === 'ONE_DAY_ONLY') return 'oneday';
      if (err.code === 'NOT_TODAYS_DAY') return 'notyet';
      if (err.code === 'LOCKED' || err.code === 'STAGE_LOCKED') return 'locked';
      if (err.code === 'PAUSED') return 'paused';
      if (err.code === 'CATCHUP_REQUIRED') return 'catchup';
      if (err.code === 'BLOCK_FULL') return 'full';
    }
    if (err.status === 400 && err.code === 'TOO_LONG') return 'toolong';
  }
  return problemOf(err);
}
/** A route the server does not have (an older server): 404 or 405. A real answer of a route that exists (NO_REPORT, NO_ITEM) is not "not there". */
export const isNotThere = (err: unknown) => err instanceof ApiError && (err.status === 405 || (err.status === 404 && err.code !== 'NO_REPORT' && err.code !== 'NO_ITEM'));
/** The server found no report for this path yet (a path that is not finished has none). */
export const isNoReport = (err: unknown) => err instanceof ApiError && err.status === 404 && err.code === 'NO_REPORT';
/** The weekly review days of each path (programs/*.json weeklyReviewDays); the weekly summary of week N exists once day N of this list is done. */
export const WEEKLY_DAYS: Record<string, number[]> = { p20: [], p30: [7, 14, 21], p45: [9, 18, 27, 36] };

// ------------------------------------------------------------------ the enrollment the learner is in, plus the languages
export interface Where { enrollment: Enrollment; lang: string; explain: string; minutes: number }
/** Loads `GET /api/enrollments/current` and the profile (for the learning language). `none` = no path (empty state). */
export function useWhere(reloadKey = 0): { loading: boolean; error: Problem | null; where: Where | null; none: boolean; lastCompleted: LastCompleted | null; reload: () => void } {
  const [st, setSt] = useState<{ loading: boolean; error: Problem | null; where: Where | null; none: boolean; lastCompleted: LastCompleted | null }>({ loading: true, error: null, where: null, none: false, lastCompleted: null });
  const [n, setN] = useState(0);
  useEffect(() => {
    let on = true;
    setSt((s) => ({ ...s, loading: true, error: null }));
    (async () => {
      try {
        const cur = await learningApi.current();
        if (!cur.enrollment) { if (on) setSt({ loading: false, error: null, where: null, none: true, lastCompleted: cur.lastCompleted ?? null }); return; }
        let lang = 'en'; let explain = 'hi'; let minutes = 30;
        try { const p = await learningApi.profile(); lang = p.profile.targetLang || 'en'; explain = p.profile.explainLang || 'hi'; minutes = p.profile.minutesPerDay ?? 30; } catch { /* the profile is optional here */ }
        if (on) setSt({ loading: false, error: null, where: { enrollment: cur.enrollment, lang, explain, minutes }, none: false, lastCompleted: cur.lastCompleted ?? null });
      } catch (e) { if (on) setSt({ loading: false, error: problemOf(e), where: null, none: false, lastCompleted: null }); }
    })();
    return () => { on = false; };
  }, [n, reloadKey]);
  return { ...st, reload: () => setN((x) => x + 1) };
}

// ------------------------------------------------------------------ the day's clock (this tab only)
const clockKey = (id: number, seq: number) => `bolo-day-clock-${id}-${seq}`;
export const dayClock = {
  start(id: number, seq: number) { try { if (!sessionStorage.getItem(clockKey(id, seq))) sessionStorage.setItem(clockKey(id, seq), String(Date.now())); } catch { /* storage off */ } },
  seconds(id: number, seq: number, fallbackMin = 0): number {
    try { const t = Number(sessionStorage.getItem(clockKey(id, seq))); if (t > 0) return Math.max(0, Math.min(14400, Math.round((Date.now() - t) / 1000))); } catch { /* none */ }
    return Math.min(14400, fallbackMin * 60);
  },
  clear(id: number, seq: number) { try { sessionStorage.removeItem(clockKey(id, seq)); } catch { /* none */ } },
};
const rqKey = (id: number, seq: number, key: string) => `bolo-block-req-${id}-${seq}-${key}`;
/** The same request id for the same block in this tab, so opening a block again continues it instead of failing. */
export function blockRequestId(id: number, seq: number, key: string, fresh: () => string): string {
  try { const v = sessionStorage.getItem(rqKey(id, seq, key)); if (v) return v; const n = fresh(); sessionStorage.setItem(rqKey(id, seq, key), n); return n; } catch { return fresh(); }
}

// ------------------------------------------------------------------ plain-word labels (never pass or fail)
export type Strength = 'strong' | 'ok' | 'needs';
/** A 0..100 estimate as one plain word. */
export const strengthOf = (v: number | null | undefined): Strength | null => (typeof v !== 'number' ? null : v >= 70 ? 'strong' : v >= 50 ? 'ok' : 'needs');
export const prettyName = (s: string) => s.replace(/^[a-z]+\./i, '').replace(/[_.]+/g, ' ').trim().replace(/^./, (c) => c.toUpperCase());

/** "ROUTINE.routine.v.wake_up" -> "Wake up" (the part after the last dot, words split on _). */
export const itemName = (key: string) => prettyName(key.split('.').pop() || key);

// ------------------------------------------------------------------ unit codes in plain words (titles come from the roadmap; a code is shown as a name when they are not there)
/** Best effort: loads the roadmap once and maps unit code -> title. Never fails: without titles the code is shown as a plain name. */
export function useUnitNames(enrollmentId: number): (code: string) => string {
  const [map, setMap] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!enrollmentId) return;
    let on = true;
    learningApi.roadmap(enrollmentId).then((r) => {
      const m: Record<string, string> = {};
      for (const d of r.days) if (d.unit && d.unitTitle) m[d.unit] = d.unitTitle;
      if (on) setMap(m);
    }, () => undefined);
    return () => { on = false; };
  }, [enrollmentId]);
  return (code: string) => map[code] || prettyName(code.toLowerCase());
}
/** "gram.third_person_s" -> kind and name: { kind: 'gram'|'sound'|'other', name: 'Third person s' }. */
export function patternName(key: string): { kind: 'gram' | 'sound' | 'other'; name: string } {
  const kind = key.startsWith('gram.') ? 'gram' : key.startsWith('sound.') ? 'sound' : 'other';
  return { kind, name: prettyName(key) };
}

/**
 * The plan-change keys the server writes ("learning.adj.learner", "learning.adj.recap" ...) to the key of the phrase books: a key the first book has is kept,
 * the same key in capitals is tried next (learning.adj.LEARNER), then the day book's own line (learning.dayx.adj.<name>); unknown keys stay as they are.
 */
export function adjKey(k: string): string {
  if (hasLearningKey(k)) return k;
  const s = k.replace(/^learning\.adj\./, '');
  const up = `learning.adj.${s.toUpperCase()}`; if (hasLearningKey(up)) return up;
  const mine = `learning.dayx.adj.${s}`; return hasLearningKey(mine) ? mine : k;
}

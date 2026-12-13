// Level system client (docs/features/level-progression-CONTRACT.md): types, the three level routes and the "what next" helpers.
// The server is the source of truth; nothing about a level is kept on the phone. A 404 on GET levels = levels are off (old roadmap stays).
import { useEffect, useState } from 'react';
import { ApiError } from '@/lib/api';
import { learningApi, problemOf, type AssessSubmit, type MilestoneStart, type Problem } from '@/lib/learning-api';
import { isNotThere, rawCall } from '@/lib/learning/day';

export type LevelStatus = 'locked' | 'current' | 'passed';
export type CheckpointStatus = 'locked' | 'ready' | 'revision' | 'passed';
export interface LevelDay { seq: number; dayNo: number | null; title: string | null; state: string; lessonsDone: boolean; speakingDone: boolean }
export interface WeakArea { kind: 'topic' | 'skill' | string; key: string; label: string }
/** The revision after a failed checkpoint: the listed words and one tutor talk (null when there is none). */
export interface LevelRevision {
  items: { itemKey: string; text: string | null; meaning: string | null; done: boolean }[];
  talk: { seq: number; block: string } | null; talkDone: boolean; complete: boolean;
}
export interface Level {
  n: number; key: string; title: string; status: LevelStatus;
  days: LevelDay[];
  progress: { done: number; total: number };
  pending: { lessons: number; speaking: number; checkpoint: boolean };
  checkpoint: { status: CheckpointStatus; attempts: number; best: number | null; scores: Record<string, number | null> | null };
  weak: WeakArea[];
  revision?: LevelRevision | null;
  unverifiedSpeech: number; passedAt: string | null; source: 'earned' | 'migrated' | null;
}
export interface LevelNext { type: 'block' | 'checkpoint' | 'revision' | 'done'; level?: number; seq?: number; block?: string }
export interface LevelsAnswer { enrollmentId: number; program: string; passPct: number; current: number; levels: Level[]; next: LevelNext | null }
export interface LevelSubmit {
  passed: boolean | null; status?: 'scored' | 'partial'; score: number | null; passPct: number; scores: Record<string, number | null> | null; weak: WeakArea[]; revision?: LevelRevision | null; next: LevelNext | null;
}

const base = (id: number) => `/api/enrollments/${id}/levels`;
export const levelsApi = {
  get: (id: number, uiLang: string) => rawCall<LevelsAnswer>('GET', `${base(id)}?uiLang=${encodeURIComponent(uiLang)}`),
  start: (id: number, n: number, clientRequestId: string, uiLang: string) => rawCall<MilestoneStart>('POST', `${base(id)}/${n}/checkpoint/start`, { clientRequestId, uiLang }, 45000),
  submit: (id: number, n: number, assessmentId: number, clientRequestId: string, uiLang: string) =>
    rawCall<LevelSubmit>('POST', `${base(id)}/${n}/checkpoint/submit`, { assessmentId, clientRequestId, uiLang }, 45000),
};
/** The assessment runner is typed for the milestone answer; the level answer is passed through it unchanged and read back with this cast. */
export const asAssessSubmit = (s: LevelSubmit) => s as unknown as AssessSubmit;

export const isLevelLocked = (e: unknown) => e instanceof ApiError && e.status === 403 && e.code === 'LEVEL_LOCKED';

/** Where "Continue" goes for the server's next action. A day not started yet opens on its own page; else straight to the part that is left. */
export function nextPath(d: LevelsAnswer, current: number = d.current): string {
  const next = d.next;
  const n = next?.level ?? current;
  if (next?.type === 'block' && next.seq) {
    const day = d.levels.flatMap((x) => x.days).find((x) => x.seq === next.seq);
    return next.block && (day?.state === 'in_progress' || day?.state === 'done') ? `/journey/day/${next.seq}/block/${next.block}` : `/journey/day/${next.seq}`;
  }
  if (next?.type === 'checkpoint') return `/journey/level/${n}/checkpoint`;
  if (next?.type === 'done') return `/journey/report?e=${d.enrollmentId}`;
  return `/journey/level/${n}`;
}
export const currentLevel = (d: LevelsAnswer): Level | null => d.levels.find((x) => x.n === d.current) ?? d.levels.find((x) => x.status === 'current') ?? null;
export const levelPct = (x: Level) => (x.status === 'passed' ? 100 : x.progress.total > 0 ? (x.progress.done / x.progress.total) * 100 : 0);
/** First and last lesson day number of a level (null when the server sent no day numbers). */
export function dayRange(x: Level): { from: number; to: number } | null {
  const ns = x.days.map((d) => d.dayNo).filter((v): v is number => typeof v === 'number');
  return ns.length ? { from: Math.min(...ns), to: Math.max(...ns) } : null;
}

export interface LevelsState { state: 'loading' | 'off' | 'on' | 'error'; data: LevelsAnswer | null; problem: Problem | null; id: number | null }
/** "This server has no levels" is remembered for a few minutes, so an older server is not asked again on every screen. */
let offUntil = 0;
/** null = no levels: an older server or LEVELS_ON=0 (404 / 405), or an answer that is not the levels shape. */
export async function fetchLevels(id: number, uiLang: string): Promise<LevelsAnswer | null> {
  if (Date.now() < offUntil) return null;
  try {
    const d = await levelsApi.get(id, uiLang);
    return d && Array.isArray(d.levels) && d.levels.length ? d : null;
  } catch (e) {
    if (isNotThere(e) || (e instanceof ApiError && e.code === 'BAD_ANSWER' && e.status === 200)) { offUntil = Date.now() + 5 * 60000; return null; }
    throw e;
  }
}
/**
 * The levels of the learner's path. `enrollmentId`: a number, or undefined = ask which path is current, or 0 = not yet (stays loading).
 * `id` null with state 'off' = no path at all (the old screens show their own empty state).
 */
export function useLevels(uiLang: string, enrollmentId?: number): LevelsState & { reload: () => void } {
  const [st, setSt] = useState<LevelsState>({ state: 'loading', data: null, problem: null, id: null });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (enrollmentId === 0) return;
    let on = true;
    (async () => {
      try {
        const id = enrollmentId ?? (await learningApi.current()).enrollment?.id ?? null;
        const data = id === null ? null : await fetchLevels(id, uiLang);
        if (on) setSt({ state: data ? 'on' : 'off', data, problem: null, id });
      } catch (e) { if (on) setSt({ state: 'error', data: null, problem: problemOf(e), id: null }); }
    })();
    return () => { on = false; };
  }, [n, enrollmentId, uiLang]);
  return { ...st, reload: () => { setSt((s) => ({ ...s, state: 'loading' })); setN((x) => x + 1); } };
}

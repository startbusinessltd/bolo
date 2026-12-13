// Adaptive Learning (journey) client: every program, learner, assessment, enrollment, day, catch-up, milestone, report, switch, pause and
// intelligence route of docs/features/adaptive-learning-CONTRACT.md sections 8.1 to 8.3. Types follow the contract; the server is the source
// of truth (nothing about a learner's progress is kept on the phone). Own request helper: same timeout, auth header, 401 and age handling as
// src/lib/api.ts (that file is not touched).
import { create } from 'zustand';
import { ApiError, timedFetch } from '@/lib/api';
import { authHeaders, sessionExpired } from '@/lib/config';
import { AGE_BLOCKS, applyAgeBlock } from '@/lib/age';

// ------------------------------------------------------------------ shared types
export type ProgramCode = 'p20' | 'p30' | 'p45';
export type Goal = 'daily' | 'travel' | 'work' | 'study' | 'confidence';
export type LearnerType = 'student' | 'jobseeker' | 'professional' | 'daily' | '';
export type Tier = 'support' | 'core' | 'stretch';
export type Skill = 'speaking' | 'listening' | 'vocabulary' | 'grammar' | 'pronunciation' | 'communication';
export type Skills = Record<Skill, number | null>;
export const GOALS: Goal[] = ['daily', 'travel', 'work', 'study', 'confidence'];
export const PROGRAM_CODES: ProgramCode[] = ['p20', 'p30', 'p45'];
export const SKILLS: Skill[] = ['speaking', 'listening', 'vocabulary', 'grammar', 'pronunciation', 'communication'];

/** 8.1 GET /api/features (no sign-in). `reason`: OFF_BY_SWITCH, MYSQL_NOT_CONFIGURED, AGE_GATE_REQUIRED, MIGRATIONS_PENDING or OK. */
export interface FeatureState { on: boolean; reason: string }
export interface Features {
  programs: FeatureState; learner: FeatureState; vision: FeatureState & { provider: 'pending' | 'ready' }; exchange: FeatureState;
}

export interface Program {
  code: ProgramCode; label: string; badge: 'INTENSIVE' | 'RECOMMENDED' | 'COMPLETE' | string; durationDays: number;
  dailyMinutes: { min: number; target: number; max: number }; goalText: string;
  phases: { key: string; label: string; days: [number, number] }[]; milestoneDays: number[]; milestones?: { key: string; day: number; kind: string }[];
  gating: 'soft' | 'hard'; releaseId: number;
}
export interface ProgramsAnswer { lang: string; programs: Program[] }

export interface RecommendRequest { lang: string; goal: Goal; learnerType?: LearnerType; minutesPerDay: number; deadlineOn?: string; assessmentId?: number }
export interface Recommendation {
  programCode: ProgramCode; ruleId: string; reasonKey: string; alternatives: { programCode: ProgramCode; reasonKey: string }[];
  explain?: string[]; noStartingPoint: boolean; placementPreview?: { creditedUnits: string[] };
}

export interface LearnerProfile {
  explainLang: string; targetLang: string; goal: Goal; learnerType: LearnerType; minutesPerDay: number | null; deadlineOn: string | null;
  selfLevel: string | null; aiLevel: string | null; aiLevelAt: string | null; skills: Skills;
  prefs: { cameraOk: boolean; micOk: boolean; retentionDays: number; tutorSpeed: 'slow' | 'normal'; hints: 'off' | 'private' | 'end' }; version: number;
}
export interface ProfileAnswer { profile: LearnerProfile; activeEnrollmentId: number | null; history: { at: string; source: string; overall: number | null }[] }
export type ProfileChange = Partial<Pick<LearnerProfile, 'explainLang' | 'targetLang' | 'goal' | 'learnerType' | 'minutesPerDay' | 'deadlineOn' | 'selfLevel'>> & { prefs?: Partial<LearnerProfile['prefs']> };

// ---- assessments
export type AssessKind = 'initial' | 'mini' | 'checkpoint' | 'listening' | 'stage' | 'final' | 'retest';
export type ItemKind = 'listen_mcq' | 'vocab_mcq' | 'grammar_gap' | 'read_aloud' | 'speak_open' | 'speak_scene';
/** One served item (answers never leave the server). Items come one at a time; `answer` returns the next one. */
export interface AssessItem {
  code: string; kind: ItemKind; skill: string; slot?: number; total?: number; speed: 'slow' | 'normal' | string; answered?: boolean;
  prompt?: string | null; options?: string[]; script?: { speaker: string; text: string }[]; target?: string; minWords?: number | null;
}
export interface AssessStart { assessmentId: number; kind: AssessKind; items: AssessItem[]; total?: number; limits: { maxMinutes: number | null }; resumed?: boolean }
export interface AnswerBody { code: string; choice?: number; order?: number[]; pron?: { score: number; measured: boolean }; speech?: { words: number; speechMs: number; pauses: number; durationMs: number; text: string }; ms: number }
export interface AnswerResult { ok: boolean; graded?: boolean; next?: AssessItem | null; remaining?: number; duplicate?: boolean }
export interface AssessSubmit {
  assessmentId: number; kind?: AssessKind; status: 'scored' | 'partial'; scores: Partial<Record<Skill | 'overall', number | null>>; band: string | null; overall: number | null;
  passed?: boolean | null; estimated?: boolean; targets?: Record<string, number> | null; retryable?: boolean;
  next: { kind: 'recommend' | 'gate' | 'report' | 'day'; [k: string]: unknown };
  gate?: { key?: string; status: string; attempts: number; type?: string }; revisionPlan?: unknown; retestDueBy?: string; retestAvailableFrom?: string; helpOffer?: string; unlocked?: boolean;
  /** Final check only: the path is over. Mini check only: the units that need revision, and whether its day row is done. */
  finalResult?: 'target_reached' | 'not_yet'; enrollmentStatus?: string; weakUnits?: string[]; dayDone?: boolean;
}

// ---- enrollments
export interface EnrollRequest {
  lang: string; programCode: ProgramCode; goal: Goal; minutesPerDay: number; deadlineOn?: string; initialAssessmentId?: number;
  startOn?: 'today' | 'tomorrow'; recommendation: { ruleId: string; recommended: ProgramCode };
}
export interface EnrollResult { enrollmentId: number; programCode: ProgramCode; startedOn: string; plannedEnd: string; daysTotal: number; placement?: { creditedUnits: string[]; creditedSeqs: number[] }; firstSeq: number | null }
export interface Enrollment {
  id: number; programCode: ProgramCode; status: 'active' | 'paused' | 'completed' | 'stopped' | 'switched' | string; startedOn: string; plannedEnd: string;
  extensionDays: number; learningDaysDone: number; daysTotal: number; behind: number; todaySeq: number | null; version: number;
}
/** The newest finished path of the learner (M6: `GET /api/enrollments/current` only answers an active or paused path, this finds the finished one and its report). */
export interface LastCompleted { id: number; programCode: ProgramCode; completedAt: string | null; daysTotal: number; learningDaysDone: number; reportReady: boolean }
export type CurrentAnswer = { enrollment: Enrollment; catchupRequired: boolean; lastCompleted?: LastCompleted | null } | { enrollment: null; lastCompleted?: LastCompleted | null };
/** One row of `GET /api/enrollments?status=` (newest first, 50 at most). */
export interface EnrollmentListItem { id: number; programCode: ProgramCode; lang: string; status: string; startedOn: string; plannedEnd: string; completedAt: string | null; daysTotal: number; learningDaysDone: number; extensionDays: number; reportReady: boolean }
export type DayState = 'planned' | 'in_progress' | 'done' | 'credited' | 'missed' | 'absorbed' | 'merged' | string;
export interface RoadmapDay {
  seq: number; dayNo: number | null; kind: string; type: string; title: string | null; unit: string | null; unitTitle: string | null; state: DayState;
  plannedOn: string; tier: Tier | null; milestoneKey: string | null; credited: boolean; optional: { vision: { task: string; unit: string | null } | null; humanPartner: boolean };
}
export interface Gate { key: string; dayNo: number; type: 'soft' | 'hard'; status: string; attempts: number; best: unknown; retestDueBy: string | null }
export interface Roadmap {
  enrollment: Enrollment; phases: { key: string; label: string; days: number[] }[]; days: RoadmapDay[]; gates: Gate[]; skills: Skills; reportReady: boolean;
}
export type LockReason = 'STAGE_LOCKED' | 'CATCHUP_REQUIRED' | 'PAUSED' | 'FINAL_NOT_READY';
export interface DayCard {
  // the nine elements, the unit item list and the block list are resolved by the server in the learner's explain language; their exact keys are the server's
  [k: string]: unknown;
  plan?: DayPlan | null; why?: unknown; state?: DayState; locked?: null | { reason: LockReason; [k: string]: unknown };
}
export interface PlanBlock { key: string; plannedMin: number; tier: Tier; state: string; flags?: Record<string, unknown> }
export interface DayPlan { blocks?: PlanBlock[]; tier?: Tier; minutesToday?: number; [k: string]: unknown }
export interface Adjustment { ruleKey: string; msgKey: string; msgParams?: Record<string, string | number>; at?: string }
export interface DayStartResult {
  plan: DayPlan; blocks: PlanBlock[]; adjustments: Adjustment[]; dueRevision: { itemKey: string; type: string; text: string; meaning: string }[]; tier: Tier;
}
export interface DayWhy { program: { reasonKey: string }; adjustments: Adjustment[] }
export interface BlockContent { block: PlanBlock; content: { items?: unknown[]; scripts?: unknown[]; questions?: unknown[]; prompts?: unknown[]; roleplay?: unknown; exercises?: unknown[] } }
export interface BlockAnswerBody { exerciseId: string; choice?: number; order?: number[]; pron?: { score: number; measured: boolean }; replays?: number; transcriptOpened?: boolean; ms: number; clientRequestId: string }
export interface BlockAnswerResult { correct: boolean | null; explain?: string; answerShown?: boolean; v?: number }
export interface TutorTurnBody { clientRequestId: string; turn: { text: string; speech?: { words: number; speechMs: number; pauses: number; durationMs: number }; ms: number }; history: { role: 'user' | 'assistant'; text: string }[] }
export type TutorTurnResult =
  | { reply: string; correction: { wrong: string; right: string; tip?: string } | null; suggestions: string[]; blockDone: boolean; degraded?: false }
  | { degraded: true; fallback: { kind: 'authored_prompt'; promptId: string; text: string; frames?: string[] } };
export interface BlockCompleteBody {
  clientRequestId: string;
  metrics?: { speechTurns?: { words: number; speechMs: number; pauses: number; durationMs: number; restarts?: number }[]; listening?: { questionId: string; replays: number; transcriptOpened: boolean }[]; review?: { itemKey: string; grade: number; card: unknown }[]; actualSec?: number };
  rubricTexts?: { promptId: string; text: string }[];
}
export interface BlockCompleteResult { block: { state: string; scoreState: string; metrics: unknown }; observations: unknown; retryRubric?: boolean; dayCompletable: boolean }
export interface DayCompleteResult {
  day: unknown; skills: Skills; deltas: Partial<Record<Skill, number>>; masteries: { unit: string; mastery: number; change: number }[]; nextSeq: number | null;
  milestoneDue: null | { key: string }; homework?: unknown; tomorrow?: { title: string; objective: string }; adjustmentsPreview?: { msgKey: string; msgParams?: Record<string, string | number> }[];
}
export interface RevisionItem { itemKey: string; type: string; unit: string; text: string; meaning: string; strength: number; dueMs: number }
/** One of the learner's weakest words (GET .../revision/weak): the stored item with its meaning, clue and example. */
export interface WeakWord { itemKey: string; type: string; unit: string; text: string; meaning: string | null; example: { text: string; meaning: string | null } | null; gloss?: string | null; strength: number; lapses: number }
export interface ReviewResult { itemKey: string; dueMs: number; strength: number; ladderStep: number }
/** The phone sends the grade only; the server computes the next card itself from the stored one (it rejects a card that is not exactly the next review: 400 BAD_CARD). */
export interface ReviewBody { itemKey: string; grade: number; card?: unknown; clientRequestId?: string }

// ---- milestones, catch-up, switching, pause, report
export type MilestoneStart = AssessStart & { gate?: { key?: string; status: string; attempts: number; type?: string }; milestone?: { key: string; kind: string; day: number } };
/** A change in a catch-up choice: `kind` is set for an added row (welcome_back, mini_assessment), `to` is a date or 'merged' / 'absorbed'. */
export interface CatchupChange { seq: number; from: string | null; to: string; kind?: string }
/** `endDate` is null for PAUSE and SWITCH; `note` is a phrase-book key (learning.catchup.note*); B also carries mode, compressed, shortBy; SWITCH lists the longer paths. */
export interface CatchupOption {
  id: 'A' | 'B' | 'PAUSE' | 'SWITCH'; endDate: string | null; changes: CatchupChange[]; note: string;
  extensionDays?: number; mode?: string; compressed?: number; shortBy?: number; programs?: ProgramCode[];
}
export interface CatchupPreview { behind: number; level: 0 | 1 | 2 | 3 | 4; welcomeBack: { rowSeq: number | null; created: boolean } | null; miniAssessmentRequired: boolean; options: CatchupOption[]; previewHash: string }
/** A, B: { ok, plannedEnd, changes }. PAUSE: also status 'paused'. SWITCH: { ok, next: 'switch', plannedEnd: null } (the learner goes on to the switch preview). */
export interface CatchupResult { ok: boolean; plannedEnd: string | null; changes: CatchupChange[]; status?: string; next?: 'switch' }
export interface SwitchPreview { credited: { unit: string; mastery: number }[]; days: unknown[]; startSeq: number | null; newEndDate: string; notes: string[]; losing?: unknown[]; previewHash: string }
export interface ReportPayload {
  version: number;
  enrollment: { program: ProgramCode; startedOn: string; completedOn: string | null; daysDone: number; extensionDays: number; minutesTotal: number };
  result: 'target_reached' | 'not_yet' | null;
  initial: { skills: Partial<Skills>; overall: number | null; band: string | null } | null;
  final: { skills: Partial<Skills>; overall: number | null; band: string | null } | null;
  change: Partial<Record<Skill, number>> | null;
  checkpoints: { key: string; day: number; attempts: number; best: unknown; status: string }[];
  topics: { strong: { unit: string; mastery: number }[]; weak: { unit: string; mastery: number }[] };
  patterns: { key: string; total: number; trend: string }[];
  streak: { daysDone: number; longest: number };
  nextSteps: { kind: 'revise_unit' | 'start_path' | 'try_exchange' | 'try_vision'; unit?: string; program?: ProgramCode; reasonKey: string }[];
  summary: { state: 'ai' | 'unavailable'; text?: string };
  disclaimer: string;
}
/** `GET .../report?period=w1..w9`: the summary of one week, built from stored rows when that week's review day is done. */
export interface WeeklyReport {
  version: number; kind: 'weekly'; period: string; enrollment: { program: ProgramCode; fromDay: number; toDay: number; daysDone: number };
  skills: Partial<Skills> | null; change: Partial<Record<Skill, number | null>> | null; weakUnits: { unit: string; mastery: number }[]; revisionDue: number; disclaimer: string;
}
export type ReportAnswer = ReportPayload | { status: 'pending' };

// ---- intelligence (8.3)
export interface LearnerSummary {
  profile: LearnerProfile; skills: Skills; band: string | null; topMastery: { unit: string; mastery: number }[]; weakest: { unit: string; mastery: number }[];
  patterns: { key: string; total: number; lastSeenAt: string; samples: string[] }[]; revisionDue: number;
  recommendations: { id: number; kind: string; reasonCode: string; params?: Record<string, string | number> }[]; modules: { program: boolean; vision: boolean; exchange: boolean };
}

// ------------------------------------------------------------------ request helper
/** Calls that run a model or build a report get more time (same idea as SLOW in api.ts). */
const LONG = 45000;
async function call<T>(method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown, ms = 15000): Promise<T> {
  const auth = authHeaders();
  const init: RequestInit = method === 'GET' ? { headers: auth } : { method, headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body ?? {}) };
  const r = await timedFetch(url, init, ms);
  // a 401 for the session that is still current = it expired; a late one for an old session is ignored (same rule as api.ts)
  if (r.status === 401 && auth.Authorization && auth.Authorization === authHeaders().Authorization) sessionExpired();
  const data = (await r.json().catch(() => undefined)) as (Record<string, unknown> & { error?: string }) | undefined;
  if (r.status === 403 && data?.error && (AGE_BLOCKS as readonly string[]).includes(data.error) && auth.Authorization && auth.Authorization === authHeaders().Authorization) applyAgeBlock(data.error);
  if (!r.ok) throw new LearningError(url, r.status, data ?? null);
  if (data === undefined) throw new LearningError(url, r.status, { error: 'BAD_ANSWER' });
  return data as T;
}

/** An ApiError that also carries the server's extra fields (for example `assessmentId` on ASSESSMENT_OPEN, `enrollmentId` on ACTIVE_EXISTS). */
export class LearningError extends ApiError {
  extra: Record<string, unknown>;
  constructor(url: string, status: number, body: (Record<string, unknown> & { error?: string; retryIn?: number }) | null) { super(url, status, body); this.extra = body ?? {}; }
}

/** A fresh id for the idempotent routes (clientRequestId: 8 to 40 letters, digits, - and _). */
export const newRequestId = (): string => {
  try { const c = (globalThis as { crypto?: Crypto }).crypto; if (c?.randomUUID) return c.randomUUID(); } catch { /* fall through */ }
  return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
};

const e = encodeURIComponent;
const base = (id: number) => `/api/enrollments/${id}`;

/** Every route of the journey. Names follow the contract paths. */
export const learningApi = {
  features: () => call<Features>('GET', '/api/features', undefined, 10000),
  programs: (lang?: string) => call<ProgramsAnswer>('GET', `/api/programs${lang ? `?lang=${e(lang)}` : ''}`),
  recommend: (b: RecommendRequest) => call<Recommendation>('POST', '/api/programs/recommend', b),
  profile: () => call<ProfileAnswer>('GET', '/api/learner/profile'),
  saveProfile: (version: number, change: ProfileChange) => call<{ profile: LearnerProfile }>('PUT', '/api/learner/profile', { ...change, version }),

  startAssessment: (lang: string, kind: AssessKind = 'initial') => call<AssessStart>('POST', '/api/assessments', { lang, kind }),
  answerAssessment: (id: number, b: AnswerBody) => call<AnswerResult>('POST', `/api/assessments/${id}/answer`, b, 30000),
  submitAssessment: (id: number, clientRequestId: string = newRequestId()) => call<AssessSubmit>('POST', `/api/assessments/${id}/submit`, { clientRequestId }, LONG),
  skipAssessment: (id: number) => call<{ status: 'skipped'; noStartingPoint?: boolean }>('POST', `/api/assessments/${id}/skip`, {}),

  enroll: (b: EnrollRequest) => call<EnrollResult>('POST', '/api/enrollments', b),
  current: (lang?: string) => call<CurrentAnswer>('GET', `/api/enrollments/current${lang ? `?lang=${e(lang)}` : ''}`),
  roadmap: (id: number) => call<Roadmap>('GET', `${base(id)}/roadmap`),
  day: (id: number, seq: number) => call<DayCard>('GET', `${base(id)}/days/${seq}`),
  startDay: (id: number, seq: number, b: { minutesToday: number; tier?: Tier; replay?: boolean }) => call<DayStartResult>('POST', `${base(id)}/days/${seq}/start`, b, LONG),
  why: (id: number, seq: number) => call<DayWhy>('GET', `${base(id)}/days/${seq}/why`),
  setTier: (id: number, seq: number, tier: Tier) => call<DayStartResult>('POST', `${base(id)}/days/${seq}/tier`, { tier }),
  startBlock: (id: number, seq: number, key: string, clientRequestId: string = newRequestId()) => call<BlockContent>('POST', `${base(id)}/days/${seq}/blocks/${e(key)}/start`, { clientRequestId }),
  answerBlock: (id: number, seq: number, key: string, b: BlockAnswerBody) => call<BlockAnswerResult>('POST', `${base(id)}/days/${seq}/blocks/${e(key)}/answer`, b, 30000),
  tutorTurn: (id: number, seq: number, key: string, b: TutorTurnBody) => call<TutorTurnResult>('POST', `${base(id)}/days/${seq}/blocks/${e(key)}/tutor/turn`, b, LONG),
  completeBlock: (id: number, seq: number, key: string, b: BlockCompleteBody) => call<BlockCompleteResult>('POST', `${base(id)}/days/${seq}/blocks/${e(key)}/complete`, b, LONG),
  completeDay: (id: number, seq: number, actualSec: number, clientRequestId: string = newRequestId()) => call<DayCompleteResult>('POST', `${base(id)}/days/${seq}/complete`, { clientRequestId, actualSec }, LONG),
  uncredit: (id: number, seq: number) => call<{ ok: boolean; seq: number; state: 'planned' }>('POST', `${base(id)}/days/${seq}/uncredit`, {}),
  revisionDue: (id: number, limit = 20) => call<{ items: RevisionItem[]; count: number }>('GET', `${base(id)}/revision/due?limit=${limit}`),
  weakWords: (id: number, limit = 10) => call<{ items: WeakWord[] }>('GET', `${base(id)}/revision/weak?limit=${limit}`),
  review: (id: number, b: ReviewBody) => call<ReviewResult>('POST', `${base(id)}/revision/review`, b, 30000),

  startMilestone: (id: number, key: string) => call<MilestoneStart>('POST', `${base(id)}/milestones/${e(key)}/start`, {}, LONG),
  submitMilestone: (id: number, key: string, assessmentId: number, clientRequestId: string = newRequestId()) => call<AssessSubmit>('POST', `${base(id)}/milestones/${e(key)}/submit`, { assessmentId, clientRequestId }, LONG),
  catchup: (id: number) => call<CatchupPreview>('GET', `${base(id)}/catchup`),
  chooseCatchup: (id: number, option: CatchupOption['id'], previewHash: string) => call<CatchupResult>('POST', `${base(id)}/catchup`, { option, previewHash }),
  pause: (id: number) => call<{ status: string; plannedEnd: string }>('POST', `${base(id)}/pause`, {}),
  resume: (id: number) => call<{ status: string; plannedEnd: string; pausedDays?: number; welcomeBack?: boolean }>('POST', `${base(id)}/resume`, {}),
  switchPreview: (id: number, toProgram: ProgramCode) => call<SwitchPreview>('POST', `${base(id)}/switch/preview`, { toProgram }),
  switchConfirm: (id: number, toProgram: ProgramCode, previewHash: string) => call<{ newEnrollmentId: number; switchId: number }>('POST', `${base(id)}/switch/confirm`, { toProgram, previewHash }),
  report: (id: number) => call<ReportAnswer>('GET', `${base(id)}/report`, undefined, LONG),
  weeklyReport: (id: number, period: string) => call<WeeklyReport>('GET', `${base(id)}/report?period=${e(period)}`, undefined, LONG),
  enrollments: (status: 'active' | 'paused' | 'completed' | 'switched' | 'stopped' | 'all' = 'all', lang?: string) => call<{ enrollments: EnrollmentListItem[] }>('GET', `/api/enrollments?status=${e(status)}${lang ? `&lang=${e(lang)}` : ''}`),
  refreshReport: (id: number) => call<ReportAnswer>('POST', `${base(id)}/report/refresh`, {}, LONG),
  stop: (id: number, reason?: string) => call<{ status: string }>('POST', `${base(id)}/stop`, reason ? { reason } : {}),

  learnerSummary: () => call<LearnerSummary>('GET', '/api/learner/summary'),
  dismissPattern: (key: string) => call<{ ok: boolean }>('POST', `/api/learner/patterns/${e(key)}/dismiss`, {}),
  actOnRecommendation: (id: number, action: 'accept' | 'dismiss') => call<{ ok: boolean; route?: string }>('POST', `/api/learner/recommendations/${id}/act`, { action }),
};

// ------------------------------------------------------------------ what went wrong, in the words a screen needs
export type Problem = 'offline' | 'unreachable' | 'adults' | 'off' | 'notready' | 'rate' | 'budget' | 'db' | 'conflict' | 'notfound' | 'other';
/** Maps a failed call to one of the screen problems (each has a phrase-book line `learning.err.<problem>`). */
export function problemOf(err: unknown): Problem {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
  if (!(err instanceof ApiError)) return 'other';
  if (err.status === 0) return 'unreachable';
  if (err.status === 403 && err.code === 'ADULTS_ONLY') return 'adults';
  if (err.status === 404) return 'notfound';         // a switched-off feature and a missing row answer alike; the screens check /api/features for "off"
  if (err.status === 422 && (err.code === 'CONTENT_NOT_READY' || err.code === 'NO_PROGRAM')) return 'notready';
  if (err.status === 429) return err.code === 'BUDGET' ? 'budget' : 'rate';
  if (err.status === 503) return 'db';
  if (err.status === 409) return 'conflict';
  return 'other';
}
export const codeOf = (err: unknown): string => (err instanceof ApiError ? err.code : '');

// ------------------------------------------------------------------ which parts the server has switched on (GET /api/features)
interface FlagState { known: boolean; features: Features | null; at: number; load: (force?: boolean) => Promise<Features | null> }
const OFF: FeatureState = { on: false, reason: 'OFF_BY_SWITCH' };
/** Unknown until the first answer; an older server (404) or no answer at all = off, so the card stays hidden. */
export const useLearningFlags = create<FlagState>((set, get) => ({
  known: false, features: null, at: 0,
  load: async (force = false) => {
    if (!force && get().known && Date.now() - get().at < 5 * 60000) return get().features;
    try {
      const f = await learningApi.features();
      const features: Features = { programs: f?.programs ?? OFF, learner: f?.learner ?? OFF, vision: { ...(f?.vision ?? OFF), provider: f?.vision?.provider === 'ready' ? 'ready' : 'pending' }, exchange: f?.exchange ?? OFF };
      set({ known: true, features, at: Date.now() });
      return features;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) { set({ known: true, features: { programs: OFF, learner: OFF, vision: { ...OFF, provider: 'pending' }, exchange: OFF }, at: Date.now() }); return get().features; }
      return get().features;                       // no answer: keep what we knew (or nothing)
    }
  },
}));
/** True only when the server said programs are on. */
export const programsOn = (s: FlagState) => s.features?.programs.on === true;

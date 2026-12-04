import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { PLAY_BUILD, setAuthToken } from './config';
import { EXPLAIN_LANGS, type LangCode } from './data';
import type { ProgressEvent } from './api';
import { LESSON_ID_RE, UNIT_ID_RE, ITEM_ID_RE, MISSES_CAP, type CourseProgress, type LessonDone } from './course/types';
import { cleanCourse, emptyCourse, LESSON_SECS_MAX } from './course/progress';

export interface Correction { wrong: string; right: string; note: string; /** a more natural alternative */ better?: string; /** pronunciation tip */ say?: string; }
export type CorrectionMode = 'immediate' | 'after' | 'important' | 'summary';
export type Gender = 'male' | 'female' | 'other' | 'na' | '';
export type Medal = 'bronze' | 'silver' | 'gold' | 'platinum';
/** Age group the server worked out (FEAT-007). '' = not known yet; 'under13' = refused (the account is being erased). */
export type AgeBand = '' | 'under13' | '13-17' | '18+';
const AGE_BANDS: AgeBand[] = ['', 'under13', '13-17', '18+'];
export interface Privacy { showLevel: boolean; allowCalls: boolean; onLeaderboard: boolean; }
/** Server-side progress (source of truth for XP, streak, badges, medals). */
export interface Progress {
  xp: number; level: number; into: number; need: number; streak: number; todayXp: number;
  badges: { id: string; at: number }[]; medals: Record<Medal, number>;
  stats: { speakSeconds: number; sessions: number; words: number; quizzes: number; quizCorrect: number; quizTotal: number; calls: number; callSeconds: number; bySkill: Record<string, { correct: number; total: number }> };
  week: number[]; weekly: { id: string; title: string; goal: number; done: number }[];
  /** streak freezes ready (0-2; FEAT-005 v2, server progress.js) */
  freezes?: number;
  /** the newest day ('YYYY-MM-DD', India time) a freeze saved the streak, '' = never */
  freezeSaved?: string;
}
/** A progress event the server has not confirmed yet (lib/owed.ts sends and removes them; any `kind`). */
export interface OutboxItem { ev: ProgressEvent; /** account it belongs to */ uid: string; at: number; /** times it was sent */ tries: number; /** times the server answered that it does not know this call yet */ unknown?: number; }
export interface Turn { role: 'user' | 'assistant'; content: string; correction?: Correction | null; }
export interface VocabCard { id: string; word: string; meaning: string; example: string; lang: LangCode; box: number; due: number; added: number; }
export interface HeatWord { w: string; s: 0 | 1 | 2; }
export interface Session {
  id: string; date: number; seconds: number; companionId: string; topic: string;
  kind: 'chat' | 'scenario' | 'story' | 'game' | 'assessment';
  transcript: Turn[];
  /** present only when the talk was really analysed (never fallback numbers) */
  /** `pronunciation` only when it was measured from what the speech service heard (FEAT-022); older sessions may have a model guess */
  scores?: { fluency: number; grammar: number; pronunciation?: number };
  fixes?: Correction[]; words?: { word: string; meaning: string; example?: string }[];
  heat?: HeatWord[]; summary?: string; wpm?: number; xp: number;
  /** FEAT-022: true = `scores.pronunciation` and `heat` were measured from what the speech service heard. Older sessions (a model's guess) are not shown as measured. */
  measured?: boolean;
  /** XP the server really gave for this talk. Absent until the server has answered (then `xp` above is only this phone's estimate). */
  credited?: number;
  /** the server said today's XP limit held back some or all of this talk's XP (`capped` in its answer) */
  xpCapped?: boolean;
}
export interface Dna {
  level: string; rangeLow: string; rangeHigh: string; confidence: number;
  skills: { speaking: number; listening: number; grammar: number; vocabulary: number; pronunciation: number };
  strength: string; focus: string; milestone: string; weeks: number;
}
export interface Slot { id: 'morning' | 'lunch' | 'night'; on: boolean; time: string; }
export interface Settings {
  correctionStyle: 'gentle' | 'balanced' | 'strict';
  /** when the tutor brings up a mistake */
  correctionMode: CorrectionMode;
  speed: number;            // 0.6 – 1.2
  subtitles: boolean; emotionAdaptive: boolean; haptics: boolean; smartReminders: boolean;
  /** FEAT-005 v2: the 20:00 "streak at risk" reminder */
  streakReminder: boolean;
  /** FEAT-005 v2: reminder time "HH:MM" chosen in Profile; '' = learned from when the learner usually practises (default 19:00) */
  remindTime: string;
  theme: 'dark' | 'light' | 'auto';
}

interface State {
  onboarded: boolean; guest: boolean;
  name: string; phone: string;
  /** session token from OTP sign-in ('' = signed out) */
  token: string;
  /** community identity: the only things other users ever see */
  uid: string; username: string; avatar: string;
  gender: Gender; adult: boolean; interests: string[]; privacy: Privacy;
  /** identity choices were made while the server could not be reached and are not saved there yet (they must survive the next sync) */
  pendingIdentity: boolean;
  /** the server asks for a new username (the saved one contains the real name); calls stay locked until then */
  needsUsername: boolean;
  /** chosen tutor voice id ('' = each companion's own voice) */
  tutorVoice: string;
  /**
   * Age gate (FEAT-007). Filled only from the server (`/api/me` `age`, the age and consent routes, or a 403 that names
   * an age code); kept on this phone only (never in the cloud document) and cleared at sign-out.
   * `ageGate` false (the default, and whenever the server sends no `age`) = the app behaves exactly as before.
   */
  ageGate: boolean;
  /** the band the server worked out ('' = unknown) */
  ageBand: AgeBand;
  /** the server still needs the birth month and year: the app shows /age */
  ageNeeded: boolean;
  /** a 13-17 account without a parent's consent yet: the app shows /consent */
  consentNeeded: boolean;
  /** last progress received from the server (null until first sync) */
  progress: Progress | null; xpImported: boolean;
  /** while the one-time import is pending: on-device XP the server has already counted through outbox events (sync.ts leaves it out of the import) */
  xpCredited: number;
  /** the setup step a signed-in learner reached ('' = none yet): the app reopens there instead of at step 1 */
  onboardAt: string;
  /** progress events waiting for the server's answer: written before they are sent, removed only when it confirms (lib/owed.ts) */
  outbox: OutboxItem[];
  learnLang: LangCode; explainLang: LangCode;
  goals: string[]; intensity: 5 | 10 | 20;
  micGranted: boolean;
  dna: Dna | null;
  companionId: string;
  slots: Slot[]; dailyGoal: number;
  settings: Settings;
  plan: 'free' | 'pro' | 'family';
  xp: number; streak: number; lastActiveDay: string; minutesToday: number; todayKey: string;
  sessions: Session[]; vocab: VocabCard[]; memory: string[];
  mastered: string[];                 // mastered skill names
  storyProgress: number;              // index of next episode
  pendingCelebration: null | { kind: 'streak' | 'level' | 'mission' | 'game' | 'lesson'; title: string; sub: string; xp: number; /** a course lesson's stars (0-3), kind 'lesson' only */ stars?: number };
  /** FEAT-021 course progress (synced in the cloud document; cleaned by course/progress.ts cleanCourse and the server's cleanCourse) */
  course: CourseProgress;
  /** FEAT-005 v2: start times (ms) of recent practice, newest first, at most 40, on this phone only: the reminder time is learned from them */
  practiceTimes: number[];
  // actions
  set: (p: Partial<State>) => void;
  setSettings: (p: Partial<Settings>) => void;
  toggleGoal: (id: string) => void;
  addSession: (s: Session) => void;
  /**
   * The learner practised for `seconds`: streak, minutes today, last active day and the streak-milestone celebration
   * (the same rules addSession has always used). Course lessons call this instead of addSession, so they do not fill `sessions`.
   */
  markActive: (seconds: number) => void;
  /** A course lesson was finished: keeps the best stars, `perfect` if ever perfect, and the newest time and length. Unknown ids are ignored. Does NOT touch the streak (call markActive too). */
  completeLesson: (lessonId: string, r: { stars: number; perfect: boolean; secs: number }) => void;
  /** An item was missed in a lesson (kept once per lesson+item, newest first, at most 40). */
  noteMiss: (lessonId: string, itemId: string) => void;
  /** A missed item was got right later ("Fix my mistakes"): it is removed. */
  clearMiss: (lessonId: string, itemId: string) => void;
  /** The unit talk with Kai was finished. */
  markUnitTalk: (unitId: string) => void;
  /** The learner chose "I'm completely new". */
  chooseBeginner: () => void;
  updateSession: (id: string, p: Partial<Session>) => void;
  addVocab: (items: { word: string; meaning: string; example?: string }[]) => void;
  reviewVocab: (id: string, ok: boolean) => void;
  addMemory: (m: string) => void; removeMemory: (i: number) => void;
  addXp: (n: number) => void;
  celebrate: (c: State['pendingCelebration']) => void;
  /** Forget the person on this device. `keepDevice` keeps what belongs to the phone, not the person (theme, haptics, microphone permission). */
  reset: (keepDevice?: boolean) => void;
}

const dayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const DAY = 86400000;
const BOX_DAYS = [0, 1, 3, 7, 16, 35];

/**
 * The explain language (and so the app language) for a brand-new install: the phone's own language when the app can
 * explain in it (hi, hi-IN -> hi; ta-IN -> ta ...), otherwise English. Only a default: a saved value on this phone, a
 * restored cloud copy or the learner's own tap always win over it.
 */
export function phoneLang(): LangCode {
  try {
    const nav = typeof navigator === 'undefined' ? null : navigator;
    const tags = nav ? (nav.languages && nav.languages.length ? Array.from(nav.languages) : [nav.language]) : [];
    for (const tag of tags) {
      const base = String(tag || '').toLowerCase().split(/[-_]/)[0] as LangCode;
      if (EXPLAIN_LANGS.includes(base)) return base;
    }
  } catch { /* no navigator: English */ }
  return 'en';
}

const initial = {
  onboarded: false, guest: true, name: '', phone: '', token: '',
  uid: '', username: '', avatar: 'a1', gender: '' as Gender, adult: false, interests: [] as string[],
  privacy: { showLevel: true, allowCalls: true, onLeaderboard: false } as Privacy, pendingIdentity: false, needsUsername: false,
  tutorVoice: '', ageGate: false, ageBand: '' as AgeBand, ageNeeded: false, consentNeeded: false, progress: null as Progress | null, xpImported: false, xpCredited: 0, onboardAt: '', outbox: [] as OutboxItem[],
  learnLang: 'en' as LangCode, explainLang: phoneLang(),
  goals: [] as string[], intensity: 10 as 5 | 10 | 20, micGranted: false, dna: null as Dna | null,
  companionId: 'kai',
  slots: [{ id: 'morning', on: true, time: '08:00' }, { id: 'lunch', on: true, time: '13:00' }, { id: 'night', on: false, time: '21:30' }] as Slot[],
  dailyGoal: 10,
  settings: { correctionStyle: 'balanced', correctionMode: 'after', speed: 1, subtitles: true, emotionAdaptive: true, haptics: true, smartReminders: true, streakReminder: true, remindTime: '', theme: 'light' } as Settings,
  plan: (PLAY_BUILD ? 'pro' : 'free') as 'free' | 'pro' | 'family',
  xp: 0, streak: 0, lastActiveDay: '', minutesToday: 0, todayKey: dayKey(),
  sessions: [] as Session[], vocab: [] as VocabCard[], memory: [] as string[], mastered: [] as string[],
  storyProgress: 0, pendingCelebration: null as State['pendingCelebration'],
  course: emptyCourse(),
  practiceTimes: [] as number[],
};

/** Add one practice start time (newest first, at most 40, nothing older than 30 days). */
export function notePractice(list: number[], seconds: number, now = Date.now()): number[] {
  const start = now - Math.max(0, Math.min(seconds, 3 * 3600)) * 1000;
  return [start, ...(Array.isArray(list) ? list : [])].filter((t) => typeof t === 'number' && Number.isFinite(t) && now - t <= 30 * DAY && t <= now).slice(0, 40);
}

/**
 * The store change for "the learner practised `seconds` at time `now`": streak (+1 the day after the last active day,
 * back to 1 after a gap, unchanged on the same day), minutes today, and the streak-milestone celebration.
 * Shared by addSession and markActive, so both follow exactly the same rules.
 */
export function activityPatch(s: Pick<State, 'streak' | 'lastActiveDay' | 'minutesToday' | 'todayKey' | 'pendingCelebration'>, seconds: number, now = Date.now()): Pick<State, 'streak' | 'lastActiveDay' | 'minutesToday' | 'todayKey' | 'pendingCelebration'> {
  const today = dayKey(new Date(now));
  const yesterday = dayKey(new Date(now - DAY));
  let streak = s.streak;
  if (s.lastActiveDay !== today) streak = s.lastActiveDay === yesterday ? s.streak + 1 : 1;
  const minutesToday = (s.todayKey === today ? s.minutesToday : 0) + seconds / 60;
  const milestone = streak !== s.streak && [3, 7, 14, 30, 50, 100].includes(streak);
  return {
    streak, lastActiveDay: today, minutesToday, todayKey: today,
    pendingCelebration: milestone ? { kind: 'streak', title: `${streak}-day streak!`, sub: 'You showed up again. That is how fluency happens.', xp: streak * 10 } : s.pendingCelebration,
  };
}

/** A saved store is only trusted field by field: a value of the wrong kind (an old build, a damaged file) is dropped so the default is used. */
function sane(p: Partial<State>): Partial<State> {
  const out = { ...p } as Record<string, unknown>; const d = initial as Record<string, unknown>;
  for (const k of Object.keys(out)) {
    if (!(k in d)) continue;
    const v = out[k], def = d[k];
    const ok = Array.isArray(def) ? Array.isArray(v) : def === null ? v === null || (typeof v === 'object' && !Array.isArray(v)) : typeof def === 'number' ? typeof v === 'number' && Number.isFinite(v) : typeof v === typeof def && v !== null;
    if (!ok) delete out[k];
  }
  if ('ageBand' in out && !AGE_BANDS.includes(out.ageBand as AgeBand)) delete out.ageBand;
  const dna = out.dna as Dna | null | undefined;
  if (dna && (typeof dna.level !== 'string' || !dna.skills || typeof dna.skills !== 'object')) out.dna = null;
  const pr = out.progress as Progress | null | undefined;
  if (pr && (typeof pr.xp !== 'number' || !pr.stats || !pr.medals || !Array.isArray(pr.badges) || !Array.isArray(pr.week) || !Array.isArray(pr.weekly))) out.progress = null;
  else if (pr) out.progress = soundProgress(pr);               // a kept copy is read with every number and list made sound
  if (Array.isArray(out.sessions)) out.sessions = (out.sessions as Session[]).filter((x) => x && typeof x.id === 'string' && Array.isArray(x.transcript));
  if (Array.isArray(out.vocab)) out.vocab = (out.vocab as VocabCard[]).filter((x) => x && typeof x.word === 'string');
  if ('course' in out) out.course = cleanCourse(out.course);
  return out as Partial<State>;
}

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      ...initial,
      set: (p) => { if (typeof p.token === 'string') setAuthToken(p.token); set(p); },
      setSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p } })),
      toggleGoal: (id) => set((s) => ({ goals: s.goals.includes(id) ? s.goals.filter((g) => g !== id) : [...s.goals, id] })),
      addSession: (sess) => {
        const s = get();
        set({ sessions: [sess, ...s.sessions].slice(0, 60), xp: s.xp + sess.xp, ...activityPatch(s, sess.seconds), practiceTimes: notePractice(s.practiceTimes, sess.seconds) });
      },
      markActive: (seconds) => {
        const secs = typeof seconds === 'number' && Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
        set({ ...activityPatch(get(), secs), practiceTimes: notePractice(get().practiceTimes, secs) });
      },
      completeLesson: (lessonId, r) => {
        if (typeof lessonId !== 'string' || !LESSON_ID_RE.test(lessonId)) return;
        const n = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);
        const c = get().course, old = c.done[lessonId];
        const stars = Math.floor(n(r?.stars, 0, 3)) as LessonDone['stars'];
        const done: LessonDone = { stars: old ? (Math.max(old.stars, stars) as LessonDone['stars']) : stars, perfect: !!old?.perfect || r?.perfect === true, at: Date.now(), secs: Math.round(n(r?.secs, 0, LESSON_SECS_MAX)) };
        set({ course: { ...c, done: { ...c.done, [lessonId]: done } } });
      },
      noteMiss: (lessonId, itemId) => {
        if (typeof lessonId !== 'string' || !LESSON_ID_RE.test(lessonId) || typeof itemId !== 'string' || itemId.length > 40 || !ITEM_ID_RE.test(itemId)) return;
        const c = get().course;
        const misses = [{ l: lessonId, i: itemId, at: Date.now() }, ...c.misses.filter((m) => !(m.l === lessonId && m.i === itemId))].slice(0, MISSES_CAP);
        set({ course: { ...c, misses } });
      },
      clearMiss: (lessonId, itemId) => {
        const c = get().course;
        if (!c.misses.some((m) => m.l === lessonId && m.i === itemId)) return;
        set({ course: { ...c, misses: c.misses.filter((m) => !(m.l === lessonId && m.i === itemId)) } });
      },
      markUnitTalk: (unitId) => {
        if (typeof unitId !== 'string' || !UNIT_ID_RE.test(unitId)) return;
        const c = get().course;
        set({ course: { ...c, talks: { ...c.talks, [unitId]: Date.now() } } });
      },
      chooseBeginner: () => { const c = get().course; if (!c.chosen) set({ course: { ...c, chosen: true } }); },
      updateSession: (id, p) => set((s) => ({ sessions: s.sessions.map((x) => (x.id === id ? { ...x, ...p } : x)) })),
      addVocab: (items) => set((s) => {
        const have = new Set(s.vocab.map((v) => v.word.toLowerCase()));
        const fresh = items.filter((i) => i.word && !have.has(i.word.toLowerCase())).map((i, k) => ({ id: `${Date.now()}-${k}`, word: i.word, meaning: i.meaning || '', example: i.example || '', lang: s.learnLang, box: 0, due: Date.now(), added: Date.now() }));
        return { vocab: [...fresh, ...s.vocab].slice(0, 300) };
      }),
      reviewVocab: (id, ok) => set((s) => ({ vocab: s.vocab.map((v) => { if (v.id !== id) return v; const box = ok ? Math.min(5, v.box + 1) : 0; return { ...v, box, due: Date.now() + (ok ? BOX_DAYS[box] * DAY : 60000) }; }) })),
      addMemory: (m) => set((s) => (m && !s.memory.includes(m) ? { memory: [m, ...s.memory].slice(0, 30) } : {})),
      removeMemory: (i) => set((s) => ({ memory: s.memory.filter((_, k) => k !== i) })),
      addXp: (n) => set((s) => ({ xp: s.xp + n })),
      celebrate: (c) => set({ pendingCelebration: c }),
      reset: (keepDevice = false) => {
        const s = get();
        setAuthToken('');
        set({ ...initial, course: emptyCourse(), todayKey: dayKey(), ...(keepDevice ? { micGranted: s.micGranted, settings: { ...initial.settings, theme: s.settings.theme, haptics: s.settings.haptics } } : {}) });
      },
    }),
    { name: 'bolo-v1', merge: (saved, cur) => { const p = sane((saved || {}) as Partial<State>); return { ...cur, ...p, settings: { ...cur.settings, ...(p.settings || {}) }, privacy: { ...cur.privacy, ...(p.privacy || {}) }, ...(PLAY_BUILD ? { plan: 'pro' as const } : {}) }; } },
  ),
);

// ---- selectors / helpers ----
/**
 * The server's progress made safe to draw: every number is a finite number, every list a list, every medal counted.
 * null when there is nothing usable. Screens read `store.progress` through this, so an odd answer (or an old saved
 * copy) can show a zero but can never blank a screen.
 */
export function soundProgress(p: Progress | null | undefined): Progress | null {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const o = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
  const st = o(p.stats), md = o(p.medals);
  const bySkill: Progress['stats']['bySkill'] = {};
  for (const [k, v] of Object.entries(o(st.bySkill))) { const x = o(v); bySkill[k] = { correct: n(x.correct), total: n(x.total) }; }
  return {
    xp: n(p.xp), level: Math.max(1, n(p.level)), into: n(p.into), need: n(p.need) > 0 ? n(p.need) : 500, streak: n(p.streak), todayXp: n(p.todayXp),
    badges: (Array.isArray(p.badges) ? p.badges : []).filter((b) => b && typeof b.id === 'string').map((b) => ({ id: b.id, at: n(b.at) })),
    medals: { bronze: n(md.bronze), silver: n(md.silver), gold: n(md.gold), platinum: n(md.platinum) },
    stats: { speakSeconds: n(st.speakSeconds), sessions: n(st.sessions), words: n(st.words), quizzes: n(st.quizzes), quizCorrect: n(st.quizCorrect), quizTotal: n(st.quizTotal), calls: n(st.calls), callSeconds: n(st.callSeconds), bySkill },
    week: (Array.isArray(p.week) ? p.week : []).map(n),
    weekly: (Array.isArray(p.weekly) ? p.weekly : []).filter((w) => w && typeof w.id === 'string').map((w) => ({ id: w.id, title: typeof w.title === 'string' ? w.title : '', goal: n(w.goal), done: n(w.done) })),
    freezes: Math.min(2, Math.max(0, Math.floor(n(p.freezes)))),
    freezeSaved: typeof p.freezeSaved === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.freezeSaved) ? p.freezeSaved : '',
  };
}
export const dueVocab = (vocab: VocabCard[]) => vocab.filter((v) => v.due <= Date.now());
export const minutesTodayOf = (s: { minutesToday: number; todayKey: string }) => (s.todayKey === dayKey() ? s.minutesToday : 0);
export const levelFromXp = (xp: number) => ({ level: Math.floor(xp / 500) + 1, into: xp % 500, need: 500 });
export const weekMinutes = (sessions: Session[]) => {
  const out = Array(7).fill(0) as number[]; // index 0 = 6 days ago … 6 = today
  const start = new Date(); start.setHours(0, 0, 0, 0);
  sessions.forEach((s) => { const diff = Math.floor((start.getTime() + DAY - 1 - s.date) / DAY); if (diff >= 0 && diff < 7) out[6 - diff] += s.seconds / 60; });
  return out.map((m) => Math.round(m));
};
/** Profile slice sent to the tutor API. */
/**
 * The learner's measured CEFR level, or '' when it was never measured. A skipped or failed level check used to store a
 * placeholder ("B1, 40% confidence"): that is not a measurement and is never shown or sent as one.
 */
export const measuredLevel = (dna: Dna | null | undefined): string =>
  (!dna || !dna.level || (dna.level === 'B1' && dna.confidence === 40 && dna.strength === 'Ready to start' && dna.focus === 'Everyday conversation') ? '' : dna.level);
export const tutorProfile = () => {
  const s = useStore.getState();
  return { name: s.name, learnLang: s.learnLang, explainLang: s.explainLang, goals: s.goals, level: measuredLevel(s.dna), correctionStyle: s.settings.correctionStyle, correctionMode: s.settings.correctionMode, interests: s.interests.slice(0, 8), memory: s.memory.slice(0, 8) };
};
export const haptic = (ms: number | number[] = 12) => { try { if (useStore.getState().settings.haptics) navigator.vibrate?.(ms); } catch { /* unsupported */ } };
/** Voice the tutor speaks with: the learner's chosen voice, else the companion's own. */
export const voiceOf = (companion: { voice: string }) => useStore.getState().tutorVoice || companion.voice;
/**
 * True when this account may enter community calls. With the age gate on (FEAT-007) "grown up" is the server's band
 * ('18+'), never the old `adult` tick; with it off, the old tick as before. A caller that does not pass the age fields
 * gets them from the store.
 */
export const callReady = (s: { username: string; adult: boolean; gender: Gender; needsUsername?: boolean; ageGate?: boolean; ageBand?: AgeBand }) => {
  const age = s.ageGate === undefined ? useStore.getState() : s;
  const grown = age.ageGate ? age.ageBand === '18+' : s.adult;
  return !!s.username && !s.needsUsername && grown && !!s.gender;
};

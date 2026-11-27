import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { setAuthToken } from './config';
import type { LangCode } from './data';

export interface Correction { wrong: string; right: string; note: string; /** a more natural alternative */ better?: string; /** pronunciation tip */ say?: string; }
export type CorrectionMode = 'immediate' | 'after' | 'important' | 'summary';
export type Gender = 'male' | 'female' | 'other' | 'na' | '';
export type Medal = 'bronze' | 'silver' | 'gold' | 'platinum';
export interface Privacy { showLevel: boolean; allowCalls: boolean; onLeaderboard: boolean; }
/** Server-side progress (source of truth for XP, streak, badges, medals). */
export interface Progress {
  xp: number; level: number; into: number; need: number; streak: number; todayXp: number;
  badges: { id: string; at: number }[]; medals: Record<Medal, number>;
  stats: { speakSeconds: number; sessions: number; words: number; quizzes: number; quizCorrect: number; quizTotal: number; calls: number; callSeconds: number; bySkill: Record<string, { correct: number; total: number }> };
  week: number[]; weekly: { id: string; title: string; goal: number; done: number }[];
}
export interface Turn { role: 'user' | 'assistant'; content: string; correction?: Correction | null; }
export interface VocabCard { id: string; word: string; meaning: string; example: string; lang: LangCode; box: number; due: number; added: number; }
export interface HeatWord { w: string; s: 0 | 1 | 2; }
export interface Session {
  id: string; date: number; seconds: number; companionId: string; topic: string;
  kind: 'chat' | 'scenario' | 'story' | 'game' | 'assessment';
  transcript: Turn[];
  /** present only when the talk was really analysed (never fallback numbers) */
  scores?: { fluency: number; grammar: number; pronunciation: number };
  fixes?: Correction[]; words?: { word: string; meaning: string; example?: string }[];
  heat?: HeatWord[]; summary?: string; wpm?: number; xp: number;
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
  /** last progress received from the server (null until first sync) */
  progress: Progress | null; xpImported: boolean;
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
  pendingCelebration: null | { kind: 'streak' | 'level' | 'mission' | 'game'; title: string; sub: string; xp: number };
  // actions
  set: (p: Partial<State>) => void;
  setSettings: (p: Partial<Settings>) => void;
  toggleGoal: (id: string) => void;
  addSession: (s: Session) => void;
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

const initial = {
  onboarded: false, guest: true, name: '', phone: '', token: '',
  uid: '', username: '', avatar: 'a1', gender: '' as Gender, adult: false, interests: [] as string[],
  privacy: { showLevel: true, allowCalls: true, onLeaderboard: true } as Privacy, pendingIdentity: false, needsUsername: false,
  tutorVoice: '', progress: null as Progress | null, xpImported: false,
  learnLang: 'en' as LangCode, explainLang: 'hi' as LangCode,
  goals: [] as string[], intensity: 10 as 5 | 10 | 20, micGranted: false, dna: null as Dna | null,
  companionId: 'kai',
  slots: [{ id: 'morning', on: true, time: '08:00' }, { id: 'lunch', on: true, time: '13:00' }, { id: 'night', on: false, time: '21:30' }] as Slot[],
  dailyGoal: 10,
  settings: { correctionStyle: 'balanced', correctionMode: 'after', speed: 1, subtitles: true, emotionAdaptive: true, haptics: true, smartReminders: true, theme: 'dark' } as Settings,
  plan: 'free' as 'free' | 'pro' | 'family',
  xp: 0, streak: 0, lastActiveDay: '', minutesToday: 0, todayKey: dayKey(),
  sessions: [] as Session[], vocab: [] as VocabCard[], memory: [] as string[], mastered: [] as string[],
  storyProgress: 0, pendingCelebration: null as State['pendingCelebration'],
};

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      ...initial,
      set: (p) => { if (typeof p.token === 'string') setAuthToken(p.token); set(p); },
      setSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p } })),
      toggleGoal: (id) => set((s) => ({ goals: s.goals.includes(id) ? s.goals.filter((g) => g !== id) : [...s.goals, id] })),
      addSession: (sess) => {
        const s = get();
        const today = dayKey();
        const yesterday = dayKey(new Date(Date.now() - DAY));
        let streak = s.streak;
        if (s.lastActiveDay !== today) streak = s.lastActiveDay === yesterday ? s.streak + 1 : 1;
        const minutesToday = (s.todayKey === today ? s.minutesToday : 0) + sess.seconds / 60;
        const milestone = streak !== s.streak && [3, 7, 14, 30, 50, 100].includes(streak);
        set({
          sessions: [sess, ...s.sessions].slice(0, 60), streak, lastActiveDay: today, minutesToday, todayKey: today, xp: s.xp + sess.xp,
          pendingCelebration: milestone ? { kind: 'streak', title: `${streak}-day streak!`, sub: 'You showed up again. That is how fluency happens.', xp: streak * 10 } : s.pendingCelebration,
        });
      },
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
        set({ ...initial, todayKey: dayKey(), ...(keepDevice ? { micGranted: s.micGranted, settings: { ...initial.settings, theme: s.settings.theme, haptics: s.settings.haptics } } : {}) });
      },
    }),
    { name: 'bolo-v1', merge: (saved, cur) => { const p = (saved || {}) as Partial<State>; return { ...cur, ...p, settings: { ...cur.settings, ...(p.settings || {}) }, privacy: { ...cur.privacy, ...(p.privacy || {}) } }; } },
  ),
);

// ---- selectors / helpers ----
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
export const tutorProfile = () => {
  const s = useStore.getState();
  return { name: s.name, learnLang: s.learnLang, explainLang: s.explainLang, goals: s.goals, level: s.dna?.level || 'B1', correctionStyle: s.settings.correctionStyle, correctionMode: s.settings.correctionMode, interests: s.interests.slice(0, 8), memory: s.memory.slice(0, 8) };
};
export const haptic = (ms: number | number[] = 12) => { try { if (useStore.getState().settings.haptics) navigator.vibrate?.(ms); } catch { /* unsupported */ } };
/** Voice the tutor speaks with: the learner's chosen voice, else the companion's own. */
export const voiceOf = (companion: { voice: string }) => useStore.getState().tutorVoice || companion.voice;
/** True when this account may enter community calls. */
export const callReady = (s: { username: string; adult: boolean; gender: Gender; needsUsername?: boolean }) => !!s.username && !s.needsUsername && s.adult && !!s.gender;

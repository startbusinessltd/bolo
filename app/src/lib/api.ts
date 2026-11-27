import type { Correction, Dna, Gender, HeatWord, Medal, Privacy, Progress, Turn } from './store';
import { tutorProfile, useStore, voiceOf } from './store';
import type { Companion } from './data';
import { apiUrl, authHeaders, sessionExpired } from './config';

/** 401 for the session that is still current = it expired. A late 401 for a session that was already replaced is ignored. */
const expiredIf = (sent: Record<string, string>) => { if (sent.Authorization && sent.Authorization === authHeaders().Authorization) sessionExpired(); };

async function get<T>(url: string): Promise<T> {
  const auth = authHeaders();
  const r = await fetch(apiUrl(url), { headers: auth });
  if (r.status === 401) expiredIf(auth);
  if (!r.ok) throw new ApiError(url, r.status, await r.json().catch(() => null));
  return r.json() as Promise<T>;
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const auth = authHeaders();
  const r = await fetch(apiUrl(url), { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body) });
  if (r.status === 401 && !url.startsWith('/api/auth/')) expiredIf(auth);
  if (!r.ok) throw new ApiError(url, r.status, await r.json().catch(() => null));
  return r.json() as Promise<T>;
}

/** A failed API call. `code` is the server's short reason, e.g. 'BAD_NUMBER', 'WRONG_CODE', 'TOO_MANY', 'EXPIRED', 'SMS_FAILED'. */
export class ApiError extends Error {
  status: number; code: string; retryIn: number;
  constructor(url: string, status: number, body: { error?: string; retryIn?: number } | null) { super(`${url} ${status}`); this.status = status; this.code = body?.error || 'ERROR'; this.retryIn = body?.retryIn || 0; }
}
export interface AuthUser { mobile: string; name: string; isNew: boolean; }

export interface ChatReply { reply: string; /** the reply split into speakable pieces (the server is already synthesising the first ones) */ chunks?: string[]; correction: Correction | null; suggestions: string[]; newWords: { word: string; meaning: string }[]; memory: string | null; degraded?: boolean; /** filled when the learner asked a language question */ teach?: Teach | null; }
export interface Teach { title: string; points: string[]; examples: string[]; practice: string; }
/** `degraded: true` = the analysis could not be done; the three scores are then absent. */
/** `tooShort: true` = under 20 s or fewer than 8 learner words: not analysed, no scores either. */
export interface Analysis { degraded?: boolean; tooShort?: boolean; fluency?: number; grammar?: number; pronunciation?: number; fixes: Correction[]; words?: { word: string; meaning: string; example?: string }[]; summary?: string; heat?: HeatWord[]; wpm: number; userWords: number; }
export interface Explain { title: string; rule: string; examples: string[]; tryThis: string; }

// ---- v4: community identity, rewards, voices (shapes are fixed by CONTRACT-V4.md) ----
export interface Me { uid: string; username: string; gender: Gender; adult: boolean; avatar: string; level: string; learnLang: string; interests: string[]; privacy: Privacy; callReady: boolean; /** the username now gives the real name away: a new one must be chosen before calls work */ needsUsername?: boolean; suspendedUntil: number; }
export interface PublicUser { uid: string; username: string; avatar: string; }
export type ReportReason = 'harassment' | 'inappropriate' | 'spam' | 'underage' | 'personal_info' | 'other';
export type Skill = 'vocabulary' | 'grammar' | 'pronunciation' | 'listening' | 'speaking' | 'conversation';
export type Difficulty = 'easy' | 'medium' | 'hard';
export interface ProgressEvent { id: string; kind: 'session' | 'quiz' | 'game' | 'call' | 'vocab'; /** quiz / game: from `api.startGame` */ ticket?: string; /** call: the callId of the `ended` frame */ callId?: string; seconds?: number; gameId?: string; skill?: Skill; difficulty?: Difficulty; correct?: number; total?: number; words?: number; }
export interface EventResult { gained: number; /** why nothing was earned: no valid game ticket / no such finished call */ reason?: 'NO_TICKET' | 'NO_CALL'; progress: Progress; newBadges: string[]; medal: Medal | null; }
export interface LeaderRow { rank: number; uid: string; username: string; avatar: string; xp: number; level: number; }
export interface PlanDay { day: number; title: string; kind: 'talk' | 'vocab' | 'quiz' | 'scenario' | 'assessment'; ref: string; minutes: number; done: boolean; }
export interface Plan { week: number; createdAt: number; focus: string; days: PlanDay[]; }
export interface TutorVoice { id: string; name: string; gender: 'male' | 'female'; accent: string; personality: string; style: string; langs: string[]; cloned: boolean; sample: string; }

/**
 * Copy the server's identity into the local store. The store always mirrors the signed-in account, with one exception:
 * identity choices made while the server could not be reached (`pendingIdentity`, set by the Identity screen) stay until
 * they are saved (sync.ts retries the save), so an answer that is older than those choices cannot wipe them.
 */
function keepMe(me: Me): Me {
  const s = useStore.getState();
  if (s.pendingIdentity) { s.set({ uid: me.uid, privacy: me.privacy }); return me; }
  s.set({ needsUsername: me.needsUsername === true, uid: me.uid, username: me.username || '', gender: me.gender || '', adult: me.adult === true, avatar: me.avatar || 'a1', privacy: me.privacy, interests: Array.isArray(me.interests) ? me.interests : [] });
  return me;
}
/** Copy the server's progress into the local store (XP and streak shown everywhere come from here). */
function keepProgress(p: Progress): Progress { useStore.getState().set({ progress: p, xp: p.xp, streak: p.streak }); return p; }
/** Runs `keep` only if the account that sent the request is still the one signed in: a late answer must never write one person's data into the next person's store. */
function sameAccount<T>(keep: (v: T) => T): (v: T) => T { const t = useStore.getState().token; return (v) => (useStore.getState().token === t ? keep(v) : v); }

export const api = {
  // -- community identity --
  me: () => get<Me>('/api/me').then(sameAccount(keepMe)),
  /** Save identity fields. Throws ApiError with code BAD_USERNAME / USERNAME_TAKEN. */
  saveMe: (p: Partial<Pick<Me, 'username' | 'gender' | 'adult' | 'avatar' | 'level' | 'learnLang' | 'interests' | 'privacy'>>) => post<Me>('/api/me', p).then(sameAccount((me) => { if (p.username !== undefined) useStore.getState().set({ pendingIdentity: false }); return keepMe(me); })),
  suggestUsernames: () => get<{ names: string[] }>('/api/username/suggest').then((j) => j.names).catch(() => [] as string[]),
  blocks: () => get<{ blocked: PublicUser[] }>('/api/blocks').then((j) => j.blocked).catch(() => [] as PublicUser[]),
  block: (uid: string) => post<{ ok: true }>('/api/blocks', { uid }),
  unblock: (uid: string) => post<{ ok: true }>('/api/blocks/remove', { uid }),
  report: (uid: string, callId: string, reason: ReportReason) => post<{ ok: true }>('/api/reports', { uid, callId, reason }),
  callFeedback: (callId: string, rating: number) => post<{ ok: true }>('/api/calls/feedback', { callId, rating }).catch(() => null),
  rtcConfig: () => get<{ iceServers: RTCIceServer[] }>('/api/rtc/config').catch(() => ({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] as RTCIceServer[] })),

  // -- progress, rewards, plan --
  progress: () => get<Progress>('/api/progress').then(sameAccount(keepProgress)),
  /** Register the start of a quiz / game. The ticket goes into the final `track`; without one the result earns nothing. '' when the server cannot be reached. */
  startGame: (gameId: string, difficulty: Difficulty) => post<{ ticket: string }>('/api/progress/start', { gameId, difficulty }).then((j) => (typeof j.ticket === 'string' ? j.ticket : '')).catch(() => ''),
  /** Report finished learning activity. The server decides the XP. Returns null when offline (nothing is earned). */
  track: (e: Omit<ProgressEvent, 'id'> & { id?: string }) => post<EventResult>('/api/progress/event', { ...e, id: e.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }).then(sameAccount((r) => { keepProgress(r.progress); return r; })).catch(() => null),
  /** One-time upload of XP earned before server-side progress existed. */
  importProgress: (xp: number, streak: number) => post<Progress>('/api/progress/import', { xp, streak }).then(sameAccount((p) => { useStore.getState().set({ xpImported: true }); return keepProgress(p); })).catch(() => null),
  leaderboard: (range: 'week' | 'all') => get<{ top: LeaderRow[]; me: LeaderRow | null }>(`/api/leaderboard?range=${range}`),
  plan: () => get<{ plan: Plan }>('/api/plan').then((j) => j.plan),
  refreshPlan: () => post<{ plan: Plan }>('/api/plan/refresh', { profile: tutorProfile() }).then((j) => j.plan),
  planDone: (day: number) => post<{ plan: Plan }>('/api/plan/done', { day }).then((j) => j.plan),

  // -- tutor voices --
  voices: () => get<{ voices: TutorVoice[] }>('/api/voices').then((j) => j.voices),
  /** Send a 6-digit sign-in code by SMS to a 10-digit Indian mobile number. `devCode` is present only on a local dev server with no SMS key. */
  sendOtp: (mobile: string) => post<{ ok: true; resendIn: number; devCode?: string }>('/api/auth/otp/send', { mobile }),
  /** Check the code. Returns the session token (store it with `set({ token })`) and the user. Throws ApiError (code WRONG_CODE / EXPIRED / TOO_MANY). */
  verifyOtp: (mobile: string, code: string) => post<{ token: string; user: AuthUser }>('/api/auth/otp/verify', { mobile, code }),
  /** Save the display name on the account. */
  saveProfile: (p: { name?: string }) => post<{ ok: true }>('/api/auth/profile', p).catch(() => null),
  signOut: () => post<{ ok: true }>('/api/auth/signout', {}).catch(() => null),

  health: () => fetch(apiUrl('/api/health')).then((r) => r.json() as Promise<{ ok: boolean; llm: boolean; stt: boolean; mithi: boolean }>).catch(() => ({ ok: false, llm: false, stt: false, mithi: false })),

  /** Tutor turn. `mode` e.g. 'chat' | 'scenario' | 'story' | 'assessment' | 'game'; `context` = extra instructions for this mode. */
  chat: (messages: Turn[], companion: Companion, opts: { mode?: string; context?: string } = {}) =>
    post<ChatReply>('/api/chat', { messages: messages.map((m) => ({ role: m.role, content: m.content })), companion: { name: companion.name, role: companion.role, personality: companion.personality }, voice: voiceOf(companion), profile: tutorProfile(), mode: opts.mode || 'chat', context: opts.context || '' }),

  /** Speech → text. `lang` is an ISO code or 'auto'. Returns '' on failure. */
  stt: async (audio: Blob, lang: string, prompt?: string): Promise<string> => {
    const fd = new FormData();
    fd.append('audio', audio, 'speech.webm'); fd.append('lang', lang); if (prompt) fd.append('prompt', prompt);
    try { const r = await fetch(apiUrl('/api/stt'), { method: 'POST', headers: authHeaders(), body: fd }); if (!r.ok) return ''; return ((await r.json()).text as string) || ''; } catch { return ''; }
  },

  /** `degraded: true` (and no level) = the level could not be worked out right now. */
  assess: (transcript: Turn[]) => post<Partial<Dna> & { degraded?: boolean }>('/api/assess', { transcript, profile: tutorProfile() }),
  analyze: (transcript: Turn[], seconds: number) => post<Analysis>('/api/analyze', { transcript, seconds, profile: tutorProfile() }),
  explain: (p: { correction?: Correction | null; lastUser?: string; lastTutor?: string }) => post<Explain>('/api/explain', { ...p, profile: tutorProfile() }),
  /** Free-form JSON generation for games / stories. Returns null if the model failed. */
  generate: async <T = unknown>(system: string, user: string, temperature = 0.8): Promise<T | null> => {
    try { const j = await post<{ ok: boolean; data: T | null }>('/api/generate', { system, user, temperature }); return j.data; } catch { return null; }
  },
};

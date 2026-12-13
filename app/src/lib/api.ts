import type { Correction, Dna, Gender, HeatWord, Medal, Privacy, Progress, Turn } from './store';
import { soundProgress, tutorProfile, useStore, voiceOf } from './store';
import type { Companion } from './data';
import type { LessonFill } from './course/types';
import { NEW_API, apiUrl, authHeaders, noteServer, sessionExpired } from './config';
import { AGE_BLOCKS, CONSENT_VERSION, ageOff, applyAge, applyAgeBlock, applyRefused, noteMinAge, tidyAge, type AgeInfo } from './age';

/** 401 for the session that is still current = it expired. A late 401 for a session that was already replaced is ignored. */
const expiredIf = (sent: Record<string, string>) => { if (sent.Authorization && sent.Authorization === authHeaders().Authorization) sessionExpired(); };

/** Longest wait for a whole answer. Tutor, speech and plan-building calls run a model and get more time. */
const LIMIT_MS = 15000, SLOW_LIMIT_MS = 45000;
const SLOW = /^\/api\/(chat|stt|tts|assess|analyze|explain|generate|plan\/refresh)/;
/**
 * One request with a time limit (headers and body). Throws ApiError: status 0 = no answer at all (code 'TIMEOUT' or
 * 'NETWORK'), otherwise the HTTP status; an answer that is not JSON has code 'BAD_ANSWER'.
 */
export async function timedFetch(url: string, init: RequestInit, ms = SLOW.test(url) ? SLOW_LIMIT_MS : LIMIT_MS): Promise<Response> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(apiUrl(url), { ...init, signal: ac.signal }); const body = await r.blob(); return new Response(body, { status: r.status, headers: r.headers }); }
  catch { throw new ApiError(url, 0, { error: ac.signal.aborted ? 'TIMEOUT' : 'NETWORK' }); }
  finally { clearTimeout(t); }
}
/** The age and consent routes (FEAT-007). Their 404 means "the age gate is off", never "an older server". */
const AGE_API = /^\/api\/me\/(age|consent\/)/;
/**
 * Read an answer. `sent` = the auth headers the request went out with. A 403 that names an age code (CONSENT_REQUIRED,
 * AGE_REQUIRED, AGE_BLOCKED) is noted in the store (the app then moves to the age or consent screen) when it is for
 * the session that is still current; it is an ordinary failure otherwise and never signs anyone out.
 */
async function answer<T>(url: string, r: Response, sent: Record<string, string> = authHeaders()): Promise<T> {
  const body = await r.json().catch(() => undefined) as unknown;
  // an older server answers the newer endpoints with its "no such page" 404 (not JSON)
  if (NEW_API.test(url) && !AGE_API.test(url)) noteServer(r.status === 404 && body === undefined);
  const err = (body && typeof body === 'object' ? body : null) as { error?: string; retryIn?: number; minAge?: number } | null;
  if (r.status === 403 && err && (AGE_BLOCKS as readonly string[]).includes(String(err.error)) && sent.Authorization && sent.Authorization === authHeaders().Authorization) { noteMinAge(err.minAge); applyAgeBlock(String(err.error)); }
  if (!r.ok) throw new ApiError(url, r.status, err);
  if (body === undefined) throw new ApiError(url, r.status, { error: 'BAD_ANSWER' });
  return body as T;
}

async function get<T>(url: string): Promise<T> {
  const auth = authHeaders();
  const r = await timedFetch(url, { headers: auth });
  if (r.status === 401) expiredIf(auth);
  return answer<T>(url, r, auth);
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const auth = authHeaders();
  const r = await timedFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body) });
  if (r.status === 401 && !url.startsWith('/api/auth/')) expiredIf(auth);
  return answer<T>(url, r, auth);
}

/** POST to an age or consent route. A 404 there means the server's age gate is off: the store is told so and the call throws ApiError 404 'GATE_OFF'. */
async function agePost<T>(url: string, body: unknown): Promise<T> {
  const auth = authHeaders();
  const r = await timedFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body) });
  if (r.status === 401) expiredIf(auth);
  if (r.status === 404) { if (auth.Authorization && auth.Authorization === authHeaders().Authorization) ageOff(); throw new ApiError(url, 404, { error: 'GATE_OFF' }); }
  try { return await answer<T>(url, r, auth); } catch (e) {
    // the server already has the answer (age set before, consent not needed any more): bring the store in step
    if (e instanceof ApiError && e.status === 409 && (e.code === 'ALREADY_SET' || e.code === 'NOT_NEEDED')) void api.me().catch(() => null);
    throw e;
  }
}
/** True while the account that sent a request is still the one signed in. */
const stillSignedIn = (auth: Record<string, string>) => !!auth.Authorization && auth.Authorization === authHeaders().Authorization;

/** A failed API call. `code` is the server's short reason, e.g. 'BAD_NUMBER', 'WRONG_CODE', 'TOO_MANY', 'EXPIRED', 'SMS_FAILED'. `status` 0 = no answer arrived (code 'TIMEOUT' / 'NETWORK'). */
export class ApiError extends Error {
  status: number; code: string; retryIn: number;
  constructor(url: string, status: number, body: { error?: string; retryIn?: number } | null) { super(`${url} ${status}`); this.status = status; this.code = body?.error || 'ERROR'; this.retryIn = body?.retryIn || 0; }
}
/** True when the server refused because today's free AI allowance for this account is used up (HTTP 429, code DAILY_LIMIT). It resets the next day. */
/** True when the server paused all AI for today because the whole app's daily AI budget is used up (HTTP 429, code BUDGET). Lessons without AI still work. */
export const isBudget = (e: unknown): boolean => e instanceof ApiError && e.status === 429 && e.code === 'BUDGET';
export const isDailyLimit = (e: unknown): boolean => e instanceof ApiError && e.status === 429 && e.code === 'DAILY_LIMIT';
/**
 * Why a call failed, for honest wording: 'offline' = this phone has no connection · 'unreachable' = no answer came
 * (the phone's internet or the server, we cannot tell) · 'unavailable' = the server answered but cannot do this.
 */
export type FailKind = 'offline' | 'unreachable' | 'unavailable';
export const whyFailed = (e: unknown): FailKind => (typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : e instanceof ApiError && e.status === 0 ? 'unreachable' : 'unavailable');

// A 200 answer is only used when it has the promised shape (a proxy or a half-updated server can answer anything).
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const must = <T>(url: string, ok: (v: unknown) => boolean) => (v: T): T => { if (!ok(v)) throw new ApiError(url, 200, { error: 'BAD_ANSWER' }); return v; };
const isMe = (v: unknown) => isObj(v) && typeof v.uid === 'string' && isObj(v.privacy) && ['showLevel', 'allowCalls', 'onLeaderboard'].every((k) => typeof (v.privacy as Record<string, unknown>)[k] === 'boolean');
const isProgress = (v: unknown) => isObj(v) && [v.xp, v.level, v.into, v.need, v.streak].every((n) => typeof n === 'number' && Number.isFinite(n)) && Array.isArray(v.badges) && isObj(v.medals) && isObj(v.stats) && Array.isArray(v.week) && Array.isArray(v.weekly);
const isResult = (v: unknown) => isObj(v) && isProgress(v.progress);
const fin = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
/** A `Me` that passed `isMe`, with every other field forced to its promised type: an odd value reads as "not set", never as a crash. */
const tidyMe = ({ age, ...me }: Me): Me => ({
  ...me, ...(tidyAge(age) ? { age: tidyAge(age) as AgeInfo } : {}), username: text(me.username), gender: (['male', 'female', 'other', 'na'] as string[]).includes(me.gender) ? me.gender : '', adult: me.adult === true, avatar: text(me.avatar),
  level: text(me.level), learnLang: text(me.learnLang), interests: Array.isArray(me.interests) ? me.interests.filter((x) => typeof x === 'string') : [],
  callReady: me.callReady === true, needsUsername: me.needsUsername === true, suspendedUntil: fin(me.suspendedUntil), ...(me.banned === true ? { banned: true } : {}),
  ...(isPlan(me.plan) ? { plan: me.plan } : { plan: undefined }),
});
/** The same for the answer to a progress event. */
const tidyResult = (r: EventResult): EventResult => ({
  ...r, gained: Math.max(0, fin(r.gained)), newBadges: Array.isArray(r.newBadges) ? r.newBadges.filter((b) => typeof b === 'string') : [],
  medal: (['bronze', 'silver', 'gold', 'platinum'] as unknown[]).includes(r.medal) ? r.medal : null, progress: soundProgress(r.progress) ?? r.progress,
});
/** One voice of the catalog exactly as promised, or null: an entry without an id or a name is not listed. */
const voiceRow = (v: unknown): TutorVoice | null => (isObj(v) && typeof v.id === 'string' && !!v.id && typeof v.name === 'string' && !!v.name
  ? { id: v.id, name: v.name, gender: v.gender === 'male' ? 'male' : 'female', accent: text(v.accent), personality: text(v.personality), style: text(v.style), langs: Array.isArray(v.langs) ? v.langs.filter((l): l is string => typeof l === 'string') : [], cloned: v.cloned === true, sample: text(v.sample) } : null);
/** One leaderboard row exactly as promised, or null: a row without a uid or a username is not drawn. */
const rowOf = (v: unknown): LeaderRow | null => (isObj(v) && typeof v.uid === 'string' && !!v.uid && typeof v.username === 'string' && !!v.username
  ? { rank: Math.max(1, Math.round(fin(v.rank))), uid: v.uid, username: v.username, avatar: typeof v.avatar === 'string' ? v.avatar : '', xp: Math.max(0, fin(v.xp)), level: Math.max(1, Math.round(fin(v.level))) } : null);
export interface AuthUser { mobile: string; name: string; isNew: boolean; }
/** DPDP consent purposes (server/consentlog.js). No answer counts as no. */
export interface ConsentFlags { service: boolean; memory: boolean; analytics: boolean; /** the camera: asked on the camera screen, not at sign-in */ vision?: boolean; }
export interface ConsentState { version: string; needed: boolean; consents: ConsentFlags; history: { purpose: string; granted: boolean; version: string; at: string; source: string }[]; }

export interface ChatReply { reply: string; /** the reply split into speakable pieces (the server is already synthesising the first ones) */ chunks?: string[]; correction: Correction | null; suggestions: string[]; newWords: { word: string; meaning: string }[]; memory: string | null; degraded?: boolean; /** filled when the learner asked a language question */ teach?: Teach | null; /** scenario talks: which missions the tutor judged done (absent when it could not judge: then nothing advances) */ missionsDone?: boolean[]; }
export interface Teach { title: string; points: string[]; examples: string[]; practice: string; }
/** `degraded: true` = the analysis could not be done; the three scores are then absent. */
/** `tooShort: true` = under 20 s or fewer than 8 learner words: not analysed, no scores either. */
// ---- FEAT-022: pronunciation from what the speech service heard ----
/** One heard word and how sure the speech service was about it (0..1; null = it did not say). */
export interface HeardWord { w: string; p: number | null; }
/** One sound of a word, only when the optional per-sound provider is on (server PRON_PROVIDER). */
export interface PronSound { ph: string; score: number | null; hint?: string; pair?: string; }
/** One target word: s 0 = good, 1 = heard but not clearly, 2 = wrong or missing. */
export interface PronWord { w: string; s: 0 | 1 | 2; p: number | null; heard: string; score?: number | null; sounds?: PronSound[]; }
/** `measured` = the speech service said how sure it was (else only the words were compared). */
export interface PronResult { score: number; measured: boolean; words: PronWord[]; sounds?: boolean; }
export interface SttScored { text: string; words: HeardWord[]; pron: PronResult | null; receipt?: string }
const prob = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null);
function cleanHeard(v: unknown): HeardWord[] {
  return (Array.isArray(v) ? v : []).slice(0, 200).filter(isObj).filter((x) => typeof x.w === 'string' && x.w).map((x) => ({ w: String(x.w).slice(0, 40), p: prob(x.p) }));
}
function cleanPron(v: unknown): PronResult | null {
  if (!isObj(v) || typeof v.score !== 'number' || !Array.isArray(v.words)) return null;
  const words = v.words.slice(0, 40).filter(isObj).filter((x) => typeof x.w === 'string').map((x): PronWord => ({
    w: String(x.w).slice(0, 40), s: (x.s === 1 || x.s === 2 ? x.s : 0), p: prob(x.p), heard: typeof x.heard === 'string' ? x.heard.slice(0, 40) : '',
    ...(typeof x.score === 'number' ? { score: Math.round(x.score) } : {}),
    ...(Array.isArray(x.sounds) ? { sounds: x.sounds.slice(0, 20).filter(isObj).map((o) => ({ ph: String(o.ph ?? '').slice(0, 8), score: typeof o.score === 'number' ? Math.round(o.score) : null, ...(typeof o.hint === 'string' ? { hint: o.hint.slice(0, 200) } : {}), ...(typeof o.pair === 'string' ? { pair: o.pair.slice(0, 12) } : {}) })) } : {}),
  }));
  return { score: Math.min(100, Math.max(0, Math.round(v.score))), measured: v.measured === true, words, ...(v.sounds === true ? { sounds: true } : {}) };
}
/** The newest 80 transcripts with their word sureness (memory only: they are for the analysis right after a talk). */
const heard = new Map<string, HeardWord[]>();
function rememberHeard(text: string, words: HeardWord[]) { heard.delete(text); heard.set(text, words); if (heard.size > 80) heard.delete(heard.keys().next().value as string); }
export const heardOf = (text: string): HeardWord[] | null => heard.get(text.trim()) ?? null;

export interface Analysis { degraded?: boolean; tooShort?: boolean; fluency?: number; grammar?: number; pronunciation?: number; /** FEAT-022: true = `pronunciation` and `heat` were measured from the speech service; false = not measured (none given) */ measured?: boolean; fixes: Correction[]; words?: { word: string; meaning: string; example?: string }[]; summary?: string; heat?: HeatWord[]; wpm: number; userWords: number; }
export interface Explain { title: string; rule: string; examples: string[]; tryThis: string; }

// ---- v4: community identity, rewards, voices (shapes are fixed by CONTRACT-V4.md) ----
export interface Me { /** present (true) only on an account that moderation has turned calls off for */ banned?: boolean; uid: string; username: string; gender: Gender; adult: boolean; avatar: string; level: string; learnLang: string; interests: string[]; privacy: Privacy; callReady: boolean; /** the username now gives the real name away: a new one must be chosen before calls work */ needsUsername?: boolean; suspendedUntil: number;
  /** FEAT-007: present only when the server's age gate is on. Absent = no age gate, the app behaves as before. */
  age?: AgeInfo;
  /** Part 1: the plan the server gives this account (absent on an older server) */
  plan?: PlanId; }
export type PlanId = 'free' | 'pro' | 'family';
/** GET /api/billing: this account's plan as the server sees it (Part 1 "Paisa"). */
export interface Billing { plansOn: boolean; plan: PlanId; until: number; source: '' | 'play' | 'admin'; autoRenew: boolean; playReady: boolean; accountId: string;
  products: { pro: string; family: string }; basePlans: { month: string; year: string }; prices: { pro: { month: number; year: number }; family: { month: number; year: number } };
  limits: Limits; freeLimits: Limits; proLimits: Limits; }
export interface Limits { chat: number; stt: number; tts: number; other: number }
const PLAN_IDS: PlanId[] = ['free', 'pro', 'family'];
const isPlan = (v: unknown): v is PlanId => PLAN_IDS.includes(v as PlanId);
const isBilling = (v: unknown) => isObj(v) && typeof v.plansOn === 'boolean' && isPlan(v.plan) && isObj(v.products) && isObj(v.prices) && isObj(v.limits);
export interface PublicUser { uid: string; username: string; avatar: string; }
export type ReportReason = 'harassment' | 'inappropriate' | 'spam' | 'underage' | 'personal_info' | 'other';
export type Skill = 'vocabulary' | 'grammar' | 'pronunciation' | 'listening' | 'speaking' | 'conversation';
export type Difficulty = 'easy' | 'medium' | 'hard';
export interface ProgressEvent { id: string; kind: 'session' | 'quiz' | 'game' | 'call' | 'vocab'; /** quiz / game: from `api.startGame` */ ticket?: string; /** call: the callId of the `ended` frame */ callId?: string; seconds?: number; gameId?: string; skill?: Skill; difficulty?: Difficulty; correct?: number; total?: number; words?: number; }
/** A daily limit that reduced or withheld a reward: the 600 XP, the 12 medals, the 5 rewarded calls, the 20 rewarded words. */
export type Capped = 'xp' | 'medals' | 'calls' | 'words';
export interface EventResult {
  gained: number; /** why nothing was earned: no valid game ticket / no such finished call */ reason?: 'NO_TICKET' | 'NO_CALL'; progress: Progress; newBadges: string[]; medal: Medal | null;
  /** which daily limits held something back. Absent = nothing was held back, or a server that does not say (see `cappedBy`) */
  capped?: Capped[];
  /** with 'xp' in `capped`: the XP this result was worth before the daily limit */
  due?: number;
  /** with 'medals' in `capped`: the medal the daily medal limit held back */
  medalDue?: Medal;
}
/** The limits the server named for this result, or null when it named none (then the caller may still infer them from the fixed rules). */
export const cappedBy = (r: { capped?: unknown } | null | undefined): Capped[] | null => {
  const list = r && Array.isArray(r.capped) ? r.capped.filter((c): c is Capped => c === 'xp' || c === 'medals' || c === 'calls' || c === 'words') : [];
  return list.length ? list : null;
};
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
  if (me.plan) s.set({ plan: me.plan });                    // the server decides the plan, never this phone
  if (s.pendingIdentity) { s.set({ uid: me.uid, privacy: me.privacy }); return me; }
  s.set({ needsUsername: me.needsUsername === true, uid: me.uid, username: me.username || '', gender: me.gender || '', adult: me.adult === true, avatar: me.avatar || 'a1', privacy: me.privacy, interests: Array.isArray(me.interests) ? me.interests : [] });
  return me;
}
/** Copy the server's progress into the local store (XP and streak shown everywhere come from here). */
function keepProgress(raw: Progress): Progress {
  // never write an answer of the wrong shape into the store; a right one is stored with every field made sound
  const p = isProgress(raw) ? soundProgress(raw) : null;
  if (!p) return raw;
  const s = useStore.getState();
  // XP earned on this phone that the server has not taken over yet (the one-time import is still pending) must not be
  // replaced by the server's numbers: sync.ts uploads it first, and only then is the server the source of truth.
  if (!s.xpImported && (s.xp > 0 || s.streak > 0)) s.set({ progress: p }); else s.set({ progress: p, xp: p.xp, streak: p.streak });
  return p;
}
/** Runs `keep` only if the account that sent the request is still the one signed in: a late answer must never write one person's data into the next person's store. */
function sameAccount<T>(keep: (v: T) => T): (v: T) => T { const t = useStore.getState().token; return (v) => (useStore.getState().token === t ? keep(v) : v); }

/** FEAT-022 Part 4: one fact Kai remembers about this learner (kept on the server per account). */
export interface MemoryFact { id: string; text: string; at: number; }

/** DPDP: who runs Bolo and who answers complaints (GET /api/legal, no sign-in needed). `grievance` null = officer not appointed yet. */
export interface LegalInfo { org: string; grievance: { name: string; email: string; phone?: string } | null; slaDays: number; targetDays: number; noticeVersion: string; noticeUpdated: string; processors: string[]; teens?: boolean; }
export const GRIEVANCE_CATEGORIES = ['privacy', 'data_correction', 'data_erasure', 'consent', 'child', 'safety', 'billing', 'other'] as const;
export type GrievanceCategory = typeof GRIEVANCE_CATEGORIES[number];
/** One complaint ticket as its owner sees it. */
export interface Grievance { id: string; category: GrievanceCategory; text: string; status: 'open' | 'in_progress' | 'resolved' | 'rejected'; createdAt: string; dueAt: string; updatedAt: string; reply: string; repliedAt: string | null; closedAt: string | null; overdue: boolean; }

export const api = {
  // -- DPDP privacy notice and grievances --
  legal: () => get<LegalInfo>('/api/legal'),
  grievances: () => get<{ tickets: Grievance[] }>('/api/grievances'),
  /** Errors: BAD_CATEGORY, TOO_SHORT, TOO_LONG (400), OPEN_LIMIT, DAY_LIMIT, TOO_MANY (429). */
  fileGrievance: (category: GrievanceCategory, text: string) => post<{ ticket: Grievance; targetDays: number }>('/api/grievances', { category, text }),
  // -- learner memory (FEAT-022 Part 4) --
  /** What Kai remembers about this account (empty for a 13-17 account or when the server keeps none). */
  memory: () => get<{ on: boolean; off?: boolean; facts: MemoryFact[] }>('/api/memory'),
  /** A8 "Kai remembers me": off deletes every fact on the server and keeps nothing new until switched on. */
  memorySwitch: (on: boolean) => post<{ ok: true; off: boolean }>('/api/memory/switch', { on }),
  /** A8 "Download my data": a one-time link (5 minutes) to the account's data file. */
  exportLink: () => post<{ path: string }>('/api/account/export-link', {}),
  /** Kai forgets this fact (by its text, as the phone shows it). Safe to repeat. */
  forgetMemory: (text: string) => post<{ ok: true; left: number }>('/api/memory/forget', { text }),
  /** Kai forgets one fact by its server id (the Profile memory sheet). */
  forgetMemoryId: (id: string) => post<{ ok: true; left: number }>('/api/memory/forget', { id }),
  /** Kai forgets everything about this account. */
  forgetAllMemory: async (): Promise<void> => {
    const auth = authHeaders();
    const r = await timedFetch('/api/memory', { method: 'DELETE', headers: auth });
    if (r.status === 401) expiredIf(auth);
    await answer<{ ok: true }>('/api/memory', r, auth);
  },

  // -- DPDP consent log (server/consentlog.js): service (required), memory and analytics (optional, off unless given) --
  consents: () => get<ConsentState>('/api/consents').then(must('/api/consents', (j) => isObj(j) && typeof j.needed === 'boolean' && isObj(j.consents))),
  /** Give or withdraw. useDelete comes back when 'service' was withdrawn: the app then offers account deletion. */
  setConsents: (consents: Partial<ConsentFlags>, source: 'sheet' | 'settings' | 'camera' = 'settings') => post<ConsentState & { useDelete?: true }>('/api/consents', { consents, source }),

  // -- community identity --
  /** Also copies the age-gate state (`age`, FEAT-007) into the store; an answer without `age` turns the gate off. */
  me: () => get<Me>('/api/me').then(must('/api/me', isMe)).then(tidyMe).then(sameAccount((me) => { applyAge(me.age); return keepMe(me); })),

  // -- age gate and parent consent (FEAT-007). Each throws ApiError; 404 'GATE_OFF' = the server's gate is off (the store already says so). --
  /**
   * Send the birth month (1-12) and year. `{ age }` = saved (the store is updated: the app moves on, or to /consent).
   * `{ erased: true }` = under 13: the server refused and erased the account (the store's `ageBand` is 'under13').
   * Errors: 400 BAD_DATE, 409 ALREADY_SET, 429, 500 SERVER (send again to retry).
   */
  ageSubmit: async (year: number, month: number): Promise<{ age: AgeInfo; erased: false } | { age: null; erased: true }> => {
    const url = '/api/me/age'; const auth = authHeaders();
    const j = await agePost<{ age?: unknown; band?: unknown; erased?: unknown; minAge?: unknown }>(url, { year, month });
    if (isObj(j) && (j.erased === true || j.band === 'under13')) { noteMinAge(j.minAge); if (stillSignedIn(auth)) applyRefused(); return { age: null, erased: true }; }
    const a = isObj(j) ? tidyAge(j.age) : null;
    if (!a) throw new ApiError(url, 200, { error: 'BAD_ANSWER' });
    if (stillSignedIn(auth)) applyAge(a);
    return { age: a, erased: false };
  },
  /** Send the consent code to the parent's 10-digit mobile, with the parent's declaration and own birth year. Errors: 400 BAD_NUMBER / SAME_NUMBER / DECLARATION_REQUIRED / BAD_YEAR / PARENT_TOO_YOUNG, 409 NOT_NEEDED / PARENT_LIMIT, 429 TOO_MANY (retryIn), 502/503 SMS_FAILED. `devCode` only on a dev server. */
  consentSend: (parentMobile: string, parentBirthYear: number, declared: boolean) => agePost<{ ok: true; resendIn: number; devCode?: string }>('/api/me/consent/send', { parentMobile, parentBirthYear, declared })
    .then((j) => ({ ok: true as const, resendIn: fin(isObj(j) ? j.resendIn : 0), ...(isObj(j) && typeof j.devCode === 'string' && j.devCode ? { devCode: j.devCode } : {}) })),
  /** Check the parent's code. `textVersion` = the consent wording shown (CONSENT_VERSION). Success updates the store (consent given: the app moves on). Errors: 400 EXPIRED / WRONG_CODE, 429, 409 NOT_NEEDED / CONSENT_TEXT_OLD. */
  consentVerify: async (code: string, textVersion: string = CONSENT_VERSION): Promise<AgeInfo> => {
    const url = '/api/me/consent/verify'; const auth = authHeaders();
    const j = await agePost<{ age?: unknown }>(url, { code, textVersion });
    const a = isObj(j) ? tidyAge(j.age) : null;
    if (!a) throw new ApiError(url, 200, { error: 'BAD_ANSWER' });
    if (stillSignedIn(auth)) applyAge(a);
    return a;
  },
  /** Save identity fields. Throws ApiError with code BAD_USERNAME / USERNAME_TAKEN. */
  saveMe: (p: Partial<Pick<Me, 'username' | 'gender' | 'adult' | 'avatar' | 'level' | 'learnLang' | 'interests' | 'privacy'>> & { ownName?: boolean }) => post<Me>('/api/me', p).then(must('/api/me', isMe)).then(tidyMe).then(sameAccount((me) => { if (p.username !== undefined) useStore.getState().set({ pendingIdentity: false }); return keepMe(me); })),
  /** Short free names (Tiger21). `base`: a nickname the learner said; `own`: made from their own first name (adults). */
  suggestUsernames: (o: { base?: string; own?: boolean } = {}) => get<{ names: string[] }>(`/api/username/suggest${o.own ? '?own=1' : o.base ? `?base=${encodeURIComponent(o.base.slice(0, 40))}` : ''}`).then((j) => (Array.isArray(j?.names) ? j.names.filter((n) => typeof n === 'string') : [])).catch(() => [] as string[]),
  blocks: () => get<{ blocked: PublicUser[] }>('/api/blocks').then((j) => (Array.isArray(j?.blocked) ? (j.blocked as unknown[]).filter((u): u is Record<string, unknown> => isObj(u) && typeof u.uid === 'string' && !!u.uid && typeof u.username === 'string').map((u): PublicUser => ({ uid: u.uid as string, username: u.username as string, avatar: text(u.avatar) })) : [])).catch(() => [] as PublicUser[]),
  block: (uid: string) => post<{ ok: true }>('/api/blocks', { uid }),
  unblock: (uid: string) => post<{ ok: true }>('/api/blocks/remove', { uid }),
  report: (uid: string, callId: string, reason: ReportReason) => post<{ ok: true }>('/api/reports', { uid, callId, reason }),
  callFeedback: (callId: string, rating: number) => post<{ ok: true }>('/api/calls/feedback', { callId, rating }).catch(() => null),
  rtcConfig: () => get<{ iceServers: RTCIceServer[] }>('/api/rtc/config').then(must('/api/rtc/config', (j) => isObj(j) && Array.isArray(j.iceServers))).catch(() => ({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] as RTCIceServer[] })),

  // -- progress, rewards, plan --
  progress: () => get<Progress>('/api/progress').then(must('/api/progress', isProgress)).then(sameAccount(keepProgress)),
  /** Register the start of a quiz / game. The ticket goes into the final `track`; without one the result earns nothing. '' when the server cannot be reached. */
  startGame: (gameId: string, difficulty: Difficulty) => post<{ ticket: string }>('/api/progress/start', { gameId, difficulty }).then((j) => (typeof j.ticket === 'string' ? j.ticket : '')).catch(() => ''),
  /** Report finished learning activity. The server decides the XP. Returns null when offline (nothing is earned). */
  track: (e: Omit<ProgressEvent, 'id'> & { id?: string }) => post<EventResult>('/api/progress/event', { ...e, id: e.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }).then(must('/api/progress/event', isResult)).then(tidyResult).then(sameAccount((r) => { keepProgress(r.progress); return r; })).catch(() => null),
  /** `track` for an event that is kept and retried (lib/owed.ts): null = the server was not reached or is busy (send it again later), 'rejected' = the server refused the event itself (do not send it again). */
  trackOrRetry: (e: ProgressEvent) => post<EventResult>('/api/progress/event', e).then(must('/api/progress/event', isResult)).then(tidyResult).then(sameAccount((r) => { keepProgress(r.progress); return r; })).catch((err) => (err instanceof ApiError && err.status >= 400 && err.status < 500 && ![401, 404, 408, 429].includes(err.status) ? 'rejected' as const : null)),
  /** One-time upload of XP earned before server-side progress existed. */
  importProgress: (xp: number, streak: number) => post<Progress>('/api/progress/import', { xp, streak }).then(must('/api/progress/import', isProgress)).then(sameAccount((p) => { useStore.getState().set({ xpImported: true }); return keepProgress(p); })).catch(() => null),
  leaderboard: (range: 'week' | 'all') => get<{ top: LeaderRow[]; me: LeaderRow | null }>(`/api/leaderboard?range=${range}`).then(must('/api/leaderboard', (j) => isObj(j) && Array.isArray(j.top))).then((j) => ({ top: (j.top as unknown[]).map(rowOf).filter((r): r is LeaderRow => !!r), me: rowOf(j.me) })),
  billing: () => get<Billing>('/api/billing').then(must('/api/billing', isBilling)),
  verifyPlay: (productId: string, purchaseToken: string) => post<Billing>('/api/billing/play/verify', { productId, purchaseToken }).then(must('/api/billing/play/verify', isBilling)),
  plan: () => get<{ plan: Plan }>(`/api/plan?uiLang=${tutorProfile().uiLang}`).then(must('/api/plan', isObj)).then((j) => j.plan),
  refreshPlan: () => post<{ plan: Plan }>('/api/plan/refresh', { profile: tutorProfile() }).then((j) => j.plan),
  planDone: (day: number) => post<{ plan: Plan }>('/api/plan/done', { day, uiLang: tutorProfile().uiLang }).then((j) => j.plan),

  // -- tutor voices --
  voices: () => get<{ voices: TutorVoice[] }>('/api/voices').then(must('/api/voices', (j) => isObj(j) && Array.isArray(j.voices))).then((j) => (j.voices as unknown[]).map(voiceRow).filter((v): v is TutorVoice => !!v)),
  /** Send a 6-digit sign-in code by SMS to a 10-digit Indian mobile number. `devCode` is present only on a local dev server with no SMS key. */
  /** `bind: true` asks the server to tie the code to this request: it then answers with a `sid` that must be sent back on verify. An older server ignores `bind` and returns no `sid`. */
  sendOtp: (mobile: string) => post<{ ok: true; resendIn: number; devCode?: string; sid?: string }>('/api/auth/otp/send', { mobile, bind: true }),
  /** Check the code. Returns the session token (store it with `set({ token })`) and the user. Throws ApiError (code WRONG_CODE / EXPIRED / TOO_MANY). */
  verifyOtp: (mobile: string, code: string, sid?: string, consents?: ConsentFlags) => post<{ token: string; user: AuthUser; consents?: ConsentFlags }>('/api/auth/otp/verify', { mobile, code, ...(sid ? { sid } : {}), ...(consents ? { consents } : {}) }).then(must('/api/auth/otp/verify', (j) => isObj(j) && typeof j.token === 'string' && !!j.token && isObj(j.user) && typeof j.user.mobile === 'string')),
  /** The learner's saved document (cloud saving). `rev` 0 and `data` null = nothing saved yet. An older server answers 404 (ApiError). */
  getUserData: () => get<{ rev: number; updatedAt: number; data: Record<string, unknown> | null }>('/api/me/data')
    .then(must('/api/me/data', (j) => isObj(j) && typeof j.rev === 'number' && Number.isFinite(j.rev) && (j.data === null || j.data === undefined || isObj(j.data))))
    .then((j) => ({ rev: j.rev, updatedAt: fin(j.updatedAt), data: isObj(j.data) ? j.data : null })),
  /** Save the document. Resolves `{ ok: true, rev }`, or `{ conflict: true, ... }` with the server's current copy when `baseRev` was out of date (HTTP 409). Other failures (413 TOO_BIG, 429, no connection, an older server) reject with ApiError. */
  putUserData: async (baseRev: number, data: Record<string, unknown>): Promise<{ ok: true; rev: number; updatedAt: number } | { conflict: true; rev: number; updatedAt: number; data: Record<string, unknown> | null }> => {
    const url = '/api/me/data';
    const auth = authHeaders();
    const r = await timedFetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify({ baseRev, data }) });
    if (r.status === 401) expiredIf(auth);
    if (r.status === 409) {
      const b = await r.json().catch(() => undefined) as unknown;
      noteServer(false);
      if (!isObj(b) || typeof b.rev !== 'number') throw new ApiError(url, 409, { error: 'BAD_ANSWER' });
      return { conflict: true, rev: b.rev, updatedAt: fin(b.updatedAt), data: isObj(b.data) ? b.data : null };
    }
    const j = await answer<{ rev?: unknown; updatedAt?: unknown }>(url, r, auth);
    if (!isObj(j) || typeof j.rev !== 'number') throw new ApiError(url, 200, { error: 'BAD_ANSWER' });
    return { ok: true, rev: j.rev, updatedAt: fin(j.updatedAt) };
  },
  /** Save the display name on the account. */
  saveProfile: (p: { name?: string }) => post<{ ok: true }>('/api/auth/profile', p).catch(() => null),
  signOut: () => post<{ ok: true }>('/api/auth/signout', {}).catch(() => null),
  /** Delete this account and everything the server keeps for it (HTTP 200 = done; the token is dead afterwards). Throws ApiError on any failure (status 0 = no answer). */
  deleteAccount: async (): Promise<void> => {
    const auth = authHeaders();
    const r = await timedFetch('/api/account/delete', { method: 'POST', headers: auth });
    if (r.status === 401) expiredIf(auth);
    if (r.status !== 200) throw new ApiError('/api/account/delete', r.status, null);
  },

  /**
   * FEAT-021: one AI-written beginner lesson (`POST /api/course/lesson`, `ms` default 25 s). Never throws. `lesson` is NOT checked
   * here (course/loader.ts runs validateFill). reason: the server's AI_FAILED / REFUSED / OFF, or LIMIT (429),
   * OFFLINE (no answer), BAD_ANSWER, HTTP_<status>; OLD_SERVER = the server has no such route (404).
   */
  courseLesson: async (lang: string, explain: string, lessonId: string, ms = 25000): Promise<{ ok: true; lesson: LessonFill; cached: boolean } | { ok: false; reason: string }> => {
    const url = '/api/course/lesson'; const auth = authHeaders();
    let r: Response;
    try { r = await timedFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify({ lang, explain, lessonId }) }, ms); }
    catch { return { ok: false, reason: 'OFFLINE' }; }
    if (r.status === 401) expiredIf(auth);
    if (r.status === 404) return { ok: false, reason: 'OLD_SERVER' };
    if (r.status === 429) return { ok: false, reason: 'LIMIT' };
    if (!r.ok) return { ok: false, reason: `HTTP_${r.status}` };
    const j = await r.json().catch(() => null) as unknown;
    if (!isObj(j)) return { ok: false, reason: 'BAD_ANSWER' };
    if (j.ok === true && isObj(j.lesson)) return { ok: true, lesson: j.lesson as unknown as LessonFill, cached: j.cached === true };
    return { ok: false, reason: typeof j.reason === 'string' && /^[A-Z_]{1,24}$/.test(j.reason) ? j.reason : 'BAD_ANSWER' };
  },

  health: () => timedFetch('/api/health', {}).then((r) => r.json() as Promise<{ ok: boolean; llm: boolean; stt: boolean; mithi: boolean }>).catch(() => ({ ok: false, llm: false, stt: false, mithi: false })),

  /** Tutor turn. `mode` e.g. 'chat' | 'scenario' | 'story' | 'assessment' | 'game'; `context` = extra instructions for this mode. */
  chat: (messages: Turn[], companion: Companion, opts: { mode?: string; context?: string; missions?: string[]; missionsDone?: boolean[] } = {}) =>
    post<ChatReply>('/api/chat', { messages: messages.map((m) => ({ role: m.role, content: m.content })), companion: { name: companion.name, role: companion.role, personality: companion.personality }, voice: voiceOf(companion), profile: tutorProfile(), mode: opts.mode || 'chat', context: opts.context || '', ...(opts.missions?.length ? { missions: opts.missions, missionsDone: opts.missionsDone } : {}) }),

  /** Speech → text. `lang` is an ISO code or 'auto'. Returns '' on failure. */
  stt: async (audio: Blob, lang: string, prompt?: string): Promise<string> => api.sttStrict(audio, lang, prompt).catch(() => ''),
  /** Like `stt`, but a call that failed throws ApiError, so "nothing was understood" ('') can be told apart from "the speech service was not reached". */
  sttStrict: async (audio: Blob, lang: string, prompt?: string): Promise<string> => (await api.sttScored(audio, lang, '', prompt)).text,
  /**
   * FEAT-022: speech -> text plus how sure the speech service was about each word. With a `target` (the sentence the learner
   * was asked to say) also `pron`: every target word graded 0 good / 1 unclear / 2 wrong or missing, from what was HEARD.
   * The word sureness of every answer is kept for a short while (`heardOf`), so the talk analysis can be measured too.
   * Throws ApiError like sttStrict.
   */
  sttScored: async (audio: Blob, lang: string, target = '', prompt?: string): Promise<SttScored> => {
    const fd = new FormData();
    fd.append('audio', audio, 'speech.webm'); fd.append('lang', lang); fd.append('detail', '1');
    if (prompt) fd.append('prompt', prompt);
    if (target) fd.append('target', target.slice(0, 300));
    const r = await timedFetch('/api/stt', { method: 'POST', headers: authHeaders(), body: fd });
    const j = await answer<{ text?: unknown; words?: unknown; pron?: unknown; receipt?: unknown }>('/api/stt', r);
    const text = typeof j?.text === 'string' ? j.text : '';
    const words = cleanHeard(j?.words);
    if (text.trim() && words.length) rememberHeard(text.trim(), words);
    return { text, words, pron: cleanPron(j?.pron), ...(typeof j?.receipt === 'string' && j.receipt ? { receipt: j.receipt } : {}) };
  },

  /** `degraded: true` (and no level) = the level could not be worked out right now. */
  assess: (transcript: Turn[]) => post<Partial<Dna> & { degraded?: boolean }>('/api/assess', { transcript, profile: tutorProfile() }),
  /** FEAT-022: `clarity` = the measured word sureness of each learner turn this phone still has (numbers and words, never audio). */
  analyze: (transcript: Turn[], seconds: number) => post<Analysis>('/api/analyze', { transcript, seconds, profile: tutorProfile(), clarity: transcript.filter((t) => t.role === 'user').map((t) => heardOf(t.content) ?? []).filter((w) => w.length) }),
  explain: (p: { correction?: Correction | null; lastUser?: string; lastTutor?: string }) => post<Explain>('/api/explain', { ...p, profile: tutorProfile() }),
  /** Free-form JSON generation for games / stories. Returns null if the model failed. */
  generate: async <T = unknown>(system: string, user: string, temperature = 0.8, cache?: 'dict'): Promise<T | null> => {
    // cache: 'dict' = a dictionary word lookup the server may share between learners (never for games, coaching or personal text)
    try { const j = await post<{ ok: boolean; data: T | null }>('/api/generate', cache ? { system, user, temperature, cache } : { system, user, temperature }); return j.data; } catch { return null; }
  },
};

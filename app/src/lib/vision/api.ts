// Smart Vision: the calls to the server (server/learning/vision/), which parts the server has switched on, and the few things kept on the phone
// (the object word list and the daily mission). A photo is never kept: it lives in memory while the screen shows it.
import { create } from 'zustand';
import { ApiError, api, timedFetch } from '@/lib/api';
import { authHeaders } from '@/lib/config';
import { AGE_BLOCKS, applyAgeBlock } from '@/lib/age';

export interface VisionObject { name: string; meanings: Record<string, string>; box: [number, number, number, number] | null; confidence: number; category?: string; parts?: string[]; example?: string }
/** The explanation of a word (and of the parts that were asked). `help` is the same in the learner's explain language. */
export interface Lesson { what: string; purpose: string; uses: string[]; features: string[]; working: string; help?: { what: string; purpose: string; uses?: string[]; features?: string[]; working: string }; partLinks: { name: string; meaning: string; job: string }[] }
export interface AskTurn { role: 'you' | 'bolo'; text: string; explainLine?: string; say?: string }
export interface AskReply { reply?: string; explainLine?: string; say?: string; suggestions?: string[]; left?: number; refused?: Refusal; paused?: Pause }
/** Set when the server refused the photo (or the camera is paused). No names come with it. */
export type Refusal = 'adult' | 'child' | 'violence' | 'person' | 'document' | 'paused';
/** until = null: no end time, a person at Bolo lifts it. */
export interface Pause { until: string | null }
export interface VisionResult { objects: VisionObject[]; scene?: string; refused?: Refusal; paused?: Pause }
export interface VisionStatus { on: boolean; provider: 'pending' | 'ready'; state: 'PENDING' | 'READY'; reason: string; message?: string; limits: { maxBytes: number; types: string[]; maxEdge: number }; consentRequired: boolean; consented?: boolean; paused?: Pause; left?: { scan: number; ask: number }; askPerPhoto?: number }
/** Why a scan failed, in the words the screen needs. 'pending' = the server says there is no provider (go to the pending card). */
export type ScanProblem = 'consent' | 'pending' | 'limit' | 'budget' | 'bad' | 'big' | 'fail' | 'offline' | 'other';

const json = async (r: Response) => ((await r.json().catch(() => null)) ?? null) as { error?: string } | null;

export async function getStatus(): Promise<VisionStatus> {
  const url = '/api/vision/status';
  const r = await timedFetch(url, { headers: authHeaders() }, 15000);
  const data = await json(r);
  if (r.status === 403 && data?.error && (AGE_BLOCKS as readonly string[]).includes(data.error)) applyAgeBlock(data.error);
  if (!r.ok) throw new ApiError(url, r.status, data);
  return data as unknown as VisionStatus;
}

/**
 * Sends one resized JPEG. The languages go in the query (a custom header would need a cross-origin preflight the server does not answer).
 * Only call this when getStatus() said READY: in PENDING nothing is uploaded.
 */
export async function scanPhoto(jpeg: Blob, lang: string, explain: string): Promise<VisionResult> {
  const url = `/api/vision/scan?lang=${encodeURIComponent(lang)}&explain=${encodeURIComponent(explain)}`;
  const r = await timedFetch(url, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', ...authHeaders() }, body: jpeg }, 45000);
  const data = await json(r);
  if (r.status === 403 && data?.error && (AGE_BLOCKS as readonly string[]).includes(data.error)) applyAgeBlock(data.error);
  if (!r.ok) throw new ApiError(url, r.status, data);
  const d = data as unknown as VisionResult | null;
  if (!d || !Array.isArray(d.objects)) throw new ApiError(url, r.status, { error: 'BAD_ANSWER' });
  return d;
}

/** A JSON call to one of the vision routes. */
async function send<T>(url: string, body: unknown, ms: number): Promise<T> {
  const r = await timedFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) }, ms);
  const data = await json(r);
  if (r.status === 403 && data?.error && (AGE_BLOCKS as readonly string[]).includes(data.error)) applyAgeBlock(data.error);
  if (!r.ok) throw new ApiError(url, r.status, data);
  return data as unknown as T;
}

export async function getLesson(o: VisionObject, lang: string, explain: string): Promise<Lesson> {
  const url = '/api/vision/lessons';
  const d = await send<{ lesson?: Lesson }>(url, { name: o.name, category: o.category, parts: o.parts, lang, explain }, 30000);
  if (!d?.lesson?.what) throw new ApiError(url, 200, { error: 'BAD_ANSWER' });
  return d.lesson;
}

/** "This is wrong": counted on the shared word, nothing about the learner is kept. */
export const reportWrong = (o: VisionObject, lang: string) => send<{ ok: boolean }>('/api/vision/wrong', { name: o.name, category: o.category, lang }, 15000);

const base64Of = (b: Blob) => new Promise<string>((ok, no) => {
  const f = new FileReader();
  f.onload = () => ok(String(f.result).split(',')[1] || ''); f.onerror = () => no(f.error);
  f.readAsDataURL(b);
});

/** A question about the photo that was just scanned (the same JPEG: the server only answers about a photo it has scanned). */
export async function askPhoto(jpeg: Blob, q: { object: string; question: string; history: AskTurn[]; lang: string; explain: string }): Promise<AskReply> {
  const history = q.history.slice(-8).map((t) => ({ role: t.role, text: t.text }));
  return send<AskReply>('/api/vision/ask', { ...q, history, image: await base64Of(jpeg) }, 45000);
}

export type AskProblem = 'words' | 'consent' | 'scan' | 'photo' | 'limit' | 'budget' | 'fail' | 'offline' | 'other';
export function askProblemOf(e: unknown): AskProblem {
  if (e instanceof ApiError && e.code === 'BAD_WORDS') return 'words';
  if (e instanceof ApiError && e.status === 409) return 'scan';
  if (e instanceof ApiError && e.status === 429 && e.code === 'PHOTO_LIMIT') return 'photo';
  const p = problemOf(e);
  return p === 'consent' || p === 'limit' || p === 'budget' || p === 'fail' || p === 'offline' ? p : 'other';
}

export function problemOf(e: unknown): ScanProblem {
  if (!(e instanceof ApiError)) return 'other';
  if (e.status === 0) return 'offline';
  if (e.status === 403 && e.code === 'VISION_CONSENT') return 'consent';
  if (e.status === 503 && e.code === 'VISION_PENDING') return 'pending';
  if (e.status === 429) return e.code === 'BUDGET' ? 'budget' : 'limit';
  if (e.status === 413) return 'big';
  if (e.status === 400 || e.status === 415) return 'bad';
  if (e.status === 502 || e.status === 503) return 'fail';
  return 'other';
}

// ------------------------------------------------------------------ which parts the server has switched on (GET /api/features, no sign-in needed)
interface FlagState { known: boolean; on: boolean; provider: 'pending' | 'ready'; at: number; load: (force?: boolean) => Promise<void> }
/** Unknown until the first answer; an older server (404) or no answer = off, so the tile stays hidden. */
export const useVisionFlag = create<FlagState>((set, get) => ({
  known: false, on: false, provider: 'pending', at: 0,
  load: async (force = false) => {
    if (!force && get().known && Date.now() - get().at < 10 * 60000) return;
    try {
      const r = await timedFetch('/api/features', {}, 10000);
      const d = (await r.json().catch(() => null)) as { vision?: { on?: boolean; provider?: string } } | null;
      if (!r.ok) throw new ApiError('/api/features', r.status, null);
      set({ known: true, on: d?.vision?.on === true, provider: d?.vision?.provider === 'ready' ? 'ready' : 'pending', at: Date.now() });
    } catch (e) { if (e instanceof ApiError && e.status === 404) set({ known: true, on: false, provider: 'pending', at: Date.now() }); }
  },
}));

// ------------------------------------------------------------------ what stays on the phone
/** The yes (or no) to the camera wording is kept by the server with its version and time; the phone keeps nothing. Throws when not saved. */
export const saveCameraConsent = (granted: boolean) => api.setConsents({ vision: granted }, 'camera');

/** An object the learner scanned. Words only; never a photo, never where it was. */
export interface LibItem { name: string; meaning: string; lang: string; at: number; saved: boolean }
const LIB = 'bolo-vision-library';
const MAX_LIB = 200;
export const library = {
  list: (): LibItem[] => {
    try {
      const a = JSON.parse(localStorage.getItem(LIB) || '[]') as unknown;
      return Array.isArray(a) ? a.filter((x): x is LibItem => !!x && typeof (x as LibItem).name === 'string' && typeof (x as LibItem).at === 'number').slice(0, MAX_LIB) : [];
    } catch { return []; }
  },
  write: (items: LibItem[]) => { try { localStorage.setItem(LIB, JSON.stringify(items.slice(0, MAX_LIB))); } catch { /* full or private: the list is only a convenience */ } },
  /** Adds scanned objects; a word already listed (same language) only moves to the top. */
  add: (items: { name: string; meaning: string; lang: string }[]) => {
    const cur = library.list();
    for (const it of items) {
      const k = it.name.trim().toLowerCase();
      if (!k) continue;
      const at = Date.now();
      const i = cur.findIndex((x) => x.name.toLowerCase() === k && x.lang === it.lang);
      if (i >= 0) { const old = cur.splice(i, 1)[0]; cur.unshift({ ...old, meaning: it.meaning || old.meaning, at }); }
      else cur.unshift({ name: it.name.trim(), meaning: it.meaning, lang: it.lang, at, saved: false });
    }
    library.write(cur);
  },
  markSaved: (name: string, lang: string) => {
    const k = name.trim().toLowerCase();
    library.write(library.list().map((x) => (x.name.toLowerCase() === k && x.lang === lang ? { ...x, saved: true, at: Date.now() } : x)));
  },
  remove: (name: string, lang: string) => { const k = name.trim().toLowerCase(); library.write(library.list().filter((x) => !(x.name.toLowerCase() === k && x.lang === lang))); },
  clear: () => library.write([]),
};

// ------------------------------------------------------------------ the daily object mission (a prompt per day; done when a word was saved today)
export const MISSION_COUNT = 7;
const dayStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
/** 0..6, the same all day, a new one each day. */
export const missionIndex = (now = Date.now()) => Math.floor(dayStart(now) / 86400000) % MISSION_COUNT;
export const missionDone = (items: LibItem[], now = Date.now()): boolean => items.some((x) => x.saved && x.at >= dayStart(now));

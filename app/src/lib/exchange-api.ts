// Human Language Exchange client (contract 8.6, milestone M10): profile, matches, invitations, topic cards, hints, session report, rating, appeals.
// Shapes follow the REAL server (server/learning/exchange/*.js). Mobile numbers never arrive here: people are shown by nickname and the public `uid`.
// Own request helper (same timeout, auth header, 401 and age handling as learning-api.ts); `LearningError` and `problemOf` are reused from there.
import { useEffect, useState, useCallback } from 'react';
import { timedFetch } from '@/lib/api';
import { tutorProfile } from '@/lib/store';
import { authHeaders, sessionExpired } from '@/lib/config';
import { AGE_BLOCKS, applyAgeBlock } from '@/lib/age';
import { LearningError, codeOf, problemOf, useLearningFlags } from '@/lib/learning-api';

export { codeOf, problemOf, LearningError };

export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export const GOALS = ['daily', 'travel', 'work', 'study', 'confidence'] as const;
export const CALL_PREFS = ['voice', 'video', 'either'] as const;
export const HINTS_PREFS = ['off', 'private', 'end'] as const;
export const SESSION_MINUTES = [15, 25] as const;
export const TOPIC_CODES = ['intro', 'family', 'food', 'travel', 'work', 'hobbies', 'city', 'goals'] as const;
/** The 16 app languages the server accepts for an exchange profile (server/learning/exchange/core.js). */
export const EX_LANGS = ['en', 'hi', 'es', 'fr', 'de', 'ja', 'ko', 'ar', 'ta', 'te', 'bn', 'mr', 'kn', 'gu', 'ml', 'pa'] as const;

export type Level = (typeof LEVELS)[number];
export type Goal = (typeof GOALS)[number];
export type CallPref = (typeof CALL_PREFS)[number];
export type HintsPref = (typeof HINTS_PREFS)[number];

export interface XProfile {
  enabled: boolean; nativeLang: string; targetLang: string; selfLevel: Level | null; aiLevel: string | null; goal: Goal; callPref: CallPref;
  sessionMin: 15 | 25; topics: string[]; hintsPref: HintsPref; pausedUntil: string | null;
}
export interface Slot { dow: number; startMin: number; endMin: number }
export type EligibleWhy = 'NO_COMMUNITY_PROFILE' | 'NOT_ADULT' | 'SUSPENDED' | 'CALLS_OFF' | string;
export interface XProfileAnswer { profile: XProfile; availability: Slot[]; eligible: { ok: boolean; why?: EligibleWhy } }
export type ProfileChange = Partial<Omit<XProfile, 'aiLevel'>> & { availability?: Slot[] };

export interface XMatch {
  uid: string; nickname: string; avatar: string; nativeLang: string; targetLang: string; level: string; topicsShared: string[];
  overlap: { now: boolean; slots: Slot[] }; reasons: string[]; onlineNow: boolean;
}
export type InvStatus = 'pending' | 'ready' | 'declined' | 'expired' | 'cancelled' | 'started' | 'completed' | 'failed';
export interface XInvitation {
  id: number; otherUid: string; nickname: string; status: InvStatus; topicCode: string | null; reasons: string[]; expiresAt: string | null; role: 'inviter' | 'invitee';
}
export interface TopicCard { topic: string; title: string; band?: string; openers: string[]; questions: string[]; vocab: { text: string; meaning: string }[]; roleSwap?: PlanSegment[] }
export interface PlanSegment { key: 'warmup' | 'first' | 'second' | 'wrapup' | string; minutes: number; startSec: number; practiser: 'a' | 'b' | null; speak: string | null }
export interface Plan { sessionMin: number; totalSec: number; segments: PlanSegment[] }
export interface Hint { text: string; kind: 'phrase' | 'question' | 'vocab' }
export interface HintsAnswer { hints: Hint[]; source: 'library' | 'ai'; deferred?: boolean }
export interface SessionReport {
  callId: string; topic: string | null; seconds: number; talkShare: { you: number; partner: number } | null; turns: number; wordsSaved: number;
  corrections: { wrong: string; right: string }[]; captionsOn: boolean; nextLesson: { route: string }; rating: number | null;
}
export interface BlockedPerson { uid: string; username: string; avatar: string }

const call = async <T>(method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown, ms = 15000): Promise<T> => {
  const auth = authHeaders();
  const init: RequestInit = method === 'GET' ? { headers: auth } : { method, headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body ?? {}) };
  const r = await timedFetch(url, init, ms);
  if (r.status === 401 && auth.Authorization && auth.Authorization === authHeaders().Authorization) sessionExpired();
  const data = (await r.json().catch(() => undefined)) as (Record<string, unknown> & { error?: string }) | undefined;
  if (r.status === 403 && data?.error && (AGE_BLOCKS as readonly string[]).includes(data.error) && auth.Authorization && auth.Authorization === authHeaders().Authorization) applyAgeBlock(data.error);
  if (!r.ok) throw new LearningError(url, r.status, data ?? null);
  if (data === undefined) throw new LearningError(url, r.status, { error: 'BAD_ANSWER' });
  return data as T;
};
const e = encodeURIComponent;
/** Which language server-written text (word meanings, AI hints) is read in. Language codes only. */
const langs = () => { const p = tutorProfile(); return { uiLang: p.uiLang, explainLang: p.explainLang }; };

export const exchangeApi = {
  profile: () => call<XProfileAnswer>('GET', '/api/exchange/profile'),
  saveProfile: (b: ProfileChange) => call<XProfileAnswer>('PUT', '/api/exchange/profile', b),
  matches: (limit = 10) => call<{ matches: XMatch[]; cursor: string | null }>('GET', `/api/exchange/matches?limit=${limit}`),
  invite: (toUid: string, mode: 'now' | '24h', topicCode?: string) => call<{ invitation: { id: number; status: 'pending'; expiresAt: string } }>('POST', '/api/exchange/invitations', { toUid, mode, ...(topicCode ? { topicCode } : {}) }),
  invitations: (box: 'in' | 'out') => call<{ invitations: XInvitation[] }>('GET', `/api/exchange/invitations?box=${box}`),
  accept: (id: number) => call<{ invitation: { status: 'ready'; expiresAt: string }; join: { wsFrame: 'xjoin'; invitationId: number } }>('POST', `/api/exchange/invitations/${id}/accept`),
  decline: (id: number) => call<{ ok: boolean }>('POST', `/api/exchange/invitations/${id}/decline`),
  cancel: (id: number) => call<{ ok: boolean }>('POST', `/api/exchange/invitations/${id}/cancel`),
  topics: () => call<{ lang: string; topics: { code: string; title: string }[] }>('GET', '/api/exchange/topic-cards'),
  topicCard: (topic: string, level?: string, min?: number) => call<TopicCard>('GET', `/api/exchange/topic-cards?topic=${e(topic)}${level ? `&level=${e(level)}` : ''}${min ? `&min=${min}` : ''}&${new URLSearchParams(langs())}`),
  hints: (b: { callId: string; level?: string; topicCode?: string | null; lastSegment?: string; ai?: boolean }) => call<HintsAnswer>('POST', '/api/exchange/hints', { ...b, ...langs() }),
  /** The private report of the person's own lines (built on the first ask; 404 when captions were never on). Failure is not an error for the screen. */
  callReport: (callId: string, native: string) => call<{ status: string; report: unknown }>('GET', `/api/calls/${e(callId)}/report?native=${e(native)}`, undefined, 45000),
  report: (callId: string) => call<SessionReport>('GET', `/api/exchange/sessions/${e(callId)}/report`),
  rate: (callId: string, rating: number, wantAgain: boolean) => call<{ ok: boolean }>('POST', `/api/exchange/sessions/${e(callId)}/rating`, { rating, wantAgain }),
  appeal: (text: string) => call<{ ok: boolean; caseId: number }>('POST', '/api/exchange/appeals', { text }),
  blocked: () => call<{ blocked: BlockedPerson[] }>('GET', '/api/blocks'),
  unblock: (uid: string) => call<{ ok: boolean }>('POST', '/api/blocks/remove', { uid }),
};

// ------------------------------------------------------------------ the feature gate (GET /api/features, `exchange`)
export type XGate = { state: 'loading' } | { state: 'on' } | { state: 'off'; reason: string } | { state: 'error' };
/** `on` only when the server said exchange is on. An older server (no `exchange` key) counts as off, so the entry stays hidden. */
export function useExchangeGate(): XGate & { retry: () => void } {
  const features = useLearningFlags((s) => s.features);
  const known = useLearningFlags((s) => s.known);
  const [failed, setFailed] = useState(false);
  const retry = useCallback(() => { setFailed(false); void useLearningFlags.getState().load(true).then((f) => { if (!f) setFailed(true); }); }, []);
  useEffect(() => { void useLearningFlags.getState().load().then((f) => { if (!f) setFailed(true); }); }, []);
  if (features) return features.exchange.on ? { state: 'on', retry } : { state: 'off', reason: features.exchange.reason || 'OFF_BY_SWITCH', retry };
  if (failed || (known && !features)) return { state: 'error', retry };
  return { state: 'loading', retry };
}
/** For the entry card: true only when the server has said exchange is on (never true while unknown). */
export const useExchangeOn = (): boolean => {
  const on = useLearningFlags((s) => s.features?.exchange.on === true);
  useEffect(() => { void useLearningFlags.getState().load(); }, []);
  return on;
};

/** Nobody shows an invitation or a match for longer than it lives: "in 12 min" / "in 5 h", or '' when it is over. */
export function leftText(iso: string | null, now = Date.now()): { n: number; unit: 'min' | 'h' } | null {
  if (!iso) return null;
  const ms = Date.parse(iso) - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return ms < 3600000 ? { n: Math.max(1, Math.round(ms / 60000)), unit: 'min' } : { n: Math.round(ms / 3600000), unit: 'h' };
}

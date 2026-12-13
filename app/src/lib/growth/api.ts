// Phase 4 growth: the calls to the server (server/growth/*) and which features the server has switched on.
import { uiLangOf } from '@/lib/i18n';
import { create } from 'zustand';
import { ApiError, timedFetch } from '@/lib/api';
import { authHeaders } from '@/lib/config';
import { AGE_BLOCKS, applyAgeBlock } from '@/lib/age';
import { useStore, type Turn } from '@/lib/store';

export interface GrowthFlags { certs: boolean; tracks: boolean; friends: boolean }
export interface Cert { id: string; level: string; levelName: string; score: number; skills: Record<'speaking' | 'listening' | 'grammar' | 'vocabulary' | 'pronunciation', number>; lang: string; confidence: number; date: string; url: string }
export interface Quest { week: string; days: number; daysGoal: number; xp: number; xpGoal: number; done: boolean; endsIn: number }
export interface Friend { id: string; name: string; avatar: string; streak: number; weekXp: number; since: number; shared: { streak: number; best: number; todayMe: boolean; todayThem: boolean }; quest: Quest; questsDone: number }
export interface InvitePreview { from: { name: string; avatar: string }; already: boolean; problem?: string }
export interface Band { band: number; low: number; high: number; criteria: { fluency: number; lexical: number; grammar: number; pronunciation: number }; tips: string[] }

async function call<T>(url: string, body?: unknown): Promise<T> {
  const auth = authHeaders();
  const r = await timedFetch(url, body === undefined ? { headers: auth } : { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body) }, url === '/api/track/band' ? 45000 : 15000);
  const data = await r.json().catch(() => undefined) as { error?: string } | undefined;
  if (r.status === 403 && data?.error && (AGE_BLOCKS as readonly string[]).includes(data.error)) applyAgeBlock(data.error);
  if (!r.ok) throw new ApiError(url, r.status, data ?? null);
  if (data === undefined) throw new ApiError(url, r.status, { error: 'BAD_ANSWER' });
  return data as T;
}

export const growthApi = {
  flags: () => call<GrowthFlags>('/api/growth'),
  cert: () => call<{ cert: Cert | null; name: string; canIssue: boolean }>('/api/cert'),
  issueCert: () => call<{ cert: Cert }>('/api/cert/issue', {}),
  friends: () => call<{ friends: Friend[]; max: number }>('/api/friends'),
  invite: () => call<{ code: string; url: string; expiresAt: number }>('/api/friends/invite', {}),
  preview: (code: string) => call<InvitePreview>(`/api/friends/invite/${encodeURIComponent(code)}`),
  accept: (code: string) => call<{ ok: true; already: boolean; friends: Friend[] }>('/api/friends/accept', { code }),
  remove: (id: string) => call<{ ok: true; friends: Friend[] }>('/api/friends/remove', { id }),
  band: (transcript: Turn[]) => call<Band | { degraded: true }>('/api/track/band', { transcript: transcript.map(({ role, content }) => ({ role, content })), uiLang: uiLangOf(useStore.getState()) }),
};

/** The server's switches. Unknown until the first answer; an older server (404) or no answer = everything off. */
interface FlagState extends GrowthFlags { known: boolean; at: number; load: (force?: boolean) => Promise<void> }
export const useGrowth = create<FlagState>((set, get) => ({
  certs: false, tracks: false, friends: false, known: false, at: 0,
  load: async (force = false) => {
    if (!force && get().known && Date.now() - get().at < 10 * 60000) return;
    try { const f = await growthApi.flags(); set({ certs: f.certs === true, tracks: f.tracks === true, friends: f.friends === true, known: true, at: Date.now() }); }
    catch (e) { if (e instanceof ApiError && e.status === 404) set({ certs: false, tracks: false, friends: false, known: true, at: Date.now() }); }
  },
}));

/** A friend invite opened before sign-in or setup: kept here and opened once the learner reaches Home. */
const PENDING = 'bolo-pending-invite';
export const pendingInvite = {
  get: (): string => { try { return localStorage.getItem(PENDING) || ''; } catch { return ''; } },
  set: (code: string) => { try { localStorage.setItem(PENDING, code); } catch { /* private mode: the link can be opened again */ } },
  clear: () => { try { localStorage.removeItem(PENDING); } catch { /* ignore */ } },
};

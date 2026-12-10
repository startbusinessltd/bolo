// Crash-safe draft of a running Live call. It stays on this phone only (nothing here talks to the server): written after
// each turn, removed when the call ends normally. If the app was killed mid-call, the draft is saved into history once on
// the next start, the same way an ended call is. Pure, with type-only imports (qa/v18-call-draft.mjs).
import type { Session, Turn } from './store';

/** A `bolo-` key: clearAccount (sign-out, another number, erased account) wipes it; store.reset() does too. */
export const DRAFT_KEY = 'bolo-calldraft';
export const DRAFT_TURNS = 200;
export const DRAFT_CHARS = 60000;
const TURN_CHARS = 2000;

export type TalkInfo = Pick<Session, 'id' | 'companionId' | 'topic' | 'kind' | 'scenario' | 'missions'>;
export interface CallDraft extends TalkInfo { owner: string; date: number; seconds: number; transcript: Turn[]; }
type Box = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const box = (): Box | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

/** Which account a draft belongs to ('' = nobody: then nothing is saved). A hash, so the number is not stored again. */
export function ownerKey(s: { token: string; phone: string; uid: string }): string {
  const who = s.phone || s.uid;
  if (!s.token || !who) return '';
  let h = 5381; for (let i = 0; i < who.length; i++) h = ((h * 33) ^ who.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** A talk counts once the tutor has answered the learner at least once (a line that never got an answer is not a talk). */
export const wasTalk = (turns: Turn[]) => turns.some((t, i) => t.role === 'assistant' && turns.slice(0, i).some((u) => u.role === 'user'));

/** The history entry of a finished talk. One place, so an ended call and a recovered one are the same. */
export function talkSession(info: TalkInfo, transcript: Turn[], seconds: number, date: number): Session {
  return { id: info.id, date, seconds, companionId: info.companionId, topic: info.topic, kind: info.kind, ...(info.scenario ? { scenario: info.scenario, missions: info.missions ?? [] } : {}), transcript, xp: seconds >= 30 ? Math.round((seconds / 60) * 5) + 10 : 0 };   // this phone's estimate only (the server gives nothing under 30 s)
}

/** The newest turns that fit the caps. */
export function capTurns(turns: Turn[]): Turn[] {
  const out = turns.slice(-DRAFT_TURNS).map((t) => (t.content.length > TURN_CHARS ? { ...t, content: t.content.slice(0, TURN_CHARS) } : t));
  const sizes = out.map((t) => JSON.stringify(t).length);
  let total = sizes.reduce((a, b) => a + b, 0), from = 0;
  while (total > DRAFT_CHARS && from < out.length - 2) total -= sizes[from++];
  return out.slice(from);
}

let running = '';   // the call going on in this app run: its draft is not a left-over
export function saveDraft(d: CallDraft, store: Box | null = box()) {
  if (!store || !d.owner || !d.transcript.some((t) => t.role === 'user')) return;
  running = d.id;
  try { store.setItem(DRAFT_KEY, JSON.stringify({ ...d, transcript: capTurns(d.transcript) })); } catch { /* storage full or off */ }
}
export function clearDraft(store: Box | null = box()) {
  running = '';
  try { store?.removeItem(DRAFT_KEY); } catch { /* storage off */ }
}

/** A saved draft is only trusted field by field; null = none or damaged. */
export function readDraft(store: Box | null = box()): CallDraft | null {
  try {
    const d = JSON.parse(store?.getItem(DRAFT_KEY) || 'null') as CallDraft | null;
    if (!d || typeof d.id !== 'string' || !d.id || typeof d.owner !== 'string' || !d.owner || !Array.isArray(d.transcript)) return null;
    if (!Number.isFinite(d.date) || !Number.isFinite(d.seconds) || d.seconds < 0) return null;
    if (typeof d.companionId !== 'string' || typeof d.topic !== 'string' || (d.kind !== 'chat' && d.kind !== 'scenario')) return null;
    return { ...d, transcript: d.transcript.filter((t) => t && (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string') };
  } catch { return null; }
}

/**
 * Save a left-over draft into history, once. `add` is the store's addSession. A draft of another account, a damaged one
 * and one without an answered learner line are thrown away; a talk already in history is not added again.
 * The draft is removed only after `add`, and the id check covers a kill in between. Returns true when a talk was added.
 */
export function recoverDraft(o: { owner: string; sessions: { id: string }[]; add: (s: Session) => void; store?: Box | null }): boolean {
  const store = o.store === undefined ? box() : o.store;
  if (!o.owner) return false;                                     // nobody is signed in: decide later
  const d = readDraft(store);
  if (d && d.id === running) return false;
  const keep = !!d && d.owner === o.owner && wasTalk(d.transcript) && !o.sessions.some((s) => s.id === d.id);
  if (d && keep) o.add(talkSession(d, d.transcript, d.seconds, d.date));
  clearDraft(store);
  return keep;
}

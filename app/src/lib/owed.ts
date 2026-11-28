// The progress outbox: what the server still owes an answer for. One queue for every kind of progress event
// (session, quiz, game, call, vocab), kept in the persisted store (`store.outbox`).
// Callers use `queueProgress(event)` (also exported from lib/sync.ts): the server's result, or null when it was queued.
// Every event is written to this phone BEFORE it is sent and removed only when the server has answered, so a
// lost connection, a reload or a closed app cannot lose it. It is sent again when the connection is back, when the
// app comes to the front and on the next app start. The server dedupes by event id (and per call), so a repeat is safe.
// Nothing here ever invents XP: the only numbers are the ones the server answers with.
import { api, type EventResult, type ProgressEvent } from './api';
import { useStore, type OutboxItem } from './store';

const MAX_AGE_MS = 7 * 86400000;
const MAX_KEPT = 30;
/** A call the server does not know yet (it may still be ending there, or be restored after a restart) is asked for again this many times. */
const CALL_TRIES = 6;

type Owed = OutboxItem;
export type Settled =
  /** the server answered. `again` = this was not the first try, so `gained: 0` may only mean "already counted" */
  | { state: 'done'; res: EventResult; again: boolean }
  /** not reached (or a call the server does not know yet): kept on this phone and sent again later */
  | { state: 'later' }
  /** the server refused the event itself, or it was given up: nothing more will be sent */
  | { state: 'dropped' };

// The list is cleared with the rest of the account on sign-out (`store.reset`).
const read = (): Owed[] => { const list = useStore.getState().outbox; return Array.isArray(list) ? list.filter((o) => o && o.ev && typeof o.ev.id === 'string' && typeof o.at === 'number') : []; };
const write = (list: Owed[]) => useStore.getState().set({ outbox: list.slice(-MAX_KEPT) });
const drop = (id: string) => write(read().filter((o) => o.ev.id !== id));

type Listener = (id: string, s: Settled) => void;
const listeners = new Set<Listener>();
/** Hear about every answer, also the ones that arrive from a later automatic retry. Returns the unsubscribe. */
export function onOwedSettled(fn: Listener): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
const tell = (id: string, s: Settled) => { listeners.forEach((fn) => { try { fn(id, s); } catch { /* a listener must not stop the queue */ } }); };

const flying = new Map<string, Promise<Settled>>();

/** Remember an event that must reach the server. Safe to call twice with the same id. */
export function owe(ev: ProgressEvent) {
  const list = read();
  if (list.some((o) => o.ev.id === ev.id)) return;
  write([...list, { ev, uid: useStore.getState().uid, at: Date.now(), tries: 0 }]);
}
/** The events still waiting to be accepted by the server (for "will sync" notes). */
export const owedEvents = (): ProgressEvent[] => read().map((o) => o.ev);

/**
 * The one call for reporting progress that must not be lost: keeps the event, sends it, and answers with the server's
 * result, or null when it could not be confirmed now (it stays queued and is sent again on reconnect, on sign-in and
 * on the next app start; `onOwedSettled` tells when). An id is made up when the event has none.
 */
export async function queueProgress(e: Omit<ProgressEvent, 'id'> & { id?: string }): Promise<EventResult | null> {
  const ev: ProgressEvent = { ...e, id: e.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` };
  owe(ev);
  const s = await settle(ev.id);
  if (s.state === 'later') window.setTimeout(() => void flushOwed(), 4000);
  return s.state === 'done' ? s.res : null;
}

/** Send one remembered event now. Resolves with what happened; never rejects. */
export function settle(id: string): Promise<Settled> {
  const busy = flying.get(id); if (busy) return busy;
  const o = read().find((x) => x.ev.id === id);
  // already answered and removed (a flush and a direct send can ask for the same event): nothing to tell anyone
  if (!o) return Promise.resolve<Settled>({ state: 'dropped' });
  if (!useStore.getState().token) { const s: Settled = { state: 'later' }; tell(id, s); return Promise.resolve(s); }
  // the try is counted before it is sent: if the answer is lost on the way, the next answer is known to be a repeat
  write(read().map((x) => (x.ev.id === id ? { ...x, tries: x.tries + 1 } : x)));
  const p = api.trackOrRetry(o.ev).then((res): Settled => {
    if (res === null) return { state: 'later' };
    if (res === 'rejected') { drop(id); return { state: 'dropped' }; }
    if (o.ev.kind === 'call' && res.reason === 'NO_CALL') {
      const unknown = (o.unknown || 0) + 1;
      if (unknown >= CALL_TRIES) { drop(id); return { state: 'dropped' }; }
      write(read().map((x) => (x.ev.id === id ? { ...x, unknown } : x)));
      return { state: 'later' };
    }
    drop(id);
    return { state: 'done', res, again: o.tries > 0 };
  }).catch((): Settled => ({ state: 'later' })).then((s) => { flying.delete(id); tell(id, s); return s; });
  flying.set(id, p);
  return p;
}

let running = false; let timer = 0; let wait = 4000;
/** Send everything that is still owed for the signed-in account. Called on reconnect, on app start and by a slow timer. */
export async function flushOwed(): Promise<void> {
  if (running) return;
  const st = useStore.getState();
  if (!st.token) return;
  running = true;
  let left = 0; let reached = false;
  try {
    const all = read(); const fresh = all.filter((o) => Date.now() - o.at < MAX_AGE_MS);
    if (fresh.length !== all.length) write(fresh);
    for (const o of fresh) {
      if (o.uid && st.uid && o.uid !== st.uid) continue;          // another account's result is never sent with this token
      if (!read().some((x) => x.ev.id === o.ev.id)) continue;      // answered in the meantime
      const s = await settle(o.ev.id);
      if (s.state === 'later') left++; else reached = true;
    }
  } finally { running = false; }
  window.clearTimeout(timer); timer = 0;
  if (left > 0) { wait = reached ? 4000 : Math.min(60000, wait * 2); timer = window.setTimeout(() => void flushOwed(), wait); } else wait = 4000;
}

/**
 * One last try before the account is cleared from this phone (sign-out): everything still owed is sent once more.
 * Resolves when all of it was answered, when nothing can be sent right now (signed out, phone offline), or after `ms`
 * at the latest. Never rejects and never waits longer, so it can sit in front of sign-out without blocking it.
 */
export async function flushBeforeLeaving(ms = 3000): Promise<void> {
  const st = useStore.getState();
  const mine = read().filter((o) => !(o.uid && st.uid && o.uid !== st.uid));
  if (!st.token || !mine.length || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  const all = (async () => { for (const o of mine) { try { await settle(o.ev.id); } catch { /* settle never rejects */ } } })();
  await Promise.race([all, new Promise<void>((done) => { window.setTimeout(done, ms); })]);
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { wait = 4000; void flushOwed(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void flushOwed(); });
  // sign-in (and the first start with a saved session)
  useStore.subscribe((now, before) => { if (now.token && now.token !== before.token) void flushOwed(); });
  window.setTimeout(() => void flushOwed(), 1200);
}

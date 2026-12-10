// Keeps the local store and the server in step: identity, progress, and reporting finished activity for XP.
import { useEffect } from 'react';
import { ApiError, api, cappedBy } from './api';
import { ownerKey, recoverDraft } from './callDraft';
import { cloudPull, isRestoring, resetCloud, startCloud } from './cloud';
import { flushOwed, onOwedSettled, owedEvents, queueProgress } from './owed';
import { useCall } from './rtc';
import { measuredLevel, useStore } from './store';
import { releaseMic, stopListening, stopSpeaking } from './voice';

let started = '';

/** Report a progress event that must not be lost (any kind). The server's result, or null when it was queued for later. */
export { queueProgress } from './owed';

/**
 * Forget the signed-in person on this device: sign-out, an expired session, or another number signing in.
 * Closes the call socket, frees the microphone and clears every per-user value (the store and the screens' own
 * `bolo-*` localStorage keys such as game bests and the daily-challenge marker). Theme and haptics stay.
 */
export function clearAccount() {
  useCall.getState().reset();
  resetCloud();
  stopSpeaking(); stopListening(false); releaseMic();
  useStore.getState().reset(true);
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('bolo-') && k !== 'bolo-v1') localStorage.removeItem(k); } catch { /* storage unavailable */ }
}

/** The talk a queued 'session' event stands for (its id is `s-<session id>`). */
const sessionOf = (eventId: string) => useStore.getState().sessions.find((x) => `s-${x.id}` === eventId);
const dayOf = (t: number) => new Date(t).toDateString();

// The server's answer for a talk is written onto the talk (the recap shows it). While the one-time import below is
// still pending, the on-device XP of a talk the server has already counted is remembered, so it is not imported twice.
onOwedSettled((id, r) => {
  if (r.state !== 'done' || !id.startsWith('s-')) return;
  const st = useStore.getState(); const sess = sessionOf(id);
  if (!sess || sess.credited !== undefined) return;
  st.updateSession(sess.id, { credited: Math.max(0, Math.round(Number(r.res.gained) || 0)), ...(cappedBy(r.res)?.includes('xp') ? { xpCapped: true } : {}) });
  if (!st.xpImported) st.set({ xpCredited: st.xpCredited + sess.xp });
});

let pulling = false; let pulledAt = 0; let complete = false; let again = 0; let wait = 60000;

/**
 * Bring identity and progress in step with the server. Nothing here is marked as done unless the server really
 * answered: a failed call (no connection, an older server answering 404, a wrong answer) leaves every flag as it was
 * and the whole pull is tried again (app start, back online, app back in front, and a slow timer).
 */
async function pull() {
  if (pulling) return;
  const token = useStore.getState().token;
  if (!token) return;
  pulling = true; pulledAt = Date.now();
  const mine = () => useStore.getState().token === token;
  try {
    const s = useStore.getState();
    // identity chosen while offline ("Finish later"): save it now; a name that is no longer free falls back to the server's profile
    if (s.pendingIdentity) {
      const level = measuredLevel(s.dna);
      try { await api.saveMe({ username: s.username, avatar: s.avatar, adult: s.adult, interests: s.interests, learnLang: s.learnLang, ...(level ? { level } : {}), ...(s.gender ? { gender: s.gender } : {}) }); }
      catch (e) { if (mine() && e instanceof ApiError && (e.status === 400 || e.status === 409)) useStore.getState().set({ pendingIdentity: false }); }
    }
    const me = await api.me().catch(() => null);
    if (!mine()) return;
    // XP earned on this phone before the server kept progress (or while it could not be reached) is uploaded once;
    // after that the server is the source of truth. Talks that are still in the outbox, or that the server has
    // already counted, are left out: the server credits those itself when their event arrives.
    const st = useStore.getState();
    if (!st.xpImported) {
      const waiting = owedEvents().filter((e) => e.kind === 'session').map((e) => sessionOf(e.id)).filter((x): x is NonNullable<typeof x> => !!x);
      const xp = Math.max(0, Math.round(st.xp - st.xpCredited - waiting.reduce((n, x) => n + x.xp, 0)));
      const today = dayOf(Date.now());
      const streak = Math.max(0, st.streak - (waiting.some((x) => dayOf(x.date) === today) ? 1 : 0));
      if (xp > 0 || streak > 0) await api.importProgress(xp, streak);            // sets `xpImported` itself, only on a real answer
      else if ((await api.progress().catch(() => null)) && mine()) useStore.getState().set({ xpImported: true });
      if (!mine()) return;
      if (useStore.getState().xpImported) useStore.getState().set({ xpCredited: 0 });
    }
    const p = await api.progress().catch(() => null);
    if (!mine()) return;
    complete = !!me && !!p && useStore.getState().xpImported && !useStore.getState().pendingIdentity;
    void flushOwed();                                          // the outbox: results that could not be confirmed earlier
  } finally {
    pulling = false;
    window.clearTimeout(again);
    const now = useStore.getState().token;
    if (now && now !== token) { complete = false; wait = 60000; void pull(); }           // another account signed in meanwhile
    else if (!complete && now) { again = window.setTimeout(() => void pull(), wait); wait = Math.min(600000, wait * 2); } else wait = 60000;
  }
}
/** Try the sync again when there is a reason to hope (back online, app back in front), but not more than twice a minute. */
const pullSoon = () => { if (!complete && useStore.getState().token && Date.now() - pulledAt > 30000) void pull(); };
if (typeof window !== 'undefined') {
  window.addEventListener('online', pullSoon);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pullSoon(); });
}

/**
 * Mount once in App. After sign-in it loads identity + progress, and from then on every finished session or newly
 * learned word (written to the store by any screen) goes into the progress outbox (lib/owed.ts): it is kept on this
 * phone until the server has answered, and the server awards the XP. Quizzes and calls queue their own events.
 */
export function useServerSync() {
  const token = useStore((s) => s.token);
  useEffect(() => {
    if (!token) { started = ''; complete = false; window.clearTimeout(again); return; }
    startCloud();
    void cloudPull();                                          // cloud saving: read the saved copy first (one read at a time, shared with sign-in)
    if (started !== token) { started = token; complete = false; wait = 60000; void pull(); }
    const stop = useStore.subscribe((now, before) => {
      if (!now.token || isRestoring()) return;                 // a saved copy being brought back is not new activity
      const sess = now.sessions[0];
      if (sess && sess.id !== before.sessions[0]?.id && sess.kind !== 'assessment') {
        void queueProgress({ id: `s-${sess.id}`, kind: 'session', seconds: Math.round(sess.seconds), skill: sess.kind === 'game' ? 'speaking' : 'conversation' });
      }
      const added = now.vocab.length - before.vocab.length;
      if (added > 0 && now.vocab[0] && now.vocab[0].id !== before.vocab[0]?.id) void queueProgress({ id: `v-${now.vocab[0].id}`, kind: 'vocab', words: added, skill: 'vocabulary' });
    });
    // a call the app was killed in is saved now, after the watcher above, so it is reported like any ended call
    const st = useStore.getState();
    recoverDraft({ owner: ownerKey(st), sessions: st.sessions, add: st.addSession });
    return stop;
  }, [token]);
}

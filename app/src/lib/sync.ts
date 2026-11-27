// Keeps the local store and the server in step: identity, progress, and reporting finished activity for XP.
import { useEffect } from 'react';
import { ApiError, api } from './api';
import { useCall } from './rtc';
import { useStore } from './store';
import { releaseMic, stopListening, stopSpeaking } from './voice';

let started = '';

/**
 * Forget the signed-in person on this device: sign-out, an expired session, or another number signing in.
 * Closes the call socket, frees the microphone and clears every per-user value (the store and the screens' own
 * `bolo-*` localStorage keys such as game bests and the daily-challenge marker). Theme and haptics stay.
 */
export function clearAccount() {
  useCall.getState().reset();
  stopSpeaking(); stopListening(false); releaseMic();
  useStore.getState().reset(true);
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('bolo-') && k !== 'bolo-v1') localStorage.removeItem(k); } catch { /* storage unavailable */ }
}

async function pull() {
  const s = useStore.getState();
  // identity chosen while offline ("Finish later"): save it now; a name that is no longer free falls back to the server's profile
  if (s.pendingIdentity) {
    try { await api.saveMe({ username: s.username, avatar: s.avatar, adult: s.adult, interests: s.interests, learnLang: s.learnLang, level: s.dna?.level || 'B1', ...(s.gender ? { gender: s.gender } : {}) }); }
    catch (e) { if (e instanceof ApiError && (e.status === 400 || e.status === 409)) useStore.getState().set({ pendingIdentity: false }); }
  }
  await api.me().catch(() => null);
  // XP earned before server-side progress existed is uploaded once, then the server is the source of truth.
  if (!s.xpImported && (s.xp > 0 || s.streak > 0)) await api.importProgress(s.xp, s.streak);
  else if (!s.xpImported) useStore.getState().set({ xpImported: true });
  await api.progress().catch(() => null);
}

/**
 * Mount once in App. After sign-in it loads identity + progress, and from then on every finished session or newly
 * learned word (written to the store by any screen) is reported to the server, which awards the XP.
 * Screens that run quizzes or calls report those themselves with `api.track`.
 */
export function useServerSync() {
  const token = useStore((s) => s.token);
  useEffect(() => {
    if (!token) { started = ''; return; }
    if (started !== token) { started = token; void pull(); }
    return useStore.subscribe((now, before) => {
      if (!now.token) return;
      const sess = now.sessions[0];
      if (sess && sess.id !== before.sessions[0]?.id && sess.kind !== 'assessment') {
        void api.track({ id: `s-${sess.id}`, kind: 'session', seconds: Math.round(sess.seconds), skill: sess.kind === 'game' ? 'speaking' : 'conversation' });
      }
      const added = now.vocab.length - before.vocab.length;
      if (added > 0 && now.vocab[0]?.id !== before.vocab[0]?.id) void api.track({ kind: 'vocab', words: added, skill: 'vocabulary' });
    });
  }, [token]);
}

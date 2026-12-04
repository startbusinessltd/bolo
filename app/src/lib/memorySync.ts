// FEAT-022 Part 4: sends the facts the learner removed ("Kai remembers" in Profile) to the server, so Kai forgets them on
// every phone. The queue (`store.forgetQ`) is kept on this phone until the server confirms, and is sent again when the
// connection is back, when the app comes to the front, after sign-in and on the next start. Safe to repeat.
import { api, ApiError } from './api';
import { useStore } from './store';

let busy = false;
export async function flushForget(): Promise<void> {
  if (busy) return;
  const st = useStore.getState();
  if (!st.token || !st.forgetQ.length || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  busy = true;
  try {
    for (const text of [...st.forgetQ]) {
      try { await api.forgetMemory(text); }
      catch (e) {
        // 4xx other than 429: the server will never take it (bad text, signed out): drop it; anything else: try again later
        if (!(e instanceof ApiError) || e.status === 0 || e.status === 429 || e.status >= 500) break;
      }
      useStore.getState().set({ forgetQ: useStore.getState().forgetQ.filter((x) => x !== text) });
    }
  } finally { busy = false; }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void flushForget());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void flushForget(); });
  useStore.subscribe((now, before) => { if ((now.token && now.token !== before.token) || now.forgetQ.length > before.forgetQ.length) void flushForget(); });
  window.setTimeout(() => void flushForget(), 2000);
}

// FEAT-032: a friend invite link (https://<server>/f/<code>) opened on the phone lands on the app's /f/:code screen.
// Android: the intent filter in AndroidManifest.xml opens Bolo; this listener reads the link (cold start and while running).
// Web: the link is an ordinary route. Returns a function that stops listening. Never throws.
import { Capacitor } from '@capacitor/core';

const INVITE = /\/f\/([A-Za-z0-9-]{6,24})(?:[/?#]|$)/;
export const inviteCodeOf = (url: string): string => INVITE.exec(url || '')?.[1] ?? '';

export function listenForInviteLinks(go: (path: string) => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => { /* web: routes handle it */ };
  let stop: (() => void) | null = null; let dead = false;
  void (async () => {
    try {
      const { App } = await import('@capacitor/app');
      const launch = await App.getLaunchUrl().catch(() => undefined);
      const first = inviteCodeOf(launch?.url || '');
      if (first && !dead) go(`/f/${first}`);
      const h = await App.addListener('appUrlOpen', (e) => { const c = inviteCodeOf(e.url); if (c) go(`/f/${c}`); });
      if (dead) void h.remove(); else stop = () => void h.remove();
    } catch { /* no deep links on this build */ }
  })();
  return () => { dead = true; stop?.(); };
}

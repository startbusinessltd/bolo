// Crash reports: a tiny, anonymous note to our server. No user data (no phone, name, speech or tokens) ever goes in it.
import { APP_VERSION, apiUrl } from '@/lib/config';

const sent: number[] = [];
const seen = new Map<string, number>();

export function reportError(kind: 'error' | 'rejection' | 'boundary', err: unknown): void {
  try {
    const now = Date.now();
    const e = err as { message?: unknown; stack?: unknown } | null | undefined;
    const message = String(e && typeof e === 'object' && e.message != null ? e.message : err ?? 'unknown').slice(0, 300);
    const stack = String(e && typeof e === 'object' && e.stack != null ? e.stack : '').slice(0, 2000);
    while (sent.length && now - sent[0] > 60_000) sent.shift();
    for (const [k, t] of seen) if (now - t > 60_000) seen.delete(k);
    if (sent.length >= 5 || seen.has(message)) return;
    sent.push(now); seen.set(message, now);
    const body = JSON.stringify({ kind, message, stack, path: location.pathname, app: APP_VERSION, ua: navigator.userAgent });
    void fetch(apiUrl('/api/log'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => { /* silent */ });
  } catch { /* never throw */ }
}

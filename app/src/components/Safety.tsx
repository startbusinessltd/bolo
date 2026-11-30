// Honest failure states: an error boundary with a way out, and one wording for "why did this not load".
import { CloudOff, RotateCcw, TriangleAlert, WifiOff } from 'lucide-react';
import { Component, useSyncExternalStore, type ErrorInfo, type ReactNode } from 'react';
import type { FailKind } from '@/lib/api';
import { onServerChange, serverIsOld } from '@/lib/config';
import { reportError } from '@/lib/report';
import { Button, Card, Chip, IconBadge } from './ui';

/**
 * Catches a crash while a screen is drawn (unexpected data, a bug) and shows a screen the learner can leave,
 * instead of a blank app. Give it a `key` that changes with the route so moving on clears the error.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; onHome: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Bolo screen error', error, info.componentStack); reportError('boundary', error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main role="alert" className="absolute inset-0 z-[2] bg-bg flex flex-col px-5 pt-[max(20px,env(safe-area-inset-top))] pb-[max(18px,env(safe-area-inset-bottom))]">
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center gap-3">
          <div className="w-16 h-16 rounded-full grid place-items-center bg-amber/10 text-amber border border-amber/40"><TriangleAlert size={26} aria-hidden /></div>
          <h1 className="font-display font-extrabold text-[24px] leading-tight tracking-tight text-ink">This screen hit a problem</h1>
          <p className="text-muted text-[14px] max-w-[300px]">Nothing you did. Your talks and words on this phone are safe. Try the screen again, or go back to Home.</p>
        </div>
        <div className="shrink-0 flex gap-3">
          <Button variant="ghost" className="flex-1 !px-3" onClick={() => { this.setState({ failed: false }); this.props.onHome(); }}>Home</Button>
          <Button className="flex-1 !px-3" icon={<RotateCcw size={18} />} onClick={() => this.setState({ failed: false })}>Try again</Button>
        </div>
      </main>
    );
  }
}

/** True while the server is known to be an older one (no community calls, plan, leaderboard, synced XP). Re-renders when that changes. */
export const useOldServer = () => useSyncExternalStore(onServerChange, serverIsOld, serverIsOld);

/** One wording for a failed load. `what` names the thing in a few words, e.g. "Your plan". */
export function failCopy(kind: FailKind, what: string): { title: string; body: string } {
  if (kind === 'offline') return { title: 'Your phone is offline', body: `Connect to the internet to load ${what.charAt(0).toLowerCase()}${what.slice(1)}.` };
  if (kind === 'unreachable') return { title: 'Cannot reach Bolo', body: 'No answer from our server. Check your internet; if it works, try again in a little while.' };
  return { title: 'Not available right now', body: `${what} cannot be loaded from our server at the moment. Your internet is fine. Your tutor still works.` };
}

/**
 * The same three wordings for a screen whose whole content could not load (leaderboard, rewards). On an older server
 * that does not have the feature there is no "Try again": it cannot succeed, and the phone's internet is not the cause.
 */
export function FailBlock({ kind, what, onRetry }: { kind: FailKind; what: string; onRetry?: () => void }) {
  const dead = useOldServer() && kind === 'unavailable';
  const c = dead ? { title: 'Not available yet', body: `${what} cannot be loaded: this server does not have that feature yet. Your internet is fine. Your tutor still works.` } : failCopy(kind, what);
  return (
    <div className="flex flex-col items-center text-center gap-4 py-10" role="alert">
      <div className="w-16 h-16 rounded-full grid place-items-center bg-amber/10 text-amber hairline">{kind === 'offline' ? <WifiOff size={26} aria-hidden /> : <CloudOff size={26} aria-hidden />}</div>
      <div className="font-display font-bold text-[17px] leading-tight">{c.title}</div>
      <p className="text-muted text-[14px] max-w-[280px]">{c.body}</p>
      {onRetry && !dead && <Button className="!w-auto !px-8" icon={<RotateCcw size={18} />} onClick={onRetry}>Try again</Button>}
    </div>
  );
}

/** True while this phone has a network connection (the browser's own word for it). Re-renders when that changes. */
const subscribeOnline = (fn: () => void) => { window.addEventListener('online', fn); window.addEventListener('offline', fn); return () => { window.removeEventListener('online', fn); window.removeEventListener('offline', fn); }; };
const isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);
export const useOnline = () => useSyncExternalStore(subscribeOnline, isOnline, isOnline);

/** A calm card for a failed load, with a retry chip. */
export function FailCard({ kind, what, onRetry, note }: { kind: FailKind; what: string; onRetry?: () => void; note?: string }) {
  const c = failCopy(kind, what);
  return (
    <Card className="flex items-center gap-3" role="status">
      <IconBadge tone="soft" size={40}>{kind === 'offline' ? <WifiOff size={18} /> : <CloudOff size={18} />}</IconBadge>
      <div className="flex-1 min-w-0">
        <div className="font-display font-bold text-[15px]">{c.title}</div>
        <div className="text-[13px] text-muted">{c.body}{note ? ` ${note}` : ''}</div>
      </div>
      {onRetry && <Chip icon={<RotateCcw size={15} />} onClick={onRetry}>Retry</Chip>}
    </Card>
  );
}

// Automatic retry of one voice-talk step (greeting, tutor reply, speech-to-text). Pure and without imports, so it can be
// tested offline (qa/v17-voice-retry.mjs). Errors are read by shape: ApiError has `status`, `code` and `retryIn` (seconds).

/** The tutor answered, but with nothing usable (empty, or its "I cannot think right now" stand-in line). */
export class DegradedReply extends Error { constructor() { super('empty or degraded reply'); this.name = 'DegradedReply'; } }
/** A retry was due but the caller no longer wants it (paused, ended, gone). `cause` = the failure that would have been retried. */
export class RetryStopped extends Error { cause: unknown; constructor(cause: unknown) { super('retry stopped'); this.name = 'RetryStopped'; this.cause = cause; } }

/** The waits before the second and the third try. */
export const RETRY_DELAYS: readonly number[] = [800, 2500];
/** The longest wait the server's `retryIn` can ask for. */
export const RETRY_AFTER_CAP_MS = 10000;
/** Retrying cannot help with these, whatever the status. */
const NEVER = ['BUDGET', 'DAILY_LIMIT', 'STT_OFF'];

/** Milliseconds to wait before try number `done + 2` (`done` = retries already made), or null = do not try again. */
export function retryDelay(e: unknown, done: number, delays: readonly number[] = RETRY_DELAYS): number | null {
  if (done >= delays.length) return null;
  if (e instanceof DegradedReply) return delays[done];
  const x = (e && typeof e === 'object' ? e : {}) as { status?: unknown; code?: unknown; retryIn?: unknown };
  if (typeof x.status !== 'number' || NEVER.includes(String(x.code))) return null;
  if (x.status === 0 || x.status === 502 || x.status === 503 || x.status === 504) return delays[done];
  if (x.status === 429 && x.code === 'TOO_MANY') {
    const asked = typeof x.retryIn === 'number' && x.retryIn > 0 ? x.retryIn * 1000 : 0;
    return Math.min(RETRY_AFTER_CAP_MS, Math.max(delays[done], asked));
  }
  return null;
}

export interface RetryOptions {
  /** true = give up now (asked before and after every wait) */
  stop?: () => boolean;
  /** true = part of the answer already reached the learner: never ask again */
  delivered?: () => boolean;
  /** a retry is about to be waited for (1 = the first retry) */
  onRetry?: (retry: number, waitMs: number) => void;
  /** the wait itself; may resolve early (then `stop` decides) */
  sleep?: (ms: number) => Promise<void>;
  delays?: readonly number[];
}

/** Runs `fn`, and again (at most `delays.length` more times) while its failure is worth retrying. */
export async function withRetry<T>(fn: () => Promise<T>, o: RetryOptions = {}): Promise<T> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let done = 0; ; done++) {
    try { return await fn(); } catch (e) {
      const wait = o.delivered?.() ? null : retryDelay(e, done, o.delays);
      if (wait === null) throw e;
      if (o.stop?.()) throw new RetryStopped(e);
      o.onRetry?.(done + 1, wait);
      await sleep(wait);
      if (o.stop?.()) throw new RetryStopped(e);
    }
  }
}

/** Why the talk is stuck, for the words on the failure screen. */
export type Trouble = 'offline' | 'unreachable' | 'busy' | 'hiccup' | 'signedout' | 'unavailable' | 'limit' | 'budget';
/** `online` = navigator.onLine (false = this phone has no connection). */
export function troubleKind(e: unknown, online: boolean): Trouble {
  const x = (e && typeof e === 'object' ? e : {}) as { status?: unknown; code?: unknown };
  if (x.status === 429 && x.code === 'BUDGET') return 'budget';
  if (x.status === 429 && x.code === 'DAILY_LIMIT') return 'limit';
  if (x.status === 401) return 'signedout';
  if (!online) return 'offline';
  if (x.status === 0) return 'unreachable';
  if (x.status === 429 && x.code === 'TOO_MANY') return 'busy';
  if (e instanceof DegradedReply || x.code === 'BAD_ANSWER') return 'hiccup';
  if ((x.status === 502 || x.status === 503 || x.status === 504) && !NEVER.includes(String(x.code))) return 'hiccup';
  return 'unavailable';
}

export interface ResumeState {
  /** why the talk is stuck, or null */
  trouble: Trouble | null;
  /** the talk is still open and a failed step is waiting */
  stuck: boolean;
  /** the learner paused it themselves */
  userPaused: boolean;
  online: boolean;
  /** the app is on screen */
  visible: boolean;
  /** the one automatic retry of this outage was already made */
  used: boolean;
}
/** The connection or the app came back: try the stuck step again by itself? */
export const shouldAutoResume = (s: ResumeState): boolean =>
  (s.trouble === 'offline' || s.trouble === 'unreachable') && s.stuck && !s.userPaused && s.online && s.visible && !s.used;

/** The shortest end-of-speech waits this app accepts: an older server still offers 700 / 1300 ms, which cuts learners off. */
export const END_WAIT_MIN = { fastMs: 1100, slowMs: 1800 } as const;
export const patientWait = <T extends { fastMs: number; slowMs: number }>(a: T): T =>
  ({ ...a, fastMs: Math.max(END_WAIT_MIN.fastMs, a.fastMs), slowMs: Math.max(END_WAIT_MIN.slowMs, a.slowMs) });

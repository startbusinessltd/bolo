// Small pieces shared by the journey screens (M7-A, and M7-B may reuse them): the feature gate, the state cards (loading, error, off),
// the screen frame, and the few choices kept in the tab while a learner is setting up (never learning progress: the server owns that).
import { motion, useReducedMotion } from 'framer-motion';
import { Check, CloudOff, Lock, RotateCcw, X } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Screen, Skeleton } from '@/components/ui';
import { problemOf, useLearningFlags, type Goal, type Problem } from '@/lib/learning-api';
import { useLT } from '@/lib/learning/text';
import { useET } from '@/components/engage/text';

// ------------------------------------------------------------------ the feature gate
export type GateState = { state: 'loading' } | { state: 'on' } | { state: 'off'; reason: string } | { state: 'error' };
/** Asks `GET /api/features` (cached for a few minutes). `on` only when the server said programs are on. */
export function useProgramsGate(): GateState & { retry: () => void } {
  const features = useLearningFlags((s) => s.features);
  const known = useLearningFlags((s) => s.known);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    void useLearningFlags.getState().load(true).then((f) => { if (!f) setFailed(true); });
  }, []);
  useEffect(() => { void useLearningFlags.getState().load().then((f) => { if (!f) setFailed(true); }); }, []);
  const retry = load;
  if (features) return features.programs.on ? { state: 'on', retry } : { state: 'off', reason: features.programs.reason || 'OFF_BY_SWITCH', retry };
  if (failed || (known && !features)) return { state: 'error', retry };
  return { state: 'loading', retry };
}

// ------------------------------------------------------------------ state cards
export function Loading({ label }: { label?: string }) {
  const l = useLT();
  return (
    <div role="status" aria-live="polite" aria-label={label ?? l('learning.common.loading')} className="flex flex-col gap-3 pt-2" data-state="loading">
      <Skeleton className="h-24 w-full" /><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-[80%]" />
    </div>
  );
}

/** A failed call: one honest line for the problem and a "Try again" button. */
export function ErrorCard({ problem, onRetry, extra }: { problem: Problem; onRetry?: () => void; extra?: ReactNode }) {
  const l = useLT();
  return (
    <div role="alert" data-state="error" data-problem={problem} className="flex flex-col items-center text-center gap-3 py-6">
      <span className="w-14 h-14 rounded-full grid place-items-center bg-amber/15 text-amber"><CloudOff size={24} aria-hidden /></span>
      <p className="text-[15px] text-ink/90 max-w-[300px] leading-snug">{l(`learning.err.${problem}` as 'learning.err.other')}</p>
      {onRetry && <Button variant="soft" className="!w-auto" icon={<RotateCcw size={18} />} onClick={onRetry}>{l('learning.common.retry')}</Button>}
      {extra}
    </div>
  );
}

/** The "Not available" card (feature switched off, or the server could not be asked). Says in plain words what is missing. */
export function OffCard({ gate }: { gate: GateState & { retry: () => void } }) {
  const l = useLT();
  const navigate = useNavigate();
  const reason = gate.state === 'off' ? gate.reason : '';
  const line = gate.state === 'error' ? l('learning.off.noServer')
    : (['OFF_BY_SWITCH', 'MYSQL_NOT_CONFIGURED', 'AGE_GATE_REQUIRED', 'MIGRATIONS_PENDING'].includes(reason) ? l(`learning.off.${reason}` as 'learning.off.OFF_BY_SWITCH') : l('learning.off.unknown'));
  return (
    <div role="status" data-state="off" data-reason={reason || 'ERROR'} className="flex flex-col items-center text-center gap-3 py-6">
      <span className="w-14 h-14 rounded-full grid place-items-center bg-cyan/10 text-cyan"><Lock size={24} aria-hidden /></span>
      <h2 className="font-display font-extrabold text-[20px]">{l('learning.off.title')}</h2>
      <p className="text-[15px] text-muted max-w-[300px] leading-snug">{line}</p>
      <div className="flex gap-2 mt-1">
        {gate.state === 'error' && <Button variant="soft" className="!w-auto" onClick={gate.retry}>{l('learning.common.retry')}</Button>}
        <Button variant="ghost" className="!w-auto" onClick={() => navigate('/home', { replace: true })}>{l('learning.common.home')}</Button>
      </div>
    </div>
  );
}

/** The frame of a journey screen: back arrow, title, and the right states while the gate is not on. `children` render only when it is. */
export function Frame({ title, children, footer, back = true, right }: { title: string; children: ReactNode; footer?: ReactNode; back?: boolean | (() => void); right?: ReactNode }) {
  const gate = useProgramsGate();
  const on = gate.state === 'on';
  return (
    <Screen back={back} title={title} right={right} footer={on ? footer : undefined}>
      {gate.state === 'loading' ? <Loading /> : on ? children : <OffCard gate={gate} />}
    </Screen>
  );
}

/** A heading line used at the top of a step. */
export function StepTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mb-3">
      <h1 className="font-display font-extrabold text-[24px] leading-[1.2] tracking-tight [html[lang=hi]_&]:leading-[1.4]">{title}</h1>
      {sub && <p className="text-[15px] text-muted mt-1.5 leading-snug">{sub}</p>}
    </motion.div>
  );
}

/** A tick/option row (big touch target). `state` is for a graded question: 'right' = green + check, 'wrong' = red + X (never colour alone); a graded row is locked. */
export function Option({ selected, onClick, title, sub, right, testId, state = 'idle' }: { selected?: boolean; onClick: () => void; title: string; sub?: string; right?: ReactNode; testId?: string; state?: 'idle' | 'right' | 'wrong' }) {
  const reduce = useReducedMotion();
  const et = useET();
  const graded = state !== 'idle';
  const look = state === 'right' ? 'bg-mint/15 border-2 border-mint' : state === 'wrong' ? 'bg-rose/15 border-2 border-rose' : selected ? 'bg-cyan/10 border-2 border-cyan' : 'glass border-2 border-transparent';
  return (
    <motion.button onClick={graded ? undefined : onClick} aria-pressed={selected} aria-disabled={graded || undefined} data-testid={testId} data-option={state}
      animate={state === 'right' && !reduce ? { scale: [1, 1.04, 1] } : { scale: 1 }} transition={{ duration: 0.3, ease: 'easeOut' }}
      className={`w-full min-h-[52px] rounded-[20px] px-4 py-2 flex items-center gap-3 text-left transition-colors ${look}`}>
      {state === 'right' && <Check aria-hidden size={20} strokeWidth={3} className="text-mint shrink-0" />}
      {state === 'wrong' && <X aria-hidden size={20} strokeWidth={3} className="text-rose shrink-0" />}
      <span className="flex-1 min-w-0">
        <span className="block font-display font-extrabold text-[16px] leading-tight [html[lang=hi]_&]:leading-[1.5]">{title}</span>
        {sub && <span className="block text-[13px] text-muted leading-snug mt-0.5">{sub}</span>}
        {graded && <span className="sr-only">{et(state === 'right' ? 'engage.option.right' : 'engage.option.wrong')}</span>}
      </span>
      {right}
    </motion.button>
  );
}

// ------------------------------------------------------------------ the setup draft (this tab only; learning progress is never kept here)
export interface Draft { lang: string; explain: string; goal: Goal | ''; minutes: number | null; deadlineOn: string | null; assessmentId: number | null; assessmentStatus: '' | 'scored' | 'partial' | 'skipped' | 'open' }
const KEY = 'bolo-journey-draft';
export const emptyDraft = (lang = 'en', explain = 'hi'): Draft => ({ lang, explain, goal: '', minutes: null, deadlineOn: null, assessmentId: null, assessmentStatus: '' });
export const draft = {
  get(): Draft | null { try { const v = JSON.parse(sessionStorage.getItem(KEY) || 'null') as Draft | null; return v && typeof v === 'object' && typeof v.lang === 'string' ? v : null; } catch { return null; } },
  set(d: Draft) { try { sessionStorage.setItem(KEY, JSON.stringify(d)); } catch { /* storage off: the steps ask again */ } },
  patch(p: Partial<Draft>) { const cur = draft.get() ?? emptyDraft(); const next = { ...cur, ...p }; draft.set(next); return next; },
  clear() { try { sessionStorage.removeItem(KEY); } catch { /* nothing */ } },
};

/** Runs an async load on mount and on demand: { loading, error, data, reload }. A newer load wins; an unmounted screen is ignored. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [st, setSt] = useState<{ loading: boolean; error: Problem | null; data: T | null }>({ loading: true, error: null, data: null });
  const [n, setN] = useState(0);
  useEffect(() => {
    let on = true;
    setSt((s) => ({ loading: true, error: null, data: s.data }));
    fn().then((data) => { if (on) setSt({ loading: false, error: null, data }); }, (e) => { if (on) setSt({ loading: false, error: problemOf(e), data: null }); });
    return () => { on = false; };
  }, [n, ...deps]);                                       // eslint-disable-line react-hooks/exhaustive-deps
  return { ...st, reload: () => setN((x) => x + 1) };
}

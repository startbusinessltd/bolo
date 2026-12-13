// Shared progress header of a lesson: "n of N", a thick bar that moves fast (0.35 s), accuracy %, XP earned and a combo chip.
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Flame } from 'lucide-react';
import { useET } from './text';

export interface LessonProgressProps {
  /** 1-based number of the exercise on screen. */
  current: number;
  total: number;
  /** Exercises already finished (drives the bar). Default: current - 1. */
  done?: number;
  /** 0..100. Shown only when given. */
  accuracy?: number;
  /** XP earned so far. Shown only when given. */
  xp?: number;
  /** Correct answers in a row. The chip shows only from 2. */
  combo?: number;
}

export function LessonProgress({ current, total, done, accuracy, xp, combo = 0 }: LessonProgressProps) {
  const reduce = useReducedMotion();
  const et = useET();
  const safeTotal = Math.max(1, total);
  const d = Math.min(safeTotal, Math.max(0, done ?? current - 1));
  const frac = d / safeTotal;
  return (
    <div data-testid="lesson-progress" className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-[13px] font-semibold">
        <span data-testid="lp-count" className="text-muted tabular-nums">{et('engage.progress.nOfN', { n: Math.min(current, safeTotal), total: safeTotal })}</span>
        <span className="flex items-center gap-2 min-w-0">
          {accuracy !== undefined && <span data-testid="lp-accuracy" aria-label={et('engage.progress.accuracyAria', { pct: Math.round(accuracy) })} className="text-muted tabular-nums">{et('engage.progress.accuracy', { pct: Math.round(accuracy) })}</span>}
          {xp !== undefined && <span data-testid="lp-xp" aria-label={et('engage.progress.xpAria', { n: xp })} className="px-2 py-0.5 rounded-full bg-amber/15 text-amber font-bold tabular-nums">{et('engage.progress.xp', { n: xp })}</span>}
          <AnimatePresence>
            {combo >= 2 && (
              <motion.span key="combo" data-testid="lp-combo" aria-label={et('engage.progress.comboAria', { n: combo })}
                initial={reduce ? false : { scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={reduce ? { opacity: 0 } : { scale: 0.6, opacity: 0 }} transition={{ duration: 0.2 }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-mint/15 text-mint font-bold">
                <Flame aria-hidden size={13} strokeWidth={2.5} />{et('engage.progress.combo', { n: combo })}
              </motion.span>
            )}
          </AnimatePresence>
        </span>
      </div>
      <div role="progressbar" aria-label={et('engage.progress.aria', { n: Math.min(current, safeTotal), total: safeTotal })} aria-valuemin={0} aria-valuemax={safeTotal} aria-valuenow={d}
        className="h-3.5 rounded-full bg-surface2 overflow-hidden">
        <motion.div data-testid="lp-fill" className="h-full w-full rounded-full bg-mint origin-left" initial={false} animate={{ scaleX: frac }} transition={reduce ? { duration: 0 } : { duration: 0.35, ease: 'easeOut' }} />
      </div>
    </div>
  );
}

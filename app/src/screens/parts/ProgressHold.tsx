// Press-and-hold confirm button (destructive actions without a typed confirmation).
import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { haptic } from '@/lib/store';
import { useT } from '@/lib/i18n';

export function HoldButton({ children, icon, onConfirm, ms = 1200, done = false, doneLabel, hint, holdingHint }: { children: ReactNode; icon?: ReactNode; onConfirm: () => void; ms?: number; done?: boolean; doneLabel?: string; hint?: string; holdingHint?: string }) {
  const t = useT();
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | null>(null);
  const cb = useRef(onConfirm); cb.current = onConfirm;
  const cancel = () => { if (timer.current) { window.clearTimeout(timer.current); timer.current = null; } setHolding(false); };
  const start = () => {
    if (done || timer.current) return;
    haptic(20); setHolding(true);
    // The timer (not the animation) decides completion, so reduced-motion users still have to hold.
    timer.current = window.setTimeout(() => { timer.current = null; setHolding(false); haptic([40, 40, 80]); cb.current(); }, ms);
  };
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  const isKey = (k: string) => k === ' ' || k === 'Enter';
  return (
    <button
      type="button" disabled={done}
      onPointerDown={start} onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel}
      onKeyDown={(e) => { if (isKey(e.key) && !e.repeat) { e.preventDefault(); start(); } }} onKeyUp={(e) => { if (isKey(e.key)) cancel(); }}
      onContextMenu={(e) => e.preventDefault()}
      className={`relative w-full min-h-[60px] rounded-[20px] px-4 py-2 overflow-hidden flex items-center gap-3 text-left select-none touch-none border-[1.5px] ${done ? 'border-mint/40 text-mint bg-mint/10' : 'border-rose/40 text-rose bg-rose/5'}`}
    >
      <motion.span aria-hidden className="absolute inset-0 origin-left bg-rose/20" initial={false} animate={{ scaleX: holding ? 1 : 0 }} transition={holding ? { duration: ms / 1000, ease: 'linear' } : { duration: 0.2 }} />
      <span className="relative shrink-0">{icon}</span>
      <span className="relative flex-1 min-w-0">
        <span className="block font-display text-[15px] font-extrabold">{done ? doneLabel ?? t('play.hold.done') : children}</span>
        {!done && <span className="block text-[12px] opacity-80">{holding ? holdingHint ?? t('play.hold.holding') : hint ?? t('play.hold.hint')}</span>}
      </span>
    </button>
  );
}

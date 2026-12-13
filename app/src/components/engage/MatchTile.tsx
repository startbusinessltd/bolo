// One card of the premium matching game (MatchGame). A raised 3D card: soft shadow plus a "lip" under it that the card presses down onto.
// States: idle, selected (cyan ring + dot), correct (mint + check + pop + burst), wrong (rose + X + shake), matched (flat, locked).
// A leading 44 px slot holds the speaker (idle cards) or the "Learn more" button (matched cards): both are SIBLINGS of the card button, so a card is
// never a button inside a button. Dragging: pointer events on the card button (touch-action pan-y keeps vertical page scrolling alive); the card
// follows the finger and the parent decides what is under it on release; a miss snaps back. Colour is never the only signal (icon + hidden text).
import { animate, motion, useMotionValue, useReducedMotion } from 'framer-motion';
import { BookOpen, Check, CircleDot, HelpCircle, Lightbulb, Lock, Volume2, X } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { haptic } from '@/lib/store';
import { Burst } from './Burst';
import type { MatchState } from './MatchCard';
import { useET } from './text';

const LOOK: Record<MatchState, string> = {
  idle: 'bg-surface border-line/15 text-ink shadow-[0_4px_0_rgb(var(--line)/0.16),0_8px_14px_-6px_rgb(var(--ink)/0.18)] active:top-[3px] active:shadow-[0_1px_0_rgb(var(--line)/0.16)]',
  selected: 'bg-cyan/10 border-cyan text-ink -top-0.5 shadow-[0_5px_0_rgb(var(--cyan)/0.45),0_10px_16px_-6px_rgb(var(--cyan)/0.35)]',
  correct: 'bg-mint/15 border-mint text-mint shadow-[0_4px_0_rgb(var(--mint)/0.5)]',
  wrong: 'bg-rose/15 border-rose text-rose shadow-[0_4px_0_rgb(var(--rose)/0.45)]',
  matched: 'bg-surface2 border-line/10 text-muted shadow-none opacity-75',
};

export interface MatchTileProps {
  side: 'l' | 'r';
  /** Original pair index (the same on both columns for the two cards of one pair). */
  k: number;
  text: string;
  state: MatchState;
  testId: string;
  onTap: () => void;
  /** Listen mode: the word is hidden (a speaker glyph is drawn) until the pair is matched. */
  hideText?: boolean;
  speaker?: { onClick: () => void; label: string; testId: string };
  learn?: { onClick: () => void; label: string; testId: string };
  /** A card another card is being dragged over. */
  hot?: boolean;
  /** This card is the target of a hint: it gets a ring and a lamp. */
  hinted?: boolean;
  /** Small note under the text (e.g. "Hint used: 0 XP for this pair"). */
  note?: string;
  noteTestId?: string;
  /** Drag support (all four together). `end` returns true when the drop landed on a card (the parent evaluates it). */
  drag?: { start: () => void; move: (x: number, y: number) => void; end: (x: number, y: number) => boolean; cancel: () => void };
  children?: ReactNode;
}

export function MatchTile({ side, k, text, state, testId, onTap, hideText, speaker, learn, hot, hinted, note, noteTestId, drag }: MatchTileProps) {
  const reduce = useReducedMotion();
  const et = useET();
  const locked = state === 'matched';
  const x = useMotionValue(0); const y = useMotionValue(0);
  const [dragging, setDragging] = useState(false);
  const gesture = useRef<{ id: number; sx: number; sy: number; on: boolean } | null>(null);
  const suppress = useRef(false);
  const anim = reduce ? {} : state === 'wrong' ? { x: [0, -9, 9, -6, 6, -3, 0] } : state === 'correct' ? { scale: [1, 1.07, 1] } : { x: 0, scale: 1 };
  const status = state === 'selected' ? et('engage.match.selected') : state === 'correct' ? et('engage.match.correct') : state === 'wrong' ? et('engage.match.wrong') : locked ? et('engage.match.matched') : '';
  const lead = !!speaker || !!learn;
  const snapBack = () => { if (reduce) { x.set(0); y.set(0); } else { animate(x, 0, { type: 'spring', stiffness: 520, damping: 34 }); animate(y, 0, { type: 'spring', stiffness: 520, damping: 34 }); } };

  const down = (e: React.PointerEvent<HTMLButtonElement>) => {
    suppress.current = false;
    if (!drag || locked || state === 'correct' || e.button > 0) return;
    gesture.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, on: false };
  };
  const move = (e: React.PointerEvent<HTMLButtonElement>) => {
    const g = gesture.current; if (!g || g.id !== e.pointerId || !drag) return;
    const dx = e.clientX - g.sx; const dy = e.clientY - g.sy;
    if (!g.on) {
      if (Math.hypot(dx, dy) < 9) return;
      g.on = true; suppress.current = true; setDragging(true);
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not capturable: moves still arrive while over the card */ }
      drag.start();
    }
    x.set(dx); y.set(dy);
    drag.move(e.clientX, e.clientY);
  };
  const finish = (e: React.PointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    const g = gesture.current; if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    if (!g.on) return;
    setDragging(false);
    window.setTimeout(() => { suppress.current = false; }, 80);   // the click that follows a drag (if the browser sends one) is ignored; later taps are not
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* none */ }
    const hit = !cancelled && !!drag && drag.end(e.clientX, e.clientY);
    if (!hit) { if (cancelled) drag?.cancel(); snapBack(); } else { x.set(0); y.set(0); }
  };

  return (
    <motion.div animate={{ scale: dragging && !reduce ? 1.05 : 1, rotate: dragging && !reduce ? -1.5 : 0 }} transition={{ type: 'spring', stiffness: 420, damping: 36 }} style={{ x, y, zIndex: dragging ? 30 : hot ? 5 : undefined }} className="relative">
      <motion.button type="button" data-testid={testId} data-state={state} data-side={side} data-k={k} data-hinted={hinted ? '1' : undefined}
        aria-pressed={state === 'selected'} aria-disabled={locked || undefined} disabled={locked} aria-label={hideText && !locked ? et('engage.match.hiddenWord') : undefined}
        animate={anim} transition={{ duration: 0.35, ease: 'easeOut' }}
        onPointerDown={down} onPointerMove={move} onPointerUp={(e) => finish(e, false)} onPointerCancel={(e) => finish(e, true)}
        onClick={() => { if (suppress.current) { suppress.current = false; return; } if (locked || state === 'correct') return; haptic(); onTap(); }}
        style={{ touchAction: drag ? 'pan-y' : undefined }}
        className={`relative w-full min-h-[52px] rounded-[18px] border-2 p-3 flex items-center justify-center gap-2 text-center font-display font-bold text-[16px] leading-snug [html[lang=hi]_&]:leading-[1.5] select-none transition-[box-shadow,background-color,border-color] duration-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan ${LOOK[state]} ${lead ? 'pl-[52px]' : ''} ${dragging ? 'shadow-[0_16px_28px_-8px_rgb(var(--ink)/0.45)]' : ''} ${hot ? 'ring-4 ring-mint/60' : ''} ${hinted && state !== 'matched' ? 'ring-2 ring-amber ring-offset-2 ring-offset-surface' : ''}`}>
        {state === 'correct' && <Check aria-hidden data-icon="check" size={18} strokeWidth={3} className="shrink-0" />}
        {state === 'wrong' && <X aria-hidden data-icon="x" size={18} strokeWidth={3} className="shrink-0" />}
        {state === 'selected' && <CircleDot aria-hidden data-icon="selected" size={16} strokeWidth={2.8} className="shrink-0 text-cyan" />}
        <span className="min-w-0 break-words flex flex-col items-center">
          {hideText && !locked ? <HelpCircle aria-hidden size={22} strokeWidth={2.4} className="text-muted" /> : <span>{text}</span>}
          {note && <span data-testid={noteTestId} className="mt-0.5 text-[13px] font-semibold text-amber leading-tight inline-flex items-center gap-1"><Lightbulb aria-hidden size={13} strokeWidth={2.6} />{note}</span>}
        </span>
        {locked && <Lock aria-hidden data-icon="lock" size={14} strokeWidth={2.6} className="shrink-0" />}
        {hinted && state !== 'matched' && !note && <Lightbulb aria-hidden data-icon="hint" size={16} strokeWidth={2.6} className="shrink-0 text-amber" />}
        {status && <span className="sr-only">{status}</span>}
        {state === 'correct' && <Burst />}
      </motion.button>
      {speaker && (
        <button type="button" data-testid={speaker.testId} aria-label={speaker.label} onClick={(e) => { e.stopPropagation(); speaker.onClick(); }}
          className="absolute left-1 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full grid place-items-center text-cyan bg-cyan/10 active:bg-cyan/25 focus-visible:outline-2 focus-visible:outline-cyan"><Volume2 aria-hidden size={20} strokeWidth={2.4} /></button>
      )}
      {learn && (
        <button type="button" data-testid={learn.testId} aria-label={learn.label} title={learn.label} onClick={(e) => { e.stopPropagation(); learn.onClick(); }}
          className="absolute left-1 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full grid place-items-center text-amber bg-amber/15 active:bg-amber/30 focus-visible:outline-2 focus-visible:outline-cyan"><BookOpen aria-hidden size={19} strokeWidth={2.4} /></button>
      )}
    </motion.div>
  );
}

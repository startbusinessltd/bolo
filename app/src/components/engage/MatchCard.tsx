// One card of the matching game. States: idle, selected, correct (mint + check + pop), wrong (rose + X + shake), matched (muted, locked).
// The parent owns the state: after 'wrong' it sets the card back to 'idle' itself. Colour is never the only signal (icon + hidden text).
import { motion, useReducedMotion } from 'framer-motion';
import { Check, X } from 'lucide-react';
import { haptic } from '@/lib/store';
import { useET } from './text';
import { Burst } from './Burst';

export type MatchState = 'idle' | 'selected' | 'correct' | 'wrong' | 'matched';

const LOOK: Record<MatchState, string> = {
  idle: 'bg-surface border-line/15 text-ink',
  selected: 'bg-cyan/10 border-cyan text-ink',
  correct: 'bg-mint/15 border-mint text-mint',
  wrong: 'bg-rose/15 border-rose text-rose',
  matched: 'bg-surface2 border-line/10 text-muted opacity-60',
};

export interface MatchCardProps {
  text: string;
  state: MatchState;
  onClick: () => void;
  testId?: string;
  /** Optional: called on a tap (before onClick), e.g. to say the word aloud. Not called on a matched card. */
  speak?: () => void;
}

export function MatchCard({ text, state, onClick, testId, speak }: MatchCardProps) {
  const reduce = useReducedMotion();
  const et = useET();
  const locked = state === 'matched';
  const anim = reduce ? {} : state === 'wrong' ? { x: [0, -9, 9, -6, 6, -3, 0] } : state === 'correct' ? { scale: [1, 1.08, 1] } : { x: 0, scale: 1 };
  const status = state === 'selected' ? et('engage.match.selected') : state === 'correct' ? et('engage.match.correct') : state === 'wrong' ? et('engage.match.wrong') : locked ? et('engage.match.matched') : '';
  return (
    <motion.button type="button" data-testid={testId} data-state={state} aria-pressed={state === 'selected'} aria-disabled={locked || undefined} disabled={locked}
      animate={anim} transition={{ duration: 0.35, ease: 'easeOut' }}
      onClick={() => { if (locked || state === 'correct') return; haptic(); speak?.(); onClick(); }}
      className={`relative w-full min-h-[56px] rounded-[18px] border-2 px-3 py-2 flex items-center justify-center gap-2 text-center font-display font-bold text-[16px] leading-snug [html[lang=hi]_&]:leading-[1.5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan ${LOOK[state]}`}>
      {state === 'correct' && <Check aria-hidden data-icon="check" size={18} strokeWidth={3} className="shrink-0" />}
      {state === 'wrong' && <X aria-hidden data-icon="x" size={18} strokeWidth={3} className="shrink-0" />}
      <span className="min-w-0 break-words">{text}</span>
      {status && <span className="sr-only">{status}</span>}
      {state === 'correct' && <Burst />}
    </motion.button>
  );
}

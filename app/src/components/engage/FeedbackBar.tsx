// Bottom feedback strip after an answer: tinted mint (right) or rose (wrong), an icon (check / X / dash, never colour alone), a short message
// and the Continue action. It sticks to the bottom edge of the round and runs edge to edge. Lifted from screens/parts/QuizKit.tsx (look unchanged);
// `bolo` is an optional slot (put <BoloReact/> there) shown above the message.
import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, Minus, X } from 'lucide-react';

export interface FeedbackBarProps {
  tone: 'mint' | 'rose' | 'neutral';
  title: string;
  children?: ReactNode;
  action: ReactNode;
  /** Optional Bolo reaction (BoloReact) shown above the title. */
  bolo?: ReactNode;
}

export function FeedbackBar({ tone, title, children, action, bolo }: FeedbackBarProps) {
  const reduce = useReducedMotion();
  const tint = { mint: 'bg-mint/15 border-mint/40', rose: 'bg-rose/15 border-rose/40', neutral: 'bg-ink/5 border-ink/10' }[tone];
  const head = { mint: 'text-mint', rose: 'text-rose', neutral: 'text-ink' }[tone];
  const disc = { mint: 'bg-mint/20 text-mint', rose: 'bg-rose/20 text-rose', neutral: 'bg-ink/10 text-muted' }[tone];
  const Glyph = tone === 'mint' ? Check : tone === 'rose' ? X : Minus;
  return (
    <motion.div data-testid="feedback-bar" data-tone={tone} initial={reduce ? { opacity: 0 } : { y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 32 }}
      className="sticky bottom-0 z-10 -mx-[var(--page-x)] mt-5 bg-surface rounded-t-[28px]">
      <div className={`rounded-t-[28px] border-t-2 px-5 pt-4 pb-[max(18px,env(safe-area-inset-bottom))] ${tint}`}>
        {bolo && <div className="mb-3">{bolo}</div>}
        <div role="status" className="flex items-start gap-3">
          <span aria-hidden className={`w-10 h-10 rounded-full grid place-items-center shrink-0 ${disc}`}><Glyph size={22} strokeWidth={3} /></span>
          <div className="flex-1 min-w-0 pt-1">
            <div className={`font-display font-extrabold text-[19px] leading-tight [html[lang=hi]_&]:leading-[1.5] ${head}`}>{title}</div>
            {children && <div className="text-[14px] text-ink/90 leading-snug mt-1.5">{children}</div>}
          </div>
        </div>
        <div className="mt-4 space-y-3">{action}</div>
      </div>
    </motion.div>
  );
}

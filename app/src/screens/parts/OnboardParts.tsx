// Small pieces shared by the onboarding screens only.
import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { item } from '@/components/ui';
import { useT } from '@/lib/i18n';
import type { Dna } from '@/lib/store';

/** Number of setup screens after sign-in (Phase 2: language, goal, microphone; then the first talk with Kai). */
export const SETUP_STEPS = 3;
/** Step progress shown at the top of the setup steps: one segment per step, done steps filled, plus "step/total". */
export function StepBar({ step, total = SETUP_STEPS }: { step: number; total?: number }) {
  const t = useT();
  if (step > total) return null;          // a former setup step opened later (level check, tutor, call times): no step bar
  return (
    <motion.div variants={item} className="flex items-center gap-3 mb-5">
      <div className="flex-1 flex gap-[5px]" role="img" aria-label={t('onboard.stepOf', { n: step, total })}>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={`flex-1 h-1.5 rounded-full transition-colors ${i < step ? 'bg-amber' : 'bg-cyan/15'}`} />
        ))}
      </div>
      <span aria-hidden className="text-[13px] font-display font-extrabold text-dim tabular-nums">{step}/{total}</span>
    </motion.div>
  );
}

/** Screen heading for onboarding: bold title (wrap the accent word in <em>) with an optional muted line under it. */
export function Heading({ children, lead, className = 'mb-5' }: { children: ReactNode; lead?: ReactNode; className?: string }) {
  return (
    <motion.div variants={item} className={className}>
      <h1 className="font-display font-extrabold text-[27px] leading-[1.15] tracking-[-0.03em] text-ink [&_em]:not-italic [&_em]:text-cyan [html[lang=hi]_&]:leading-[1.4] [html[lang=hi]_&]:tracking-normal">{children}</h1>
      {lead && <p className="text-[15px] text-muted mt-1.5 [html[lang=hi]_&]:leading-relaxed">{lead}</p>}
    </motion.div>
  );
}

/** Small caps section label used above chip groups and controls. */
export function SectionLabel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`font-display font-extrabold text-[12px] tracking-[0.1em] uppercase text-dim mb-2.5 [html[lang=hi]_&]:text-[13px] [html[lang=hi]_&]:tracking-normal ${className}`}>{children}</div>;
}

/** Used when the level check is skipped or the assessment call fails. Low confidence on purpose. */
export const DEFAULT_DNA: Dna = {
  level: 'B1', rangeLow: 'A2', rangeHigh: 'B2', confidence: 40,
  skills: { speaking: 50, listening: 55, grammar: 50, vocabulary: 50, pronunciation: 50 },
  strength: 'Ready to start', focus: 'Everyday conversation',
  milestone: 'Hold a 3-minute chat without switching language', weeks: 6,
};

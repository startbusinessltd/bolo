// Small pieces shared by the onboarding screens only.
import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { Bar, Title, item } from '@/components/ui';
import type { Dna } from '@/lib/store';

/** Number of setup screens after sign-in (language … identity). */
export const SETUP_STEPS = 9;
/** Step progress shown at the top of the setup steps: `step` of the whole setup, so the bar is only full at the end. */
export function StepBar({ step, total = SETUP_STEPS }: { step: number; total?: number }) {
  const value = Math.round((step / total) * 100);
  return (
    <motion.div variants={item} className="mb-6">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[13px] font-semibold text-muted">Step {step} of {total}</span>
        <span className="text-[13px] font-display font-bold text-ink tabular-nums">{value}%</span>
      </div>
      <Bar value={value} className="!h-1.5" />
    </motion.div>
  );
}

/** Screen heading for onboarding: grey lead line + two-tone title (wrap the accent word in <em>). */
export function Heading({ children, lead, className = 'mb-5' }: { children: ReactNode; lead?: ReactNode; className?: string }) {
  return (
    <motion.div variants={item} className={className}>
      <Title lead={lead}>{children}</Title>
    </motion.div>
  );
}

/** Sentence-case section label used above chip groups and controls. */
export function SectionLabel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`font-display font-bold text-[16px] text-ink mb-3 ${className}`}>{children}</div>;
}

/** Used when the level check is skipped or the assessment call fails. Low confidence on purpose. */
export const DEFAULT_DNA: Dna = {
  level: 'B1', rangeLow: 'A2', rangeHigh: 'B2', confidence: 40,
  skills: { speaking: 50, listening: 55, grammar: 50, vocabulary: 50, pronunciation: 50 },
  strength: 'Ready to start', focus: 'Everyday conversation',
  milestone: 'Hold a 3-minute chat without switching language', weeks: 6,
};

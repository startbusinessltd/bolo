// Shared bits for the Explore / Play screens: icon lookup and small token-based building blocks.
import { BedDouble, Briefcase, CircleHelp, Coffee, Handshake, Heart, Link2, Lock, Plane, Presentation, Sparkles, Stethoscope, Swords, Wind, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Pill } from '@/components/ui';

const ICONS: Record<string, LucideIcon> = { Briefcase, Plane, Stethoscope, Handshake, Coffee, BedDouble, Presentation, Heart, Link2, HelpCircle: CircleHelp, Wind, Swords };
/** lucide icon for a catalogue `icon` string (falls back to Sparkles). */
export const iconFor = (name: string): LucideIcon => ICONS[name] ?? Sparkles;

/** Small "Pro" lock pill shown on locked items for free-plan users. */
export function LockBadge() {
  return <Pill tone="amber" icon={<Lock size={13} />}>Pro</Pill>;
}

/** Sentence-case section heading used above a group of cards. */
export function SectionTitle({ children, aside, className = '' }: { children: ReactNode; aside?: ReactNode; className?: string }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 mb-3 ${className}`}>
      <h2 className="font-display font-bold text-[16px] leading-tight">{children}</h2>
      {aside && <span className="text-[13px] text-muted shrink-0">{aside}</span>}
    </div>
  );
}

/** Numbered solid-accent circle for step / mission / choice rows. */
export function NumDot({ n, size = 28 }: { n: ReactNode; size?: number }) {
  return <span className="grad-btn rounded-full grid place-items-center font-display font-bold tabular-nums shrink-0" style={{ width: size, height: size, fontSize: size * 0.46 }}>{n}</span>;
}

/** Right-aligned speaker tag on a game row: accent outline for the learner, neutral for Bolo. */
export function WhoTag({ who }: { who: 'you' | 'ai' }) {
  return <span className={`shrink-0 h-6 px-2.5 rounded-full inline-flex items-center text-[12px] font-semibold ${who === 'you' ? 'text-cyan border border-cyan/60' : 'text-muted bg-ink/5 hairline'}`}>{who === 'you' ? 'You' : 'Bolo'}</span>;
}

/** Small muted caption label that sits above a value inside a card. */
export function Caption({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`text-[13px] text-muted ${className}`}>{children}</div>;
}

// Bolo's reaction: by default Bolo the parrot (BoloMascot, original SVG) with a mood ring, a small mood badge, a gentle bounce and a speech bubble.
// `face="companion"` shows the learner's chosen companion photo instead (kept for the tutor chat). Reduced motion: no bounce, nothing animates.
import { motion, useReducedMotion, type TargetAndTransition } from 'framer-motion';
import { Heart, Smile, Sparkles, Star, Zap, type LucideIcon } from 'lucide-react';
import { MiniOrb } from '@/components/Orb';
import { BoloMascot } from './BoloMascot';
import { companionById } from '@/lib/data';
import { useStore } from '@/lib/store';
import { useET } from './text';

export type BoloMood = 'idle' | 'happy' | 'excited' | 'supportive' | 'proud';

const RING: Record<BoloMood, string> = {
  idle: 'rgb(var(--cyan) / 0.45)', happy: 'rgb(var(--mint))', excited: 'rgb(var(--amber))', supportive: 'rgb(var(--cyan))', proud: 'rgb(var(--mint))',
};
const BADGE: Record<BoloMood, { Icon: LucideIcon; cls: string } | null> = {
  idle: null,
  happy: { Icon: Smile, cls: 'bg-mint text-white' },
  excited: { Icon: Zap, cls: 'bg-amber text-white' },
  supportive: { Icon: Heart, cls: 'bg-cyan text-white' },
  proud: { Icon: Star, cls: 'bg-mint text-white' },
};
const BOUNCE: Record<BoloMood, TargetAndTransition> = {
  idle: {},
  happy: { scale: [1, 1.18, 1], transition: { duration: 0.35, ease: 'easeOut' } },                                     // one pop
  excited: { y: [0, -12, 0, -7, 0], transition: { duration: 0.7, ease: 'easeOut' } },                                  // double bounce
  supportive: { rotate: [0, -5, 5, -3, 0], transition: { duration: 2.4, ease: 'easeInOut', repeat: 1 } },             // slow sway
  proud: { scale: [1, 1.12, 1, 1.08, 1], transition: { duration: 1.2, ease: 'easeInOut', repeat: 1 } },               // pulse
};

export interface BoloReactProps {
  mood: BoloMood;
  /** What Bolo says. The bubble is hidden when empty. Read out politely by screen readers. */
  line?: string;
  /** Avatar size in px (default 56). */
  size?: number;
  /** 'parrot' (default): Bolo the parrot. 'companion': the learner's companion photo. */
  face?: 'parrot' | 'companion';
}

export function BoloReact({ mood, line, size = 56, face = 'parrot' }: BoloReactProps) {
  const reduce = useReducedMotion();
  const et = useET();
  const comp = companionById(useStore((s) => s.companionId));
  const badge = BADGE[mood];
  const parrot = face === 'parrot';
  const name = parrot ? et('engage.bolo.name') : comp.name;
  const badgePx = Math.max(18, Math.round(size * 0.38));
  return (
    <div data-testid="bolo-react" data-mood={mood} data-companion={comp.id} className="flex items-center gap-3">
      {/* no picture on the supportive (wrong answer) reaction: only Bolo's encouraging line */}
      {mood !== 'supportive' && <motion.div key={`${mood}:${line ?? ''}`} role="img" aria-label={`${name}, ${et(`engage.bolo.mood.${mood}`)}`}
        animate={reduce ? undefined : BOUNCE[mood]} className="relative shrink-0" style={{ width: size + 8, height: size + 8 }}>
        <span aria-hidden data-testid="bolo-ring" className="absolute inset-0 rounded-full border-[3px]" style={{ borderColor: RING[mood] }} />
        <span className="absolute inset-1 grid place-items-center">
          {parrot ? <BoloMascot mood={mood} size={size} decorative /> : <MiniOrb size={size} image={comp.image}>{comp.name.slice(0, 1)}</MiniOrb>}
        </span>
        {badge && (
          <span aria-hidden data-testid="bolo-badge" className={`absolute -right-1 -bottom-1 rounded-full grid place-items-center ring-2 ring-surface ${badge.cls}`} style={{ width: badgePx, height: badgePx }}>
            <badge.Icon size={Math.round(badgePx * 0.62)} strokeWidth={2.6} />
          </span>
        )}
        {mood === 'proud' && !reduce && (
          <motion.span aria-hidden className="absolute -left-1 -top-1 text-amber" initial={{ scale: 0, opacity: 0 }} animate={{ scale: [0, 1.2, 1], opacity: [0, 1, 0.9], rotate: [0, 20, 0] }} transition={{ duration: 0.6 }}>
            <Sparkles size={Math.round(size * 0.34)} strokeWidth={2.4} />
          </motion.span>
        )}
      </motion.div>}
      <div aria-live="polite" className="min-w-0 flex-1">
        {line && (
          <motion.p key={line} data-testid="bolo-line" initial={reduce ? false : { opacity: 0, scale: 0.92, x: -6 }} animate={{ opacity: 1, scale: 1, x: 0 }} transition={{ duration: 0.2 }}
            className="relative inline-block max-w-full rounded-[16px] bg-surface2 px-3.5 py-2 text-[14px] font-semibold leading-snug [html[lang=hi]_&]:leading-[1.5] text-ink">
            {mood !== 'supportive' && <span aria-hidden className="absolute -left-1 top-1/2 -mt-1.5 w-3 h-3 rotate-45 bg-surface2 rounded-[3px]" />}
            <span className="sr-only">{et('engage.bolo.says', { name })}: </span>{line}
          </motion.p>
        )}
      </div>
    </div>
  );
}

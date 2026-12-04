// Phase 2 "shorter onboarding": the setup questions that used to come before Home (level check, tutor choice, call
// times) are asked later, one at a time, when they are first useful: on the recap after a talk. Each shows once until the
// learner opens it or taps "Not now". The "asked" marks live on this phone only (a nudge, not account data).
import { motion } from 'framer-motion';
import { CalendarClock, ChevronRight, Gauge, Sparkles } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { item } from '@/components/ui';
import { companionById } from '@/lib/data';
import { haptic, measuredLevel, useStore } from '@/lib/store';
import { useT, type Key } from '@/lib/i18n';

export type LaterId = 'level' | 'tutor' | 'times';
const KEY = 'bolo-later-v1';
function asked(): LaterId[] { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
/** Remember that this question was asked (opened or "Not now"), so it does not come back. */
export function markAsked(id: LaterId) { try { const a = asked(); if (!a.includes(id)) localStorage.setItem(KEY, JSON.stringify([...a, id])); } catch { /* storage blocked: it may show again */ } }

const ITEMS: { id: LaterId; to: string; icon: ReactNode; title: Key; sub: Key }[] = [
  { id: 'level', to: '/assessment', icon: <Gauge size={20} />, title: 'later.level', sub: 'later.levelSub' },
  { id: 'tutor', to: '/companion', icon: <Sparkles size={20} />, title: 'later.tutor', sub: 'later.tutorSub' },
  { id: 'times', to: '/rhythm', icon: <CalendarClock size={20} />, title: 'later.times', sub: 'later.timesSub' },
];

/** The next setup question still open, or null. The level check counts as done once a level was measured. */
export function nextLater(hasLevel: boolean): (typeof ITEMS)[number] | null {
  const a = asked();
  return ITEMS.find((i) => !a.includes(i.id) && !(i.id === 'level' && hasLevel)) ?? null;
}

/** One small card with the next open question ("Find your level", "Choose your tutor", "Pick call times") and "Not now". */
export function LaterNudge() {
  const navigate = useNavigate();
  const tl = useT();
  const hasLevel = useStore((s) => !!measuredLevel(s.dna));
  const name = companionById(useStore((s) => s.companionId)).name;
  const [hidden, setHidden] = useState(false);       // "Not now": gone for this recap; the next question waits for the next talk
  const [next] = useState(() => nextLater(hasLevel));
  if (!next || hidden) return null;
  const open = () => { haptic(); markAsked(next.id); navigate(`${next.to}?later=1`); };
  return (
    <motion.div variants={item} className="mt-3" data-testid="later-nudge" data-later={next.id}>
      <div className="glass rounded-[22px] p-3.5 flex items-center gap-3">
        <button type="button" onClick={open} className="flex-1 min-w-0 flex items-center gap-3 text-left min-h-[48px]">
          <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-cyan/10 text-cyan">{next.icon}</span>
          <span className="flex-1 min-w-0">
            <span className="block font-display font-extrabold text-[15px] leading-tight">{tl(next.title, { name })}</span>
            <span className="block text-[13px] text-muted leading-snug mt-0.5">{tl(next.sub, { name })}</span>
          </span>
          <ChevronRight size={20} className="text-dim shrink-0" aria-hidden />
        </button>
        <button type="button" onClick={() => { haptic(); markAsked(next.id); setHidden(true); }} className="shrink-0 min-h-[44px] px-2 text-[13px] font-bold text-muted">{tl('later.notNow')}</button>
      </div>
    </motion.div>
  );
}

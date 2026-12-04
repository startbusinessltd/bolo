// FEAT-031: the goal tracks list (/tracks).
import { motion } from 'framer-motion';
import { Briefcase, Building2, ChevronRight, GraduationCap } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Ring, Screen, item, stagger } from '@/components/ui';
import { TRACKS, useDoneSteps, type Track } from '@/lib/growth/tracks';
import { pick, useGT } from '@/lib/growth/text';

export const TRACK_ICON = { Briefcase, Building2, GraduationCap } as const;

export function trackProgress(t: Track, done: Set<string>) {
  const n = t.steps.filter((s) => done.has(s.id)).length;
  return { n, total: t.steps.length, pct: Math.round((n / t.steps.length) * 100), next: t.steps.find((s) => !done.has(s.id)) ?? null };
}

export default function Tracks() {
  const g = useGT();
  const navigate = useNavigate();
  const done = useDoneSteps();
  return (
    <Screen back title={g('tracks.title')}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-8 flex flex-col gap-3">
        <motion.p variants={item} className="text-[15px] text-muted">{g('tracks.sub')}</motion.p>
        {TRACKS.map((t) => {
          const p = trackProgress(t, done); const Icon = TRACK_ICON[t.icon];
          return (
            <motion.button key={t.id} variants={item} whileTap={{ scale: 0.98 }} onClick={() => navigate(`/track/${t.id}`)} data-track={t.id}
              className="glass rounded-[24px] p-4 flex items-center gap-3 text-left min-h-[96px]">
              <span className="shrink-0 w-12 h-12 rounded-2xl grid place-items-center bg-cyan/10 text-cyan"><Icon size={24} /></span>
              <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                <span className="font-display font-extrabold text-[17px] text-ink leading-tight">{pick(t.title, g.lang)}</span>
                <span className="text-[13px] text-muted leading-snug">{pick(t.sub, g.lang)}</span>
                <span className="text-[12px] font-bold text-cyan mt-1">{g('tracks.steps', { done: p.n, total: p.total })}</span>
              </span>
              <Ring value={p.pct} size={48} stroke={5} label={g('tracks.steps', { done: p.n, total: p.total })}><span className="text-[12px] font-extrabold text-ink">{p.pct}%</span></Ring>
              <ChevronRight size={18} className="text-muted shrink-0" aria-hidden />
            </motion.button>
          );
        })}
        <motion.p variants={item} className="text-[13px] text-muted">{g('tracks.how')}</motion.p>
      </motion.div>
    </Screen>
  );
}

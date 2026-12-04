// FEAT-031: one goal track (/track/:id): the steps, what is done, and the next step.
import { motion } from 'framer-motion';
import { CheckCircle2, ChevronRight, Circle, Drama, GraduationCap, Mic } from 'lucide-react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { Aurora, Button, Ring, Screen, item, stagger } from '@/components/ui';
import { companionById } from '@/lib/data';
import { stepRoute, trackById, useDoneSteps } from '@/lib/growth/tracks';
import { pick, useGT } from '@/lib/growth/text';
import { TRACK_ICON, trackProgress } from './Tracks';

export default function Track() {
  const g = useGT();
  const navigate = useNavigate();
  const { id } = useParams();
  const done = useDoneSteps();
  const t = trackById(id);
  if (!t) return <Navigate to="/tracks" replace />;
  const p = trackProgress(t, done); const Icon = TRACK_ICON[t.icon];
  return (
    <Screen back title={pick(t.title, g.lang)}
      footer={<Button onClick={() => navigate(stepRoute(p.next ?? t.steps[0]))} data-act="next">{p.next ? `${g('tracks.start')}: ${pick(p.next.title, g.lang)}` : g('tracks.allDone')}</Button>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6 flex flex-col gap-4">
        <motion.section variants={item} className="grad-btn rounded-xl3 p-5 flex items-center gap-4 shadow-glow">
          <Ring value={p.pct} size={84} stroke={8} color="rgb(var(--amber))" label={g('tracks.steps', { done: p.n, total: p.total })}>
            <span className="text-white text-[18px] font-extrabold">{p.pct}%</span>
          </Ring>
          <div className="min-w-0 flex flex-col gap-1">
            <span className="flex items-center gap-2 font-display font-extrabold text-[18px] leading-tight"><Icon size={20} aria-hidden />{pick(t.title, g.lang)}</span>
            <span className="text-[13px] text-white/85">{g('tracks.steps', { done: p.n, total: p.total })}</span>
            <span className="text-[13px] text-white font-semibold" data-next>{p.next ? g('tracks.next', { step: pick(p.next.title, g.lang) }) : g('tracks.allDone')}</span>
          </div>
        </motion.section>
        <ol className="flex flex-col gap-2.5">
          {t.steps.map((s, i) => {
            const ok = done.has(s.id); const isNext = p.next?.id === s.id;
            const meta = s.kind === 'talk' ? g('tracks.with', { name: companionById(s.companion).name }) : s.kind === 'scenario' ? g('tracks.roleplay') : g('tracks.mock');
            const KindIcon = s.kind === 'talk' ? Mic : s.kind === 'scenario' ? Drama : GraduationCap;
            return (
              <motion.li key={s.id} variants={item}>
                <button onClick={() => navigate(stepRoute(s))} data-step={s.id} data-done={ok ? '1' : '0'}
                  className={`w-full glass rounded-[20px] p-3.5 flex items-center gap-3 text-left min-h-[72px] ${isNext ? 'ring-2 ring-cyan/60' : ''}`}>
                  <span className="shrink-0" aria-hidden>{ok ? <CheckCircle2 size={26} className="text-mint" /> : <Circle size={26} className="text-muted" />}</span>
                  <span className="flex-1 min-w-0 flex flex-col">
                    <span className="text-[12px] font-bold text-muted">{i + 1}. <KindIcon size={12} className="inline -mt-0.5" aria-hidden /> {meta} · {g('tracks.min', { n: s.minutes })}</span>
                    <span className="font-display font-extrabold text-[15px] text-ink leading-snug">{pick(s.title, g.lang)}</span>
                    {ok && <span className="sr-only">{g('tracks.done')}</span>}
                  </span>
                  <ChevronRight size={18} className="text-muted shrink-0" aria-hidden />
                </button>
              </motion.li>
            );
          })}
        </ol>
        <p className="text-[13px] text-muted">{g('tracks.how')}</p>
      </motion.div>
    </Screen>
  );
}

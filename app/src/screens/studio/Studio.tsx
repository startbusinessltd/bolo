// Phase B: the Learning Studio hub. Every way to learn (not talk) in one grid: the course, the new labs (grammar,
// reading, writing, dictionary) and the existing listening / pronunciation / vocabulary / stories practice.
// Rings show real progress only (items finished on this phone, words saved).
import { motion } from 'framer-motion';
import { AudioLines, BookA, Route, BookOpen, ChevronRight, GraduationCap, Headphones, Layers, Library, PenLine, SpellCheck, type LucideIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Ring, Screen, item, spring, stagger } from '@/components/ui';
import { BEGINNER_PATH } from '@/lib/config';
import { useT, type Key } from '@/lib/i18n';
import { GRAMMAR_TOPICS } from '@/lib/studio/grammar';
import { useStudio } from '@/lib/studio/progress';
import { PATH_UNITS, unitPassed } from '@/lib/course/path';
import { READINGS } from '@/lib/studio/reading';
import { haptic, useStore } from '@/lib/store';

type Lab = { id: string; to: string; Icon: LucideIcon; tone: string; done?: number; total?: number; count?: number };

export default function Studio() {
  const t = useT();
  const navigate = useNavigate();
  const book = useStudio();
  const words = useStore((s) => s.vocab.length);
  const n = (lab: keyof typeof book) => Object.keys(book[lab] || {}).length;
  const pathPassed = PATH_UNITS.filter(unitPassed).length;
  const labs: Lab[] = [
    ...(BEGINNER_PATH ? [{ id: 'course', to: '/learn', Icon: GraduationCap, tone: 'bg-cyan/10 text-cyan' }] : []),
    { id: 'path', to: '/path', Icon: Route, tone: 'bg-cyan/10 text-cyan', done: pathPassed, total: PATH_UNITS.length },
    { id: 'grammar', to: '/studio/grammar', Icon: SpellCheck, tone: 'bg-violet/15 text-violet', done: n('grammar'), total: GRAMMAR_TOPICS.length },
    { id: 'reading', to: '/studio/reading', Icon: BookOpen, tone: 'bg-mint/15 text-mint', done: n('reading'), total: READINGS.length },
    { id: 'writing', to: '/studio/writing', Icon: PenLine, tone: 'bg-amber/15 text-amber', count: n('writing') },
    { id: 'dictionary', to: '/studio/dictionary', Icon: BookA, tone: 'bg-cyan/10 text-cyan', count: n('dictionary') },
    { id: 'listening', to: '/quiz/listen', Icon: Headphones, tone: 'bg-rose/10 text-rose' },
    { id: 'pronunciation', to: '/quiz/pronounce', Icon: AudioLines, tone: 'bg-violet/15 text-violet' },
    { id: 'vocab', to: '/vocab', Icon: Layers, tone: 'bg-mint/15 text-mint', count: words },
    { id: 'stories', to: '/story', Icon: Library, tone: 'bg-amber/15 text-amber' },
  ];
  return (
    <Screen back title={t('studio.title')}>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 pt-1 pb-6" data-testid="studio">
        <motion.p variants={item} className="text-[14px] text-muted px-1">{t('studio.lead')}</motion.p>
        <div className="grid grid-cols-2 gap-2.5">
          {labs.map((l) => (
            <motion.button key={l.id} variants={item} whileTap={{ scale: 0.97 }} transition={spring} onClick={() => { haptic(); navigate(l.to); }} data-lab={l.id}
              className="glass rounded-[22px] p-3.5 min-h-[128px] flex flex-col justify-between text-left">
              <div className="flex items-start justify-between gap-2">
                <span className={`w-11 h-11 rounded-2xl grid place-items-center ${l.tone}`}><l.Icon size={21} /></span>
                {l.total ? (
                  <span role="img" aria-label={t('studio.doneOf', { n: l.done ?? 0, t: l.total })}>
                    <Ring value={(100 * (l.done ?? 0)) / l.total} size={40} stroke={5} color="rgb(var(--mint))">
                      <span aria-hidden className="text-[12px] font-extrabold tabular-nums">{l.done}</span>
                    </Ring>
                  </span>
                ) : l.count ? <span className="text-[12px] font-extrabold text-muted tabular-nums">{l.count}</span> : <ChevronRight size={18} className="text-dim" aria-hidden />}
              </div>
              <div>
                <div className="font-display font-extrabold text-[15px] leading-tight">{t(`studio.${l.id}` as Key)}</div>
                <div className="mt-0.5 text-[12px] text-muted leading-snug [html[lang=hi]_&]:text-[13px]">{t(`studio.${l.id}Sub` as Key)}</div>
              </div>
            </motion.button>
          ))}
        </div>
      </motion.div>
    </Screen>
  );
}

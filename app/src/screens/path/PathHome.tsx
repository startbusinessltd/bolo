// English Path A2 -> B2: the 30 units by level, the next unit first, and a level-check nudge every 5 passed units.
import { motion } from 'framer-motion';
import { Check, ChevronRight, ClipboardCheck } from 'lucide-react';
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Screen, item, spring, stagger } from '@/components/ui';
import { PATH_LEVELS, PATH_UNITS, RECHECK_EVERY, nextUnit, stepScore, unitPassed, type StepId } from '@/lib/course/path';
import { useT } from '@/lib/i18n';
import { useStudio } from '@/lib/studio/progress';
import { haptic, useStore } from '@/lib/store';

const STEPS: StepId[] = ['phrases', 'practice', 'speak', 'test'];

export default function PathHome() {
  const t = useT();
  const navigate = useNavigate();
  useStudio();                                            // re-render when lab progress changes
  const sessions = useStore((s) => s.sessions);
  const played = useMemo(() => new Set(sessions.map((s) => s.scenario).filter((x): x is string => !!x)), [sessions]);
  const lang = t.lang === 'hi' ? 'hi' : 'en';
  const next = nextUnit();
  const passed = PATH_UNITS.filter(unitPassed).length;
  const go = (to: string) => { haptic(); navigate(to); };
  return (
    <Screen back title={t('epath.title')}>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 pt-1 pb-6" data-testid="path-home">
        <motion.p variants={item} className="text-[14px] text-muted px-1">{t('epath.lead', { n: passed, t: PATH_UNITS.length })}</motion.p>
        <motion.button variants={item} whileTap={{ scale: 0.98 }} transition={spring} onClick={() => go(`/path/${next.id}`)} data-testid="path-next"
          className="w-full rounded-[24px] p-4 flex items-center gap-3 text-left grad-btn">
          <span className="w-14 h-14 rounded-[18px] bg-white/20 grid place-items-center text-[30px] shrink-0" aria-hidden>{next.emoji}</span>
          <span className="flex-1 min-w-0">
            <span className="block text-[11px] font-extrabold tracking-[0.08em] uppercase text-white/80">{t('epath.continue', { level: next.level })}</span>
            <span className="block font-display font-extrabold text-[17px] leading-tight text-white">{next.title[lang]}</span>
            <span className="block text-[13px] text-white/85 truncate">{next.canDo[lang]}</span>
          </span>
          <ChevronRight size={20} className="text-white shrink-0" />
        </motion.button>
        {passed > 0 && passed % RECHECK_EVERY === 0 && (
          <motion.button variants={item} onClick={() => go('/assessment')} data-testid="path-recheck" className="glass w-full rounded-[22px] p-3.5 flex items-center gap-3 text-left">
            <span className="w-10 h-10 rounded-full bg-amber/15 text-amber grid place-items-center shrink-0"><ClipboardCheck size={19} /></span>
            <span className="flex-1 min-w-0">
              <span className="block font-display font-extrabold text-[15px]">{t('epath.recheck')}</span>
              <span className="block text-[13px] text-muted">{t('epath.recheckSub', { n: passed })}</span>
            </span>
            <ChevronRight size={18} className="text-dim shrink-0" />
          </motion.button>
        )}
        {PATH_LEVELS.map((lv) => (
          <motion.div key={lv} variants={item} className="mt-2">
            <div className="eyebrow px-1 mb-2">{t('epath.level', { level: lv })}</div>
            <div className="flex flex-col gap-2">
              {PATH_UNITS.filter((u) => u.level === lv).map((u, i) => {
                const ok = unitPassed(u);
                return (
                  <button key={u.id} onClick={() => go(`/path/${u.id}`)} data-unit={u.id} className={`glass w-full rounded-[20px] min-h-[64px] px-3.5 py-2.5 flex items-center gap-3 text-left ${u.id === next.id ? 'ring-2 ring-cyan' : ''}`}>
                    <span className="w-11 h-11 rounded-2xl bg-surface2 grid place-items-center text-[22px] shrink-0" aria-hidden>{u.emoji}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[11px] font-extrabold text-muted tabular-nums [html[lang=hi]_&]:text-[13px]">{t('epath.unitN', { n: i + 1 })}</span>
                      <span className="block font-display font-extrabold text-[15px] leading-tight">{u.title[lang]}</span>
                      <span className="mt-1.5 flex gap-1" aria-hidden>
                        {STEPS.map((s) => <span key={s} className={`h-1.5 w-6 rounded-full ${stepScore(u, s, played) !== null ? 'bg-mint' : 'bg-ink/10'}`} />)}
                      </span>
                    </span>
                    {ok ? <span className="w-8 h-8 rounded-full bg-mint text-surface grid place-items-center shrink-0" aria-label={t('epath.passed')}><Check size={17} strokeWidth={3} /></span> : <ChevronRight size={18} className="text-dim shrink-0" />}
                  </button>
                );
              })}
            </div>
          </motion.div>
        ))}
      </motion.div>
    </Screen>
  );
}

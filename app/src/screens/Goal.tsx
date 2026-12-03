import { motion } from 'framer-motion';
import { ArrowRight, Briefcase, Check, Clapperboard, GraduationCap, Heart, MessageCircle, Plane, Target, type LucideIcon } from 'lucide-react';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Button, Screen, item, spring, stagger } from '@/components/ui';
import { EXPLAIN_LANGS, GOALS, langByCode, type LangCode } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { useT, type Key } from '@/lib/i18n';
import { Heading, SectionLabel, StepBar } from './parts/OnboardParts';

const ICONS: Record<string, LucideIcon> = { Briefcase, Plane, GraduationCap, MessageCircle, Clapperboard, Heart };
// One tint per goal, from the theme accents.
const TONE: Record<string, { text: string; tile: string; border: string }> = {
  career: { text: 'text-cyan', tile: 'bg-cyan/15 text-cyan', border: 'border-cyan' },
  travel: { text: 'text-mint', tile: 'bg-mint/15 text-mint', border: 'border-mint' },
  exams: { text: 'text-rose', tile: 'bg-rose/10 text-rose', border: 'border-rose' },
  confidence: { text: 'text-amber', tile: 'bg-amber/15 text-amber', border: 'border-amber' },
  culture: { text: 'text-violet', tile: 'bg-violet/15 text-violet', border: 'border-violet' },
  relationships: { text: 'text-rose', tile: 'bg-rose/10 text-rose', border: 'border-rose' },
};
// Shorter tile names where the full label does not fit a third of the row (the full label stays the accessible name).
const SHORT: Record<string, Key> = { relationships: 'goal.relationships.short' };
const GOAL_LABEL: Record<string, Key> = { career: 'goal.career', travel: 'goal.travel', exams: 'goal.exams', confidence: 'goal.confidence', culture: 'goal.culture', relationships: 'goal.relationships' };
const INTENSITY: { value: 5 | 10 | 20; label: Key }[] = [{ value: 5, label: 'goal.casual' }, { value: 10, label: 'goal.regular' }, { value: 20, label: 'goal.serious' }];

export default function Goal() {
  const navigate = useNavigate();
  const t = useT();
  const goals = useStore((s) => s.goals);
  const toggleGoal = useStore((s) => s.toggleGoal);
  const learnLang = useStore((s) => s.learnLang);
  const explainLang = useStore((s) => s.explainLang);
  const intensity = useStore((s) => s.intensity);
  const dailyGoal = useStore((s) => s.dailyGoal);
  const set = useStore((s) => s.set);

  // A language's name is not translated: English UI shows the English name, other UIs the language's own name.
  const learnName = t.lang === 'en' ? langByCode(learnLang).name : langByCode(learnLang).native;
  const explainOptions = EXPLAIN_LANGS.filter((c) => c !== learnLang);
  // Show what is already saved: the explain language (or the same fallback the language step uses when it clashes) and the saved minutes.
  const explainShown: LangCode = explainLang !== learnLang ? explainLang : (learnLang === 'hi' ? 'en' : 'hi');
  useEffect(() => { if (explainLang === learnLang && explainOptions.includes(explainShown)) set({ explainLang: explainShown }); }, [explainLang, learnLang]); // eslint-disable-line react-hooks/exhaustive-deps
  const minutes = INTENSITY.some((o) => o.value === dailyGoal) ? dailyGoal : intensity;

  return (
    <Screen back footer={<Button disabled={goals.length === 0} icon={goals.length ? <ArrowRight size={20} /> : undefined} onClick={() => navigate('/permission')}>{goals.length ? t('goal.continue') : t('goal.pickOne')}</Button>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6">
        <StepBar step={2} />
        <Heading lead={t('goal.lead')}>{t.rich('goal.title', { name: learnName })}</Heading>

        <motion.div variants={item} className="grid grid-cols-3 gap-2">
          {GOALS.map((g) => {
            const Icon = ICONS[g.icon] ?? Target;
            const on = goals.includes(g.id);
            const tone = TONE[g.id] ?? TONE.career;
            const label = GOAL_LABEL[g.id] ? t(GOAL_LABEL[g.id]) : g.label;
            return (
              <motion.button key={g.id} whileTap={{ scale: 0.95 }} transition={spring} onClick={() => { haptic(); toggleGoal(g.id); }} aria-pressed={on} aria-label={label}
                className={`relative min-h-[96px] p-3 rounded-[20px] border-2 flex flex-col items-start justify-between gap-2 text-left transition-colors ${on ? `bg-surface ${tone.border} shadow-[var(--card-shadow)]` : 'glass !border-transparent'}`}>
                {on && <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-mint text-bg grid place-items-center"><Check size={12} strokeWidth={3.5} /></span>}
                <span className={`w-[38px] h-[38px] rounded-xl grid place-items-center ${on ? tone.tile : 'bg-ink/5 ' + tone.text}`}><Icon size={20} strokeWidth={2.3} /></span>
                <span className="font-display font-extrabold text-[14px] text-ink leading-tight [html[lang=hi]_&]:leading-snug" aria-hidden>{SHORT[g.id] ? t(SHORT[g.id]) : label}</span>
              </motion.button>
            );
          })}
        </motion.div>

        <motion.div variants={item} className="mt-6">
          <SectionLabel>{t('goal.explainLabel')}</SectionLabel>
          <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-5 px-5">
            {explainOptions.map((c) => {
              const on = explainShown === c;
              return (
                <motion.button key={c} whileTap={{ scale: 0.95 }} transition={spring} onClick={() => { haptic(); set({ explainLang: c }); }} aria-pressed={on}
                  className={`shrink-0 min-h-[44px] px-4 rounded-full border-2 text-[15px] font-bold transition-colors ${on ? 'bg-amber border-amber text-bg' : 'border-ink/15 text-ink'}`}>
                  {langByCode(c).native}
                </motion.button>
              );
            })}
          </div>
          <p className="text-[12px] text-dim mt-2 [html[lang=hi]_&]:text-[13px]">{t('goal.changeAnytime')}</p>
        </motion.div>

        <motion.div variants={item} className="mt-6">
          <SectionLabel>{t('goal.daily')}</SectionLabel>
          <div className="flex gap-2" role="radiogroup" aria-label={t('goal.daily')}>
            {INTENSITY.map((o) => {
              const on = minutes === o.value;
              return (
                <button key={o.value} role="radio" aria-checked={on} onClick={() => { haptic(); set({ intensity: o.value, dailyGoal: o.value }); }}
                  className={`flex-1 min-h-[68px] rounded-[18px] flex flex-col items-center justify-center gap-0.5 px-1.5 py-3 transition-colors ${on ? 'grad-btn lip' : 'glass'}`}>
                  <span className={`font-display font-extrabold text-[20px] leading-none ${on ? 'text-white' : 'text-ink'}`}>{t('goal.minutes', { n: o.value })}</span>
                  <span className={`text-[12px] font-bold [html[lang=hi]_&]:text-[13px] ${on ? 'text-white/85' : 'text-muted'}`}>{t(o.label)}</span>
                </button>
              );
            })}
          </div>
        </motion.div>
      </motion.div>
    </Screen>
  );
}

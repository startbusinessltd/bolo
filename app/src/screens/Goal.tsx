import { motion } from 'framer-motion';
import { ArrowRight, Briefcase, Check, Clapperboard, GraduationCap, Heart, MessageCircle, Plane, Target, type LucideIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Button, Chip, IconBadge, Screen, Segmented, item, spring, stagger } from '@/components/ui';
import { EXPLAIN_LANGS, GOALS, langByCode } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { Heading, SectionLabel, StepBar } from './parts/OnboardParts';

const ICONS: Record<string, LucideIcon> = { Briefcase, Plane, GraduationCap, MessageCircle, Clapperboard, Heart };

export default function Goal() {
  const navigate = useNavigate();
  const goals = useStore((s) => s.goals);
  const toggleGoal = useStore((s) => s.toggleGoal);
  const learnLang = useStore((s) => s.learnLang);
  const explainLang = useStore((s) => s.explainLang);
  const intensity = useStore((s) => s.intensity);
  const set = useStore((s) => s.set);

  return (
    <Screen back footer={<Button disabled={goals.length === 0} icon={<ArrowRight size={20} />} onClick={() => navigate('/permission')}>Continue</Button>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6">
        <StepBar value={50} step={2} />
        <Heading lead="Why are you learning?">Your <em>mission</em></Heading>

        <motion.div variants={item} className="grid grid-cols-3 gap-3">
          {GOALS.map((g) => {
            const Icon = ICONS[g.icon] ?? Target;
            const on = goals.includes(g.id);
            return (
              <motion.button key={g.id} whileTap={{ scale: 0.95 }} transition={spring} onClick={() => { haptic(); toggleGoal(g.id); }} aria-pressed={on}
                className={`relative glass rounded-xl2 aspect-square min-h-[104px] flex flex-col items-center justify-center gap-2.5 px-1 transition-colors ${on ? '!border-cyan' : ''}`}>
                {on && <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-cyan text-white grid place-items-center"><Check size={12} strokeWidth={3} /></span>}
                <IconBadge size={44}><Icon size={20} /></IconBadge>
                <span className="font-display font-bold text-[13px] text-ink leading-tight text-center">{g.label}</span>
              </motion.button>
            );
          })}
        </motion.div>
        <motion.p variants={item} className="text-[13px] text-muted mt-3">Pick one or more.</motion.p>

        <motion.div variants={item} className="mt-7">
          <SectionLabel>Explain things to me in</SectionLabel>
          <div className="flex flex-wrap gap-2.5">
            {EXPLAIN_LANGS.filter((c) => c !== learnLang).map((c) => (
              <Chip key={c} active={explainLang === c} onClick={() => set({ explainLang: c })}>{langByCode(c).native}</Chip>
            ))}
          </div>
        </motion.div>

        <motion.div variants={item} className="mt-7">
          <SectionLabel>Daily rhythm</SectionLabel>
          <Segmented<5 | 10 | 20> id="intensity" value={intensity} onChange={(v) => set({ intensity: v, dailyGoal: v })}
            options={[{ value: 5, label: 'Casual', sub: '5 min' }, { value: 10, label: 'Regular', sub: '10 min' }, { value: 20, label: 'Serious', sub: '20 min' }]} />
        </motion.div>
      </motion.div>
    </Screen>
  );
}

// The "Bolo Learning Loop" on Home: today's four steps for this learner — learn, practise with AI, talk to a person,
// see the report — tuned by who they are (student / job seeker / working / daily life). Ticks come from real activity
// today only (words saved today, a role-play finished today); nothing is ticked as a guess.
import { motion } from 'framer-motion';
import { BarChart3, BookOpen, Check, ChevronRight, Drama, Users } from 'lucide-react';
import { useMemo } from 'react';
import { spring } from '@/components/ui';
import { nextUnit } from '@/lib/course/path';
import { LEARNER_TYPES, isLearnerType, learnerTypeOf, scenariosFor, type LearnerType } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';

const TITLE: Record<LearnerType | '', string> = {
  student: 'Your student path today',
  jobseeker: 'Your interview path today',
  professional: 'Your work English today',
  daily: 'Your daily English today',
  '': 'Your learning loop today',
};
const TYPE_SHORT: Record<LearnerType, string> = { student: 'Student', jobseeker: 'Job seeker', professional: 'Working', daily: 'Daily life' };
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

export function LoopCard({ go, course, people }: { go: (to: string) => void; course: boolean; people: boolean }) {
  const goals = useStore((s) => s.goals);
  const sessions = useStore((s) => s.sessions);
  const set = useStore((s) => s.set);
  const type = learnerTypeOf(goals);
  // learners who set up Bolo before "I am a..." existed pick it here, with one tap (same rule as the goal screen)
  const pickType = (id: LearnerType) => {
    haptic();
    const def = LEARNER_TYPES.find((x) => x.id === id)?.goals ?? [];
    const rest = goals.filter((g) => !isLearnerType(g));
    set({ goals: [id, ...rest, ...def.filter((g) => !rest.includes(g))] });
  };
  const scene = useMemo(() => scenariosFor(goals)[0], [goals]);
  const unit = nextUnit();
  const today = startOfToday();
  const playedToday = sessions.some((s) => s.kind === 'scenario' && s.date >= today);
  const last = sessions.find((s) => s.date >= today) ?? null;

  const steps = [
    // beginners continue their course; everyone else gets the next English Path unit (A2 -> B2)
    course ? { id: 'learn', Icon: BookOpen, title: 'Learn: next lesson', sub: 'Your course', done: false, to: '/learn' }
      : { id: 'learn', Icon: BookOpen, title: `Learn: ${unit.title.en}`, sub: `English Path · ${unit.level}`, done: false, to: `/path/${unit.id}` },
    { id: 'practise', Icon: Drama, title: `Practise: ${scene.title}`, sub: `With AI · ${scene.minutes} min · ${scene.level}`, done: playedToday, to: `/scenario/${scene.id}` },
    ...(people ? [{ id: 'people', Icon: Users, title: 'Talk to a real person', sub: 'Bolo Connect · optional', done: false, to: '/community' }] : []),
    { id: 'report', Icon: BarChart3, title: 'See your report', sub: last ? 'What you said well, what to fix' : 'After your first talk today', done: false, to: last ? `/recap/${last.id}` : '/progress' },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done) ?? steps[steps.length - 1];

  return (
    <div className="glass rounded-xl3 p-3.5" data-testid="loop-card" data-type={type || 'none'}>
      <div className="flex items-baseline justify-between gap-2 px-1">
        <span className="font-display font-extrabold text-[16px]">{TITLE[type]}</span>
        <span className="text-[12px] font-bold text-muted tabular-nums">{doneCount} / {steps.length}</span>
      </div>
      {!type && (
        <div className="mt-2 px-1" data-testid="loop-who">
          <p className="text-[13px] text-muted">Tell Bolo who you are, and today's steps fit you:</p>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="I am a">
            {LEARNER_TYPES.map((x) => (
              <button key={x.id} onClick={() => pickType(x.id)} data-type={x.id} className="min-h-[40px] px-3.5 rounded-full bg-cyan/10 text-cyan font-display font-extrabold text-[13px]">{TYPE_SHORT[x.id]}</button>
            ))}
          </div>
        </div>
      )}
      <ol className="mt-2 flex flex-col">
        {steps.map((s, i) => (
          <li key={s.id}>
            <motion.button whileTap={{ scale: 0.98 }} transition={spring} onClick={() => go(s.to)} data-step={s.id}
              aria-label={`Step ${i + 1}: ${s.title}. ${s.sub}${s.done ? '. Done' : ''}`}
              className={`w-full min-h-[56px] rounded-[18px] px-2 py-2 flex items-center gap-3 text-left ${s === next ? 'bg-cyan/[0.08]' : ''}`}>
              <span className={`relative w-9 h-9 shrink-0 rounded-full grid place-items-center ${s.done ? 'bg-mint text-surface' : s === next ? 'bg-cyan text-white' : 'bg-ink/[0.07] text-dim'}`}>
                {s.done ? <Check size={17} strokeWidth={3.2} /> : <s.Icon size={17} />}
              </span>
              <span className="flex-1 min-w-0">
                <span className={`block font-display font-extrabold text-[14.5px] leading-tight truncate ${s.done ? 'text-muted line-through decoration-2' : ''}`}>{s.title}</span>
                <span className="block text-[12.5px] text-muted truncate">{s.sub}</span>
              </span>
              <ChevronRight size={18} className="text-dim shrink-0" aria-hidden />
            </motion.button>
          </li>
        ))}
      </ol>
    </div>
  );
}

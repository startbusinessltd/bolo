// The "Bolo Learning Loop" on Home: today's four steps for this learner — learn, practise with AI, talk to a person,
// see the report — tuned by who they are (student / job seeker / working / daily life). Ticks come from real activity
// today only (words saved today, a role-play finished today); nothing is ticked as a guess.
import { motion } from 'framer-motion';
import { BarChart3, BookOpen, BriefcaseBusiness, Check, ChevronRight, Drama, GraduationCap, House, Laptop, Users } from 'lucide-react';
import { useCallback, useMemo } from 'react';
import { spring } from '@/components/ui';
import { nextUnit } from '@/lib/course/path';
import { GOALS, LEARNER_TYPES, isLearnerType, learnerTypeOf, scenariosFor, type LearnerType } from '@/lib/data';
import { useTd } from '@/lib/dataText';
import { translate, useT, type Key } from '@/lib/i18n';
import { haptic, useStore } from '@/lib/store';

// Plan days, plan focus and talk topics are saved and sent in English; these show the known ones in the app language.
// A learner's own words (and AI-written titles that are not in the list) are shown as they are.
const TOPIC_KEYS: Key[] = ['topic.yourDay', 'topic.reviewWords', 'topic.grammarQuiz', 'topic.pronChallenge', 'topic.dailyChallenge', 'topic.introduce', 'topic.weeklyCheck', 'topic.food', 'topic.gd', 'topic.interview', 'topic.airport', 'topic.ielts', 'topic.newPeople', 'topic.festivals', 'topic.communication', 'topic.confidence', 'topic.newWords', 'topic.work', 'topic.news', 'topic.favFood', 'topic.visit', 'topic.routine', 'topic.movie', 'topic.bestFriend', 'topic.weekends', 'topic.homeTown', 'topic.speakingConfidence', 'topic.everyDay', 'topic.skill.vocabulary', 'topic.skill.grammar', 'topic.skill.pronunciation', 'topic.skill.listening', 'topic.skill.speaking', 'topic.skill.conversation'];
export function useTopicText() {
  const t = useT();
  const td = useTd();
  return useCallback((text: string): string => {
    if (t.lang === 'en') return text;
    const known = (x: string): string | null => {
      if (x === 'Free talk') return t('live.freeTalk');
      if (x === 'your day') return t('topic.yourDayShort');
      const key = TOPIC_KEYS.find((k) => translate('en', k) === x);
      return key ? t(key) : null;
    };
    const whole = known(text);
    if (whole) return whole;
    const arg = (x: string) => known(x) ?? td(x);
    let m = /^Words for (.+)$/.exec(text);
    if (m) return t('topic.wordsFor', { x: arg(m[1]) });
    m = /^Quick (\w+) quiz$/.exec(text);
    if (m) return t('topic.quickQuiz', { x: arg(m[1]) });
    m = /^Talk about (.+)$/.exec(text);
    if (m) return t('topic.about', { x: arg(m[1]) });
    m = /^(Vocabulary|Grammar|Pronunciation|Listening|Speaking|Conversation) challenge$/.exec(text);
    if (m) return t('topic.skillChallenge', { x: arg(m[1].toLowerCase()) });
    const word = /^(\w+) speaking$/.exec(text)?.[1];
    const goal = GOALS.find((g) => g.id === word);
    if (goal) return t('topic.goalSpeaking', { x: td(goal.label) });
    return td(text);
  }, [t, td]);
}

const TITLE: Record<LearnerType | '', Key> = {
  student: 'loop.title.student',
  jobseeker: 'loop.title.jobseeker',
  professional: 'loop.title.professional',
  daily: 'loop.title.daily',
  '': 'loop.title.none',
};
const TYPE_SHORT: Record<LearnerType, Key> = { student: 'loop.type.student', jobseeker: 'loop.type.jobseeker', professional: 'loop.type.professional', daily: 'loop.type.daily' };
const TYPE_ICON = { student: GraduationCap, jobseeker: BriefcaseBusiness, professional: Laptop, daily: House } as const;
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

export function LoopCard({ go, course, people }: { go: (to: string) => void; course: boolean; people: boolean }) {
  const t = useT();
  const td = useTd();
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
    course ? { id: 'learn', Icon: BookOpen, title: t('loop.learnNext'), sub: t('loop.course'), done: false, to: '/learn' }
      : { id: 'learn', Icon: BookOpen, title: t('loop.learnUnit', { title: unit.title[t.lang] }), sub: t('loop.path', { level: unit.level }), done: false, to: `/path/${unit.id}` },
    { id: 'practise', Icon: Drama, title: t('loop.practise', { title: td(scene.title) }), sub: t('loop.withAi', { n: scene.minutes, level: scene.level }), done: playedToday, to: `/scenario/${scene.id}` },
    ...(people ? [{ id: 'people', Icon: Users, title: t('loop.person'), sub: t('loop.optional'), done: false, to: '/community' }] : []),
    { id: 'report', Icon: BarChart3, title: t('loop.report'), sub: last ? t('loop.reportSub') : t('loop.reportLater'), done: false, to: last ? `/recap/${last.id}` : '/progress' },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done) ?? steps[steps.length - 1];

  // The path is a line of stops, not a box: only the next stop is raised, so there is one obvious thing to do.
  return (
    <section data-testid="loop-card" data-type={type || 'none'}>
      <div className="flex items-baseline justify-between gap-3 mb-1.5">
        <h2 className="font-display font-extrabold text-[15px] leading-tight">{t(TITLE[type])}</h2>
        <span className="text-[13px] font-bold text-muted tabular-nums whitespace-nowrap">{doneCount} / {steps.length}</span>
      </div>
      <div className="mb-2">
        {!type && <p className="mb-2 text-[13px] text-muted" data-testid="loop-who">{t('loop.who')}</p>}
        <div className="flex gap-1.5" role="group" aria-label={t('loop.iam')}>
          {LEARNER_TYPES.map((x) => {
            const Icon = TYPE_ICON[x.id];
            return (
              <button key={x.id} onClick={() => { if (x.id !== type) pickType(x.id); }} data-type={x.id} aria-pressed={x.id === type} className="flex-auto min-w-0 min-h-[44px] -my-1.5 flex items-stretch py-1.5">
                <span className={`w-full min-h-[32px] py-1 px-1.5 rounded-full flex items-center justify-center gap-1 font-display font-extrabold text-[10.5px] leading-[1.15] text-center ${x.id === type ? 'grad-btn' : 'bg-cyan/10 text-cyan'}`}>
                  <Icon size={14} className="shrink-0" aria-hidden />{t(TYPE_SHORT[x.id])}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <ol className="flex flex-col">
        {steps.map((s, i) => (
          <li key={s.id} className="relative">
            {i < steps.length - 1 && <span aria-hidden className={`absolute left-[25px] top-1/2 h-full w-[2px] ${s.done ? 'bg-mint' : 'bg-ink/15'}`} />}
            <motion.button whileTap={{ scale: 0.98 }} transition={spring} onClick={() => go(s.to)} data-step={s.id}
              aria-label={t(s.done ? 'loop.stepDone' : 'loop.step', { n: i + 1, title: s.title, sub: s.sub })}
              className={`relative w-full min-h-[48px] rounded-2xl px-3 py-1.5 flex items-center gap-2.5 text-left ${s === next ? 'glass !border-cyan/50' : ''}`}>
              <span className={`relative w-7 h-7 shrink-0 rounded-full grid place-items-center ${s.done ? 'bg-mint text-surface' : s === next ? 'bg-cyan text-surface' : 'bg-surface text-dim border-2 border-ink/15'}`}>
                {s.done ? <Check size={14} strokeWidth={3.2} /> : <s.Icon size={14} />}
              </span>
              <span className="flex-1 min-w-0">
                <span className={`block font-display font-extrabold text-[13px] leading-snug line-clamp-2 ${s.done ? 'text-muted' : ''}`}>{s.title}</span>
                <span className="block text-[11px] text-muted truncate">{s.sub}</span>
              </span>
              {s === next
                ? <span aria-hidden className="shrink-0 h-8 px-3 rounded-full grad-btn inline-flex items-center font-display font-extrabold text-[12px]">{t('loop.start')}</span>
                : <ChevronRight size={18} className="text-dim shrink-0" aria-hidden />}
            </motion.button>
          </li>
        ))}
      </ol>
    </section>
  );
}

// Grammar Lab (Learning Studio): 24 short grammar topics, A1 -> B2. List -> topic (rule, examples, common mistake)
// -> 8 quick exercises. The best score per topic is kept on this phone (lib/studio/progress).
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Check, ChevronRight, RotateCcw, Volume2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Bar, Button, Pill, Screen, item, stagger } from '@/components/ui';
import { useUiLang } from '@/lib/i18n';
import { haptic } from '@/lib/store';
import { GRAMMAR_TOPICS, grammarById, type GrammarLevel, type GrammarTopic } from '@/lib/studio/grammar';
import { markDone, scoreOf, useStudio } from '@/lib/studio/progress';
import { speak } from '@/lib/voice';

const TXT = {
  en: {
    title: 'Grammar Lab', intro: 'Short rules, real examples, 8 quick questions each.', done: 'done', best: 'Best', // i18n-ok: own en/hi table, picked by the app language
    rule: 'The rule', examples: 'Examples', listen: 'Listen', mistake: 'Common mistake', practise: 'Practise (8 questions)',
    question: 'Question', of: 'of', correct: 'Correct!', wrong: 'Not quite', next: 'Next', finish: 'See score',
    score: 'Your score', again: 'Try again', nextTopic: 'Next topic', allTopics: 'All topics', notFound: 'This topic was not found.',
    great: 'Great work!', good: 'Good. A little more practice will help.', low: 'Read the rule again and try once more.',
    levels: { A1: 'Beginner', A2: 'Elementary', B1: 'Intermediate', B2: 'Upper intermediate' } as Record<GrammarLevel, string>,
  },
  hi: {
    title: 'ग्रामर लैब', intro: 'छोटे नियम, असली उदाहरण, हर विषय में 8 छोटे सवाल।', done: 'पूरे', best: 'सबसे अच्छा', // i18n-ok: own en/hi table, picked by the app language
    rule: 'नियम', examples: 'उदाहरण', listen: 'सुनें', mistake: 'आम गलती', practise: 'अभ्यास करें (8 सवाल)',
    question: 'सवाल', of: '/', correct: 'सही!', wrong: 'सही नहीं', next: 'आगे', finish: 'स्कोर देखें',
    score: 'आपका स्कोर', again: 'फिर से करें', nextTopic: 'अगला विषय', allTopics: 'सभी विषय', notFound: 'यह विषय नहीं मिला।',
    great: 'बहुत बढ़िया!', good: 'अच्छा है। थोड़ा और अभ्यास करें।', low: 'नियम एक बार फिर पढ़ें और दोबारा कोशिश करें।',
    levels: { A1: 'शुरुआती', A2: 'प्रारंभिक', B1: 'मध्यम', B2: 'उच्च मध्यम' } as Record<GrammarLevel, string>,
  },
};
const LEVELS: GrammarLevel[] = ['A1', 'A2', 'B1', 'B2'];
const small = '[html[lang=hi]_&]:text-[13px]';

export default function GrammarLab() {
  const { id } = useParams<{ id?: string }>();
  return id ? <TopicScreen key={id} id={id} /> : <TopicList />;
}

function Mark({ score }: { score: number | null }) {
  if (score === null) return null;
  const tone = score >= 80 ? 'text-mint bg-mint/15' : score >= 50 ? 'text-amber bg-amber/15' : 'text-rose bg-rose/15';
  return (
    <span className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[12px] ${small} font-bold tabular-nums ${tone}`}>
      {score >= 80 && <Check size={13} strokeWidth={3} />}{score}%
    </span>
  );
}

function TopicList() {
  const lang = useUiLang();
  const t = TXT[lang];
  const navigate = useNavigate();
  useStudio();
  const done = GRAMMAR_TOPICS.filter((g) => scoreOf('grammar', g.id) !== null).length;
  return (
    <Screen back title={t.title}>
      <div data-testid="grammar-lab" className="pb-8">
        <div className="glass rounded-[20px] p-4">
          <p className="text-[14px] text-muted">{t.intro}</p>
          <div className="mt-3 flex items-center gap-3">
            <Bar value={(done / GRAMMAR_TOPICS.length) * 100} className="flex-1" />
            <span className={`text-[12px] ${small} font-bold text-muted tabular-nums`}>{done} / {GRAMMAR_TOPICS.length} {t.done}</span>
          </div>
        </div>
        {LEVELS.map((lv) => {
          const list = GRAMMAR_TOPICS.filter((g) => g.level === lv);
          if (!list.length) return null;
          return (
            <section key={lv} className="mt-5" aria-label={`${lv} ${t.levels[lv]}`}>
              <h2 className="flex items-baseline gap-2 px-1 mb-2">
                <span className="font-display font-extrabold text-[18px] text-cyan">{lv}</span>
                <span className="text-[13px] text-muted">{t.levels[lv]}</span>
              </h2>
              <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-2">
                {list.map((g) => (
                  <motion.div key={g.id} variants={item}>
                    <button data-topic={g.id} onClick={() => { haptic(); navigate('/studio/grammar/' + g.id); }}
                      className="glass rounded-[20px] w-full min-h-[60px] px-4 py-3 flex items-center gap-3 text-left active:scale-[0.98] transition-transform">
                      <span className="flex-1 min-w-0 font-display font-bold text-[15px] leading-snug">{g.title[lang]}</span>
                      <Mark score={scoreOf('grammar', g.id)} />
                      <ChevronRight size={18} className="text-dim shrink-0" />
                    </button>
                  </motion.div>
                ))}
              </motion.div>
            </section>
          );
        })}
      </div>
    </Screen>
  );
}

type Phase = 'learn' | 'quiz' | 'end';

function TopicScreen({ id }: { id: string }) {
  const lang = useUiLang();
  const t = TXT[lang];
  const navigate = useNavigate();
  useStudio();
  const topic = grammarById(id);
  const [phase, setPhase] = useState<Phase>('learn');
  const [q, setQ] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);

  const nextTopic = useMemo(() => {
    const i = GRAMMAR_TOPICS.findIndex((g) => g.id === id);
    return i >= 0 ? GRAMMAR_TOPICS[(i + 1) % GRAMMAR_TOPICS.length] : undefined;
  }, [id]);

  useEffect(() => { if (phase === 'end' && topic) markDone('grammar', topic.id, Math.round((score / topic.exercises.length) * 100)); }, [phase, topic, score]);

  if (!topic) {
    return (
      <Screen back title={t.title}>
        <div data-testid="grammar-topic" className="pt-10 text-center">
          <p className="text-muted">{t.notFound}</p>
          <Button variant="ghost" className="mt-6" onClick={() => navigate('/studio/grammar', { replace: true })}>{t.allTopics}</Button>
        </div>
      </Screen>
    );
  }

  const total = topic.exercises.length;
  const start = () => { setQ(0); setPicked(null); setScore(0); setPhase('quiz'); };
  const pick = (i: number) => {
    if (picked !== null) return;
    const right = i === topic.exercises[q].answer;
    haptic(right ? 12 : [20, 40, 20]);
    setPicked(i);
    if (right) setScore((s) => s + 1);
  };
  const next = () => {
    if (q + 1 >= total) { setPhase('end'); return; }
    setQ(q + 1); setPicked(null);
  };

  return (
    <Screen back={phase === 'learn' ? true : () => { haptic(); setPhase('learn'); }} title={topic.title[lang]}>
      <div data-testid="grammar-topic" data-phase={phase} className="pb-8">
        {phase === 'learn' && <Learn topic={topic} lang={lang} onStart={start} best={scoreOf('grammar', topic.id)} />}
        {phase === 'quiz' && (
          <Quiz topic={topic} lang={lang} q={q} picked={picked} onPick={pick} onNext={next} />
        )}
        {phase === 'end' && (
          <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="pt-4">
            <div className="glass rounded-[20px] p-6 text-center" data-testid="grammar-score">
              <div className={`text-[12px] ${small} font-bold uppercase tracking-wide text-muted`}>{t.score}</div>
              <div className={`mt-2 font-display font-extrabold text-[44px] tabular-nums ${score >= 7 ? 'text-mint' : score >= 4 ? 'text-amber' : 'text-rose'}`}>{score} / {total}</div>
              <Bar value={(score / total) * 100} className="mt-3" color={score >= 7 ? 'rgb(var(--mint))' : score >= 4 ? 'rgb(var(--amber))' : 'rgb(var(--rose))'} />
              <p className="mt-4 text-[15px]">{score >= 7 ? t.great : score >= 4 ? t.good : t.low}</p>
            </div>
            <div className="mt-5 flex flex-col gap-3">
              <Button variant="ghost" icon={<RotateCcw size={18} />} onClick={start}>{t.again}</Button>
              {nextTopic && <Button icon={<ArrowRight size={18} />} onClick={() => navigate('/studio/grammar/' + nextTopic.id, { replace: true })}>{t.nextTopic}</Button>}
              <Button variant="soft" onClick={() => navigate('/studio/grammar', { replace: true })}>{t.allTopics}</Button>
            </div>
          </motion.div>
        )}
      </div>
    </Screen>
  );
}

function Learn({ topic, lang, onStart, best }: { topic: GrammarTopic; lang: 'en' | 'hi'; onStart: () => void; best: number | null }) {
  const t = TXT[lang];
  return (
    <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3">
      <motion.div variants={item} className="flex items-center gap-2">
        <Pill tone="accent">{topic.level} · {t.levels[topic.level]}</Pill>
        {best !== null && <Pill tone={best >= 80 ? 'mint' : 'amber'}>{t.best}: {best}%</Pill>}
      </motion.div>
      <motion.div variants={item} className="glass rounded-[20px] p-4">
        <div className={`text-[12px] ${small} font-bold uppercase tracking-wide text-cyan`}>{t.rule}</div>
        <ul className="mt-2 flex flex-col gap-2">
          {topic.rule[lang].map((line, i) => (
            <li key={i} className="flex gap-2.5 text-[15px] leading-snug">
              <span className="mt-[7px] w-1.5 h-1.5 rounded-full bg-cyan shrink-0" />{line}
            </li>
          ))}
        </ul>
      </motion.div>
      <motion.div variants={item} className="glass rounded-[20px] p-4">
        <div className={`text-[12px] ${small} font-bold uppercase tracking-wide text-cyan`}>{t.examples}</div>
        <ul className="mt-1 flex flex-col">
          {topic.examples.map((s, i) => (
            <li key={i} lang="en" className="flex items-center gap-2 py-1.5 border-b border-ink/5 last:border-0">
              <span className="flex-1 text-[15px]">{s}</span>
              <button aria-label={`${t.listen}: ${s}`} title={t.listen} onClick={() => { haptic(); void speak(s, { lang: 'en' }); }}
                className="w-11 h-11 shrink-0 grid place-items-center rounded-full bg-cyan/10 text-cyan active:scale-90 transition-transform">
                <Volume2 size={18} />
              </button>
            </li>
          ))}
        </ul>
      </motion.div>
      {topic.mistake && (
        <motion.div variants={item} className="glass rounded-[20px] p-4" data-testid="grammar-mistake">
          <div className={`text-[12px] ${small} font-bold uppercase tracking-wide text-amber`}>{t.mistake}</div>
          <div lang="en" className="mt-2 flex items-start gap-2 text-[15px]">
            <X size={18} className="text-rose shrink-0 mt-0.5" /><span className="line-through decoration-rose/70 text-muted">{topic.mistake.wrong}</span>
          </div>
          <div lang="en" className="mt-1.5 flex items-start gap-2 text-[15px] font-semibold">
            <Check size={18} className="text-mint shrink-0 mt-0.5" /><span>{topic.mistake.right}</span>
          </div>
        </motion.div>
      )}
      <motion.div variants={item} className="mt-2">
        <Button onClick={onStart} data-testid="grammar-start">{t.practise}</Button>
      </motion.div>
    </motion.div>
  );
}

function Quiz({ topic, lang, q, picked, onPick, onNext }: { topic: GrammarTopic; lang: 'en' | 'hi'; q: number; picked: number | null; onPick: (i: number) => void; onNext: () => void }) {
  const t = TXT[lang];
  const total = topic.exercises.length;
  const e = topic.exercises[q];
  const right = picked !== null && picked === e.answer;
  return (
    <div>
      <div className="flex items-center gap-3">
        <span className={`text-[12px] ${small} font-bold text-muted tabular-nums`}>{t.question} {q + 1} {t.of} {total}</span>
        <Bar value={((q + (picked !== null ? 1 : 0)) / total) * 100} className="flex-1" />
      </div>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div key={q} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.25 }}>
          <div lang="en" className="glass rounded-[20px] p-5 mt-4 font-display font-bold text-[18px] leading-snug" data-testid="grammar-question">{e.q}</div>
          <div className="mt-4 flex flex-col gap-2.5" role="group">
            {e.options.map((o, i) => {
              const isAns = i === e.answer, isPick = i === picked;
              const state = picked === null ? 'border-ink/15 bg-ink/[0.03]'
                : isAns ? 'border-mint bg-mint/15 text-ink' : isPick ? 'border-rose bg-rose/10 text-ink' : 'border-ink/10 opacity-60';
              return (
                <motion.button key={i} lang="en" whileTap={picked === null ? { scale: 0.98 } : undefined} onClick={() => onPick(i)} disabled={picked !== null}
                  data-correct={isAns ? 'true' : undefined}
                  className={`min-h-[52px] w-full rounded-2xl border px-4 py-3 text-left text-[15px] font-medium flex items-center gap-3 transition-colors ${state}`}>
                  <span className="flex-1">{o}</span>
                  {picked !== null && isAns && <Check size={18} className="text-mint shrink-0" strokeWidth={3} />}
                  {picked !== null && isPick && !isAns && <X size={18} className="text-rose shrink-0" strokeWidth={3} />}
                </motion.button>
              );
            })}
          </div>
          {picked !== null && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={`mt-4 rounded-[20px] p-4 ${right ? 'bg-mint/15' : 'bg-rose/10'}`} data-testid="grammar-feedback">
              <div className={`font-display font-extrabold text-[16px] ${right ? 'text-mint' : 'text-rose'}`}>{right ? t.correct : t.wrong}</div>
              <p className="mt-1 text-[14px] leading-snug">{e.why[lang]}</p>
            </motion.div>
          )}
        </motion.div>
      </AnimatePresence>
      {picked !== null && (
        <div className="mt-5">
          <Button onClick={onNext} icon={q + 1 >= total ? undefined : <ArrowRight size={18} />}>{q + 1 >= total ? t.finish : t.next}</Button>
        </div>
      )}
    </div>
  );
}

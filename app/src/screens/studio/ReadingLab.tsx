// Reading Lab (Learning Studio): graded passages to read and listen to. Harder words are tappable for a meaning in the
// app language (and can be saved to the word list); three questions check understanding; the best score is kept.
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, BookmarkCheck, BookmarkPlus, BookOpen, Check, ChevronRight, RotateCcw, Square, Volume2, X } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Bar, Button, Pill, Screen, Sheet, item, spring, stagger } from '@/components/ui';
import { useUiLang } from '@/lib/i18n';
import { haptic, useStore } from '@/lib/store';
import { markDone, useStudio } from '@/lib/studio/progress';
import { READINGS, READING_LEVELS, WORD_RE, readingById, type Reading, type ReadingLevel } from '@/lib/studio/reading';
import { speak, stopSpeaking } from '@/lib/voice';

const TXT = {
  en: {
    title: 'Reading Lab', // i18n-ok: own en/hi table, picked by the app language
    lead: 'Short stories from college and work life. Tap a coloured word to see its meaning.',
    level: { A1: 'A1 · Starter', A2: 'A2 · Basic', B1: 'B1 · Intermediate', B2: 'B2 · Upper intermediate' } as Record<ReadingLevel, string>,
    best: (n: number) => `Best ${n}%`,
    notStarted: 'New',
    words: (n: number) => `${n} words`,
    listen: 'Listen',
    stop: 'Stop',
    tapHint: 'Tap a coloured word for its meaning',
    answer: 'Answer 3 questions',
    question: (i: number, n: number) => `Question ${i} of ${n}`,
    right: 'Correct!',
    wrong: 'Not quite. The right answer is marked.',
    next: 'Next question',
    finish: 'See my score',
    score: (c: number, n: number) => `You got ${c} of ${n} right`,
    great: 'Great reading!',
    good: 'Good effort. Read once more to catch the details.',
    readAgain: 'Read again',
    nextPassage: 'Next passage',
    meaning: 'Meaning',
    listenWord: 'Listen',
    save: 'Save word',
    saved: 'Saved',
    notFound: 'This passage was not found.',
    toList: 'All passages',
    showText: 'Show the passage',
  },
  hi: {
    title: 'रीडिंग लैब', // i18n-ok: own en/hi table, picked by the app language
    lead: 'कॉलेज और नौकरी की ज़िंदगी से छोटी कहानियाँ। रंगीन शब्द पर टैप करें और उसका मतलब देखें।',
    level: { A1: 'A1 · शुरुआत', A2: 'A2 · बुनियादी', B1: 'B1 · मध्यम', B2: 'B2 · ऊपरी मध्यम' } as Record<ReadingLevel, string>,
    best: (n: number) => `सबसे अच्छा ${n}%`,
    notStarted: 'नया',
    words: (n: number) => `${n} शब्द`,
    listen: 'सुनें',
    stop: 'रोकें',
    tapHint: 'मतलब के लिए रंगीन शब्द पर टैप करें',
    answer: '3 सवालों के जवाब दें',
    question: (i: number, n: number) => `सवाल ${i} / ${n}`,
    right: 'सही!',
    wrong: 'सही नहीं। सही जवाब हरे रंग में है।',
    next: 'अगला सवाल',
    finish: 'मेरा स्कोर देखें',
    score: (c: number, n: number) => `${n} में से ${c} सही`,
    great: 'बहुत बढ़िया पढ़ा!',
    good: 'अच्छी कोशिश। बारीकियाँ पकड़ने के लिए एक बार और पढ़ें।',
    readAgain: 'फिर से पढ़ें',
    nextPassage: 'अगली कहानी',
    meaning: 'मतलब',
    listenWord: 'सुनें',
    save: 'शब्द सेव करें',
    saved: 'सेव हो गया',
    notFound: 'यह कहानी नहीं मिली।',
    toList: 'सभी कहानियाँ',
    showText: 'कहानी दिखाएँ',
  },
};

const wordCount = (text: string) => (text.match(WORD_RE) || []).length;
/** Split a text into sentences, keeping the punctuation and the space after it. */
const sentencesOf = (text: string) => text.match(/[^.!?]+[.!?]+["'’”]?\s*|[^.!?]+$/g) ?? [text];

export default function ReadingLab() {
  const { id } = useParams<{ id?: string }>();
  return id ? <Passage key={id} id={id} /> : <ReadingList />;
}

function ReadingList() {
  const lang = useUiLang();
  const T = TXT[lang];
  const navigate = useNavigate();
  const book = useStudio();
  const scores = book.reading || {};
  return (
    <Screen back title={T.title}>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-2.5 pt-2 pb-8" data-testid="reading-lab">
        <motion.p variants={item} className="text-[14px] text-muted px-1 leading-relaxed">{T.lead}</motion.p>
        {READING_LEVELS.map((lv) => (
          <Fragment key={lv}>
            <motion.h2 variants={item} className="mt-3 px-1 font-display font-extrabold text-[15px] text-cyan">{T.level[lv]}</motion.h2>
            {READINGS.filter((r) => r.level === lv).map((r) => {
              const best = scores[r.id];
              return (
                <motion.button key={r.id} variants={item} whileTap={{ scale: 0.98 }} transition={spring} data-reading={r.id}
                  onClick={() => { haptic(); navigate('/studio/reading/' + r.id); }}
                  className="glass rounded-[20px] min-h-[64px] px-4 py-3 flex items-center gap-3 text-left">
                  <span className={`w-10 h-10 rounded-full grid place-items-center shrink-0 ${best != null ? 'bg-mint/15 text-mint' : 'bg-cyan/10 text-cyan'}`}>
                    {best != null ? <Check size={18} strokeWidth={3} /> : <BookOpen size={18} />}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-display font-extrabold text-[15px] leading-snug truncate">{r.title[lang]}</span>
                    <span className="block text-[13px] text-muted">{T.words(wordCount(r.text))}</span>
                  </span>
                  {best != null
                    ? <span className={`text-[13px] font-bold tabular-nums shrink-0 ${best >= 67 ? 'text-mint' : 'text-amber'}`}>{T.best(best)}</span>
                    : <span className="text-[13px] font-semibold text-muted shrink-0">{T.notStarted}</span>}
                  <ChevronRight size={18} className="text-dim shrink-0" aria-hidden />
                </motion.button>
              );
            })}
          </Fragment>
        ))}
      </motion.div>
    </Screen>
  );
}

type Phase = 'read' | 'quiz' | 'done';

function Passage({ id }: { id: string }) {
  const lang = useUiLang();
  const T = TXT[lang];
  const navigate = useNavigate();
  const r = readingById(id);
  const [speaking, setSpeaking] = useState(false);
  const speakRun = useRef(0);   // a finished older reading must not switch off a newer one
  const [phase, setPhase] = useState<Phase>('read');
  const [qi, setQi] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [correct, setCorrect] = useState(0);
  const [word, setWord] = useState<{ key: string; shown: string; sentence: string } | null>(null);

  // stop any reading aloud when leaving the passage
  useEffect(() => () => stopSpeaking(), []);

  if (!r) {
    return (
      <Screen back title={T.title}>
        <div className="flex flex-col items-center text-center gap-4 py-12" data-testid="reading-passage">
          <p className="text-[15px] text-muted">{T.notFound}</p>
          <Button variant="soft" className="!w-auto" onClick={() => navigate('/studio/reading', { replace: true })}>{T.toList}</Button>
        </div>
      </Screen>
    );
  }

  const toggleListen = () => {
    haptic();
    const run = ++speakRun.current;
    if (speaking) { stopSpeaking(); setSpeaking(false); return; }
    setSpeaking(true);
    speak(r.text, { lang: 'en' }).catch(() => false).finally(() => { if (speakRun.current === run) setSpeaking(false); });
  };

  const startQuiz = () => {
    if (speaking) { speakRun.current++; stopSpeaking(); setSpeaking(false); }
    setPhase('quiz'); setQi(0); setPicked(null); setCorrect(0);
  };

  const pick = (i: number) => {
    if (picked != null) return;
    const ok = i === r.questions[qi].answer;
    haptic(ok ? 15 : [30, 40, 30]);
    setPicked(i);
    if (ok) setCorrect((c) => c + 1);
  };

  const nextQ = () => {
    if (qi + 1 < r.questions.length) { setQi(qi + 1); setPicked(null); return; }
    const pct = Math.round((correct / r.questions.length) * 100);
    markDone('reading', r.id, pct);
    setPhase('done');
  };

  const readAgain = () => { setPhase('read'); setQi(0); setPicked(null); setCorrect(0); };
  const nextPassage = () => {
    const at = READINGS.findIndex((x) => x.id === r.id);
    navigate('/studio/reading/' + READINGS[(at + 1) % READINGS.length].id);
  };

  return (
    <Screen back title={r.title[lang]}>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 pt-2 pb-8" data-testid="reading-passage" data-phase={phase}>
        <motion.div variants={item} className="flex items-center gap-2 flex-wrap">
          <Pill tone="accent">{r.level}</Pill>
          <Pill>{T.words(wordCount(r.text))}</Pill>
        </motion.div>

        {phase === 'read' && (
          <>
            <motion.div variants={item}>
              <Button variant="soft" onClick={toggleListen} aria-pressed={speaking} data-testid="reading-listen"
                icon={speaking ? <Square size={18} fill="currentColor" /> : <Volume2 size={20} />}>
                {speaking ? T.stop : T.listen}
              </Button>
            </motion.div>
            <motion.div variants={item} className="glass rounded-[20px] p-4">
              <p className="text-[13px] text-muted mb-2">{T.tapHint}</p>
              <PassageText r={r} onWord={(key, shown, sentence) => { haptic(); setWord({ key, shown, sentence }); }} />
            </motion.div>
            <motion.div variants={item}>
              <Button onClick={startQuiz} data-testid="reading-start-quiz" icon={<ArrowRight size={20} />}>{T.answer}</Button>
            </motion.div>
          </>
        )}

        {phase === 'quiz' && (
          <Quiz r={r} qi={qi} picked={picked} onPick={pick} onNext={nextQ} lang={lang} onShowText={() => setPhase('read')} />
        )}

        {phase === 'done' && (
          <Result correct={correct} total={r.questions.length} lang={lang} onAgain={readAgain} onNext={nextPassage} />
        )}
      </motion.div>

      <WordSheet r={r} word={word} lang={lang} onClose={() => setWord(null)} />
    </Screen>
  );
}

/** The passage, word by word; glossary words are tinted buttons. English text, so lang="en" for screen readers. */
function PassageText({ r, onWord }: { r: Reading; onWord: (key: string, shown: string, sentence: string) => void }) {
  const parts = useMemo(() => sentencesOf(r.text).map((s) => {
    const out: { t: string; key?: string }[] = [];
    let last = 0;
    for (const m of s.matchAll(WORD_RE)) {
      const at = m.index ?? 0;
      if (at > last) out.push({ t: s.slice(last, at) });
      const k = m[0].toLowerCase();
      out.push({ t: m[0], key: r.glossary[k] ? k : undefined });
      last = at + m[0].length;
    }
    if (last < s.length) out.push({ t: s.slice(last) });
    return { sentence: s.trim(), out };
  }), [r]);
  return (
    <p lang="en" className="text-[17px] leading-[1.85] text-ink/90" data-testid="reading-text">
      {parts.map((p, si) => (
        <Fragment key={si}>
          {p.out.map((w, wi) => w.key
            ? <button key={wi} type="button" onClick={() => onWord(w.key!, w.t, p.sentence)} data-word={w.key}
                className="inline px-0.5 -mx-0.5 rounded-md text-cyan bg-cyan/10 underline decoration-cyan/50 decoration-2 underline-offset-4 font-semibold">{w.t}</button>
            : <Fragment key={wi}>{w.t}</Fragment>)}
        </Fragment>
      ))}
    </p>
  );
}

function WordSheet({ r, word, lang, onClose }: { r: Reading; word: { key: string; shown: string; sentence: string } | null; lang: 'en' | 'hi'; onClose: () => void }) {
  const T = TXT[lang];
  const vocab = useStore((s) => s.vocab);
  const g = word ? r.glossary[word.key] : null;
  const isSaved = !!word && vocab.some((v) => v.word.toLowerCase() === word.key);
  const save = () => {
    if (!word || !g) return;
    haptic(15);
    useStore.getState().addVocab([{ word: word.key, meaning: lang === 'hi' ? g.hi : g.en, example: word.sentence }]);
  };
  return (
    <Sheet open={!!word && !!g} onClose={onClose} title={T.meaning}>
      {word && g && (
        <div className="flex flex-col gap-3 pb-1" data-testid="reading-word-sheet">
          <div lang="en" className="font-display font-extrabold text-[26px] leading-tight">{word.key}</div>
          <div className="text-[17px] leading-snug">{lang === 'hi' ? g.hi : g.en}</div>
          {lang === 'hi' && <div lang="en" className="text-[14px] text-muted">{g.en}</div>}
          <p lang="en" className="text-[14px] text-muted italic leading-relaxed">“{word.sentence}”</p>
          <div className="flex gap-2.5 mt-1">
            <Button variant="ghost" className="flex-1 !min-h-[52px]" icon={<Volume2 size={18} />} onClick={() => { speak(word.key, { lang: 'en' }); }}>{T.listenWord}</Button>
            <Button variant={isSaved ? 'soft' : 'primary'} className="flex-1 !min-h-[52px]" disabled={isSaved} data-testid="reading-save-word"
              icon={isSaved ? <BookmarkCheck size={18} /> : <BookmarkPlus size={18} />} onClick={save}>
              {isSaved ? T.saved : T.save}
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

function Quiz({ r, qi, picked, onPick, onNext, lang, onShowText }: { r: Reading; qi: number; picked: number | null; onPick: (i: number) => void; onNext: () => void; lang: 'en' | 'hi'; onShowText: () => void }) {
  const T = TXT[lang];
  const q = r.questions[qi];
  const n = r.questions.length;
  const ok = picked != null && picked === q.answer;
  return (
    <motion.div variants={item} className="flex flex-col gap-3" data-testid="reading-quiz">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-muted">{T.question(qi + 1, n)}</span>
        <button onClick={() => { haptic(); onShowText(); }} className="min-h-[44px] px-3 text-[13px] font-semibold text-cyan">{T.showText}</button>
      </div>
      <Bar value={((qi + (picked != null ? 1 : 0)) / n) * 100} />
      <AnimatePresence mode="wait">
        <motion.div key={qi} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.25 }} className="flex flex-col gap-2.5">
          <h3 lang="en" className="font-display font-extrabold text-[18px] leading-snug mt-1">{q.q}</h3>
          {q.options.map((o, i) => {
            const isAns = i === q.answer;
            const state = picked == null ? 'idle' : isAns ? 'right' : i === picked ? 'wrong' : 'dim';
            const cls = {
              idle: 'glass',
              right: 'bg-mint/15 border border-mint/60 text-ink',
              wrong: 'bg-rose/10 border border-rose/60 text-ink',
              dim: 'glass opacity-50',
            }[state];
            return (
              <motion.button key={i} lang="en" whileTap={picked == null ? { scale: 0.98 } : undefined} transition={spring} onClick={() => onPick(i)} disabled={picked != null}
                data-option={i} data-state={state}
                className={`min-h-[56px] rounded-[18px] px-4 py-3 flex items-center gap-3 text-left text-[16px] font-medium ${cls}`}>
                <span className="flex-1">{o}</span>
                {state === 'right' && <Check size={20} strokeWidth={3} className="text-mint shrink-0" />}
                {state === 'wrong' && <X size={20} strokeWidth={3} className="text-rose shrink-0" />}
              </motion.button>
            );
          })}
        </motion.div>
      </AnimatePresence>
      {picked != null && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-3 mt-1">
          <p role="status" className={`text-[15px] font-semibold ${ok ? 'text-mint' : 'text-rose'}`} data-testid="reading-feedback">{ok ? T.right : T.wrong}</p>
          <Button onClick={onNext} data-testid="reading-next" icon={<ArrowRight size={20} />}>{qi + 1 < n ? T.next : T.finish}</Button>
        </motion.div>
      )}
    </motion.div>
  );
}

function Result({ correct, total, lang, onAgain, onNext }: { correct: number; total: number; lang: 'en' | 'hi'; onAgain: () => void; onNext: () => void }) {
  const T = TXT[lang];
  const pct = Math.round((correct / total) * 100);
  const good = correct === total;
  return (
    <motion.div variants={item} className="flex flex-col gap-4" data-testid="reading-result" data-score={pct}>
      <div className="glass rounded-[20px] p-5 flex flex-col items-center text-center gap-2">
        <div className={`font-display font-extrabold text-[44px] tabular-nums ${good ? 'text-mint' : pct >= 50 ? 'text-amber' : 'text-rose'}`}>{pct}%</div>
        <div className="font-display font-extrabold text-[17px]">{T.score(correct, total)}</div>
        <p className="text-[14px] text-muted leading-relaxed">{good ? T.great : T.good}</p>
        <Bar value={pct} color={good ? 'rgb(var(--mint))' : undefined} className="w-full mt-2" />
      </div>
      <Button onClick={onNext} data-testid="reading-next-passage" icon={<ArrowRight size={20} />}>{T.nextPassage}</Button>
      <Button variant="ghost" onClick={onAgain} data-testid="reading-again" icon={<RotateCcw size={18} />}>{T.readAgain}</Button>
    </motion.div>
  );
}

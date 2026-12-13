// Voice rounds for /quiz/:id: read-a-line pronunciation (scored against speech-to-text) and free speaking
// (judged by the tutor model; when the judge cannot be reached the round is "not judged": no score, no win, no XP).
import { motion } from 'framer-motion';
import { Check, MicOff, Minus, RotateCcw, SkipForward, Timer, Volume2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Button, Chip, Dots, Img, Ring, Wave } from '@/components/ui';
import { api, type Difficulty, type PronResult } from '@/lib/api';
import { PronWords } from '@/components/PronWords';
import { haptic } from '@/lib/store';
import { ensureMic, listenOnce, speak, stopListening, stopSpeaking } from '@/lib/voice';
import type { QuizItem } from '@/lib/quizbank';
import { FeedbackBar, MicButton, RoundShell, ToneButton, WhyBox, normWords, scoreSpeech, type RoundProps } from './QuizKit';
import { useT } from '@/lib/i18n';
import { useLangName } from '@/lib/dataText';

type Of<K extends QuizItem['kind']> = Extract<QuizItem, { kind: K }>;
export const SAY_PASS = 70;
export const SPEAK_PASS = 60;

/** Guards async voice work: `ok(id)` is false once the round unmounted or a newer action started. */
function useVoiceGuard() {
  const r = useRef({ alive: true, id: 0 });
  useEffect(() => { const s = r.current; s.alive = true; return () => { s.alive = false; s.id++; stopListening(false); stopSpeaking(); }; }, []);
  return { begin: () => ++r.current.id, ok: (id: number) => r.current.alive && id === r.current.id };
}

function MicNote({ kind }: { kind: 'denied' | 'silent' | 'stt' }) {
  const t = useT();
  const text = t(kind === 'denied' ? 'quiz.mic.denied' : kind === 'silent' ? 'quiz.mic.silent' : 'quiz.mic.stt');
  return <p role="alert" className="rounded-2xl border-2 border-amber/40 bg-amber/10 px-4 py-3 text-[14px] text-amber flex items-start gap-2.5 leading-snug"><MicOff size={18} className="shrink-0 mt-px" />{text}</p>;
}

/** The round's big mic in the middle of the action area, a short caption under it and any extra action below. */
function MicDock({ mic, caption, children }: { mic: ReactNode; caption: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1">
      {mic}
      <div aria-hidden className="text-[14px] font-display font-bold text-muted -mt-1">{caption}</div>
      {children && <div className="w-full pt-2">{children}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ pronunciation
type SayPhase = 'idle' | 'model' | 'recording' | 'scoring' | 'done';
export function SayRound({ item, lang, voice, last, onDone }: RoundProps & { item: Of<'say'> }) {
  const t = useT();
  const [phase, setPhase] = useState<SayPhase>('idle');
  const [problem, setProblem] = useState<null | 'denied' | 'silent' | 'stt'>(null);
  const [tries, setTries] = useState(0);
  const [best, setBest] = useState<(ReturnType<typeof scoreSpeech> & { heard: string; pron: PronResult | null }) | null>(null);
  const guard = useVoiceGuard();

  const model = async () => {
    const my = guard.begin(); stopListening(false); setPhase('model');
    try { await speak(item.text, { lang, voice, rate: 0.9 }); } catch { /* no audio available */ }
    if (guard.ok(my)) setPhase(best ? 'done' : 'idle');
  };
  const record = async () => {
    const my = guard.begin(); stopSpeaking(); setProblem(null);
    if (!(await ensureMic())) { if (guard.ok(my)) { setProblem('denied'); setPhase(best ? 'done' : 'idle'); } return; }
    if (!guard.ok(my)) return;
    setPhase('recording');
    const res = await listenOnce({ noSpeechMs: 7000, endSilenceMs: 1100, maxMs: 20000 });
    if (!guard.ok(my)) return;
    if (!res.blob) { setProblem('silent'); setPhase(best ? 'done' : 'idle'); return; }
    setPhase('scoring');
    // FEAT-022: graded from what the speech service heard; a mumbled word costs points even when its text matched
    const r = await api.sttScored(res.blob, lang, item.text).catch(() => null);
    const heard = (r?.text ?? '').trim();
    if (!guard.ok(my)) return;
    if (!heard) { setProblem('stt'); setPhase(best ? 'done' : 'idle'); return; }
    const text = scoreSpeech(item.text, heard);
    const pron = r?.pron?.measured && r.pron.words.length ? r.pron : null;
    const s = { ...text, score: pron ? Math.min(text.score, pron.score) : text.score, heard, pron };
    haptic(s.score >= SAY_PASS ? 12 : [20, 40, 20]);
    setTries((n) => n + 1);
    setBest((b) => (b && b.score >= s.score ? b : s));
    setPhase('done');
  };
  const finish = () => best && onDone({ q: t('quiz.sayQ'), answer: item.text, answerLabel: t('quiz.lineLabel'), why: item.tip, yours: `${best.heard} (${best.score}%)`, correct: best.score >= SAY_PASS, score: best.score });
  const skip = () => onDone({ q: t('quiz.sayQ'), answer: item.text, answerLabel: t('quiz.lineLabel'), why: item.tip, correct: false, skipped: true, unable: problem !== 'silent' });

  const passed = !!best && best.score >= SAY_PASS;
  const canRetry = phase === 'done' && tries < 2;
  const action = phase === 'recording'
    ? <MicDock caption={t('quiz.tapWhenDone')} mic={<MicButton state="listening" label={t('quiz.doneSpeaking')} onClick={() => stopListening(true)} />} />
    : phase === 'scoring'
      ? <MicDock caption={t('quiz.checking')} mic={<MicButton state="thinking" label={t('quiz.checking')} />} />
      : <MicDock caption={phase === 'model' ? t('quiz.listenFirst') : t('quiz.tapToRecord')} mic={<MicButton state="idle" label={t('quiz.record')} onClick={record} disabled={phase === 'model'} />}>
        {problem && <Button variant="ghost" icon={<SkipForward size={18} />} onClick={skip}>{t('quiz.skipLine')}</Button>}
      </MicDock>;
  const bar = phase === 'done' && best
    ? <FeedbackBar tone={passed ? 'mint' : 'rose'} title={passed ? t('quiz.clearCorrectBang') : t('quiz.almost')}
      action={<><ToneButton tone={passed ? 'mint' : 'coral'} onClick={finish}>{last ? t('quiz.seeResults') : t('quiz.continue')}</ToneButton>{canRetry && <Button variant="ghost" icon={<RotateCcw size={18} />} onClick={record}>{t('quiz.tryOnceMore')}</Button>}</>}>
      {best.pron ? t('quiz.sayClear', { score: best.score, pass: SAY_PASS }) : t('quiz.sayMatched', { score: best.score, pass: SAY_PASS })}
    </FeedbackBar>
    : undefined;

  return (
    <RoundShell action={action} bar={bar}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display font-extrabold text-[22px] leading-snug tracking-tight">{t('quiz.readAloud')}</h2>
        <Chip icon={<Volume2 size={15} />} active={phase === 'model'} onClick={phase === 'recording' || phase === 'scoring' ? undefined : model} className={phase === 'recording' || phase === 'scoring' ? 'opacity-40 pointer-events-none' : ''}>{t('quiz.listen')}</Chip>
      </div>

      <div className="glass rounded-2xl border-2 p-5">
        {best && phase === 'done' && best.pron
          ? <PronWords words={best.pron.words} labels={{ clear: t('quiz.pron.clear'), unclear: t('quiz.pron.unclear'), missed: t('quiz.pron.missed') }} onPlay={(w) => void speak(w, { lang, voice, rate: 0.85 })} />
          : best && phase === 'done'
          ? <div className="flex flex-wrap gap-1.5" aria-label={t('quiz.wordByWord')}>{best.words.map((w, i) => (
            <span key={i} className={`inline-flex items-center gap-1 h-9 px-2.5 rounded-xl border-2 text-[15px] font-bold ${w.hit ? 'border-mint/50 bg-mint/10 text-mint' : 'border-rose/50 bg-rose/10 text-rose'}`}>
              {w.hit ? <Check size={13} aria-label={t('quiz.heardMark')} /> : <X size={13} aria-label={t('quiz.missedMark')} />}{w.w}
            </span>))}</div>
          : <p className="font-display font-bold text-[22px] leading-snug">{item.text}</p>}
      </div>

      {phase === 'recording' && <div className="py-2" role="status" aria-label={t('quiz.recording')}><Wave color="rgb(var(--mint))" /><p className="text-center text-[14px] font-semibold text-mint mt-2">{t('quiz.listeningNow')}</p></div>}
      {phase === 'scoring' && <p role="status" className="text-center text-[14px] font-semibold text-cyan py-3">{t('quiz.checkingHeard')}</p>}
      {phase === 'model' && <p role="status" className="text-center text-[14px] font-semibold text-cyan py-3">{t('quiz.playingModel')}</p>}

      {best && phase === 'done' && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
          <div className="flex items-center gap-4">
            <Ring value={best.score} size={76} color={passed ? 'rgb(var(--mint))' : 'rgb(var(--rose))'} label={t('quiz.matchRing')}><span className="tabular-nums">{best.score}%</span></Ring>
            <div className="flex-1 min-w-0">
              <div className="font-display font-bold text-[16px]">{passed ? t('quiz.clearCorrect') : t('quiz.almost')}</div>
              <div className="text-[13px] text-muted leading-snug">{t('quiz.wordsMatched', { matched: best.matched, total: best.words.length, pass: SAY_PASS })}</div>
              <div className="text-[13px] text-dim leading-snug mt-1">{t('quiz.weHeard', { text: best.heard })}</div>
            </div>
          </div>
          <WhyBox tone="accent" title={t('quiz.tip')}>{item.tip}</WhyBox>
        </motion.div>
      )}
      {phase !== 'done' && phase !== 'recording' && phase !== 'scoring' && !problem && <p className="text-[13px] text-muted">{t('quiz.sayHint')}</p>}
      {problem && phase !== 'recording' && phase !== 'scoring' && <MicNote kind={problem} />}
    </RoundShell>
  );
}

// ------------------------------------------------------------------ free speaking
/** `judged: false` = the coach could not be reached: there is no score at all (a word count is not a judgement). */
interface Judgement { judged: boolean; score: number; good: string; improve: string; better: string; words: number; said: string; }
type SpeakPhase = 'idle' | 'recording' | 'working' | 'done';
const judgeTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | null> => new Promise((resolve) => { const t = window.setTimeout(() => resolve(null), ms); p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(null); }); });

export function SpeakRound({ item, seconds, difficulty, langName, explainName, level, lang, last, onDone, round, rounds }: RoundProps & {
  item: Of<'speak'>; seconds: number; difficulty: Difficulty; langName: string; explainName: string; level: string; round: number; rounds: number;
}) {
  const t = useT();
  const ln = useLangName();
  const [phase, setPhase] = useState<SpeakPhase>('idle');
  const [problem, setProblem] = useState<null | 'denied' | 'silent' | 'stt'>(null);
  const [left, setLeft] = useState(seconds);
  const [work, setWork] = useState('');
  const [result, setResult] = useState<Judgement | null>(null);
  const guard = useVoiceGuard();

  useEffect(() => {
    if (phase !== 'recording') return;
    const t0 = performance.now();
    const iv = window.setInterval(() => setLeft(Math.max(0, seconds - (performance.now() - t0) / 1000)), 200);
    return () => clearInterval(iv);
  }, [phase, seconds]);

  const record = async () => {
    const my = guard.begin(); stopSpeaking(); setProblem(null);
    if (!(await ensureMic())) { if (guard.ok(my)) setProblem('denied'); return; }
    if (!guard.ok(my)) return;
    setLeft(seconds); setPhase('recording');
    const res = await listenOnce({ noSpeechMs: 10000, endSilenceMs: 4000, maxMs: seconds * 1000 });
    if (!guard.ok(my)) return;
    if (!res.blob) { setProblem('silent'); setPhase('idle'); return; }
    setPhase('working'); setWork(t('quiz.writingDown'));
    const said = (await api.stt(res.blob, lang)).trim();
    if (!guard.ok(my)) return;
    if (!said) { setProblem('stt'); setPhase('idle'); return; }
    setWork(t('quiz.coachListening'));
    const words = normWords(said).length;
    const j = await judgeTimeout(api.generate<{ score?: unknown; good?: unknown; improve?: unknown; better?: unknown }>(
      `You are a kind, encouraging speaking coach for a ${langName} learner at CEFR level ${level} (${difficulty} task). The learner answered a speaking task aloud and you see the speech-to-text transcript, so ignore punctuation and small transcription slips. Judge relevance to the task, clarity, range and grammar at the learner's level. Be generous but honest; an answer that is on topic and understandable should score 60 or more. Return only JSON {"score": integer 0-100, "good": "one warm, specific sentence in simple ${explainName} about what went well", "improve": "one short, practical tip in simple ${explainName}", "better": "one or two sentences in ${langName} showing a stronger way to say part of their answer"}.`,
      `Task: "${item.prompt}"${item.caption ? ` (picture: ${item.caption})` : ''}\nLearner said: "${said.slice(0, 1800)}"`, 0.4), 15000);
    if (!guard.ok(my)) return;
    const text = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
    const judged = !!j && typeof j.score === 'number' && Number.isFinite(j.score) && !!text(j.good) && !!text(j.improve);
    const r: Judgement = judged
      ? { judged: true, score: Math.max(0, Math.min(100, Math.round(j!.score as number))), good: text(j!.good), improve: text(j!.improve), better: text(j!.better), words, said }
      : { judged: false, score: 0, good: '', improve: '', better: '', words, said };
    haptic(r.judged && r.score >= SPEAK_PASS ? 12 : [20, 40, 20]);
    setResult(r); setPhase('done');
  };
  const q = item.caption ? `${item.prompt} (${item.caption})` : item.prompt;
  const finish = () => result && onDone(result.judged
    ? { q, answer: result.better, answerLabel: t('quiz.stronger'), why: `${result.good} ${result.improve}`, yours: `${result.said} (${result.score}%)`, correct: result.score >= SPEAK_PASS, score: result.score }
    : { q, answer: '', why: t('quiz.notJudgedWhy'), yours: result.said, correct: false, notJudged: true });
  // Skip is only offered after a problem. Silence is the learner's own skip; a blocked microphone or speech-to-text that
  // is down means the round could not be attempted at all, and that is never counted as a miss.
  const unable = problem === 'denied' || problem === 'stt';
  const skip = () => onDone({ q: item.prompt, answer: '', why: unable ? (problem === 'denied' ? t('quiz.unableMic') : t('quiz.unableStt')) : t('quiz.notAttempted'), correct: false, skipped: true, unable });
  const again = () => { guard.begin(); setResult(null); setProblem(null); setPhase('idle'); };

  const passed = !!result && result.judged && result.score >= SPEAK_PASS;
  const action = phase === 'recording'
    ? <MicDock caption={t('quiz.tapWhenDone')} mic={<MicButton state="listening" label={t('quiz.iAmDone')} onClick={() => stopListening(true)} />} />
    : phase === 'working'
      ? <MicDock caption={t('quiz.oneMoment')} mic={<MicButton state="thinking" label={t('quiz.oneMoment')} />} />
      : <MicDock caption={t('quiz.tapToSpeak')} mic={<MicButton state="idle" label={t('quiz.startSpeaking')} onClick={record} />}>
        {problem && <Button variant="ghost" icon={<SkipForward size={18} />} onClick={skip}>{t('quiz.skipOne')}</Button>}
      </MicDock>;
  const bar = phase === 'done' && result
    ? <FeedbackBar tone={!result.judged ? 'neutral' : passed ? 'mint' : 'rose'} title={!result.judged ? t('quiz.notJudged') : passed ? t('quiz.wellSpokenBang') : t('quiz.goodTry')}
      action={<><ToneButton tone={!result.judged ? 'accent' : passed ? 'mint' : 'coral'} onClick={finish}>{last ? t('quiz.seeResults') : t('quiz.continue')}</ToneButton>{!result.judged && <Button variant="ghost" icon={<RotateCcw size={18} />} onClick={again}>{t('quiz.tryAgain')}</Button>}</>}>
      {!result.judged ? t('quiz.notCounted') : t('quiz.scoreWin', { score: result.score, pass: SPEAK_PASS })}
    </FeedbackBar>
    : undefined;

  return (
    <RoundShell action={action} bar={bar}>
      {rounds > 1 && <Dots count={rounds} active={round} />}
      {item.image && (
        <div className="relative overflow-hidden rounded-2xl border-2 border-ink/10 bg-surface2 aspect-[16/10] grid place-items-center">
          <span className="text-[14px] text-muted px-6 text-center">{item.caption}</span>
          <Img src={item.image} alt={item.caption ?? t('quiz.pictureAlt')} className="absolute inset-0 w-full h-full object-cover" />
        </div>
      )}
      <div className="glass rounded-2xl border-2 p-5">
        <p className="font-display font-extrabold text-[21px] leading-snug tracking-tight">{item.prompt}</p>
        {phase === 'idle' && <p className="text-[13px] text-muted mt-2">{t('quiz.speakFor', { lang: ln(lang), n: seconds })}</p>}
      </div>

      {phase === 'recording' && (
        <div role="status" aria-label={t('quiz.recordingLeft', { n: Math.ceil(left) })} className="space-y-3">
          <div className="flex items-center gap-3">
            <Timer size={16} className={left <= 5 ? 'text-rose' : 'text-muted'} />
            <div className="flex-1 h-2.5 rounded-full bg-ink/10 overflow-hidden"><div className={`h-full rounded-full origin-left ${left <= 5 ? 'bg-rose' : 'bg-mint'}`} style={{ transform: `scaleX(${Math.max(0, Math.min(1, left / seconds))})`, transition: 'transform 200ms linear' }} /></div>
            <span className="w-7 text-right text-[13px] font-semibold tabular-nums text-muted">{Math.ceil(left)}</span>
          </div>
          <Wave color="rgb(var(--mint))" />
          <p aria-hidden className="text-center text-[14px] font-semibold text-mint">{t('quiz.listening')}</p>
        </div>
      )}
      {phase === 'working' && <p role="status" className="text-center text-[14px] font-semibold text-cyan py-3">{work}</p>}
      {problem && phase === 'idle' && <MicNote kind={problem} />}

      {result && phase === 'done' && !result.judged && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
          <div className="flex items-center gap-4">
            <div className="w-[76px] h-[76px] rounded-full grid place-items-center bg-ink/5 hairline text-muted shrink-0" role="img" aria-label={t('quiz.noScore')}><Minus size={28} /></div>
            <div className="flex-1 min-w-0">
              <div className="font-display font-bold text-[16px]">{t('quiz.notJudged')}</div>
              <div className="text-[13px] text-muted leading-snug">{t('quiz.notJudgedBody')}</div>
            </div>
          </div>
          <p role="alert" className="text-[13px] text-amber leading-snug">{t('quiz.limited')}</p>
          <p className="text-[13px] text-dim leading-snug">{t.plural('quiz.weHeardWords', result.words, { text: result.said })}</p>
        </motion.div>
      )}
      {result && phase === 'done' && result.judged && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
          <div className="flex items-center gap-4">
            <Ring value={result.score} size={76} color={passed ? 'rgb(var(--mint))' : 'rgb(var(--amber))'} label={t('quiz.scoreRing')}><span className="tabular-nums">{result.score}</span></Ring>
            <div className="flex-1 min-w-0">
              <div className="font-display font-bold text-[16px]">{passed ? t('quiz.wellSpoken') : t('quiz.goodTry')}</div>
              <div className="text-[13px] text-muted leading-snug">{t.plural('quiz.winWords', result.words, { pass: SPEAK_PASS })}</div>
            </div>
          </div>
          <WhyBox tone="mint" title={t('quiz.wentWell')}>{result.good}</WhyBox>
          <WhyBox tone="accent" title={t('quiz.tryNext')}>{result.improve}</WhyBox>
          {result.better && <WhyBox tone="accent" title={t('quiz.stronger')}>{result.better}</WhyBox>}
          <p className="text-[13px] text-dim leading-snug">{t('quiz.weHeard', { text: result.said })}</p>
        </motion.div>
      )}
    </RoundShell>
  );
}

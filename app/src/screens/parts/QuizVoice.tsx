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
  const text = { denied: 'The microphone is blocked. Allow it in your phone settings, then try again.', silent: 'We did not hear anything. Move closer to the phone and try again.', stt: 'We could not turn your voice into text just now. This is not your microphone. Try again in a moment.' }[kind];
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
  const finish = () => best && onDone({ q: 'Say it clearly', answer: item.text, answerLabel: 'Line', why: item.tip, yours: `${best.heard} (${best.score}%)`, correct: best.score >= SAY_PASS, score: best.score });
  const skip = () => onDone({ q: 'Say it clearly', answer: item.text, answerLabel: 'Line', why: item.tip, correct: false, skipped: true, unable: problem !== 'silent' });

  const passed = !!best && best.score >= SAY_PASS;
  const canRetry = phase === 'done' && tries < 2;
  const action = phase === 'recording'
    ? <MicDock caption="Tap when done" mic={<MicButton state="listening" label="Done speaking" onClick={() => stopListening(true)} />} />
    : phase === 'scoring'
      ? <MicDock caption="Checking…" mic={<MicButton state="thinking" label="Checking…" />} />
      : <MicDock caption={phase === 'model' ? 'Listen first' : 'Tap to record'} mic={<MicButton state="idle" label="Record" onClick={record} disabled={phase === 'model'} />}>
        {problem && <Button variant="ghost" icon={<SkipForward size={18} />} onClick={skip}>Skip this line</Button>}
      </MicDock>;
  const bar = phase === 'done' && best
    ? <FeedbackBar tone={passed ? 'mint' : 'rose'} title={passed ? 'Clear and correct!' : 'Almost there'}
      action={<><ToneButton tone={passed ? 'mint' : 'coral'} onClick={finish}>{last ? 'See results' : 'Continue'}</ToneButton>{canRetry && <Button variant="ghost" icon={<RotateCcw size={18} />} onClick={record}>Try once more</Button>}</>}>
      {best.pron ? `${best.score}%: how clearly each word was heard.` : `${best.score}% of the line matched.`} {SAY_PASS}% or more counts as correct.
    </FeedbackBar>
    : undefined;

  return (
    <RoundShell action={action} bar={bar}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display font-extrabold text-[22px] leading-snug tracking-tight">Read this line aloud</h2>
        <Chip icon={<Volume2 size={15} />} active={phase === 'model'} onClick={phase === 'recording' || phase === 'scoring' ? undefined : model} className={phase === 'recording' || phase === 'scoring' ? 'opacity-40 pointer-events-none' : ''}>Listen</Chip>
      </div>

      <div className="glass rounded-2xl border-2 p-5">
        {best && phase === 'done' && best.pron
          ? <PronWords words={best.pron.words} labels={{ clear: 'Clear', unclear: 'Not clear', missed: 'Missed' }} onPlay={(w) => void speak(w, { lang, voice, rate: 0.85 })} />
          : best && phase === 'done'
          ? <div className="flex flex-wrap gap-1.5" aria-label="Word by word result">{best.words.map((w, i) => (
            <span key={i} className={`inline-flex items-center gap-1 h-9 px-2.5 rounded-xl border-2 text-[15px] font-bold ${w.hit ? 'border-mint/50 bg-mint/10 text-mint' : 'border-rose/50 bg-rose/10 text-rose'}`}>
              {w.hit ? <Check size={13} aria-label="heard" /> : <X size={13} aria-label="missed" />}{w.w}
            </span>))}</div>
          : <p className="font-display font-bold text-[22px] leading-snug">{item.text}</p>}
      </div>

      {phase === 'recording' && <div className="py-2" role="status" aria-label="Recording"><Wave color="rgb(var(--mint))" /><p className="text-center text-[14px] font-semibold text-mint mt-2">Listening… speak now</p></div>}
      {phase === 'scoring' && <p role="status" className="text-center text-[14px] font-semibold text-cyan py-3">Checking what we heard…</p>}
      {phase === 'model' && <p role="status" className="text-center text-[14px] font-semibold text-cyan py-3">Playing the model line…</p>}

      {best && phase === 'done' && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
          <div className="flex items-center gap-4">
            <Ring value={best.score} size={76} color={passed ? 'rgb(var(--mint))' : 'rgb(var(--rose))'} label="match"><span className="tabular-nums">{best.score}%</span></Ring>
            <div className="flex-1 min-w-0">
              <div className="font-display font-bold text-[16px]">{passed ? 'Clear and correct' : 'Almost there'}</div>
              <div className="text-[13px] text-muted leading-snug">{best.matched} of {best.words.length} words matched. {SAY_PASS}% or more counts as correct.</div>
              <div className="text-[13px] text-dim leading-snug mt-1">We heard: “{best.heard}”</div>
            </div>
          </div>
          <WhyBox tone="accent" title="Tip">{item.tip}</WhyBox>
        </motion.div>
      )}
      {phase !== 'done' && phase !== 'recording' && phase !== 'scoring' && !problem && <p className="text-[13px] text-muted">Tap Listen to hear it first, then Record and say the whole line.</p>}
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
    setPhase('working'); setWork('Writing down what you said…');
    const said = (await api.stt(res.blob, lang)).trim();
    if (!guard.ok(my)) return;
    if (!said) { setProblem('stt'); setPhase('idle'); return; }
    setWork('Your coach is listening back…');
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
    ? { q, answer: result.better, answerLabel: 'A stronger way to say it', why: `${result.good} ${result.improve}`, yours: `${result.said} (${result.score}%)`, correct: result.score >= SPEAK_PASS, score: result.score }
    : { q, answer: '', why: 'Not judged: your coach could not be reached. This round has no score and is not counted.', yours: result.said, correct: false, notJudged: true });
  // Skip is only offered after a problem. Silence is the learner's own skip; a blocked microphone or speech-to-text that
  // is down means the round could not be attempted at all, and that is never counted as a miss.
  const unable = problem === 'denied' || problem === 'stt';
  const skip = () => onDone({ q: item.prompt, answer: '', why: unable ? (problem === 'denied' ? 'Could not be attempted: the microphone is blocked. Not counted.' : 'Could not be attempted: your voice could not be turned into text. Not counted.') : 'Not attempted.', correct: false, skipped: true, unable });
  const again = () => { guard.begin(); setResult(null); setProblem(null); setPhase('idle'); };

  const passed = !!result && result.judged && result.score >= SPEAK_PASS;
  const action = phase === 'recording'
    ? <MicDock caption="Tap when done" mic={<MicButton state="listening" label="I am done" onClick={() => stopListening(true)} />} />
    : phase === 'working'
      ? <MicDock caption="One moment…" mic={<MicButton state="thinking" label="One moment…" />} />
      : <MicDock caption="Tap to start speaking" mic={<MicButton state="idle" label="Start speaking" onClick={record} />}>
        {problem && <Button variant="ghost" icon={<SkipForward size={18} />} onClick={skip}>Skip this one</Button>}
      </MicDock>;
  const bar = phase === 'done' && result
    ? <FeedbackBar tone={!result.judged ? 'neutral' : passed ? 'mint' : 'rose'} title={!result.judged ? 'Not judged' : passed ? 'Well spoken!' : 'Good try'}
      action={<><ToneButton tone={!result.judged ? 'accent' : passed ? 'mint' : 'coral'} onClick={finish}>{last ? 'See results' : 'Continue'}</ToneButton>{!result.judged && <Button variant="ghost" icon={<RotateCcw size={18} />} onClick={again}>Try again</Button>}</>}>
      {!result.judged ? 'This round is not counted.' : `Score ${result.score}. ${SPEAK_PASS} or more counts as a win.`}
    </FeedbackBar>
    : undefined;

  return (
    <RoundShell action={action} bar={bar}>
      {rounds > 1 && <Dots count={rounds} active={round} />}
      {item.image && (
        <div className="relative overflow-hidden rounded-2xl border-2 border-ink/10 bg-surface2 aspect-[16/10] grid place-items-center">
          <span className="text-[14px] text-muted px-6 text-center">{item.caption}</span>
          <Img src={item.image} alt={item.caption ?? 'Picture to describe'} className="absolute inset-0 w-full h-full object-cover" />
        </div>
      )}
      <div className="glass rounded-2xl border-2 p-5">
        <p className="font-display font-extrabold text-[21px] leading-snug tracking-tight">{item.prompt}</p>
        {phase === 'idle' && <p className="text-[13px] text-muted mt-2">Speak in {langName} for up to {seconds} seconds. Take a breath first; there is no rush.</p>}
      </div>

      {phase === 'recording' && (
        <div role="status" aria-label={`Recording, ${Math.ceil(left)} seconds left`} className="space-y-3">
          <div className="flex items-center gap-3">
            <Timer size={16} className={left <= 5 ? 'text-rose' : 'text-muted'} />
            <div className="flex-1 h-2.5 rounded-full bg-ink/10 overflow-hidden"><div className={`h-full rounded-full origin-left ${left <= 5 ? 'bg-rose' : 'bg-mint'}`} style={{ transform: `scaleX(${Math.max(0, Math.min(1, left / seconds))})`, transition: 'transform 200ms linear' }} /></div>
            <span className="w-7 text-right text-[13px] font-semibold tabular-nums text-muted">{Math.ceil(left)}</span>
          </div>
          <Wave color="rgb(var(--mint))" />
          <p aria-hidden className="text-center text-[14px] font-semibold text-mint">Listening…</p>
        </div>
      )}
      {phase === 'working' && <p role="status" className="text-center text-[14px] font-semibold text-cyan py-3">{work}</p>}
      {problem && phase === 'idle' && <MicNote kind={problem} />}

      {result && phase === 'done' && !result.judged && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
          <div className="flex items-center gap-4">
            <div className="w-[76px] h-[76px] rounded-full grid place-items-center bg-ink/5 hairline text-muted shrink-0" role="img" aria-label="No score"><Minus size={28} /></div>
            <div className="flex-1 min-w-0">
              <div className="font-display font-bold text-[16px]">Not judged</div>
              <div className="text-[13px] text-muted leading-snug">No score for this round. It is not counted and earns no XP.</div>
            </div>
          </div>
          <p role="alert" className="text-[13px] text-amber leading-snug">Feedback is limited right now: your coach could not be reached, so your answer could not be judged. You can try again, or move on.</p>
          <p className="text-[13px] text-dim leading-snug">We heard ({result.words} word{result.words === 1 ? '' : 's'}): “{result.said}”</p>
        </motion.div>
      )}
      {result && phase === 'done' && result.judged && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
          <div className="flex items-center gap-4">
            <Ring value={result.score} size={76} color={passed ? 'rgb(var(--mint))' : 'rgb(var(--amber))'} label="score"><span className="tabular-nums">{result.score}</span></Ring>
            <div className="flex-1 min-w-0">
              <div className="font-display font-bold text-[16px]">{passed ? 'Well spoken' : 'Good try'}</div>
              <div className="text-[13px] text-muted leading-snug">{SPEAK_PASS} or more counts as a win. You said {result.words} word{result.words === 1 ? '' : 's'}.</div>
            </div>
          </div>
          <WhyBox tone="mint" title="What went well">{result.good}</WhyBox>
          <WhyBox tone="accent" title="Try this next">{result.improve}</WhyBox>
          {result.better && <WhyBox tone="accent" title="A stronger way to say it">{result.better}</WhyBox>}
          <p className="text-[13px] text-dim leading-snug">We heard: “{result.said}”</p>
        </motion.div>
      )}
    </RoundShell>
  );
}

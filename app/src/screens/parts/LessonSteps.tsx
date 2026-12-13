// FEAT-021 M5: the steps of a beginner lesson (/learn/:lessonId) and the pure rules behind them.
// Steps come from the skeleton + fill, always in the same order (contract, section 4):
//   per word:   hear it + pick its picture from 4, then say it
//   per phrase: build it from tiles, then say it
//   then a recap of the words.
// Speaking is lenient (D7). With no microphone or speech-to-text, a say step becomes "Listen and repeat" (not scored).
import { motion, useReducedMotion } from 'framer-motion';
import { Mic, MicOff, Volume2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui';
import { MiniOrb } from '@/components/Orb';
import { api, type PronResult } from '@/lib/api';
import { PronWords } from '@/components/PronWords';
import { ensureMic, listenOnce, speak, stopListening, stopSpeaking } from '@/lib/voice';
import { feedback, POP, praise } from '@/lib/course/feedback';
import { useUiLang, type UiLang } from '@/lib/i18n';
import { builtInEnglish, unitConcepts } from '@/lib/course/loader';
import type { LessonFill, Meaning, Phrase, SkelConcept, SkelLesson, SkelUnit, Word } from '@/lib/course/types';
import { FeedbackBar, MicButton, ToneButton, normWords, scoreSpeech } from './QuizKit';
import type { LocaleGroup } from './localeGroup';

// ------------------------------------------------------------------ steps (pure)
/** `lesson` is set only in the "Fix my mistakes" lesson, where the items come from several lessons (FEAT-021 M8). */
export type Step =
  | { kind: 'pick'; id: string; key: string; retry: number; lesson?: string }
  | { kind: 'say'; id: string; key: string; phrase: boolean; lesson?: string }
  | { kind: 'build'; id: string; key: string; retry: number; lesson?: string }
  /** FEAT-022: a sentence Kai corrected in a talk ("Fix my mistakes"): say the right version */
  | { kind: 'fix'; id: string; key: string; lesson?: string; wrong: string; right: string; note: string }
  | { kind: 'recap'; key: string };
/** What a step reports when it is left: right / wrong (tap steps), passed / gave-up (say steps), unscored (listen and repeat, recap). */
export type StepResult = 'right' | 'wrong' | 'passed' | 'gave-up' | 'unscored';

/** The lesson's steps, the same every time for the same skeleton and fill. */
export function buildSteps(skel: SkelLesson, fill: LessonFill): Step[] {
  const out: Step[] = [];
  for (const c of skel.concepts) if (fill.words.some((w) => w.id === c.id)) out.push({ kind: 'pick', id: c.id, key: `pick-${c.id}`, retry: 0 }, { kind: 'say', id: c.id, key: `say-${c.id}`, phrase: false });
  for (const p of skel.phrases) if (fill.phrases.some((x) => x.id === p.id)) out.push({ kind: 'build', id: p.id, key: `build-${p.id}`, retry: 0 }, { kind: 'say', id: p.id, key: `say-${p.id}`, phrase: true });
  out.push({ kind: 'recap', key: 'recap' });
  return out;
}

/**
 * "Fix my mistakes" (FEAT-021 M8): steps for the learner's own missed items only, in the order given. A missed word gets
 * pick + say, a missed phrase build + say, then the recap. Items not found in their lesson's fill are skipped.
 */
export function reviewSteps(items: readonly { lesson: string; id: string; fill: LessonFill }[]): Step[] {
  const out: Step[] = [];
  for (const { lesson, id, fill } of items) {
    if (fill.words.some((w) => w.id === id)) out.push({ kind: 'pick', id, key: `pick-${lesson}-${id}`, retry: 0, lesson }, { kind: 'say', id, key: `say-${lesson}-${id}`, phrase: false, lesson });
    else if (fill.phrases.some((p) => p.id === id)) out.push({ kind: 'build', id, key: `build-${lesson}-${id}`, retry: 0, lesson }, { kind: 'say', id, key: `say-${lesson}-${id}`, phrase: true, lesson });
  }
  if (out.length) out.push({ kind: 'recap', key: 'recap' });
  return out;
}

/** Small seeded random numbers (same seed, same order): the lesson looks the same every time it is played. */
function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h += 0x6d2b79f5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shuffle<T>(list: T[], seed: string): T[] {
  const rnd = seeded(seed); const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** The 4 picture choices for a word: the word and 3 other concepts of the same lesson, then of the same unit (distinct pictures). */
export function choicesFor(skel: SkelLesson, unit: SkelUnit, wordId: string): SkelConcept[] {
  const target = skel.concepts.find((c) => c.id === wordId);
  if (!target) return [];
  const pool = [...shuffle(skel.concepts.filter((c) => c.id !== wordId), `${skel.id}:${wordId}:own`), ...shuffle(unitConcepts(unit).filter((c) => !skel.concepts.includes(c)), `${skel.id}:${wordId}:unit`)];
  const picked: SkelConcept[] = [];
  for (const c of pool) {
    if (picked.length === 3) break;
    if (c.emoji !== target.emoji && !picked.some((p) => p.emoji === c.emoji || p.id === c.id)) picked.push(c);
  }
  return shuffle([target, ...picked], `${skel.id}:${wordId}:order`);
}

/** The tile bank for a phrase: its tiles and distractors, mixed (never already in the right order). */
export function bankFor(lessonId: string, p: Phrase): string[] {
  const all = [...p.tiles, ...p.distractors];
  let mixed = shuffle(all, `${lessonId}:${p.id}:bank`);
  if (mixed.slice(0, p.tiles.length).join('\u0001') === p.tiles.join('\u0001')) mixed = [...mixed.slice(1), mixed[0]];
  return mixed;
}

// ------------------------------------------------------------------ lenient speech match (D7)
/** Edit distance between two strings, by code point (works for every script). */
export function editDistance(a: string, b: string): number {
  const x = Array.from(a), y = Array.from(b);
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length];
}
/**
 * A spoken word passes when what was heard (or any run of its words as long as the target) is within an edit distance
 * of 1 (targets of 5 letters or fewer) or 2 (longer). The romanised form is also accepted (non-Latin scripts).
 */
export function wordPasses(text: string, roman: string | undefined, heard: string): boolean {
  const h = normWords(heard);
  if (!h.length) return false;
  return [text, roman || ''].map((t) => normWords(t)).filter((t) => t.length).some((t) => {
    const want = t.join('');
    const tol = Array.from(want).length <= 5 ? 1 : 2;
    for (let n = Math.max(1, t.length - 1); n <= t.length + 1; n++) {
      for (let i = 0; i + n <= h.length; i++) if (editDistance(h.slice(i, i + n).join(''), want) <= tol) return true;
    }
    return false;
  });
}
export const PHRASE_PASS = 50;
export const phrasePasses = (p: Phrase, heard: string) => scoreSpeech(p.tiles.join(' '), heard).score >= PHRASE_PASS;
export const SAY_TRIES = 3;
/** Stars for a finished lesson: 3 = nothing missed (perfect), 2 = at most 2 misses, 1 = finished. */
export const starsFor = (misses: number): 1 | 2 | 3 => (misses === 0 ? 3 : misses <= 2 ? 2 : 1);

// ------------------------------------------------------------------ shared lesson context
/** The lesson.* strings from src/locales (Lesson.tsx reads them in the app language). */
export type Strings = LocaleGroup<'lesson'>;
/** Why speaking is off for this lesson: none = no mic/STT on this phone, mic = microphone blocked, stt = voice check down, chose = the learner tapped "I can't speak now". */
export type NoSpeech = 'none' | 'mic' | 'stt' | 'chose';
export interface LessonCtx {
  fill: LessonFill; skel: SkelLesson; unit: SkelUnit;
  /** target language code (TTS and STT) */
  lang: string;
  /** the language meanings are shown in */
  meaningLang: string;
  /** the explain language Kai praises in */
  explain: string;
  voice: string;
  L: Strings;
  /** null = speaking is scored; otherwise why the say steps are "Listen and repeat" */
  noSpeech: NoSpeech | null;
  stopSpeech: (why: NoSpeech) => void;
  /** how many answers so far (picks Kai's praise line) */
  count: number;
}
export const fmt = (s: string, p: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_m, k: string) => String(p[k] ?? ''));
const pickMeaning = (m: Meaning | undefined, lang: string) => (m ? (m as Record<string, string>)[lang] || m.en || Object.values(m)[0] || '' : '');
export const wordOf = (ctx: LessonCtx, id: string): Word | undefined => ctx.fill.words.find((w) => w.id === id);
export const phraseOf = (ctx: LessonCtx, id: string): Phrase | undefined => ctx.fill.phrases.find((p) => p.id === id);
export const conceptOf = (ctx: LessonCtx, id: string): SkelConcept | undefined => unitConcepts(ctx.unit).find((c) => c.id === id);
/** A concept's meaning in the shown language: this lesson's fill, else the built-in course, else the English gloss. */
export function meaningOf(ctx: LessonCtx, id: string): string {
  const own = wordOf(ctx, id) ?? ctx.fill.phrases.find((p) => p.id === id);
  if (own) return pickMeaning(own.meaning, ctx.meaningLang);
  const lesson = ctx.unit.lessons.find((l) => l.concepts.some((c) => c.id === id));
  const en = lesson && builtInEnglish(lesson.id)?.words.find((w) => w.id === id);
  if (en && (en.meaning as Record<string, string>)[ctx.meaningLang]) return (en.meaning as Record<string, string>)[ctx.meaningLang];
  return conceptOf(ctx, id)?.gloss ?? '';
}
export const phraseText = (p: Phrase) => p.tiles.join(' ');

/** Speak target-language text slowly (fire and forget: no step ever waits for audio). */
export function say(ctx: LessonCtx, text: string) {
  stopSpeaking();
  void speak(text, { lang: ctx.lang, voice: ctx.voice, rate: 0.8 }).catch(() => false);
}

// ------------------------------------------------------------------ small pieces
/** Kai's praise never mixes English and Hindi with the screen: Hindi app = Hindi; English app = English when the explain language is Hindi. */
export const praiseLang = (app: UiLang, explain: string) => (app === 'hi' ? 'hi' : explain === 'hi' ? 'en' : explain);

/** A concept's picture: /course/img/<id>.webp when the concept has one, the emoji when it has none or it fails to load. */
export function Picture({ concept, alt, size = 72 }: { concept: SkelConcept; alt: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const hasImage = !!(concept as SkelConcept & { image?: unknown }).image;
  if (hasImage && !broken) return <img src={`/course/img/${concept.id}.webp`} alt={alt} width={size} height={size} onError={() => setBroken(true)} className="object-contain rounded-2xl" style={{ width: size, height: size }} draggable={false} />;
  return <span role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true} className="leading-none select-none" style={{ fontSize: Math.max(64, size * 0.9) }}>{concept.emoji}</span>;
}

/** Kai's face and the one instruction line of the step. */
export function KaiSays({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <MiniOrb image="/img/companions/kai.jpg" size={52}>K</MiniOrb>
      <div className="relative flex-1 min-w-0 glass rounded-2xl rounded-tl-md px-4 py-3">
        <h2 className="font-display font-extrabold text-[20px] leading-snug">{children}</h2>
      </div>
    </div>
  );
}

/** The target text, big, with its romanisation under it when there is one. */
function Target({ text, roman, onPlay, label, lang }: { text: string; roman?: string; onPlay: () => void; label: string; lang: string }) {
  return (
    <div className="flex items-center gap-3">
      <button type="button" onClick={onPlay} aria-label={label} className="w-14 h-14 rounded-full grid place-items-center grad-btn lip shrink-0"><Volume2 size={26} /></button>
      <div className="min-w-0">
        <p className="font-display font-extrabold text-[28px] leading-tight break-words" lang={lang}>{text}</p>
        {roman && <p className="text-[16px] text-muted leading-snug">{roman}</p>}
      </div>
    </div>
  );
}

function Shell({ children, bar, action }: { children: ReactNode; bar?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex-1 flex flex-col">
      <div className="flex-1 space-y-5 pt-1">{children}</div>
      {bar ?? (action ? <div className="pt-5 pb-[max(18px,env(safe-area-inset-bottom))] space-y-3">{action}</div> : null)}
    </div>
  );
}

const Continue = ({ ctx, tone, onClick }: { ctx: LessonCtx; tone: 'mint' | 'coral' | 'accent'; onClick: () => void }) => (
  <ToneButton tone={tone} onClick={onClick} data-act="continue">{ctx.L.next}</ToneButton>
);

// ------------------------------------------------------------------ hear + pick the picture
export function PickStep({ ctx, step, onDone }: { ctx: LessonCtx; step: Extract<Step, { kind: 'pick' }>; onDone: (r: StepResult) => void }) {
  const w = wordOf(ctx, step.id)!;
  const choices = useMemo(() => choicesFor(ctx.skel, ctx.unit, step.id), [ctx.skel, ctx.unit, step.id]);
  const [picked, setPicked] = useState<string | null>(null);
  const reduce = useReducedMotion();
  const app = useUiLang();
  useEffect(() => { say(ctx, w.text); return () => stopSpeaking(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [step.key]);
  const right = picked === step.id;
  const pick = (id: string) => { if (picked) return; setPicked(id); feedback(id === step.id ? 'correct' : 'wrong'); };
  return (
    <Shell bar={picked ? (
      <FeedbackBar tone={right ? 'mint' : 'rose'} title={right ? praise(praiseLang(app, ctx.explain), ctx.count) : ctx.L.notQuite}
        action={<Continue ctx={ctx} tone={right ? 'mint' : 'coral'} onClick={() => onDone(right ? 'right' : 'wrong')} />}>
        <span className="block text-[17px]"><b>{w.text}</b> = {meaningOf(ctx, w.id)}</span>
        {!right && <span className="block mt-1">{ctx.L.comesBack}</span>}
      </FeedbackBar>) : undefined}>
      <KaiSays>{ctx.L.pickTitle}</KaiSays>
      <Target text={w.text} roman={w.roman} onPlay={() => say(ctx, w.text)} label={ctx.L.playWord} lang={ctx.lang} />
      <div className="grid grid-cols-2 gap-3" role="group" aria-label={ctx.L.pickTitle}>
        {choices.map((c) => {
          const state = !picked ? '' : c.id === step.id ? 'border-mint bg-mint/10' : c.id === picked ? 'border-rose bg-rose/10' : 'opacity-50';
          return (
            <motion.button key={c.id} type="button" data-choice={c.id} onClick={() => pick(c.id)} disabled={!!picked} aria-label={meaningOf(ctx, c.id)}
              animate={picked && c.id === step.id && !reduce ? { scale: [1, 1.08, 1] } : { scale: 1 }} transition={POP}
              className={`min-h-[128px] rounded-3xl border-2 border-ink/10 glass grid place-items-center p-3 ${state}`}>
              <Picture concept={c} alt={meaningOf(ctx, c.id)} size={76} />
            </motion.button>
          );
        })}
      </div>
    </Shell>
  );
}

// ------------------------------------------------------------------ build the phrase from tiles
export function BuildStep({ ctx, step, onDone }: { ctx: LessonCtx; step: Extract<Step, { kind: 'build' }>; onDone: (r: StepResult) => void }) {
  const p = phraseOf(ctx, step.id)!;
  const bank = useMemo(() => bankFor(ctx.skel.id, p), [ctx.skel.id, p]);
  const [placed, setPlaced] = useState<number[]>([]);   // indexes into `bank`, in the order tapped
  const [checked, setChecked] = useState<null | boolean>(null);
  const app = useUiLang();
  const answer = placed.map((i) => bank[i]);
  const check = () => {
    if (checked !== null || !placed.length) return;
    const ok = answer.length === p.tiles.length && answer.every((t, i) => t.trim().toLowerCase() === p.tiles[i].trim().toLowerCase());
    setChecked(ok); feedback(ok ? 'correct' : 'wrong');
    if (ok) say(ctx, phraseText(p));
  };
  const tile = 'min-h-[56px] px-4 rounded-2xl border-2 font-display font-bold text-[20px] leading-tight';
  return (
    <Shell action={<ToneButton tone="accent" onClick={check} disabled={!placed.length} data-act="check">{ctx.L.check}</ToneButton>}
      bar={checked !== null ? (
        <FeedbackBar tone={checked ? 'mint' : 'rose'} title={checked ? praise(praiseLang(app, ctx.explain), ctx.count) : ctx.L.notQuite}
          action={<Continue ctx={ctx} tone={checked ? 'mint' : 'coral'} onClick={() => onDone(checked ? 'right' : 'wrong')} />}>
          {!checked && <span className="block"><span className="text-muted">{ctx.L.rightAnswer}: </span><b className="text-[17px]">{phraseText(p)}</b></span>}
          {!checked && <span className="block mt-1">{ctx.L.comesBack}</span>}
          {checked && <span className="block text-[17px]">{pickMeaning(p.meaning, ctx.meaningLang)}</span>}
        </FeedbackBar>) : undefined}>
      <KaiSays>{ctx.L.buildTitle}</KaiSays>
      <div className="glass rounded-2xl px-4 py-3">
        <p className="text-[20px] font-display font-bold leading-snug">{pickMeaning(p.meaning, ctx.meaningLang)}</p>
      </div>
      <div className="min-h-[72px] rounded-2xl border-2 border-dashed border-ink/20 p-2 flex flex-wrap gap-2" aria-label={ctx.L.answerRow} role="group">
        {placed.map((i) => (
          <motion.button key={i} layout type="button" data-placed={bank[i]} transition={POP} disabled={checked !== null}
            onClick={() => setPlaced((l) => l.filter((x) => x !== i))} aria-label={fmt(ctx.L.removeTile, { x: bank[i] })}
            className={`${tile} border-cyan/50 bg-cyan/10`}>{bank[i]}</motion.button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2.5 justify-center" role="group" aria-label={ctx.L.tiles}>
        {bank.map((t, i) => {
          const used = placed.includes(i);
          return (
            <motion.button key={i} layout type="button" data-tile={t} transition={POP} disabled={used || checked !== null} aria-hidden={used || undefined}
              onClick={() => { if (!used) setPlaced((l) => [...l, i]); }}
              className={`${tile} ${used ? 'border-ink/10 bg-ink/5 text-transparent' : 'border-ink/15 glass'}`}>{t}</motion.button>
          );
        })}
      </div>
    </Shell>
  );
}

// ------------------------------------------------------------------ say it (or listen and repeat)
type SayPhase = 'idle' | 'recording' | 'checking' | 'result';
export function SayStep({ ctx, step, onDone }: { ctx: LessonCtx; step: Extract<Step, { kind: 'say' | 'fix' }>; onDone: (r: StepResult) => void }) {
  // FEAT-022: a 'fix' step is a corrected sentence from a talk: the right version is the target, scored like a phrase
  const fix = step.kind === 'fix' ? step : null;
  const w = fix || (step.kind === 'say' && step.phrase) ? undefined : wordOf(ctx, step.id);
  const p = !fix && step.kind === 'say' && step.phrase ? phraseOf(ctx, step.id) : undefined;
  const text = fix ? fix.right : w ? w.text : p ? phraseText(p) : '';
  const concept = w ? conceptOf(ctx, w.id) : undefined;
  const app = useUiLang();
  const [phase, setPhase] = useState<SayPhase>('idle');
  const [tries, setTries] = useState(0);
  const [heard, setHeard] = useState<string | null>(null);
  const [passed, setPassed] = useState(false);
  const [silent, setSilent] = useState(false);
  /** FEAT-022: each target word graded from what the speech service heard (null = not available) */
  const [pron, setPron] = useState<PronResult | null>(null);
  const g = useRef({ alive: true, id: 0 });
  useEffect(() => { const s = g.current; s.alive = true; say(ctx, text); return () => { s.alive = false; s.id++; stopListening(false); stopSpeaking(); }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [step.key]);
  const listenMode = ctx.noSpeech !== null;

  const record = async () => {
    const my = ++g.current.id; const ok = () => g.current.alive && my === g.current.id;
    stopSpeaking(); setSilent(false);
    if (!(await ensureMic())) { if (ok()) ctx.stopSpeech('mic'); return; }
    if (!ok()) return;
    setPhase('recording');
    const res = await listenOnce({ noSpeechMs: 6000, endSilenceMs: 900, maxMs: 12000 });
    if (!ok()) return;
    if (!res.blob) { setSilent(true); setPhase(tries ? 'result' : 'idle'); return; }   // silence is not counted as a try
    setPhase('checking');
    let got = ''; let graded: PronResult | null = null;
    // FEAT-022: the target goes with the recording so every word is graded from what was heard (never used as a hint to the speech service)
    try { const r = await api.sttScored(res.blob, ctx.lang, text); got = r.text.trim(); graded = r.pron; } catch { if (ok()) ctx.stopSpeech('stt'); return; }
    if (!ok()) return;
    // passing stays lenient (D7): the text decides; the colours below say honestly how clearly each word was heard
    const pass = fix ? scoreSpeech(fix.right, got).score >= PHRASE_PASS : w ? wordPasses(w.text, w.roman, got) : p ? phrasePasses(p, got) : false;
    setHeard(got); setPron(got && graded && graded.words.length ? graded : null); setTries((n) => n + 1); setPassed(pass); setPhase('result');
    feedback(pass ? 'correct' : 'wrong');
  };

  const picture = concept ? <div className="grid place-items-center py-2"><Picture concept={concept} alt={meaningOf(ctx, concept.id)} size={96} /></div> : null;
  const meaning = fix
    ? <div className="space-y-1" data-fix-wrong><p className="text-[16px] text-muted leading-snug">{fmt(ctx.L.youSaid, { x: '' })}<span className="line-through decoration-rose/70">{fix.wrong}</span></p>{fix.note && <p className="text-[16px] text-muted leading-snug">{fix.note}</p>}</div>
    : <p className="text-[18px] text-muted leading-snug">{w ? meaningOf(ctx, w.id) : p ? pickMeaning(p.meaning, ctx.meaningLang) : ''}</p>;

  if (listenMode) {
    const note = { none: '', chose: '', mic: ctx.L.micOff, stt: ctx.L.sttDown }[ctx.noSpeech!];
    return (
      <Shell action={<Continue ctx={ctx} tone="accent" onClick={() => onDone('unscored')} />}>
        <KaiSays>{fix ? ctx.L.fixTitle : ctx.L.listenRepeat}</KaiSays>
        {picture}
        <Target text={text} roman={w?.roman} onPlay={() => say(ctx, text)} label={ctx.L.playWord} lang={ctx.lang} />
        {meaning}
        {note && <p role="status" className="rounded-2xl border-2 border-amber/40 bg-amber/10 px-4 py-3 text-[15px] text-amber flex items-start gap-2.5 leading-snug"><MicOff size={18} className="shrink-0 mt-0.5" />{note}</p>}
      </Shell>
    );
  }

  const done = phase === 'result' && (passed || tries >= SAY_TRIES);
  const bar = done
    ? <FeedbackBar tone={passed ? 'mint' : 'neutral'} title={passed ? praise(praiseLang(app, ctx.explain), ctx.count) : ctx.L.goodTry}
      action={<Continue ctx={ctx} tone={passed ? 'mint' : 'accent'} onClick={() => onDone(passed ? 'passed' : 'gave-up')} />}>
      {!passed && ctx.L.goodTrySub}
    </FeedbackBar>
    : undefined;
  const mic = phase === 'recording'
    ? <MicButton state="listening" label={ctx.L.tapDone} onClick={() => stopListening(true)} />
    : phase === 'checking' ? <MicButton state="thinking" label={ctx.L.checking} />
      : <MicButton state="idle" label={tries ? ctx.L.tryAgain : ctx.L.tapMic} onClick={record} />;
  return (
    <Shell bar={bar} action={
      <div className="flex flex-col items-center gap-1">
        {mic}
        <div aria-hidden className="text-[16px] font-display font-bold text-muted -mt-1">{phase === 'recording' ? ctx.L.tapDone : phase === 'checking' ? ctx.L.checking : tries ? ctx.L.tryAgain : ctx.L.tapMic}</div>
        <Button variant="ghost" className="mt-2" icon={<MicOff size={18} />} onClick={() => ctx.stopSpeech('chose')}>{ctx.L.cantSpeak}</Button>
      </div>
    }>
      <KaiSays>{fix ? ctx.L.fixTitle : ctx.L.sayTitle}</KaiSays>
      {picture}
      <Target text={text} roman={w?.roman} onPlay={() => say(ctx, text)} label={ctx.L.playWord} lang={ctx.lang} />
      {meaning}
      {phase === 'recording' && <p role="status" className="text-center text-[16px] font-semibold text-mint flex items-center justify-center gap-2"><Mic size={18} />{ctx.L.listening}</p>}
      {silent && phase !== 'recording' && <p role="status" className="text-center text-[16px] text-amber">{ctx.L.silent}</p>}
      {phase === 'result' && pron && <PronWords big words={pron.words} labels={{ clear: ctx.L.pronClear, unclear: ctx.L.pronUnclear, missed: ctx.L.pronMissed }} onPlay={(x) => say(ctx, x)} />}
      {phase === 'result' && passed && pron?.measured && pron.words.some((x) => x.s === 1) && <p role="status" data-not-clear className="text-center text-[15px] text-amber leading-snug">{ctx.L.notClear}</p>}
      {phase === 'result' && !done && heard !== null && (
        <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={POP} role="status" className="text-center text-[16px] text-muted">
          {heard ? fmt(ctx.L.heard, { x: heard }) : ctx.L.silent} {fmt(ctx.L.triesLeft, { n: SAY_TRIES - tries })}
        </motion.p>
      )}
    </Shell>
  );
}

// ------------------------------------------------------------------ recap
/** One line of the recap: a word (with its picture) or, in "Fix my mistakes", a phrase. Each item carries its own lesson. */
export type RecapItem = { ctx: LessonCtx; id: string; text: string; roman?: string; meaning: string; concept?: SkelConcept };
export const recapWords = (ctx: LessonCtx): RecapItem[] => ctx.fill.words.map((w) => ({ ctx, id: w.id, text: w.text, roman: w.roman, meaning: meaningOf(ctx, w.id), concept: conceptOf(ctx, w.id) }));
/** The recap item of a missed word or phrase (for "Fix my mistakes"), or null when it is not in the lesson. */
export function recapItem(ctx: LessonCtx, id: string): RecapItem | null {
  const w = wordOf(ctx, id);
  if (w) return { ctx, id, text: w.text, roman: w.roman, meaning: meaningOf(ctx, id), concept: conceptOf(ctx, id) };
  const p = phraseOf(ctx, id);
  return p ? { ctx, id, text: phraseText(p), meaning: pickMeaning(p.meaning, ctx.meaningLang) } : null;
}

export function RecapStep({ ctx, onDone, busy, items }: { ctx: LessonCtx; onDone: () => void; busy: boolean; items?: RecapItem[] }) {
  const list = items ?? recapWords(ctx);
  return (
    <Shell action={<ToneButton tone="mint" onClick={onDone} disabled={busy} data-act="finish">{ctx.L.finish}</ToneButton>}>
      <KaiSays>{ctx.L.recapTitle}</KaiSays>
      <ul className="space-y-2.5">
        {list.map((w) => {
          const c = w.concept;
          return (
            <li key={`${w.ctx.skel.id}-${w.id}`}>
              <button type="button" onClick={() => say(w.ctx, w.text)} aria-label={`${w.text}, ${w.meaning}`} data-recap={w.id} className="w-full min-h-[72px] glass rounded-2xl px-3 py-2 flex items-center gap-3 text-left">
                <span className="w-[72px] grid place-items-center shrink-0">{c ? <Picture concept={c} alt="" size={64} /> : <Volume2 size={28} className="text-cyan" aria-hidden />}</span>
                <span className="flex-1 min-w-0">
                  <span className="block font-display font-extrabold text-[20px] leading-tight break-words" lang={w.ctx.lang}>{w.text}</span>
                  {w.roman && <span className="block text-[14px] text-muted">{w.roman}</span>}
                  <span className="block text-[15px] text-muted leading-snug break-words">{w.meaning}</span>
                </span>
                {c && <Volume2 size={20} className="text-cyan shrink-0" aria-hidden />}
              </button>
            </li>
          );
        })}
      </ul>
    </Shell>
  );
}

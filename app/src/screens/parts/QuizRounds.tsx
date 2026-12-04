// Tap-only rounds for /quiz/:id: four-option questions (also used after a listening clip), word ordering and spelling.
import { motion, useReducedMotion } from 'framer-motion';
import { Check, Headphones, RotateCcw, SkipForward, Timer, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Chip, Wave, spring } from '@/components/ui';
import { haptic } from '@/lib/store';
import { outLevel, speak, stopSpeaking } from '@/lib/voice';
import { orderRight, type QuizItem } from '@/lib/quizbank';
import { FeedbackBar, RoundShell, ToneButton, type RoundProps } from './QuizKit';
import { useT } from '@/lib/i18n';

type Of<K extends QuizItem['kind']> = Extract<QuizItem, { kind: K }>;
const MAX_REPLAYS = 2;

const CLIP_WAIT_MS = 10000;
const KEYS = ['A', 'B', 'C', 'D', 'E', 'F'];

/** The Continue action inside a feedback bar: mint after a right answer, coral after a wrong one. */
function Continue({ right, last, onClick }: { right: boolean; last: boolean; onClick: () => void }) {
  const t = useT();
  return <ToneButton tone={right ? 'mint' : 'coral'} onClick={onClick}>{last ? t('quiz.seeResults') : t('quiz.continue')}</ToneButton>;
}

/**
 * Plays a line once per call. `failed` is true when the last try produced no sound at all (speech server down and no
 * device voice, or nothing started within 10 s); stale calls (replays, unmount) are ignored and resolve 'stale'.
 */
function useClip(lang: string, voice: string) {
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const r = useRef({ alive: true, id: 0 });
  useEffect(() => { const s = r.current; s.alive = true; return () => { s.alive = false; s.id++; stopSpeaking(); }; }, []);
  const play = async (text: string, rate?: number): Promise<'played' | 'failed' | 'stale'> => {
    const s = r.current; const my = ++s.id;
    setPlaying(true); setFailed(false);
    let started = false; let timer = 0; let ok = false;
    const tooSlow = new Promise<boolean>((resolve) => { timer = window.setTimeout(() => { if (!started) resolve(false); }, CLIP_WAIT_MS); });
    try { ok = await Promise.race([speak(text, { lang, voice, rate, onStart: () => { started = true; } }), tooSlow]); } catch { ok = false; }
    window.clearTimeout(timer);
    if (!s.alive || my !== s.id) return 'stale';
    if (!ok) stopSpeaking();
    setPlaying(false); setFailed(!ok);
    return ok ? 'played' : 'failed';
  };
  return { playing, failed, play };
}

/** Shown in place of a round's normal action when its audio cannot be played: the round is skipped and not counted. */
function SkipNoAudio({ onSkip }: { onSkip: () => void }) {
  const t = useT();
  return <Button variant="ghost" icon={<SkipForward size={18} />} onClick={onSkip}>{t('quiz.skipNotCounted')}</Button>;
}

// ------------------------------------------------------------------ four options (mcq + listen)
export function McqRound({ item, timed, lang, voice, last, onDone, paused = false }: RoundProps & { item: Of<'mcq'> | Of<'listen'>; timed?: number }) {
  const t = useT();
  const say = item.kind === 'listen' ? item.say : '';
  const [picked, setPicked] = useState<number | null>(null);   // -1 = ran out of time
  const [heard, setHeard] = useState(!say);
  const [replays, setReplays] = useState(0);
  const [left, setLeft] = useState(timed ?? 0);
  const leftRef = useRef(timed ?? 0);
  const clip = useClip(lang, voice);
  const reduce = useReducedMotion();
  const answered = picked !== null;
  const right = picked === item.answer;

  // a listening round plays its clip as soon as it appears (the tap that opened the round unlocked audio)
  // The answers unlock only after the clip was really played. A clip that cannot be played is said so (Retry / Skip).
  const listen = () => void clip.play(say).then((res) => { if (res === 'played') setHeard(true); });
  useEffect(() => { if (say) listen(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [say]);
  const replay = () => { if (replays >= MAX_REPLAYS || clip.playing || answered) return; setReplays((n) => n + 1); listen(); };
  const noAudio = !!say && clip.failed && !heard;
  const skip = () => onDone({ q: `"${say}" ${item.q}`, answer: item.options[item.answer], why: t('quiz.clipNotCountedWhy'), correct: false, skipped: true });

  // countdown for timed games; running out of time counts as a wrong answer.
  // It only runs while the question can be answered: it waits while the "Quit this game?" sheet covers the round.
  useEffect(() => {
    if (!timed || answered || !heard || paused) return;
    const from = leftRef.current; const t0 = performance.now();
    const iv = window.setInterval(() => {
      const l = Math.max(0, from - (performance.now() - t0) / 1000);
      leftRef.current = l; setLeft(l);
      if (l <= 0) { clearInterval(iv); haptic([20, 40, 20]); setPicked(-1); }
    }, 100);
    return () => clearInterval(iv);
  }, [timed, answered, heard, paused]);

  const pick = (i: number) => { if (answered || !heard) return; stopSpeaking(); haptic(i === item.answer ? 12 : [20, 40, 20]); setPicked(i); };
  const next = () => onDone({
    q: say ? `"${say}" ${item.q}` : item.q, answer: item.options[item.answer], why: item.why, correct: right,
    yours: picked === null ? undefined : picked < 0 ? t('quiz.outOfTime') : item.options[picked],
  });

  return (
    <RoundShell action={noAudio && !answered ? <SkipNoAudio onSkip={skip} /> : null}
      bar={answered ? <FeedbackBar tone={right ? 'mint' : 'rose'} title={right ? t('quiz.correct') : picked === -1 ? t('quiz.outOfTime') : t('quiz.notQuite')} action={<Continue right={right} last={last} onClick={next} />}>
        {!right && <span className="block font-semibold text-ink mb-0.5">{t('quiz.answerIs', { answer: item.options[item.answer] })}</span>}{item.why}
      </FeedbackBar> : undefined}>
      {timed ? (
        <div className="flex items-center gap-3" role="timer" aria-label={t('quiz.secondsLeft', { n: Math.ceil(left) })}>
          <Timer size={18} className={left <= 3 && !answered ? 'text-rose' : 'text-muted'} />
          <div className="flex-1 h-2.5 rounded-full bg-ink/10 overflow-hidden">
            <div className={`h-full rounded-full origin-left ${left <= 3 ? 'bg-rose' : 'bg-amber'}`} style={{ transform: `scaleX(${Math.max(0, Math.min(1, left / timed))})`, transition: 'transform 100ms linear' }} />
          </div>
          <span className={`w-7 text-right text-[14px] font-display font-bold tabular-nums ${left <= 3 && !answered ? 'text-rose' : 'text-muted'}`}>{Math.ceil(left)}</span>
        </div>
      ) : null}

      {say && noAudio && (
        <div className="rounded-2xl border-2 border-amber/40 bg-amber/10 p-4 flex items-center gap-3" role="alert">
          <span className="w-12 h-12 rounded-full grid place-items-center bg-amber/15 text-amber shrink-0"><VolumeX size={22} /></span>
          <div className="flex-1 min-w-0">
            <div className="font-display font-bold text-[15px]">{t('quiz.noAudio')}</div>
            <div className="text-[13px] text-muted leading-snug">{t('quiz.clipFailed')}</div>
          </div>
          <Chip icon={<RotateCcw size={15} />} onClick={listen}>{t('quiz.retry')}</Chip>
        </div>
      )}
      {say && !noAudio && (
        <div className="glass rounded-2xl p-4 flex items-center gap-3">
          <span className={`w-12 h-12 rounded-full grid place-items-center shrink-0 transition-colors ${clip.playing ? 'grad-btn' : 'bg-cyan/15 text-cyan'}`}><Headphones size={22} /></span>
          <div className="flex-1 min-w-0">
            <div className="font-display font-bold text-[15px]">{clip.playing ? t('quiz.listenCarefully') : heard ? t('quiz.nowAnswer') : t('quiz.gettingClip')}</div>
            {clip.playing ? <div className="mt-1 flex justify-start"><Wave bars={18} height={22} level={outLevel} /></div> : <div className="text-[13px] text-muted">{answered ? say : t.plural('quiz.replaysLeft', MAX_REPLAYS - replays)}</div>}
          </div>
          {!answered && <Chip icon={<RotateCcw size={15} />} onClick={replay} className={replays >= MAX_REPLAYS || clip.playing ? 'opacity-40 pointer-events-none' : ''}>{t('quiz.replay')}</Chip>}
        </div>
      )}

      <h2 className="font-display font-extrabold text-[22px] leading-snug tracking-tight pt-1">{item.q}</h2>

      <div className={`space-y-3 transition-opacity ${heard ? '' : 'opacity-40 pointer-events-none'}`} role="group" aria-label={t('quiz.answers')}>
        {item.options.map((o, i) => {
          const isRight = answered && i === item.answer, isWrong = answered && i === picked && !right;
          const tone = isRight ? 'border-mint bg-mint/10' : isWrong ? 'border-rose bg-rose/10' : answered ? 'border-ink/10 bg-surface opacity-50' : 'border-ink/10 bg-surface hover:border-cyan/50 active:translate-y-[2px] active:border-b-2 active:border-cyan active:bg-cyan/10';
          const key = isRight ? 'border-transparent bg-mint/20 text-mint' : isWrong ? 'border-transparent bg-rose/20 text-rose' : 'border-ink/15 text-muted';
          return (
            <motion.button key={i} onClick={() => pick(i)} disabled={answered || !heard} aria-pressed={i === picked}
              animate={reduce ? undefined : isRight ? { scale: [1, 1.03, 1] } : isWrong ? { x: [0, -7, 7, -4, 4, 0] } : { scale: 1, x: 0 }} transition={{ duration: 0.4 }}
              className={`w-full min-h-[60px] rounded-2xl border-2 border-b-4 px-3.5 py-3 flex items-center gap-3 text-left text-[16px] font-semibold text-ink transition-colors duration-75 ${tone}`}>
              <span aria-hidden className={`w-8 h-8 rounded-lg border-2 grid place-items-center shrink-0 font-display font-bold text-[13px] ${key}`}>
                {isRight ? <Check size={16} strokeWidth={3} /> : isWrong ? <X size={16} strokeWidth={3} /> : KEYS[i] ?? i + 1}
              </span>
              <span className="flex-1">{o}</span>
              {isRight && <Check size={22} strokeWidth={3} className="text-mint shrink-0" aria-label={t('quiz.correctAnswer')} />}
              {isWrong && <X size={22} strokeWidth={3} className="text-rose shrink-0" aria-label={t('quiz.yourAnswer')} />}
            </motion.button>
          );
        })}
      </div>
    </RoundShell>
  );
}

// ------------------------------------------------------------------ tap tiles into a tray (shared by order + spell)
function Tile({ label, onClick, used = false, tone = '', wide = false }: { label: string; onClick?: () => void; used?: boolean; tone?: string; wide?: boolean }) {
  return (
    <motion.button whileTap={onClick ? { scale: 0.94 } : undefined} transition={spring} onClick={onClick ? () => { haptic(); onClick(); } : undefined} disabled={!onClick || used} aria-hidden={used || undefined}
      className={`min-h-[48px] min-w-[48px] ${wide ? 'px-4' : 'px-2'} rounded-xl border-2 font-display font-bold text-[17px] ${used ? 'border-ink/10 bg-ink/5 text-transparent' : `border-b-4 ${tone || 'border-ink/15 bg-surface'} ${onClick ? 'active:translate-y-[2px] active:border-b-2' : ''}`}`}>
      {label}
    </motion.button>
  );
}

export function OrderRound({ item, last, onDone }: RoundProps & { item: Of<'order'> }) {
  const t = useT();
  const [tray, setTray] = useState<number[]>([]);
  const [checked, setChecked] = useState(false);
  const built = tray.map((i) => item.tiles[i]);
  const right = orderRight(item, built);
  const other = right && built.join(' ') !== item.target.join(' ');   // another correct sentence from the same words
  const full = tray.length === item.tiles.length;
  const check = () => { haptic(right ? 12 : [20, 40, 20]); setChecked(true); };
  const tone = checked ? (right ? 'border-mint bg-mint/10' : 'border-rose bg-rose/10') : 'border-cyan/50 bg-cyan/10';

  return (
    <RoundShell action={<Button onClick={check} disabled={!full}>{t('quiz.check')}</Button>}
      bar={checked ? <FeedbackBar tone={right ? 'mint' : 'rose'} title={right ? t('quiz.correct') : t('quiz.notQuite')}
        action={<Continue right={right} last={last} onClick={() => onDone({ q: t('quiz.orderQ'), answer: item.sentence, why: item.why, yours: built.join(' '), correct: right })} />}>
        {other && <span className="block">{t('quiz.otherRight')}</span>}<span className="block font-semibold text-ink">{item.sentence}</span>{item.why}
      </FeedbackBar> : undefined}>
      <h2 className="font-display font-extrabold text-[22px] leading-snug tracking-tight pt-1">{t('quiz.orderTitle')}</h2>
      <div className={`min-h-[124px] rounded-2xl border-2 p-3 flex flex-wrap content-start gap-2 ${checked ? (right ? 'border-mint/60 bg-mint/5' : 'border-rose/60 bg-rose/5') : 'border-dashed border-ink/20'}`} aria-label={t('quiz.yourSentence')}>
        {tray.length === 0 && <span className="text-[14px] text-dim self-center px-1">{t('quiz.trayHint')}</span>}
        {tray.map((i) => <Tile key={i} wide label={item.tiles[i]} tone={tone} onClick={checked ? undefined : () => setTray((tr) => tr.filter((x) => x !== i))} />)}
      </div>
      <div className="flex flex-wrap gap-2 justify-center" aria-label={t('quiz.wordsToUse')}>
        {item.tiles.map((w, i) => <Tile key={i} wide label={w} used={tray.includes(i)} onClick={checked ? undefined : () => setTray((tr) => [...tr, i])} />)}
      </div>
    </RoundShell>
  );
}

export function SpellRound({ item, lang, voice, last, onDone }: RoundProps & { item: Of<'spell'> }) {
  const t = useT();
  const [tray, setTray] = useState<number[]>([]);
  const [checked, setChecked] = useState(false);
  const clip = useClip(lang, voice);
  const need = item.letters.length;
  const built = tray.map((i) => item.tiles[i]).join('');
  const right = built === item.word;
  const slots = useMemo(() => Array.from({ length: need }, (_, i) => i), [need]);

  // the word has to be heard at least once before it can be spelled; if it cannot be played the round says so (Retry / Skip)
  const [heard, setHeard] = useState(false);
  const hear = (rate: number) => void clip.play(item.word, rate).then((res) => { if (res === 'played') setHeard(true); });
  useEffect(() => { hear(0.85); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [item.word]);
  const noAudio = clip.failed && !heard;
  const skip = () => onDone({ q: t('quiz.spellQ', { hint: item.hint }), answer: item.word, why: t('quiz.wordNotCountedWhy'), correct: false, skipped: true });
  const check = () => { stopSpeaking(); haptic(right ? 12 : [20, 40, 20]); setChecked(true); };
  const slotTone = checked ? (right ? 'border-mint bg-mint/10' : 'border-rose bg-rose/10') : 'border-cyan/60 bg-cyan/10';

  return (
    <RoundShell action={noAudio ? <SkipNoAudio onSkip={skip} /> : <Button onClick={check} disabled={tray.length !== need}>{t('quiz.check')}</Button>}
      bar={checked ? <FeedbackBar tone={right ? 'mint' : 'rose'} title={right ? t('quiz.correct') : t('quiz.notQuite')}
        action={<Continue right={right} last={last} onClick={() => onDone({ q: t('quiz.spellQ', { hint: item.hint }), answer: item.word, why: t('quiz.spelledAs', { letters: item.letters.join(' - ') }), yours: built, correct: right })} />}>
        <span className="block font-semibold text-ink tracking-wide">{item.word}</span>{item.hint}.
      </FeedbackBar> : undefined}>
      <div className={`rounded-2xl p-4 flex items-center gap-3 ${noAudio ? 'border-2 border-amber/40 bg-amber/10' : 'glass'}`} role={noAudio ? 'alert' : undefined}>
        <span className={`w-12 h-12 rounded-full grid place-items-center shrink-0 transition-colors ${noAudio ? 'bg-amber/15 text-amber' : clip.playing ? 'grad-btn' : 'bg-cyan/15 text-cyan'}`}>{noAudio ? <VolumeX size={22} /> : <Volume2 size={22} />}</span>
        <div className="flex-1 min-w-0">
          <div className="font-display font-bold text-[15px]">{noAudio ? t('quiz.noAudio') : t('quiz.spellTitle')}</div>
          <div className="text-[14px] text-muted leading-snug">{noAudio ? t('quiz.wordFailed') : t('quiz.hint', { hint: item.hint })}</div>
        </div>
        {!checked && (noAudio
          ? <Chip icon={<RotateCcw size={15} />} onClick={() => hear(0.85)}>{t('quiz.retry')}</Chip>
          : <Chip icon={<Volume2 size={15} />} onClick={() => hear(0.75)} className={clip.playing ? 'opacity-40 pointer-events-none' : ''}>{t('quiz.hear')}</Chip>)}
      </div>
      <div className="flex flex-wrap gap-1.5 justify-center py-2" aria-label={t('quiz.yourSpelling', { n: need })}>
        {slots.map((s) => tray[s] === undefined
          ? <span key={s} className="w-[40px] h-[48px] rounded-xl border-2 border-dashed border-ink/20" />
          // 44 px wide touch target around the 40 px letter (the 2 px on each side come out of the gap, so words keep their width)
          : <motion.button key={s} initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring} disabled={checked} onClick={() => { haptic(); setTray((tr) => tr.filter((_, x) => x !== s)); }} aria-label={t('quiz.removeLetter', { letter: item.tiles[tray[s]] })}
            className="w-[44px] h-[48px] -mx-[2px] grid place-items-center"><span className={`w-[40px] h-[48px] rounded-xl border-2 border-b-4 grid place-items-center font-display font-bold text-[18px] ${slotTone}`}>{item.tiles[tray[s]]}</span></motion.button>)}
      </div>
      <div className={`flex flex-wrap gap-2 justify-center transition-opacity ${noAudio ? 'opacity-40 pointer-events-none' : ''}`} aria-label={t('quiz.lettersToUse')}>
        {item.tiles.map((c, i) => <Tile key={i} label={c} used={tray.includes(i)} onClick={checked || noAudio || tray.length >= need ? undefined : () => setTray((tr) => [...tr, i])} />)}
      </div>
    </RoundShell>
  );
}

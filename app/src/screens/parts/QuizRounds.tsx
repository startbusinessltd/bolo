// Tap-only rounds for /quiz/:id: four-option questions (also used after a listening clip), word ordering and spelling.
import { motion } from 'framer-motion';
import { Check, Headphones, RotateCcw, SkipForward, Timer, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Chip, IconBadge, Wave, spring } from '@/components/ui';
import { haptic } from '@/lib/store';
import { outLevel, speak, stopSpeaking } from '@/lib/voice';
import { orderRight, type QuizItem } from '@/lib/quizbank';
import { RoundShell, WhyBox, type RoundProps } from './QuizKit';

type Of<K extends QuizItem['kind']> = Extract<QuizItem, { kind: K }>;
const MAX_REPLAYS = 2;

const CLIP_WAIT_MS = 10000;
const NO_AUDIO = 'Audio is not available right now';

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
  return <Button variant="ghost" icon={<SkipForward size={18} />} onClick={onSkip}>Skip, not counted</Button>;
}

// ------------------------------------------------------------------ four options (mcq + listen)
export function McqRound({ item, timed, lang, voice, last, onDone, paused = false }: RoundProps & { item: Of<'mcq'> | Of<'listen'>; timed?: number }) {
  const say = item.kind === 'listen' ? item.say : '';
  const [picked, setPicked] = useState<number | null>(null);   // -1 = ran out of time
  const [heard, setHeard] = useState(!say);
  const [replays, setReplays] = useState(0);
  const [left, setLeft] = useState(timed ?? 0);
  const leftRef = useRef(timed ?? 0);
  const clip = useClip(lang, voice);
  const answered = picked !== null;
  const right = picked === item.answer;

  // a listening round plays its clip as soon as it appears (the tap that opened the round unlocked audio)
  // The answers unlock only after the clip was really played. A clip that cannot be played is said so (Retry / Skip).
  const listen = () => void clip.play(say).then((res) => { if (res === 'played') setHeard(true); });
  useEffect(() => { if (say) listen(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [say]);
  const replay = () => { if (replays >= MAX_REPLAYS || clip.playing || answered) return; setReplays((n) => n + 1); listen(); };
  const noAudio = !!say && clip.failed && !heard;
  const skip = () => onDone({ q: `"${say}" ${item.q}`, answer: item.options[item.answer], why: 'The clip could not be played, so this question was not counted.', correct: false, skipped: true });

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
    yours: picked === null ? undefined : picked < 0 ? 'Out of time' : item.options[picked],
  });

  return (
    <RoundShell action={answered ? <Button onClick={next}>{last ? 'See results' : 'Next'}</Button> : noAudio ? <SkipNoAudio onSkip={skip} /> : null}>
      {timed ? (
        <div className="flex items-center gap-3" role="timer" aria-label={`${Math.ceil(left)} seconds left`}>
          <Timer size={16} className={left <= 3 && !answered ? 'text-rose' : 'text-muted'} />
          <div className="flex-1 h-2 rounded-full bg-ink/10 overflow-hidden">
            <div className={`h-full rounded-full origin-left ${left <= 3 ? 'bg-rose' : 'bg-cyan'}`} style={{ transform: `scaleX(${Math.max(0, Math.min(1, left / timed))})`, transition: 'transform 100ms linear' }} />
          </div>
          <span className="w-6 text-right text-[13px] font-semibold tabular-nums text-muted">{Math.ceil(left)}</span>
        </div>
      ) : null}

      {say && noAudio && (
        <div className="glass rounded-xl3 p-4 flex items-center gap-3 !border-amber/40" role="alert">
          <IconBadge tone="soft" size={44}><VolumeX size={20} /></IconBadge>
          <div className="flex-1 min-w-0">
            <div className="font-display font-bold text-[15px]">{NO_AUDIO}</div>
            <div className="text-[13px] text-muted leading-snug">The clip could not be played. Try again, or skip this question.</div>
          </div>
          <Chip icon={<RotateCcw size={15} />} onClick={listen}>Retry</Chip>
        </div>
      )}
      {say && !noAudio && (
        <div className="glass rounded-xl3 p-4 flex items-center gap-3">
          <IconBadge tone="soft" size={44}><Headphones size={20} /></IconBadge>
          <div className="flex-1 min-w-0">
            <div className="font-display font-bold text-[15px]">{clip.playing ? 'Listen carefully' : heard ? 'Now answer' : 'Getting the clip…'}</div>
            {clip.playing ? <div className="mt-1 flex justify-start"><Wave bars={18} height={22} level={outLevel} /></div> : <div className="text-[13px] text-muted">{answered ? say : `${MAX_REPLAYS - replays} replay${MAX_REPLAYS - replays === 1 ? '' : 's'} left`}</div>}
          </div>
          {!answered && <Chip icon={<RotateCcw size={15} />} onClick={replay} className={replays >= MAX_REPLAYS || clip.playing ? 'opacity-40 pointer-events-none' : ''}>Replay</Chip>}
        </div>
      )}

      <h2 className="font-display font-bold text-[20px] leading-snug">{item.q}</h2>

      <div className={`space-y-2.5 transition-opacity ${heard ? '' : 'opacity-40 pointer-events-none'}`} role="group" aria-label="Answers">
        {item.options.map((o, i) => {
          const isRight = answered && i === item.answer, isWrong = answered && i === picked && !right;
          const tone = isRight ? 'border-mint/70 bg-mint/10' : isWrong ? 'border-rose/70 bg-rose/10' : answered ? 'border-ink/10 opacity-60' : 'border-ink/15 bg-surface';
          return (
            <motion.button key={i} whileTap={answered ? undefined : { scale: 0.98 }} transition={spring} onClick={() => pick(i)} disabled={answered || !heard} aria-pressed={i === picked}
              className={`w-full min-h-[56px] rounded-xl2 border px-4 py-3 flex items-center gap-3 text-left text-[15px] font-medium ${tone}`}>
              <span className="flex-1">{o}</span>
              {isRight && <Check size={20} className="text-mint shrink-0" aria-label="Correct answer" />}
              {isWrong && <X size={20} className="text-rose shrink-0" aria-label="Your answer" />}
            </motion.button>
          );
        })}
      </div>

      {answered && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
          <WhyBox tone={right ? 'mint' : 'rose'} title={right ? 'Correct' : picked === -1 ? 'Out of time' : 'Not quite'}>{item.why}</WhyBox>
        </motion.div>
      )}
    </RoundShell>
  );
}

// ------------------------------------------------------------------ tap tiles into a tray (shared by order + spell)
function Tile({ label, onClick, used = false, tone = '', wide = false }: { label: string; onClick?: () => void; used?: boolean; tone?: string; wide?: boolean }) {
  return (
    <motion.button whileTap={onClick ? { scale: 0.94 } : undefined} transition={spring} onClick={onClick ? () => { haptic(); onClick(); } : undefined} disabled={!onClick || used} aria-hidden={used || undefined}
      className={`min-h-[48px] min-w-[48px] ${wide ? 'px-4' : 'px-2'} rounded-2xl border font-display font-semibold text-[17px] ${used ? 'border-dashed border-ink/15 text-transparent' : tone || 'border-ink/20 bg-surface2'}`}>
      {label}
    </motion.button>
  );
}

export function OrderRound({ item, last, onDone }: RoundProps & { item: Of<'order'> }) {
  const [tray, setTray] = useState<number[]>([]);
  const [checked, setChecked] = useState(false);
  const built = tray.map((i) => item.tiles[i]);
  const right = orderRight(item, built);
  const other = right && built.join(' ') !== item.target.join(' ');   // another correct sentence from the same words
  const full = tray.length === item.tiles.length;
  const check = () => { haptic(right ? 12 : [20, 40, 20]); setChecked(true); };
  const tone = checked ? (right ? 'border-mint/70 bg-mint/10' : 'border-rose/70 bg-rose/10') : 'border-cyan/50 bg-cyan/10';

  return (
    <RoundShell action={checked
      ? <Button onClick={() => onDone({ q: 'Put the words in order', answer: item.sentence, why: item.why, yours: built.join(' '), correct: right })}>{last ? 'See results' : 'Next'}</Button>
      : <Button onClick={check} disabled={!full}>Check</Button>}>
      <h2 className="font-display font-bold text-[20px] leading-snug">Tap the words in the right order</h2>
      <div className={`min-h-[124px] rounded-xl3 border border-dashed p-3 flex flex-wrap content-start gap-2 ${checked ? (right ? 'border-mint/50' : 'border-rose/50') : 'border-ink/20'}`} aria-label="Your sentence">
        {tray.length === 0 && <span className="text-[14px] text-dim self-center px-1">Your sentence appears here. Tap a word to take it back.</span>}
        {tray.map((i) => <Tile key={i} wide label={item.tiles[i]} tone={tone} onClick={checked ? undefined : () => setTray((t) => t.filter((x) => x !== i))} />)}
      </div>
      <div className="flex flex-wrap gap-2 justify-center" aria-label="Words to use">
        {item.tiles.map((w, i) => <Tile key={i} wide label={w} used={tray.includes(i)} onClick={checked ? undefined : () => setTray((t) => [...t, i])} />)}
      </div>
      {checked && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
          <WhyBox tone={right ? 'mint' : 'rose'} title={right ? 'Correct' : 'Not quite'}>{other && <span className="block">Your sentence is correct too.</span>}<span className="block font-semibold text-ink">{item.sentence}</span>{item.why}</WhyBox>
        </motion.div>
      )}
    </RoundShell>
  );
}

export function SpellRound({ item, lang, voice, last, onDone }: RoundProps & { item: Of<'spell'> }) {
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
  const skip = () => onDone({ q: `Spell the word: ${item.hint}`, answer: item.word, why: 'The word could not be played, so this round was not counted.', correct: false, skipped: true });
  const check = () => { stopSpeaking(); haptic(right ? 12 : [20, 40, 20]); setChecked(true); };
  const slotTone = checked ? (right ? 'border-mint/70 bg-mint/10' : 'border-rose/70 bg-rose/10') : 'border-cyan/50 bg-cyan/10';

  return (
    <RoundShell action={checked
      ? <Button onClick={() => onDone({ q: `Spell the word: ${item.hint}`, answer: item.word, why: `The word is spelled ${item.letters.join(' - ')}.`, yours: built, correct: right })}>{last ? 'See results' : 'Next'}</Button>
      : noAudio ? <SkipNoAudio onSkip={skip} />
        : <Button onClick={check} disabled={tray.length !== need}>Check</Button>}>
      <div className={`glass rounded-xl3 p-4 flex items-center gap-3 ${noAudio ? '!border-amber/40' : ''}`} role={noAudio ? 'alert' : undefined}>
        <IconBadge tone="soft" size={44}>{noAudio ? <VolumeX size={20} /> : <Volume2 size={20} />}</IconBadge>
        <div className="flex-1 min-w-0">
          <div className="font-display font-bold text-[15px]">{noAudio ? NO_AUDIO : 'Spell the word you hear'}</div>
          <div className="text-[14px] text-muted leading-snug">{noAudio ? 'The word could not be played. Try again, or skip this round.' : `Hint: ${item.hint}`}</div>
        </div>
        {!checked && (noAudio
          ? <Chip icon={<RotateCcw size={15} />} onClick={() => hear(0.85)}>Retry</Chip>
          : <Chip icon={<Volume2 size={15} />} onClick={() => hear(0.75)} className={clip.playing ? 'opacity-40 pointer-events-none' : ''}>Hear</Chip>)}
      </div>
      <div className="flex flex-wrap gap-1.5 justify-center py-2" aria-label={`Your spelling, ${need} letters`}>
        {slots.map((s) => tray[s] === undefined
          ? <span key={s} className="w-[40px] h-[48px] rounded-2xl border border-dashed border-ink/25" />
          // 44 px wide touch target around the 40 px letter (the 2 px on each side come out of the gap, so words keep their width)
          : <motion.button key={s} initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring} disabled={checked} onClick={() => { haptic(); setTray((t) => t.filter((_, x) => x !== s)); }} aria-label={`Remove ${item.tiles[tray[s]]}`}
            className="w-[44px] h-[48px] -mx-[2px] grid place-items-center"><span className={`w-[40px] h-[48px] rounded-2xl border grid place-items-center font-display font-bold text-[18px] ${slotTone}`}>{item.tiles[tray[s]]}</span></motion.button>)}
      </div>
      <div className={`flex flex-wrap gap-2 justify-center transition-opacity ${noAudio ? 'opacity-40 pointer-events-none' : ''}`} aria-label="Letters to use">
        {item.tiles.map((c, i) => <Tile key={i} label={c} used={tray.includes(i)} onClick={checked || noAudio || tray.length >= need ? undefined : () => setTray((t) => [...t, i])} />)}
      </div>
      {checked && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
          <WhyBox tone={right ? 'mint' : 'rose'} title={right ? 'Correct' : 'Not quite'}><span className="block font-semibold text-ink tracking-wide">{item.word}</span>{item.hint}.</WhyBox>
        </motion.div>
      )}
    </RoundShell>
  );
}

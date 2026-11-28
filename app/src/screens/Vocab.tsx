import { AnimatePresence, motion, useMotionValue, useTransform } from 'framer-motion';
import { Check, Mic, RotateCcw, Sparkles, Square, Volume2, Zap } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Button, Card, Chip, CountUp, Dots, EmptyState, Pill, Screen, Swoosh, Title, item, spring, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { companionById } from '@/lib/data';
import { dueVocab, haptic, useStore, type VocabCard } from '@/lib/store';
import { ensureMic, listenOnce, releaseMic, speak, stopListening, stopSpeaking } from '@/lib/voice';
import { NATIVE_FONT, normalizeSpeech } from './parts/CoreExplainSheet';

const RUN_SIZE = 8;
const XP_PER_CARD = 5;

type MicState = 'idle' | 'listening' | 'checking';
interface Feedback { tone: 'mint' | 'amber'; text: string; }

export default function Vocab() {
  const navigate = useNavigate();
  const vocab = useStore((s) => s.vocab);
  const reviewVocab = useStore((s) => s.reviewVocab);
  const addXp = useStore((s) => s.addXp);
  const voice = companionById(useStore((s) => s.companionId)).voice;

  // Snapshot the run once so reviewing a card does not reshuffle the stack.
  const [run] = useState<VocabCard[]>(() => dueVocab(useStore.getState().vocab).slice(0, RUN_SIZE));
  const [index, setIndex] = useState(0);
  const [dir, setDir] = useState(1);
  const [known, setKnown] = useState(0);
  const [finished, setFinished] = useState(false);
  const [mic, setMic] = useState<MicState>('idle');
  const [fb, setFb] = useState<Feedback | null>(null);

  const dueLeft = useMemo(() => dueVocab(vocab).length, [vocab]);
  const card = run[index];
  const current = useRef(card?.id); current.current = card?.id;
  const audioToken = useRef(0);
  const advanceTimer = useRef(0);
  const mounted = useRef(true);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; window.clearTimeout(advanceTimer.current); stopSpeaking(); stopListening(false); releaseMic(); }; }, []);

  const answer = (ok: boolean) => {
    if (!card || finished) return;
    window.clearTimeout(advanceTimer.current);
    audioToken.current++; stopSpeaking(); stopListening(false);
    reviewVocab(card.id, ok);
    if (ok) setKnown((n) => n + 1);
    setDir(ok ? 1 : -1); setMic('idle'); setFb(null);
    if (index + 1 >= run.length) { addXp(run.length * XP_PER_CARD); haptic([14, 50, 14, 50, 30]); setFinished(true); }
    else setIndex(index + 1);
  };

  const listen = async () => {
    if (!card) return;
    const token = ++audioToken.current;
    stopListening(false); setMic('idle');
    await speak(card.word, { lang: card.lang, voice });
    if (token !== audioToken.current || !mounted.current || !card.example) return;
    await speak(card.example, { lang: card.lang, voice });
  };

  const tryMic = async () => {
    if (!card || finished) return;
    if (mic === 'listening') { stopListening(true); return; }
    if (mic === 'checking') return;
    const id = card.id;
    audioToken.current++; stopSpeaking();
    if (!(await ensureMic())) { setFb({ tone: 'amber', text: 'Mic is off — use the buttons below' }); return; }
    setMic('listening'); setFb(null);
    const r = await listenOnce({ noSpeechMs: 6000, maxMs: 10000 });
    if (!mounted.current || current.current !== id) return;
    if (!r.blob) { setMic('idle'); if (r.reason !== 'cancel') setFb({ tone: 'amber', text: "Didn't catch that — try again" }); return; }
    setMic('checking');
    const text = await api.stt(r.blob, card.lang, card.word);
    if (!mounted.current || current.current !== id) return;
    setMic('idle');
    const heard = normalizeSpeech(text), target = normalizeSpeech(card.word);
    if (heard && target && heard.includes(target)) {
      haptic([12, 40, 12]); setFb({ tone: 'mint', text: 'Perfect' });
      advanceTimer.current = window.setTimeout(() => { if (mounted.current && current.current === id) answerRef.current(true); }, 900);
    } else setFb({ tone: 'amber', text: text.trim() ? `Heard: “${text.trim()}” — try again` : "Didn't catch that — try again" });
  };
  // `answer` is re-created each render; the timer above must call the latest one.
  const answerRef = useRef(answer); answerRef.current = answer;

  if (run.length === 0) {
    return (
      <Screen back>
        <Aurora />
        <Title className="mt-1" lead="From your own chats">Word <em>practice</em></Title>
        <EmptyState icon={<Sparkles size={26} />} title="All caught up — talk to learn more" action="Start talking" onAction={() => navigate('/live')} />
      </Screen>
    );
  }

  if (finished) {
    return (
      <Screen footer={<Button onClick={() => navigate('/home', { replace: true })}>Done</Button>}>
        <Aurora />
        <motion.div variants={stagger} initial="hidden" animate="show" className="pt-3 pb-6 flex flex-col gap-3">
          <motion.div variants={item} className="mb-2">
            <Title lead="Run complete">Nicely <em>done</em></Title>
          </motion.div>
          <motion.div variants={item}>
            <Card glow className="relative overflow-hidden !p-5">
              <Swoosh />
              <div className="relative">
                <div className="font-display font-bold text-[16px]">Words locked in</div>
                <h1 className="mt-2 font-display font-extrabold text-[64px] leading-none text-cyan tabular-nums" aria-label={`${known} of ${run.length} locked in`}>
                  <CountUp to={known} /><span className="ml-2 text-[20px] font-semibold text-muted">/ {run.length}</span>
                </h1>
                <p className="mt-3 text-[14px] text-muted">
                  {known === run.length ? 'Every word, first try.' : `${run.length - known} will come back soon.`}
                </p>
              </div>
            </Card>
          </motion.div>
          <motion.div variants={item} className="flex items-center gap-3 px-1 mt-1">
            <Pill tone="mint" icon={<Zap size={14} />}>+<CountUp to={run.length * XP_PER_CARD} />&nbsp;XP</Pill>
            {dueLeft > 0 && <span className="text-[13px] text-muted">{dueLeft} more due later</span>}
          </motion.div>
        </motion.div>
      </Screen>
    );
  }

  return (
    <Screen back right={<div className="pr-1"><Pill><span className="tabular-nums">{dueLeft} due</span></Pill></div>}
      footer={
        <div className="flex gap-3">
          <Button variant="ghost" icon={<RotateCcw size={18} />} onClick={() => answerRef.current(false)}>Again</Button>
          <Button icon={<Check size={18} />} onClick={() => answerRef.current(true)}>Got it</Button>
        </div>
      }>
      <Aurora />
      <div className="flex flex-col items-center min-h-full">
        <Title className="w-full mt-1" lead="From your own chats">Word <em>practice</em></Title>

        <div className="w-full flex items-center justify-between mt-5">
          <Dots count={run.length} active={index} />
          <span className="text-[13px] text-muted tabular-nums">{index + 1} / {run.length}</span>
        </div>

        {/* card stack */}
        <div className="relative w-full h-[280px] mt-4">
          {index + 1 < run.length && <div aria-hidden className="absolute inset-x-3 inset-y-0 glass rounded-xl3 opacity-50" style={{ transform: 'translateY(12px) scale(0.95)' }} />}
          <AnimatePresence custom={dir} initial={false}>
            <SwipeCard key={card.id} card={card} dir={dir} onSwipe={(ok) => answerRef.current(ok)} onListen={() => void listen()} />
          </AnimatePresence>
        </div>
        <p className="mt-6 text-[12px] text-dim">Swipe right if you know it · left to see it again</p>

        {/* voice check */}
        <motion.button whileTap={{ scale: 0.92 }} transition={spring} onClick={() => { haptic(); void tryMic(); }} aria-label={mic === 'listening' ? 'Stop recording' : 'Say the word'}
          className={`mt-4 w-16 h-16 rounded-full grid place-items-center shrink-0 ${mic === 'listening' ? 'bg-mint/15 text-mint border border-mint/60' : 'bg-cyan/15 text-cyan border border-cyan/60'} ${mic === 'checking' ? 'opacity-50' : ''}`}>
          {mic === 'listening' ? <Square size={20} fill="currentColor" /> : <Mic size={26} strokeWidth={2.3} />}
        </motion.button>
        <div className="mt-2 min-h-[24px] text-center text-[13px] font-medium" aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={fb?.text ?? mic} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
              className={fb ? (fb.tone === 'mint' ? 'text-mint flex items-center justify-center gap-1.5' : 'text-amber') : 'text-muted'}>
              {fb ? <>{fb.tone === 'mint' && <Check size={16} strokeWidth={3} />}{fb.text}</> : mic === 'listening' ? 'Listening…' : mic === 'checking' ? 'Checking…' : 'Tap and say the word'}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </Screen>
  );
}

const cardVariants = {
  enter: { opacity: 0, scale: 0.94, y: 14 },
  center: { opacity: 1, scale: 1, y: 0, x: 0, rotate: 0, transition: { type: 'spring', stiffness: 380, damping: 30 } },
  exit: (d: number) => ({ x: d * 440, rotate: d * 16, opacity: 0, transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] } }),
};

const WORD_FONT = { fontFamily: "'Plus Jakarta Sans', 'Noto Sans Devanagari', Inter, sans-serif" } as const;

function SwipeCard({ card, dir, onSwipe, onListen }: { card: VocabCard; dir: number; onSwipe: (ok: boolean) => void; onListen: () => void }) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-220, 220], [-13, 13]);
  const yes = useTransform(x, [24, 120], [0, 1]);
  const no = useTransform(x, [-120, -24], [1, 0]);
  return (
    <motion.div custom={dir} variants={cardVariants} initial="enter" animate="center" exit="exit"
      drag="x" dragSnapToOrigin dragElastic={0.9} dragConstraints={{ left: 0, right: 0 }} style={{ x, rotate }}
      onDragEnd={(_, info) => { if (info.offset.x > 110 || info.velocity.x > 600) onSwipe(true); else if (info.offset.x < -110 || info.velocity.x < -600) onSwipe(false); }}
      className="absolute inset-0 glass rounded-xl3 overflow-hidden p-5 flex flex-col justify-center cursor-grab active:cursor-grabbing touch-pan-y select-none">
      <Swoosh className="opacity-70" />
      <motion.div aria-hidden style={{ opacity: yes }} className="absolute top-4 left-4 px-3 h-8 rounded-full border border-mint/60 bg-mint/10 text-mint text-[13px] font-semibold flex items-center">Got it</motion.div>
      <motion.div aria-hidden style={{ opacity: no }} className="absolute top-4 right-4 px-3 h-8 rounded-full border border-amber/60 bg-amber/10 text-amber text-[13px] font-semibold flex items-center">Again</motion.div>
      <div className="relative">
        <h2 className="font-extrabold text-[40px] leading-[1.1] tracking-tight break-words max-w-full" style={WORD_FONT}>{card.word}</h2>
        {card.meaning && <p className="mt-2 text-[17px] font-semibold text-cyan" style={NATIVE_FONT}>{card.meaning}</p>}
        {card.example && <p className="mt-3 text-[14px] text-muted leading-relaxed line-clamp-3" style={NATIVE_FONT}>“{card.example}”</p>}
        <div className="mt-5">
          <Chip className="!text-cyan !border-cyan/60 font-semibold bg-surface" icon={<Volume2 size={16} />} onClick={onListen}>Listen</Chip>
        </div>
      </div>
    </motion.div>
  );
}

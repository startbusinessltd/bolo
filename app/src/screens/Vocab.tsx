import { AnimatePresence, motion, useMotionValue, useTransform } from 'framer-motion';
import { Check, MessageCircle, Mic, RotateCcw, Sparkles, Square, Volume2, X, Zap } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Button, CountUp, EmptyState, IconButton, Img, Pill, Screen, Title, goBack, item, spring, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { HERO, companionById } from '@/lib/data';
import { dueVocab, haptic, useStore, type VocabCard } from '@/lib/store';
import { ensureMic, listenOnce, releaseMic, speak, stopListening, stopSpeaking } from '@/lib/voice';
import { NATIVE_FONT, normalizeSpeech } from './parts/CoreExplainSheet';
import { useT } from '@/lib/i18n';
import { useLangName } from '@/lib/dataText';

const RUN_SIZE = 8;
const XP_PER_CARD = 5;

type MicState = 'idle' | 'listening' | 'checking';
interface Feedback { tone: 'mint' | 'amber'; text: string; }

export default function Vocab() {
  const navigate = useNavigate();
  const t = useT();
  const vocab = useStore((s) => s.vocab);
  const reviewVocab = useStore((s) => s.reviewVocab);
  const addXp = useStore((s) => s.addXp);
  const voice = companionById(useStore((s) => s.companionId)).voice;
  const explainName = useLangName()(useStore((s) => s.explainLang));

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

  /** FEAT-022: `ok` = good / again; 2 = right but not clearly heard (FSRS "hard": the card comes back sooner) */
  const answer = (ok: boolean | 2) => {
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
    if (!(await ensureMic())) { setFb({ tone: 'amber', text: t('vocab.micOff') }); return; }
    setMic('listening'); setFb(null);
    const r = await listenOnce({ noSpeechMs: 6000, maxMs: 10000 });
    if (!mounted.current || current.current !== id) return;
    if (!r.blob) { setMic('idle'); if (r.reason !== 'cancel') setFb({ tone: 'amber', text: t('vocab.didntCatch') }); return; }
    setMic('checking');
    // FEAT-022: the word is the target to grade against, never a hint to the speech service (that would hide mistakes)
    const res = await api.sttScored(r.blob, card.lang, card.word).catch(() => null);
    const text = res?.text ?? '';
    const unclear = !!res?.pron?.measured && res.pron.words.some((w) => w.s === 1);
    if (!mounted.current || current.current !== id) return;
    setMic('idle');
    const heard = normalizeSpeech(text), target = normalizeSpeech(card.word);
    if (heard && target && heard.includes(target)) {
      haptic([12, 40, 12]); setFb({ tone: 'mint', text: unclear ? t('vocab.rightUnclear') : t('vocab.perfect') });
      advanceTimer.current = window.setTimeout(() => { if (mounted.current && current.current === id) answerRef.current(unclear ? 2 : true); }, unclear ? 1600 : 900);
    } else setFb({ tone: 'amber', text: text.trim() ? t('vocab.heardTry', { text: text.trim() }) : t('vocab.didntCatch') });
  };
  // `answer` is re-created each render; the timer above must call the latest one.
  const answerRef = useRef(answer); answerRef.current = answer;

  const close = () => goBack(navigate);
  const closeBtn = <IconButton label={t('vocab.close')} onClick={close} className="!rounded-[14px] !bg-surface shadow-[var(--card-shadow)]"><X size={20} /></IconButton>;
  const sayWord = (w: VocabCard) => void speak(w.word, { lang: w.lang, voice });

  if (run.length === 0) {
    return (
      <Screen>
        <Aurora />
        <div className="pt-1 flex items-center">{closeBtn}</div>
        <div className="min-h-[calc(100%-44px)] flex flex-col">
          <Title className="mt-5" lead={t('vocab.fromChats')}>{t.rich('vocab.title')}</Title>
          <div className="flex-1 flex flex-col justify-center pb-6">
            <EmptyState icon={<Sparkles size={26} />} title={t('vocab.emptyTitle')} action={t('vocab.startTalking')} onAction={() => navigate('/live')} />
            <p className="-mt-6 mx-auto flex items-center justify-center gap-2 text-[13px] text-dim text-center">
              <MessageCircle size={15} className="shrink-0" aria-hidden />{t('vocab.nextChat')}
            </p>
          </div>
        </div>
      </Screen>
    );
  }

  if (finished) {
    return (
      <Screen footer={<Button onClick={() => navigate('/home', { replace: true })}>{t('vocab.backHome')}</Button>}>
        <Aurora />
        <motion.div variants={stagger} initial="hidden" animate="show" className="pt-2 pb-4 flex flex-col items-center gap-3 text-center">
          <motion.div variants={item} className="relative w-[180px] h-[180px] rounded-[32px] overflow-hidden bg-cyan/10 shadow-[var(--card-shadow)]">
            <Img src={HERO.vocab} className="absolute inset-0 w-full h-full object-cover" />
          </motion.div>
          <motion.div variants={item} className="mt-2">
            <h1 className="font-display font-extrabold text-[26px] tracking-tight">{t('vocab.caughtUp')}</h1>
            <p className="mt-1.5 text-[15px] text-muted" aria-label={t('vocab.lockedAria', { n: known, total: run.length })}>
              {t.rich('vocab.lockedIn', { count: <span className="font-display font-extrabold text-cyan tabular-nums"><CountUp to={known} /> / {run.length}</span> })}{' '}
              {known === run.length ? t('vocab.everyWord') : t('vocab.comeBack', { n: run.length - known })}
            </p>
          </motion.div>
          <motion.div variants={item} className="flex items-center gap-3">
            <Pill tone="mint" icon={<Zap size={14} />}>+<CountUp to={run.length * XP_PER_CARD} />&nbsp;XP</Pill>
            {dueLeft > 0 && <span className="text-[13px] text-muted">{t('vocab.moreDue', { n: dueLeft })}</span>}
          </motion.div>

          {/* the words from this run */}
          <motion.div variants={item} className="w-full mt-3 flex flex-col gap-2.5 text-left">
            {run.map((w) => (
              <div key={w.id} className="glass rounded-[22px] pl-4 pr-2 py-3 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <div className="font-display font-extrabold text-[18px] leading-tight truncate" style={WORD_FONT}>{w.word}</div>
                  {w.meaning && <div className="mt-0.5 text-[14px] text-muted truncate" style={NATIVE_FONT}>{w.meaning}</div>}
                </div>
                <IconButton label={t('vocab.listenWord', { word: w.word })} onClick={() => sayWord(w)} className="!bg-cyan/10 !text-cyan !border-transparent"><Volume2 size={19} /></IconButton>
              </div>
            ))}
          </motion.div>
        </motion.div>
      </Screen>
    );
  }

  return (
    <Screen scroll
      footer={
        <div className="flex gap-ctl">
          <motion.button whileTap={{ scale: 0.97 }} transition={spring} onClick={() => { haptic(); answerRef.current(false); }}
            className="flex-1 min-h-[56px] rounded-[18px] bg-rose/10 text-rose font-display font-extrabold text-[16px] inline-flex items-center justify-center gap-2">
            <RotateCcw size={18} />{t('vocab.again')}
          </motion.button>
          <button onClick={() => { haptic(); answerRef.current(true); }}
            className="btn-mint flex-1 min-h-[56px] rounded-[18px] font-display font-extrabold text-[16px] inline-flex items-center justify-center gap-2">
            <Check size={18} strokeWidth={3} />{t('vocab.gotIt')}
          </button>
        </div>
      }>
      <Aurora />
      <div className="flex flex-col min-h-full pt-1 pb-2">
        {/* close · segmented progress · count */}
        <div className="flex items-center gap-3">
          {closeBtn}
          <div className="flex-1 flex gap-1.5" role="progressbar" aria-valuenow={index} aria-valuemin={0} aria-valuemax={run.length} aria-label={t('vocab.cardOf', { n: index + 1, total: run.length })}>
            {run.map((r, k) => <span key={r.id} className={`flex-1 h-2 rounded-full transition-colors ${k < index ? 'bg-mint' : k === index ? 'bg-amber' : 'bg-ink/10'}`} />)}
          </div>
          <span className="text-[14px] font-extrabold text-mint tabular-nums">{index}/{run.length}</span>
        </div>

        {/* card stack */}
        <div className="relative w-full flex-1 min-h-stage mt-3">
          {index + 1 < run.length && <div aria-hidden className="absolute inset-x-3 inset-y-0 glass rounded-[32px] opacity-50" style={{ transform: 'translateY(12px) scale(0.95)' }} />}
          <AnimatePresence custom={dir} initial={false}>
            <SwipeCard key={card.id} card={card} dir={dir} langName={explainName} onSwipe={(ok) => answerRef.current(ok)} onListen={() => void listen()}
              mic={mic} fb={fb} onMic={() => { haptic(); void tryMic(); }} />
          </AnimatePresence>
        </div>
        <p className="mt-3 text-center text-[12px] text-dim">{t.rich('vocab.swipeHint', { due: <span className="tabular-nums">{t('vocab.due', { n: dueLeft })}</span> })}</p>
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

function SwipeCard({ card, dir, langName, onSwipe, onListen, mic, fb, onMic }: {
  card: VocabCard; dir: number; langName: string; onSwipe: (ok: boolean) => void; onListen: () => void; mic: MicState; fb: Feedback | null; onMic: () => void;
}) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-220, 220], [-13, 13]);
  const yes = useTransform(x, [24, 120], [0, 1]);
  const no = useTransform(x, [-120, -24], [1, 0]);
  const [shown, setShown] = useState(false);
  const t = useT();
  return (
    <motion.div custom={dir} variants={cardVariants} initial="enter" animate="center" exit="exit"
      drag="x" dragSnapToOrigin dragElastic={0.9} dragConstraints={{ left: 0, right: 0 }} style={{ x, rotate }}
      onDragEnd={(_, info) => { if (info.offset.x > 110 || info.velocity.x > 600) onSwipe(true); else if (info.offset.x < -110 || info.velocity.x < -600) onSwipe(false); }}
      className="absolute inset-0 glass !border-mint/25 rounded-[32px] overflow-x-hidden overflow-y-auto no-scrollbar px-5 py-4 flex flex-col gap-3 cursor-grab active:cursor-grabbing touch-pan-y select-none">
      <motion.div aria-hidden style={{ opacity: yes }} className="absolute top-20 left-4 px-3 h-8 rounded-full border border-mint/60 bg-mint/10 text-mint text-[13px] font-semibold flex items-center">{t('vocab.gotIt')}</motion.div>
      <motion.div aria-hidden style={{ opacity: no }} className="absolute top-20 right-4 px-3 h-8 rounded-full border border-amber/60 bg-amber/10 text-amber text-[13px] font-semibold flex items-center">{t('vocab.again')}</motion.div>

      <div className="flex items-center justify-between">
        <span className="h-8 px-3 rounded-full inline-flex items-center bg-mint/15 text-mint text-[11px] font-extrabold tracking-[0.06em] uppercase">{t('vocab.fromChat')}</span>
        <motion.button whileTap={{ scale: 0.92 }} transition={spring} onClick={() => { haptic(); onListen(); }} aria-label={t('vocab.listenWord', { word: card.word })} title={t('vocab.listen')}
          className="btn-mango w-12 h-12 rounded-full grid place-items-center"><Volume2 size={22} strokeWidth={2.4} /></motion.button>
      </div>

      <div className="text-center pt-1">
        <h2 className="font-extrabold text-[40px] leading-[1.1] tracking-tight break-words max-w-full" style={WORD_FONT}>{card.word}</h2>
      </div>

      {card.meaning && (shown ? (
        <div className="rounded-[16px] px-4 py-3 bg-amber/10 text-center">
          <div className="text-[19px] font-bold text-amber leading-snug" style={NATIVE_FONT}>{card.meaning}</div>
        </div>
      ) : (
        <button onClick={() => { haptic(); setShown(true); }} className="min-h-[52px] rounded-[16px] border-[1.5px] border-dashed border-cyan/40 text-cyan text-[15px] font-bold px-3" style={NATIVE_FONT}>
          {t('vocab.tapMeaning', { lang: langName })}
        </button>
      ))}

      {card.example && (
        <div className="rounded-[16px] px-4 py-3 bg-ink/5 text-[15px] leading-relaxed" style={NATIVE_FONT}>
          <span className="line-clamp-3">“{card.example}”</span>
          <span className="block mt-1 text-[12px] text-dim">{t('vocab.fromChats')}</span>
        </div>
      )}

      <div className="flex-1" />

      {/* voice check */}
      <div className="flex flex-col items-center gap-2">
        <motion.button whileTap={{ scale: 0.92 }} transition={spring} onClick={onMic} onPointerDownCapture={(e) => e.stopPropagation()} aria-label={mic === 'listening' ? t('vocab.stopRec') : t('vocab.sayWord')}
          className={`w-[68px] h-[68px] rounded-full grid place-items-center shrink-0 ${mic === 'listening' ? 'btn-mint ring-[10px] ring-mint/20' : 'grad-btn lip ring-[10px] ring-cyan/15'} ${mic === 'checking' ? 'opacity-50' : ''}`}>
          {mic === 'listening' ? <Square size={22} fill="currentColor" /> : <Mic size={30} strokeWidth={2.2} />}
        </motion.button>
        <div className="min-h-[22px] text-center text-[13px] font-bold" aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={fb?.text ?? mic} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
              className={fb ? (fb.tone === 'mint' ? 'text-mint flex items-center justify-center gap-1.5' : 'text-amber') : 'text-muted'}>
              {fb ? <>{fb.tone === 'mint' && <Check size={16} strokeWidth={3} />}{fb.text}</> : mic === 'listening' ? t('vocab.listening') : mic === 'checking' ? t('vocab.checking') : t('vocab.tapSay')}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  );
}

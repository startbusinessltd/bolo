import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronsRight, CloudOff, Languages, Mic, RotateCcw, Sprout, Timer, Turtle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Orb, type OrbState } from '@/components/Orb';
import { Aurora, Button, Chip, Screen, Sheet, Skeleton, Wave, item, stagger } from '@/components/ui';
import { api, type Explain } from '@/lib/api';
import { ASSESS_OPENERS, companionById, langByCode } from '@/lib/data';
import { haptic, useStore, type Dna, type Turn } from '@/lib/store';
import { BEGINNER_PATH } from '@/lib/config';
import { useT } from '@/lib/i18n';
import { speak, stopSpeaking, useConversation } from '@/lib/voice';
import { DEFAULT_DNA, StepBar } from './parts/OnboardParts';

const CONTEXT = 'This is a 90-second friendly level check. Ask ONE short question at a time, starting easy and getting harder if they answer well, easier if they struggle. Do not correct mistakes now.';
const LIMIT = 90;
// Tap-mode replies for the scripted opener (generated openers bring their own suggestions).
const TAP_REPLIES: Record<string, string[]> = {
  en: ['I am a student.', 'I work in an office.', 'I like movies and music.'],
  hi: ['मैं एक छात्र हूँ।', 'मैं ऑफिस में काम करता हूँ।', 'मुझे फिल्में और संगीत पसंद है।'],
};
const PHASE_LABEL = { idle: 'Tap a reply below', speaking: 'Kai is speaking', listening: 'Your turn — speak', thinking: 'Thinking…', paused: 'Paused' } as const;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Kai's portrait inside the timer ring (amber arc = time used). Tapping it interrupts Kai. */
function KaiDial({ image, value, phase, time, timeLabel, onClick }: { image?: string; value: number; phase: OrbState; time: string; timeLabel: string; onClick?: () => void }) {
  const reduce = useReducedMotion();
  const [broken, setBroken] = useState(false);
  const size = 196, stroke = 8, r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const active = phase === 'speaking' || phase === 'listening';
  const tone = phase === 'listening' ? 'rgb(var(--mint))' : 'rgb(var(--cyan))';
  const Tag = onClick ? motion.button : motion.div;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      {active && !reduce && (
        <motion.span aria-hidden className="absolute rounded-full" style={{ inset: 14, border: `3px solid ${tone}` }}
          initial={{ scale: 0.95, opacity: 0.6 }} animate={{ scale: 1.25, opacity: 0 }} transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }} />
      )}
      <svg width={size} height={size} className="absolute inset-0 -rotate-90" role="img" aria-label={timeLabel}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--line) / 0.1)" strokeWidth={stroke} />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--amber))" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c}
          initial={false} animate={{ strokeDashoffset: c * (1 - Math.max(0, Math.min(100, value)) / 100) }} transition={{ duration: 0.6, ease: 'easeOut' }} />
      </svg>
      {phase === 'thinking' && !reduce && (
        <motion.span aria-hidden className="absolute rounded-full" style={{ width: 172, height: 172, border: '2px solid transparent', borderTopColor: 'rgb(var(--cyan))' }} animate={{ rotate: 360 }} transition={{ duration: 1.1, repeat: Infinity, ease: 'linear' }} />
      )}
      <Tag onClick={onClick} aria-label={onClick ? 'Tap to interrupt' : undefined} whileTap={onClick ? { scale: 0.96 } : undefined}
        className="relative w-[158px] h-[158px] rounded-full overflow-hidden grid place-items-center grad-btn font-display font-extrabold text-[48px]"
        style={{ boxShadow: `0 0 0 3px rgb(var(--bg)), 0 0 0 5px ${active ? tone : 'transparent'}` }}>
        {image && !broken ? <img src={image} alt="Kai" onError={() => setBroken(true)} draggable={false} className="absolute inset-0 w-full h-full object-cover" /> : 'K'}
      </Tag>
      <span className="absolute -bottom-1 px-3 py-1.5 rounded-full bg-amber text-bg text-[13px] font-display font-extrabold tabular-nums" aria-hidden>{time}</span>
    </div>
  );
}

/** A square action tile for the bottom row (icon over label). */
function Tile({ icon, label, onClick, disabled = false }: { icon: ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <motion.button whileTap={disabled ? undefined : { scale: 0.95 }} onClick={() => { if (!disabled) { haptic(); onClick(); } }} aria-disabled={disabled || undefined}
      className={`flex-1 min-w-0 h-16 rounded-[18px] glass flex flex-col items-center justify-center gap-1 px-1 text-[13px] font-bold text-ink ${disabled ? 'opacity-40' : ''}`}>
      {icon}<span className="truncate max-w-full">{label}</span>
    </motion.button>
  );
}

export default function Assessment() {
  const navigate = useNavigate();
  const learnLang = useStore((s) => s.learnLang);
  const explainLang = useStore((s) => s.explainLang);
  const kai = useMemo(() => companionById('kai'), []);
  const c = useConversation({ companion: kai, mode: 'assessment', context: CONTEXT, opener: ASSESS_OPENERS[learnLang] });

  const [stage, setStage] = useState<'intro' | 'live' | 'building' | 'failed'>('intro');
  const answers = useRef<Turn[]>([]);   // kept so a failed level check can be tried again without talking again
  const [sheet, setSheet] = useState(false);
  const [explain, setExplain] = useState<Explain | null>(null);
  const [explainFail, setExplainFail] = useState(false);
  const done = useRef(false); const alive = useRef(true); const sheetOpen = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const userTurns = c.turns.filter((t) => t.role === 'user');
  const n = userTurns.length;
  const last = c.turns[c.turns.length - 1];
  const lastTutor = [...c.turns].reverse().find((t) => t.role === 'assistant')?.content ?? '';
  const lastUser = userTurns[n - 1]?.content ?? '';
  const stop = c.stop;

  /** Ask for the level. A level is stored only when it was really worked out: `degraded` or a failed call stores nothing. */
  const build = useCallback(async () => {
    setStage('building');
    let dna: Dna | null = null;
    try {
      const r = await api.assess(answers.current);
      if (r && !r.degraded && r.level) dna = { ...DEFAULT_DNA, ...r, skills: { ...DEFAULT_DNA.skills, ...(r.skills ?? {}) } };
    } catch { /* not available: say so below */ }
    if (!alive.current) return;
    if (!dna) { setStage('failed'); return; }
    useStore.getState().set({ dna });
    navigate('/dna', { replace: true });
  }, [navigate]);
  const t = useT();   // FEAT-021 "Start from zero" strings: path.newBtn / path.newSub in src/locales
  /**
   * "I'm completely new" (FEAT-021): no level check, no level stored; the learner starts the beginner path. A learner who
   * has finished setup goes straight to the path; during setup the remaining steps come first (the path needs a finished
   * setup) and Home then shows the "Continue your course" card.
   */
  const beginner = () => {
    if (done.current) return; done.current = true;
    stop(); stopSpeaking();
    useStore.getState().chooseBeginner();
    navigate(useStore.getState().onboarded ? '/learn' : '/account', { replace: true });
  };
  /** Go on without a level (none is saved; an earlier measured level stays as it is). */
  const later = () => navigate(useStore.getState().onboarded ? '/home' : '/account', { replace: true });

  const finish = useCallback(async () => {
    if (done.current) return; done.current = true;
    answers.current = stop();
    sheetOpen.current = false; setSheet(false);
    await build();
  }, [stop, build]);

  // Auto-finish: 5 answers, or time is up with at least 3 answers (right after an answer, so nobody is cut off mid-sentence).
  useEffect(() => {
    if (stage !== 'live') return;
    const timeUp = c.seconds >= LIMIT && n >= 3;
    if ((last?.role === 'user' && (n >= 5 || timeUp)) || (timeUp && !c.micOk) || (c.seconds >= LIMIT + 30 && n >= 3)) void finish();
  }, [stage, n, last, c.seconds, c.micOk, finish]);

  const begin = () => { setStage('live'); void c.start(); };
  const skip = () => {
    if (done.current) return; done.current = true;
    stop(); stopSpeaking();
    later();   // no level is stored for a check that was skipped: an unmeasured level stays unmeasured
  };

  const openExplain = async () => {
    if (!lastTutor) return;
    c.pause(); sheetOpen.current = true; setSheet(true); setExplain(null); setExplainFail(false);
    try {
      const r = await api.explain({ lastTutor });
      if (!sheetOpen.current || !alive.current) return;
      if (!r || !r.rule) { setExplainFail(true); return; }
      setExplain(r);
      void speak(r.rule, { lang: explainLang, voice: 'vaidehi' });
    } catch { if (sheetOpen.current && alive.current) setExplainFail(true); }
  };
  const closeExplain = () => { if (!sheetOpen.current) return; sheetOpen.current = false; setSheet(false); stopSpeaking(); if (!done.current) c.resume(); };

  const live = stage === 'live';
  const tapMode = live && (!c.micOk || c.misses >= 2);
  const replies = c.suggestions.length ? c.suggestions : n === 0 ? TAP_REPLIES[learnLang] ?? [] : [];
  const explainName = langByCode(explainLang).native;

  const left = Math.max(0, LIMIT - c.seconds);

  return (
    <Screen back
      right={stage === 'intro' || live ? <button onClick={skip} className="min-h-[44px] px-2 text-[13px] font-display font-extrabold text-muted">Skip</button> : undefined}
      footer={
        stage === 'intro' ? (
          <div className="flex flex-col gap-2.5">
            <Button icon={<Mic size={20} />} onClick={begin}>Start level check</Button>
            {BEGINNER_PATH && (
              <Button variant="ghost" icon={<Sprout size={20} className="text-mint shrink-0" />} onClick={beginner} data-act="beginner" aria-describedby="beginner-sub" className="!h-auto py-2">
                <span className="flex flex-col items-start text-left leading-tight"><span>{t('path.newBtn')}</span><span id="beginner-sub" className="text-[12px] font-sans font-semibold text-muted">{t('path.newSub')}</span></span>
              </Button>
            )}
          </div>
        )
          : live ? (
            <div className="flex gap-2">
              <Tile icon={<Turtle size={20} className="text-cyan" />} label="Slower" onClick={() => void c.replay()} />
              <Tile icon={<Languages size={20} className="text-amber" />} label={`In ${langByCode(explainLang).name}`} onClick={() => void openExplain()} />
              {c.trouble && <Tile icon={<RotateCcw size={20} className="text-mint" />} label="Try again" onClick={() => void c.retry()} />}
              <Tile icon={<ChevronsRight size={20} className="text-rose" />} label="Finish" disabled={n < 2} onClick={() => void finish()} />
            </div>
          )
            : stage === 'failed' ? <div className="flex gap-3"><Button variant="ghost" className="flex-1 !px-3" onClick={later}>Continue</Button><Button className="flex-1 !px-3" icon={<RotateCcw size={18} />} onClick={() => void build()}>Try again</Button></div>
              : undefined
      }>
      <Aurora />

      {stage === 'building' ? (
        <div className="h-full flex flex-col items-center justify-center text-center pb-16" role="status">
          <Orb size={120} image={kai.image} state="thinking">K</Orb>
          <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="font-display font-extrabold text-[22px] tracking-tight text-ink mt-2">Building your Learning DNA…</motion.p>
          <p className="text-muted text-[14px] mt-2">Reading how you speak, not just what you said.</p>
        </div>
      ) : stage === 'failed' ? (
        <div className="h-full flex flex-col items-center justify-center text-center gap-3 pb-16" role="alert">
          <div className="w-16 h-16 rounded-full grid place-items-center bg-amber/15 text-amber"><CloudOff size={26} aria-hidden /></div>
          <h2 className="font-display font-extrabold text-[22px] leading-tight tracking-tight text-ink">Level check is not available right now</h2>
          <p className="text-muted text-[14px] max-w-[300px]">We could not work out your level from this chat, and we will not guess it. Try again, or continue and take the level check later.</p>
        </div>
      ) : stage === 'intro' ? (
        <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6">
          <StepBar step={4} />
          <motion.div variants={item} className="flex flex-col items-center gap-3 pt-1">
            <KaiDial image={kai.image} value={0} phase="idle" time={mmss(LIMIT)} timeLabel={`About ${LIMIT} seconds`} />
            <div className="text-center mt-1">
              <h1 className="font-display font-extrabold text-[22px] tracking-tight text-ink">Quick chat with Kai</h1>
              <p className="text-[14px] text-muted mt-0.5">Finding your level — it’s not a test</p>
            </div>
          </motion.div>
          <motion.div variants={item} className="glass rounded-[24px] p-4 mt-5 flex flex-col gap-3">
            {[
              { Icon: Timer, tile: 'bg-amber/15 text-amber', text: 'About 90 seconds — ends early once your level is clear' },
              { Icon: Mic, tile: 'bg-cyan/10 text-cyan', text: 'Just answer out loud. No corrections now.' },
              { Icon: Languages, tile: 'bg-mint/15 text-mint', text: `Stuck? Get help in ${explainName}.` },
            ].map(({ Icon, tile, text }) => (
              <div key={text} className="flex items-center gap-3">
                <span className={`shrink-0 w-10 h-10 rounded-[13px] grid place-items-center ${tile}`}><Icon size={19} /></span>
                <span className="text-[14px] text-ink">{text}</span>
              </div>
            ))}
          </motion.div>
        </motion.div>
      ) : (
        <div className="pb-6">
          <StepBar step={4} />

          <div className="flex flex-col items-center gap-3">
            <KaiDial image={kai.image} value={(Math.min(c.seconds, LIMIT) / LIMIT) * 100} phase={c.phase} time={mmss(left)} onClick={c.interrupt}
              timeLabel={`About ${left} seconds left; ends early once your level is clear`} />
            <div className="text-center mt-1">
              <h1 className="font-display font-extrabold text-[18px] tracking-tight text-ink">Quick chat with Kai</h1>
              <div className="text-[13px] text-muted" aria-live="polite">{c.trouble ? <span className="text-amber font-semibold">{c.trouble === 'offline' ? 'Your phone is offline. Kai cannot hear you.' : c.trouble === 'unreachable' ? 'Cannot reach Kai. Check your internet.' : 'Kai is not available right now.'}</span> : PHASE_LABEL[c.phase]}</div>
            </div>
          </div>

          {/* Chat: Kai's question, then what you said */}
          <div className="flex flex-col gap-2.5 mt-4">
            <AnimatePresence mode="wait">
              <motion.div key={lastTutor || 'wait'} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                className="self-start max-w-[86%] glass rounded-[20px] rounded-bl-md px-4 py-3">
                {lastTutor ? <p className="text-[16px] leading-snug font-semibold text-ink">{lastTutor}</p> : <div className="flex flex-col gap-2 w-[220px]"><Skeleton className="h-4 w-4/5" /><Skeleton className="h-4 w-3/5" /></div>}
              </motion.div>
            </AnimatePresence>
            {c.phase === 'listening' && !c.trouble ? (
              <div className="self-end max-w-[86%] grad-btn rounded-[20px] rounded-br-md px-4 py-3">
                <span className="sr-only">Listening</span>
                <Wave bars={18} height={22} color="#fff" />
              </div>
            ) : lastUser ? (
              <motion.div key={lastUser} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="self-end max-w-[86%] grad-btn rounded-[20px] rounded-br-md px-4 py-3">
                <span className="sr-only">You said: </span><p className="text-[16px] leading-snug">{lastUser}</p>
              </motion.div>
            ) : null}
          </div>

          {/* Answers so far */}
          <div className="glass rounded-[18px] flex items-center gap-3 px-3.5 py-3 mt-4">
            <span className="text-[13px] font-display font-extrabold text-muted">Answers</span>
            <div className="flex-1 flex gap-1" role="img" aria-label={`${n} of 5 answers`}>
              {Array.from({ length: 5 }, (_, i) => <span key={i} className={`flex-1 h-2 rounded-full transition-colors ${i < n ? (i < 2 ? 'bg-mint' : 'bg-amber') : 'bg-ink/10'}`} />)}
            </div>
            <span className="text-[13px] font-display font-extrabold text-amber tabular-nums" aria-hidden>{Math.min(n, 5)}/5</span>
          </div>

          {tapMode && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-4">
              <div className="text-[13px] font-semibold text-muted mb-2">{c.micOk ? 'Hard to hear you — tap a reply' : 'Tap a reply'}</div>
              {replies.length ? <div className="flex flex-wrap gap-2">{replies.map((s) => <Chip key={s} onClick={() => void c.say(s)} className="!h-auto py-2 text-left">{s}</Chip>)}</div>
                : <p className="text-[13px] text-muted">{c.phase === 'thinking' ? 'Replies are on the way…' : 'No replies ready — tap Skip to continue.'}</p>}
            </motion.div>
          )}
        </div>
      )}

      <Sheet open={sheet} onClose={closeExplain} title={`In ${explainName}`}>
        {explain ? (
          <div className="pb-2">
            <h2 className="font-display font-bold text-[20px] text-ink">{explain.title}</h2>
            <p className="text-[15px] text-ink/90 mt-2">{explain.rule}</p>
            {Array.isArray(explain.examples) && explain.examples.length > 0 && <ul className="mt-3 flex flex-col gap-2">{explain.examples.slice(0, 3).map((e) => <li key={e} className="rounded-2xl bg-surface2 hairline px-3 py-2 text-[14px] text-ink">{e}</li>)}</ul>}
            {explain.tryThis && <p className="text-[14px] text-cyan font-medium mt-3">Try: {explain.tryThis}</p>}
          </div>
        ) : explainFail ? (
          <p className="text-[15px] text-muted pb-2">Couldn’t load the explanation right now. Tap “Slower” to hear the question again.</p>
        ) : (
          <div className="flex flex-col gap-3 pb-2" role="status" aria-label="Loading"><Skeleton className="h-6 w-2/3" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-5/6" /></div>
        )}
        <Button variant="ghost" className="mt-4" onClick={closeExplain}>Back to the chat</Button>
      </Sheet>
    </Screen>
  );
}

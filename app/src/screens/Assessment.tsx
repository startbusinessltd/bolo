import { AnimatePresence, motion } from 'framer-motion';
import { Check, CloudOff, Languages, Mic, RotateCcw, SkipForward, Timer, Turtle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniOrb, Orb } from '@/components/Orb';
import { Aurora, Bar, Button, Card, Chip, PhotoCard, Pill, Ring, Screen, Sheet, Skeleton, Title, Wave } from '@/components/ui';
import { api, type Explain } from '@/lib/api';
import { ASSESS_OPENERS, HERO, companionById, langByCode } from '@/lib/data';
import { useStore, type Dna, type Turn } from '@/lib/store';
import { speak, stopSpeaking, useConversation } from '@/lib/voice';
import { DEFAULT_DNA } from './parts/OnboardParts';

const CONTEXT = 'This is a 90-second friendly level check. Ask ONE short question at a time, starting easy and getting harder if they answer well, easier if they struggle. Do not correct mistakes now.';
const LIMIT = 90;
// Tap-mode replies for the scripted opener (generated openers bring their own suggestions).
const TAP_REPLIES: Record<string, string[]> = {
  en: ['I am a student.', 'I work in an office.', 'I like movies and music.'],
  hi: ['मैं एक छात्र हूँ।', 'मैं ऑफिस में काम करता हूँ।', 'मुझे फिल्में और संगीत पसंद है।'],
};
const PHASE_LABEL = { idle: 'Tap a reply below', speaking: 'Kai is speaking', listening: 'Your turn — speak', thinking: 'Thinking…', paused: 'Paused' } as const;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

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

  return (
    <Screen back
      right={live ? <Ring size={48} stroke={3} value={Math.min(100, (c.seconds / LIMIT) * 100)}><span className="tabular-nums text-[12px] font-semibold">{mmss(Math.min(c.seconds, LIMIT))}</span></Ring> : undefined}
      footer={
        stage === 'intro' ? <Button icon={<Mic size={20} />} onClick={begin}>Start level check</Button>
          : live && n >= 2 ? <Button variant="soft" icon={<Check size={20} />} onClick={() => void finish()}>I’m done</Button>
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
          <div className="w-16 h-16 rounded-full grid place-items-center bg-amber/10 text-amber border border-amber/40"><CloudOff size={26} aria-hidden /></div>
          <h2 className="font-display font-extrabold text-[22px] leading-tight tracking-tight text-ink">Level check is not available right now</h2>
          <p className="text-muted text-[14px] max-w-[300px]">We could not work out your level from this chat, and we will not guess it. Try again, or continue and take the level check later.</p>
        </div>
      ) : stage === 'intro' ? (
        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} className="pb-6">
          <Title lead="No test, just talk" className="mb-5">Level <em>check</em></Title>
          <PhotoCard image={HERO.assess} side="cover" minH={340}>
            <div className="absolute top-4 left-4"><Pill icon={<Timer size={14} />}>90 seconds</Pill></div>
            <MiniOrb size={56} image={kai.image} ring>K</MiniOrb>
            <h2 className="font-display font-extrabold text-[24px] leading-tight tracking-tight text-ink mt-3">A 90-second chat with Kai</h2>
            <p className="text-muted text-[14px] mt-1.5 max-w-[300px]">Nothing to fear. Just talk — Bolo finds your level.</p>
          </PhotoCard>
          <div className="text-center">
            <button onClick={skip} className="min-h-[48px] mt-2 px-4 text-[14px] text-muted underline underline-offset-4 decoration-ink/20">Skip for now</button>
          </div>
        </motion.div>
      ) : (
        <div className="pb-6">
          <Title lead="No test, just talk">Level <em>check</em></Title>

          <div className="flex flex-col items-center">
            <Orb size={96} image={kai.image} state={c.phase} onClick={c.interrupt} label="Tap to interrupt">K</Orb>
            <div className="text-center text-[13px] text-muted -mt-3 mb-4" aria-live="polite">{c.trouble ? <span className="text-amber">{c.trouble === 'offline' ? 'Your phone is offline. Kai cannot hear you.' : c.trouble === 'unreachable' ? 'Cannot reach Kai. Check your internet.' : 'Kai is not available right now.'}</span> : PHASE_LABEL[c.phase]}</div>
          </div>

          <div className="mb-3">
            <div className="flex items-baseline justify-between mb-2">
              <span className="text-[13px] font-semibold text-muted">Difficulty</span>
              <span className="text-[13px] text-muted tabular-nums"><span className="font-display font-bold text-ink">{n}</span> / 5 answers</span>
            </div>
            <Bar value={Math.min(100, 18 + n * 17)} className="!h-1.5" />
          </div>

          <AnimatePresence mode="wait">
            <Card key={lastTutor || 'wait'} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <div className="flex items-center gap-2 mb-2">
                <MiniOrb size={24} image={kai.image}>K</MiniOrb>
                <span className="font-display font-bold text-[14px] text-ink">Kai</span>
              </div>
              {lastTutor ? <p className="text-[17px] leading-snug text-ink">{lastTutor}</p> : <div className="flex flex-col gap-2"><Skeleton className="h-4 w-4/5" /><Skeleton className="h-4 w-3/5" /></div>}
            </Card>
          </AnimatePresence>

          <div className="min-h-[68px] mt-3 px-1 flex flex-col justify-center">
            {c.phase === 'listening' && !c.trouble ? <div className="w-full"><Wave /></div>
              : lastUser ? (
                <motion.div key={lastUser} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                  <div className="text-[12px] text-dim mb-0.5">You said</div>
                  <p className="text-[15px] leading-snug text-muted">{lastUser}</p>
                </motion.div>
              ) : null}
          </div>

          {tapMode && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-3">
              <div className="text-[13px] font-semibold text-muted mb-2">{c.micOk ? 'Hard to hear you — tap a reply' : 'Tap a reply'}</div>
              {replies.length ? <div className="flex flex-wrap gap-2">{replies.map((s) => <Chip key={s} onClick={() => void c.say(s)} className="!h-auto py-2 text-left">{s}</Chip>)}</div>
                : <p className="text-[13px] text-muted">{c.phase === 'thinking' ? 'Replies are on the way…' : 'No replies ready — tap Skip to continue.'}</p>}
            </motion.div>
          )}

          <div className="flex flex-wrap gap-2 mt-4">
            <Chip icon={<Turtle size={16} />} onClick={() => void c.replay()}>Slower</Chip>
            <Chip icon={<Languages size={16} />} onClick={() => void openExplain()}>Explain in {explainName}</Chip>
            {c.trouble && <Chip icon={<RotateCcw size={16} />} onClick={() => void c.retry()} className="!text-cyan !border-cyan/60">Try again</Chip>}
            <Chip icon={<SkipForward size={16} />} onClick={skip}>Skip</Chip>
          </div>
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

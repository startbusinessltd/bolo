// FEAT-031: an IELTS-style speaking mock (/track/ielts/mock). Three parts with the normal voice loop (src/lib/voice.ts),
// a cue card with one minute to think before Part 2, then the server marks the four criteria and works out the band
// (server/growth/tracks.js). A failed or too-short mock gets no band: never a guessed number.
import { AnimatePresence, motion } from 'framer-motion';
import { GraduationCap, Mic, RotateCcw, ShieldCheck, Timer } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Orb } from '@/components/Orb';
import { Aurora, Bar, Button, Chip, Screen, Skeleton, Wave, item, stagger } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { companionById } from '@/lib/data';
import { useStore, type Turn } from '@/lib/store';
import { stopSpeaking, useConversation } from '@/lib/voice';
import { growthApi, useGrowth, type Band } from '@/lib/growth/api';
import { MOCK_TOPIC } from '@/lib/growth/tracks';
import { useGT, type GrowthKey } from '@/lib/growth/text';

type Stage = 'intro' | 'p1' | 'prep' | 'p2' | 'p3' | 'scoring' | 'result' | 'short' | 'failed' | 'off';
const PART_ANSWERS = { p1: 4, p2: 2, p3: 4 } as const;
const PREP_SECONDS = 60;

const CUE_CARDS = [
  { topic: 'Describe a teacher who helped you a lot.', points: ['who this teacher was', 'what subject they taught', 'how they helped you', 'and explain why you remember them'] },
  { topic: 'Describe a festival you enjoy in your town.', points: ['what the festival is', 'when it happens', 'what people do', 'and explain why you enjoy it'] },
  { topic: 'Describe a skill you learned that is useful in your life.', points: ['what the skill is', 'when you learned it', 'how you learned it', 'and explain why it is useful'] },
  { topic: 'Describe a journey you remember well.', points: ['where you went', 'who you went with', 'what happened on the way', 'and explain why you remember it'] },
];
const BRIEF = {
  p1: 'You are a calm, neutral IELTS Speaking examiner running PART 1 of a practice test. Ask ONE short everyday question at a time about the candidate (home, work or study, hobbies, food, weekends). Do not correct, teach or praise. Keep each turn under 20 words.',
  p2: (card: string) => `You are an IELTS Speaking examiner in PART 2 of a practice test. The candidate is talking about this cue card: "${card}". Let them speak. When they stop, ask at most ONE short rounding-off question, then say "Thank you." Do not correct or teach. Keep each turn under 15 words.`,
  p3: (card: string) => `You are an IELTS Speaking examiner in PART 3 of a practice test. Ask ONE deeper discussion question at a time linked to the Part 2 topic "${card}" (society, comparisons, the future, opinions with reasons). Do not correct or teach. Keep each turn under 25 words.`,
};
const OPENER = {
  p1: 'Good morning. This is a practice IELTS speaking test in three parts. Part one. Let\'s talk about where you live. Do you live in a house or a flat?',
  p2: 'Now, part two. Please talk about the topic on your card. You can speak for up to two minutes. Start when you are ready.',
  p3: 'Thank you. Now, part three. I\'d like to ask you some more general questions about this topic. Why do you think this is important to people?',
};
const TAP: Record<'p1' | 'p2' | 'p3', string[]> = {
  p1: ['I live in a flat in Pune with my parents and my younger sister.', 'I am studying commerce at a college near my home, and I enjoy it.', 'On weekends I usually play cricket with my friends and watch a film.'],
  p2: ['I would like to talk about my maths teacher, Mrs Rao, who taught me in class ten. She explained every problem slowly and stayed after school to help us.', 'She changed the way I think about difficult things, because she showed me that practice matters more than talent.'],
  p3: ['I think it matters because good teachers shape how young people see the world, and that affects society.', 'In my opinion schools in cities have more resources, however teachers in villages are often more dedicated.', 'In the future I believe online learning will grow, but people will still need real teachers for motivation.'],
};

/** A fresh mock each time ("Try another mock" remounts it with a new card). */
export default function IeltsMock() {
  const [n, setN] = useState(0);
  return <MockRun key={n} onAgain={() => setN((x) => x + 1)} />;
}

function MockRun({ onAgain }: { onAgain: () => void }) {
  const g = useGT();
  const navigate = useNavigate();
  const tracksOn = useGrowth((s) => s.tracks);
  const examiner = useMemo(() => companionById('ada'), []);
  const card = useMemo(() => CUE_CARDS[Math.floor(Math.random() * CUE_CARDS.length)], []);
  const [stage, setStage] = useState<Stage>('intro');
  const part = stage === 'p1' || stage === 'p2' || stage === 'p3' ? stage : null;
  const c = useConversation({
    companion: examiner, mode: 'scenario',
    context: part === 'p2' || stage === 'prep' ? BRIEF.p2(card.topic) : part === 'p3' ? BRIEF.p3(card.topic) : BRIEF.p1,
    opener: part === 'p2' || stage === 'prep' ? OPENER.p2 : part === 'p3' ? OPENER.p3 : OPENER.p1,
  });
  const [partStart, setPartStart] = useState(0);            // learner answers before the current part
  const [prepLeft, setPrepLeft] = useState(PREP_SECONDS);
  const [band, setBand] = useState<Band | null>(null);
  const all = useRef<Turn[]>([]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopSpeaking(); }; }, []);
  useEffect(() => { void useGrowth.getState().load(); }, []);

  const userTurns = c.turns.filter((t) => t.role === 'user').length;
  const inPart = Math.max(0, userTurns - partStart);
  const last = c.turns[c.turns.length - 1];
  const lastTutor = [...c.turns].reverse().find((t) => t.role === 'assistant')?.content ?? '';

  const startedAt = useRef(0);                               // the clock from Part 1: tap mode has no voice timer
  const begin = (p: 'p1' | 'p2' | 'p3') => { if (!startedAt.current) startedAt.current = Date.now(); setPartStart(c.turns.filter((t) => t.role === 'user').length); setStage(p); };
  // start the voice loop once the part's brief and opener are in place (after the render that set the stage)
  useEffect(() => { if (part) void c.start(); }, [part]);   // eslint-disable-line react-hooks/exhaustive-deps

  const nextPart = () => {
    if (!part) return;
    all.current = c.stop(); stopSpeaking();
    if (part === 'p1') { setPrepLeft(PREP_SECONDS); setStage('prep'); }
    else if (part === 'p2') begin('p3');
    else void finish();
  };
  // a part ends by itself after its answers (right after the learner's answer, so nobody is cut off)
  useEffect(() => { if (part && last?.role === 'user' && inPart >= PART_ANSWERS[part]) nextPart(); }, [part, inPart, last]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (stage !== 'prep') return;
    if (prepLeft <= 0) { begin('p2'); return; }
    const t = window.setTimeout(() => setPrepLeft((s) => s - 1), 1000);
    return () => window.clearTimeout(t);
  }, [stage, prepLeft]);   // eslint-disable-line react-hooks/exhaustive-deps

  const finish = async () => {
    const turns = c.stop(); all.current = turns; stopSpeaking();
    setStage('scoring');
    const seconds = Math.max(c.seconds, startedAt.current ? Math.round((Date.now() - startedAt.current) / 1000) : 0);
    if (seconds >= 30) useStore.getState().addSession({ id: `ielts-${Date.now()}`, date: Date.now(), seconds, companionId: examiner.id, topic: MOCK_TOPIC, kind: 'scenario', transcript: turns.slice(-200), xp: Math.round((seconds / 60) * 5) + 10 });
    try {
      const r = await growthApi.band(turns);
      if (!alive.current) return;
      if ('degraded' in r) setStage('failed'); else { setBand(r); setStage('result'); }
    } catch (e) {
      if (!alive.current) return;
      setStage(e instanceof ApiError && e.code === 'TOO_SHORT' ? 'short' : e instanceof ApiError && e.status === 404 ? 'off' : 'failed');
    }
  };

  const tapMode = !!part && (!c.micOk || c.misses >= 2);
  const replies = part ? (c.suggestions.length && part !== 'p2' ? c.suggestions : TAP[part]) : [];
  const phaseKey: Record<string, GrowthKey> = { speaking: 'mock.speaking', listening: 'mock.listening', thinking: 'mock.thinking', paused: 'mock.paused', idle: 'mock.tapReply' };
  const partNo = part === 'p1' ? 1 : part === 'p2' || stage === 'prep' ? 2 : 3;

  const footer = stage === 'intro' ? <Button icon={<Mic size={20} />} onClick={() => begin('p1')} data-act="begin">{g('mock.begin')}</Button>
    : stage === 'prep' ? <Button icon={<Mic size={20} />} onClick={() => begin('p2')} data-act="speak">{g('mock.speakNow')}</Button>
      : part ? (
        <div className="flex gap-2.5">
          {c.trouble && <Button variant="ghost" className="flex-1 !px-3" icon={<RotateCcw size={18} />} onClick={() => void c.retry()}>{g('mock.retry')}</Button>}
          <Button className="flex-1 !px-3" disabled={inPart < 1} onClick={nextPart} data-act="next-part">{part === 'p3' ? g('mock.finish') : g('mock.nextPart')}</Button>
        </div>
      )
        : stage === 'result' || stage === 'short' || stage === 'failed' || stage === 'off' ? (
          <div className="flex gap-2.5">
            <Button variant="ghost" className="flex-1 !px-3" onClick={() => navigate('/track/ielts', { replace: true })}>{g('mock.backTrack')}</Button>
            {stage !== 'off' && <Button className="flex-1 !px-3" icon={<RotateCcw size={18} />} onClick={onAgain} data-act="again">{g('mock.again')}</Button>}
          </div>
        ) : undefined;

  return (
    <Screen back title={g('mock.title')} footer={footer}>
      <Aurora />
      {stage === 'intro' ? (
        <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6 flex flex-col gap-4">
          <motion.div variants={item} className="flex flex-col items-center gap-3 pt-2 text-center">
            <Orb size={110} image={examiner.image} state="idle">A</Orb>
            <p className="text-[15px] text-ink max-w-[320px]">{g('mock.intro')}</p>
          </motion.div>
          <motion.div variants={item} className="glass rounded-[24px] p-4 flex flex-col gap-3">
            {(['mock.p1', 'mock.p2', 'mock.p3'] as const).map((k, i) => (
              <div key={k} className="flex items-center gap-3"><span className="shrink-0 w-9 h-9 rounded-[12px] grid place-items-center bg-cyan/10 text-cyan font-display font-extrabold">{i + 1}</span><span className="text-[14px] text-ink">{g(k)}</span></div>
            ))}
          </motion.div>
          {!tracksOn && useGrowth.getState().known && <p className="text-[13px] text-amber">{g('mock.off')}</p>}
          <p className="text-[12px] text-muted">{g('mock.honest')}</p>
        </motion.div>
      ) : stage === 'prep' ? (
        <div className="pb-6 flex flex-col gap-4" data-stage="prep">
          <p className="font-display text-[12px] font-extrabold tracking-[0.1em] text-amber">{g('mock.part', { n: 2 })}</p>
          <div className="glass rounded-[24px] p-5 flex flex-col gap-3">
            <p className="font-display font-extrabold text-[20px] text-ink leading-snug" data-cue>{card.topic}</p>
            <p className="text-[14px] font-bold text-muted">{g('mock.cue')}</p>
            <ul className="list-disc pl-5 flex flex-col gap-1 text-[15px] text-ink">{card.points.map((p) => <li key={p}>{p}</li>)}</ul>
          </div>
          <div className="flex items-center gap-3"><Timer size={20} className="text-amber" aria-hidden /><span className="text-[15px] font-bold text-ink tabular-nums" aria-live="polite">{g('mock.prepLeft', { s: prepLeft })}</span></div>
          <Bar value={((PREP_SECONDS - prepLeft) / PREP_SECONDS) * 100} color="rgb(var(--amber))" />
          <p className="text-[14px] text-muted">{g('mock.prep')}</p>
        </div>
      ) : part ? (
        <div className="pb-6 flex flex-col gap-4" data-stage={part}>
          <div className="flex items-center justify-between">
            <span className="font-display text-[12px] font-extrabold tracking-[0.1em] text-amber">{g('mock.part', { n: partNo })}</span>
            <span className="text-[13px] text-muted" aria-live="polite">{c.trouble ? <span className="text-amber font-semibold">{g('mock.trouble')}</span> : g(phaseKey[c.phase] ?? 'mock.tapReply')}</span>
          </div>
          {part === 'p2' && <div className="glass rounded-[18px] px-4 py-3"><p className="text-[14px] font-bold text-ink">{card.topic}</p><p className="text-[13px] text-muted">{card.points.join(' · ')}</p></div>}
          <div className="flex justify-center"><Orb size={96} image={examiner.image} state={c.phase === 'speaking' ? 'speaking' : c.phase === 'listening' ? 'listening' : c.phase === 'thinking' ? 'thinking' : 'idle'}>A</Orb></div>
          <AnimatePresence mode="wait">
            <motion.div key={lastTutor || 'wait'} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="self-start max-w-[90%] glass rounded-[20px] rounded-bl-md px-4 py-3">
              {lastTutor ? <p className="text-[16px] leading-snug font-semibold text-ink" data-examiner>{lastTutor}</p> : <div className="flex flex-col gap-2 w-[220px]"><Skeleton className="h-4 w-4/5" /><Skeleton className="h-4 w-3/5" /></div>}
            </motion.div>
          </AnimatePresence>
          {c.phase === 'listening' && !c.trouble && <div className="self-end grad-btn rounded-[20px] rounded-br-md px-4 py-3"><span className="sr-only">{g('mock.listening')}</span><Wave bars={18} height={22} color="#fff" /></div>}
          <div className="glass rounded-[18px] flex items-center gap-3 px-3.5 py-3">
            <span className="text-[13px] font-display font-extrabold text-muted">{g('mock.answers')}</span>
            <div className="flex-1 flex gap-1" role="img" aria-label={`${Math.min(inPart, PART_ANSWERS[part])} / ${PART_ANSWERS[part]}`}>
              {Array.from({ length: PART_ANSWERS[part] }, (_, i) => <span key={i} className={`flex-1 h-2 rounded-full ${i < inPart ? 'bg-mint' : 'bg-ink/10'}`} />)}
            </div>
          </div>
          {tapMode && (
            <div>
              <div className="text-[13px] font-semibold text-muted mb-2">{g('mock.tapReply')}</div>
              <div className="flex flex-wrap gap-2">{replies.map((s) => <Chip key={s} onClick={() => void c.say(s)} className="!h-auto py-2 text-left">{s}</Chip>)}</div>
            </div>
          )}
        </div>
      ) : stage === 'scoring' ? (
        <div className="h-full flex flex-col items-center justify-center text-center pb-16" role="status">
          <Orb size={110} image={examiner.image} state="thinking">A</Orb>
          <p className="font-display font-extrabold text-[20px] text-ink mt-3">{g('mock.scoring')}</p>
        </div>
      ) : stage === 'result' && band ? (
        <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6 flex flex-col gap-4" data-stage="result">
          <motion.section variants={item} className="grad-btn rounded-xl3 p-5 flex items-center gap-4 shadow-glow">
            <div className="btn-mango shrink-0 w-[96px] h-[96px] rounded-[28px] flex flex-col items-center justify-center">
              <span className="font-display font-extrabold text-[40px] leading-none" data-band>{band.band.toFixed(1)}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="font-display font-extrabold text-[18px]">{g('mock.band')}</span>
              <span className="text-[13px] text-white/85">{g('mock.range', { low: band.low.toFixed(1), high: band.high.toFixed(1) })}</span>
            </div>
          </motion.section>
          <motion.div variants={item} className="glass rounded-[24px] p-4 flex flex-col gap-3">
            {([['fluency', 'mock.fluency'], ['lexical', 'mock.lexical'], ['grammar', 'mock.grammar'], ['pronunciation', 'mock.pron']] as const).map(([k, label]) => (
              <div key={k} className="flex items-center gap-3">
                <span className="w-28 shrink-0 text-[14px] font-bold text-ink">{g(label)}</span>
                <Bar value={(band.criteria[k] / 9) * 100} className="flex-1" />
                <span className="w-9 text-right text-[14px] font-extrabold text-ink tabular-nums">{band.criteria[k].toFixed(1)}</span>
              </div>
            ))}
          </motion.div>
          {band.tips.length > 0 && (
            <motion.div variants={item} className="glass rounded-[24px] p-4">
              <p className="font-display font-extrabold text-[15px] text-ink mb-2">{g('mock.tips')}</p>
              <ul className="flex flex-col gap-1.5 list-disc pl-5 text-[14px] text-ink">{band.tips.map((t) => <li key={t}>{t}</li>)}</ul>
            </motion.div>
          )}
          <motion.div variants={item} className="flex gap-3 items-start"><ShieldCheck size={18} className="text-mint shrink-0 mt-0.5" aria-hidden /><p className="text-[13px] text-muted" data-honest>{g('mock.honest')}</p></motion.div>
        </motion.div>
      ) : (
        <div className="h-full flex flex-col items-center justify-center text-center gap-3 pb-16" role="alert" data-stage={stage}>
          <span className="w-16 h-16 rounded-full grid place-items-center bg-amber/15 text-amber"><GraduationCap size={26} aria-hidden /></span>
          <p className="text-[15px] text-ink max-w-[310px]">{stage === 'short' ? g('mock.tooShort') : stage === 'off' ? g('mock.off') : g('mock.failed')}</p>
        </div>
      )}
    </Screen>
  );
}

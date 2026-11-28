// Player view of the interactive voice drama (one episode).
import { AnimatePresence, motion } from 'framer-motion';
import { MicOff, RotateCcw, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, Card, Chip, PhotoCard, Pill, Screen, Skeleton, Wave, spring } from '@/components/ui';
import { Orb } from '@/components/Orb';
import { STORY, companionById } from '@/lib/data';
import { useStore } from '@/lib/store';
import { micLevel, outLevel, useConversation } from '@/lib/voice';
import { Caption, NumDot } from './ExploreParts';

const MAX_TURNS = 6;
const FIRST_CHOICES = ['Excuse me, can you help me?', 'Who are you?', 'I am fine, thank you.'];
const STATUS = { idle: 'Tap the orb to begin', speaking: 'Tap the orb to skip ahead', listening: 'Your move. Speak or pick a choice', thinking: 'The story continues…', paused: 'Paused' } as const;

export default function StoryPlayer({ index, onExit }: { index: number; onExit: () => void }) {
  const navigate = useNavigate();
  const episode = STORY.episodes[index];
  const learnLang = useStore((s) => s.learnLang);
  const narrator = companionById('lumi');
  const c = useConversation({
    companion: narrator, mode: 'story',
    context: `You are the narrator and all characters of an interactive audio drama "${STORY.title}". Episode: ${episode.title}. Scene opening: ${episode.opening}. Narrate briefly in present tense (2 sentences max), then a character speaks to the learner and you ask what they do. After 6 learner turns, end the episode with a one-line cliffhanger. The "suggestions" must be 2-3 distinct story choices the learner could say.`,
    opener: episode.opening + ' What do you say?',
  });
  const { start, stop } = c;

  // The "Play episode" tap already unlocked audio and the mic, so the scene can open by itself.
  useEffect(() => { const t = window.setTimeout(() => void start(), 450); return () => clearTimeout(t); }, [start]);

  const userTurns = c.turns.filter((t) => t.role === 'user').length;
  const last = c.turns[c.turns.length - 1];
  const narration = [...c.turns].reverse().find((t) => t.role === 'assistant')?.content ?? '';
  const lastUser = last?.role === 'user' ? last.content : '';
  const ended = useRef(false);
  const seconds = useRef(0); seconds.current = c.seconds;

  const finish = useCallback(() => {
    if (ended.current) return; ended.current = true;
    const turns = stop();
    // nothing was said, or the story never answered: no session to recap
    if (!turns.some((t, i) => t.role === 'assistant' && turns.slice(0, i).some((u) => u.role === 'user'))) { onExit(); return; }
    const st = useStore.getState();
    const id = String(Date.now()); const secs = Math.max(1, seconds.current);
    st.addSession({ id, date: Date.now(), seconds: secs, companionId: narrator.id, topic: episode.title, kind: 'story', transcript: turns, xp: secs >= 30 ? Math.round((secs / 60) * 5) + 10 : 0 });
    if (index === st.storyProgress) st.set({ storyProgress: Math.min(5, st.storyProgress + 1) });
    navigate('/recap/' + id, { replace: true });
  }, [stop, onExit, narrator.id, episode.title, index, navigate]);

  // After the sixth learner turn, let the cliffhanger play out, then wrap up.
  const cliffhangerDone = userTurns >= MAX_TURNS && last?.role === 'assistant' && (c.phase === 'listening' || c.phase === 'idle');
  useEffect(() => { if (cliffhangerDone) finish(); }, [cliffhangerDone, finish]);

  const closing = userTurns >= MAX_TURNS;
  const choices = closing ? [] : c.suggestions.length ? c.suggestions.slice(0, 3) : (c.phase === 'listening' || (c.phase === 'idle' && c.turns.length > 0)) && userTurns === 0 && (learnLang === 'en' || !c.micOk) ? FIRST_CHOICES : [];
  const orbTap = () => { if (c.trouble) void c.retry(); else if (c.phase === 'idle' && !c.turns.length) void start(); else c.interrupt(); };

  return (
    <Screen back={() => { stop(); onExit(); }} title={STORY.title} right={<Chip className="!min-h-[40px] !px-3.5 mr-1" onClick={finish}>End episode</Chip>}>
      <div className="pb-8 space-y-3">
        <PhotoCard image={episode.image} side="cover" minH={150}>
          <div><Pill tone="solid">Season {episode.season} · Episode {episode.number}</Pill></div>
          <h1 className="font-display font-extrabold text-[28px] leading-[1.1] tracking-tight mt-2.5">{episode.title}</h1>
        </PhotoCard>

        <Card className="!p-3.5">
          <Caption>Previously</Caption>
          <p className="text-[14px] text-ink/85 mt-1 leading-snug">{episode.previously}</p>
        </Card>

        <div className="flex items-center gap-3 py-1">
          <Bar value={(Math.min(MAX_TURNS, userTurns) / MAX_TURNS) * 100} className="flex-1 !h-2.5" />
          <span className="font-display font-bold text-[14px] tabular-nums shrink-0">{Math.min(MAX_TURNS, userTurns)}<span className="text-muted font-medium"> / {MAX_TURNS}</span></span>
        </div>

        <div className="min-h-[92px]">
          <AnimatePresence mode="wait">
            {narration ? (
              <motion.div key={narration} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="glass rounded-xl3 p-4 text-[16px] leading-relaxed">
                {narration}
              </motion.div>
            ) : (
              <motion.div key="load" exit={{ opacity: 0 }} className="glass rounded-xl3 p-4 space-y-2"><Skeleton className="h-5 w-full" /><Skeleton className="h-5 w-4/5" /><Skeleton className="h-5 w-2/3" /></motion.div>
            )}
          </AnimatePresence>
          {lastUser && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-[13px] text-cyan mt-2 text-right">You: {lastUser}</motion.p>}
        </div>

        <div className="flex flex-col items-center">
          <Orb size={84} image={narrator.image} state={c.phase} onClick={orbTap} label={STATUS[c.phase]} className="-my-4">{narrator.name[0]}</Orb>
          <Wave level={c.phase === 'listening' ? micLevel : outLevel} bars={26} height={30} color={c.phase === 'listening' ? 'rgb(var(--mint))' : undefined} />
          <p className="text-[13px] text-muted mt-2 text-center" aria-live="polite">{c.trouble ? 'Paused' : closing ? 'The episode is ending…' : c.misses > 1 && c.phase === 'listening' ? 'Did not catch that. Say it again or pick a choice' : STATUS[c.phase]}</p>
          {!c.micOk && <p className="text-[13px] text-amber mt-1 flex items-center gap-1.5"><MicOff size={14} />Mic is off. Tap a choice to play.</p>}
          {c.trouble && (
            <div className="mt-2 flex flex-col items-center gap-2" role="alert">
              <p className="text-[13px] text-amber flex items-center gap-1.5 text-center"><WifiOff size={14} className="shrink-0" />{c.trouble === 'offline' ? 'Your phone is offline. The story is waiting.' : c.trouble === 'unreachable' ? 'Cannot reach Bolo. The story is waiting.' : 'The story is not available right now.'}</p>
              <Chip icon={<RotateCcw size={15} />} onClick={() => void c.retry()}>Try again</Chip>
            </div>
          )}
        </div>

        <div className="space-y-2.5">
          <AnimatePresence initial={false}>
            {choices.map((s, i) => (
              <motion.button key={s} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0, transition: { delay: i * 0.07 } }} exit={{ opacity: 0, scale: 0.96 }} whileTap={{ scale: 0.97 }} transition={spring} onClick={() => void c.say(s)}
                className="w-full min-h-[60px] rounded-xl2 border border-ink/15 px-4 py-3 flex items-center gap-3 text-left text-[15px] font-medium leading-snug">
                <NumDot n={i + 1} />
                <span className="flex-1">{s}</span>
              </motion.button>
            ))}
          </AnimatePresence>
        </div>
      </div>
    </Screen>
  );
}

// Player view of the interactive voice drama (one episode).
import { AnimatePresence, motion } from 'framer-motion';
import { MicOff, RotateCcw, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Chip, Screen, Skeleton, Wave, spring } from '@/components/ui';
import { MiniOrb, Orb } from '@/components/Orb';
import { STORY, companionById } from '@/lib/data';
import { useTd } from '@/lib/dataText';
import { useStore } from '@/lib/store';
import { useT, type Key } from '@/lib/i18n';
import { micLevel, outLevel, useConversation } from '@/lib/voice';
import { HeroPhoto } from './ExploreParts';

const MAX_TURNS = 6;
const FIRST_CHOICES = ['Excuse me, can you help me?', 'Who are you?', 'I am fine, thank you.'];
const STATUS: Record<'idle' | 'speaking' | 'listening' | 'thinking' | 'paused', Key> = { idle: 'storyplayer.st.idle', speaking: 'storyplayer.st.speaking', listening: 'storyplayer.st.listening', thinking: 'storyplayer.st.thinking', paused: 'storyplayer.paused' };

export default function StoryPlayer({ index, onExit }: { index: number; onExit: () => void }) {
  const navigate = useNavigate();
  const t = useT();
  const td = useTd();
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

  const exit = () => { stop(); onExit(); };
  const progress = Math.min(MAX_TURNS, userTurns);

  return (
    <Screen pad={false}>
      <div className="pb-8">
        <div className="relative">
        <HeroPhoto image={episode.image} alt="" height={280} onBack={exit}
          right={<motion.button type="button" whileTap={{ scale: 0.95 }} transition={spring} onClick={finish} className="h-11 px-4 rounded-full bg-black/40 text-white text-[13px] font-semibold backdrop-blur-sm">{t('storyplayer.end')}</motion.button>}>
          <div className="inline-flex items-center h-6 px-2.5 rounded-full bg-amber text-black/85 text-[11px] font-extrabold tracking-[0.08em] uppercase">{t('storyplayer.seasonEp', { s: episode.season, n: episode.number })}</div>
          <h1 className="font-display font-extrabold text-[30px] leading-[1.05] tracking-tight mt-1">{td(episode.title)}</h1>
          <p className="text-[13px] text-ink/70 mt-1 leading-snug line-clamp-2"><span className="font-semibold">{t('storyplayer.previously')} </span>{td(episode.previously)}</p>
        </HeroPhoto>
        <span aria-hidden className="absolute inset-x-0 -bottom-px h-[3px] bg-bg pointer-events-none" />
        </div>

        <div className="px-5 mt-3 space-y-4">
          <div className="min-h-[120px]">
            <AnimatePresence mode="wait">
              {narration ? (
                <motion.div key={narration} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="rounded-[24px] bg-cyan/5 border border-cyan/25 p-4">
                  <div className="flex items-center gap-2.5 mb-2.5">
                    <MiniOrb size={34} image={narrator.image}>{narrator.name[0]}</MiniOrb>
                    <span className="eyebrow !text-cyan !font-bold">{narrator.name} · {t('storyplayer.narrator')}</span>
                  </div>
                  <p className="text-[17px] font-semibold leading-relaxed">{narration}</p>
                </motion.div>
              ) : (
                <motion.div key="load" exit={{ opacity: 0 }} className="rounded-[24px] bg-cyan/5 border border-cyan/25 p-4 space-y-2"><Skeleton className="h-5 w-full" /><Skeleton className="h-5 w-4/5" /><Skeleton className="h-5 w-2/3" /></motion.div>
              )}
            </AnimatePresence>
            {lastUser && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-[13px] text-cyan font-medium mt-2 text-right">{t('storyplayer.you', { text: lastUser })}</motion.p>}
          </div>

          <div className="flex flex-col items-center">
            <Orb size={76} image={narrator.image} state={c.phase} onClick={orbTap} label={t(STATUS[c.phase])} className="-my-4">{narrator.name[0]}</Orb>
            <Wave level={c.phase === 'listening' ? micLevel : outLevel} bars={26} height={30} color={c.phase === 'listening' ? 'rgb(var(--mint))' : undefined} />
            <p className="text-[13px] text-muted mt-2 text-center" aria-live="polite">{c.trouble ? t('storyplayer.paused') : closing ? t('storyplayer.ending') : c.misses > 1 && c.phase === 'listening' ? t('storyplayer.didNotCatch') : t(STATUS[c.phase])}</p>
            {!c.micOk && <p className="text-[13px] text-amber mt-1 flex items-center gap-1.5"><MicOff size={14} />{t('storyplayer.micOff')}</p>}
            {c.trouble && (
              <div className="mt-2 flex flex-col items-center gap-2" role="alert">
                <p className="text-[13px] text-amber flex items-center gap-1.5 text-center"><WifiOff size={14} className="shrink-0" />{c.trouble === 'offline' ? t('storyplayer.offline') : c.trouble === 'unreachable' ? t('storyplayer.unreachable') : t('storyplayer.unavailable')}</p>
                <Chip icon={<RotateCcw size={15} />} onClick={() => void c.retry()}>{t('storyplayer.retry')}</Chip>
              </div>
            )}
          </div>

          {choices.length > 0 && <h2 className="font-display font-extrabold text-[20px] text-center">{t('storyplayer.whatDo')}</h2>}
          <div className="space-y-2.5">
            <AnimatePresence initial={false}>
              {choices.map((s, i) => (
                <motion.button key={s} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0, transition: { delay: i * 0.07 } }} exit={{ opacity: 0, scale: 0.96 }} whileTap={{ scale: 0.97 }} transition={spring} onClick={() => void c.say(s)}
                  className="w-full min-h-[64px] glass rounded-[22px] px-3 py-3 flex items-center gap-3.5 text-left text-[15px] font-semibold leading-snug">
                  <span className="w-10 h-10 rounded-[12px] grid place-items-center bg-cyan/10 text-cyan font-display font-extrabold text-[16px] shrink-0">{String.fromCharCode(65 + i)}</span>
                  <span className="flex-1">“{s}”</span>
                </motion.button>
              ))}
            </AnimatePresence>
            {choices.length > 0 && c.micOk && <p className="text-[13px] text-muted text-center pt-1">{t('storyplayer.sayOrTap')}</p>}
          </div>

          <div className="pt-3">
            <div className="flex items-baseline justify-between mb-2">
              <span className="text-[14px] font-semibold text-ink/80">{t('storyplayer.seasonEp', { s: episode.season, n: episode.number })} <span className="text-muted font-medium">· {t('storyplayer.turns')}</span></span>
              <span className="font-display font-bold text-[14px] tabular-nums">{progress}<span className="text-muted font-medium"> / {MAX_TURNS}</span></span>
            </div>
            <div className="h-2.5 rounded-full bg-ink/10 overflow-hidden" role="img" aria-label={t('storyplayer.turnsOf', { n: progress, total: MAX_TURNS })}>
              <div className="h-full rounded-full bg-amber transition-[width] duration-500" style={{ width: `${(progress / MAX_TURNS) * 100}%` }} />
            </div>
          </div>
        </div>
      </div>
    </Screen>
  );
}

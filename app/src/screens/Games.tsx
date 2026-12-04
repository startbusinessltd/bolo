// /games — the Games tab: level and streak, the daily challenge, every quiz, speaking challenge, voice game and duel.
import { motion } from 'framer-motion';
import { ArrowRight, Check, ChevronRight, CloudOff, Flame, Gamepad2, Medal as MedalGlyph, Trophy, Zap } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Bar, PhotoCard, Pill, Screen, Skeleton, Title, item, stagger } from '@/components/ui';
import { GAMES, HERO, QUIZ_GAMES, type QuizGame } from '@/lib/data';
import { useOldServer } from '@/components/Safety';
import { api, whyFailed, type FailKind } from '@/lib/api';
import { flushOwed, onOwedSettled, owedEvents } from '@/lib/owed';
import { useT } from '@/lib/i18n';
import { haptic, levelFromXp, soundProgress, useStore } from '@/lib/store';
import { SectionTitle, iconFor } from './parts/ExploreParts';
import { SKILL_LABEL, dailyDoneToday, quizIcon } from './parts/QuizKit';

/** Where a game card leads, decided by its engine. */
function routeFor(g: QuizGame): string {
  switch (g.engine) {
    case 'live': return '/live?mode=chat';   // an open talk with the tutor: no goal or score is promised, and the talk screen has none
    case 'scenario': return `/scenario/${g.ref ?? 'cafe'}`;
    case 'duel': return '/community?mode=challenge';
    case 'arena': return `/game/${g.ref ?? 'wordchain'}`;
    default: return `/quiz/${g.id}`;
  }
}
const QUIZ_ENGINES = ['mcq', 'listen', 'order', 'spell'];
const quizzes = QUIZ_GAMES.filter((g) => QUIZ_ENGINES.includes(g.engine));
const speaking = QUIZ_GAMES.filter((g) => g.id !== 'daily' && !QUIZ_ENGINES.includes(g.engine) && g.engine !== 'duel' && g.engine !== 'arena');
const multiplayer = QUIZ_GAMES.filter((g) => g.engine === 'duel');
const daily = QUIZ_GAMES.find((g) => g.id === 'daily');

type Tone = 'accent' | 'mango' | 'mint' | 'coral';
const TONE: Record<Tone, string> = {
  accent: 'bg-cyan/15 text-cyan',
  mango: 'bg-amber/15 text-amber',
  mint: 'bg-mint/15 text-mint',
  coral: 'bg-rose/15 text-rose',
};

/** A game card: a tinted icon tile (colour = kind of game), the name, one line, and the skill it trains. */
function Tile({ icon, title, blurb, tag, tone = 'accent', onClick }: { icon: ReactNode; title: string; blurb: string; tag?: string; tone?: Tone; onClick: () => void }) {
  return (
    <motion.button variants={item} whileTap={{ scale: 0.97 }} onClick={() => { haptic(); onClick(); }}
      className="glass rounded-xl3 p-4 text-left flex flex-col items-start min-h-[160px] border-b-4 !border-b-ink/10">
      <span className={`w-12 h-12 rounded-2xl grid place-items-center ${TONE[tone]}`}>{icon}</span>
      <div className="font-display font-bold text-[15px] leading-tight mt-3">{title}</div>
      <p className="text-[13px] text-muted leading-snug mt-1 line-clamp-2 flex-1">{blurb}</p>
      {tag && <span className={`mt-2.5 inline-flex items-center h-7 px-2.5 rounded-full text-[12px] font-bold ${TONE[tone]}`}>{tag}</span>}
    </motion.button>
  );
}

/** A voice game with its photo on top. */
function PhotoTile({ image, icon, title, blurb, onClick }: { image: string; icon: ReactNode; title: string; blurb: string; onClick: () => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <motion.button variants={item} whileTap={{ scale: 0.97 }} onClick={() => { haptic(); onClick(); }}
      className="glass rounded-xl3 overflow-hidden text-left flex flex-col min-h-[196px] border-b-4 !border-b-ink/10">
      <span className="relative block h-[96px] bg-mint/15">
        {!broken && <img src={image} alt="" onError={() => setBroken(true)} className="absolute inset-0 w-full h-full object-cover" draggable={false} />}
        <span className="absolute left-3 -bottom-[18px] w-10 h-10 rounded-xl grid place-items-center btn-mint !shadow-none ring-4 ring-surface">{icon}</span>
      </span>
      <span className="px-4 pt-6 pb-4 flex-1 flex flex-col">
        <span className="font-display font-bold text-[15px] leading-tight">{title}</span>
        <span className="text-[13px] text-muted leading-snug mt-1 line-clamp-2">{blurb}</span>
      </span>
    </motion.button>
  );
}

export default function Games() {
  const navigate = useNavigate();
  const saved = useStore((s) => s.progress);
  const progress = useMemo(() => soundProgress(saved), [saved]);       // never drawn raw: an odd answer cannot blank this tab
  const localXp = useStore((s) => (Number.isFinite(s.xp) ? s.xp : 0));
  const localStreak = useStore((s) => (Number.isFinite(s.streak) ? s.streak : 0));
  const [sync, setSync] = useState<'loading' | 'ok' | 'error'>('loading');
  const [why, setWhy] = useState<FailKind>('unavailable');
  const oldServer = useOldServer();                                    // no synced XP, leaderboard, rewards or duels there
  const [dailyDone] = useState(dailyDoneToday);
  // game results that could not be sent yet (kept on this phone, sent again automatically)
  const waitingResults = () => owedEvents().filter((e) => e.kind === 'quiz' || e.kind === 'game').length;
  const [unsent, setUnsent] = useState(waitingResults);
  useEffect(() => { void flushOwed(); return onOwedSettled(() => setUnsent(waitingResults())); }, []);

  useEffect(() => {
    let on = true;
    api.progress().then(() => { if (on) setSync('ok'); }).catch((e) => { if (on) { setWhy(whyFailed(e)); setSync('error'); } });
    return () => { on = false; };
  }, []);

  // server progress when we have it; otherwise what this phone remembers (never a crash, never a made-up number)
  const local = levelFromXp(localXp);
  const lv = progress ? { level: progress.level, into: progress.into, need: progress.need, streak: progress.streak, xp: progress.xp } : { ...local, streak: localStreak, xp: localXp };
  const medals = progress ? Object.values(progress.medals).reduce((a, b) => a + b, 0) : 0;
  const waiting = sync === 'loading' && !progress;
  const t = useT();
  // a new player has nothing to show yet: one friendly line instead of rows of zeros (never a made-up number)
  const fresh = lv.xp <= 0 && lv.streak <= 0 && lv.level <= 1;
  const stats = [
    lv.xp > 0 && { key: 'xp', tone: 'amber', Icon: Zap, value: lv.xp, label: 'Total XP' },
    lv.streak > 0 && { key: 'streak', tone: 'rose', Icon: Flame, value: lv.streak, label: 'Day streak' },
  ].filter(Boolean) as { key: string; tone: 'amber' | 'rose'; Icon: typeof Zap; value: number; label: string }[];
  const STAT = { amber: ['bg-amber/10', 'bg-amber/20 text-amber'], rose: ['bg-rose/10', 'bg-rose/20 text-rose'] } as const;

  return (
    <Screen nav>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="space-y-3 pb-8">
        <motion.div variants={item} className="pt-2 pb-1"><Title lead="Play a little, learn a lot">Your <em>games</em></Title></motion.div>

        {/* level, XP and streak */}
        <motion.div variants={item} className="glass rounded-xl3 p-4" aria-busy={waiting}>
          {waiting ? (
            <div className="space-y-3"><Skeleton className="h-9 w-1/2" /><Skeleton className="h-2 w-full" /><Skeleton className="h-4 w-1/3" /></div>
          ) : (
            <>
              {fresh ? (
                <div className="flex items-center gap-4" data-testid="games-fresh">
                  <span className="shrink-0 w-[56px] h-[56px] rounded-[18px] bg-cyan/15 text-cyan grid place-items-center" aria-hidden><Gamepad2 size={26} /></span>
                  <div className="flex-1 min-w-0">
                    <p className="font-display font-extrabold text-[16px] leading-snug">{t('games.fresh.title')}</p>
                    <p className="text-[13px] text-muted leading-snug mt-0.5">{t('games.fresh.sub')}</p>
                  </div>
                </div>
              ) : <>
              <div className="flex items-center gap-4">
                <div className="shrink-0 w-[72px] h-[72px] rounded-[22px] grad-btn lip grid place-items-center">
                  <div className="text-center leading-none">
                    <div className="text-[10px] font-bold tracking-wider opacity-80">LEVEL</div>
                    <div className="font-display font-extrabold text-[30px] tabular-nums mt-0.5">{lv.level}</div>
                  </div>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-display font-bold text-[15px]">Next: level {lv.level + 1}</span>
                    <span className="text-[12px] text-muted tabular-nums shrink-0">{lv.into} / {lv.need} XP</span>
                  </div>
                  <Bar value={lv.need ? (lv.into / lv.need) * 100 : 0} className="mt-2 !h-3" />
                </div>
              </div>
              {stats.length > 0 && (
                <div className={`grid ${stats.length > 1 ? 'grid-cols-2' : 'grid-cols-1'} gap-2.5 mt-4`}>
                  {stats.map(({ key, tone, Icon, value, label }) => (
                    <div key={key} className={`rounded-2xl ${STAT[tone][0]} px-3 py-2.5 flex items-center gap-2.5`}>
                      <span className={`w-9 h-9 rounded-xl ${STAT[tone][1]} grid place-items-center shrink-0`}><Icon size={18} fill="currentColor" /></span>
                      <span className="min-w-0"><span className="block font-display font-extrabold text-[17px] leading-none tabular-nums">{value}</span><span className="block text-[12px] text-muted mt-1">{label}</span></span>
                    </div>
                  ))}
                </div>
              )}
              </>}
              {sync === 'error' && <p role="status" className="text-[13px] text-amber mt-2 leading-snug">{why === 'offline' ? 'Your phone is offline.' : why === 'unreachable' ? 'No answer from Bolo just now. Check your internet.' : oldServer ? 'XP sync, the leaderboard and rewards are not available on this server yet. Your internet is fine.' : 'Your XP could not be refreshed from our server just now. Your internet is fine.'} Showing what is saved on this phone.</p>}
              {unsent > 0 && <p role="status" className="text-[13px] text-amber mt-2 leading-snug flex items-start gap-2"><CloudOff size={15} className="shrink-0 mt-0.5" aria-hidden /><span>{unsent} game result{unsent === 1 ? ' is' : 's are'} saved on this phone and {unsent === 1 ? 'is' : 'are'} sent as soon as Bolo can take {unsent === 1 ? 'it' : 'them'}. XP is added then.</span></p>}
            </>
          )}
        </motion.div>

        {/* daily challenge */}
        {daily && (
          <motion.div variants={item}>
            <PhotoCard image={HERO.mic} side="right" minH={164} onClick={() => navigate(routeFor(daily))} className={dailyDone ? '' : 'border-2 !border-amber/60'}>
              <div className="max-w-[58%]">
                {dailyDone ? <Pill tone="mint" icon={<Check size={14} />}>Done today</Pill> : <Pill tone="amber" icon={<Zap size={14} fill="currentColor" />}>Today</Pill>}
                <div className="font-display font-extrabold text-[20px] leading-tight mt-2.5">{daily.title}</div>
                <p className="text-[13px] text-muted leading-snug mt-1">{dailyDone ? 'Nicely done. Play again any time for practice.' : daily.blurb}</p>
                <span className={`mt-3 inline-flex items-center gap-1.5 h-10 px-4 rounded-2xl text-[14px] font-display font-extrabold ${dailyDone ? 'btn-mint' : 'btn-mango'}`}>{dailyDone ? 'Play again' : 'Start'}<ArrowRight size={14} /></span>
              </div>
            </PhotoCard>
          </motion.div>
        )}

        {/* leaderboard + rewards (an older server has neither, so they are not offered there) */}
        {!oldServer && <motion.div variants={item} className="grid grid-cols-2 gap-3">
          <button onClick={() => { haptic(); navigate('/leaderboard'); }} className="glass rounded-xl3 p-4 text-left min-h-[96px] border-b-4 !border-b-ink/10">
            <div className="flex items-center justify-between"><span className="w-11 h-11 rounded-2xl bg-amber/15 text-amber grid place-items-center"><Trophy size={20} /></span><ChevronRight size={18} className="text-dim" /></div>
            <div className="font-display font-bold text-[15px] mt-2.5">Leaderboard</div>
            <div className="text-[13px] text-muted">See where you stand</div>
          </button>
          <button onClick={() => { haptic(); navigate('/rewards'); }} className="glass rounded-xl3 p-4 text-left min-h-[96px] border-b-4 !border-b-ink/10">
            <div className="flex items-center justify-between"><span className="w-11 h-11 rounded-2xl bg-mint/15 text-mint grid place-items-center"><MedalGlyph size={20} /></span><ChevronRight size={18} className="text-dim" /></div>
            <div className="font-display font-bold text-[15px] mt-2.5">Rewards</div>
            <div className="text-[13px] text-muted tabular-nums">{progress && (medals > 0 || progress.badges.length > 0) ? `${medals} medal${medals === 1 ? '' : 's'} · ${progress.badges.length} badge${progress.badges.length === 1 ? '' : 's'}` : 'Medals and badges'}</div>
          </button>
        </motion.div>}

        {/* weekly challenges */}
        {progress && progress.weekly.length > 0 && (
          <motion.div variants={item} className="glass rounded-xl3 p-4">
            <div className="font-display font-bold text-[16px]">This week</div>
            <ul className="mt-3 space-y-3.5">
              {progress.weekly.map((w) => {
                const done = w.goal > 0 && w.done >= w.goal;
                return (
                  <li key={w.id}>
                    <div className="flex items-center justify-between gap-3 text-[14px]">
                      <span className="flex items-center gap-1.5 min-w-0">{done && <Check size={15} className="text-mint shrink-0" />}<span className="truncate">{w.title}</span></span>
                      <span className="text-muted tabular-nums shrink-0">{Math.min(w.done, w.goal)} / {w.goal}</span>
                    </div>
                    <Bar value={w.goal > 0 ? (w.done / w.goal) * 100 : 0} className="mt-1.5 !h-1.5" />
                  </li>
                );
              })}
            </ul>
          </motion.div>
        )}

        <Section title="Quizzes" aside={`${quizzes.length} games`}>
          {quizzes.map((g) => { const I = quizIcon(g.icon); return <Tile key={g.id} icon={<I size={20} strokeWidth={2.2} />} title={g.title} blurb={g.blurb} tag={SKILL_LABEL[g.skill]} tone="accent" onClick={() => navigate(routeFor(g))} />; })}
        </Section>
        <Section title="Speaking challenges" aside="Use your voice">
          {speaking.map((g) => { const I = quizIcon(g.icon); return <Tile key={g.id} icon={<I size={20} strokeWidth={2.2} />} title={g.title} blurb={g.blurb} tag={SKILL_LABEL[g.skill]} tone="mango" onClick={() => navigate(routeFor(g))} />; })}
        </Section>
        <Section title="Voice games" aside="Play with Bolo">
          {GAMES.map((g) => { const I = iconFor(g.icon); return <PhotoTile key={g.id} image={g.image} icon={<I size={18} strokeWidth={2.4} />} title={g.title} blurb={g.blurb} onClick={() => navigate(`/game/${g.id}`)} />; })}
        </Section>

        {multiplayer.length > 0 && !oldServer && (
          <motion.div variants={item} className="pt-3">
            <SectionTitle aside="Real people, live">Multiplayer</SectionTitle>
            {multiplayer.map((g) => {
              const I = quizIcon(g.icon);
              return (
                <button key={g.id} onClick={() => { haptic(); navigate(routeFor(g)); }} className="w-full glass rounded-xl3 p-4 text-left flex items-center gap-3 min-h-[76px] border-b-4 !border-b-ink/10">
                  <span className="w-12 h-12 rounded-2xl bg-rose/15 text-rose grid place-items-center shrink-0"><I size={22} strokeWidth={2.2} /></span>
                  <div className="flex-1 min-w-0"><div className="font-display font-bold text-[15px]">{g.title}</div><div className="text-[13px] text-muted leading-snug">{g.blurb}</div></div>
                  <ChevronRight size={18} className="text-dim shrink-0" />
                </button>
              );
            })}
          </motion.div>
        )}
      </motion.div>
    </Screen>
  );
}

function Section({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <motion.section variants={item} className="pt-3">
      <SectionTitle aside={aside}>{title}</SectionTitle>
      <motion.div variants={stagger} initial="hidden" animate="show" className="grid grid-cols-2 gap-3">{children}</motion.div>
    </motion.section>
  );
}

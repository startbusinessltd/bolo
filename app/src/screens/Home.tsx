import { motion } from 'framer-motion';
import { ArrowLeftRight, BookOpen, CalendarCheck, Check, ChevronRight, Clock, Compass, Flame, Mic, PhoneCall, Route, Zap } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniOrb } from '@/components/Orb';
import { Aurora, Card, CountUp, IconBadge, PhotoCard, Pill, Ring, Screen, Sheet, Skeleton, Swoosh, Title, item, spring, stagger } from '@/components/ui';
import { useOldServer } from '@/components/Safety';
import { api, whyFailed, type FailKind, type Plan } from '@/lib/api';
import { COMPANIONS, SCENARIOS, STORY, companionById } from '@/lib/data';
import { dueVocab, haptic, minutesTodayOf, useStore } from '@/lib/store';
import { PLAN_KIND, isPlan, nextPlanDay } from './parts/TutorParts';

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function Home() {
  const navigate = useNavigate();
  const name = useStore((s) => s.name);
  const streak = useStore((s) => s.streak);
  const dailyGoal = useStore((s) => s.dailyGoal);
  const minutes = useStore((s) => minutesTodayOf(s));
  const companionId = useStore((s) => s.companionId);
  const memory = useStore((s) => s.memory[0]);
  const vocab = useStore((s) => s.vocab);
  const xp = useStore((s) => s.xp);
  const goals = useStore((s) => s.goals);
  const plan = useStore((s) => s.plan);
  const storyProgress = useStore((s) => s.storyProgress);
  const setStore = useStore((s) => s.set);

  const companion = companionById(companionId);
  const [switchOpen, setSwitchOpen] = useState(false);

  // Continue learning: the next unfinished day of the server-side weekly plan (undefined = loading, null = unavailable).
  const [week, setWeek] = useState<Plan | null | undefined>(undefined);
  const [planWhy, setPlanWhy] = useState<FailKind>('unavailable');
  // an older server has no community calls: the tile says so instead of inviting a search that cannot work
  const oldServer = useOldServer();
  useEffect(() => {
    let on = true;
    api.plan().then((p) => { if (on) setWeek(isPlan(p) ? p : null); }).catch((e) => { if (on) { setPlanWhy(whyFailed(e)); setWeek(null); } });
    return () => { on = false; };
  }, []);
  const nextDay = week ? nextPlanDay(week) : null;
  const NextIcon = nextDay ? (PLAN_KIND[nextDay.kind] ?? PLAN_KIND.talk).Icon : Route;

  const due = useMemo(() => dueVocab(vocab), [vocab]);
  const episode = STORY.episodes[Math.min(Math.max(0, storyProgress), STORY.episodes.length - 1)];
  const quick = useMemo(() => {
    const mine = SCENARIOS.filter((s) => goals.includes(s.goal));
    return [...mine, ...SCENARIOS.filter((s) => !mine.includes(s))].slice(0, 5);
  }, [goals]);

  // Long-press on the hero opens the companion switcher; a normal tap on "Start talking" starts the call.
  const pressTimer = useRef(0);
  const longFired = useRef(false);
  const pressStart = () => { longFired.current = false; window.clearTimeout(pressTimer.current); pressTimer.current = window.setTimeout(() => { longFired.current = true; haptic(24); setSwitchOpen(true); }, 520); };
  const pressEnd = () => window.clearTimeout(pressTimer.current);
  const talk = () => { if (longFired.current) { longFired.current = false; return; } haptic(); navigate('/live'); };
  const openSwitch = () => { longFired.current = false; haptic(); setSwitchOpen(true); };

  const goalPct = Math.min(100, (minutes / Math.max(1, dailyGoal)) * 100);
  const mins = Math.round(minutes);

  return (
    <Screen nav>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 min-h-full pt-3 pb-6">
        {/* heading */}
        <motion.div variants={item} className="flex items-start gap-3 mb-2">
          <Title className="flex-1 min-w-0" lead={<span className="block truncate">{greeting()}, {name || 'Friend'}</span>}>Ready to <em>talk</em>?</Title>
          <div role="img" aria-label={`${streak} day streak`} className="pt-0.5">
            <Pill tone="amber" icon={<Flame size={15} />}><span className="tabular-nums">{streak}</span></Pill>
          </div>
        </motion.div>

        {/* hero */}
        <motion.div variants={item} onPointerDown={pressStart} onPointerUp={pressEnd} onPointerLeave={pressEnd} onPointerCancel={pressEnd} onContextMenu={(e) => e.preventDefault()} className="select-none touch-manipulation">
          <PhotoCard image={companion.image} side="right" minH={224}>
            <div className="max-w-[66%]">
              <p className="text-[13px] font-medium text-muted">Talk with {companion.name}</p>
              <p className="mt-1 font-display font-bold text-[20px] leading-snug line-clamp-3">
                {memory ? `Tell me more about: ${memory}` : 'Tell me about your day'}
              </p>
            </div>
            <div className="mt-4 flex items-center gap-2">
              <motion.button whileTap={{ scale: 0.96 }} transition={spring} onClick={talk} aria-label={`Talk to ${companion.name}`}
                className="grad-btn min-h-[44px] px-5 rounded-full inline-flex items-center gap-2 font-display font-bold text-[14px] whitespace-nowrap">
                <Mic size={17} />Start talking
              </motion.button>
              <motion.button whileTap={{ scale: 0.96 }} transition={spring} onClick={openSwitch} aria-label="Switch companion"
                className="min-h-[44px] px-4 rounded-full inline-flex items-center gap-1.5 border border-ink/25 bg-surface text-ink font-semibold text-[13px] whitespace-nowrap">
                <ArrowLeftRight size={15} />Switch
              </motion.button>
            </div>
          </PhotoCard>
        </motion.div>

        {/* continue learning: next day of the weekly plan */}
        <motion.div variants={item}>
          {week === undefined ? (
            <Skeleton className="h-[76px] w-full !rounded-[28px]" />
          ) : (
            <Card onClick={() => navigate('/plan')} className="flex items-center gap-3" aria-label="Continue learning: open your plan">
              <IconBadge size={44}><NextIcon size={20} /></IconBadge>
              <div className="flex-1 min-w-0">
                <div className="text-[12px] font-medium text-muted">{nextDay ? `Continue learning · day ${nextDay.day}` : 'Continue learning'}</div>
                <div className="font-display font-bold text-[16px] leading-tight line-clamp-2">{nextDay ? nextDay.title : week ? 'Week complete — build the next one' : 'Your weekly plan'}</div>
                <div className="text-[12px] text-muted truncate">{nextDay ? `${nextDay.minutes} min${week?.focus ? ` · ${week.focus}` : ''}` : week ? 'Every day done. Nice work.' : planWhy === 'offline' ? 'You are offline · open a sample week' : planWhy === 'unreachable' ? 'Could not load · open a sample week' : 'Not available right now · sample week'}</div>
              </div>
              <ChevronRight size={20} className="text-dim shrink-0" />
            </Card>
          )}
        </motion.div>

        {/* today */}
        <motion.div variants={item}>
          <Card>
            <div className="flex items-center justify-between">
              <div className="font-display font-bold text-[16px]">Today</div>
              <button onClick={() => { haptic(); navigate('/progress'); }} className="min-h-[44px] -my-3 pl-3 inline-flex items-center gap-0.5 text-[13px] font-semibold text-cyan">Progress<ChevronRight size={16} /></button>
            </div>
            <div className="mt-3 flex items-center gap-4">
              <div title={`${mins} of ${dailyGoal} minutes today`} className="shrink-0">
                <Ring value={goalPct} size={100} stroke={11}>
                  <div className="text-center leading-none">
                    <div className="font-display font-extrabold text-[26px] tabular-nums">{mins}</div>
                    <div className="mt-1 text-[12px] font-medium text-muted">of {dailyGoal} min</div>
                  </div>
                </Ring>
              </div>
              <div className="flex-1 min-w-0 flex flex-col gap-3.5">
                <Stat icon={<Clock size={14} />} label="Minutes spoken" value={mins} unit={`/ ${dailyGoal}`} />
                <Stat icon={<BookOpen size={14} />} label="Words learned" value={vocab.length} />
                <Stat icon={<Zap size={14} />} label="XP" value={xp} />
              </div>
            </div>
          </Card>
        </motion.div>

        {/* daily challenge + talk to a real person */}
        <motion.div variants={item} className="grid grid-cols-2 gap-3">
          <Tile icon={<CalendarCheck size={18} />} title="Daily challenge" sub="One topic, one minute" onClick={() => navigate('/quiz/daily')} />
          {oldServer
            ? <Tile icon={<PhoneCall size={18} />} title="Anonymous call" sub="Not available right now" />
            : <Tile icon={<PhoneCall size={18} />} title="Anonymous call" sub="Practise with a real person" onClick={() => navigate('/community')} />}
        </motion.div>

        {/* story + practice */}
        <motion.div variants={item} className="grid grid-cols-2 gap-3">
          <PhotoCard image={episode.image} minH={164} onClick={() => navigate('/story')}>
            <div className="text-[12px] font-medium text-muted">Story · S{episode.season} · E{episode.number}</div>
            <div className="mt-0.5 font-display font-bold text-[16px] leading-tight line-clamp-2">{episode.title}</div>
          </PhotoCard>
          <Card onClick={() => navigate('/vocab')} className="relative overflow-hidden min-h-[164px] flex flex-col">
            <Swoosh />
            <div className="relative font-display font-bold text-[16px]">Practice</div>
            <div className="relative mt-auto">
              <div className="font-display font-extrabold text-[48px] leading-none tabular-nums">{due.length}</div>
              <div className="mt-1.5 text-[13px] text-muted leading-snug">{due.length ? `${due.length === 1 ? 'word' : 'words'} due today` : 'Talk to collect words'}</div>
            </div>
          </Card>
        </motion.div>

        {/* quick starts */}
        <motion.div variants={item} className="mt-2">
          <div className="font-display font-bold text-[16px] mb-3">Quick starts</div>
          <div className="-mx-5 px-5 flex gap-3 overflow-x-auto no-scrollbar">
            {quick.map((s) => (
              <PhotoCard key={s.id} image={s.image} minH={150} className="w-[148px] shrink-0" onClick={() => navigate(`/scenario/${s.id}`)}>
                <div className="font-display font-bold text-[15px] leading-tight line-clamp-2">{s.title}</div>
                <div className="mt-1 text-[12px] text-muted">{s.level} · {s.minutes} min</div>
              </PhotoCard>
            ))}
          </div>
        </motion.div>

        {/* explore is no longer a tab: keep it one tap away */}
        <motion.div variants={item}>
          <Card onClick={() => navigate('/explore')} className="flex items-center gap-3">
            <IconBadge tone="soft" size={44}><Compass size={20} /></IconBadge>
            <div className="flex-1 min-w-0">
              <div className="font-display font-bold text-[16px]">Explore</div>
              <div className="text-[13px] text-muted leading-snug">Role-plays, voice games, stories and tutors</div>
            </div>
            <ChevronRight size={20} className="text-dim shrink-0" />
          </Card>
        </motion.div>
      </motion.div>

      <Sheet open={switchOpen} onClose={() => setSwitchOpen(false)} title="Talk with">
        <div className="space-y-2 pb-1">
          {COMPANIONS.map((c) => {
            const on = c.id === companion.id;
            const locked = !!c.pro && plan === 'free';
            return (
              <motion.button key={c.id} whileTap={{ scale: 0.98 }} aria-pressed={on}
                onClick={() => { haptic(); setSwitchOpen(false); if (locked) navigate('/membership'); else setStore({ companionId: c.id }); }}
                className={`w-full min-h-[68px] rounded-[22px] px-3 py-2.5 flex items-center gap-3 text-left bg-surface2 ${on ? 'border border-cyan/60' : 'hairline'}`}>
                <MiniOrb size={46} image={c.image} ring={on}>{c.name[0]}</MiniOrb>
                <div className="flex-1 min-w-0">
                  <div className="font-display font-bold text-[16px]">{c.name}</div>
                  <div className="text-[13px] text-muted truncate">{c.role}</div>
                </div>
                {on ? <Check size={20} className="text-cyan" /> : locked ? <Pill tone="amber">Pro</Pill> : null}
              </motion.button>
            );
          })}
        </div>
      </Sheet>
    </Screen>
  );
}

function Tile({ icon, title, sub, onClick }: { icon: ReactNode; title: string; sub: string; onClick?: () => void }) {
  return (
    <Card onClick={onClick} className={`min-w-0 flex flex-col ${onClick ? '' : 'opacity-60'}`} aria-disabled={onClick ? undefined : true}>
      <IconBadge tone="soft" size={36}>{icon}</IconBadge>
      <div className="mt-3 font-display font-bold text-[15px] leading-tight">{title}</div>
      <div className="mt-1 text-[12px] text-muted leading-snug">{sub}</div>
    </Card>
  );
}

function Stat({ icon, label, value, unit }: { icon: ReactNode; label: string; value: number; unit?: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-7 h-7 rounded-full grid place-items-center bg-cyan/15 text-cyan shrink-0">{icon}</span>
      <span className="flex-1 min-w-0 text-[13px] leading-tight text-muted">{label}</span>
      <span className="font-display font-extrabold text-[22px] leading-none tabular-nums whitespace-nowrap">
        <CountUp to={value} duration={0.8} />{unit && <span className="ml-1 text-[12px] font-medium text-muted">{unit}</span>}
      </span>
    </div>
  );
}

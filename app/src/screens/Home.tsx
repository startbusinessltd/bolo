import { motion, useReducedMotion } from 'framer-motion';
import { BookOpen, CalendarCheck, Check, ChevronDown, ChevronRight, Flame, Gamepad2, MessagesSquare, Phone, Route, Search, Snowflake, Star, Users, X, Zap } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniOrb } from '@/components/Orb';
import { Aurora, Bar, IconButton, Img, Pill, Ring, Screen, Sheet, Skeleton, item, spring, stagger } from '@/components/ui';
import { useOldServer } from '@/components/Safety';
import { api, whyFailed, type FailKind, type Plan } from '@/lib/api';
import { COMPANIONS, STORY, companionById, scenariosFor } from '@/lib/data';
import { BEGINNER_PATH, PLAY_BUILD } from '@/lib/config';
import { useT } from '@/lib/i18n';
import skeletonJson from '@/lib/course/skeleton.json';
import { currentUnit, nextLesson, totalStars } from '@/lib/course/progress';
import type { CourseProgress, Skeleton as CourseSkeleton } from '@/lib/course/types';
import { dueVocab, haptic, levelFromXp, minutesTodayOf, useStore, weekMinutes } from '@/lib/store';
import { PLAN_KIND, isPlan, nextPlanDay } from './parts/TutorParts';
import WeekCard from './parts/WeekCard';
import { LoopCard } from './parts/LoopCard';
import { GrowthHome } from './growth/GrowthCards';

const SKELETON = skeletonJson as unknown as CourseSkeleton;
// The "Continue your course" card strings live in src/locales (course.*), in the app language.
/** FEAT-021: the beginner's "Continue your course" card (current unit, next lesson, stars so far); opens /learn. */
function CourseCard({ course, onOpen }: { course: CourseProgress; onOpen: () => void }) {
  const t = useT();
  const next = nextLesson(course, SKELETON);
  const unit = next?.unit ?? currentUnit(course, SKELETON);
  if (!unit) return null;
  const u = SKELETON.units.indexOf(unit) + 1;
  const li = next ? unit.lessons.indexOf(next.lesson) + 1 : unit.lessons.length;
  const doneInUnit = unit.lessons.filter((l) => course.done[l.id]).length;
  const stars = totalStars(course);
  const started = Object.keys(course.done).length > 0;
  const title = t(started ? 'course.cont' : 'course.start');
  return (
    <motion.button whileTap={{ scale: 0.98 }} transition={spring} onClick={onOpen} data-course-card aria-label={`${title}. ${t('course.eyebrow', { u })}. ${t('course.stars', { n: stars })}`}
      className="relative overflow-hidden w-full rounded-[26px] p-3.5 flex items-center gap-3 text-left hairline shadow-[var(--card-shadow)]"
      style={{ background: 'linear-gradient(135deg, rgb(var(--cyan) / 0.18), rgb(var(--surface)) 70%)' }}>
      <span aria-hidden className="shrink-0 w-[56px] h-[56px] rounded-[18px] bg-surface grid place-items-center text-[30px] shadow-[var(--card-shadow)]">{unit.emoji}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-[11px] font-extrabold tracking-[0.08em] uppercase text-cyan truncate">{t('course.eyebrow', { u })}</span>
        <span className="block font-display font-extrabold text-[17px] leading-tight">{title}</span>
        <span className="block mt-0.5 text-[13px] text-muted truncate">{next ? t('course.lesson', { n: li, t: unit.lessons.length, title: next.lesson.titleGloss }) : t('course.finished')}</span>
        <span className="mt-2 flex items-center gap-2">
          <Bar value={(doneInUnit / unit.lessons.length) * 100} color="rgb(var(--mint))" className="flex-1 !h-2" />
          <span className="shrink-0 inline-flex items-center gap-1 text-[12px] font-extrabold text-amber tabular-nums" data-course-stars={stars}><Star size={13} fill="currentColor" aria-hidden />{t('course.stars', { n: stars })}</span>
        </span>
      </span>
      <ChevronRight size={20} className="text-dim shrink-0" aria-hidden />
    </motion.button>
  );
}

/** The newest freeze-saved day the learner closed the notice for ('YYYY-MM-DD'; this phone only). */
const FREEZE_SEEN_KEY = 'bolo-freeze-saved-seen';
const readFreezeSeen = () => { try { return localStorage.getItem(FREEZE_SEEN_KEY) || ''; } catch { return ''; } };
/** "2026-12-03" -> "3 Dec" in the app language (the day as written, no time-zone shift; same as Profile). */
function dayLabel(day: string, lang: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** FEAT-005 v2: "A streak freeze saved your streak on <date>", once per saved day (from /api/progress), until the learner closes it. */
function FreezeNotice() {
  const t = useT();
  const saved = useStore((s) => s.progress?.freezeSaved || '');
  const [seen, setSeen] = useState(readFreezeSeen);
  if (!saved || saved <= seen) return null;   // 'YYYY-MM-DD' strings compare like dates
  const hide = () => { haptic(); setSeen(saved); try { localStorage.setItem(FREEZE_SEEN_KEY, saved); } catch { /* storage off: hidden until the app restarts */ } };
  return (
    <motion.div variants={item} initial="hidden" animate="show" role="status" data-testid="freeze-notice" data-day={saved}
      className="glass rounded-[22px] pl-3.5 pr-1.5 py-1.5 flex items-center gap-3">
      <span aria-hidden className="w-9 h-9 rounded-full grid place-items-center bg-cyan/10 text-cyan shrink-0"><Snowflake size={18} /></span>
      <p className="flex-1 min-w-0 text-[15px] font-display font-bold leading-snug">{t('reminders.freezeSavedNotice', { date: dayLabel(saved, t.lang) })}</p>
      <IconButton label={t('reminders.freezeSavedHide')} onClick={hide}><X size={18} strokeWidth={2.6} /></IconButton>
    </motion.div>
  );
}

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
  const sessionCount = useStore((s) => s.sessions.length);
  const setStore = useStore((s) => s.set);
  const course = useStore((s) => s.course);
  const showCourse = BEGINNER_PATH && (course.chosen || Object.keys(course.done).length > 0);

  const companion = companionById(companionId);
  // people step only for adults the age gate allows (13-17 stay AI-only) and when the server has community calls
  const adult = useStore((s) => !s.ageGate || s.ageBand === '18+');
  const [switchOpen, setSwitchOpen] = useState(false);
  const reduce = useReducedMotion();
  // Day 1: nothing has been said yet, so Home shows the first-day checklist instead of the daily plan.
  const firstDay = sessionCount === 0;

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
    return scenariosFor(goals).slice(0, 5);
  }, [goals]);
  const featured = quick[0];

  // Long-press on the hero opens the companion switcher; a normal tap on the call button starts the call.
  const pressTimer = useRef(0);
  const longFired = useRef(false);
  const pressStart = () => { longFired.current = false; window.clearTimeout(pressTimer.current); pressTimer.current = window.setTimeout(() => { longFired.current = true; haptic(24); setSwitchOpen(true); }, 520); };
  const pressEnd = () => window.clearTimeout(pressTimer.current);
  const talk = () => { if (longFired.current) { longFired.current = false; return; } haptic(); navigate('/live'); };
  const openSwitch = () => { longFired.current = false; haptic(); setSwitchOpen(true); };

  const mins = Math.round(minutes);
  const sessions = useStore((s) => s.sessions);
  const lv = levelFromXp(xp);
  const goalPct = dailyGoal > 0 ? Math.min(100, (mins / dailyGoal) * 100) : 0;
  const weekMins = useMemo(() => weekMinutes(sessions), [sessions]);       // real minutes per day, 6 days ago ... today
  const weekDays = useMemo(() => weekMins.map((m, i) => ({ m, label: 'SMTWTFS'[new Date(Date.now() - (6 - i) * 86400000).getDay()], today: i === 6 })), [weekMins]);
  const activeDays = weekMins.filter((m) => m > 0).length;
  const go = (to: string) => { haptic(); navigate(to); };

  // Day-1 checklist: only real tasks that are still open. The first call is the hero above (never listed twice), and
  // setup choices such as the call time are not ticked here as if they were today's work.
  const firstTasks = [
    { title: 'Learn 3 words from it', sub: vocab.length ? `Vocabulary Studio · ${Math.min(vocab.length, 3)} of 3` : 'Vocabulary Studio · 1 min', done: vocab.length >= 3, to: '/vocab' },
  ].filter((t) => !t.done);

  return (
    <Screen nav>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 min-h-full pt-3 pb-6">
        {/* header: profile avatar, greeting, streak and XP */}
        <motion.div variants={item} className="flex items-center gap-3 mb-1">
          <button onClick={() => go('/profile')} aria-label="Open your profile" className="relative shrink-0 w-[48px] h-[48px] rounded-full grad-btn grid place-items-center font-display font-extrabold text-[19px] ring-4 ring-surface shadow-[var(--card-shadow)]">
            {(name || 'F')[0].toUpperCase()}
          </button>
          <div className="flex-1 min-w-0">
            <p className="text-[13px] font-semibold text-muted truncate">{firstDay ? 'Day 1 · welcome!' : greeting()}</p>
            <h1 className="font-display font-extrabold text-[22px] leading-[1.15] tracking-tight break-words">{firstDay ? "Let's start small" : (name || 'Friend')}</h1>
          </div>
          <div className="flex gap-1.5 shrink-0">
            <span role="img" aria-label={`${streak} day streak`} className="glass h-10 px-3 rounded-full inline-flex items-center gap-1.5 text-amber font-display font-extrabold text-[15px] tabular-nums">
              <Flame size={16} fill="currentColor" />{streak}{firstDay && streak === 0 && <span className="text-[13px] font-bold text-muted">· start today</span>}
            </span>
            {!firstDay && (
              <span role="img" aria-label={`${xp} XP`} className="glass h-10 px-3 rounded-full inline-flex items-center gap-1.5 text-cyan font-display font-extrabold text-[15px] tabular-nums">
                <Zap size={16} fill="currentColor" />{xp.toLocaleString()}
              </span>
            )}
          </div>
        </motion.div>

        {/* FEAT-005 v2: a streak freeze saved the streak (once per saved day, closable) */}
        <FreezeNotice />

        {/* FEAT-021: the beginner's course, first thing on Home */}
        {showCourse && (
          <motion.div variants={item}>
            <CourseCard course={course} onOpen={() => go('/learn')} />
          </motion.div>
        )}
        {/* FEAT-021 M8: this week's real numbers (lessons, new words, minutes), readable by a parent too */}
        {showCourse && (
          <motion.div variants={item}>
            <WeekCard />
          </motion.div>
        )}

        {/* the Bolo Learning Loop: learn -> practise with AI -> real person -> report, tuned to who the learner is */}
        {!firstDay && (
          <motion.div variants={item}>
            <LoopCard go={go} course={showCourse} people={adult && !oldServer} />
          </motion.div>
        )}

        {/* Explore entry: a search-style bar straight under the header */}
        {!firstDay && (
          <motion.div variants={item}>
            <motion.button whileTap={{ scale: 0.98 }} transition={spring} onClick={() => go('/explore')} aria-label="Explore role-plays, games, stories and tutors"
              className="glass w-full min-h-[52px] rounded-full pl-4 pr-2 flex items-center gap-3 text-left">
              <Search size={19} className="text-dim shrink-0" />
              <span className="flex-1 min-w-0 text-[14px] text-muted truncate">Explore role-plays, games, stories…</span>
              <span className="w-9 h-9 rounded-full bg-cyan/10 text-cyan grid place-items-center shrink-0"><ChevronRight size={18} /></span>
            </motion.button>
          </motion.div>
        )}

        {/* progress card: today's goal ring, level, and the last 7 days from real sessions */}
        {!firstDay && (
          <motion.div variants={item} className="glass rounded-xl3 p-4">
            <div className="flex items-center gap-4">
              <Ring value={goalPct} size={88} stroke={9} color="rgb(var(--mint))" label="Daily goal">
                <span className="text-center leading-none"><span className="block font-display font-extrabold text-[24px] tabular-nums">{mins}</span><span className="block text-[11px] font-bold text-muted mt-0.5">/ {dailyGoal} min</span></span>
              </Ring>
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-display font-extrabold text-[16px]">Level {lv.level}</span>
                  <span className="text-[12px] font-bold text-muted tabular-nums">{lv.into} / {lv.need} XP</span>
                </div>
                <Bar value={(lv.into / lv.need) * 100} className="mt-2 !h-2.5" />
                <p className="mt-2 text-[13px] text-muted leading-snug">{goalPct >= 100 ? 'Daily goal reached. Great job!' : `${Math.max(1, dailyGoal - mins)} min to reach today's goal`}</p>
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-ink/10">
              <div className="flex items-baseline justify-between mb-2">
                <span className="text-[12px] font-extrabold tracking-wide uppercase text-dim">This week</span>
                <span className="text-[12px] font-bold text-muted tabular-nums">{activeDays} of 7 days</span>
              </div>
              <div className="grid grid-cols-7 gap-1.5" role="img" aria-label={`You practised on ${activeDays} of the last 7 days`}>
                {weekDays.map((d, i) => (
                  <div key={i} className="flex flex-col items-center gap-1.5">
                    <span className={`w-full aspect-square max-w-[38px] rounded-full grid place-items-center ${d.m > 0 ? 'bg-mint text-surface' : d.today ? 'border-2 border-cyan text-cyan' : 'bg-ink/[0.07] text-dim'}`}>
                      {d.m > 0 ? <Check size={16} strokeWidth={3.5} /> : null}
                    </span>
                    <span className={`text-[11px] font-bold ${d.today ? 'text-cyan' : 'text-dim'}`}>{d.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}

        {/* companion hero: full-bleed photo, switch chip, quote and the big call button */}
        <motion.div variants={item} onPointerDown={pressStart} onPointerUp={pressEnd} onPointerLeave={pressEnd} onPointerCancel={pressEnd} onContextMenu={(e) => e.preventDefault()}
          className="relative isolate overflow-hidden rounded-xl3 bg-cyan select-none touch-manipulation shadow-[0_6px_0_rgb(var(--accent-lip)/0.55)]" style={{ height: firstDay ? 250 : 228 }}>
          <Img src={companion.image} className="absolute inset-0 -z-20 w-full h-full object-cover object-[50%_18%]" />
          <span aria-hidden className="absolute inset-0 -z-10" style={{ background: 'linear-gradient(180deg, rgba(8,14,34,0) 25%, rgba(8,14,34,.9) 100%)' }} />
          {!firstDay && (
            <motion.button whileTap={{ scale: 0.95 }} transition={spring} onClick={openSwitch} aria-label="Switch companion"
              className="absolute top-3 left-3 min-h-[44px] px-3 rounded-full inline-flex items-center gap-1.5 bg-black/55 text-white font-display font-extrabold text-[13px] backdrop-blur-sm">
              <span className="w-2 h-2 rounded-full bg-mint" />{companion.name} · switch<ChevronDown size={14} strokeWidth={3} />
            </motion.button>
          )}
          <div className="absolute left-4 right-4 bottom-4 flex items-end gap-3 text-white">
            <div className="flex-1 min-w-0">
              <div className="text-[11px] font-extrabold tracking-[0.08em] uppercase text-white/75">
                {firstDay ? 'Your first call' : memory ? `${companion.name} remembers` : `${companion.name} · ${companion.role}`}
              </div>
              <p className="mt-0.5 font-display font-extrabold text-[18px] leading-snug line-clamp-3">
                “{firstDay ? companion.intro : memory ? `Tell me more about: ${memory}` : 'Tell me about your day'}”
              </p>
            </div>
            <motion.button whileTap={{ scale: 0.94 }} transition={spring} onClick={talk} aria-label={`Talk to ${companion.name}`}
              className="relative shrink-0 w-[62px] h-[62px] grid place-items-center">
              {!reduce && <motion.span aria-hidden className="absolute inset-0 rounded-full border-2 border-mint" animate={{ scale: [0.9, 1.5], opacity: [0.7, 0] }} transition={{ duration: 2.2, repeat: Infinity, ease: 'easeOut' }} />}
              <span className="btn-mint w-[56px] h-[56px] rounded-full grid place-items-center"><Phone size={25} fill="currentColor" strokeWidth={0} /></span>
            </motion.button>
          </div>
        </motion.div>

        {/* Explore shortcuts */}
        {!firstDay && (
          <motion.div variants={item} className="mt-1">
            <div className="flex items-center justify-between mb-2.5">
              <span className="font-display font-extrabold text-[16px]">Explore</span>
              <button onClick={() => go('/explore')} className="min-h-[44px] -my-3 pl-3 inline-flex items-center gap-0.5 text-[13px] font-bold text-cyan">See all<ChevronRight size={16} /></button>
            </div>
            <div className="grid grid-cols-4 gap-2.5">
              {([
                { label: 'Role-plays', to: '/explore', tone: 'cyan' as Tone, Icon: MessagesSquare },
                { label: 'Studio', to: '/studio', tone: 'rose' as Tone, Icon: BookOpen },
                { label: 'Games', to: '/games', tone: 'amber' as Tone, Icon: Gamepad2 },
                { label: 'People', to: oldServer ? '/explore' : '/community', tone: 'mint' as Tone, Icon: Users },
              ]).map(({ label, to, tone, Icon }) => (
                <motion.button key={label} whileTap={{ scale: 0.95 }} transition={spring} onClick={() => go(to)} aria-label={label}
                  className="glass rounded-[22px] py-3 px-1 flex flex-col items-center gap-2 min-h-[88px]">
                  <span className={`w-11 h-11 rounded-2xl grid place-items-center ${TILE[tone]}`}><Icon size={22} /></span>
                  <span className="text-[12px] font-extrabold leading-none">{label}</span>
                </motion.button>
              ))}
            </div>
          </motion.div>
        )}

        {/* Phase 4: certificate, goal tracks, friends (only what the server has switched on) */}
        {!firstDay && <GrowthHome />}

        {/* today's plan (or the day-1 checklist) */}
        {firstDay ? (
          <>
            {firstTasks.length > 0 && (
              <motion.div variants={item} className="mt-2 flex items-baseline justify-between">
                <span className="font-display font-extrabold text-[16px]">Your first day</span>
              </motion.div>
            )}
            {/* the whole row is the tap target; a chevron, not an XP label, because these tasks award no fixed XP */}
            {firstTasks.map((t) => (
              <motion.div variants={item} key={t.title}>
                <TaskRow lead={<Tick on={false} />} title={t.title} sub={t.sub}
                  onClick={() => go(t.to)} ariaLabel={`${t.title}: ${t.sub}`}
                  trail={<ChevronRight size={20} className="text-dim shrink-0 mr-1" aria-hidden />} />
              </motion.div>
            ))}
            {/* evening teaser: episode 1 is already open, so the card stays tappable */}
            <motion.div variants={item}>
              <motion.button whileTap={{ scale: 0.98 }} transition={spring} onClick={() => go('/story')} className="glass w-full rounded-[24px] p-2.5 flex items-center gap-3 text-left">
                <span className="relative w-14 h-14 rounded-[14px] overflow-hidden bg-cyan/10 shrink-0"><Img src={episode.image} className="absolute inset-0 w-full h-full object-cover" /></span>
                <span className="flex-1 min-w-0">
                  <span className="block font-display font-extrabold text-[15px] leading-tight">Tonight: your first story</span>
                  <span className="block mt-0.5 text-[13px] text-muted truncate">Best after your first call · {episode.title}</span>
                </span>
                <ChevronRight size={20} className="text-dim shrink-0 mr-1" />
              </motion.button>
            </motion.div>
          </>
        ) : (
          <>
            <motion.div variants={item} className="mt-2">
              <div className="flex items-baseline justify-between">
                <span className="font-display font-extrabold text-[16px]">{companion.name}'s plan for you today</span>
                <span className="text-[13px] font-extrabold text-mint tabular-nums whitespace-nowrap" title={`${mins} of ${dailyGoal} minutes today`}>{mins} / {dailyGoal} min</span>
              </div>
              {week?.focus && <p className="text-[13px] text-muted mt-0.5 truncate">Focus this week: {week.focus}</p>}
            </motion.div>
            <motion.div variants={item}>
              {week === undefined ? (
                <Skeleton className="h-[72px] w-full !rounded-[24px]" />
              ) : (
                <TaskRow lead={<Tile tone="cyan"><NextIcon size={18} /></Tile>} onClick={() => go('/plan')} ariaLabel="Continue learning: open your plan"
                  title={nextDay ? nextDay.title : week ? 'Week complete — build the next one' : 'Your weekly plan'}
                  sub={nextDay ? `Day ${nextDay.day} · ${nextDay.minutes} min` : week ? 'Every day done. Nice work.' : planWhy === 'offline' ? 'You are offline · open a sample week' : planWhy === 'unreachable' ? 'Could not load · open a sample week' : 'Not available right now · sample week'}
                  action={{ label: nextDay ? 'Start' : 'Open', onClick: () => go('/plan') }} />
              )}
            </motion.div>
          </>
        )}
        {!firstDay && <motion.div variants={item}>
          <TaskRow lead={due.length === 0 && vocab.length > 0 ? <Tick on /> : <Tile tone="mint"><BookOpen size={18} /></Tile>} onClick={() => go('/vocab')}
            title="Practice words" done={due.length === 0 && vocab.length > 0}
            sub={due.length ? `${due.length} ${due.length === 1 ? 'word' : 'words'} due today · ${vocab.length} learned` : vocab.length ? `All caught up · ${vocab.length} learned` : 'Talk to collect words'}
            action={{ label: due.length ? 'Review' : 'Open', onClick: () => go('/vocab'), tone: due.length ? 'mint' : 'soft' }} />
        </motion.div>}
        {!firstDay && <motion.div variants={item}>
          <TaskRow lead={<Tile tone="amber"><CalendarCheck size={18} /></Tile>} onClick={() => go('/quiz/daily')}
            title="Daily challenge" sub="One topic, one minute" action={{ label: 'Play', onClick: () => go('/quiz/daily') }} />
        </motion.div>}
        {/* day 1 stays short: the promo, search, quick starts and progress strip come after the first call */}
        {!firstDay && <>
        {/* blue practise hero */}
        {featured && (
          <motion.div variants={item} className="mt-2">
            <div className="grad-btn relative overflow-hidden rounded-xl3 p-5 flex items-center gap-4 shadow-[0_10px_30px_rgb(var(--accent-solid)/0.3)]">
              <span aria-hidden className="absolute -right-10 -top-12 w-44 h-44 rounded-full bg-white/10" />
              <span aria-hidden className="absolute right-10 -bottom-16 w-32 h-32 rounded-full bg-white/10" />
              <div className="relative flex-1 min-w-0">
                <div className="text-[12px] font-bold text-white/80">Role-play · {featured.level} · {featured.minutes} min</div>
                <div className="mt-1 font-display font-extrabold text-[21px] leading-tight">{featured.title}? It's time to practise</div>
                <motion.button whileTap={{ scale: 0.96 }} transition={spring} onClick={() => go(`/scenario/${featured.id}`)}
                  className="mt-4 min-h-[44px] px-5 rounded-full bg-white text-cyan font-display font-extrabold text-[14px] inline-flex items-center gap-1.5 shadow-[0_4px_0_rgb(0_0_0/0.12)]">
                  Start now<ChevronRight size={16} strokeWidth={3} />
                </motion.button>
              </div>
              <span className="relative w-[92px] h-[92px] rounded-full overflow-hidden ring-4 ring-white/25 bg-white/15 shrink-0">
                <Img src={featured.image} className="absolute inset-0 w-full h-full object-cover" />
              </span>
            </div>
          </motion.div>
        )}

        {/* photo lesson cards */}
        <motion.div variants={item} className="mt-1">
          <div className="flex items-center justify-between mb-3">
            <span className="font-display font-extrabold text-[16px]">Quick starts</span>
            <button onClick={() => go('/explore')} className="min-h-[44px] -my-3 pl-3 inline-flex items-center gap-0.5 text-[13px] font-bold text-cyan">See all<ChevronRight size={16} /></button>
          </div>
          <div className="-mx-5 px-5 flex gap-3 overflow-x-auto no-scrollbar pb-2">
            <LessonCard image={episode.image} tags={['Story', `S${episode.season} · E${episode.number}`]} title={episode.title} onClick={() => go('/story')} />
            {quick.slice(1).map((s) => (
              <LessonCard key={s.id} image={s.image} tags={[s.level, `${s.minutes} min`]} title={s.title} onClick={() => go(`/scenario/${s.id}`)} />
            ))}
          </div>
        </motion.div>

        {/* Bolo Connect: practise with a real person */}
        {!oldServer && (
          <motion.div variants={item}>
            <motion.button whileTap={{ scale: 0.98 }} transition={spring} onClick={() => go('/community')} aria-label="Bolo Connect: practise with a real person"
              className="glass w-full rounded-[24px] p-3 flex items-center gap-3 text-left">
              <span className="relative w-14 h-14 rounded-[16px] overflow-hidden bg-mint/15 shrink-0"><Img src="/img/scenes/cafe.jpg" className="absolute inset-0 w-full h-full object-cover" /></span>
              <span className="flex-1 min-w-0">
                <span className="block text-[11px] font-extrabold tracking-wide uppercase text-mint">Bolo Connect</span>
                <span className="block font-display font-extrabold text-[15px] leading-tight">Talk to a real learner</span>
                <span className="block mt-0.5 text-[12px] text-muted truncate">Voice only · usernames only</span>
              </span>
              <span className="btn-mint shrink-0 h-10 px-4 rounded-[14px] inline-flex items-center font-display font-extrabold text-[13px]">Call</span>
            </motion.button>
          </motion.div>
        )}
        </>}
      </motion.div>

      <Sheet open={switchOpen} onClose={() => setSwitchOpen(false)} title="Talk with">
        <div className="font-display font-extrabold text-[19px] mb-3">Who do you want to talk to now?</div>
        <div className="space-y-2 pb-1">
          {COMPANIONS.map((c) => {
            const on = c.id === companion.id;
            const locked = !!c.pro && plan === 'free';
            return (
              <motion.button key={c.id} whileTap={{ scale: 0.98 }} aria-pressed={on}
                onClick={() => { haptic(); setSwitchOpen(false); setStore({ companionId: c.id }); }}
                className={`w-full min-h-[68px] rounded-[22px] px-3 py-2.5 flex items-center gap-3 text-left ${on ? 'bg-cyan/10 border border-cyan/60' : 'bg-surface2 hairline'}`}>
                <MiniOrb size={46} image={c.image} ring={on}>{c.name[0]}</MiniOrb>
                <div className="flex-1 min-w-0">
                  <div className="font-display font-bold text-[16px]">{c.name}</div>
                  <div className="text-[13px] text-muted truncate">{c.role}</div>
                </div>
                {on ? <Check size={20} className="text-cyan" /> : locked && !PLAY_BUILD ? <Pill tone="amber">Pro preview</Pill> : null}
              </motion.button>
            );
          })}
        </div>
      </Sheet>
    </Screen>
  );
}

type Tone = 'cyan' | 'mint' | 'amber' | 'rose';
const TILE: Record<Tone, string> = { cyan: 'bg-cyan/10 text-cyan', mint: 'bg-mint/15 text-mint', amber: 'bg-amber/15 text-amber', rose: 'bg-rose/10 text-rose' };

function Tile({ children, tone }: { children: ReactNode; tone: Tone }) {
  return <span className={`w-10 h-10 rounded-[14px] grid place-items-center shrink-0 ${TILE[tone]}`}>{children}</span>;
}

function Tick({ on }: { on: boolean }) {
  return (
    <span className="w-10 h-10 grid place-items-center shrink-0" aria-hidden>
      <span className={`w-[28px] h-[28px] rounded-full grid place-items-center ${on ? 'bg-mint text-surface' : 'border-2 border-ink/15'}`}>{on && <Check size={15} strokeWidth={3.5} />}</span>
    </span>
  );
}

/** One row of the daily plan: lead tile/tick, title + sub, optional action pill. */
function TaskRow({ lead, title, sub, done = false, action, trail, onClick, ariaLabel, disabled = false }: {
  lead: ReactNode; title: string; sub: string; done?: boolean; disabled?: boolean; ariaLabel?: string; onClick?: () => void; trail?: ReactNode;
  action?: { label: string; onClick: () => void; tone?: 'cyan' | 'mint' | 'soft' };
}) {
  const pill = !action ? '' : done || action.tone === 'soft' ? 'bg-cyan/10 text-cyan' : action.tone === 'mint' ? 'btn-mint' : 'grad-btn lip';
  return (
    <div onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} aria-label={ariaLabel} aria-disabled={disabled || undefined}
      onKeyDown={onClick ? (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onClick(); } } : undefined}
      className={`glass rounded-[24px] pl-3 pr-3 py-3 min-h-[68px] flex items-center gap-3 ${onClick ? 'cursor-pointer active:scale-[0.99] transition-transform' : ''} ${disabled ? 'opacity-60' : ''}`}>
      {lead}
      <span className="flex-1 min-w-0">
        <span className={`block font-display font-extrabold text-[15px] leading-tight truncate ${done ? 'line-through text-muted' : ''}`}>{title}</span>
        <span className="block mt-0.5 text-[12px] text-muted truncate">{sub}</span>
      </span>
      {action && (
        <button onClick={(e) => { e.stopPropagation(); action.onClick(); }} className={`shrink-0 min-h-[44px] -my-1 px-4 rounded-[14px] font-display font-extrabold text-[13px] ${pill}`}>
          {action.label}
        </button>
      )}
      {trail}
    </div>
  );
}

/** Horizontally scrolling photo lesson card with tags on top and the title over a dark fade. */
function LessonCard({ image, tags, title, onClick }: { image: string; tags: string[]; title: string; onClick: () => void }) {
  return (
    <motion.button whileTap={{ scale: 0.97 }} transition={spring} onClick={onClick}
      className="relative isolate overflow-hidden w-[158px] h-[196px] shrink-0 rounded-[24px] bg-cyan/15 text-left shadow-[var(--card-shadow)]">
      <Img src={image} className="absolute inset-0 -z-20 w-full h-full object-cover" />
      <span aria-hidden className="absolute inset-0 -z-10" style={{ background: 'linear-gradient(180deg, rgba(8,14,34,0) 35%, rgba(8,14,34,.85) 100%)' }} />
      <span className="absolute top-2.5 left-2.5 right-2.5 flex flex-wrap gap-1">
        {tags.map((t) => <span key={t} className="h-6 px-2 rounded-full bg-surface/90 text-ink text-[11px] font-extrabold inline-flex items-center">{t}</span>)}
      </span>
      <span className="absolute left-3 right-3 bottom-3 font-display font-extrabold text-[15px] leading-tight text-white line-clamp-2">{title}</span>
    </motion.button>
  );
}

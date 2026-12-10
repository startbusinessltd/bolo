import { motion } from 'framer-motion';
import { BookOpen, CalendarCheck, Check, ChevronDown, ChevronRight, Flame, Gamepad2, MessagesSquare, Phone, Route, Search, Snowflake, Star, Users, X, Zap } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniOrb } from '@/components/Orb';
import { Bar, IconButton, Img, Pill, Screen, Sheet, Skeleton, item, spring, stagger } from '@/components/ui';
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
      className="relative overflow-hidden w-full rounded-[26px] px-3.5 py-1.5 flex items-center gap-3 text-left hairline shadow-[var(--card-shadow)]"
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

  const toGo = Math.max(1, dailyGoal - mins);
  const line = firstDay ? companion.intro : memory ? `Tell me more about: ${memory}` : 'Tell me about your day';

  return (
    <Screen nav>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-6 pt-3 pb-4">
        <div className="flex flex-col gap-3">
          {/* header: profile avatar, greeting, streak and XP */}
          <motion.div variants={item} className="flex items-center gap-3">
            <button onClick={() => go('/profile')} aria-label="Open your profile" className="shrink-0 w-11 h-11 rounded-full grad-btn grid place-items-center font-display font-extrabold text-[17px]">
              {(name || 'F')[0].toUpperCase()}
            </button>
            <div className="flex-1 min-w-0">
              <p className="text-[12px] font-semibold text-muted truncate">{firstDay ? 'Day 1 · welcome!' : greeting()}</p>
              <h1 className="font-display font-extrabold text-[20px] leading-tight tracking-tight truncate">{firstDay ? "Let's start small" : (name || 'Friend')}</h1>
            </div>
            <div className="flex items-center gap-3 shrink-0 font-display font-extrabold text-[15px] tabular-nums">
              <span role="img" aria-label={`${streak} day streak`} className="inline-flex items-center gap-1 text-amber">
                <Flame size={17} fill="currentColor" />{streak}
              </span>
              {!firstDay && (
                <span role="img" aria-label={`${xp} XP`} className="inline-flex items-center gap-1 text-cyan">
                  <Zap size={17} fill="currentColor" />{xp.toLocaleString()}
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

          {/* the tutor stage: speaking comes first. Long press opens the tutor switcher. */}
          <motion.section variants={item} aria-label={`Talk with ${companion.name}`} onPointerDown={pressStart} onPointerUp={pressEnd} onPointerLeave={pressEnd} onPointerCancel={pressEnd} onContextMenu={(e) => e.preventDefault()}
            className="relative isolate overflow-hidden rounded-xl3 bg-[#101B45] text-white select-none touch-manipulation">
            <div className="relative min-h-[160px] px-4 pt-3 pb-3 flex flex-col">
              <span aria-hidden className="absolute -z-10 top-0 bottom-0 right-0 w-[52%] bg-[#22306B]">
                <Img src={companion.image} className="absolute inset-0 w-full h-full object-cover object-[50%_15%]" />
                <span className="absolute inset-0" style={{ background: 'linear-gradient(90deg, #101B45 0%, rgba(16,27,69,0) 60%)' }} />
              </span>
              {firstDay ? (
                <span className="text-[12px] font-bold text-[#8FE9C6]">Your first call</span>
              ) : (
                <button onClick={openSwitch} aria-label="Switch companion" className="self-start min-h-[44px] -mt-2 inline-flex items-center gap-1.5 text-[13px] font-extrabold text-[#8FE9C6]">
                  <span className="w-2 h-2 rounded-full bg-[#34E0A1]" />{companion.name}<ChevronDown size={15} strokeWidth={3} />
                </button>
              )}
              <p className="mt-1 w-[62%] font-display font-extrabold text-[21px] leading-[1.25] tracking-tight line-clamp-4">“{line}”</p>
              <p className="mt-auto pt-3 w-[62%] text-[12px] text-white/70 truncate">{!firstDay && memory ? `${companion.name} remembers this` : companion.role}</p>
            </div>
            <div className="px-4 pb-3">
              <motion.button whileTap={{ scale: 0.97 }} transition={spring} onClick={talk} aria-label={`Talk to ${companion.name}`}
                className="btn-mint w-full min-h-[52px] rounded-2xl inline-flex items-center justify-center gap-2 font-display font-extrabold text-[17px]">
                <Phone size={20} fill="currentColor" strokeWidth={0} />{firstDay ? 'Start your first call' : 'Start talking'}
              </motion.button>
              {!firstDay && (
                <div role="progressbar" aria-label="Daily goal" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(goalPct)} className="mt-3 flex items-baseline justify-between gap-3 text-[13px]">
                  <span className="font-display font-extrabold tabular-nums whitespace-nowrap">{mins} / {dailyGoal} min today</span>
                  <span className="text-white/70 truncate">{goalPct >= 100 ? 'Daily goal reached' : `${toGo} min to go`}</span>
                </div>
              )}
            </div>
          </motion.section>
        </div>

        {/* the Bolo Learning Loop: learn -> practise with AI -> real person -> report, tuned to who the learner is */}
        {!firstDay && (
          <motion.div variants={item}>
            <LoopCard go={go} course={showCourse} people={adult && !oldServer} />
          </motion.div>
        )}

        {firstDay ? (
          <motion.div variants={item} className="glass rounded-xl2 divide-y divide-ink/10">
            {/* the whole row is the tap target; these tasks award no fixed XP, so no XP label */}
            {firstTasks.map((t) => (
              <Row key={t.title} icon={<BookOpen size={19} />} title={t.title} sub={t.sub} onClick={() => go(t.to)} />
            ))}
            <Row icon={<Img src={episode.image} className="w-full h-full object-cover" />} title="Tonight: your first story" sub={`Best after your first call · ${episode.title}`} onClick={() => go('/story')} />
          </motion.div>
        ) : (
          <motion.section variants={item} aria-label="Also today">
            <Head title="Also today" />
            <div className="glass rounded-xl2 divide-y divide-ink/10">
              {week === undefined ? (
                <div className="p-3"><Skeleton className="h-11 w-full" /></div>
              ) : (
                <Row icon={<NextIcon size={19} />} onClick={() => go('/plan')} ariaLabel="Continue learning: open your plan"
                  title={nextDay ? nextDay.title : week ? 'Week complete — build the next one' : 'Your weekly plan'}
                  sub={nextDay ? `Day ${nextDay.day} · ${nextDay.minutes} min${week?.focus ? ` · ${week.focus}` : ''}` : week ? 'Every day done. Nice work.' : planWhy === 'offline' ? 'You are offline · open a sample week' : planWhy === 'unreachable' ? 'Could not load · open a sample week' : 'Not available right now · sample week'} />
              )}
              <Row icon={due.length === 0 && vocab.length > 0 ? <Check size={19} strokeWidth={3} /> : <BookOpen size={19} />} onClick={() => go('/vocab')} title="Practice words"
                sub={due.length ? `${due.length} ${due.length === 1 ? 'word' : 'words'} due today · ${vocab.length} learned` : vocab.length ? `All caught up · ${vocab.length} learned` : 'Talk to collect words'}
                badge={due.length || undefined} />
              <Row icon={<CalendarCheck size={19} />} onClick={() => go('/quiz/daily')} title="Daily challenge" sub="One topic, one minute" />
            </div>
          </motion.section>
        )}

        {/* FEAT-021 M8: this week's real numbers (lessons, new words, minutes), readable by a parent too */}
        {showCourse && (
          <motion.div variants={item}>
            <WeekCard />
          </motion.div>
        )}

        {/* progress: the last 7 days from real sessions, and the level */}
        {!firstDay && (
          <motion.section variants={item} aria-label="Your progress">
            <Head title={showCourse ? 'Days you practised' : 'This week'} note={`${activeDays} of 7 days`} />
            <div className="grid grid-cols-7 gap-1.5" role="img" aria-label={`You practised on ${activeDays} of the last 7 days`}>
              {weekDays.map((d, i) => (
                <div key={i} className="flex flex-col items-center gap-1.5">
                  <span className={`w-full h-10 rounded-xl grid place-items-center ${d.m > 0 ? 'bg-mint text-surface' : d.today ? 'border-2 border-dashed border-cyan' : 'bg-ink/[0.07]'}`}>
                    {d.m > 0 ? <Check size={16} strokeWidth={3.5} /> : null}
                  </span>
                  <span className={`text-[11px] font-bold ${d.today ? 'text-cyan' : 'text-dim'}`}>{d.label}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-center gap-3">
              <span className="font-display font-extrabold text-[14px] whitespace-nowrap">Level {lv.level}</span>
              <Bar value={(lv.into / lv.need) * 100} className="flex-1" />
              <span className="text-[12px] font-bold text-muted tabular-nums whitespace-nowrap">{lv.into} / {lv.need} XP</span>
            </div>
          </motion.section>
        )}

        {/* day 1 stays short: scenes and explore come after the first call */}
        {!firstDay && (
          <motion.section variants={item} aria-label="Practise a real situation">
            <Head title="Practise a real situation" onMore={() => go('/explore')} />
            <div className="-mx-5 px-5 flex gap-3 overflow-x-auto no-scrollbar snap-x scroll-px-5">
              {featured && <LessonCard image={featured.image} meta={`${featured.level} · ${featured.minutes} min`} title={featured.title} onClick={() => go(`/scenario/${featured.id}`)} />}
              <LessonCard image={episode.image} meta={`Story · S${episode.season} E${episode.number}`} title={episode.title} onClick={() => go('/story')} />
              {quick.slice(1).map((s) => (
                <LessonCard key={s.id} image={s.image} meta={`${s.level} · ${s.minutes} min`} title={s.title} onClick={() => go(`/scenario/${s.id}`)} />
              ))}
            </div>
          </motion.section>
        )}

        {!firstDay && (
          <motion.section variants={item} aria-label="Explore">
            <motion.button whileTap={{ scale: 0.98 }} transition={spring} onClick={() => go('/explore')} aria-label="Explore role-plays, games, stories and tutors"
              className="w-full min-h-[52px] rounded-2xl bg-ink/[0.06] px-4 flex items-center gap-3 text-left">
              <Search size={19} className="text-dim shrink-0" />
              <span className="flex-1 min-w-0 text-[14px] text-muted truncate">Explore role-plays, games, stories…</span>
            </motion.button>
            <div className="mt-3 grid grid-cols-4">
              {[
                { label: 'Role-plays', to: '/explore', Icon: MessagesSquare },
                { label: 'Studio', to: '/studio', Icon: BookOpen },
                { label: 'Games', to: '/games', Icon: Gamepad2 },
                { label: 'People', to: oldServer ? '/explore' : '/community', Icon: Users },
              ].map(({ label, to, Icon }) => (
                <motion.button key={label} whileTap={{ scale: 0.94 }} transition={spring} onClick={() => go(to)} aria-label={label} className="min-h-[76px] flex flex-col items-center justify-center gap-2">
                  <span className="glass w-12 h-12 rounded-2xl grid place-items-center text-cyan"><Icon size={22} /></span>
                  <span className="text-[12px] font-bold leading-none">{label}</span>
                </motion.button>
              ))}
            </div>
          </motion.section>
        )}

        {/* Phase 4: certificate, goal tracks, friends (only what the server has switched on) */}
        {!firstDay && <GrowthHome />}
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

function Head({ title, note, onMore }: { title: string; note?: string; onMore?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 mb-2.5">
      <h2 className="font-display font-extrabold text-[17px] leading-tight">{title}</h2>
      {note && <span className="text-[13px] font-bold text-muted tabular-nums">{note}</span>}
      {onMore && <button onClick={onMore} className="shrink-0 min-h-[44px] -my-3 pl-3 inline-flex items-center gap-0.5 text-[13px] font-bold text-cyan">See all<ChevronRight size={16} /></button>}
    </div>
  );
}

/** One tappable line of a grouped list. */
function Row({ icon, title, sub, badge, onClick, ariaLabel }: { icon: ReactNode; title: string; sub: string; badge?: number; onClick: () => void; ariaLabel?: string }) {
  return (
    <button onClick={onClick} aria-label={ariaLabel} className="w-full min-h-[64px] px-3 py-2.5 flex items-center gap-3 text-left active:bg-ink/[0.04]">
      <span aria-hidden className="w-10 h-10 shrink-0 rounded-xl overflow-hidden grid place-items-center bg-cyan/10 text-cyan">{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block font-display font-extrabold text-[15px] leading-tight truncate">{title}</span>
        <span className="block mt-0.5 text-[12.5px] text-muted truncate">{sub}</span>
      </span>
      {badge ? <span className="shrink-0 min-w-[24px] h-6 px-1.5 rounded-full bg-amber/15 text-amber text-[12px] font-extrabold grid place-items-center tabular-nums">{badge}</span> : null}
      <ChevronRight size={18} className="text-dim shrink-0" aria-hidden />
    </button>
  );
}

/** Photo card in the side-scrolling practice row; text sits under the photo so it stays readable. */
function LessonCard({ image, meta, title, onClick }: { image: string; meta: string; title: string; onClick: () => void }) {
  return (
    <motion.button whileTap={{ scale: 0.97 }} transition={spring} onClick={onClick} className="w-[148px] shrink-0 snap-start text-left self-start">
      <span className="relative block w-full h-[148px] rounded-2xl overflow-hidden bg-cyan/15">
        <Img src={image} className="absolute inset-0 w-full h-full object-cover" />
      </span>
      <span className="block mt-2 text-[11.5px] font-bold text-muted">{meta}</span>
      <span className="block font-display font-extrabold text-[14px] leading-snug line-clamp-2">{title}</span>
    </motion.button>
  );
}

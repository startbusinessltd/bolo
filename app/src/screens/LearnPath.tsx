// /learn — FEAT-021 M6, the "Start from zero" unit path (docs/features/FEAT-021-beginner-path.md, sections 2 and 4).
// 10 units x 4 lessons from the course skeleton, then a talk with Kai per unit. Lesson states come from
// course/progress.ts (unlock rule there): locked / current / done with 1-3 stars / perfect (gold ring).
// Tapping a done or current lesson opens /learn/:lessonId; a locked one shakes gently and says why; the talk stone opens
// /learn/talk/:unitId once the unit's 4 lessons are done. Kai's orb sits on the current lesson and says the unit's goal.
// The header shows the real XP, stars and today's minutes against the daily goal. Tap only, no typing.
// M8: the "This week" card at the top; "Fix my mistakes" (only while there are noted misses) opens /learn/review-mistakes;
// a done lesson under 3 stars shows a small "play again" arrow (replay keeps the best stars; 3 stars = the gold ring).
import { motion, useReducedMotion } from 'framer-motion';
import { ChevronRight, Flame, PartyPopper, RefreshCw, Star, Zap } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Ring, Screen } from '@/components/ui';
import { BEGINNER_PATH } from '@/lib/config';
import { companionById } from '@/lib/data';
import { fmtNum, useT } from '@/lib/i18n';
import { dueFixes, dueMisses, haptic, minutesTodayOf, useStore, voiceOf } from '@/lib/store';
import { speak, stopSpeaking } from '@/lib/voice';
import skeletonJson from '@/lib/course/skeleton.json';
import { lessonState, nextLesson, talkDone, totalStars, unitDone } from '@/lib/course/progress';
import type { SkelLesson, SkelUnit, Skeleton } from '@/lib/course/types';
import { PathToast, REVIEW_ID, REVIEW_MAX, UnitSection, fmt, type NodeState, type UnitView } from './parts/PathParts';
import { localeGroup } from './parts/localeGroup';
import WeekCard from './parts/WeekCard';
import OfflineCard from './parts/OfflineCard';

const SKELETON = skeletonJson as unknown as Skeleton;

// UI strings live in src/locales (path.*), in the app language (= the learner's explain language when it is en or hi).

export default function LearnPath() {
  const navigate = useNavigate();
  const t = useT();
  const ui = t.lang;
  const S = useMemo(() => localeGroup(ui, 'path'), [ui]);
  const reduce = useReducedMotion();
  const course = useStore((s) => s.course);
  const xp = useStore((s) => s.xp);
  const streak = useStore((s) => s.streak);
  const dailyGoal = useStore((s) => s.dailyGoal);
  const minutes = useStore((s) => minutesTodayOf(s));
  const kai = companionById('kai');

  const [speaking, setSpeaking] = useState<string | null>(null);
  const [shake, setShake] = useState({ id: '', n: 0 });
  const [toast, setToast] = useState({ text: '', id: 0 });
  const r = useRef({ alive: true, speakSeq: 0, toastTimer: 0 }).current;
  useEffect(() => { r.alive = true; return () => { r.alive = false; r.speakSeq++; stopSpeaking(); window.clearTimeout(r.toastTimer); }; }, [r]);

  const next = useMemo(() => nextLesson(course, SKELETON), [course]);
  const views: UnitView[] = useMemo(() => SKELETON.units.map((unit, index) => ({
    unit, index,
    lessons: unit.lessons.map((lesson) => {
      const st = lessonState(course, SKELETON, lesson.id);
      const d = course.done[lesson.id];
      const state: NodeState = st === 'done' ? (d?.perfect ? 'perfect' : 'done') : st === 'locked' ? 'locked' : next?.lesson.id === lesson.id ? 'current' : 'open';
      return { lesson, state, stars: d?.stars ?? 0 };
    }),
    talk: talkDone(course, unit.id) ? 'done' : unitDone(course, unit) ? 'open' : 'locked',
  })), [course, next]);
  const stars = totalStars(course);
  /** how many items one "Fix my mistakes" round will practise: what is DUE now (FEAT-022 FSRS), missed lesson items and corrected sentences */
  const fixes = useStore((s) => s.fixes);
  const misses = Math.min(dueMisses(course).length, REVIEW_MAX) + Math.min(dueFixes(fixes).length, 5);
  const fixSub = fmt(S[misses === 1 ? 'fixSub.one' : 'fixSub.other'], { n: misses });   // one / many, as before (shown only when misses > 0)
  const mins = Math.round(minutes);
  const goalPct = dailyGoal > 0 ? Math.min(100, (mins / dailyGoal) * 100) : 0;

  // open on the lesson to play next
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current) return; scrolled.current = true;
    const el = document.querySelector('[data-state="current"]');
    try { el?.scrollIntoView({ block: 'center', behavior: 'auto' }); } catch { /* old webview */ }
  }, []);

  const say = (text: string) => {
    window.clearTimeout(r.toastTimer);
    setToast((t) => ({ text, id: t.id + 1 }));
    r.toastTimer = window.setTimeout(() => { if (r.alive) setToast((t) => ({ ...t, text: '' })); }, 2600);
  };
  const shakeIt = (id: string) => { haptic([18, 40, 18]); setShake((s) => ({ id, n: s.n + 1 })); };

  const onSpeak = (unit: SkelUnit) => {
    const my = ++r.speakSeq;
    if (speaking === unit.id) { stopSpeaking(); setSpeaking(null); return; }
    setSpeaking(unit.id);
    void speak(unit.canDoGloss, { lang: 'en', voice: voiceOf(kai) }).then((ok) => {
      if (!r.alive || my !== r.speakSeq) return;
      setSpeaking(null);
      if (!ok) say(S.noVoice);
    });
  };
  const onLesson = (lesson: SkelLesson, state: NodeState) => {
    if (state === 'locked') {
      shakeIt(lesson.id);
      const u = SKELETON.units.findIndex((x) => x.lessons.some((l) => l.id === lesson.id));
      const first = SKELETON.units[u]?.lessons[0]?.id === lesson.id;
      say(first && u > 0 ? fmt(S.lockedUnit, { n: u }) : S.lockedLesson);
      return;
    }
    haptic(); r.speakSeq++; stopSpeaking();
    navigate(`/learn/${lesson.id}`);
  };
  const onFix = () => { haptic(); r.speakSeq++; stopSpeaking(); navigate(`/learn/${REVIEW_ID}`); };
  const onTalk = (unit: SkelUnit, state: UnitView['talk']) => {
    if (state === 'locked') { shakeIt(`talk-${unit.id}`); say(S.lockedTalk); return; }
    haptic(); r.speakSeq++; stopSpeaking();
    navigate(`/learn/talk/${unit.id}`);
  };

  if (!BEGINNER_PATH) return <Navigate to="/home" replace />;

  return (
    <Screen nav back title={S.title}
      right={<span role="img" aria-label={fmt(S.xp, { n: xp })} className="glass h-10 px-3 rounded-full inline-flex items-center gap-1.5 text-cyan font-display font-extrabold text-[15px] tabular-nums"><Zap size={16} fill="currentColor" aria-hidden />{fmtNum(ui, xp)}</span>}>
      <div className="flex flex-col gap-sec pt-1 pb-4" data-learn-path>
        <WeekCard />
        <OfflineCard />

        {/* "Fix my mistakes": only the learner's own misses; hidden when there are none */}
        {misses > 0 && (
          <motion.button type="button" whileTap={{ scale: 0.98 }} onClick={onFix} data-act="fix-mistakes" data-misses={misses}
            aria-label={`${S.fixTitle}. ${fixSub}`}
            className="w-full min-h-[64px] rounded-[22px] p-3 flex items-center gap-3 text-left hairline shadow-[var(--card-shadow)]"
            style={{ background: 'linear-gradient(135deg, rgb(var(--amber) / 0.16), rgb(var(--surface)) 75%)' }}>
            <span aria-hidden className="shrink-0 w-11 h-11 rounded-full grid place-items-center bg-amber/15 text-amber"><RefreshCw size={21} strokeWidth={2.4} /></span>
            <span className="flex-1 min-w-0">
              <span className="block font-display font-extrabold text-[17px] leading-tight">{S.fixTitle}</span>
              <span className="block text-[14px] text-muted leading-snug">{fixSub}</span>
            </span>
            <ChevronRight size={20} className="text-dim shrink-0" aria-hidden />
          </motion.button>
        )}

        {/* today: daily-goal ring, stars and streak (real store values) */}
        <div className="glass rounded-[26px] p-3.5 flex items-center gap-3.5">
          <Ring value={goalPct} size={68} stroke={7} color="rgb(var(--mint))">
            <span className="text-center leading-none"><span className="block font-display font-extrabold text-[19px] tabular-nums">{mins}</span></span>
          </Ring>
          <div className="flex-1 min-w-0">
            <div className="font-display font-extrabold text-[16px] leading-tight">{S.dailyGoal}</div>
            <div className="text-[13px] text-muted tabular-nums">{t('learnx.minOf', { mins, g: dailyGoal })}</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <span className="h-7 px-2.5 rounded-full bg-amber/10 text-amber text-[13px] font-bold inline-flex items-center gap-1 tabular-nums" data-total-stars={stars}><Star size={14} fill="currentColor" aria-hidden />{fmt(S.starsTotal, { n: stars })}</span>
              {streak > 0 && <span className="h-7 px-2.5 rounded-full bg-rose/10 text-rose text-[13px] font-bold inline-flex items-center gap-1 tabular-nums"><Flame size={14} fill="currentColor" aria-hidden />{fmt(S.streak, { n: streak })}</span>}
            </div>
          </div>
        </div>

        {views.map((v) => (
          <motion.div key={v.unit.id} initial={reduce ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: reduce ? 0 : Math.min(v.index, 3) * 0.05 }}>
            <UnitSection view={v} S={S} kaiImage={kai.image} speaking={speaking === v.unit.id} onSpeak={onSpeak} onLesson={onLesson} onTalk={onTalk} shake={shake} />
          </motion.div>
        ))}

        {!next && (
          <div className="glass rounded-[26px] p-4 flex items-center gap-3" role="status">
            <span className="w-11 h-11 rounded-full grid place-items-center bg-amber/15 text-amber shrink-0"><PartyPopper size={22} aria-hidden /></span>
            <p className="flex-1 text-[16px] font-display font-bold leading-snug">{S.finished}</p>
          </div>
        )}
      </div>
      <PathToast text={toast.text} id={toast.id} />
    </Screen>
  );
}

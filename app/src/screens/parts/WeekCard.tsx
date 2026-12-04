// FEAT-021 M8: the "This week" card (Home, under the course card, and the top of /learn). Written so a parent can read it
// at a glance: lessons finished, new words, minutes of practice, over the last 7 days on this phone.
// Real numbers only, from course/progress.ts weekSummary over the stored data (an empty store gives zeros):
//   lessons  = course lessons whose newest finish is in the last 7 days (a lesson played twice counts once)
//   words    = word cards added in the last 7 days
//   minutes  = time in those lessons + time in talks with a tutor (`sessions`), whole minutes. The app does not record
//              speaking-only time, so the card says "practice", not "speaking".
// Honest zero state: "No lessons yet this week — start one today".
import { BookOpen, CalendarDays, Clock, Sparkles } from 'lucide-react';
import { useMemo } from 'react';
import { useT } from '@/lib/i18n';
import { useStore } from '@/lib/store';
import skeletonJson from '@/lib/course/skeleton.json';
import { weekSummary } from '@/lib/course/progress';
import type { Skeleton } from '@/lib/course/types';

const SKELETON = skeletonJson as unknown as Skeleton;

// UI strings live in src/locales (week.*), in the app language (= the learner's explain language when it is en or hi).
// One / many: the .one text only for exactly 1 (as before; Hindi plural rules would also pick .one for 0).

export default function WeekCard({ className = '' }: { className?: string }) {
  const t = useT();
  const course = useStore((s) => s.course);
  const vocab = useStore((s) => s.vocab);
  const sessions = useStore((s) => s.sessions);
  const w = useMemo(() => weekSummary(course, vocab, sessions, Date.now(), SKELETON), [course, vocab, sessions]);
  const zero = w.lessons === 0;
  const anything = w.lessons + w.newWords + w.speakingMinutes > 0;
  const stats = [
    { key: 'lessons', n: w.lessons, label: t(w.lessons === 1 ? 'week.lesson.one' : 'week.lesson.other'), icon: <BookOpen size={16} aria-hidden />, tone: 'text-mint bg-mint/10' },
    { key: 'words', n: w.newWords, label: t(w.newWords === 1 ? 'week.word.one' : 'week.word.other'), icon: <Sparkles size={16} aria-hidden />, tone: 'text-cyan bg-cyan/10' },
    { key: 'minutes', n: w.speakingMinutes, label: t(w.speakingMinutes === 1 ? 'week.min.one' : 'week.min.other'), icon: <Clock size={16} aria-hidden />, tone: 'text-amber bg-amber/10' },
  ];
  return (
    <section data-week-card data-week-lessons={w.lessons} data-week-words={w.newWords} data-week-minutes={w.speakingMinutes} data-week-zero={zero ? '1' : '0'}
      aria-label={`${t('week.title')}. ${t('week.summary', { l: w.lessons, w: w.newWords, m: w.speakingMinutes })}`}
      className={`glass rounded-[26px] p-3.5 ${className}`}>
      <div className="flex items-center gap-2">
        <span aria-hidden className="w-8 h-8 rounded-full grid place-items-center bg-cyan/10 text-cyan shrink-0"><CalendarDays size={17} /></span>
        <h2 className="flex-1 min-w-0 font-display font-extrabold text-[17px] leading-tight">{t('week.title')}</h2>
      </div>
      {anything && (
        <ul className="mt-3 grid grid-cols-3 gap-2" aria-hidden>
          {stats.map((s) => (
            <li key={s.key} data-week-stat={s.key} className="min-w-0 rounded-2xl bg-surface/70 hairline px-2 py-2.5 flex flex-col items-center text-center">
              <span className={`w-7 h-7 rounded-full grid place-items-center ${s.tone}`}>{s.icon}</span>
              <span className="mt-1 font-display font-extrabold text-[24px] leading-none tabular-nums">{s.n}</span>
              <span className="mt-1 text-[13px] leading-tight text-muted break-words">{s.label}</span>
            </li>
          ))}
        </ul>
      )}
      {zero && <p className="mt-3 text-[16px] font-display font-bold leading-snug" data-week-empty>{t('week.zero')}</p>}
      <p className="mt-2 text-[12px] text-muted leading-snug">{t('week.note')}</p>
    </section>
  );
}

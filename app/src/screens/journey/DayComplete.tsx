// The "Lesson Completed!" screen of a Journey day, shown right after the day finish call succeeded and BEFORE the detailed summary.
// Only the server's numbers are shown: XP = the sum of what the server credited for this day's answers in this tab plus the +20 of this finish,
// correct / accuracy / time only when the finish answer carried them, the streak from the progress the server just sent (refreshed by the caller).
// A row with nothing true to say is left out. No call to store.celebrate / addXp: XP is server truth.
import { motion, useReducedMotion } from 'framer-motion';
import { Award, Clock, Flame, Target, Zap } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { BoloReact } from '@/components/engage/BoloReact';
import { Burst } from '@/components/engage/Burst';
import { pickLine } from '@/components/engage/lines';
import { playResult } from '@/components/engage/sfx';
import { useET } from '@/components/engage/text';
import { Button, CountUp } from '@/components/ui';
import type { DayDoneOut } from '@/lib/learning/day';
import { useStore } from '@/lib/store';
import { gainedOf, readTrack } from './engage-state';
import { badgeName } from './reward-bits';

const COLORS = ['bg-mint', 'bg-amber', 'bg-cyan', 'bg-rose'];
/** A light confetti shower (transform + opacity only). Nothing is drawn with reduced motion. */
export function Confetti() {
  const reduce = useReducedMotion();
  const bits = useMemo(() => Array.from({ length: 22 }, (_, i) => ({ x: ((i * 37) % 100), d: 0.9 + ((i * 13) % 10) / 10, delay: (i % 7) * 0.08, r: (i % 2 ? 1 : -1) * (120 + i * 9), c: COLORS[i % COLORS.length] })), []);
  if (reduce) return null;
  return (
    <div aria-hidden data-testid="confetti" className="pointer-events-none absolute inset-x-0 top-0 h-[260px] overflow-hidden">
      {bits.map((b, i) => (
        <motion.span key={i} className={`absolute top-0 w-2 h-3 rounded-[2px] ${b.c}`} style={{ left: `${b.x}%` }}
          initial={{ y: -20, opacity: 1, rotate: 0 }} animate={{ y: 240, opacity: [1, 1, 0], rotate: b.r }} transition={{ duration: 1.6 + b.d, delay: b.delay, ease: 'easeIn' }} />
      ))}
    </div>
  );
}

export function DayComplete({ s, id, seq, onContinue }: { s: DayDoneOut; id: number; seq: number; onContinue: () => void }) {
  const et = useET();
  const streak = useStore((x) => x.streak);
  const [view, setView] = useState<'main' | 'review'>('main');
  const track = useMemo(() => readTrack(id, seq), [id, seq]);
  const acc = s.accuracy && Number.isFinite(s.accuracy.total) && s.accuracy.total > 0 ? s.accuracy : null;
  const perfect = !!acc && acc.correct === acc.total;
  const xp = track.gained + gainedOf(s.reward);
  const badges = [...new Set([...(s.reward?.badges ?? []), ...track.badges])];
  const line = useMemo(() => pickLine(perfect ? 'perfect' : 'done', et.lang), [perfect, et.lang]);
  const motive = ((Math.abs(seq) % 6) + 1) as 1 | 2 | 3 | 4 | 5 | 6;
  const secs = typeof s.seconds === 'number' && s.seconds > 0 ? Math.floor(s.seconds) : 0;
  useEffect(() => { playResult('finish'); }, []);

  if (view === 'review') {
    return (
      <div className="flex flex-col gap-4 pb-8" data-state="day-review" data-testid="day-review">
        <h1 className="font-display font-extrabold text-[22px] leading-tight [html[lang=hi]_&]:leading-[1.5]">{et('engage.done.reviewTitle')}</h1>
        <ul className="flex flex-col gap-3">
          {track.mistakes.map((m) => (
            <li key={m.exId} data-testid="review-item" className="glass rounded-[20px] p-4">
              <p className="font-display font-bold text-[16px] leading-snug [html[lang=hi]_&]:leading-[1.5]">{m.prompt}</p>
              <p className="text-[15px] text-mint font-semibold mt-1.5 leading-snug">{et('engage.done.reviewAnswer', { text: m.answer })}</p>
            </li>
          ))}
        </ul>
        <Button variant="soft" onClick={() => setView('main')} data-testid="review-back">{et('engage.done.reviewBack')}</Button>
      </div>
    );
  }

  const rows: { id: string; icon: JSX.Element; label: string; value: JSX.Element | string }[] = [];
  if (xp > 0) rows.push({ id: 'dc-xp', icon: <Zap size={18} aria-hidden />, label: et('engage.done.xpEarned'), value: <span data-value={xp}>{et('engage.done.xpGained', { n: xp })}</span> });
  if (acc) {
    rows.push({ id: 'dc-correct', icon: <Target size={18} aria-hidden />, label: et('engage.done.correctOf', { n: acc.correct, total: acc.total }), value: '' });
    rows.push({ id: 'dc-accuracy', icon: <Target size={18} aria-hidden />, label: et('engage.done.accuracy'), value: <span data-value={Math.round((acc.correct / acc.total) * 100)}><CountUp to={Math.round((acc.correct / acc.total) * 100)} suffix="%" /></span> });
  }
  if (secs) rows.push({ id: 'dc-time', icon: <Clock size={18} aria-hidden />, label: et('engage.done.time'), value: <span data-value={secs}>{et('engage.done.timeValue', { m: Math.floor(secs / 60), s: secs % 60 })}</span> });
  if (streak > 0) rows.push({ id: 'dc-streak', icon: <Flame size={18} aria-hidden />, label: et('engage.done.streakDays', { n: streak }), value: '' });

  return (
    <div className="relative flex flex-col gap-4 pb-8" data-state="day-complete" data-testid="day-complete" data-perfect={String(perfect)}>
      <Confetti />
      <div className="relative flex flex-col items-center gap-3 pt-6 text-center">
        <span className="relative inline-grid place-items-center"><BoloReact mood="proud" size={72} /><Burst radius={70} /></span>
        <h1 className="font-display font-extrabold text-[26px] leading-tight [html[lang=hi]_&]:leading-[1.5]" data-testid="dc-title">{perfect ? et('engage.done.titlePerfect') : et('engage.done.title')}</h1>
        <p className="text-[15px] text-ink/90 leading-snug [html[lang=hi]_&]:leading-[1.5] max-w-[300px]" data-testid="dc-bolo-line">{line}</p>
      </div>

      {rows.length > 0 && (
        <div className="glass rounded-[22px] p-4 flex flex-col gap-3" data-testid="dc-stats">
          {rows.map((r) => (
            <div key={r.id} data-testid={r.id} className="flex items-center gap-3 min-h-[28px]">
              <span className="text-amber shrink-0">{r.icon}</span>
              <span className="flex-1 min-w-0 text-[15px] font-semibold leading-snug [html[lang=hi]_&]:leading-[1.5]">{r.label}</span>
              {r.value !== '' && <span className="font-display font-extrabold text-[16px] tabular-nums">{r.value}</span>}
            </div>
          ))}
        </div>
      )}

      {badges.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="dc-badges">
          {badges.map((b) => (
            <span key={b} data-badge={b} className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-cyan/15 text-cyan font-bold text-[14px]"><Award aria-hidden size={16} strokeWidth={2.4} />{et('engage.done.badgeNamed', { name: badgeName(b, et) })}</span>
          ))}
        </div>
      )}
      {s.reward?.capped && <p data-testid="dc-capped" className="text-[14px] text-muted leading-snug">{et('engage.done.capped')}</p>}
      <p className="text-[15px] text-center text-muted leading-snug [html[lang=hi]_&]:leading-[1.5]" data-testid="dc-motive">{et(`engage.done.motive${motive}`)}</p>

      <Button onClick={onContinue} data-testid="dc-continue">{et('engage.done.continue')}</Button>
      {track.mistakes.length > 0 && <Button variant="soft" onClick={() => setView('review')} data-testid="dc-review">{et('engage.done.review')}</Button>}
    </div>
  );
}

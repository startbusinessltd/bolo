// The ONE journey card on Home (docs: "no change to existing screens beyond one Home entry"). It exists only when the server says programs are on
// (GET /api/features) and the account is an adult. Shows "Day X of N / Continue" when a path runs, "Start a learning path" when none does.
// States: loading (small skeleton), error (one line + retry), none, active, behind, paused, finished. Off = renders nothing.
import { motion } from 'framer-motion';
import { ChevronRight, CloudOff, Compass } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, Skeleton, spring } from '@/components/ui';
import { learningApi, problemOf, useLearningFlags, type CurrentAnswer, type Problem } from '@/lib/learning-api';
import { currentLevel, levelPct, nextPath, useLevels } from '@/lib/learning/levels';
import { useLT } from '@/lib/learning/text';
import { haptic, useStore } from '@/lib/store';
import { pathState, shownEnrollment } from './JourneyHome';

export function JourneyHomeCard() {
  const l = useLT();
  const navigate = useNavigate();
  const on = useLearningFlags((s) => s.features?.programs.on === true);
  const adult = useStore((s) => s.ageBand === '18+');
  const token = useStore((s) => !!s.token);
  const [cur, setCur] = useState<CurrentAnswer | null | undefined>(undefined);
  const [problem, setProblem] = useState<Problem | null>(null);
  useEffect(() => { void useLearningFlags.getState().load(); }, []);
  const show = on && adult && token;
  const load = useCallback(() => {
    setProblem(null);
    learningApi.current().then(setCur, (e) => { setProblem(problemOf(e)); setCur(null); });
  }, []);
  useEffect(() => { if (show) load(); }, [show, load]);
  // level plans: a running path shows the current level; 404 on GET levels keeps the day card below
  const run = show && !problem ? shownEnrollment(cur).e : null;
  const running = !!run && (run.status === 'active') && pathState(run) !== 'finished';
  const lv = useLevels(l.lang, running ? run.id : 0);
  const level = running && lv.state === 'on' && lv.data ? currentLevel(lv.data) : null;
  if (!show) return null;

  const go = () => { haptic(); navigate(level ? nextPath(lv.data!, level.n) : '/journey'); };
  const shell = 'relative overflow-hidden w-full rounded-[26px] px-3.5 py-3 flex items-center gap-3 text-left hairline shadow-[var(--card-shadow)]';
  const tint = { background: 'linear-gradient(135deg, rgb(var(--amber) / 0.16), rgb(var(--surface)) 70%)' };

  if (cur === undefined || (running && lv.state === 'loading')) return <div data-journey-card="loading" role="status" aria-label={l('learning.common.loading')}><Skeleton className="h-[84px] w-full" /></div>;
  if (problem) {
    return (
      <div data-journey-card="error" role="alert" className={shell} style={tint}>
        <span aria-hidden className="shrink-0 w-11 h-11 rounded-2xl bg-surface grid place-items-center text-amber"><CloudOff size={20} /></span>
        <span className="flex-1 min-w-0 text-[13px] leading-snug text-ink/90">{l(`learning.err.${problem}` as 'learning.err.other')}</span>
        <button onClick={load} className="shrink-0 min-h-[44px] px-3 text-[13px] font-display font-extrabold text-cyan">{l('learning.common.retry')}</button>
      </div>
    );
  }
  const { e } = shownEnrollment(cur);
  const state = pathState(e, !!(cur && 'catchupRequired' in cur && cur.catchupRequired));
  if (level) {
    const next = lv.data!.next?.type;
    const title = l('learning.lv.levelOf', { n: level.n, total: lv.data!.levels.length });
    const sub = next === 'checkpoint' ? l('learning.lv.card.checkpoint') : next === 'revision' ? l('learning.lv.card.revision') : next === 'done' ? l('learning.lv.card.done') : `${level.title} · ${l('learning.lv.progress', level.progress)}`;
    return (
      <motion.button whileTap={{ scale: 0.98 }} transition={spring} onClick={go} data-journey-card="active" data-level={level.n} aria-label={`${title}. ${sub}`} className={shell} style={tint}>
        <span aria-hidden className="shrink-0 w-[52px] h-[52px] rounded-[18px] bg-surface grid place-items-center text-amber shadow-[var(--card-shadow)]"><Compass size={26} /></span>
        <span className="flex-1 min-w-0">
          <span className="block text-[11px] font-extrabold tracking-[0.08em] uppercase text-amber truncate">{l('learning.card.eyebrow')}</span>
          <span className="block font-display font-extrabold text-[17px] leading-tight">{title}</span>
          <span className="block mt-0.5 text-[13px] text-muted leading-snug line-clamp-2">{sub}</span>
          <Bar value={levelPct(level)} color="rgb(var(--mint))" className="mt-2 !h-2" />
        </span>
        <span className="shrink-0 px-3 h-9 rounded-full grad-btn grid place-items-center text-[13px] font-display font-extrabold">{l('learning.card.continue')}</span>
      </motion.button>
    );
  }
  const title = state === 'none' || !e ? l('learning.card.startTitle')
    : state === 'paused' ? l('learning.card.paused') : state === 'finished' ? l('learning.card.finished') : l('learning.card.dayTitle', { n: e.todaySeq ?? e.learningDaysDone, total: e.daysTotal });
  const sub = state === 'none' || !e ? l('learning.card.startSub') : state === 'paused' ? l('learning.card.pausedSub') : state === 'finished' ? l('learning.card.finishedSub')
    : state === 'behind' ? l('learning.card.behind', { n: e.behind }) : l('learning.card.todaySub');
  const cta = state === 'none' ? '' : state === 'active' || state === 'behind' ? l('learning.card.continue') : '';
  return (
    <motion.button whileTap={{ scale: 0.98 }} transition={spring} onClick={go} data-journey-card={state} aria-label={`${title}. ${sub}`} className={shell} style={tint}>
      <span aria-hidden className="shrink-0 w-[52px] h-[52px] rounded-[18px] bg-surface grid place-items-center text-amber shadow-[var(--card-shadow)]"><Compass size={26} /></span>
      <span className="flex-1 min-w-0">
        <span className="block text-[11px] font-extrabold tracking-[0.08em] uppercase text-amber truncate">{l('learning.card.eyebrow')}</span>
        <span className="block font-display font-extrabold text-[17px] leading-tight">{title}</span>
        <span className="block mt-0.5 text-[13px] text-muted leading-snug line-clamp-2">{sub}</span>
        {e && state !== 'none' && <Bar value={e.daysTotal ? (e.learningDaysDone / e.daysTotal) * 100 : 0} color="rgb(var(--mint))" className="mt-2 !h-2" />}
      </span>
      {cta ? <span className="shrink-0 px-3 h-9 rounded-full grad-btn grid place-items-center text-[13px] font-display font-extrabold">{cta}</span> : <ChevronRight size={20} className="text-dim shrink-0" aria-hidden />}
    </motion.button>
  );
}
export default JourneyHomeCard;

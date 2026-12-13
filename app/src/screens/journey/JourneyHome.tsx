// /journey: the learner's path at a glance. States: loading, error, no path (start card), active (today's lesson), behind, paused, finished.
import { motion } from 'framer-motion';
import { CalendarClock, ChevronRight, Compass, Flag, Map as MapIcon, PauseCircle, Play, Settings2, Sparkles, UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, Button, Card, Eyebrow, item, stagger } from '@/components/ui';
import { learningApi, type CurrentAnswer, type Enrollment } from '@/lib/learning-api';
import { currentLevel, levelPct, nextPath, useLevels } from '@/lib/learning/levels';
import { dayLabel, useLT } from '@/lib/learning/text';
import { haptic } from '@/lib/store';
import { ErrorCard, Frame, Loading, useLoad } from './parts';

/** What the card shows for an enrollment. `finished` = the path is over (completed) or every day is done. */
export type PathState = 'none' | 'active' | 'behind' | 'paused' | 'finished';
export function pathState(e: Enrollment | null, catchupRequired = false): PathState {
  if (!e) return 'none';
  if (e.status === 'paused') return 'paused';
  if (e.status === 'completed' || (e.todaySeq === null && e.learningDaysDone >= e.daysTotal && e.daysTotal > 0)) return 'finished';
  if (e.status !== 'active') return 'none';
  return e.behind >= 2 || catchupRequired ? 'behind' : 'active';
}

/**
 * GET /api/enrollments/current answers only an active or paused path; a finished one comes as `lastCompleted`. When there is no running path and a finished one
 * exists, the card shows the finished state (with the report) instead of "start a path". Returns the enrollment to show and whether it is the finished one.
 */
export function shownEnrollment(cur: CurrentAnswer | null | undefined): { e: Enrollment | null; finishedOnly: boolean } {
  if (!cur) return { e: null, finishedOnly: false };
  if (cur.enrollment) return { e: cur.enrollment, finishedOnly: false };
  const c = cur.lastCompleted;
  if (!c) return { e: null, finishedOnly: false };
  return { e: { id: c.id, programCode: c.programCode, status: 'completed', startedOn: '', plannedEnd: (c.completedAt ?? '').slice(0, 10), extensionDays: 0, learningDaysDone: c.learningDaysDone, daysTotal: c.daysTotal, behind: 0, todaySeq: null, version: 0 }, finishedOnly: true };
}

export default function JourneyHome() {
  const l = useLT();
  const navigate = useNavigate();
  const cur = useLoad(() => learningApi.current());
  const go = (to: string) => { haptic(); navigate(to); };
  const { e, finishedOnly } = shownEnrollment(cur.data);
  const dayState = pathState(e, !!(cur.data && 'catchupRequired' in cur.data && cur.data.catchupRequired));
  // level plans: no 'days behind' and no day of the calendar; Continue follows the server's next step. 404 on GET levels = as before.
  const running = !!e && (dayState === 'active' || dayState === 'behind');
  const lv = useLevels(l.lang, running ? e.id : 0);
  const level = running && lv.state === 'on' && lv.data ? currentLevel(lv.data) : null;
  const state = level ? 'active' : dayState;

  return (
    <Frame title={l('learning.home.title')} back={() => navigate('/home', { replace: true })}>
      {(cur.loading && !cur.data) || (running && lv.state === 'loading') ? <Loading label={l('learning.home.loadingLabel')} />
        : cur.error ? <ErrorCard problem={cur.error} onRetry={cur.reload} />
        : (
          <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-sec pt-1 pb-4" data-journey-state={state}>
            {state === 'none' || !e ? (
              <motion.div variants={item}>
                <Card className="flex flex-col gap-3 text-left" data-testid="journey-none">
                  <span className="w-12 h-12 rounded-2xl grid place-items-center bg-cyan/10 text-cyan"><Compass size={24} aria-hidden /></span>
                  <h2 className="font-display font-extrabold text-[22px] leading-tight">{l('learning.home.noneTitle')}</h2>
                  <p className="text-[15px] text-muted leading-snug">{l('learning.home.noneBody')}</p>
                  <Button icon={<Play size={18} fill="currentColor" />} onClick={() => go('/journey/start')} data-testid="journey-start">{l('learning.home.startBtn')}</Button>
                  <button onClick={() => go('/journey/start')} className="min-h-[44px] text-[15px] font-display font-bold text-cyan">{l('learning.home.notSure')}</button>
                </Card>
              </motion.div>
            ) : (
              <>
                <motion.div variants={item}>
                  <Card className="flex flex-col gap-3" data-testid="journey-active">
                    <Eyebrow>{l('learning.home.activeEyebrow')}</Eyebrow>
                    <h2 className="font-display font-extrabold text-[22px] leading-tight">
                      {level ? l('learning.lv.levelOf', { n: level.n, total: lv.data!.levels.length }) : state === 'finished' ? l('learning.home.finishedTitle') : state === 'paused' ? l('learning.home.pausedTitle') : l('learning.common.dayOf', { n: e.todaySeq ?? e.learningDaysDone, total: e.daysTotal })}
                    </h2>
                    {level && <p className="font-display font-bold text-[15px] leading-snug -mt-1.5" data-testid="journey-level-title">{level.title}</p>}
                    <div className="flex items-center gap-3">
                      <Bar value={level ? levelPct(level) : e.daysTotal ? (e.learningDaysDone / e.daysTotal) * 100 : 0} color="rgb(var(--mint))" className="flex-1" />
                      <span className="text-[13px] font-bold text-muted tabular-nums whitespace-nowrap">{level ? l('learning.lv.progress', level.progress) : l('learning.home.progress', { done: e.learningDaysDone, total: e.daysTotal })}</span>
                    </div>
                    {!!e.plannedEnd && <p className="text-[13px] text-muted flex items-center gap-1.5"><CalendarClock size={15} aria-hidden />{l('learning.home.endDate', { date: dayLabel(e.plannedEnd, l.lang) })}</p>}
                    {state === 'finished' && <p className="text-[15px] text-ink/90 leading-snug">{l('learning.home.finishedBody')}</p>}
                    {state === 'paused' && <p className="text-[15px] text-ink/90 leading-snug">{l('learning.home.pausedBody')}</p>}
                    {state === 'behind' && (
                      <div role="status" className="rounded-2xl bg-amber/10 border border-amber/40 p-3" data-testid="journey-behind">
                        <div className="font-display font-extrabold text-[15px] text-amber">{l('learning.home.behindTitle', { n: e.behind })}</div>
                        <p className="text-[14px] text-ink/85 mt-1 leading-snug">{l('learning.home.behindBody')}</p>
                      </div>
                    )}
                    {level && <Button icon={<Play size={18} fill="currentColor" />} onClick={() => go(nextPath(lv.data!, level.n))} data-testid="journey-continue">{l('learning.lv.continue')}</Button>}
                    {!level && state === 'active' && e.todaySeq !== null && <Button icon={<Play size={18} fill="currentColor" />} onClick={() => go(`/journey/day/${e.todaySeq}`)} data-testid="journey-today">{l('learning.home.todayBtn')}</Button>}
                    {state === 'behind' && <Button icon={<Flag size={18} />} onClick={() => go('/journey/catchup')}>{l('learning.home.behindBtn')}</Button>}
                    {state === 'paused' && <Button icon={<Play size={18} fill="currentColor" />} onClick={() => go('/journey/manage')}>{l('learning.home.resumeBtn')}</Button>}
                    {state === 'finished' && <Button icon={<Sparkles size={18} />} onClick={() => go(`/journey/report?e=${e.id}`)} data-testid="journey-report">{l('learning.home.reportBtn')}</Button>}
                  </Card>
                </motion.div>

                <motion.div variants={item} className="glass rounded-xl2 divide-y divide-ink/10">
                  {!finishedOnly && <Row icon={<MapIcon size={19} />} title={l(level ? 'learning.lv.seeAll' : 'learning.home.roadmapBtn')} onClick={() => go('/journey/roadmap')} testId="journey-roadmap" />}
                  {state === 'active' && (!!level || e.todaySeq !== null) && <Row icon={<Sparkles size={19} />} title={l('learning.home.whyBtn')} onClick={() => go('/journey/roadmap?why=1')} />}
                  {!finishedOnly && <Row icon={<Settings2 size={19} />} title={l('learning.home.manageBtn')} onClick={() => go('/journey/manage')} />}
                  {state !== 'finished' && <Row icon={<PauseCircle size={19} />} title={l('learning.home.switchBtn')} onClick={() => go('/journey/switch')} />}
                  <Row icon={<UserRound size={19} />} title={l('learning.home.learnerBtn')} onClick={() => go('/learner')} />
                  {state === 'finished' && <Row icon={<Play size={19} />} title={l('learning.home.newPathBtn')} onClick={() => go('/journey/start')} testId="journey-newpath" />}
                </motion.div>
              </>
            )}
          </motion.div>
        )}
    </Frame>
  );
}

function Row({ icon, title, onClick, testId }: { icon: ReactNode; title: string; onClick: () => void; testId?: string }) {
  return (
    <button onClick={onClick} data-testid={testId} className="w-full min-h-[56px] px-3 py-2 flex items-center gap-3 text-left active:bg-ink/[0.04]">
      <span aria-hidden className="w-10 h-10 shrink-0 rounded-xl grid place-items-center bg-cyan/10 text-cyan">{icon}</span>
      <span className="flex-1 min-w-0 font-display font-extrabold text-[15px] leading-tight">{title}</span>
      <ChevronRight size={18} className="text-dim shrink-0" aria-hidden />
    </button>
  );
}

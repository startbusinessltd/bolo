// /journey/choose: compare the 20, 30 and 45 day paths, see the recommendation with its reason, choose, start. The 30-day path carries the
// server's RECOMMENDED badge; "Not sure? Let Bolo recommend" asks the server again. Placement (skipped units) is shown for the 45-day path.
import { motion } from 'framer-motion';
import { Check, Clock, Flag, ListChecks, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui';
import {
  GOALS, LearningError, PROGRAM_CODES, learningApi, problemOf, type Goal, type Problem, type Program, type ProgramCode, type Recommendation,
} from '@/lib/learning-api';
import { dayLabel, useLT } from '@/lib/learning/text';
import { haptic } from '@/lib/store';
import { ErrorCard, Frame, Loading, draft } from './parts';

interface Loaded { programs: Program[]; rec: Recommendation | null; recProblem: Problem | null; goal: Goal; minutes: number; deadlineOn: string | null; lang: string; assessmentId: number | null }

export default function ProgramPicker() {
  const l = useLT();
  const navigate = useNavigate();
  const [data, setData] = useState<Loaded | null>(null);
  const [state, setState] = useState<'loading' | 'error' | 'setup' | 'ready'>('loading');
  const [problem, setProblem] = useState<Problem>('other');
  const [sel, setSel] = useState<ProgramCode | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [err, setErr] = useState<{ problem: Problem; code: string; enrollmentId?: number } | null>(null);
  const [asking, setAsking] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const topRef = useRef<HTMLDivElement>(null);

  /** The answers of the setup: this tab's draft first, then what the server already has in the learner profile. */
  const load = useCallback(async () => {
    setState('loading'); setErr(null);
    try {
      const d = draft.get();
      let goal: Goal | '' = d?.goal ?? ''; let minutes = d?.minutes ?? null; let deadlineOn = d?.deadlineOn ?? null; let lang = d?.lang ?? '';
      if (!goal || !minutes || !lang) {
        const p = (await learningApi.profile()).profile;
        goal = goal || (GOALS.includes(p.goal) ? p.goal : ''); minutes = minutes ?? p.minutesPerDay; lang = lang || p.targetLang || 'en'; deadlineOn = deadlineOn ?? p.deadlineOn;
        if (!minutes) { if (alive.current) setState('setup'); return; }
      }
      if (!goal) { if (alive.current) setState('setup'); return; }
      const assessmentId = d && (d.assessmentStatus === 'scored' || d.assessmentStatus === 'partial') ? d.assessmentId : null;
      const programs = (await learningApi.programs(lang)).programs.slice().sort((a, b) => a.durationDays - b.durationDays);
      let rec: Recommendation | null = null; let recProblem: Problem | null = null;
      if (programs.length) {
        try { rec = await learningApi.recommend({ lang, goal, minutesPerDay: minutes, ...(deadlineOn ? { deadlineOn } : {}), ...(assessmentId ? { assessmentId } : {}) }); }
        catch (e) { recProblem = problemOf(e); }
      }
      if (!alive.current) return;
      setData({ programs, rec, recProblem, goal, minutes, deadlineOn, lang, assessmentId });
      setSel(rec?.programCode ?? programs.find((p) => p.badge === 'RECOMMENDED')?.code ?? programs[0]?.code ?? null);
      setState('ready');
    } catch (e) { if (alive.current) { setProblem(problemOf(e)); setState('error'); } }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const askAgain = async () => {
    if (!data || asking) return;
    setAsking(true);
    try {
      const rec = await learningApi.recommend({ lang: data.lang, goal: data.goal, minutesPerDay: data.minutes, ...(data.deadlineOn ? { deadlineOn: data.deadlineOn } : {}), ...(data.assessmentId ? { assessmentId: data.assessmentId } : {}) });
      if (!alive.current) return;
      setData({ ...data, rec, recProblem: null }); setSel(rec.programCode); topRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } catch (e) { if (alive.current) setData({ ...data, recProblem: problemOf(e) }); } finally { if (alive.current) setAsking(false); }
  };

  const enroll = async () => {
    if (!data || !sel || enrolling) return;
    setEnrolling(true); setErr(null);
    const rec = data.rec;
    try {
      await learningApi.enroll({
        lang: data.lang, programCode: sel, goal: data.goal, minutesPerDay: data.minutes, ...(data.deadlineOn ? { deadlineOn: data.deadlineOn } : {}),
        ...(data.assessmentId ? { initialAssessmentId: data.assessmentId } : {}), startOn: 'today',
        recommendation: rec ? { ruleId: rec.ruleId, recommended: rec.programCode } : { ruleId: 'MANUAL', recommended: sel },
      });
      if (!alive.current) return;
      draft.clear(); haptic(20); navigate('/journey/roadmap', { replace: true });
    } catch (e) {
      if (!alive.current) return;
      const code = e instanceof LearningError ? e.code : '';
      setErr({ problem: problemOf(e), code, enrollmentId: e instanceof LearningError ? Number(e.extra.enrollmentId) || undefined : undefined });
    } finally { if (alive.current) setEnrolling(false); }
  };

  const recCode = data?.rec?.programCode ?? null;
  const reasonKeys = useMemo(() => (data?.rec ? [data.rec.reasonKey, ...(data.rec.explain ?? []).filter((k) => k !== data.rec?.reasonKey)] : []), [data?.rec]);
  const placement = data?.rec?.placementPreview?.creditedUnits ?? [];

  const footer = state === 'ready' && data?.programs.length ? (
    <div className="flex flex-col gap-2">
      <Button disabled={!sel || enrolling} onClick={() => void enroll()} data-testid="confirm-path">{enrolling ? l('learning.pick.enrolling') : l('learning.pick.confirm')}</Button>
    </div>
  ) : undefined;

  return (
    <Frame title={l('learning.pick.title')} footer={footer}>
      <div ref={topRef} />
      {state === 'loading' ? <Loading label={l('learning.pick.loading')} />
        : state === 'error' ? <ErrorCard problem={problem} onRetry={() => void load()} />
        : state === 'setup' ? (
          <div role="status" data-state="setup" className="flex flex-col items-center text-center gap-3 py-6">
            <p className="text-[15px] max-w-[300px]">{l('learning.pick.needSetup')}</p>
            <Button className="!w-auto" onClick={() => navigate('/journey/start', { replace: true })}>{l('learning.pick.setup')}</Button>
          </div>
        ) : !data || !data.programs.length ? (
          <div role="status" data-state="empty" className="flex flex-col items-center text-center gap-3 py-6">
            <p className="text-[15px] max-w-[300px]">{l('learning.pick.empty')}</p>
            <Button variant="soft" className="!w-auto" onClick={() => navigate('/journey/start', { replace: true })}>{l('learning.pick.setup')}</Button>
          </div>
        ) : (
          <div className="flex flex-col gap-sec pb-4" data-state="ready" data-recommended={recCode ?? ''}>
            <p className="text-[15px] text-muted leading-snug">{l('learning.pick.sub')}</p>

            {data.rec ? (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-[22px] p-card bg-cyan/10 border border-cyan/50" data-testid="recommendation">
                <div className="flex items-center gap-2 text-[12px] font-extrabold tracking-[0.08em] text-cyan"><Sparkles size={15} aria-hidden />{l('learning.pick.recommended')}</div>
                <div className="font-display font-extrabold text-[20px] mt-1">{data.programs.find((p) => p.code === data.rec?.programCode)?.label ?? data.rec.programCode}</div>
                <div className="mt-1 text-[13px] font-bold text-muted">{l('learning.pick.why')}</div>
                <ul className="mt-1 flex flex-col gap-1.5 text-[14px] leading-snug text-ink/90">
                  {reasonKeys.map((k) => <li key={k} data-reason={k}>{l.server(k, undefined, 'learning.adj.unknown')}</li>)}
                </ul>
                {data.rec.noStartingPoint && <p className="mt-2 text-[13px] text-amber" data-testid="no-start">{l('learning.pick.noStart')}</p>}
              </motion.div>
            ) : data.recProblem ? (
              <ErrorCard problem={data.recProblem} onRetry={() => void askAgain()} />
            ) : null}

            <div className="flex flex-col gap-3" role="radiogroup" aria-label={l('learning.pick.compare')}>
              {PROGRAM_CODES.map((c) => data.programs.find((p) => p.code === c)).filter((p): p is Program => !!p).map((p) => {
                const on = sel === p.code; const isRec = recCode === p.code;
                const alt = data.rec?.alternatives.find((a) => a.programCode === p.code);
                return (
                  <button key={p.code} role="radio" aria-checked={on} data-program={p.code} onClick={() => { haptic(); setSel(p.code); }}
                    className={`w-full text-left rounded-[22px] p-card flex flex-col gap-2 transition-colors ${on ? 'bg-cyan/10 border-2 border-cyan' : 'glass border-2 border-transparent'}`}>
                    <span className="flex items-center gap-2 flex-wrap">
                      <span className="font-display font-extrabold text-[20px]">{l('learning.pick.daysLabel', { n: p.durationDays })}</span>
                      <span className={`px-2.5 h-6 rounded-full text-[12px] font-extrabold grid place-items-center ${p.badge === 'RECOMMENDED' ? 'bg-mint/20 text-mint' : 'bg-ink/10 text-ink/80'}`} data-badge={p.badge}>
                        {l(`learning.pick.badge.${p.badge}` as 'learning.pick.badge.RECOMMENDED')}
                      </span>
                      {isRec && <span className="px-2.5 h-6 rounded-full text-[12px] font-extrabold grid place-items-center bg-cyan/20 text-cyan" data-for-you>{l('learning.pick.recommended')}</span>}
                      {on && <Check size={20} className="ml-auto text-cyan" aria-label={l('learning.pick.chosen')} />}
                    </span>
                    <span className="text-[14px] text-ink/90 leading-snug">{p.goalText}</span>
                    <span className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
                      <span className="inline-flex items-center gap-1.5"><Clock size={14} aria-hidden />{l('learning.pick.minutesLabel', { n: p.dailyMinutes.target })}</span>
                      <span className="inline-flex items-center gap-1.5"><Flag size={14} aria-hidden />{p.milestoneDays.length}</span>
                      <span className="inline-flex items-center gap-1.5"><ListChecks size={14} aria-hidden />{p.phases.length}</span>
                    </span>
                    <span className="text-[13px] text-muted leading-snug">{l(p.gating === 'hard' ? 'learning.pick.gating.hard' : 'learning.pick.gating.soft')}</span>
                    {alt && !isRec && <span className="text-[13px] text-cyan leading-snug">{l.server(alt.reasonKey, undefined, 'learning.adj.unknown')}</span>}
                    {p.code === 'p45' && placement.length > 0 && (
                      <span className="text-[13px] text-mint leading-snug" data-testid="placement">{l('learning.pick.credited', { units: placement.join(', ') })} {l('learning.pick.creditedNote')}</span>
                    )}
                  </button>
                );
              })}
            </div>

            {data.deadlineOn && <p className="text-[13px] text-muted text-center">{l('learning.deadline.picked', { date: dayLabel(data.deadlineOn, l.lang) })}</p>}

            {err && (
              <div role="alert" data-state="enroll-error" data-code={err.code} className="rounded-[20px] p-card bg-rose/10 border border-rose/40 flex flex-col gap-2">
                <p className="text-[14px]">{err.code === 'ACTIVE_EXISTS' ? l('learning.pick.activeExists') : err.code === 'GOAL_BAD' ? l('learning.pick.goalBad') : l(`learning.err.${err.problem}` as 'learning.err.other')}</p>
                {err.code === 'ACTIVE_EXISTS' && <Button variant="soft" onClick={() => navigate('/journey', { replace: true })}>{l('learning.pick.openCurrent')}</Button>}
                {err.code === 'GOAL_BAD' && <Button variant="soft" onClick={() => navigate('/journey/start', { replace: true })}>{l('learning.pick.setup')}</Button>}
                {err.code !== 'ACTIVE_EXISTS' && err.code !== 'GOAL_BAD' && <Button variant="soft" onClick={() => void enroll()}>{l('learning.common.retry')}</Button>}
              </div>
            )}
          </div>
        )}
    </Frame>
  );
}

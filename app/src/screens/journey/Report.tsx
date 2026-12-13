// /journey/report: your summary of a finished (or running) path. Built by the server from stored numbers only. Honest wording: levels are estimates, no
// certificate, no pass/fail ("reached the target" or "not yet"). `GET /api/enrollments/:id/report` may answer 202 {status:'pending'} while it is built:
// the screen waits and asks again. If the written part (AI) is not available the numbers are still complete and a "try again" button is shown.
// Real answers: 200 report, 202 pending, 404 NO_REPORT (the path is not finished: a kind "your summary appears when you finish" line). `?e=<id>` opens a
// finished path (the final check sends the learner here); without it the newest finished path (GET /enrollments/current lastCompleted) or the running one.
// `?period=w1..w9` shows the summary of one week (GET report?period=).
import { RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Card } from '@/components/ui';
import { learningApi, SKILLS, useLearningFlags, type ReportPayload, type WeeklyReport } from '@/lib/learning-api';
import { dayProblem, isNoReport, isNotThere, patternName, useUnitNames, useWhere } from '@/lib/learning/day';
import { dayLabel, useLT } from '@/lib/learning/text';
import { Note, StrengthChip } from './day-parts';
import { ErrorCard, Frame, Loading } from './parts';

export default function Report() {
  const l = useLT();
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const w = useWhere();
  const forced = Number(sp.get('e')) || 0;
  const period = /^w[1-9]$/.test(sp.get('period') ?? '') ? (sp.get('period') as string) : '';
  const id = forced || w.lastCompleted?.id || w.where?.enrollment.id || 0;
  const unitName = useUnitNames(id);
  const flags = useLearningFlags((s) => s.features);
  const [rep, setRep] = useState<ReportPayload | null>(null);
  const [week, setWeek] = useState<WeeklyReport | null>(null);
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<ReturnType<typeof dayProblem> | 'off' | 'none' | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { void useLearningFlags.getState().load(); }, []);

  const load = useCallback(async (tries = 0) => {
    if (!id) return;
    setLoading(true); setErr(null);
    try {
      if (period) { const wk = await learningApi.weeklyReport(id, period); if (alive.current) setWeek(wk); return; }
      const r = await learningApi.report(id);
      if (!alive.current) return;
      if ('status' in r && r.status === 'pending') {
        setPending(true);
        if (tries < 8) window.setTimeout(() => { if (alive.current) void load(tries + 1); }, 2500);
        return;
      }
      setPending(false); setRep(r as ReportPayload);
    } catch (e) { if (alive.current) setErr(isNoReport(e) ? 'none' : isNotThere(e) ? 'off' : dayProblem(e)); }
    finally { if (alive.current) setLoading(false); }
  }, [id, period]);
  useEffect(() => { void load(); }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    try { const r = await learningApi.refreshReport(id); if (!('status' in r)) setRep(r as ReportPayload); else await load(); } catch { /* the card stays as it is */ } finally { setRefreshing(false); }
  };

  const noPath = !forced && w.none && !w.lastCompleted;
  let body;
  if (w.loading && !forced) body = <Loading />;
  else if (w.error && !forced) body = <ErrorCard problem={w.error} onRetry={w.reload} />;
  else if (noPath) body = <div data-state="empty"><Note testId="no-path">{l('learning.dayx.noPath')}<Button className="mt-3" onClick={() => navigate('/journey/start')}>{l('learning.home.startBtn')}</Button></Note></div>;
  else if (err === 'off') body = <div data-state="off-route"><Note tone="info" testId="report-off" title={l('learning.stub.title')}>{l('learning.dayx.rep.notAvailable')}</Note></div>;
  else if (err === 'none') body = <div data-state="none"><Note tone="info" testId="report-none">{l('learning.dayx.rep.none')}</Note><Button className="mt-3" onClick={() => navigate('/journey', { replace: true })}>{l('learning.dayx.sum.home')}</Button></div>;
  else if (err) body = <ErrorCard problem={err === 'daily' ? 'rate' : (err as 'other')} onRetry={() => void load()} />;
  else if (week) body = <WeekView wk={week} unitName={unitName} onHome={() => navigate('/journey', { replace: true })} />;
  else if (pending && !rep) body = <div data-state="pending" role="status"><Loading label={l('learning.report.pending')} /><p className="text-center text-muted mt-3">{l('learning.report.pending')}</p></div>;
  else if (rep) {
    const reached = rep.result === 'target_reached';
    const nameOf = (u: string) => unitName(u);
    body = (
      <div className="flex flex-col gap-sec pb-4" data-state="ready" data-result={rep.result}>
        <div>
          <h1 className="font-display font-extrabold text-[24px] leading-tight">{l('learning.report.title')}</h1>
          <p className="text-[13px] text-muted mt-1">{l('learning.report.days', { n: rep.enrollment.daysDone, m: rep.enrollment.extensionDays })} · {l('learning.report.minutes', { n: rep.enrollment.minutesTotal })}</p>
        </div>
        {rep.result && <Note tone={reached ? 'good' : 'info'} testId="report-result">{l(`learning.report.result.${rep.result}` as 'learning.report.result.not_yet')}</Note>}

        <Card className="flex flex-col gap-3" data-testid="report-skills">
          <div className="flex items-baseline justify-between gap-2">
            <div className="font-display font-extrabold text-[15px]">{l('learning.assess.skillsTitle')}</div>
            {rep.final?.band && <span className="text-[13px] text-muted">{l('learning.common.estimated')}: <b data-testid="report-band">{rep.final.band}</b></span>}
          </div>
          {!rep.initial && <p className="text-[13px] text-muted" data-testid="no-initial">{l('learning.report.noInitial')}</p>}
          {SKILLS.map((k) => {
            const fin = rep.final?.skills?.[k]; const ini = rep.initial?.skills?.[k]; const ch = rep.change?.[k];
            return (
              <div key={k} className="flex items-center gap-2" data-skill={k}>
                <span className="flex-1 text-[15px] font-semibold">{l(`learning.skill.${k}` as 'learning.skill.speaking')}</span>
                {rep.initial && typeof ini === 'number' && typeof ch === 'number' && <span className="text-[13px] text-muted">{ch > 0 ? l('learning.dayx.sum.up') : l('learning.dayx.sum.steady')}</span>}
                <StrengthChip value={typeof fin === 'number' ? fin : null} />
              </div>
            );
          })}
          <p className="text-[12.5px] text-muted" data-testid="report-disclaimer">{l('learning.report.estimate_note')}</p>
        </Card>

        {!!rep.topics.strong.length && <Card data-testid="report-strong"><div className="font-display font-extrabold text-[15px] mb-1.5">{l('learning.report.strong')}</div><ul className="text-[15px] flex flex-col gap-1">{rep.topics.strong.map((t) => <li key={t.unit}>{nameOf(t.unit)}</li>)}</ul></Card>}
        {!!rep.topics.weak.length && <Card data-testid="report-weak"><div className="font-display font-extrabold text-[15px] mb-1.5">{l('learning.report.weak')}</div><ul className="text-[15px] flex flex-col gap-1">{rep.topics.weak.map((t) => <li key={t.unit}>{nameOf(t.unit)}</li>)}</ul></Card>}
        {!!rep.patterns.length && (
          <Card data-testid="report-patterns"><div className="font-display font-extrabold text-[15px] mb-1.5">{l('learning.report.patterns')}</div>
            <ul className="text-[15px] flex flex-col gap-1">{rep.patterns.map((p) => { const n = patternName(p.key); return <li key={p.key}>{l(`learning.dayx.pat.${n.kind}` as 'learning.dayx.pat.gram', { name: n.name })} <span className="text-[13px] text-muted">({l(`learning.dayx.trend.${p.trend === 'down' || p.trend === 'up' ? p.trend : 'flat'}` as 'learning.dayx.trend.flat')})</span></li>; })}</ul></Card>
        )}
        <p className="text-[14px] text-muted" data-testid="report-streak">{l('learning.report.streak', { n: rep.streak.daysDone, longest: rep.streak.longest })}{rep.enrollment.completedOn ? ` · ${dayLabel(rep.enrollment.completedOn, l.lang)}` : ''}</p>

        <Card data-testid="report-summary">
          {rep.summary.state === 'ai' && rep.summary.text
            ? <p className="text-[15px] leading-snug [html[lang=hi]_&]:leading-[1.6]">{rep.summary.text}</p>
            : <><p className="text-[14px] text-muted leading-snug">{l('learning.report.summaryUnavailable')}</p>
              <Button variant="soft" className="mt-2" icon={<RotateCcw size={16} />} disabled={refreshing} onClick={() => void refresh()} data-testid="report-refresh">{l('learning.report.refresh')}</Button></>}
        </Card>

        {!!rep.nextSteps.length && (
          <div className="flex flex-col gap-2.5" data-testid="report-next">
            <div className="font-display font-extrabold text-[16px]">{l('learning.report.next')}</div>
            {rep.nextSteps.map((s, k) => {
              const to = s.kind === 'revise_unit' ? '/journey/revision' : s.kind === 'start_path' ? '/journey/start' : s.kind === 'try_exchange' ? '/exchange' : '/camera';
              if (s.kind === 'try_exchange' && !flags?.exchange.on) return null;
              if (s.kind === 'try_vision' && !(flags?.vision.on && flags.vision.provider === 'ready')) return null;
              return <Button key={`${s.kind}-${k}`} variant={k === 0 ? 'primary' : 'soft'} onClick={() => navigate(to)}>{l(`learning.report.next.${s.kind}` as 'learning.report.next.revise_unit', { unit: s.unit ? nameOf(s.unit) : '', program: s.program ? l('learning.dayx.pathName', { n: s.program.replace('p', '') }) : '' })}</Button>;
            })}
          </div>
        )}
        <Button variant="ghost" onClick={() => navigate('/journey', { replace: true })}>{l('learning.dayx.sum.home')}</Button>
      </div>
    );
  } else body = loading ? <Loading /> : <Loading />;
  return <Frame title={l('learning.report.title')} back={() => navigate('/journey', { replace: true })}>{body}</Frame>;
}

/** The summary of one week: days done, skills in plain words, topics that need a little more time, words due. Built by the server from stored rows. */
function WeekView({ wk, unitName, onHome }: { wk: WeeklyReport; unitName: (u: string) => string; onHome: () => void }) {
  const l = useLT();
  const n = Number(wk.period.slice(1));
  return (
    <div className="flex flex-col gap-sec pb-4" data-state="week" data-period={wk.period}>
      <div>
        <h1 className="font-display font-extrabold text-[24px] leading-tight" data-testid="week-title">{l('learning.dayx.rep.weekTitle', { n })}</h1>
        <p className="text-[13px] text-muted mt-1" data-testid="week-days">{l('learning.dayx.rep.weekDays', { from: wk.enrollment.fromDay, to: wk.enrollment.toDay, done: wk.enrollment.daysDone })}</p>
      </div>
      {wk.skills && SKILLS.some((k) => typeof wk.skills?.[k] === 'number') && (
        <Card className="flex flex-col gap-3" data-testid="week-skills">
          <div className="font-display font-extrabold text-[15px]">{l('learning.assess.skillsTitle')}</div>
          {SKILLS.map((k) => (typeof wk.skills?.[k] === 'number' ? <div key={k} className="flex items-center gap-2" data-skill={k}><span className="flex-1 text-[15px] font-semibold">{l(`learning.skill.${k}` as 'learning.skill.speaking')}</span><StrengthChip value={wk.skills[k] as number} /></div> : null))}
          <p className="text-[12.5px] text-muted">{l('learning.report.estimate_note')}</p>
        </Card>
      )}
      {!!wk.weakUnits.length && <Card data-testid="week-weak"><div className="font-display font-extrabold text-[15px] mb-1.5">{l('learning.dayx.rep.weekWeak')}</div><ul className="text-[15px] flex flex-col gap-1">{wk.weakUnits.map((t) => <li key={t.unit}>{unitName(t.unit)}</li>)}</ul></Card>}
      {wk.revisionDue > 0 && <p className="text-[14px] text-muted" data-testid="week-due">{l('learning.dayx.rep.weekRevise', { n: wk.revisionDue })}</p>}
      <Button variant="ghost" onClick={onHome}>{l('learning.dayx.sum.home')}</Button>
    </div>
  );
}

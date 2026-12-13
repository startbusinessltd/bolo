// /journey/milestone/:key: a checkpoint, listening check, stage test, final check or the 5-minute check after a long break ("mini").
// Honest wording: the result is shown per skill as Strong / OK / Needs work and the target as "reached" or "not yet" - never pass or fail, never a grade.
// Real answers of POST milestones/:key/start (contract 8.2): 409 NOT_YET, STAGE_LOCKED, FINAL_NOT_READY, RETEST_LATER (with the time), ALREADY_DONE, PAUSED,
// NOT_ASSESSMENT; the quick check starts through POST /api/assessments (409 NOT_NOW when none is waiting). An older server (route missing) shows "not available yet".
import { Flag, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Card } from '@/components/ui';
import { learningApi, LearningError, SKILLS, type AssessItem, type AssessSubmit } from '@/lib/learning-api';
import { dayApi, dayProblem, isNotThere, useWhere } from '@/lib/learning/day';
import { dayLabel, useLT, type LKey } from '@/lib/learning/text';
import { AssessRunner } from './AssessRunner';
import { Note, StrengthChip } from './day-parts';
import { ErrorCard, Frame, Loading } from './parts';

const kindKey = (key: string): LKey => (key === 'mini' ? 'learning.dayx.ms.kind.mini' : key === 'final' ? 'learning.road.milestone.final' : key.startsWith('stage') ? 'learning.road.milestone.stage' : key.startsWith('lc') ? 'learning.road.milestone.listening_check' : 'learning.road.milestone.checkpoint');
type Start = { aid: number; items: AssessItem[]; total: number };

export default function Milestone() {
  const l = useLT();
  const navigate = useNavigate();
  const { key = '' } = useParams();
  const w = useWhere();
  const [phase, setPhase] = useState<'intro' | 'starting' | 'running' | 'result'>('intro');
  const [start, setStart] = useState<Start | null>(null);
  const [result, setResult] = useState<AssessSubmit | null>(null);
  const [block, setBlock] = useState<{ kind: 'notyet' | 'locked' | 'final' | 'missing' | 'off' | 'error' | 'daily' | 'later' | 'done' | 'paused' | 'normal' | 'nomini'; problem?: ReturnType<typeof dayProblem>; missing?: string[]; at?: string } | null>(null);
  const id = w.where?.enrollment.id ?? 0;
  const lang = w.where?.lang ?? 'en';
  const isMini = key === 'mini';

  const begin = async () => {
    if (!w.where) return;
    setPhase('starting'); setBlock(null);
    try {
      const s = isMini ? await dayApi.miniStart(id, lang) : await learningApi.startMilestone(id, key);
      const items = (s.items ?? []) as AssessItem[];
      setStart({ aid: s.assessmentId, items, total: s.total ?? items[0]?.total ?? items.length });
      setPhase('running');
    } catch (e) {
      setPhase('intro');
      const ex = e as LearningError;
      if (isNotThere(e)) setBlock({ kind: 'off' });
      else if (ex.code === 'NOT_YET') setBlock({ kind: 'notyet' });
      else if (ex.code === 'STAGE_LOCKED') setBlock({ kind: 'locked' });
      else if (ex.code === 'FINAL_NOT_READY') setBlock({ kind: 'final', missing: Array.isArray((ex.extra as { missing?: unknown }).missing) ? ((ex.extra as { missing: string[] }).missing) : [] });
      else if (ex.code === 'DAILY_LIMIT') setBlock({ kind: 'daily' });
      else if (ex.code === 'RETEST_LATER') setBlock({ kind: 'later', at: String((ex.extra as { availableAt?: string }).availableAt ?? '') });
      else if (ex.code === 'ALREADY_DONE') setBlock({ kind: 'done' });
      else if (ex.code === 'PAUSED') setBlock({ kind: 'paused' });
      else if (ex.code === 'NOT_ASSESSMENT') setBlock({ kind: 'normal' });
      else if (ex.code === 'NOT_NOW' && isMini) setBlock({ kind: 'nomini' });
      else setBlock({ kind: 'error', problem: dayProblem(e) });
    }
  };
  const submit = () => (isMini ? learningApi.submitAssessment(start!.aid) : learningApi.submitMilestone(id, key, start!.aid));
  const back = () => navigate('/journey', { replace: true });

  let body;
  if (w.loading) body = <Loading />;
  else if (w.error) body = <ErrorCard problem={w.error} onRetry={w.reload} />;
  else if (w.none) body = <Note testId="no-path">{l('learning.dayx.noPath')}<Button className="mt-3" onClick={back}>{l('learning.common.back')}</Button></Note>;
  else if (phase === 'starting') body = <Loading label={l('learning.dayx.ms.preparing')} />;
  else if (phase === 'running' && start) body = <AssessRunner aid={start.aid} items={start.items} total={start.total} lang={lang} submit={submit} onResult={(r) => { setResult(r); setPhase('result'); }} />;
  else if (phase === 'result' && result) body = <ResultView r={result} enrollmentId={id} onRetryMark={async () => { try { setResult(await submit()); } catch { /* the card stays */ } }} navigate={navigate} />;
  else {
    body = (
      <div className="flex flex-col gap-sec pb-4" data-state="intro" data-milestone={key}>
        <div className="flex items-center gap-3"><span className="w-12 h-12 rounded-2xl grid place-items-center bg-amber/15 text-amber"><Flag size={24} aria-hidden /></span>
          <h1 className="font-display font-extrabold text-[24px] leading-tight">{l(kindKey(key))}</h1></div>
        <p className="text-[15px] text-ink/90 leading-snug">{l('learning.milestone.intro')}</p>
        <p className="text-[14px] text-muted leading-snug">{l('learning.dayx.ms.noGrade')}</p>
        {block?.kind === 'off' && <Note tone="info" testId="ms-off" title={l('learning.stub.title')}>{l('learning.dayx.ms.notAvailable')}</Note>}
        {block?.kind === 'notyet' && <Note tone="info" testId="ms-notyet">{l('learning.milestone.notYet')}</Note>}
        {block?.kind === 'locked' && <Note tone="warn" testId="ms-locked">{l('learning.milestone.locked')}</Note>}
        {block?.kind === 'final' && <Note tone="info" testId="ms-final">{l('learning.dayx.ms.finalNotReady')}</Note>}
        {block?.kind === 'later' && <Note tone="info" testId="ms-later">{l('learning.dayx.ms.retestLater', { date: dayLabel(String(block.at ?? '').slice(0, 10), l.lang) })}</Note>}
        {block?.kind === 'done' && <Note tone="good" testId="ms-done">{l('learning.dayx.ms.alreadyDone')}</Note>}
        {block?.kind === 'paused' && <Note tone="info" testId="ms-paused">{l('learning.dayx.ms.paused')}</Note>}
        {block?.kind === 'normal' && <Note tone="info" testId="ms-normal">{l('learning.dayx.ms.notAssessment')}</Note>}
        {block?.kind === 'nomini' && <Note tone="info" testId="ms-nomini">{l('learning.dayx.ms.noMini')}</Note>}
        {block?.kind === 'daily' && <Note tone="warn" role="alert" testId="ms-daily" title={l('learning.dayx.err.dailyTitle')}>{l('learning.dayx.err.daily')}</Note>}
        {block?.kind === 'error' && <ErrorCard problem={block.problem === 'daily' ? 'rate' : (block.problem as 'other')} onRetry={() => void begin()} />}
        <Button onClick={() => void begin()} data-testid="ms-start">{l('learning.milestone.start')}</Button>
        <Button variant="ghost" onClick={back}>{l('learning.dayx.sum.home')}</Button>
      </div>
    );
  }
  return <Frame title={l(kindKey(key))} back={back}>{body}</Frame>;
}

function ResultView({ r, enrollmentId, onRetryMark, navigate }: { r: AssessSubmit; enrollmentId: number; onRetryMark: () => void; navigate: (to: string, o?: { replace?: boolean }) => void }) {
  const l = useLT();
  const partial = r.status === 'partial';
  const reached = r.passed === true;
  const isFinal = !!r.finalResult;
  const plan = (r.revisionPlan ?? (r.weakUnits?.length ? { units: r.weakUnits } : null)) as { units?: string[] } | null;
  return (
    <div className="flex flex-col gap-sec pb-4" data-state="result" data-status={r.status} data-reached={String(reached)}>
      <h1 className="font-display font-extrabold text-[24px] leading-tight">{l('learning.dayx.ms.resultTitle')}</h1>
      {partial && (
        <Note tone="warn" title={l('learning.assess.partialTitle')} testId="partial">{l('learning.milestone.partial')}
          <Button variant="soft" className="mt-2" icon={<RotateCcw size={16} />} onClick={onRetryMark}>{l('learning.assess.retryMark')}</Button></Note>
      )}
      {!partial && isFinal && <Note tone={reached ? 'good' : 'info'} testId="target-line">{l(`learning.report.result.${r.finalResult}` as 'learning.report.result.not_yet')}</Note>}
      {!partial && !isFinal && r.passed !== undefined && r.passed !== null && (
        <Note tone={reached ? 'good' : 'info'} testId="target-line">{reached ? l('learning.milestone.reached') : l('learning.milestone.below')}</Note>
      )}
      {isFinal && <p className="text-[14px] text-muted" data-testid="ms-final-done">{l('learning.dayx.ms.finalDone')}</p>}
      <Card className="flex flex-col gap-2.5" data-testid="ms-skills">
        <div className="flex items-baseline justify-between"><div className="font-display font-extrabold text-[15px]">{l('learning.assess.skillsTitle')}</div>{r.band && <span className="text-[13px] text-muted">{l('learning.common.estimated')}: <b data-testid="band">{r.band}</b></span>}</div>
        {SKILLS.map((k) => {
          const v = r.scores?.[k];
          return <div key={k} className="flex items-center justify-between gap-2" data-skill={k}><span className="text-[15px] font-semibold">{l(`learning.skill.${k}` as 'learning.skill.speaking')}</span><StrengthChip value={typeof v === 'number' ? v : null} /></div>;
        })}
        <p className="text-[12.5px] text-muted">{l('learning.report.estimate_note')}</p>
      </Card>
      {!partial && !isFinal && !!plan?.units?.length && <p className="text-[14px] leading-snug" data-testid="ms-plan">{l('learning.dayx.ms.revisionPlan', { units: plan.units.map((u) => u.charAt(0) + u.slice(1).toLowerCase()).join(', ') })}</p>}
      {r.retestDueBy && !reached && !isFinal && <p className="text-[14px] text-muted" data-testid="ms-retest">{l('learning.milestone.retestBy', { date: dayLabel(String(r.retestDueBy).slice(0, 10), l.lang) })}</p>}
      {r.helpOffer && <Note tone="info" testId="ms-help">{l('learning.milestone.help')}</Note>}
      {r.unlocked === true && <Note tone="good" testId="ms-unlocked">{l('learning.dayx.ms.unlocked')}</Note>}
      {r.next?.kind === 'report' && <Button onClick={() => navigate(`/journey/report?e=${enrollmentId}`)} data-testid="ms-report">{l('learning.home.reportBtn')}</Button>}
      <Button variant={r.next?.kind === 'report' ? 'ghost' : 'primary'} onClick={() => navigate('/journey', { replace: true })} data-testid="ms-back">{l('learning.dayx.sum.home')}</Button>
      {!reached && !partial && !isFinal && r.kind !== 'mini' && <Button variant="ghost" onClick={() => navigate('/journey/revision')}>{l('learning.milestone.retest')}</Button>}
    </div>
  );
}

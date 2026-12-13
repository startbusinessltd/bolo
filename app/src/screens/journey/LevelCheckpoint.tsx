// /journey/level/:n/checkpoint: the test of one level, run by the same assessment runner as the milestone checks.
// Passed: a celebration with the server's score and the next level. Not passed: the score, what is needed, the weak areas and a way to revise.
import { Flag, RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BoloReact } from '@/components/engage/BoloReact';
import { Burst } from '@/components/engage/Burst';
import { Button, Card } from '@/components/ui';
import { LearningError, newRequestId, SKILLS, type AssessItem } from '@/lib/learning-api';
import { dayProblem, useWhere } from '@/lib/learning/day';
import { asAssessSubmit, isLevelLocked, levelsApi, useLevels, type LevelSubmit } from '@/lib/learning/levels';
import { useLT } from '@/lib/learning/text';
import { AssessRunner } from './AssessRunner';
import { Note, StrengthChip } from './day-parts';
import { Confetti } from './DayComplete';
import { LevelLocked, WeakChips } from './level-parts';
import { ErrorCard, Frame, Loading } from './parts';

type Start = { aid: number; items: AssessItem[]; total: number };
type Block = null | { kind: 'locked' | 'pending' | 'revision' | 'daily' | 'error'; lessons?: number; speaking?: number; problem?: ReturnType<typeof dayProblem> };

export default function LevelCheckpoint() {
  const l = useLT();
  const navigate = useNavigate();
  const n = Number(useParams().n);
  const w = useWhere();
  const lv = useLevels(l.lang, w.where ? w.where.enrollment.id : w.loading ? 0 : undefined);
  const [phase, setPhase] = useState<'intro' | 'starting' | 'running' | 'result'>('intro');
  const [start, setStart] = useState<Start | null>(null);
  const [result, setResult] = useState<LevelSubmit | null>(null);
  const [block, setBlock] = useState<Block>(null);
  const startId = useRef(newRequestId());
  const submitId = useRef(newRequestId());
  const id = w.where?.enrollment.id ?? 0;
  const x = lv.data?.levels.find((v) => v.n === n) ?? null;
  const toLevel = () => navigate(`/journey/level/${n}`, { replace: true });

  const begin = async () => {
    setPhase('starting'); setBlock(null);
    try {
      const s = await levelsApi.start(id, n, startId.current, l.lang);
      const items = (s.items ?? []) as AssessItem[];
      submitId.current = newRequestId();
      setStart({ aid: s.assessmentId, items, total: s.total ?? items[0]?.total ?? items.length });
      setPhase('running');
    } catch (e) {
      setPhase('intro');
      const ex = e as LearningError;
      const p = (ex.extra as { pending?: { lessons?: number; speaking?: number } } | undefined)?.pending;
      if (isLevelLocked(e)) setBlock({ kind: 'locked' });
      else if (ex.code === 'REQUIREMENTS_PENDING') setBlock({ kind: 'pending', lessons: p?.lessons ?? x?.pending.lessons ?? 0, speaking: p?.speaking ?? x?.pending.speaking ?? 0 });
      else if (ex.code === 'REVISION_PENDING') setBlock({ kind: 'revision' });
      else if (ex.code === 'DAILY_LIMIT') setBlock({ kind: 'daily' });
      else { startId.current = newRequestId(); setBlock({ kind: 'error', problem: dayProblem(e) }); }
    }
  };
  const send = () => levelsApi.submit(id, n, start!.aid, submitId.current, l.lang);

  let body;
  if (w.loading || lv.state === 'loading') body = <Loading />;
  else if (w.error) body = <ErrorCard problem={w.error} onRetry={w.reload} />;
  else if (lv.state === 'error') body = <ErrorCard problem={lv.problem ?? 'other'} onRetry={lv.reload} />;
  else if (!lv.data || !x) body = <ErrorCard problem="notfound" extra={<Button variant="ghost" className="!w-auto" onClick={() => navigate('/journey', { replace: true })}>{l('learning.common.back')}</Button>} />;
  else if (phase === 'starting') body = <Loading label={l('learning.dayx.ms.preparing')} />;
  else if (phase === 'running' && start) {
    body = <AssessRunner aid={start.aid} items={start.items} total={start.total} lang={w.where?.lang ?? 'en'}
      submit={() => send().then(asAssessSubmit)} onResult={(r) => { setResult(r as unknown as LevelSubmit); setPhase('result'); }} />;
  } else if (phase === 'result' && result) {
    body = <Result r={result} n={n} total={lv.data.levels.length} enrollmentId={lv.data.enrollmentId} navigate={navigate}
      onMarkAgain={async () => { submitId.current = newRequestId(); try { setResult(await send()); } catch { /* the card stays */ } }} />;
  } else if (x.status === 'locked' || block?.kind === 'locked') body = <LevelLocked />;
  else {
    const cp = x.checkpoint.status;
    body = (
      <div className="flex flex-col gap-sec pb-4" data-state="intro" data-testid="checkpoint-intro">
        <div className="flex items-center gap-3"><span className="w-12 h-12 rounded-2xl grid place-items-center bg-amber/15 text-amber"><Flag size={24} aria-hidden /></span>
          <h1 className="font-display font-extrabold text-[22px] leading-tight [html[lang=hi]_&]:leading-[1.4]">{x.title}</h1></div>
        <p className="text-[15px] text-ink/90 leading-snug">{l('learning.lv.intro', { n, pct: lv.data.passPct })}</p>
        {cp === 'passed' && <Note tone="good" testId="cp-passed">{l('learning.lv.cp.passed')}</Note>}
        {(block?.kind === 'pending' || (cp === 'locked' && !block)) && <Note tone="info" testId="cp-pending">{l('learning.lv.pendingNote', { lessons: block?.lessons ?? x.pending.lessons, speaking: block?.speaking ?? x.pending.speaking })}</Note>}
        {(block?.kind === 'revision' || (cp === 'revision' && !block)) && <Note tone="warn" testId="cp-revision">{l('learning.lv.revisionPending')}</Note>}
        {block?.kind === 'daily' && <Note tone="warn" role="alert" testId="cp-daily" title={l('learning.dayx.err.dailyTitle')}>{l('learning.dayx.err.daily')}</Note>}
        {block?.kind === 'error' && <ErrorCard problem={block.problem === 'daily' ? 'rate' : (block.problem as 'other')} onRetry={() => void begin()} />}
        {cp === 'ready' && <Button onClick={() => void begin()} data-testid="cp-start">{l('learning.milestone.start')}</Button>}
        <Button variant={cp === 'ready' ? 'ghost' : 'primary'} onClick={toLevel} data-testid="cp-back">{l('learning.lv.backToLevel')}</Button>
      </div>
    );
  }
  return <Frame title={l('learning.lv.cpTitle')} back={toLevel}>{body}</Frame>;
}

function Result({ r, n, total, enrollmentId, navigate, onMarkAgain }: { r: LevelSubmit; n: number; total: number; enrollmentId: number; navigate: (to: string, o?: { replace?: boolean }) => void; onMarkAgain: () => void }) {
  const l = useLT();
  const passed = r.passed === true;
  const scored = r.status !== 'partial' && typeof r.score === 'number';
  const skills = SKILLS.filter((k) => typeof r.scores?.[k] === 'number');
  return (
    <div className="relative flex flex-col gap-sec pb-4" data-state="result" data-testid={passed ? 'level-passed' : 'level-not-passed'}>
      {passed && <Confetti />}
      {passed ? (
        <div className="relative flex flex-col items-center gap-2 pt-3 text-center">
          <span className="relative inline-grid place-items-center"><BoloReact mood="proud" size={72} /><Burst radius={70} /></span>
          <h1 className="font-display font-extrabold text-[26px] leading-tight [html[lang=hi]_&]:leading-[1.5]">{l('learning.lv.passedTitle', { n })}</h1>
          <p className="text-[14px] text-muted max-w-[300px] leading-snug">{l('learning.lv.passedBody')}</p>
        </div>
      ) : (
        <h1 className="font-display font-extrabold text-[22px] leading-tight [html[lang=hi]_&]:leading-[1.4]">{l(scored ? 'learning.lv.notYetTitle' : 'learning.lv.cpTitle')}</h1>
      )}
      {!passed && scored && <Note tone="info">{l('learning.lv.notYetBody', { pct: r.passPct })}</Note>}
      {!passed && !scored && (
        <Note tone="warn" testId="cp-noscore">{l('learning.lv.noScore')}
          <Button variant="soft" className="mt-2" icon={<RotateCcw size={16} />} onClick={onMarkAgain}>{l('learning.lv.markAgain')}</Button></Note>
      )}
      {scored && (
        <Card className="flex flex-col gap-2.5" data-testid="cp-result">
          <div className="flex items-baseline justify-between gap-2">
            <div className="font-display font-extrabold text-[15px]">{l('learning.lv.achieved')}</div>
            <span className="font-display font-extrabold text-[16px] tabular-nums" data-testid="cp-score">{l('learning.lv.score', { n: r.score as number })}</span>
          </div>
          {skills.map((k) => <div key={k} className="flex items-center justify-between gap-2" data-skill={k}><span className="text-[15px] font-semibold">{l(`learning.skill.${k}` as 'learning.skill.speaking')}</span><StrengthChip value={r.scores?.[k]} /></div>)}
          {!!skills.length && <p className="text-[12.5px] text-muted">{l('learning.report.estimate_note')}</p>}
        </Card>
      )}
      {!!r.weak?.length && <Card className="flex flex-col gap-2"><div className="font-display font-extrabold text-[15px]">{l('learning.lv.weakTitle')}</div><WeakChips weak={r.weak} /></Card>}
      {passed && n < total && <Button onClick={() => navigate(`/journey/level/${n + 1}`, { replace: true })} data-testid="level-next">{l('learning.lv.nextLevel', { n: n + 1 })}</Button>}
      {passed && n >= total && <Button onClick={() => navigate(`/journey/report?e=${enrollmentId}`, { replace: true })} data-testid="level-report">{l('learning.home.reportBtn')}</Button>}
      {!passed && <Button onClick={() => navigate(`/journey/level/${n}`, { replace: true })} data-testid="level-to-revision">{l('learning.lv.backToLevel')}</Button>}
      {passed && n >= total
        ? <Button variant="ghost" onClick={() => navigate('/journey', { replace: true })}>{l('learning.dayx.sum.home')}</Button>
        : <Button variant="ghost" onClick={() => navigate('/journey/roadmap', { replace: true })} data-testid="level-see-all">{l('learning.lv.seeAll')}</Button>}
    </div>
  );
}

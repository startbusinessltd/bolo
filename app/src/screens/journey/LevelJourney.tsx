// /journey/roadmap: when the server has levels, the level journey (a path of level cards); when GET levels answers 404, the old day roadmap, unchanged.
import { ChevronRight, Play, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Bar, Button, Sheet } from '@/components/ui';
import { learningApi, type Adjustment } from '@/lib/learning-api';
import { currentLevel, dayRange, levelPct, nextPath, useLevels, type Level, type LevelsAnswer } from '@/lib/learning/levels';
import { useLT } from '@/lib/learning/text';
import { haptic } from '@/lib/store';
import { LevelMark } from './level-parts';
import { ErrorCard, Frame, Loading } from './parts';
import PersonalRoadmap from './PersonalRoadmap';

export default function LevelRoadmap() {
  const l = useLT();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const lv = useLevels(l.lang, Number(params.get('id')) || undefined);
  if (lv.state === 'off') return <PersonalRoadmap />;
  return (
    <Frame title={l(lv.state === 'on' ? 'learning.lv.title' : 'learning.road.title')} back={() => navigate('/journey', { replace: true })}>
      {lv.state === 'loading' ? <Loading label={l('learning.lv.loading')} />
        : lv.state === 'error' || !lv.data ? <ErrorCard problem={lv.problem ?? 'other'} onRetry={lv.reload} />
        : <Journey d={lv.data} openWhy={params.get('why') === '1'} />}
    </Frame>
  );
}

function Journey({ d, openWhy }: { d: LevelsAnswer; openWhy: boolean }) {
  const l = useLT();
  const navigate = useNavigate();
  const cur = currentLevel(d);
  const seq = d.next?.seq ?? cur?.days[0]?.seq ?? 0;
  const [whyOpen, setWhyOpen] = useState(openWhy);
  const [why, setWhy] = useState<{ reasonKey: string | null; adj: Adjustment[] } | null>(null);
  useEffect(() => {
    if (!whyOpen || why) return;
    if (!seq) { setWhy({ reasonKey: null, adj: [] }); return; }
    let on = true;
    learningApi.why(d.enrollmentId, seq).then((w) => { if (on) setWhy({ reasonKey: w.program?.reasonKey ?? null, adj: w.adjustments ?? [] }); }, () => { if (on) setWhy({ reasonKey: null, adj: [] }); });
    return () => { on = false; };
  }, [whyOpen, why, d.enrollmentId, seq]);
  const go = (to: string) => { haptic(); navigate(to); };
  const allPassed = d.levels.every((x) => x.status === 'passed');

  return (
    <div className="flex flex-col gap-sec pb-4" data-state="ready" data-testid="level-journey" data-current-level={d.current}>
      <div className="flex gap-2">
        <Button variant="soft" className="flex-1 !px-3" icon={<Sparkles size={17} />} onClick={() => setWhyOpen(true)} data-testid="why-plan">{l('learning.road.why')}</Button>
        <Button variant="ghost" className="flex-1 !px-3" onClick={() => go('/journey/switch')} data-testid="change-path">{l('learning.road.changePath')}</Button>
      </div>
      {allPassed && <p role="status" className="text-[15px] text-mint font-semibold leading-snug" data-testid="levels-all-done">{l('learning.lv.allDone')}</p>}
      {allPassed && <Button onClick={() => go(`/journey/report?e=${d.enrollmentId}`)} data-testid="level-report">{l('learning.home.reportBtn')}</Button>}
      <ol className="flex flex-col">
        {d.levels.map((x, i) => (
          <li key={x.n} className="relative pb-2.5 last:pb-0">
            {i < d.levels.length - 1 && <span aria-hidden className={`absolute left-[33px] bottom-0 h-2.5 w-[3px] ${x.status === 'passed' ? 'bg-mint/60' : 'bg-ink/10'}`} />}
            <LevelCard x={x} onOpen={() => go(`/journey/level/${x.n}`)} onContinue={() => go(nextPath(d, x.n))} />
          </li>
        ))}
      </ol>

      <Sheet open={whyOpen} onClose={() => setWhyOpen(false)} title={l('learning.road.whyTitle')}>
        <div className="flex flex-col gap-3 pb-2" data-testid="why-sheet">
          <p className="text-[15px] leading-snug">{l('learning.road.whyBody')}</p>
          {why === null ? <Loading /> : (
            <ul className="flex flex-col gap-2 text-[14px] leading-snug">
              {why.reasonKey && <li data-reason={why.reasonKey}>{l.server(why.reasonKey)}</li>}
              {why.adj.map((a, i) => <li key={`${a.ruleKey}-${i}`} data-rule={a.ruleKey}>{l.server(a.msgKey, a.msgParams)}</li>)}
              {!why.reasonKey && !why.adj.length && <li className="text-muted">{l('learning.adj.none')}</li>}
            </ul>
          )}
          <Button onClick={() => setWhyOpen(false)}>{l('learning.common.close')}</Button>
        </div>
      </Sheet>
    </div>
  );
}

function LevelCard({ x, onOpen, onContinue }: { x: Level; onOpen: () => void; onContinue: () => void }) {
  const l = useLT();
  const range = dayRange(x);
  const locked = x.status === 'locked';
  const revision = x.status === 'current' && x.checkpoint.status === 'revision';
  const status = revision ? 'learning.lv.status.revision' : (`learning.lv.status.${x.status}` as const);
  const inner = (
    <>
      <LevelMark n={x.n} status={x.status} />
      <span className="flex-1 min-w-0">
        <span className="block text-[12px] font-bold text-muted">
          {l('learning.lv.levelN', { n: x.n })}{range ? ` · ${l('learning.lv.days', range)}` : ''}
          <span className={`font-extrabold ${revision ? 'text-amber' : x.status === 'current' ? 'text-cyan' : x.status === 'passed' ? 'text-mint' : ''}`}> · {l(status)}</span>
        </span>
        <span className="block font-display font-extrabold text-[16px] leading-tight [html[lang=hi]_&]:leading-[1.5]">{x.title}</span>
        {x.status === 'passed' && <span className="block text-[12.5px] text-muted" data-testid="level-score">{x.checkpoint.best !== null ? l('learning.lv.score', { n: x.checkpoint.best }) : x.source === 'migrated' ? l('learning.lv.migrated') : ''}</span>}
        {locked && <span className="block text-[12.5px] text-muted leading-snug">{l('learning.lv.opensAfter', { n: x.n - 1 })}</span>}
      </span>
      {!locked && <ChevronRight size={18} className="text-dim shrink-0" aria-hidden />}
    </>
  );
  return (
    <div data-testid="level-card" data-level={x.n} data-status={x.status} data-checkpoint={x.checkpoint.status}
      className={`rounded-[20px] ${x.status === 'current' ? 'bg-cyan/10 border-2 border-cyan' : 'glass border-2 border-transparent'} ${locked ? 'opacity-75' : ''}`}>
      {locked
        ? <div className="w-full min-h-[64px] px-3 py-2 flex items-center gap-3">{inner}</div>
        : <button onClick={onOpen} className="w-full min-h-[64px] px-3 py-2 flex items-center gap-3 text-left" data-testid="level-open">{inner}</button>}
      {x.status === 'current' && (
        <div className="px-3 pb-3 flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <Bar value={levelPct(x)} color="rgb(var(--mint))" className="flex-1" />
            <span className="text-[12.5px] font-bold text-muted tabular-nums whitespace-nowrap">{l('learning.lv.progress', x.progress)}</span>
          </div>
          <Button icon={<Play size={18} fill="currentColor" />} onClick={onContinue} data-testid="level-continue">{l('learning.lv.continue')}</Button>
        </div>
      )}
    </div>
  );
}

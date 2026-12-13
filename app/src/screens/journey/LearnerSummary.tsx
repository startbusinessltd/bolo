// /learner: ONE learner profile in plain words: skills (estimated), what is going well, what needs practice, mistakes Bolo noticed (you can say "this is
// wrong about me"), suggestions (do it / not now). Data: GET /api/learner/summary (the learner-intelligence switch). Honest: estimates, no scores out of
// context, nothing about fluency. States: loading, error, switch off (says so), empty (learn a few days first).
import { Lock, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Screen } from '@/components/ui';
import { learningApi, SKILLS, useLearningFlags, type LearnerSummary as Summary } from '@/lib/learning-api';
import { dayProblem, isNotThere, patternName, useUnitNames, useWhere } from '@/lib/learning/day';
import { useLT } from '@/lib/learning/text';
import { haptic } from '@/lib/store';
import { Note, StrengthChip } from './day-parts';
import { ErrorCard, Loading, OffCard, useProgramsGate } from './parts';

export default function LearnerSummary() {
  const l = useLT();
  const navigate = useNavigate();
  const gate = useProgramsGate();
  const feat = useLearningFlags((s) => s.features);
  const w = useWhere();
  const unitName = useUnitNames(w.where?.enrollment.id ?? 0);
  const [data, setData] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<ReturnType<typeof dayProblem> | 'off' | null>(null);
  const [gone, setGone] = useState<string[]>([]);
  const [recDone, setRecDone] = useState<number[]>([]);

  const learnerOn = feat?.learner.on === true;
  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try { setData(await learningApi.learnerSummary()); } catch (e) { setErr(isNotThere(e) ? 'off' : dayProblem(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { if (gate.state === 'on' && learnerOn) void load(); }, [gate.state, learnerOn, load]);

  const dismiss = async (key: string) => { haptic(); setGone((g) => [...g, key]); try { await learningApi.dismissPattern(key); } catch { setGone((g) => g.filter((x) => x !== key)); } };
  const act = async (id: number, action: 'accept' | 'dismiss') => {
    haptic();
    try {
      const r = await learningApi.actOnRecommendation(id, action);
      setRecDone((d) => [...d, id]);
      if (action === 'accept' && r.route) navigate(r.route === '/journey/today' && w.where?.enrollment.todaySeq ? `/journey/day/${w.where.enrollment.todaySeq}` : r.route.startsWith('/journey/today') ? '/journey' : r.route);
    } catch { /* the card stays */ }
  };

  let body;
  if (gate.state === 'loading' || (gate.state === 'on' && !feat)) body = <Loading />;
  else if (gate.state !== 'on') body = <OffCard gate={gate} />;
  else if (!learnerOn) {
    body = (
      <div role="status" data-state="off" data-reason={feat?.learner.reason} className="flex flex-col items-center text-center gap-3 py-6">
        <span className="w-14 h-14 rounded-full grid place-items-center bg-cyan/10 text-cyan"><Lock size={24} aria-hidden /></span>
        <h2 className="font-display font-extrabold text-[20px]">{l('learning.off.title')}</h2>
        <p className="text-[15px] text-muted max-w-[300px] leading-snug">{l('learning.dayx.learner.off')}</p>
        <Button variant="ghost" className="!w-auto" onClick={() => navigate('/journey', { replace: true })}>{l('learning.common.back')}</Button>
      </div>
    );
  } else if (loading && !data && !err) body = <Loading />;
  else if (err === 'off') body = <div data-state="off-route"><Note tone="info" testId="learner-off" title={l('learning.stub.title')}>{l('learning.dayx.learner.off')}</Note></div>;
  else if (err) body = <ErrorCard problem={err === 'daily' ? 'rate' : (err as 'other')} onRetry={() => void load()} />;
  else if (data) {
    const measured = SKILLS.filter((k) => typeof data.skills?.[k] === 'number');
    const pats = (data.patterns ?? []).filter((p) => !gone.includes(p.key));
    const recs = (data.recommendations ?? []).filter((r) => !recDone.includes(r.id));
    const empty = !measured.length && !data.topMastery?.length && !data.weakest?.length && !pats.length;
    body = empty ? (
      <div data-state="empty" className="flex flex-col gap-sec"><Note tone="info" testId="learner-empty">{l('learning.learner.empty')}</Note><Button onClick={() => navigate('/journey', { replace: true })}>{l('learning.dayx.sum.home')}</Button></div>
    ) : (
      <div className="flex flex-col gap-sec pb-4" data-state="ready">
        {data.band && <Card data-testid="learner-band"><div className="text-[13px] font-bold text-muted">{l('learning.common.estimated')}</div><div className="font-display font-extrabold text-[30px] leading-tight">{data.band}</div><p className="text-[12.5px] text-muted mt-1">{l('learning.report.estimate_note')}</p></Card>}
        {!!measured.length && (
          <Card className="flex flex-col gap-2.5" data-testid="learner-skills">
            <div className="font-display font-extrabold text-[15px]">{l('learning.learner.skills')}</div>
            {measured.map((k) => <div key={k} className="flex items-center justify-between gap-2" data-skill={k}><span className="text-[15px] font-semibold">{l(`learning.skill.${k}` as 'learning.skill.speaking')}</span><StrengthChip value={data.skills[k]} /></div>)}
          </Card>
        )}
        {!!data.topMastery?.length && <Card data-testid="learner-top"><div className="font-display font-extrabold text-[15px] mb-1.5">{l('learning.learner.top')}</div><ul className="flex flex-col gap-1.5">{data.topMastery.map((t) => <li key={t.unit} className="flex items-center justify-between gap-2"><span className="text-[15px]">{unitName(t.unit)}</span><StrengthChip value={t.mastery} /></li>)}</ul></Card>}
        {!!data.weakest?.length && <Card data-testid="learner-weak"><div className="font-display font-extrabold text-[15px] mb-1.5">{l('learning.learner.weakest')}</div><ul className="flex flex-col gap-1.5">{data.weakest.map((t) => <li key={t.unit} className="flex items-center justify-between gap-2"><span className="text-[15px]">{unitName(t.unit)}</span><StrengthChip value={t.mastery} /></li>)}</ul></Card>}
        {!!pats.length && (
          <Card className="flex flex-col gap-3" data-testid="learner-patterns">
            <div className="font-display font-extrabold text-[15px]">{l('learning.learner.patterns')}</div>
            {pats.map((p) => { const n = patternName(p.key); return (
              <div key={p.key} className="flex flex-col gap-1" data-pattern={p.key}>
                <span className="text-[15px] font-semibold">{l(`learning.dayx.pat.${n.kind}` as 'learning.dayx.pat.gram', { name: n.name })}</span>
                {!!p.samples?.length && <span className="text-[13px] text-muted">{p.samples.slice(0, 2).join(' · ')}</span>}
                <button onClick={() => void dismiss(p.key)} className="min-h-[44px] self-start text-[14px] font-bold text-cyan" data-testid={`dismiss-${p.key}`}>{l('learning.learner.dismiss')}</button>
              </div>); })}
          </Card>
        )}
        {data.revisionDue > 0 && <Button variant="soft" onClick={() => navigate('/journey/revision')} data-testid="learner-revision">{l('learning.learner.revisionDue', { n: data.revisionDue })}</Button>}
        {!!recs.length && (
          <Card className="flex flex-col gap-3" data-testid="learner-recs">
            <div className="font-display font-extrabold text-[15px] flex items-center gap-2"><Sparkles size={16} className="text-cyan" aria-hidden />{l('learning.learner.recs')}</div>
            {recs.map((r) => (
              <div key={r.id} className="flex flex-col gap-2">
                <p className="text-[15px] leading-snug">{l.server(`learning.dayx.rec.${r.kind}`, r.params, 'learning.dayx.rec.unknown')}</p>
                <div className="flex gap-2">
                  <Button variant="ghost" className="flex-1 !px-3" onClick={() => void act(r.id, 'dismiss')}>{l('learning.learner.later')}</Button>
                  <Button className="flex-1 !px-3" onClick={() => void act(r.id, 'accept')}>{l('learning.learner.accept')}</Button>
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>
    );
  } else body = <Loading />;
  return <Screen back={() => navigate(-1)} title={l('learning.learner.title')}>{body}</Screen>;
}

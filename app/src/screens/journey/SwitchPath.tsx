// /journey/switch: move to another path (20, 30 or 45 days) without losing anything. Pick the path, see what changes (what is skipped because you
// already know it, the new end date), confirm. "Nothing you finished is lost" is stated first. Routes: POST switch/preview and switch/confirm
// (an older server without the route shows "not available yet"). 409 NOT_NOW and 409 STALE_PREVIEW have their own kind messages. The notes under the preview
// are the phrase-book keys the SERVER sends (learning.switch.nothingLost / softNote / hardNote).
import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card } from '@/components/ui';
import { learningApi, LearningError, type Program, type ProgramCode, type SwitchPreview } from '@/lib/learning-api';
import { dayProblem, isNotThere, useUnitNames, useWhere } from '@/lib/learning/day';
import { dayLabel, useLT } from '@/lib/learning/text';
import { haptic } from '@/lib/store';
import { Note } from './day-parts';
import { ErrorCard, Frame, Loading, Option } from './parts';

export default function SwitchPath() {
  const l = useLT();
  const navigate = useNavigate();
  const w = useWhere();
  const id = w.where?.enrollment.id ?? 0;
  const cur = w.where?.enrollment.programCode;
  const unitName = useUnitNames(id);
  const [programs, setPrograms] = useState<Program[] | null>(null);
  const [perr, setPerr] = useState<ReturnType<typeof dayProblem> | null>(null);
  const [to, setTo] = useState<ProgramCode | ''>('');
  const [pv, setPv] = useState<SwitchPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<'' | 'off' | 'notnow' | 'stale' | 'fail'>('');
  const [n, setN] = useState(0);

  useEffect(() => {
    if (!w.where) return;
    let on = true;
    learningApi.programs(w.where.lang).then((r) => { if (on) setPrograms(r.programs); }, (e) => { if (on) setPerr(dayProblem(e)); });
    return () => { on = false; };
  }, [w.where, n]);

  const choose = async (code: ProgramCode) => {
    if (busy) return;
    haptic(); setTo(code); setPv(null); setMsg(''); setBusy(true);
    try { setPv(await learningApi.switchPreview(id, code)); }
    catch (e) { const ex = e as LearningError; setMsg(isNotThere(e) ? 'off' : ex.code === 'NOT_NOW' ? 'notnow' : 'fail'); }
    finally { setBusy(false); }
  };
  const confirm = async () => {
    if (!pv || !to || busy) return;
    setBusy(true); setMsg('');
    try { await learningApi.switchConfirm(id, to, pv.previewHash); navigate('/journey/roadmap', { replace: true }); }
    catch (e) {
      const ex = e as LearningError;
      if (ex.code === 'STALE_PREVIEW') { setMsg('stale'); void choose(to); }
      else setMsg(ex.code === 'NOT_NOW' ? 'notnow' : isNotThere(e) ? 'off' : 'fail');
    } finally { setBusy(false); }
  };

  const others = (programs ?? []).filter((p) => p.code !== cur);
  let body;
  if (w.loading || (!programs && !perr)) body = <Loading />;
  else if (w.error) body = <ErrorCard problem={w.error} onRetry={w.reload} />;
  else if (w.none) body = <Note testId="no-path">{l('learning.dayx.noPath')}</Note>;
  else if (perr) body = <ErrorCard problem={perr === 'daily' ? 'rate' : (perr as 'other')} onRetry={() => setN((x) => x + 1)} />;
  else {
    body = (
      <div className="flex flex-col gap-sec pb-4" data-state="ready">
        <Note tone="good" testId="nothing-lost">{l('learning.switch.nothingLost')} {l('learning.dayx.sw.keep')}</Note>
        <div className="font-display font-extrabold text-[16px]">{l('learning.switch.pick')}</div>
        {!others.length && <p className="text-[14px] text-muted" data-testid="no-others">{l('learning.pick.empty')}</p>}
        <div className="flex flex-col gap-2.5" role="radiogroup">
          {others.map((p) => (
            <Option key={p.code} testId={`to-${p.code}`} selected={to === p.code} onClick={() => void choose(p.code)}
              title={`${p.label} · ${l('learning.pick.daysLabel', { n: p.durationDays })}`} sub={p.goalText} right={to === p.code ? <Check size={20} className="text-cyan" aria-hidden /> : undefined} />
          ))}
        </div>
        {busy && !pv && <Loading />}
        {msg === 'off' && <Note tone="info" testId="switch-off" title={l('learning.stub.title')}>{l('learning.dayx.sw.notAvailable')}</Note>}
        {msg === 'notnow' && <Note tone="warn" role="alert" testId="switch-notnow">{l('learning.switch.notNow')}</Note>}
        {msg === 'stale' && <Note tone="warn" role="alert" testId="switch-stale">{l('learning.switch.stale')}</Note>}
        {msg === 'fail' && <Note tone="warn" role="alert" testId="switch-fail">{l('learning.err.other')}</Note>}
        {pv && (
          <Card className="flex flex-col gap-2.5" data-testid="switch-preview">
            <div className="font-display font-extrabold text-[16px]">{l('learning.switch.preview')}</div>
            <p className="text-[15px]" data-testid="switch-newend">{l('learning.switch.newEnd', { date: dayLabel(pv.newEndDate, l.lang) })}</p>
            {!!pv.credited.length && <p className="text-[15px] leading-snug" data-testid="switch-credited">{l('learning.switch.credited', { units: pv.credited.map((c) => unitName(c.unit)).join(', ') })}</p>}
            {pv.notes.map((k) => <p key={k} className="text-[14px] text-muted leading-snug" data-testid={`switch-note-${k.split('.').pop()}`}>{l.server(k)}</p>)}
            {!pv.notes.includes('learning.switch.nothingLost') && <p className="text-[14px] text-muted">{l('learning.switch.nothingLost')}</p>}
            <Button disabled={busy} onClick={() => void confirm()} data-testid="switch-confirm">{l('learning.switch.confirm')}</Button>
          </Card>
        )}
        <Button variant="ghost" onClick={() => navigate(-1)}>{l('learning.common.cancel')}</Button>
      </div>
    );
  }
  return <Frame title={l('learning.switch.title')} back={() => navigate('/journey', { replace: true })}>{body}</Frame>;
}

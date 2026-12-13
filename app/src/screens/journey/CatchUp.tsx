// /journey/catchup: you missed some days. Kind words, no guilt: "that is okay", then the choices with their new end dates, then confirm.
// GET/POST /api/enrollments/:id/catchup (contract 8.2). Level 1 (one day behind) has no choice: the next lesson starts with a recap. From level 2 the learner
// picks A, B, PAUSE or SWITCH; the welcome-back day and the 5-minute check are created by the server when the choice is made and then appear as days of the
// path. A stale preview (409 STALE_PREVIEW) loads the choices again and says so.
import { CalendarClock, Check } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui';
import { learningApi, LearningError, type CatchupOption, type CatchupPreview } from '@/lib/learning-api';
import { dayProblem, isNotThere, useWhere } from '@/lib/learning/day';
import { dayLabel, useLT } from '@/lib/learning/text';
import { haptic } from '@/lib/store';
import { Note } from './day-parts';
import { ErrorCard, Frame, Loading } from './parts';

const IDS: CatchupOption['id'][] = ['A', 'B', 'PAUSE', 'SWITCH'];

export default function CatchUp() {
  const l = useLT();
  const navigate = useNavigate();
  const w = useWhere();
  const id = w.where?.enrollment.id ?? 0;
  const [pv, setPv] = useState<CatchupPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<ReturnType<typeof dayProblem> | 'off' | null>(null);
  const [pick, setPick] = useState<CatchupOption['id'] | ''>('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<'' | 'stale' | 'notOffered' | 'fail'>('');
  const [done, setDone] = useState<{ plannedEnd: string | null; option: string; mini: boolean; welcome: boolean } | null>(null);

  const load = useCallback(async () => {
    if (!w.where) return;
    setLoading(true); setErr(null);
    try { const p = await learningApi.catchup(id); setPv(p); setPick((cur) => (cur && p.options.some((o) => o.id === cur) ? cur : '')); }
    catch (e) { setErr(isNotThere(e) ? 'off' : dayProblem(e)); }
    finally { setLoading(false); }
  }, [w.where, id]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const confirm = async () => {
    if (!pv || !pick || busy) return;
    setBusy(true); setNote('');
    try {
      const r = await learningApi.chooseCatchup(id, pick, pv.previewHash);
      if (pick === 'PAUSE') { navigate('/journey/manage', { replace: true }); return; }
      if (pick === 'SWITCH' || r.next === 'switch') { navigate('/journey/switch'); return; }
      setDone({ plannedEnd: r.plannedEnd, option: pick, mini: pv.miniAssessmentRequired, welcome: !!pv.welcomeBack });
    } catch (e) {
      const ex = e as LearningError;
      if (ex.code === 'STALE_PREVIEW') { setNote('stale'); await load(); }
      else if (ex.code === 'OPTION_NOT_OFFERED') { setNote('notOffered'); await load(); }
      else setNote('fail');
    } finally { setBusy(false); }
  };

  let body;
  if (w.loading || (loading && !pv && !err)) body = <Loading />;
  else if (w.error) body = <ErrorCard problem={w.error} onRetry={w.reload} />;
  else if (w.none) body = <Note testId="no-path">{l('learning.dayx.noPath')}</Note>;
  else if (err === 'off') body = <div data-state="off-route"><Note tone="info" testId="catchup-off" title={l('learning.stub.title')}>{l('learning.dayx.catch.notAvailable')}</Note></div>;
  else if (err) body = <ErrorCard problem={err === 'daily' ? 'rate' : (err as 'other')} onRetry={() => void load()} />;
  else if (done) {
    body = (
      <div className="flex flex-col gap-sec" data-state="done">
        <Note tone="good" title={l('learning.dayx.catch.doneTitle')} testId="catchup-done">{done.plannedEnd ? l('learning.dayx.catch.done', { date: dayLabel(done.plannedEnd, l.lang) }) : l('learning.dayx.catch.doneTitle')}</Note>
        {done.welcome && <Note tone="info" testId="catchup-welcome">{l('learning.catchup.welcome')}</Note>}
        {done.mini && <Note tone="info" testId="catchup-mini">{l('learning.catchup.mini')}</Note>}
        <Button onClick={() => navigate('/journey', { replace: true })} data-testid="catchup-go">{l('learning.dayx.catch.goLesson')}</Button>
      </div>
    );
  } else if (pv) {
    body = pv.level === 0 || !pv.options.length ? (
      <div className="flex flex-col gap-sec" data-state="none" data-level={pv.level}>
        <Note tone="good" testId="catchup-none">{pv.level === 1 ? l('learning.dayx.catch.one') : l('learning.catchup.none')}</Note>
        <Button onClick={() => navigate(pv.level === 1 && w.where?.enrollment.todaySeq ? `/journey/day/${w.where.enrollment.todaySeq}` : '/journey', { replace: true })} data-testid="catchup-home">{pv.level === 1 ? l('learning.home.todayBtn') : l('learning.dayx.sum.home')}</Button>
      </div>
    ) : (
      <div className="flex flex-col gap-sec pb-4" data-state="ready" data-level={pv.level}>
        <div>
          <h1 className="font-display font-extrabold text-[24px] leading-tight" data-testid="catchup-behind">{l('learning.catchup.behind', { n: pv.behind })}</h1>
          <p className="text-[15px] text-muted mt-1 leading-snug">{l('learning.dayx.catch.nothingLost')}</p>
        </div>
        {pv.welcomeBack && <Note tone="info" testId="catchup-welcome">{l('learning.catchup.welcome')}</Note>}
        {pv.miniAssessmentRequired && <Note tone="info" testId="catchup-mini">{l('learning.catchup.mini')}</Note>}
        {note === 'stale' && <Note tone="warn" role="alert" testId="catchup-stale">{l('learning.catchup.stale')}</Note>}
        {note === 'notOffered' && <Note tone="warn" role="alert" testId="catchup-notoffered">{l('learning.catchup.notOffered')}</Note>}
        {note === 'fail' && <Note tone="warn" role="alert" testId="catchup-fail">{l('learning.err.other')}</Note>}
        <div className="flex flex-col gap-3" role="radiogroup" aria-label={l('learning.catchup.title')}>
          {IDS.map((oid) => {
            const o = pv.options.find((x) => x.id === oid);
            if (!o) return null;
            const sel = pick === oid;
            return (
              <button key={oid} role="radio" aria-checked={sel} onClick={() => { haptic(); setPick(oid); }} data-testid={`option-${oid}`}
                className={`w-full text-left rounded-[22px] p-card flex flex-col gap-1.5 min-h-[56px] ${sel ? 'bg-cyan/10 border-2 border-cyan' : 'glass border-2 border-transparent'}`}>
                <span className="flex items-center gap-2 font-display font-extrabold text-[17px]">{sel && <Check size={18} className="text-cyan" aria-hidden />}{l(`learning.catchup.option${oid}` as 'learning.catchup.optionA')}</span>
                <span className="text-[14px] text-muted leading-snug">{l(`learning.dayx.catch.desc${oid}` as 'learning.dayx.catch.descA')}</span>
                <span className="text-[13px] text-ink/80 leading-snug" data-testid={`note-${oid}`}>{l.server(o.note, { n: o.compressed ?? o.shortBy ?? 0 }, 'learning.dayx.catch.nothingLost')}</span>
                {o.endDate && oid !== 'SWITCH' && <span className="text-[13px] font-bold text-ink/80 flex items-center gap-1.5"><CalendarClock size={14} aria-hidden />{l('learning.catchup.endDate', { date: dayLabel(o.endDate, l.lang) })}</span>}
                {!!o.changes?.length && oid !== 'SWITCH' && oid !== 'PAUSE' && <span className="text-[13px] text-muted">{l('learning.dayx.catch.changes', { n: o.changes.length })}</span>}
              </button>
            );
          })}
        </div>
        <Button disabled={!pick || busy} onClick={() => void confirm()} data-testid="catchup-confirm">{busy ? l('learning.start.saving') : l('learning.catchup.confirm')}</Button>
      </div>
    );
  } else body = <Loading />;
  return <Frame title={l('learning.catchup.title')} back={() => navigate('/journey', { replace: true })}>{body}</Frame>;
}

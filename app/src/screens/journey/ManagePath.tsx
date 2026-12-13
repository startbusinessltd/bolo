// /journey/manage: the dashboard of your path. Progress, dates, skills in plain words, today's lesson, and the choices: pause / resume, change minutes
// per day, change path, stop (history is kept), and the weekly summaries of the weeks already done. Pause, resume and stop answer {status, plannedEnd}; a long
// pause (more than 8 days) adds a welcome-back day and the learner is told.
import { Compass, Map as MapIcon, Pause, Play, Repeat, Sparkles, StopCircle, UserRound } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, Button, Card, Eyebrow, Sheet, Stepper } from '@/components/ui';
import { learningApi, SKILLS, type ProfileAnswer, type Roadmap } from '@/lib/learning-api';
import { dayProblem, isNotThere, useWhere, WEEKLY_DAYS } from '@/lib/learning/day';
import { dayLabel, useLT } from '@/lib/learning/text';
import { haptic } from '@/lib/store';
import { Note, StrengthChip } from './day-parts';
import { ErrorCard, Frame, Loading } from './parts';

export default function ManagePath() {
  const l = useLT();
  const navigate = useNavigate();
  const [rev, setRev] = useState(0);
  const w = useWhere(rev);
  const e = w.where?.enrollment ?? null;
  const [map, setMap] = useState<Roadmap | null>(null);
  const [prof, setProf] = useState<ProfileAnswer | null>(null);
  const [minutes, setMinutes] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<'' | 'paused' | 'resumed' | 'stopped' | 'off' | 'fail' | 'saved' | 'conflict'>('');
  const [newEnd, setNewEnd] = useState('');
  const [welcomeBack, setWelcomeBack] = useState(false);
  const [stopOpen, setStopOpen] = useState(false);

  const loadMore = useCallback(async () => {
    if (!e) return;
    try { setMap(await learningApi.roadmap(e.id)); } catch { setMap(null); }
    try { const p = await learningApi.profile(); setProf(p); setMinutes((m) => m ?? Math.min(120, Math.max(10, p.profile.minutesPerDay ?? 30))); } catch { /* the card stays without the minutes */ }
  }, [e?.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void loadMore(); }, [loadMore]);

  const run = async (kind: 'pause' | 'resume' | 'stop') => {
    if (!e || busy) return;
    setBusy(true); setMsg('');
    try {
      if (kind === 'pause') { const r = await learningApi.pause(e.id); setNewEnd(r.plannedEnd); setMsg('paused'); }
      else if (kind === 'resume') { const r = await learningApi.resume(e.id); setNewEnd(r.plannedEnd); setWelcomeBack(!!r.welcomeBack); setMsg('resumed'); }
      else { await learningApi.stop(e.id); setMsg('stopped'); }
      setRev((x) => x + 1);
    } catch (err) { setMsg(isNotThere(err) ? 'off' : dayProblem(err) === 'conflict' ? 'conflict' : 'fail'); }
    finally { setBusy(false); setStopOpen(false); }
  };
  const saveMinutes = async () => {
    if (!prof || minutes === null || busy) return;
    setBusy(true); setMsg('');
    try { const r = await learningApi.saveProfile(prof.profile.version, { minutesPerDay: minutes }); setProf({ ...prof, profile: r.profile }); setMsg('saved'); }
    catch (err) { setMsg(dayProblem(err) === 'conflict' ? 'conflict' : 'fail'); } finally { setBusy(false); }
  };
  const go = (to: string) => { haptic(); navigate(to); };

  let body;
  if (w.loading && !e) body = <Loading />;
  else if (w.error) body = <ErrorCard problem={w.error} onRetry={w.reload} />;
  else if (w.none || !e) body = <div data-state="empty">{msg === 'stopped' && <Note tone="info" testId="msg-stopped">{l('learning.manage.stopped')}</Note>}<Note testId="no-path">{l('learning.dayx.noPath')}<Button className="mt-3" onClick={() => go('/journey/start')}>{l('learning.home.startBtn')}</Button></Note></div>;
  else {
    const paused = e.status === 'paused'; const finished = e.status === 'completed'; const stopped = e.status === 'stopped' || e.status === 'switched';
    body = (
      <div className="flex flex-col gap-sec pb-4" data-state="ready" data-status={e.status}>
        <Card className="flex flex-col gap-3" data-testid="manage-progress">
          <Eyebrow>{l('learning.home.activeEyebrow')}</Eyebrow>
          <h1 className="font-display font-extrabold text-[22px] leading-tight">{l('learning.dayx.mng.path', { n: e.daysTotal })}{paused ? ` · ${l('learning.manage.paused')}` : ''}</h1>
          <div className="flex items-center gap-3">
            <Bar value={e.daysTotal ? (e.learningDaysDone / e.daysTotal) * 100 : 0} color="rgb(var(--mint))" className="flex-1" />
            <span className="text-[13px] font-bold text-muted tabular-nums whitespace-nowrap">{l('learning.home.progress', { done: e.learningDaysDone, total: e.daysTotal })}</span>
          </div>
          <p className="text-[14px] text-muted" data-testid="manage-dates">{l('learning.home.endDate', { date: dayLabel(e.plannedEnd, l.lang) })}{e.extensionDays ? ` · ${l('learning.dayx.mng.extra', { n: e.extensionDays })}` : ''}</p>
          {e.behind >= 1 && !paused && <Note tone="info" testId="manage-behind">{l('learning.catchup.behind', { n: e.behind })}<Button variant="soft" className="mt-2" onClick={() => go('/journey/catchup')}>{l('learning.home.behindBtn')}</Button></Note>}
          {e.status === 'active' && e.todaySeq !== null && e.behind < 2 && <Button icon={<Play size={18} fill="currentColor" />} onClick={() => go(`/journey/day/${e.todaySeq}`)} data-testid="manage-today">{l('learning.home.todayBtn')}</Button>}
        </Card>

        {map && SKILLS.some((k) => typeof map.skills?.[k] === 'number') && (
          <Card className="flex flex-col gap-2.5" data-testid="manage-skills">
            <div className="font-display font-extrabold text-[15px]">{l('learning.learner.skills')}</div>
            {SKILLS.map((k) => (typeof map.skills?.[k] === 'number' ? <div key={k} className="flex items-center justify-between gap-2"><span className="text-[15px] font-semibold">{l(`learning.skill.${k}` as 'learning.skill.speaking')}</span><StrengthChip value={map.skills[k]} /></div> : null))}
          </Card>
        )}

        {msg === 'paused' && <Note tone="good" testId="msg-paused">{l('learning.manage.pauseNote')}{newEnd ? ` ${l('learning.switch.newEnd', { date: dayLabel(newEnd, l.lang) })}` : ''}</Note>}
        {msg === 'resumed' && <Note tone="good" testId="msg-resumed">{l('learning.manage.resumed', { date: dayLabel(newEnd, l.lang) })}{welcomeBack ? ` ${l('learning.catchup.welcome')}` : ''}</Note>}
        {msg === 'stopped' && <Note tone="info" testId="msg-stopped">{l('learning.manage.stopped')}</Note>}
        {msg === 'saved' && <Note tone="good" testId="msg-saved">{l('learning.dayx.mng.saved')}</Note>}
        {msg === 'off' && <Note tone="info" testId="manage-off" title={l('learning.stub.title')}>{l('learning.dayx.mng.notAvailable')}</Note>}
        {msg === 'conflict' && <Note tone="warn" role="alert">{l('learning.err.conflict')}</Note>}
        {msg === 'fail' && <Note tone="warn" role="alert" testId="manage-fail">{l('learning.err.other')}</Note>}

        {!finished && !stopped && (
          <Card className="flex flex-col gap-3" data-testid="manage-actions">
            {paused
              ? <Button icon={<Play size={18} fill="currentColor" />} disabled={busy} onClick={() => void run('resume')} data-testid="resume">{l('learning.manage.resume')}</Button>
              : <><Button variant="soft" icon={<Pause size={18} />} disabled={busy} onClick={() => void run('pause')} data-testid="pause">{l('learning.manage.pause')}</Button><p className="text-[13px] text-muted -mt-1">{l('learning.manage.pauseNote')}</p></>}
            {minutes !== null && prof && (
              <div className="border-t border-ink/10 pt-3 flex flex-col gap-2" data-testid="manage-minutes">
                <div className="font-display font-extrabold text-[15px]">{l('learning.dayx.mng.minutes')}</div>
                <Stepper value={minutes} onChange={setMinutes} min={10} max={120} step={5} suffix={` ${l('learning.dayx.day.minShort')}`} />
                <p className="text-[13px] text-muted">{l('learning.dayx.mng.minutesNote')}</p>
                <Button variant="soft" disabled={busy || minutes === (prof.profile.minutesPerDay ?? 0)} onClick={() => void saveMinutes()} data-testid="save-minutes">{l('learning.common.save')}</Button>
              </div>
            )}
          </Card>
        )}

        {map && (WEEKLY_DAYS[e.programCode] ?? []).some((d) => map.days.some((x) => x.kind === 'program' && x.dayNo === d && x.state === 'done')) && (
          <div className="glass rounded-xl2 divide-y divide-ink/10" data-testid="manage-weeks" aria-label={l('learning.dayx.mng.weeks')}>
            {(WEEKLY_DAYS[e.programCode] ?? []).map((d, k) => (map.days.some((x) => x.kind === 'program' && x.dayNo === d && x.state === 'done')
              ? <Row key={d} icon={<Sparkles size={19} />} title={l('learning.dayx.mng.week', { n: k + 1 })} onClick={() => go(`/journey/report?e=${e.id}&period=w${k + 1}`)} testId={`week-${k + 1}`} /> : null))}
          </div>
        )}

        <div className="glass rounded-xl2 divide-y divide-ink/10">
          <Row icon={<MapIcon size={19} />} title={l('learning.home.roadmapBtn')} onClick={() => go('/journey/roadmap')} />
          {!finished && !stopped && <Row icon={<Repeat size={19} />} title={l('learning.home.switchBtn')} onClick={() => go('/journey/switch')} testId="manage-switch" />}
          <Row icon={<Compass size={19} />} title={l('learning.revision.title')} onClick={() => go('/journey/revision')} />
          {(finished || map?.reportReady) && <Row icon={<Sparkles size={19} />} title={l('learning.home.reportBtn')} onClick={() => go(`/journey/report?e=${e.id}`)} />}
          <Row icon={<UserRound size={19} />} title={l('learning.home.learnerBtn')} onClick={() => go('/learner')} />
        </div>

        {!finished && !stopped && (
          <div className="flex flex-col gap-1">
            <Button variant="ghost" icon={<StopCircle size={18} />} onClick={() => setStopOpen(true)} data-testid="stop">{l('learning.manage.stop')}</Button>
            <p className="text-[13px] text-muted text-center">{l('learning.manage.stopNote')}</p>
          </div>
        )}
        {stopped && <Button onClick={() => go('/journey/start')}>{l('learning.home.startBtn')}</Button>}
        <Sheet open={stopOpen} onClose={() => setStopOpen(false)} title={l('learning.manage.stopConfirm')}>
          <p className="text-[15px] leading-snug mb-4">{l('learning.manage.stopNote')}</p>
          <div className="flex flex-col gap-2 pb-2">
            <Button variant="danger" disabled={busy} onClick={() => void run('stop')} data-testid="stop-confirm">{l('learning.manage.stop')}</Button>
            <Button onClick={() => setStopOpen(false)}>{l('learning.common.cancel')}</Button>
          </div>
        </Sheet>
      </div>
    );
  }
  return <Frame title={l('learning.manage.title')} back={() => navigate('/journey', { replace: true })}>{body}</Frame>;
}

function Row({ icon, title, onClick, testId }: { icon: ReactNode; title: string; onClick: () => void; testId?: string }) {
  return (
    <button onClick={onClick} data-testid={testId} className="w-full min-h-[56px] px-3 py-2 flex items-center gap-3 text-left active:bg-ink/[0.04]">
      <span aria-hidden className="w-10 h-10 shrink-0 rounded-xl grid place-items-center bg-cyan/10 text-cyan">{icon}</span>
      <span className="flex-1 min-w-0 font-display font-extrabold text-[15px] leading-tight">{title}</span>
    </button>
  );
}

// /journey/roadmap: the learner's day list, grouped by phase. Today is highlighted, milestone days carry a flag, skipped (credited) days can be
// brought back ("Teach me this day anyway"), "Why this plan?" opens the reasons from the server, "Change path" goes to the switch screen.
import { Check, ChevronRight, Eye, Flag, Lock, Sparkles, Users } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, EmptyState, Pill, Sheet } from '@/components/ui';
import { learningApi, problemOf, type Gate, type Roadmap, type RoadmapDay, type Adjustment } from '@/lib/learning-api';
import { dayLabel, useLT, type LKey } from '@/lib/learning/text';
import { haptic } from '@/lib/store';
import { ErrorCard, Frame, Loading, useLoad } from './parts';

/** Label of a milestone from its key (cp1, lc1, stage1, repair, final). */
const milestoneKind = (key: string): LKey => (key === 'final' ? 'learning.road.milestone.final' : key === 'repair' ? 'learning.road.milestone.repair' : key.startsWith('stage') ? 'learning.road.milestone.stage' : key.startsWith('lc') ? 'learning.road.milestone.listening_check' : 'learning.road.milestone.checkpoint');
const STATES = ['planned', 'in_progress', 'done', 'credited', 'missed', 'absorbed', 'merged'];

export default function PersonalRoadmap() {
  const l = useLT();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const idParam = Number(params.get('id')) || null;
  const cur = useLoad(async () => {
    const id = idParam ?? (await learningApi.current().then((c) => (c.enrollment ? c.enrollment.id : null)));
    return id === null ? null : { id, map: await learningApi.roadmap(id) };
  }, [idParam]);
  const [whyOpen, setWhyOpen] = useState(params.get('why') === '1');
  const [why, setWhy] = useState<{ reasonKey: string | null; adj: Adjustment[] } | null>(null);
  const [busySeq, setBusySeq] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [fail, setFail] = useState('');
  const todayRef = useRef<HTMLButtonElement>(null);
  const map: Roadmap | null = cur.data?.map ?? null;
  const id = cur.data?.id ?? null;

  useEffect(() => { if (map) window.setTimeout(() => todayRef.current?.scrollIntoView({ block: 'center' }), 250); }, [map]);
  // "Why this plan?": the reasons of the day that is next (best effort; the static text still shows when the server has none)
  useEffect(() => {
    if (!whyOpen || !map || id === null || why) return;
    const seq = map.enrollment.todaySeq ?? map.days.find((d) => d.state === 'planned' || d.state === 'in_progress')?.seq;
    if (!seq) { setWhy({ reasonKey: null, adj: [] }); return; }
    let on = true;
    learningApi.why(id, seq).then((w) => { if (on) setWhy({ reasonKey: w.program?.reasonKey ?? null, adj: w.adjustments ?? [] }); }, () => { if (on) setWhy({ reasonKey: null, adj: [] }); });
    return () => { on = false; };
  }, [whyOpen, map, id, why]);

  const gateOf = useMemo(() => new Map((map?.gates ?? []).map((g) => [g.dayNo, g] as [number, Gate])), [map]);
  const lockedFrom = useMemo(() => { const h = (map?.gates ?? []).filter((g) => g.type === 'hard' && g.status === 'below').map((g) => g.dayNo); return h.length ? Math.min(...h) : null; }, [map]);
  const credited = useMemo(() => (map?.days ?? []).filter((d) => d.credited), [map]);

  const teach = async (seq: number) => {
    if (id === null) return;
    setBusySeq(seq); setFail(''); setNote('');
    try { await learningApi.uncredit(id, seq); setNote(l('learning.road.teachDone')); cur.reload(); }
    catch (e) { setFail(l(`learning.err.${problemOf(e)}` as 'learning.err.other')); } finally { setBusySeq(null); }
  };

  const open = (d: RoadmapDay) => { haptic(); navigate(`/journey/day/${d.seq}`); };
  const dayRow = (d: RoadmapDay) => {
    const today = map?.enrollment.todaySeq === d.seq;
    const gate = d.dayNo !== null ? gateOf.get(d.dayNo) : undefined;
    const locked = lockedFrom !== null && d.dayNo !== null && d.dayNo > lockedFrom && d.state === 'planned';
    const done = d.state === 'done';
    return (
      <li key={d.seq}>
        <button ref={today ? todayRef : undefined} onClick={() => open(d)} data-seq={d.seq} data-state={d.state} data-today={today || undefined} aria-current={today ? 'step' : undefined}
          className={`w-full min-h-[64px] rounded-[18px] px-3 py-2 flex items-center gap-3 text-left ${today ? 'bg-cyan/10 border-2 border-cyan' : 'glass border-2 border-transparent'}`}>
          <span aria-hidden className={`w-9 h-9 shrink-0 rounded-full grid place-items-center font-display font-extrabold text-[14px] ${done ? 'bg-mint text-surface' : today ? 'grad-btn' : 'bg-ink/10 text-ink/80'}`}>
            {done ? <Check size={17} strokeWidth={3.5} /> : (d.dayNo ?? d.seq)}
          </span>
          <span className="flex-1 min-w-0">
            <span className="flex items-center gap-1.5 text-[12px] font-bold text-muted">
              <span>{l('learning.road.dayN', { n: d.dayNo ?? d.seq })}</span>
              {today && <span className="text-cyan font-extrabold">· {l('learning.road.today')}</span>}
              {d.milestoneKey && <span className="inline-flex items-center gap-1 text-amber font-extrabold" data-milestone={d.milestoneKey}><Flag size={12} aria-hidden />{l(milestoneKind(d.milestoneKey))}</span>}
            </span>
            <span className="block font-display font-extrabold text-[15px] leading-tight truncate">{d.title ?? d.unitTitle ?? '–'}</span>
            <span className="block text-[12.5px] text-muted truncate">
              {locked ? l('learning.road.locked.STAGE_LOCKED') : STATES.includes(d.state) ? l(`learning.road.state.${d.state}` as 'learning.road.state.planned') : d.state}
              {d.state === 'planned' || d.state === 'in_progress' ? ` · ${dayLabel(d.plannedOn, l.lang)}` : ''}
              {gate && gate.status !== 'pending' ? ` · ${l('learning.road.gate.status', { status: l(`learning.road.gate.${gate.status}` as 'learning.road.gate.pending') })}` : ''}
            </span>
            {(d.optional.vision || d.optional.humanPartner) && (
              <span className="flex flex-wrap gap-1.5 mt-1">
                {d.optional.vision && <Pill tone="accent" icon={<Eye size={13} aria-hidden />}>{l('learning.road.optional.vision')}</Pill>}
                {d.optional.humanPartner && <Pill tone="accent" icon={<Users size={13} aria-hidden />}>{l('learning.road.optional.human')}</Pill>}
              </span>
            )}
          </span>
          {locked ? <Lock size={17} className="text-dim shrink-0" aria-hidden /> : <ChevronRight size={18} className="text-dim shrink-0" aria-hidden />}
        </button>
      </li>
    );
  };

  return (
    <Frame title={l('learning.road.title')} back={() => navigate('/journey', { replace: true })}>
      {cur.loading && !cur.data ? <Loading label={l('learning.road.loading')} />
        : cur.error ? <ErrorCard problem={cur.error} onRetry={cur.reload} />
        : !map || id === null ? (
          <div data-state="empty"><EmptyState icon={<Flag size={26} />} title={l('learning.road.empty')} action={l('learning.home.startBtn')} onAction={() => navigate('/journey/start', { replace: true })} /></div>
        ) : (
          <div className="flex flex-col gap-sec pb-4" data-state="ready" data-days={map.days.length}>
            <div className="flex gap-2">
              <Button variant="soft" className="flex-1 !px-3" icon={<Sparkles size={17} />} onClick={() => setWhyOpen(true)} data-testid="why-plan">{l('learning.road.why')}</Button>
              <Button variant="ghost" className="flex-1 !px-3" onClick={() => navigate('/journey/switch')} data-testid="change-path">{l('learning.road.changePath')}</Button>
            </div>
            {map.reportReady && <Button onClick={() => navigate('/journey/report')}>{l('learning.road.reportReady')}</Button>}
            {note && <p role="status" className="text-[14px] text-mint">{note}</p>}
            {fail && <p role="alert" className="text-[14px] text-rose">{fail}</p>}

            {credited.length > 0 && (
              <section aria-label={l('learning.road.creditedTitle')} className="rounded-[20px] p-3 bg-mint/10 border border-mint/40" data-testid="credited">
                <div className="font-display font-extrabold text-[15px] text-mint">{l('learning.road.creditedTitle')}</div>
                <ul className="mt-2 flex flex-col gap-2">
                  {credited.map((d) => (
                    <li key={d.seq} className="flex items-center gap-2">
                      <span className="flex-1 min-w-0 text-[14px] truncate">{l('learning.road.dayN', { n: d.dayNo ?? d.seq })} · {d.title ?? d.unitTitle ?? ''}</span>
                      <button disabled={busySeq === d.seq} onClick={() => void teach(d.seq)} className="shrink-0 min-h-[44px] px-3 text-[13px] font-bold text-cyan" data-teach={d.seq}>{l('learning.road.teachAnyway')}</button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {(map.phases.length ? map.phases : [{ key: 'all', label: '', days: map.days.map((d) => d.seq) }]).map((ph) => {
              const rows = map.days.filter((d) => ph.days.includes(d.dayNo ?? d.seq));
              if (!rows.length) return null;
              return (
                <section key={ph.key} aria-label={ph.label || undefined}>
                  {ph.label && <h2 className="font-display font-extrabold text-[16px] mb-0.5">{ph.label}</h2>}
                  {ph.label && <p className="text-[12.5px] text-muted mb-2">{l('learning.road.phase', { from: ph.days[0], to: ph.days[ph.days.length - 1] })}</p>}
                  <ul className="flex flex-col gap-2">{rows.map(dayRow)}</ul>
                </section>
              );
            })}
            {map.days.filter((d) => !map.phases.some((p) => p.days.includes(d.dayNo ?? d.seq))).length > 0 && map.phases.length > 0 && (
              <ul className="flex flex-col gap-2">{map.days.filter((d) => !map.phases.some((p) => p.days.includes(d.dayNo ?? d.seq))).map(dayRow)}</ul>
            )}
          </div>
        )}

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
    </Frame>
  );
}

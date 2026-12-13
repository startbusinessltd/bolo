// /journey/day/:seq: today's lesson. Before the start: the goal, what you will do, minutes you have today, the level (easier / standard / challenge).
// After the start: the block list with minutes and progress, "why this lesson", the level switch (until the first block), "Finish the day".
// After the finish: an encouraging summary in plain words (estimates, never pass/fail, no fluency claims). All states: loading, error, locked, one day
// only, not today, recap rows, feature off (the frame), daily limit reached, done.
import { motion } from 'framer-motion';
import { BookOpen, CheckCircle2, ChevronDown, ChevronRight, Flag, HeartHandshake, Lock, Play, RotateCcw, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Bar, Button, Card, Chip, Stepper } from '@/components/ui';
import { api } from '@/lib/api';
import { learningApi, newRequestId, SKILLS } from '@/lib/learning-api';
import {
  adjKey, dayApi, dayClock, dayProblem, useWhere, type BlockRow, type DayDoneOut, type DayView, type StartView,
} from '@/lib/learning/day';
import { dayLabel, useLT } from '@/lib/learning/text';
import { haptic } from '@/lib/store';
import { VisionDayButton } from '@/screens/vision/VisionEntry';
import { Note, StrengthChip } from './day-parts';
import { DayComplete } from './DayComplete';
import { clearTrack } from './engage-state';
import { LevelLocked } from './level-parts';
import { useLevels } from '@/lib/learning/levels';
import { ErrorCard, Frame, Loading } from './parts';

type Tier = 'support' | 'core' | 'stretch';
const TIERS: Tier[] = ['support', 'core', 'stretch'];

export default function DayLesson() {
  const l = useLT();
  const navigate = useNavigate();
  const { seq: seqP } = useParams();
  const seq = Number(seqP);
  const w = useWhere();
  const id = w.where?.enrollment.id ?? 0;
  const [view, setView] = useState<DayView | null>(null);
  const [started, setStarted] = useState<StartView | null>(null);
  const [whyProgram, setWhyProgram] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<ReturnType<typeof dayProblem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [n, setN] = useState(0);
  const [minutes, setMinutes] = useState<number | null>(null);
  const [tier, setTier] = useState<Tier | ''>('');
  const [busy, setBusy] = useState(false);
  const [act, setAct] = useState<ReturnType<typeof dayProblem> | ''>('');
  const [pending, setPending] = useState<string[]>([]);
  const [summary, setSummary] = useState<DayDoneOut | null>(null);
  const [details, setDetails] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const finishId = useRef(newRequestId());
  const valid = Number.isInteger(seq) && seq > 0;
  // level plans have no calendar: a missed or merged day can still be started. Asked only for such a day.
  const offCalendar = ['missed', 'merged', 'absorbed'].includes(view?.state ?? '');
  const levelPlan = useLevels(l.lang, offCalendar ? id : 0).state === 'on';

  const load = useCallback(async () => {
    if (!w.where || !valid) return;
    setLoading(true); setLoadErr(null);
    try {
      const v = await dayApi.day(id, seq);
      setView(v);
      if (v.state === 'in_progress') {
        const s = await dayApi.start(id, seq, { minutesToday: v.plan?.minutesToday ?? 30 });
        setStarted(s);
      } else setStarted(null);
      if (v.state === 'in_progress' || v.state === 'done') { try { setWhyProgram((await learningApi.why(id, seq)).program?.reasonKey ?? null); } catch { setWhyProgram(null); } }
    } catch (e) { setLoadErr(dayProblem(e)); }
    finally { setLoading(false); }
  }, [w.where, id, seq, valid]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load, n]);
  useEffect(() => { if (w.where && minutes === null) setMinutes(Math.min(120, Math.max(5, w.where.minutes || 30))); }, [w.where, minutes]);

  const startDay = async () => {
    if (!w.where || busy) return;
    setBusy(true); setAct('');
    try {
      const s = await dayApi.start(id, seq, { minutesToday: minutes ?? 30, ...(tier ? { tier } : {}) });
      dayClock.start(id, seq);
      setStarted(s);
      setN((x) => x + 1);
    } catch (e) { setAct(dayProblem(e)); } finally { setBusy(false); }
  };
  const changeTier = async (t: Tier) => {
    if (busy || !started) return;
    setBusy(true); setAct('');
    try { setStarted(await dayApi.setTier(id, seq, t)); } catch (e) { setAct(dayProblem(e)); } finally { setBusy(false); }
  };
  const finish = async () => {
    if (busy) return;
    setBusy(true); setAct(''); setPending([]);
    try {
      const r = await dayApi.finish(id, seq, dayClock.seconds(id, seq, minutes ?? 0), finishId.current);
      dayClock.clear(id, seq);
      // the server just credited the day: refresh the shared progress (XP, streak) before the celebration, so Home and Rewards agree with it
      await Promise.race([api.progress().catch(() => null), new Promise((res) => setTimeout(res, 2500))]);
      setDetails(false);
      setSummary(r);
    } catch (e) {
      const ex = e as { code?: string; extra?: { missing?: string[] } };
      if (ex.code === 'BLOCKS_PENDING') setPending(ex.extra?.missing ?? []);
      setAct(dayProblem(e));
    } finally { setBusy(false); }
  };

  const go = (to: string) => { haptic(); navigate(to); };
  const blocks: BlockRow[] = started?.blocks ?? view?.blocks ?? [];
  const noneStarted = blocks.every((b) => b.state === 'planned' || b.state === 'deferred');
  const doneN = blocks.filter((b) => b.state === 'done').length;
  const countable = blocks.filter((b) => b.state !== 'deferred');
  const required = countable.filter((b) => b.key !== 'ext');
  const canFinish = required.length > 0 && required.every((b) => b.state === 'done');
  const card = view?.card ?? null;
  const milestoneKey = card?.milestone?.key as string | undefined;

  let body;
  if (!valid) body = <ErrorCard problem="notfound" />;
  else if (w.loading || (w.where && loading && !view && !loadErr)) body = <Loading label={l('learning.dayx.day.loading')} />;
  else if (w.error) body = <ErrorCard problem={w.error} onRetry={w.reload} />;
  else if (w.none) body = <div data-state="no-path"><Note>{l('learning.dayx.noPath')}<Button className="mt-3" onClick={() => go('/journey/start')}>{l('learning.home.startBtn')}</Button></Note></div>;
  else if (loadErr === 'levellocked') body = <LevelLocked />;
  else if (loadErr) body = <ErrorCard problem={loadErr === 'daily' ? 'rate' : (loadErr as 'other')} onRetry={() => setN((x) => x + 1)} />;
  else if (summary && !details) body = <DayComplete s={summary} id={id} seq={seq} onContinue={() => { clearTrack(id, seq); setDetails(true); }} />;
  else if (summary) body = <Summary s={summary} lang={l.lang} go={go} view={view} />;
  else if (view) {
    const v = offCalendar && levelPlan ? { ...view, state: 'planned' } : view;
    const locked = v.locked?.reason;
    const isRecap = !card;
    body = (
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-sec pb-4" data-state={v.state} data-day={v.seq}>
        <div>
          <div className="text-[13px] font-bold text-muted">{v.dayNo ? l('learning.common.dayOf', { n: v.dayNo, total: w.where?.enrollment.daysTotal ?? '' }) : dayLabel(v.plannedOn, l.lang)}</div>
          <h1 className="font-display font-extrabold text-[24px] leading-tight [html[lang=hi]_&]:leading-[1.4]" data-testid="day-title">{card?.title ?? l('learning.dayx.recap.title')}</h1>
          {card?.objective && <p className="text-[15px] text-muted mt-1 leading-snug" data-testid="day-objective">{card.objective}</p>}
        </div>

        {isRecap && (
          <Note tone="info" testId="recap-row" title={l(v.kind === 'mini_assessment' ? 'learning.dayx.recap.miniTitle' : 'learning.dayx.recap.title')}>
            {l(v.kind === 'mini_assessment' ? 'learning.catchup.mini' : 'learning.dayx.recap.body')}
            <Button className="mt-3" onClick={() => go(v.kind === 'mini_assessment' ? '/journey/milestone/mini' : '/journey/revision')}>{l(v.kind === 'mini_assessment' ? 'learning.milestone.start' : 'learning.dayx.recap.btn')}</Button>
          </Note>
        )}

        {!isRecap && v.state === 'planned' && locked && <LockedNote reason={locked} go={go} />}
        {!isRecap && v.state === 'planned' && !locked && (
          <>
            <Card className="flex flex-col gap-3" data-testid="day-plan">
              <div className="font-display font-extrabold text-[16px]">{l('learning.dayx.day.willDo')}</div>
              <ul className="flex flex-col gap-2 text-[15px] leading-snug">
                {!!(card?.vocabPhrases?.newItems.length) && <li><b>{l('learning.dayx.day.words')}</b>: {l('learning.dayx.day.newWords', { n: card!.vocabPhrases!.newItems.length })}</li>}
                {card?.speaking?.task && <li><b>{l('learning.block.speaking')}</b>: {card.speaking.task}</li>}
                {card?.listening?.task && <li><b>{l('learning.block.listening')}</b>: {card.listening.task}</li>}
                {card?.grammar?.pattern && <li><b>{l('learning.block.grammar')}</b>: {card.grammar.pattern}</li>}
                {card?.roleplay?.scenario && <li><b>{l('learning.block.roleplay')}</b>: {card.roleplay.scenario}</li>}
                {card?.homework?.task && <li><b>{l('learning.day.homework')}</b>: {card.homework.task}</li>}
              </ul>
              {card?.expectedOutcome && <p className="text-[14px] text-muted border-t border-ink/10 pt-2.5 leading-snug" data-testid="day-outcome"><b>{l('learning.dayx.day.outcome')}</b> {card.expectedOutcome}</p>}
            </Card>
            <Card className="flex flex-col gap-3">
              <div className="font-display font-extrabold text-[16px]">{l('learning.day.minutesToday')}</div>
              <div className="flex items-center gap-3"><Stepper value={minutes ?? 30} onChange={setMinutes} min={5} max={120} step={5} suffix={` ${l('learning.dayx.day.minShort')}`} /></div>
              <div className="font-display font-extrabold text-[16px] mt-1">{l('learning.day.tierPick')}</div>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={l('learning.day.tierPick')}>
                <Chip active={tier === ''} onClick={() => setTier('')}>{l('learning.dayx.tier.auto')}</Chip>
                {TIERS.map((t) => <Chip key={t} active={tier === t} onClick={() => setTier(t)}>{l(`learning.day.tier.${t}` as 'learning.day.tier.core')}</Chip>)}
              </div>
              <p className="text-[13px] text-muted">{l('learning.dayx.tier.note')}</p>
            </Card>
            {card?.optional?.vision && <VisionDayButton />}
            {act && <ActNote kind={act} go={go} />}
            <Button icon={<Play size={18} fill="currentColor" />} disabled={busy} onClick={() => void startDay()} data-testid="start-day">{busy ? l('learning.dayx.day.starting') : l('learning.day.start')}</Button>
          </>
        )}

        {!isRecap && v.state === 'in_progress' && started && (
          <>
            <Card className="flex flex-col gap-3" data-testid="block-list">
              <div className="flex items-center justify-between gap-2">
                <div className="font-display font-extrabold text-[16px]">{l('learning.dayx.day.blocks')}</div>
                <span className="text-[13px] font-bold text-muted" data-testid="day-progress">{l('learning.dayx.day.progress', { done: doneN, total: countable.length })}</span>
              </div>
              <Bar value={countable.length ? (doneN / countable.length) * 100 : 0} color="rgb(var(--mint))" />
              <div className="flex flex-col divide-y divide-ink/10">
                {blocks.map((b) => <BlockLine key={b.key} b={b} onOpen={() => go(`/journey/day/${seq}/block/${b.key}`)} />)}
              </div>
            </Card>
            {!!started.dueRevision.length && <p className="text-[14px] text-muted" data-testid="due-note">{l('learning.dayx.day.due', { n: started.dueRevision.length })}</p>}
            <Card className="flex flex-col gap-2.5" data-testid="tier-card">
              <div className="font-display font-extrabold text-[15px]">{l('learning.day.tierPick')}</div>
              <div className="flex flex-wrap gap-2">
                {TIERS.map((t) => (noneStarted
                  ? <Chip key={t} active={started.tier === t} onClick={() => void changeTier(t)}>{l(`learning.day.tier.${t}` as 'learning.day.tier.core')}</Chip>
                  : <span key={t} className={`min-h-[44px] px-4 inline-flex items-center rounded-full text-[14px] font-bold ${started.tier === t ? 'bg-cyan/15 text-cyan' : 'text-dim'}`}>{l(`learning.day.tier.${t}` as 'learning.day.tier.core')}</span>))}
              </div>
              {!noneStarted && <p className="text-[13px] text-muted">{l('learning.dayx.tier.locked')}</p>}
            </Card>
            <WhyCard open={whyOpen} onToggle={() => setWhyOpen((x) => !x)} program={whyProgram} adj={started.adjustments} />
            {card?.optional?.vision && <VisionDayButton />}
            {milestoneKey && (
              <Card className="flex flex-col gap-2" data-testid="checkpoint-card">
                <div className="font-display font-extrabold text-[15px] flex items-center gap-2"><Flag size={16} className="text-amber" aria-hidden />{l('learning.dayx.day.checkpoint')}</div>
                <Button variant="soft" onClick={() => go(`/journey/milestone/${milestoneKey}`)} data-testid="open-milestone">{l('learning.milestone.start')}</Button>
              </Card>
            )}
            {pending.length ? <Note tone="warn" role="alert" testId="blocks-pending">{l('learning.dayx.day.pending', { blocks: pending.map((k) => l(`learning.block.${k}` as 'learning.block.vocab')).join(', ') })}</Note> : act ? <ActNote kind={act} go={go} /> : null}
            <Button variant={canFinish ? 'primary' : 'soft'} icon={<CheckCircle2 size={18} />} disabled={busy} onClick={() => void finish()} data-testid="finish-day">{busy ? l('learning.dayx.day.finishing') : l('learning.day.complete')}</Button>
            {!canFinish && !!countable.length && <p className="text-[13px] text-muted text-center">{l('learning.dayx.day.finishHint')}</p>}
          </>
        )}

        {!isRecap && v.state === 'done' && (
          <>
            <Note tone="good" title={l('learning.day.wrapTitle')} testId="day-done">{l('learning.dayx.day.doneBody')}</Note>
            {card?.homework?.task && <Card><div className="font-display font-extrabold text-[15px]">{l('learning.day.homework')}</div><p className="text-[15px] mt-1">{card.homework.task}</p></Card>}
            {milestoneKey && <Button variant="soft" icon={<Flag size={18} />} onClick={() => go(`/journey/milestone/${milestoneKey}`)} data-testid="open-milestone">{l('learning.milestone.start')}</Button>}
            <Button variant="ghost" onClick={() => go('/journey/revision')}>{l('learning.dayx.sum.revise')}</Button>
            <Button onClick={() => go('/journey')}>{l('learning.dayx.sum.home')}</Button>
          </>
        )}

        {!isRecap && !['planned', 'in_progress', 'done'].includes(v.state) && (
          <Note testId="day-other">{l(`learning.road.state.${['credited', 'missed', 'absorbed', 'merged'].includes(v.state) ? v.state : 'planned'}` as 'learning.road.state.planned')}
            <Button variant="soft" className="mt-3" onClick={() => go('/journey/roadmap')}>{l('learning.home.roadmapBtn')}</Button></Note>
        )}
      </motion.div>
    );
  } else body = <Loading />;

  return <Frame title={l('learning.day.title')} back={() => navigate('/journey', { replace: true })}>{body}</Frame>;
}

// ------------------------------------------------------------------ parts
function BlockLine({ b, onOpen }: { b: BlockRow; onOpen: () => void }) {
  const l = useLT();
  const done = b.state === 'done'; const deferred = b.state === 'deferred'; const skipped = b.state === 'skipped';
  const open = !done && !deferred && !skipped;
  const inner = (
    <>
      <span aria-hidden className={`w-10 h-10 shrink-0 rounded-xl grid place-items-center font-display font-extrabold ${done ? 'bg-mint/15 text-mint' : 'bg-cyan/10 text-cyan'}`}>{done ? <CheckCircle2 size={20} /> : <BookOpen size={19} />}</span>
      <span className="flex-1 min-w-0 text-left">
        <span className="block font-display font-extrabold text-[15px] leading-tight">{l(`learning.block.${b.key}` as 'learning.block.vocab')}</span>
        <span className="block text-[13px] text-muted">{deferred ? l('learning.block.deferred') : done ? l('learning.block.done') : b.state === 'in_progress' ? l('learning.block.resume') : l('learning.common.minutes', { n: b.plannedMin })}</span>
      </span>
      {open ? <ChevronRight size={18} className="text-dim shrink-0" aria-hidden /> : null}
    </>
  );
  return open
    ? <button onClick={onOpen} data-testid={`block-${b.key}`} data-block-state={b.state} className="w-full min-h-[56px] py-2 flex items-center gap-3 active:bg-ink/[0.04]">{inner}</button>
    : <div data-testid={`block-${b.key}`} data-block-state={b.state} className="w-full min-h-[56px] py-2 flex items-center gap-3 opacity-80">{inner}</div>;
}

function WhyCard({ open, onToggle, program, adj }: { open: boolean; onToggle: () => void; program: string | null; adj: { ruleKey: string; msgKey: string; msgParams?: Record<string, string | number> }[] }) {
  const l = useLT();
  return (
    <Card className="flex flex-col gap-2" data-testid="why-card">
      <button onClick={onToggle} aria-expanded={open} className="min-h-[44px] flex items-center gap-2 text-left" data-testid="why-toggle">
        <Sparkles size={18} className="text-cyan shrink-0" aria-hidden /><span className="flex-1 font-display font-extrabold text-[15px]">{l('learning.adj.title')}</span>
        <ChevronDown size={18} className={`text-dim transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <ul className="flex flex-col gap-2 text-[14px] leading-snug" data-testid="why-list">
          {program && <li>{l.server(program)}</li>}
          {adj.length ? adj.map((a, k) => <li key={`${a.msgKey}-${k}`} data-adj={a.ruleKey}>{l.server(adjKey(a.msgKey), a.msgParams)}</li>) : <li>{l('learning.adj.none')}</li>}
        </ul>
      )}
    </Card>
  );
}

function LockedNote({ reason, go }: { reason: string; go: (to: string) => void }) {
  const l = useLT();
  const known = ['STAGE_LOCKED', 'CATCHUP_REQUIRED', 'PAUSED', 'FINAL_NOT_READY'].includes(reason);
  const to = reason === 'CATCHUP_REQUIRED' ? '/journey/catchup' : reason === 'PAUSED' ? '/journey/manage' : '/journey/roadmap';
  const btn = reason === 'CATCHUP_REQUIRED' ? 'learning.home.behindBtn' : reason === 'PAUSED' ? 'learning.home.resumeBtn' : 'learning.home.roadmapBtn';
  return (
    <Note tone="warn" testId="day-locked" title={l('learning.day.locked')}>
      <span data-lock={reason}>{known ? l(`learning.road.locked.${reason}` as 'learning.road.locked.PAUSED') : l('learning.day.locked')}</span>
      <Button variant="soft" className="mt-3" icon={<Lock size={16} />} onClick={() => go(to)}>{l(btn as 'learning.home.roadmapBtn')}</Button>
    </Note>
  );
}

function ActNote({ kind, go }: { kind: ReturnType<typeof dayProblem>; go: (to: string) => void }) {
  const l = useLT();
  if (kind === 'levellocked') return <LevelLocked />;
  if (kind === 'oneday') return <Note tone="info" testId="one-day">{l('learning.day.oneDayOnly')}<Button variant="soft" className="mt-3" onClick={() => go('/journey/revision')}>{l('learning.dayx.sum.revise')}</Button></Note>;
  if (kind === 'notyet') return <Note tone="info" testId="not-today">{l('learning.day.notToday')}</Note>;
  if (kind === 'paused') return <Note tone="warn" testId="paused"><Button variant="soft" onClick={() => go('/journey/manage')}>{l('learning.home.resumeBtn')}</Button></Note>;
  if (kind === 'catchup') return <Note tone="warn" testId="catchup-needed">{l('learning.road.locked.CATCHUP_REQUIRED')}<Button variant="soft" className="mt-3" onClick={() => go('/journey/catchup')}>{l('learning.home.behindBtn')}</Button></Note>;
  if (kind === 'locked') return <Note tone="warn" testId="locked">{l('learning.day.locked')}</Note>;
  if (kind === 'daily') return <Note tone="warn" role="alert" testId="daily-limit" title={l('learning.dayx.err.dailyTitle')}>{l('learning.dayx.err.daily')}</Note>;
  if (kind === 'conflict') return <Note tone="warn" role="alert" testId="conflict">{l('learning.err.conflict')}</Note>;
  return <Note tone="warn" role="alert" testId="act-error">{l(`learning.err.${kind === 'full' || kind === 'toolong' ? 'other' : kind}` as 'learning.err.other')}<Button variant="soft" className="mt-2" icon={<RotateCcw size={16} />} onClick={() => window.location.reload()}>{l('learning.common.retry')}</Button></Note>;
}

// ------------------------------------------------------------------ the summary after the day (honest: estimates only)
function Summary({ s, go, view }: { s: DayDoneOut; lang: string; go: (to: string) => void; view: DayView | null }) {
  const l = useLT();
  const moved = SKILLS.filter((k) => typeof s.deltas?.[k] === 'number' && s.deltas[k] !== 0);
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-sec pb-4" data-state="summary" data-testid="summary">
      <div className="flex items-center gap-3"><HeartHandshake size={30} className="text-mint" aria-hidden /><h1 className="font-display font-extrabold text-[24px] leading-tight">{l('learning.day.wrapTitle')}</h1></div>
      <p className="text-[16px] leading-snug" data-testid="sum-cheer">{l('learning.dayx.sum.cheer')}</p>

      <Card className="flex flex-col gap-2.5" data-testid="sum-skills">
        <div className="font-display font-extrabold text-[15px]">{l('learning.dayx.sum.skills')}</div>
        {SKILLS.map((k) => {
          const v = s.skills?.[k];
          if (typeof v !== 'number') return null;
          const d = s.deltas?.[k] ?? 0;
          return (
            <div key={k} className="flex items-center gap-2" data-skill={k}>
              <span className="flex-1 text-[15px] font-semibold">{l(`learning.skill.${k}` as 'learning.skill.speaking')}</span>
              <span className="text-[13px] text-muted">{d > 0 ? l('learning.dayx.sum.up') : d < 0 ? l('learning.dayx.sum.steady') : l('learning.dayx.sum.steady')}</span>
              <StrengthChip value={v} />
            </div>
          );
        })}
        {!moved.length && <p className="text-[13px] text-muted">{l('learning.dayx.sum.noMove')}</p>}
        <p className="text-[12.5px] text-muted">{l('learning.dayx.sum.estimateNote')}</p>
      </Card>

      {!!s.masteries?.length && (
        <Card className="flex flex-col gap-2.5" data-testid="sum-topics">
          <div className="font-display font-extrabold text-[15px]">{l('learning.dayx.sum.topics')}</div>
          {s.masteries.map((m) => (
            <div key={m.unit} className="flex items-center gap-2" data-unit={m.unit}>
              <span className="flex-1 text-[15px] font-semibold">{view?.card?.unitRefs?.some((r) => r.unit === m.unit) && view.card.title && s.masteries.length === 1 ? view.card.title : l('learning.dayx.sum.topic', { name: m.unit.charAt(0) + m.unit.slice(1).toLowerCase() })}</span>
              <StrengthChip value={m.mastery} />
            </div>
          ))}
        </Card>
      )}

      {s.homework?.task && <Card data-testid="sum-homework"><div className="font-display font-extrabold text-[15px]">{l('learning.day.homework')}</div><p className="text-[15px] mt-1 leading-snug">{s.homework.task}</p></Card>}
      {!!s.adjustmentsPreview?.length && (
        <Card data-testid="sum-tomorrow-plan"><div className="font-display font-extrabold text-[15px] mb-1">{l('learning.dayx.sum.tomorrowPlan')}</div>
          <ul className="text-[14px] text-muted flex flex-col gap-1.5">{s.adjustmentsPreview.map((a, k) => <li key={`${a.msgKey}-${k}`}>{l.server(adjKey(a.msgKey), a.msgParams)}</li>)}</ul></Card>
      )}
      {s.tomorrow?.title && <p className="text-[15px] font-semibold" data-testid="sum-tomorrow">{l('learning.day.tomorrow', { title: s.tomorrow.title })}</p>}
      {s.milestoneDue && <Button variant="soft" icon={<Flag size={18} />} onClick={() => go(`/journey/milestone/${s.milestoneDue!.key}`)} data-testid="sum-milestone">{l('learning.milestone.start')}</Button>}
      <Button variant="ghost" onClick={() => go('/journey/revision')} data-testid="sum-revise">{l('learning.dayx.sum.revise')}</Button>
      <Button onClick={() => go('/journey')} data-testid="sum-home">{l('learning.dayx.sum.home')}</Button>
    </motion.div>
  );
}

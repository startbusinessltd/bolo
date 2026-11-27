import { motion } from 'framer-motion';
import { ArrowRight, Check, ChevronRight, RotateCcw, Sparkles, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Bar, Button, Card, Chip, IconBadge, Pill, Screen, Skeleton, Swoosh, Title, item, stagger } from '@/components/ui';
import { api, type Plan as PlanData, type PlanDay } from '@/lib/api';
import { PLAN_KIND, isPlan, localPlan, nextPlanDay, planDayIndex, planRoute } from './parts/TutorParts';

type Status = 'loading' | 'ready' | 'offline';
type Busy = null | 'refresh' | number;   // number = the day being marked done

export default function Plan() {
  const navigate = useNavigate();
  const [plan, setPlan] = useState<PlanData | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [busy, setBusy] = useState<Busy>(null);
  const [problem, setProblem] = useState('');
  const [picked, setPicked] = useState<number | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(() => {
    setStatus('loading'); setProblem('');
    api.plan()
      .then((p) => { if (!alive.current) return; if (!isPlan(p)) throw new Error('bad plan'); setPlan(p); setStatus('ready'); })
      .catch(() => { if (!alive.current) return; setPlan(localPlan()); setStatus('offline'); });
  }, []);
  useEffect(() => { load(); }, [load]);

  const offline = status === 'offline';
  const next = plan ? nextPlanDay(plan) : null;
  const todayIdx = plan ? planDayIndex(plan) : 0;
  const weekOver = !!plan && !offline && (todayIdx >= plan.days.length || !next);
  const doneCount = plan ? plan.days.filter((d) => d.done).length : 0;
  // The one primary action: the next unfinished day (offline sample week: simply today's activity).
  const primary = !plan || weekOver ? null : offline ? plan.days[Math.min(todayIdx, plan.days.length - 1)] : next;
  const openDay = picked ?? primary?.day ?? null;

  const start = (d: PlanDay) => navigate(planRoute(d));

  const markDone = (d: PlanDay) => {
    if (busy !== null || offline) return;
    setBusy(d.day); setProblem('');
    api.planDone(d.day)
      .then((p) => { if (!alive.current) return; if (!isPlan(p)) throw new Error('bad plan'); setPlan(p); setPicked(null); })
      .catch(() => { if (alive.current) setProblem('Could not save that just now. Please try again.'); })
      .finally(() => { if (alive.current) setBusy(null); });
  };

  const rebuild = () => {
    if (busy !== null) return;
    setBusy('refresh'); setProblem('');
    api.refreshPlan()
      .then((p) => { if (!alive.current) return; if (!isPlan(p)) throw new Error('bad plan'); setPlan(p); setPicked(null); setStatus('ready'); })
      .catch(() => { if (alive.current) setProblem('Could not build a new plan just now. Your current week is unchanged.'); })
      .finally(() => { if (alive.current) setBusy(null); });
  };

  const footer = status === 'loading' || !plan ? undefined
    : weekOver ? <Button icon={<Sparkles size={18} />} disabled={busy !== null} onClick={rebuild}>{busy === 'refresh' ? 'Building your week…' : 'Build next week'}</Button>
    : primary ? <Button icon={<ArrowRight size={18} />} onClick={() => start(primary)}><span className="truncate">Start: {primary.title}</span></Button>
    : undefined;

  return (
    <Screen back footer={footer}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 pt-1 pb-6">
        <motion.div variants={item} className="mb-2">
          <Title lead="Built around you, one day at a time">Your <em>plan</em></Title>
        </motion.div>

        {status === 'loading' || !plan ? (
          <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading your plan">
            <Skeleton className="h-[132px] w-full !rounded-[28px]" />
            {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-[72px] w-full !rounded-[28px]" />)}
          </div>
        ) : (
          <>
            {offline && (
              <motion.div variants={item}>
                <Card className="flex items-center gap-3">
                  <IconBadge tone="soft" size={40}><WifiOff size={18} /></IconBadge>
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-bold text-[15px]">You are offline</div>
                    <div className="text-[13px] text-muted">This is a sample week. Your personal plan loads when you are back online.</div>
                  </div>
                  <Chip icon={<RotateCcw size={15} />} onClick={load}>Retry</Chip>
                </Card>
              </motion.div>
            )}

            <motion.div variants={item}>
              <Card glow className="relative overflow-hidden !p-5">
                <Swoosh className="opacity-50" />
                <div className="relative">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[13px] font-medium text-muted">{offline ? 'Sample focus' : "This week's focus"}</div>
                    {!offline && plan.week > 0 && <Pill>Week {plan.week}</Pill>}
                  </div>
                  <div className="mt-1.5 font-display font-extrabold text-[22px] leading-snug">{plan.focus || 'Speaking a little every day'}</div>
                  {!offline && (
                    <>
                      <Bar value={(doneCount / plan.days.length) * 100} className="!h-3 mt-4" />
                      <p className="mt-2 text-[13px] text-muted tabular-nums">{doneCount} of {plan.days.length} days done{weekOver && next ? ' · this week has ended' : ''}</p>
                    </>
                  )}
                </div>
              </Card>
            </motion.div>

            {plan.days.map((d, i) => {
              const meta = PLAN_KIND[d.kind] ?? PLAN_KIND.talk;
              const isToday = i === todayIdx;
              const isNext = primary?.day === d.day;
              const open = openDay === d.day && !d.done;
              return (
                <motion.div key={d.day} variants={item}>
                  <Card onClick={() => setPicked(d.day)} className={isToday ? '!border-cyan/60' : ''} aria-expanded={open}>
                    <div className="flex items-center gap-3">
                      {d.done
                        ? <span className="w-10 h-10 rounded-full grid place-items-center bg-mint/15 border border-mint/50 text-mint shrink-0"><Check size={18} strokeWidth={3} /></span>
                        : <IconBadge tone={isNext ? 'solid' : 'soft'} size={40}><meta.Icon size={18} /></IconBadge>}
                      <div className="flex-1 min-w-0">
                        <div className="text-[12px] font-medium text-muted">Day {i + 1}{isToday ? <span className="text-cyan font-semibold"> · Today</span> : ''}</div>
                        <div className={`font-display font-bold text-[16px] leading-tight truncate ${d.done ? 'text-muted' : ''}`}>{d.title}</div>
                        <div className="mt-0.5 text-[12px] text-muted">{meta.label} · {d.minutes} min{d.done ? ' · Done' : ''}</div>
                      </div>
                      {!d.done && !open && <ChevronRight size={20} className="text-dim shrink-0" />}
                    </div>
                    {open && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {!isNext && <Chip className="!text-cyan !border-cyan/60 font-semibold" icon={<ArrowRight size={15} />} onClick={() => start(d)}>Start</Chip>}
                        {!offline && <Chip icon={<Check size={15} />} onClick={() => markDone(d)}>{busy === d.day ? 'Saving…' : 'Mark done'}</Chip>}
                        {isNext && <span className="self-center text-[13px] text-muted">Up next — start it below.</span>}
                      </div>
                    )}
                  </Card>
                </motion.div>
              );
            })}

            {problem && <motion.p variants={item} role="alert" className="text-[13px] text-amber px-1">{problem}</motion.p>}

            {!offline && (
              <motion.div variants={item}>
                <Card className="flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-bold text-[15px]">Too easy or too hard?</div>
                    <div className="text-[13px] text-muted">A fresh week is built from your recent talks and game results.</div>
                  </div>
                  {!weekOver && <Chip icon={<Sparkles size={15} />} onClick={rebuild}>{busy === 'refresh' ? 'Adjusting…' : 'Adjust my plan'}</Chip>}
                </Card>
              </motion.div>
            )}
          </>
        )}
      </motion.div>
    </Screen>
  );
}

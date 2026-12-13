import { motion } from 'framer-motion';
import { ArrowRight, Check, ChevronRight, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FailCard } from '@/components/Safety';
import { Aurora, Button, Card, Chip, Screen, Skeleton, Title, item, stagger } from '@/components/ui';
import { api, whyFailed, type FailKind, type Plan as PlanData, type PlanDay } from '@/lib/api';
import { useT, type Key } from '@/lib/i18n';
import { useTopicText } from './parts/LoopCard';
import { PLAN_KIND, isPlan, localPlan, nextPlanDay, planDayIndex, planRoute } from './parts/TutorParts';

type Status = 'loading' | 'ready' | 'offline';
type Busy = null | 'refresh' | number;   // number = the day being marked done

export default function Plan() {
  const t = useT();
  const topicText = useTopicText();
  const navigate = useNavigate();
  const [plan, setPlan] = useState<PlanData | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [busy, setBusy] = useState<Busy>(null);
  const [problem, setProblem] = useState('');
  const [why, setWhy] = useState<FailKind>('unreachable');   // why the personal plan could not be loaded
  const [picked, setPicked] = useState<number | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(() => {
    setStatus('loading'); setProblem('');
    api.plan()
      .then((p) => { if (!alive.current) return; if (!isPlan(p)) throw new Error('bad plan'); setPlan(p); setStatus('ready'); })
      .catch((e) => { if (!alive.current) return; setWhy(whyFailed(e)); setPlan(localPlan()); setStatus('offline'); });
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
      .catch(() => { if (alive.current) setProblem(t('plan.saveFailed')); })
      .finally(() => { if (alive.current) setBusy(null); });
  };

  const rebuild = () => {
    if (busy !== null) return;
    setBusy('refresh'); setProblem('');
    api.refreshPlan()
      .then((p) => { if (!alive.current) return; if (!isPlan(p)) throw new Error('bad plan'); setPlan(p); setPicked(null); setStatus('ready'); })
      .catch(() => { if (alive.current) setProblem(t('plan.rebuildFailed')); })
      .finally(() => { if (alive.current) setBusy(null); });
  };

  const footer = status === 'loading' || !plan ? undefined
    : weekOver ? <Button icon={<Sparkles size={18} />} disabled={busy !== null} onClick={rebuild}>{busy === 'refresh' ? t('plan.building') : t('plan.buildNext')}</Button>
    : primary ? <Button icon={<ArrowRight size={18} />} onClick={() => start(primary)}><span className="min-w-0 text-left text-[15px] leading-tight line-clamp-2">{t('plan.startDay', { title: topicText(primary.title) })}</span></Button>
    : undefined;

  return (
    <Screen back footer={footer}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 pt-1 pb-6">
        <motion.div variants={item} className="mb-2">
          <Title lead={t('plan.lead')}>{t.rich('plan.title')}</Title>
        </motion.div>

        {status === 'loading' || !plan ? (
          <div className="flex flex-col gap-3" aria-busy="true" aria-label={t('plan.loading')}>
            <Skeleton className="h-[132px] w-full !rounded-[28px]" />
            {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-[72px] w-full !rounded-[28px]" />)}
          </div>
        ) : (
          <>
            {offline && (
              <motion.div variants={item}>
                <FailCard kind={why} what={t('planx.what')} onRetry={load} note={t('planx.sample')} />
              </motion.div>
            )}

            <motion.div variants={item}>
              <div className="relative overflow-hidden grad-btn rounded-xl3 p-5 shadow-glow">
                <span aria-hidden className="absolute -right-10 -top-12 w-40 h-40 rounded-full bg-white/10" />
                <span aria-hidden className="absolute right-8 -bottom-16 w-32 h-32 rounded-full bg-white/10" />
                <div className="relative">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[12px] font-bold tracking-[0.08em] uppercase text-white/80">{offline ? t('plan.sampleFocus') : t('plan.weekFocus')}</div>
                    {!offline && plan.week > 0 && <span className="h-8 px-3 rounded-full bg-white text-cyan text-[13px] font-bold inline-flex items-center">{t('plan.week', { n: plan.week })}</span>}
                  </div>
                  <div className="mt-2 font-display font-extrabold text-[24px] leading-snug">{plan.focus ? topicText(plan.focus) : t('plan.focusDefault')}</div>
                  {!offline && (
                    <>
                      <div className="mt-4 h-3 rounded-full bg-white/25 overflow-hidden" role="img" aria-label={t('plan.daysDone', { n: doneCount, total: plan.days.length })}>
                        <div className="h-full rounded-full bg-white transition-[width] duration-500" style={{ width: `${(doneCount / plan.days.length) * 100}%` }} />
                      </div>
                      <p className="mt-2 text-[13px] font-medium text-white/85 tabular-nums">{t('plan.daysDone', { n: doneCount, total: plan.days.length })}{weekOver && next ? t('plan.weekEnded') : ''}</p>
                    </>
                  )}
                </div>
              </div>
            </motion.div>

            {plan.days.map((d, i) => {
              const meta = PLAN_KIND[d.kind] ?? PLAN_KIND.talk;
              const isToday = i === todayIdx;
              const isNext = primary?.day === d.day;
              const open = openDay === d.day && !d.done;
              return (
                <motion.div key={d.day} variants={item}>
                  <Card onClick={() => setPicked(d.day)} className={`!rounded-[24px] ${isToday ? '!border-cyan/60' : ''}`} aria-expanded={open}>
                    <div className="flex items-center gap-3">
                      {d.done
                        ? <span className="w-12 h-12 rounded-[16px] grid place-items-center bg-mint/15 text-mint shrink-0"><Check size={20} strokeWidth={3} /></span>
                        : <span className={`w-12 h-12 rounded-[16px] grid place-items-center shrink-0 ${isNext ? 'grad-btn' : 'bg-cyan/10 text-cyan'}`}><meta.Icon size={20} /></span>}
                      <div className="flex-1 min-w-0">
                        <div className="text-[11px] font-bold tracking-[0.06em] uppercase text-muted">{t('plan.day', { n: i + 1 })}{isToday ? <span className="text-cyan">{t('plan.today')}</span> : ''}</div>
                        <div className={`font-display font-bold text-[16px] leading-tight line-clamp-2 ${d.done ? 'text-muted' : ''}`}>{topicText(d.title)}</div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span className="h-6 px-2.5 rounded-full bg-cyan/10 text-cyan text-[12px] font-bold inline-flex items-center">{t(`kind.${PLAN_KIND[d.kind] ? d.kind : 'talk'}` as Key)}</span>
                          <span className="h-6 px-2.5 rounded-full bg-amber/15 text-amber text-[12px] font-bold inline-flex items-center">{t('plan.min', { n: d.minutes })}</span>
                          {d.done && <span className="h-6 px-2.5 rounded-full bg-mint/15 text-mint text-[12px] font-bold inline-flex items-center">{t('plan.done')}</span>}
                        </div>
                      </div>
                      {!d.done && !open && <ChevronRight size={20} className="text-dim shrink-0" />}
                    </div>
                    {open && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {!isNext && <Chip className="!text-cyan !border-cyan/60 font-semibold" icon={<ArrowRight size={15} />} onClick={() => start(d)}>{t('plan.start')}</Chip>}
                        {!offline && <Chip icon={<Check size={15} />} onClick={() => markDone(d)}>{busy === d.day ? t('plan.saving') : t('plan.markDone')}</Chip>}
                        {isNext && <span className="self-center text-[13px] text-muted">{t('plan.upNext')}</span>}
                      </div>
                    )}
                  </Card>
                </motion.div>
              );
            })}

            {problem && <motion.p variants={item} role="alert" className="text-[13px] text-amber px-1">{problem}</motion.p>}

            {!offline && (
              <motion.div variants={item}>
                <Card className="!rounded-[24px] flex items-center gap-3">
                  <span className="w-11 h-11 rounded-full grid place-items-center bg-amber/15 text-amber shrink-0"><SlidersHorizontal size={19} /></span>
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-bold text-[15px]">{t('plan.tooEasy')}</div>
                    <div className="text-[13px] text-muted">{t('plan.freshWeek')}</div>
                  </div>
                  {!weekOver && <Chip className="shrink-0" icon={<Sparkles size={15} />} onClick={rebuild}>{busy === 'refresh' ? t('plan.adjusting') : t('plan.adjust')}</Chip>}
                </Card>
              </motion.div>
            )}
          </>
        )}
      </motion.div>
    </Screen>
  );
}

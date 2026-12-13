import { motion } from 'framer-motion';
import { ArrowRight, Check, Lightbulb, List, Lock, MessageCircle, RotateCcw, Route, Star, TrendingUp, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, Card, Chip, CountUp, Pill, Screen, Skeleton, item, stagger } from '@/components/ui';
import { api, whyFailed, type FailKind } from '@/lib/api';
import { failCopy } from '@/components/Safety';
import { useT, type Key, type TFn } from '@/lib/i18n';
import { CEFR } from '@/lib/data';
import { levelFromXp, measuredLevel, useStore, weekMinutes, type Dna, type Progress as ServerProgress, type Session } from '@/lib/store';
import { MinutesBars, SkillRadar } from './parts/ProgressCharts';
import { IntelligenceCard } from './parts/IntelligenceCard';
import { TrendLine } from './parts/TutorParts';

const DAY = 86400000;
/** Day initials, Sunday first (phrase-book keys). */
const INITIALS = ['progress.day0', 'progress.day1', 'progress.day2', 'progress.day3', 'progress.day4', 'progress.day5', 'progress.day6'] as const;

const pct = (correct: number, total: number) => (total > 0 ? Math.max(0, Math.min(100, Math.round((correct / total) * 100))) : null);

/** Where each skill is best practised. */
const SKILL_NEXT: Record<string, { to: string }> = {
  vocabulary: { to: '/quiz/vocab' },
  grammar: { to: '/quiz/grammar' },
  pronunciation: { to: '/quiz/pronounce' },
  listening: { to: '/quiz/listen' },
  speaking: { to: '/quiz/daily' },
  conversation: { to: '/live' },
};
/** The skill's name and its suggested action, from the phrase book. */
const skillNext = (t: TFn, k: string) => ({ to: SKILL_NEXT[k].to, label: t(`progress.skill.${k}` as Key), action: t(`progress.act.${k}` as Key) });

/** A simple rule, not an AI report: the skill with the lowest result so far (game answers first, level check second). */
function recommend(t: TFn, p: ServerProgress | null, dna: Dna | null): { label: string; to: string; action: string; why: string } | null {
  const played = Object.entries(p?.stats?.bySkill ?? {})
    .filter(([k, v]) => SKILL_NEXT[k] && v && v.total >= 5)
    .map(([k, v]) => ({ k, score: (v.correct / v.total) * 100 }))
    .sort((a, b) => a.score - b.score);
  if (played.length) {
    const w = played[0];
    const n = skillNext(t, w.k);
    return { ...n, why: t('progress.whyGame', { skill: n.label, n: Math.round(w.score) }) };
  }
  if (dna) {
    const w = Object.entries(dna.skills).filter(([k]) => SKILL_NEXT[k]).sort((a, b) => a[1] - b[1])[0];
    if (w) { const n = skillNext(t, w[0]); return { ...n, why: t('progress.whyCheck', { skill: t.lang === 'en' ? n.label.toLowerCase() : n.label, n: Math.round(w[1]) }) }; }
  }
  return null;
}

function Accuracy({ label, value, empty }: { label: string; value: number | null; empty: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[14px] font-semibold">{label}</span>
        {value === null ? <span className="text-[12px] text-dim">{empty}</span> : <span className="font-display font-extrabold text-[18px] tabular-nums">{value}<span className="text-[12px] font-medium text-muted">%</span></span>}
      </div>
      <Bar value={value ?? 0} className="!h-2.5 mt-1.5" />
    </div>
  );
}

function Num({ value, unit, label }: { value: number; unit?: string; label: string }) {
  return (
    <div className="min-w-0">
      <div className="font-display font-extrabold text-[28px] leading-none tabular-nums"><CountUp to={value} />{unit && <span className="ml-1 text-[12px] font-semibold text-muted">{unit}</span>}</div>
      <div className="mt-1.5 text-[12px] font-semibold text-muted">{label}</div>
    </div>
  );
}

/** Minutes per week for the last 4 weeks; index 3 = the current 7 days. */
function monthMinutes(sessions: Session[]) {
  const out = [0, 0, 0, 0];
  const end = new Date(); end.setHours(23, 59, 59, 999);
  sessions.forEach((s) => { const w = Math.floor((end.getTime() - s.date) / (7 * DAY)); if (w >= 0 && w < 4) out[3 - w] += s.seconds / 60; });
  return out.map((m) => Math.round(m));
}

/** Small stat tile in the three-across row. */
function Tile({ value, unit, label, tone = 'ink' }: { value: number; unit?: string; label: string; tone?: 'ink' | 'amber' | 'mint' }) {
  const c = { ink: 'text-ink', amber: 'text-amber', mint: 'text-mint' }[tone];
  return (
    <div className="glass rounded-[22px] p-3.5 min-w-0 flex flex-col gap-0.5">
      <div className={`font-display font-extrabold text-[22px] leading-tight tabular-nums truncate ${c}`}><CountUp to={value} />{unit && <span className="ml-1 text-[12px] font-bold">{unit}</span>}</div>
      <div className="text-[11px] font-bold text-muted truncate">{label}</div>
    </div>
  );
}

/** Compact link tile in the three-across row: tinted square icon + bold label. */
function LinkTile({ icon, label, tint, onClick, sub }: { icon: ReactNode; label: string; tint: string; onClick: () => void; sub?: string }) {
  return (
    <motion.button whileTap={{ scale: 0.96 }} onClick={onClick} aria-label={sub ? `${label}, ${sub}` : label}
      className="glass rounded-[20px] min-h-[76px] px-2 py-3 flex flex-col items-center justify-center gap-1.5 text-center min-w-0">
      <span className={`w-8 h-8 rounded-[10px] grid place-items-center shrink-0 ${tint}`}>{icon}</span>
      <span className="font-display font-extrabold text-[13px] leading-tight whitespace-nowrap max-w-full truncate">{label}</span>
    </motion.button>
  );
}

type Stop = 'done' | 'now' | 'next' | 'locked';

/** One stop on the level path (drawn on the blue hero, so white-based). */
function PathNode({ code, state }: { code: string; state: Stop }) {
  const t = useT();
  const look = {
    done: 'bg-mint text-white',
    now: 'bg-amber text-white ring-[5px] ring-amber/30',
    next: 'border-[2.5px] border-dashed border-amber bg-white/10 text-white',
    locked: 'bg-white/20 text-white/80',
  }[state];
  const cap = { done: code, now: t('progress.pathNow'), next: t('progress.pathNext'), locked: code }[state];
  return (
    <div className="relative flex flex-col items-center gap-1.5 w-[52px]">
      <span className={`w-[46px] h-[46px] rounded-full grid place-items-center font-display font-extrabold text-[14px] ${look}`}>
        {state === 'done' ? <Check size={20} strokeWidth={3} aria-hidden /> : state === 'locked' ? <Lock size={16} strokeWidth={2.5} aria-hidden /> : code}
      </span>
      <span className={`text-[12px] font-extrabold ${state === 'now' ? 'text-white' : 'text-white/75'}`}>{cap}</span>
    </div>
  );
}

export default function Progress() {
  const t = useT();
  const navigate = useNavigate();
  const [range, setRange] = useState<'week' | 'month'>('week');
  const sessions = useStore((s) => s.sessions);
  // only a level that was really measured counts (a skipped level check leaves nothing to show)
  const dna = useStore((s) => (measuredLevel(s.dna) ? s.dna : null));
  const xp = useStore((s) => s.xp);
  const streak = useStore((s) => s.streak);
  const words = useStore((s) => s.vocab.length);
  const masteredCount = useStore((s) => s.mastered.length);

  // Server-backed numbers. `api.progress()` writes the answer into the store; the last saved copy shows while offline.
  const server = useStore((s) => s.progress);
  const [sync, setSync] = useState<'loading' | 'ok' | 'offline'>('loading');
  const [tries, setTries] = useState(0);
  const [why, setWhy] = useState<FailKind>('unreachable');
  useEffect(() => {
    let on = true;
    setSync('loading');
    api.progress().then(() => { if (on) setSync('ok'); }).catch((e) => { if (on) { setWhy(whyFailed(e)); setSync('offline'); } });
    return () => { on = false; };
  }, [tries]);

  const stats = server?.stats;
  const xpWeek = useMemo(() => { const w = (server?.week ?? []).slice(-7).map((n) => Math.max(0, Math.round(Number(n) || 0))); return [...Array(Math.max(0, 7 - w.length)).fill(0) as number[], ...w]; }, [server]);
  const dayLabels = useMemo(() => { const today = new Date().getDay(); return Array.from({ length: 7 }, (_, i) => t(INITIALS[(today - 6 + i + 14) % 7])); }, [t]);
  // Fluency per analysed conversation, oldest first (saved on this phone by the recap screen).
  const fluency = useMemo(() => sessions.filter((s) => s.scores).slice(0, 8).reverse().map((s) => s.scores!.fluency), [sessions]);
  const fluencyDelta = fluency.length > 1 ? Math.round(fluency[fluency.length - 1] - fluency[0]) : 0;
  const tip = useMemo(() => recommend(t, server, dna), [t, server, dna]);

  const lv = levelFromXp(xp);
  const cefr = dna?.level ?? '';
  const idx = CEFR.indexOf(cefr as (typeof CEFR)[number]);
  const next = idx >= 0 && idx < CEFR.length - 1 ? CEFR[idx + 1] : null;

  const chart = useMemo(() => {
    if (range === 'week') {
      const today = new Date().getDay();
      return { values: weekMinutes(sessions), labels: Array.from({ length: 7 }, (_, i) => t(INITIALS[(today - 6 + i + 14) % 7])), highlight: 6 };
    }
    return { values: monthMinutes(sessions), labels: [t('progress.wk3'), t('progress.wk2'), t('progress.wkLast'), t('progress.wkThis')], highlight: 3 };
  }, [range, sessions, t]);
  const total = chart.values.reduce((a, b) => a + b, 0);

  const avgWpm = useMemo(() => {
    const since = Date.now() - (range === 'week' ? 7 : 28) * DAY;
    const w = sessions.filter((s) => s.wpm && s.wpm > 0 && s.date >= since).map((s) => s.wpm as number);
    return w.length ? Math.round(w.reduce((a, b) => a + b, 0) / w.length) : 0;
  }, [sessions, range]);

  const radar = dna ? [
    { label: t('progress.skill.speaking'), value: dna.skills.speaking }, { label: t('progress.skill.listening'), value: dna.skills.listening }, { label: t('progress.skill.grammar'), value: dna.skills.grammar },
    { label: t('progress.skill.vocabulary'), value: dna.skills.vocabulary }, { label: t('progress.skill.pronunciation'), value: dna.skills.pronunciation },
  ] : null;
  const empty = sessions.length === 0;

  // four stops on the CEFR path around the measured level
  const pathStart = idx >= 0 ? Math.max(0, Math.min(idx - 1, CEFR.length - 4)) : 0;
  const path = idx >= 0 ? CEFR.slice(pathStart, pathStart + 4).map((code, i) => {
    const at = pathStart + i;
    return { code, state: (at < idx ? 'done' : at === idx ? 'now' : at === idx + 1 ? 'next' : 'locked') as Stop };
  }) : [];
  const nowAt = path.findIndex((p) => p.state === 'now');
  const xpPct = Math.min(100, (lv.into / lv.need) * 100);

  return (
    <Screen back>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 pt-1 pb-6">
        <motion.div variants={item} className="flex items-center justify-between gap-3 mb-1">
          <h1 className="font-display font-extrabold text-[30px] leading-none tracking-tight">{t('progress.title')}</h1>
          <div role="group" aria-label={t('progress.range')} className="flex p-1 rounded-full bg-surface2 shrink-0">
            {(['week', 'month'] as const).map((r) => (
              <button key={r} onClick={() => setRange(r)} aria-pressed={range === r}
                className={`min-h-[40px] px-4 rounded-full font-display font-extrabold text-[14px] transition-colors ${range === r ? 'bg-ink text-bg' : 'text-muted'}`}>
                {r === 'week' ? t('progress.week') : t('progress.month')}
              </button>
            ))}
          </div>
        </motion.div>

        {/* level path hero */}
        <motion.div variants={item}>
          <div className="grad-btn rounded-[26px] p-4 relative overflow-hidden">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-display font-extrabold text-[16px]">{t('progress.levelPath')}</span>
              <span className="text-[12px] font-bold text-white/80 tabular-nums">{t('progress.levelToGo', { level: lv.level, n: lv.need - lv.into })}</span>
            </div>
            {cefr ? (
              <div className="relative mt-4 flex justify-between items-start" role="img" aria-label={next ? t('progress.levelAriaNext', { level: cefr, next }) : t('progress.levelAriaTop', { level: cefr })}>
                <span aria-hidden className="absolute left-[26px] right-[26px] top-[21px] h-1 rounded-full bg-white/25" />
                {nowAt > 0 && <span aria-hidden className="absolute left-[26px] top-[21px] h-1 rounded-full bg-mint" style={{ width: `calc((100% - 52px) * ${nowAt / Math.max(1, path.length - 1)})` }} />}
                {path.map((p) => <PathNode key={p.code} code={p.code} state={p.state} />)}
              </div>
            ) : (
              <div className="mt-3">
                <div className="font-display font-extrabold text-[24px] leading-tight">{t('progress.notMeasured')}</div>
                <p className="text-[13px] text-white/80 mt-1">{t('progress.notMeasuredBody')}</p>
                <button onClick={() => navigate('/assessment')} className="mt-3 min-h-[44px] px-4 rounded-full bg-white text-cyan font-display font-extrabold text-[14px] inline-flex items-center gap-2">
                  {t('progress.takeCheck')} <ArrowRight size={15} />
                </button>
              </div>
            )}
            <div className="mt-4 h-2 rounded-full bg-white/25 overflow-hidden" role="progressbar" aria-label={t('progress.xpToNext')} aria-valuenow={Math.round(xpPct)} aria-valuemin={0} aria-valuemax={100}>
              <motion.div className="h-full rounded-full bg-white" initial={{ width: 0 }} animate={{ width: `${xpPct}%` }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />
            </div>
            <p className="text-[12px] font-semibold text-white/80 mt-1.5 tabular-nums">{lv.into} / {lv.need} XP</p>
          </div>
        </motion.div>

        {/* A8: My Language Intelligence (only once there is a real talk to measure) */}
        {!empty && <motion.div variants={item}><IntelligenceCard /></motion.div>}

        {empty ? (
          <motion.div variants={item}>
            {/* compact empty state (kept under ~180px): icon, one line of copy, one action */}
            <Card className="!rounded-[24px] !p-4 max-h-[180px]">
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-full grid place-items-center bg-cyan/10 text-cyan shrink-0"><TrendingUp size={20} aria-hidden /></span>
                <div className="min-w-0">
                  <div className="font-display font-extrabold text-[16px] leading-tight">{t('progress.emptyTitle')}</div>
                  <p className="text-[13px] text-muted mt-0.5">{t('progress.emptyBody')}</p>
                </div>
              </div>
              <button onClick={() => navigate('/live')} className="grad-btn mt-3 w-full min-h-[44px] rounded-full font-display font-extrabold text-[14px] inline-flex items-center justify-center gap-2">
                {t('progress.startTalking')} <ArrowRight size={15} aria-hidden />
              </button>
            </Card>
          </motion.div>
        ) : (
          <>
            <motion.div variants={item}>
              <Card className="!rounded-[24px] !p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-display font-extrabold text-[16px]">{t('progress.minutesSpoken')}</span>
                  <span className="font-display font-extrabold text-[22px] text-mint tabular-nums">{total} <span className="text-[12px] font-bold text-muted">{range === 'week' ? t('progress.thisWeek') : t('progress.thisMonth')}</span></span>
                </div>
                <div className="mt-3"><MinutesBars key={range} {...chart} unit={t('progress.min')} /></div>
              </Card>
            </motion.div>

            <motion.div variants={item} className="grid grid-cols-3 gap-2">
              <Tile value={streak} unit={t.plural('progress.day', streak)} label={t('progress.streak')} tone="amber" />
              <Tile value={avgWpm} label={t('progress.wpm')} />
              <Tile value={words} label={t('progress.wordsLearned')} tone="mint" />
            </motion.div>
          </>
        )}

        <motion.div variants={item} className="grid grid-cols-3 gap-2">
          <LinkTile icon={<Route size={17} />} label={t('progress.myPlan')} tint="bg-amber/15 text-amber" onClick={() => navigate('/plan')} />
          <LinkTile icon={<List size={17} />} label={t('progress.allChats')} tint="bg-cyan/10 text-cyan" sub={empty ? t('progress.allChatsEmpty') : t.plural('progress.convos', sessions.length)} onClick={() => navigate('/timeline')} />
          <LinkTile icon={<Star size={17} fill="currentColor" />} label={t('progress.skillMap')} tint="bg-violet/15 text-violet" sub={masteredCount ? t.plural('progress.mastered', masteredCount) : t('progress.masterFirst')} onClick={() => navigate('/galaxy')} />
        </motion.div>

        {/* what to do next: a local rule on the learner's own numbers */}
        <motion.div variants={item}>
          <Card className="!rounded-[24px] !p-4">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-full grid place-items-center bg-amber/15 text-amber shrink-0"><Lightbulb size={19} /></span>
              <div className="font-display font-extrabold text-[16px]">{t('progress.next')}</div>
            </div>
            <p className="mt-3 text-[14px] leading-snug text-ink/90">{tip ? tip.why : t('progress.nextEmpty')}</p>
            {tip && <div className="mt-3 flex flex-wrap gap-2"><Chip className="!text-cyan !border-cyan/60 font-semibold" icon={<ArrowRight size={15} />} onClick={() => navigate(tip.to)}>{tip.action}</Chip></div>}
            <p className="mt-3 text-[12px] text-dim">{t('progress.nextNote')}</p>
          </Card>
        </motion.div>

        {/* server-backed analytics */}
        {!server && sync === 'loading' && (
          <motion.div variants={item} className="flex flex-col gap-3" aria-busy="true" aria-label={t('progress.loading')}>
            <Skeleton className="h-[150px] w-full !rounded-[24px]" />
            <Skeleton className="h-[170px] w-full !rounded-[24px]" />
          </motion.div>
        )}
        {!server && sync === 'offline' && (
          <motion.div variants={item}>
            <Card className="!rounded-[24px] flex items-center gap-3">
              <span className="w-10 h-10 rounded-full grid place-items-center bg-rose/10 text-rose shrink-0"><WifiOff size={18} /></span>
              <div className="flex-1 min-w-0">
                <div className="font-display font-bold text-[15px]">{failCopy(why, t('play.progress.what')).title}</div>
                <div className="text-[13px] text-muted">{why === 'unavailable' ? t('progress.failUnavailable') : why === 'offline' ? t('progress.failOffline') : t('progress.failUnreachable')} {t('progress.failSaved')}</div>
              </div>
              <Chip icon={<RotateCcw size={15} />} onClick={() => setTries((n) => n + 1)}>{t('progress.retry')}</Chip>
            </Card>
          </motion.div>
        )}
        {server && stats && (
          <>
            <motion.div variants={item}>
              <Card className="!rounded-[24px] !p-4">
                <div className="flex items-center justify-between gap-2 min-h-[32px]">
                  <div className="font-display font-extrabold text-[16px]">{t('progress.allTime')}</div>
                  {sync === 'offline' && <button onClick={() => setTries((n) => n + 1)} aria-label={t('progress.lastSavedAria')} className="min-h-[44px] -my-2 flex items-center"><Pill tone="amber" icon={<WifiOff size={14} />}>{why === 'offline' ? t('progress.offlineSaved') : t('progress.notUpdatedSaved')}</Pill></button>}
                  {sync === 'loading' && <span className="text-[12px] text-dim">{t('progress.updating')}</span>}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-5">
                  <Num value={Math.round((stats.speakSeconds || 0) / 60)} unit={t('progress.min')} label={t('progress.speakingTime')} />
                  <Num value={stats.words || 0} label={t('progress.wordsLearned')} />
                  <Num value={server.streak || 0} unit={t.plural('progress.day', server.streak || 0)} label={t('progress.streak')} />
                  <Num value={stats.calls || 0} label={t('progress.calls')} />
                </div>
              </Card>
            </motion.div>

            <motion.div variants={item}>
              <Card className="!rounded-[24px] !p-4">
                <div className="font-display font-extrabold text-[16px]">{t('progress.accuracy')}</div>
                <div className="mt-3 space-y-4">
                  <Accuracy label={t('progress.skill.grammar')} value={pct(stats.bySkill?.grammar?.correct ?? 0, stats.bySkill?.grammar?.total ?? 0)} empty={t('progress.noGrammar')} />
                  <Accuracy label={t('progress.skill.pronunciation')} value={pct(stats.bySkill?.pronunciation?.correct ?? 0, stats.bySkill?.pronunciation?.total ?? 0)} empty={t('progress.noPron')} />
                  <Accuracy label={stats.quizzes ? t('progress.quizzesPlayed', { n: stats.quizzes }) : t('progress.quizzes')} value={pct(stats.quizCorrect || 0, stats.quizTotal || 0)} empty={t('progress.noQuizzes')} />
                </div>
              </Card>
            </motion.div>

            <motion.div variants={item}>
              <Card className="!rounded-[24px] !p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-display font-extrabold text-[16px]">{t('progress.xp7')}</span>
                  <span className="font-display font-extrabold text-[22px] text-mint tabular-nums">{xpWeek.reduce((a, b) => a + b, 0)} <span className="text-[12px] font-bold text-muted">{t('progress.xpToday', { n: server.todayXp || 0 })}</span></span>
                </div>
                <div className="mt-3"><MinutesBars values={xpWeek} labels={dayLabels} highlight={6} unit="XP" /></div>
              </Card>
            </motion.div>
          </>
        )}

        {fluency.length > 0 && (
          <motion.div variants={item}>
            <Card className="!rounded-[24px] !p-4">
              <div className="font-display font-extrabold text-[16px]">{t('progress.fluency')}</div>
              <div className="flex items-baseline gap-1.5 mt-2">
                <span className="font-display font-extrabold text-[40px] leading-none tabular-nums">{Math.round(fluency[fluency.length - 1])}</span>
                <span className="text-[13px] text-muted">
                  {fluency.length < 2 ? t('progress.fluOne') : fluencyDelta > 0 ? t('progress.fluUp', { d: fluencyDelta, n: fluency.length }) : fluencyDelta < 0 ? t('progress.fluDown', { d: -fluencyDelta, n: fluency.length }) : t('progress.fluSteady', { n: fluency.length })}
                </span>
              </div>
              <div className="mt-3"><TrendLine values={fluency} label={t('progress.fluAria')} /></div>
            </Card>
          </motion.div>
        )}

        {!empty && radar && (
          <motion.div variants={item}>
            <Card className="!rounded-[24px] !p-4">
              <div className="font-display font-extrabold text-[16px] mb-1">{t('progress.skillShape')}</div>
              <SkillRadar skills={radar} />
              {dna?.focus && <p className="text-[13px] text-muted text-center mt-1">{t('progress.focusNext')} <span className="text-ink font-semibold">{dna.focus}</span></p>}
            </Card>
          </motion.div>
        )}

        {empty && <motion.p variants={item} className="text-[13px] text-dim text-center flex items-center justify-center gap-1.5 mt-1"><MessageCircle size={14} /> {t('progress.twoMinutes')}</motion.p>}
      </motion.div>
    </Screen>
  );
}

// /rewards — level, streak, medal collection, badges, stats and milestones. Everything comes from the server's progress.
import { motion } from 'framer-motion';
import { Check, CloudOff, Flame, Lock, Sparkles, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Bar, Button, Pill, Screen, Skeleton, Title, item, stagger } from '@/components/ui';
import { BADGES, MEDALS } from '@/lib/data';
import { FailBlock, useOldServer } from '@/components/Safety';
import { api, whyFailed, type FailKind } from '@/lib/api';
import { soundProgress, useStore, type Progress } from '@/lib/store';
import { fmtDate, fmtNum, useT, type TFn } from '@/lib/i18n';
import { useTd } from '@/lib/dataText';
import { MedalDisc, quizIcon } from './parts/QuizKit';

const day = (at: number, lang: string) => { try { return fmtDate(lang, at, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };

/** Minutes spoken: with the tutor and in community calls, the same sum the server uses for the Speaking badge and "Speak 30 minutes". */
const spokenMinutes = (p: Progress) => Math.floor(((p.stats.speakSeconds || 0) + (p.stats.callSeconds || 0)) / 60);

/** Learning milestones worked out from the server's stats (nothing here is stored or awarded by the app). */
function milestones(t: TFn, p: Progress) {
  const s = p.stats, minutes = spokenMinutes(p);
  return [
    { title: t('rewards.m.firstTalk'), have: s.sessions, goal: 1 },
    { title: t('rewards.m.minutes', { n: 10 }), have: minutes, goal: 10 },
    { title: t('rewards.m.firstQuiz'), have: s.quizzes, goal: 1 },
    { title: t('rewards.m.words', { n: 25 }), have: s.words, goal: 25 },
    { title: t('rewards.m.correct', { n: 100 }), have: s.quizCorrect, goal: 100 },
    { title: t('rewards.m.firstCall'), have: s.calls, goal: 1 },
    { title: t('rewards.m.streak', { n: 7 }), have: p.streak, goal: 7 },
    { title: t('rewards.m.level', { n: 5 }), have: p.level, goal: 5 },
    { title: t('rewards.m.minutes', { n: 60 }), have: minutes, goal: 60 },
  ];
}

/** Colour for each badge once earned (presentation only). */
const BADGE_TONE: Record<string, string> = {
  vocabulary: 'bg-mint/15 text-mint border-2 border-mint/50',
  speaking: 'bg-cyan/15 text-cyan border-2 border-cyan/50',
  confidence: 'bg-amber/15 text-amber border-2 border-amber/50',
  pronunciation: 'bg-cyan/15 text-cyan border-2 border-cyan/50',
  grammar: 'bg-mint/15 text-mint border-2 border-mint/50',
  conversation: 'bg-amber/15 text-amber border-2 border-amber/50',
};

function Stat({ value, unit, label }: { value: string; unit?: string; label: string }) {
  return (
    <div className="glass rounded-xl3 p-4">
      <div className="font-display font-extrabold text-[32px] leading-none tabular-nums">{value}{unit && <span className="text-[14px] text-muted font-semibold"> {unit}</span>}</div>
      <div className="text-[13px] text-muted mt-2">{label}</div>
    </div>
  );
}

export default function Rewards() {
  const t = useT();
  const td = useTd();
  const navigate = useNavigate();
  const saved = useStore((s) => s.progress);
  const progress = useMemo(() => soundProgress(saved), [saved]);       // never drawn raw: an odd answer cannot blank this screen
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [why, setWhy] = useState<FailKind>('unavailable');
  const oldServer = useOldServer();
  const seq = useRef(0);

  const load = useCallback(() => {
    const my = ++seq.current;
    setState('loading');
    api.progress().then(() => { if (my === seq.current) setState('ok'); }).catch((e) => { if (my === seq.current) { setWhy(whyFailed(e)); setState('error'); } });
  }, []);
  useEffect(() => { load(); return () => { seq.current++; }; }, [load]);

  const p = progress;
  const medalTotal = p ? Object.values(p.medals).reduce((a, b) => a + b, 0) : 0;
  const untouched = !!p && p.xp === 0 && medalTotal === 0 && p.badges.length === 0;
  const accuracy = p && p.stats.quizTotal > 0 ? Math.round((p.stats.quizCorrect / p.stats.quizTotal) * 100) : null;
  const earned = new Map((p?.badges ?? []).map((b) => [b.id, b.at]));

  return (
    <Screen back>
      <Aurora />
      <div className="pb-8">
        <Title lead={t('rewards.lead')} className="pt-1 pb-4">{t.rich('rewards.title')}</Title>

        {!p && state === 'loading' && (
          <div className="space-y-3" role="status" aria-label={t('rewards.loading')}>
            <Skeleton className="h-[132px] !rounded-[28px]" />
            <Skeleton className="h-[132px] !rounded-[28px]" />
            <div className="grid grid-cols-2 gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[120px] !rounded-[28px]" />)}</div>
          </div>
        )}

        {!p && state === 'error' && <FailBlock kind={why} what={t('play.rewards.what')} onRetry={load} />}

        {p && (
          <motion.div variants={stagger} initial="hidden" animate="show" className="space-y-3">
            {state === 'error' && <motion.p variants={item} role="status" className="text-[13px] text-amber leading-snug flex items-start gap-2">{why === 'offline' ? <WifiOff size={15} className="shrink-0 mt-0.5" aria-hidden /> : <CloudOff size={15} className="shrink-0 mt-0.5" aria-hidden />}<span>{why === 'offline' ? t('rewards.failOffline') : why === 'unreachable' ? t('rewards.failUnreachable') : oldServer ? t('rewards.failOldServer') : t('rewards.failUnavailable')} {t('rewards.failSaved')}</span></motion.p>}

            {/* level + streak + counts */}
            <motion.div variants={item} className="glass rounded-xl3 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="shrink-0 w-[72px] h-[72px] rounded-[22px] grad-btn lip grid place-items-center" aria-label={t('rewards.levelAria', { n: p.level })}>
                  <div className="text-center leading-none" aria-hidden>
                    <div className="text-[10px] font-bold tracking-wider opacity-80">{t('rewards.level')}</div>
                    <div className="font-display font-extrabold text-[30px] tabular-nums mt-0.5">{p.level}</div>
                  </div>
                </div>
                <Pill tone={p.streak > 0 ? 'amber' : 'neutral'} icon={<Flame size={14} />}>{t('rewards.streak', { n: p.streak })}</Pill>
              </div>
              <Bar value={p.need ? (p.into / p.need) * 100 : 0} className="mt-4 !h-2.5" />
              <div className="flex justify-between text-[13px] text-muted mt-2 tabular-nums"><span>{t('rewards.xpToLevel', { into: fmtNum(t.lang, p.into), need: fmtNum(t.lang, p.need), n: p.level + 1 })}</span><span>{fmtNum(t.lang, p.xp)} XP</span></div>
              <div className="grid grid-cols-2 gap-2 mt-4">
                <div className="rounded-xl2 bg-amber/10 px-3 py-2.5"><div className="font-display font-extrabold text-[22px] leading-none tabular-nums text-amber">{medalTotal}</div><div className="text-[12px] text-muted mt-1">{t('rewards.medalsEarned')}</div></div>
                <div className="rounded-xl2 bg-cyan/10 px-3 py-2.5"><div className="font-display font-extrabold text-[22px] leading-none tabular-nums text-cyan">{earned.size}<span className="text-[14px] text-muted font-semibold"> / {BADGES.length}</span></div><div className="text-[12px] text-muted mt-1">{t('rewards.badgesEarned')}</div></div>
              </div>
            </motion.div>

            {untouched && (
              <motion.div variants={item} className="glass rounded-xl3 p-4 flex items-center gap-3">
                <div className="w-11 h-11 rounded-full grid place-items-center bg-cyan/15 text-cyan shrink-0"><Sparkles size={20} /></div>
                <p className="flex-1 text-[14px] text-muted leading-snug">{t('rewards.empty')}</p>
                <Button variant="soft" className="!w-auto !min-h-[44px] !px-4 !text-[14px]" onClick={() => navigate('/games')}>{t('rewards.play')}</Button>
              </motion.div>
            )}

            {/* medals */}
            <motion.div variants={item} className="pt-3">
              <div className="flex items-baseline justify-between mb-3"><h2 className="font-display font-bold text-[16px]">{t('rewards.medals')}</h2><span className="text-[13px] text-muted tabular-nums">{t('rewards.earnedN', { n: medalTotal })}</span></div>
              <div className="glass rounded-xl3 px-2 py-4 grid grid-cols-4 gap-2">
                {MEDALS.map((m) => {
                  const n = p.medals[m.id] ?? 0;
                  return (
                    <div key={m.id} className="flex flex-col items-center text-center" aria-label={`${td(m.title)}: ${n}`}>
                      <div className="relative">
                        <MedalDisc id={m.id} size={60} dim={n === 0} />
                        {n === 0
                          ? <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full grid place-items-center bg-surface hairline text-dim"><Lock size={12} aria-hidden /></span>
                          : <span className="absolute -bottom-1 -right-1 min-w-[24px] h-6 px-1.5 rounded-full grid place-items-center bg-ink text-bg font-display font-extrabold text-[12px] tabular-nums">{n}</span>}
                      </div>
                      <div className={`text-[13px] font-display font-bold mt-2 ${n === 0 ? 'text-muted' : ''}`}>{td(m.title)}</div>
                      <div className="text-[12px] text-muted leading-tight mt-0.5">{td(m.how)}</div>
                    </div>
                  );
                })}
              </div>
            </motion.div>

            {/* badges */}
            <motion.div variants={item} className="pt-3">
              <div className="flex items-baseline justify-between mb-3"><h2 className="font-display font-bold text-[16px]">{t('rewards.badges')}</h2><span className="text-[13px] text-muted tabular-nums">{t('rewards.nOf', { n: earned.size, total: BADGES.length })}</span></div>
              <div className="glass rounded-xl3 px-2 py-4 grid grid-cols-3 gap-x-2 gap-y-5">
                {BADGES.map((b) => {
                  const at = earned.get(b.id); const got = at !== undefined; const I = quizIcon(b.icon);
                  return (
                    <div key={b.id} className="flex flex-col items-center text-center min-w-0">
                      <div className="relative">
                        <div className={`w-16 h-16 rounded-full grid place-items-center ${got ? BADGE_TONE[b.id] ?? 'bg-cyan/15 text-cyan border-2 border-cyan/50' : 'bg-ink/5 text-dim hairline'}`}><I size={26} strokeWidth={2.2} /></div>
                        {got
                          ? <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full grid place-items-center bg-mint text-bg"><Check size={14} strokeWidth={3} aria-label={t('rewards.earned')} /></span>
                          : <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full grid place-items-center bg-surface hairline text-dim"><Lock size={12} aria-label={t('rewards.locked')} /></span>}
                      </div>
                      <div className={`font-display font-bold text-[13px] mt-2 ${got ? '' : 'text-muted'}`}>{td(b.title)}</div>
                      <div className="text-[12px] text-muted leading-tight mt-0.5">{got ? (at > 0 ? t('rewards.earnedOn', { date: day(at, t.lang) }) : t('rewards.earned')) : td(b.how)}</div>
                    </div>
                  );
                })}
              </div>
            </motion.div>

            {/* stats */}
            <motion.div variants={item} className="pt-3">
              <h2 className="font-display font-bold text-[16px] mb-3">{t('rewards.numbers')}</h2>
              <div className="grid grid-cols-2 gap-3">
                <Stat value={fmtNum(t.lang, spokenMinutes(p))} unit={t('rewards.min')} label={t('rewards.minutesSpoken')} />
                <Stat value={fmtNum(t.lang, p.stats.words)} label={t('rewards.wordsLearned')} />
                <Stat value={accuracy === null ? '–' : String(accuracy)} unit={accuracy === null ? undefined : '%'} label={accuracy === null ? t('rewards.accuracyNone') : t.plural('rewards.accuracy', p.stats.quizzes)} />
                <Stat value={fmtNum(t.lang, p.stats.calls)} label={t('rewards.calls')} />
              </div>
            </motion.div>

            {/* milestones */}
            <motion.div variants={item} className="pt-3">
              <h2 className="font-display font-bold text-[16px] mb-3">{t('rewards.milestones')}</h2>
              <ul className="glass rounded-xl3 p-4 space-y-4">
                {milestones(t, p).map((m) => {
                  const done = m.have >= m.goal;
                  return (
                    <li key={m.title}>
                      <div className="flex items-center justify-between gap-3 text-[14px]">
                        <span className="flex items-center gap-2 min-w-0">
                          <span className={`w-5 h-5 rounded-full grid place-items-center shrink-0 ${done ? 'bg-mint/15 text-mint' : 'bg-ink/10 text-dim'}`}>{done && <Check size={13} />}</span>
                          <span className={`truncate ${done ? 'font-semibold' : ''}`}>{m.title}</span>
                        </span>
                        <span className="text-muted tabular-nums shrink-0">{Math.min(m.have, m.goal)} / {m.goal}</span>
                      </div>
                      {!done && <Bar value={(m.have / m.goal) * 100} className="mt-2 !h-1.5 ml-7" />}
                    </li>
                  );
                })}
              </ul>
            </motion.div>
          </motion.div>
        )}
      </div>
    </Screen>
  );
}

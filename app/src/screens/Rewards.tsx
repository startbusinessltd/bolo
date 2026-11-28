// /rewards — level, streak, medal collection, badges, stats and milestones. Everything comes from the server's progress.
import { motion } from 'framer-motion';
import { Check, CloudOff, Flame, Lock, Sparkles, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Bar, Button, Pill, Screen, Skeleton, Swoosh, Title, item, stagger } from '@/components/ui';
import { BADGES, MEDALS } from '@/lib/data';
import { FailBlock, useOldServer } from '@/components/Safety';
import { api, whyFailed, type FailKind } from '@/lib/api';
import { soundProgress, useStore, type Progress } from '@/lib/store';
import { MedalDisc, quizIcon } from './parts/QuizKit';

const day = (at: number) => { try { return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };

/** Minutes spoken: with the tutor and in community calls, the same sum the server uses for the Speaking badge and "Speak 30 minutes". */
const spokenMinutes = (p: Progress) => Math.floor(((p.stats.speakSeconds || 0) + (p.stats.callSeconds || 0)) / 60);

/** Learning milestones worked out from the server's stats (nothing here is stored or awarded by the app). */
function milestones(p: Progress) {
  const s = p.stats, minutes = spokenMinutes(p);
  return [
    { title: 'First conversation', have: s.sessions, goal: 1 },
    { title: '10 minutes spoken', have: minutes, goal: 10 },
    { title: 'First quiz finished', have: s.quizzes, goal: 1 },
    { title: '25 words learned', have: s.words, goal: 25 },
    { title: '100 correct answers', have: s.quizCorrect, goal: 100 },
    { title: 'First community call', have: s.calls, goal: 1 },
    { title: '7-day streak', have: p.streak, goal: 7 },
    { title: 'Reach level 5', have: p.level, goal: 5 },
    { title: '60 minutes spoken', have: minutes, goal: 60 },
  ];
}

function Stat({ value, unit, label }: { value: string; unit?: string; label: string }) {
  return (
    <div className="glass rounded-xl3 p-4">
      <div className="font-display font-extrabold text-[32px] leading-none tabular-nums">{value}{unit && <span className="text-[14px] text-muted font-semibold"> {unit}</span>}</div>
      <div className="text-[13px] text-muted mt-2">{label}</div>
    </div>
  );
}

export default function Rewards() {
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
    <Screen back title="Rewards">
      <Aurora />
      <div className="pb-8">
        <Title lead="Everything you have earned" className="pt-1 pb-4">Your <em>rewards</em></Title>

        {!p && state === 'loading' && (
          <div className="space-y-3" role="status" aria-label="Loading your rewards">
            <Skeleton className="h-[132px] !rounded-[28px]" />
            <div className="grid grid-cols-4 gap-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[104px]" />)}</div>
            <div className="grid grid-cols-2 gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[120px] !rounded-[28px]" />)}</div>
          </div>
        )}

        {!p && state === 'error' && <FailBlock kind={why} what="Your rewards" onRetry={load} />}

        {p && (
          <motion.div variants={stagger} initial="hidden" animate="show" className="space-y-3">
            {state === 'error' && <motion.p variants={item} role="status" className="text-[13px] text-amber leading-snug flex items-start gap-2">{why === 'offline' ? <WifiOff size={15} className="shrink-0 mt-0.5" aria-hidden /> : <CloudOff size={15} className="shrink-0 mt-0.5" aria-hidden />}<span>{why === 'offline' ? 'Your phone is offline.' : why === 'unreachable' ? 'No answer from Bolo just now. Check your internet.' : oldServer ? 'Rewards are not available on this server yet. Your internet is fine.' : 'Your rewards could not be refreshed from our server just now. Your internet is fine.'} Showing the last progress saved on this phone.</span></motion.p>}

            {/* level + streak */}
            <motion.div variants={item} className="relative overflow-hidden glass rounded-xl3 p-4">
              <Swoosh className="opacity-40" />
              <div className="relative flex items-start justify-between gap-3">
                <div><div className="text-[13px] text-muted">Level</div><div className="font-display font-extrabold text-[48px] leading-none tabular-nums mt-1">{p.level}</div></div>
                <Pill tone={p.streak > 0 ? 'amber' : 'neutral'} icon={<Flame size={14} />}>{p.streak}-day streak</Pill>
              </div>
              <Bar value={p.need ? (p.into / p.need) * 100 : 0} className="relative mt-4 !h-2.5" />
              <div className="relative flex justify-between text-[13px] text-muted mt-2 tabular-nums"><span>{p.into} / {p.need} XP to level {p.level + 1}</span><span>{p.xp.toLocaleString()} XP</span></div>
            </motion.div>

            {untouched && (
              <motion.div variants={item} className="glass rounded-xl3 p-4 flex items-center gap-3">
                <div className="w-11 h-11 rounded-full grid place-items-center bg-cyan/15 text-cyan shrink-0"><Sparkles size={20} /></div>
                <p className="flex-1 text-[14px] text-muted leading-snug">Nothing here yet. Finish one game to earn your first XP and medal.</p>
                <Button variant="soft" className="!w-auto !min-h-[44px] !px-4 !text-[14px]" onClick={() => navigate('/games')}>Play</Button>
              </motion.div>
            )}

            {/* medals */}
            <motion.div variants={item} className="pt-3">
              <div className="flex items-baseline justify-between mb-3"><h2 className="font-display font-bold text-[16px]">Medals</h2><span className="text-[13px] text-muted tabular-nums">{medalTotal} earned</span></div>
              <div className="grid grid-cols-4 gap-2">
                {MEDALS.map((m) => {
                  const n = p.medals[m.id] ?? 0;
                  return (
                    <div key={m.id} className="glass rounded-xl2 px-1.5 py-3 flex flex-col items-center text-center" aria-label={`${m.title}: ${n}`}>
                      <MedalDisc id={m.id} size={44} dim={n === 0} />
                      <div className="font-display font-extrabold text-[20px] leading-none tabular-nums mt-2">{n}</div>
                      <div className="text-[12px] font-semibold mt-1">{m.title}</div>
                      <div className="text-[12px] text-muted leading-tight mt-0.5">{m.how}</div>
                    </div>
                  );
                })}
              </div>
            </motion.div>

            {/* badges */}
            <motion.div variants={item} className="pt-3">
              <div className="flex items-baseline justify-between mb-3"><h2 className="font-display font-bold text-[16px]">Badges</h2><span className="text-[13px] text-muted tabular-nums">{earned.size} of {BADGES.length}</span></div>
              <div className="grid grid-cols-2 gap-3">
                {BADGES.map((b) => {
                  const at = earned.get(b.id); const got = at !== undefined; const I = quizIcon(b.icon);
                  return (
                    <div key={b.id} className={`glass rounded-xl3 p-4 ${got ? '!border-cyan/60' : ''}`}>
                      <div className="flex items-center justify-between">
                        <div className={`w-11 h-11 rounded-full grid place-items-center ${got ? 'grad-btn' : 'bg-ink/5 text-dim hairline'}`}><I size={20} strokeWidth={2.2} /></div>
                        {got ? <Check size={18} className="text-mint" aria-label="Earned" /> : <Lock size={16} className="text-dim" aria-label="Locked" />}
                      </div>
                      <div className={`font-display font-bold text-[15px] mt-3 ${got ? '' : 'text-ink/70'}`}>{b.title}</div>
                      <div className="text-[13px] text-muted leading-snug mt-0.5">{got ? (at > 0 ? `Earned ${day(at)}` : 'Earned') : b.how}</div>
                    </div>
                  );
                })}
              </div>
            </motion.div>

            {/* stats */}
            <motion.div variants={item} className="pt-3">
              <h2 className="font-display font-bold text-[16px] mb-3">Your numbers</h2>
              <div className="grid grid-cols-2 gap-3">
                <Stat value={String(spokenMinutes(p))} unit="min" label="Minutes spoken (tutor and calls)" />
                <Stat value={String(p.stats.words)} label="Words learned" />
                <Stat value={accuracy === null ? '–' : String(accuracy)} unit={accuracy === null ? undefined : '%'} label={accuracy === null ? 'Quiz accuracy (no quizzes yet)' : `Quiz accuracy over ${p.stats.quizzes} game${p.stats.quizzes === 1 ? '' : 's'}`} />
                <Stat value={String(p.stats.calls)} label="Community calls" />
              </div>
            </motion.div>

            {/* milestones */}
            <motion.div variants={item} className="pt-3">
              <h2 className="font-display font-bold text-[16px] mb-3">Milestones</h2>
              <ul className="glass rounded-xl3 p-4 space-y-4">
                {milestones(p).map((m) => {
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

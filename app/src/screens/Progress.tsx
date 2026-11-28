import { motion } from 'framer-motion';
import { ArrowRight, Award, BookOpen, ChevronRight, Flame, Gauge, History, Lightbulb, Map as MapIcon, MessageCircle, RotateCcw, Route, TrendingUp, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, Card, Chip, CountUp, EmptyState, IconBadge, Pill, Screen, Segmented, Skeleton, Swoosh, Title, item, stagger } from '@/components/ui';
import { api, whyFailed, type FailKind } from '@/lib/api';
import { failCopy } from '@/components/Safety';
import { CEFR } from '@/lib/data';
import { levelFromXp, measuredLevel, useStore, weekMinutes, type Dna, type Progress as ServerProgress, type Session } from '@/lib/store';
import { MinutesBars, SkillRadar } from './parts/ProgressCharts';
import { TrendLine } from './parts/TutorParts';

const DAY = 86400000;
const INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const pct = (correct: number, total: number) => (total > 0 ? Math.max(0, Math.min(100, Math.round((correct / total) * 100))) : null);

/** Where each skill is best practised. */
const SKILL_NEXT: Record<string, { label: string; to: string; action: string }> = {
  vocabulary: { label: 'Vocabulary', to: '/quiz/vocab', action: 'Play Vocabulary Challenge' },
  grammar: { label: 'Grammar', to: '/quiz/grammar', action: 'Play Grammar Quiz' },
  pronunciation: { label: 'Pronunciation', to: '/quiz/pronounce', action: 'Try Pronunciation Challenge' },
  listening: { label: 'Listening', to: '/quiz/listen', action: 'Play Listen & Answer' },
  speaking: { label: 'Speaking', to: '/quiz/daily', action: 'Do the Daily Speaking Challenge' },
  conversation: { label: 'Conversation', to: '/live', action: 'Have a conversation' },
};

/** A simple rule, not an AI report: the skill with the lowest result so far (game answers first, level check second). */
function recommend(p: ServerProgress | null, dna: Dna | null): { label: string; to: string; action: string; why: string } | null {
  const played = Object.entries(p?.stats?.bySkill ?? {})
    .filter(([k, v]) => SKILL_NEXT[k] && v && v.total >= 5)
    .map(([k, v]) => ({ k, score: (v.correct / v.total) * 100 }))
    .sort((a, b) => a.score - b.score);
  if (played.length) {
    const w = played[0];
    return { ...SKILL_NEXT[w.k], why: `${SKILL_NEXT[w.k].label} is your lowest game result so far: ${Math.round(w.score)}% right.` };
  }
  if (dna) {
    const w = Object.entries(dna.skills).filter(([k]) => SKILL_NEXT[k]).sort((a, b) => a[1] - b[1])[0];
    if (w) return { ...SKILL_NEXT[w[0]], why: `Your level check showed ${SKILL_NEXT[w[0]].label.toLowerCase()} has the most room to grow (${Math.round(w[1])} / 100).` };
  }
  return null;
}

function Accuracy({ label, value, empty }: { label: string; value: number | null; empty: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[14px] font-medium">{label}</span>
        {value === null ? <span className="text-[12px] text-dim">{empty}</span> : <span className="font-display font-extrabold text-[18px] tabular-nums">{value}<span className="text-[12px] font-medium text-muted">%</span></span>}
      </div>
      <Bar value={value ?? 0} className="!h-2.5 mt-1.5" />
    </div>
  );
}

function Num({ value, unit, label }: { value: number; unit?: string; label: string }) {
  return (
    <div className="min-w-0">
      <div className="font-display font-extrabold text-[30px] leading-none tabular-nums"><CountUp to={value} />{unit && <span className="ml-1 text-[12px] font-medium text-muted">{unit}</span>}</div>
      <div className="mt-1.5 text-[12px] text-muted">{label}</div>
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

function Tile({ icon, value, label, caption, className = '' }: { icon: ReactNode; value: number; label: string; caption: string; className?: string }) {
  return (
    <Card className={`min-w-0 flex flex-col ${className}`}>
      <div className="flex items-center gap-2.5">
        <IconBadge tone="soft" size={36}>{icon}</IconBadge>
        <div className="font-display font-bold text-[15px] leading-tight min-w-0">{label}</div>
      </div>
      <div className="font-display font-extrabold text-[40px] leading-none tabular-nums mt-4"><CountUp to={value} /></div>
      <div className="text-[12px] text-muted mt-1.5">{caption}</div>
    </Card>
  );
}

function LinkCard({ icon, title, sub, onClick }: { icon: ReactNode; title: string; sub: string; onClick: () => void }) {
  return (
    <Card onClick={onClick} className="flex items-center gap-3">
      <IconBadge tone="soft" size={44}>{icon}</IconBadge>
      <div className="flex-1 min-w-0">
        <div className="font-display font-bold text-[16px]">{title}</div>
        <div className="text-[13px] text-muted truncate">{sub}</div>
      </div>
      <ChevronRight size={20} className="text-dim shrink-0" />
    </Card>
  );
}

export default function Progress() {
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
  const dayLabels = useMemo(() => { const today = new Date().getDay(); return Array.from({ length: 7 }, (_, i) => INITIALS[(today - 6 + i + 14) % 7]); }, []);
  // Fluency per analysed conversation, oldest first (saved on this phone by the recap screen).
  const fluency = useMemo(() => sessions.filter((s) => s.scores).slice(0, 8).reverse().map((s) => s.scores!.fluency), [sessions]);
  const fluencyDelta = fluency.length > 1 ? Math.round(fluency[fluency.length - 1] - fluency[0]) : 0;
  const tip = useMemo(() => recommend(server, dna), [server, dna]);

  const lv = levelFromXp(xp);
  const cefr = dna?.level ?? '';
  const idx = CEFR.indexOf(cefr as (typeof CEFR)[number]);
  const next = idx >= 0 && idx < CEFR.length - 1 ? CEFR[idx + 1] : null;

  const chart = useMemo(() => {
    if (range === 'week') {
      const today = new Date().getDay();
      return { values: weekMinutes(sessions), labels: Array.from({ length: 7 }, (_, i) => INITIALS[(today - 6 + i + 14) % 7]), highlight: 6 };
    }
    return { values: monthMinutes(sessions), labels: ['3w ago', '2w ago', 'Last wk', 'This wk'], highlight: 3 };
  }, [range, sessions]);
  const total = chart.values.reduce((a, b) => a + b, 0);

  const avgWpm = useMemo(() => {
    const since = Date.now() - (range === 'week' ? 7 : 28) * DAY;
    const w = sessions.filter((s) => s.wpm && s.wpm > 0 && s.date >= since).map((s) => s.wpm as number);
    return w.length ? Math.round(w.reduce((a, b) => a + b, 0) / w.length) : 0;
  }, [sessions, range]);

  const radar = dna ? [
    { label: 'Speaking', value: dna.skills.speaking }, { label: 'Listening', value: dna.skills.listening }, { label: 'Grammar', value: dna.skills.grammar },
    { label: 'Vocabulary', value: dna.skills.vocabulary }, { label: 'Pronunciation', value: dna.skills.pronunciation },
  ] : null;
  const empty = sessions.length === 0;

  return (
    <Screen back>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 pt-1 pb-6">
        <motion.div variants={item} className="mb-2">
          <Title lead="Everything you say, in one place">Your <em>progress</em></Title>
        </motion.div>

        <motion.div variants={item}>
          <Segmented id="progress-range" value={range} onChange={setRange} options={[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
        </motion.div>

        <motion.div variants={item}>
          <Card glow className="relative overflow-hidden">
            <Swoosh className="opacity-50" />
            <div className="relative">
              <div className="flex items-center gap-2.5">
                <IconBadge size={36}><Award size={18} /></IconBadge>
                <div className="font-display font-bold text-[16px]">Your level</div>
              </div>
              {cefr ? (
                <div className="flex items-baseline gap-2 mt-4">
                  <span className="font-display font-extrabold text-[56px] leading-none text-cyan">{cefr}</span>
                  <span className="text-[15px] font-semibold text-muted">{next ? `/ ${next} next` : 'Top level reached'}</span>
                </div>
              ) : (
                <div className="mt-4">
                  <div className="font-display font-extrabold text-[26px] leading-tight text-ink">Not measured yet</div>
                  <p className="text-[13px] text-muted mt-1">Your speaking level (A1 to C2) appears after a 90-second level check.</p>
                  <Chip className="mt-3 !text-cyan !border-cyan/60 font-semibold" icon={<ArrowRight size={15} />} onClick={() => navigate('/assessment')}>Take the level check</Chip>
                </div>
              )}
              <p className="text-[13px] text-muted mt-2 tabular-nums">Level {lv.level} · {lv.into} / {lv.need} XP</p>
              <Bar value={(lv.into / lv.need) * 100} className="!h-3 mt-3" />
              <p className="text-[13px] font-semibold text-ink mt-2 tabular-nums">{lv.need - lv.into} XP to go</p>
            </div>
          </Card>
        </motion.div>

        {/* what to do next: a local rule on the learner's own numbers */}
        <motion.div variants={item}>
          <Card>
            <div className="flex items-center gap-2.5">
              <IconBadge tone="soft" size={36}><Lightbulb size={18} /></IconBadge>
              <div className="font-display font-bold text-[16px]">What to do next</div>
            </div>
            <p className="mt-3 text-[14px] leading-snug text-ink/90">{tip ? tip.why : 'Play a few games or have a talk, and a suggestion based on your own results will appear here.'}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {tip && <Chip className="!text-cyan !border-cyan/60 font-semibold" icon={<ArrowRight size={15} />} onClick={() => navigate(tip.to)}>{tip.action}</Chip>}
              <Chip icon={<Route size={15} />} onClick={() => navigate('/plan')}>Open my plan</Chip>
            </div>
            <p className="mt-3 text-[12px] text-dim">A suggestion from your lowest score so far, not a full report.</p>
          </Card>
        </motion.div>

        {/* server-backed analytics */}
        {!server && sync === 'loading' && (
          <motion.div variants={item} className="flex flex-col gap-3" aria-busy="true" aria-label="Loading your numbers">
            <Skeleton className="h-[150px] w-full !rounded-[28px]" />
            <Skeleton className="h-[170px] w-full !rounded-[28px]" />
          </motion.div>
        )}
        {!server && sync === 'offline' && (
          <motion.div variants={item}>
            <Card className="flex items-center gap-3">
              <IconBadge tone="soft" size={40}><WifiOff size={18} /></IconBadge>
              <div className="flex-1 min-w-0">
                <div className="font-display font-bold text-[15px]">{failCopy(why, 'Your full numbers').title}</div>
                <div className="text-[13px] text-muted">{why === 'unavailable' ? 'Your full numbers cannot be loaded from our server at the moment.' : why === 'offline' ? 'Connect to the internet to load your full numbers.' : 'No answer from our server.'} What is saved on this phone is shown below.</div>
              </div>
              <Chip icon={<RotateCcw size={15} />} onClick={() => setTries((n) => n + 1)}>Retry</Chip>
            </Card>
          </motion.div>
        )}
        {server && stats && (
          <>
            <motion.div variants={item}>
              <Card>
                <div className="flex items-center justify-between gap-2 min-h-[32px]">
                  <div className="font-display font-bold text-[16px]">All time</div>
                  {sync === 'offline' && <button onClick={() => setTries((n) => n + 1)} aria-label="Showing last saved numbers. Retry" className="min-h-[44px] -my-2 flex items-center"><Pill tone="amber" icon={<WifiOff size={14} />}>{why === 'offline' ? 'Offline · last saved' : 'Not updated · last saved'}</Pill></button>}
                  {sync === 'loading' && <span className="text-[12px] text-dim">Updating…</span>}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-5">
                  <Num value={Math.round((stats.speakSeconds || 0) / 60)} unit="min" label="Speaking time" />
                  <Num value={stats.words || 0} label="Words learned" />
                  <Num value={server.streak || 0} unit={server.streak === 1 ? 'day' : 'days'} label="Streak" />
                  <Num value={stats.calls || 0} label="Community calls" />
                </div>
              </Card>
            </motion.div>

            <motion.div variants={item}>
              <Card>
                <div className="font-display font-bold text-[16px]">Accuracy</div>
                <div className="mt-3 space-y-4">
                  <Accuracy label="Grammar" value={pct(stats.bySkill?.grammar?.correct ?? 0, stats.bySkill?.grammar?.total ?? 0)} empty="No grammar games yet" />
                  <Accuracy label="Pronunciation" value={pct(stats.bySkill?.pronunciation?.correct ?? 0, stats.bySkill?.pronunciation?.total ?? 0)} empty="No pronunciation rounds yet" />
                  <Accuracy label={`Quizzes${stats.quizzes ? ` · ${stats.quizzes} played` : ''}`} value={pct(stats.quizCorrect || 0, stats.quizTotal || 0)} empty="No quizzes yet" />
                </div>
              </Card>
            </motion.div>

            <motion.div variants={item}>
              <Card>
                <div className="font-display font-bold text-[16px]">XP, last 7 days</div>
                <div className="flex items-baseline gap-1.5 mt-2">
                  <span className="font-display font-extrabold text-[44px] leading-none tabular-nums">{xpWeek.reduce((a, b) => a + b, 0)}</span>
                  <span className="text-[13px] text-muted">XP · {server.todayXp || 0} today</span>
                </div>
                <div className="mt-4"><MinutesBars values={xpWeek} labels={dayLabels} highlight={6} unit="XP" /></div>
              </Card>
            </motion.div>
          </>
        )}

        {fluency.length > 0 && (
          <motion.div variants={item}>
            <Card>
              <div className="font-display font-bold text-[16px]">Fluency trend</div>
              <div className="flex items-baseline gap-1.5 mt-2">
                <span className="font-display font-extrabold text-[44px] leading-none tabular-nums">{Math.round(fluency[fluency.length - 1])}</span>
                <span className="text-[13px] text-muted">
                  {fluency.length < 2 ? 'in your latest talk · the trend starts after one more' : fluencyDelta > 0 ? `up ${fluencyDelta} over your last ${fluency.length} talks` : fluencyDelta < 0 ? `${-fluencyDelta} lower than ${fluency.length} talks ago · keep going` : `steady over your last ${fluency.length} talks`}
                </span>
              </div>
              <div className="mt-3"><TrendLine values={fluency} label="Fluency score per conversation, oldest first" /></div>
            </Card>
          </motion.div>
        )}

        {empty ? (
          <motion.div variants={item}>
            <Card><EmptyState icon={<TrendingUp size={26} />} title="Your trends appear after your first chat" action="Start talking" onAction={() => navigate('/live')} /></Card>
          </motion.div>
        ) : (
          <>
            <motion.div variants={item}>
              <Card>
                <div className="font-display font-bold text-[16px]">{range === 'week' ? 'This week' : 'This month'}</div>
                <div className="flex items-baseline gap-1.5 mt-2">
                  <span className="font-display font-extrabold text-[44px] leading-none tabular-nums">{total}</span>
                  <span className="text-[13px] text-muted">min spoken</span>
                </div>
                <div className="mt-4"><MinutesBars key={range} {...chart} /></div>
              </Card>
            </motion.div>

            <motion.div variants={item} className="grid grid-cols-2 gap-3">
              <Tile icon={<BookOpen size={18} />} value={words} label="Words learned" caption="In your word bank" />
              <Tile icon={<Gauge size={18} />} value={avgWpm} label="Average pace" caption="words/min" />
              <Tile icon={<Flame size={18} />} value={streak} label="Day streak" caption={streak === 1 ? 'day in a row' : 'days in a row'} className="col-span-2" />
            </motion.div>

            {radar && (
              <motion.div variants={item}>
                <Card>
                  <div className="font-display font-bold text-[16px] mb-1">Skill shape</div>
                  <SkillRadar skills={radar} />
                  {dna?.focus && <p className="text-[13px] text-muted text-center mt-1">Focus next: <span className="text-ink font-semibold">{dna.focus}</span></p>}
                </Card>
              </motion.div>
            )}
          </>
        )}

        <motion.div variants={item}>
          <LinkCard icon={<History size={20} />} title="Conversation timeline" sub={empty ? 'Every chat, replayable' : `${sessions.length} conversation${sessions.length === 1 ? '' : 's'}`} onClick={() => navigate('/timeline')} />
        </motion.div>
        <motion.div variants={item}>
          <LinkCard icon={<MapIcon size={20} />} title="Skill map" sub={masteredCount ? `${masteredCount} skill${masteredCount === 1 ? '' : 's'} mastered` : 'Master your first skill'} onClick={() => navigate('/galaxy')} />
        </motion.div>
        {empty && <motion.p variants={item} className="text-[13px] text-dim text-center flex items-center justify-center gap-1.5 mt-1"><MessageCircle size={14} /> Two minutes of talking is enough to start.</motion.p>}
      </motion.div>
    </Screen>
  );
}

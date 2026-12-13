import { motion } from 'framer-motion';
import { useTd } from '@/lib/dataText';
import { Check, Flag, Target } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Aurora, Button, CountUp, Ring, Screen, item, stagger } from '@/components/ui';
import { useT, type Key } from '@/lib/i18n';
import { haptic, measuredLevel, useStore } from '@/lib/store';
import { StepBar } from './parts/OnboardParts';
import { CertButton } from './growth/GrowthCards';

const SKILLS = [
  ['speaking', 'dna.skill.speaking', 'dna.short.speaking', 'cyan'],
  ['listening', 'dna.skill.listening', 'dna.short.listening', 'violet'],
  ['grammar', 'dna.skill.grammar', 'dna.short.grammar', 'rose'],
  ['vocabulary', 'dna.skill.vocabulary', 'dna.short.vocabulary', 'amber'],
  ['pronunciation', 'dna.skill.pronunciation', 'dna.short.pronunciation', 'mint'],
] as const;
const TEXT = { cyan: 'text-cyan', violet: 'text-violet', rose: 'text-rose', amber: 'text-amber', mint: 'text-mint' } as const;
const TILE = { cyan: 'bg-cyan/10', violet: 'bg-violet/20', rose: 'bg-rose/10', amber: 'bg-amber/15', mint: 'bg-mint/15' } as const;

const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
/** Standard CEFR names for the measured level (phrase-book keys). */
const LEVEL_NAME: Record<string, Key> = { A1: 'dna.level.A1', A2: 'dna.level.A2', B1: 'dna.level.B1', B2: 'dna.level.B2', C1: 'dna.level.C1', C2: 'dna.level.C2' };
const base = (lv: string) => (lv.toUpperCase().match(/[ABC][12]/)?.[0] ?? '');
/** Position of a level on the A1 … C2 scale, 0–100 ("B1+" sits half a step past B1). */
function pos(lv: string): number {
  const i = CEFR.indexOf(base(lv));
  if (i < 0) return -1;
  return Math.max(0, Math.min(100, ((i + (lv.includes('+') ? 0.5 : 0)) / (CEFR.length - 1)) * 100));
}

export default function LearningDna() {
  const navigate = useNavigate();
  const t = useT();
  const td = useTd();
  const dna = useStore((s) => s.dna);
  const dailyGoal = useStore((s) => s.dailyGoal);
  const [shown, setShown] = useState(0);
  const [pick, setPick] = useState(0);
  useEffect(() => {
    let id = 0;
    const start = window.setTimeout(() => { id = window.setInterval(() => setShown((n) => Math.min(SKILLS.length, n + 1)), 160); }, 500);
    return () => { clearTimeout(start); clearInterval(id); };
  }, []);

  if (!dna || !measuredLevel(dna)) return <Navigate to="/assessment" replace />;
  const weeks = Math.max(1, Math.round(dna.weeks || 6));
  const level = base(dna.level);
  const lo = pos(dna.rangeLow), hi = pos(dna.rangeHigh), at = pos(dna.level);
  const scores = SKILLS.map(([key]) => Math.max(0, Math.min(100, Math.round(dna.skills?.[key] ?? 0))));
  const best = scores.indexOf(Math.max(...scores)), weakest = scores.indexOf(Math.min(...scores));
  const [, pickLabel, , pickTone] = SKILLS[pick];
  const pickNote = t(best !== weakest && pick === best ? 'dna.strongest' : best !== weakest && pick === weakest ? 'dna.room' : 'dna.score');

  return (
    <Screen back footer={<Button onClick={() => navigate(useStore.getState().onboarded ? '/home' : '/account', { replace: useStore.getState().onboarded })}>{t('dna.save')}</Button>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6 flex flex-col gap-4">
        <StepBar step={5} />

        <motion.div variants={item} className="-mt-2">
          <div className="font-display text-[12px] font-extrabold tracking-[0.1em] text-amber">{t('dna.eyebrow')}</div>
          <h1 className="font-display font-extrabold text-[28px] leading-[1.15] tracking-tight text-ink mt-1">{t('dna.title')}</h1>
        </motion.div>

        {/* Level hero */}
        <motion.section variants={item} className="grad-btn rounded-xl3 p-5 flex flex-col gap-5 shadow-glow" aria-label={t('dna.levelLabel')}>
          <div className="flex items-center gap-4">
            <div className="btn-mango shrink-0 w-[92px] h-[92px] rounded-[28px] flex flex-col items-center justify-center">
              <span className="font-display font-extrabold text-[38px] leading-none tracking-tight">{dna.level}</span>
              <span className="font-display text-[11px] font-extrabold tracking-[0.06em] mt-1">CEFR</span>
            </div>
            <div className="min-w-0 flex flex-col gap-1.5">
              {LEVEL_NAME[level] && <span className="font-display font-extrabold text-[18px] leading-tight">{t(LEVEL_NAME[level])}</span>}
              <span className="text-[13px] text-white/80">{t.rich('dna.range', { range: <b className="text-white">{dna.rangeLow} – {dna.rangeHigh}</b> })}</span>
              <span className="self-start px-2.5 py-1 rounded-full bg-white/20 text-white text-[12px] font-display font-extrabold">
                {t.rich('dna.confident', { n: <CountUp to={Math.round(dna.confidence)} suffix="%" /> })}
              </span>
            </div>
          </div>
          {lo >= 0 && hi >= 0 && (
            <div className="flex flex-col gap-2">
              <div className="relative h-3 rounded-full bg-black/20" role="img" aria-label={t('dna.rangeAria', { low: dna.rangeLow, high: dna.rangeHigh })}>
                <motion.span className="absolute top-0 bottom-0 rounded-full bg-amber" style={{ left: `${Math.min(lo, hi)}%` }} initial={{ width: 0 }} animate={{ width: `${Math.max(4, Math.abs(hi - lo))}%` }} transition={{ duration: 0.9, delay: 0.3, ease: [0.22, 1, 0.36, 1] }} />
                {at >= 0 && <motion.span className="absolute -top-[5px] w-[22px] h-[22px] -ml-[11px] rounded-full bg-white ring-4 ring-amber/40" style={{ left: `${at}%` }} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.8, type: 'spring', stiffness: 380, damping: 22 }} />}
              </div>
              <div className="flex justify-between font-display text-[11px] font-extrabold">
                {CEFR.map((c) => <span key={c} className={c === level ? 'text-amber' : 'text-white/60'}>{c}</span>)}
              </div>
            </div>
          )}
          {dna.confidence < 50 && <p className="text-white/80 text-[12px] -mt-2">{t('dna.early')}</p>}
        </motion.section>

        {/* Skill rings */}
        <motion.div variants={item} className="glass rounded-[24px] px-2 py-4 flex" role="group" aria-label={t('dna.skills')}>
          {SKILLS.map(([key, label, short, tone], i) => {
            const on = i < shown;
            return (
              <button key={key} onClick={() => { haptic(); setPick(i); }} aria-pressed={pick === i} aria-label={t('dna.skillAria', { label: t(label), score: scores[i] })}
                className={`flex-1 min-w-0 min-h-[44px] flex flex-col items-center gap-1.5 transition-opacity ${pick === i ? 'opacity-100' : 'opacity-55'}`}>
                <span className="font-display font-extrabold" aria-hidden>
                  <Ring value={on ? scores[i] : 0} size={54} stroke={6} color={`rgb(var(--${tone}))`}><span className="text-ink text-[14px] font-extrabold">{on ? <CountUp to={scores[i]} duration={0.8} /> : 0}</span></Ring>
                </span>
                <span className={`font-display text-[11px] font-bold truncate max-w-full ${pick === i ? 'text-ink' : 'text-muted'}`}>{t(short)}</span>
              </button>
            );
          })}
        </motion.div>

        <motion.div variants={item} className="glass rounded-[20px] px-4 py-3 flex items-center gap-3 -mt-1" aria-live="polite">
          <span className={`shrink-0 w-10 h-10 rounded-full grid place-items-center font-display font-extrabold text-[14px] tabular-nums ${TILE[pickTone]} ${TEXT[pickTone]}`}>{scores[pick]}</span>
          <div className="min-w-0">
            <div className={`font-display text-[11px] font-extrabold tracking-[0.08em] uppercase ${TEXT[pickTone]}`}>{t(pickLabel)} · {pickNote}</div>
            <div className="text-[13px] font-semibold text-ink leading-snug">{t('dna.outOf', { n: scores[pick] })}</div>
          </div>
        </motion.div>

        {/* Strengths / focus */}
        <motion.div variants={item} className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1.5 min-w-0">
            <span className="font-display text-[11px] font-extrabold tracking-[0.08em] text-mint">{t('dna.strengths')}</span>
            <span className="flex items-start gap-2 px-3 py-2.5 rounded-[14px] bg-mint/10 text-ink text-[13px] font-bold leading-snug"><Check size={16} strokeWidth={3} className="text-mint shrink-0 mt-px" aria-hidden />{td(dna.strength)}</span>
          </div>
          <div className="flex flex-col gap-1.5 min-w-0">
            <span className="font-display text-[11px] font-extrabold tracking-[0.08em] text-rose">{t('dna.focus')}</span>
            <span className="flex items-start gap-2 px-3 py-2.5 rounded-[14px] bg-rose/10 text-ink text-[13px] font-bold leading-snug"><Target size={16} className="text-rose shrink-0 mt-px" aria-hidden />{td(dna.focus)}</span>
          </div>
        </motion.div>

        {/* First milestone */}
        <motion.div variants={item} className="flex items-center gap-3 px-4 py-3.5 rounded-[20px] border-[1.5px] border-dashed border-cyan/30">
          <Flag size={22} className="text-amber shrink-0" aria-hidden />
          <p className="text-[13px] leading-snug text-ink min-w-0">
            <b className="font-display">{t('dna.firstGoal')}</b> {td(dna.milestone)} <span className="text-muted">{t.plural('dna.about', weeks, { m: dailyGoal })}</span>
          </p>
        </motion.div>

        {/* Phase 4 (FEAT-030): shareable certificate, after setup only, when the server has it on */}
        <motion.div variants={item}><CertButton /></motion.div>
      </motion.div>
    </Screen>
  );
}

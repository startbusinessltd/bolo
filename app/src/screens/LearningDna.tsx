import { motion } from 'framer-motion';
import { ArrowRight, Check, Flag, Target } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Aurora, Bar, Button, Card, CountUp, IconBadge, Screen, Swoosh, item, stagger } from '@/components/ui';
import { measuredLevel, useStore } from '@/lib/store';
import { Heading } from './parts/OnboardParts';

const SKILLS = [['speaking', 'Speaking'], ['listening', 'Listening'], ['grammar', 'Grammar'], ['vocabulary', 'Vocabulary'], ['pronunciation', 'Pronunciation']] as const;

export default function LearningDna() {
  const navigate = useNavigate();
  const dna = useStore((s) => s.dna);
  const dailyGoal = useStore((s) => s.dailyGoal);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let id = 0;
    const start = window.setTimeout(() => { id = window.setInterval(() => setShown((n) => Math.min(SKILLS.length, n + 1)), 160); }, 500);
    return () => { clearTimeout(start); clearInterval(id); };
  }, []);

  if (!dna || !measuredLevel(dna)) return <Navigate to="/assessment" replace />;
  const weeks = Math.max(1, Math.round(dna.weeks || 6));

  return (
    <Screen back footer={<Button icon={<ArrowRight size={20} />} onClick={() => navigate('/account')}>Save my progress</Button>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6">
        <Heading lead="Here is where you stand">Your <em>level</em></Heading>

        <Card variants={item} glow className="relative overflow-hidden">
          <Swoosh />
          <div className="relative">
            <div className="font-display font-bold text-[16px] text-ink">Learning DNA</div>
            <div className="font-display font-extrabold text-[56px] leading-none tracking-tight text-cyan tabular-nums mt-3">{dna.level}</div>
            <p className="text-muted text-[13px] mt-2">
              Range {dna.rangeLow} – {dna.rangeHigh} · <CountUp to={Math.round(dna.confidence)} suffix="%" /> confidence
            </p>
            {dna.confidence < 50 && <p className="text-dim text-[12px] mt-1">An early estimate. It sharpens as you talk.</p>}
          </div>
        </Card>

        <Card variants={item} className="mt-3 flex flex-col gap-4">
          <div className="font-display font-bold text-[16px] text-ink">Skills</div>
          {SKILLS.map(([key, label], i) => {
            const on = i < shown;
            const v = Math.max(0, Math.min(100, Math.round(dna.skills?.[key] ?? 0)));
            return (
              <motion.div key={key} initial={{ opacity: 0, x: -10 }} animate={{ opacity: on ? 1 : 0, x: on ? 0 : -10 }}>
                <div className="flex items-baseline justify-between mb-2">
                  <span className="text-[14px] text-ink">{label}</span>
                  <span className="font-display font-extrabold text-[16px] text-ink tabular-nums">{on ? <CountUp to={v} duration={0.8} /> : 0}</span>
                </div>
                <Bar value={on ? v : 0} className="!h-2.5" />
              </motion.div>
            );
          })}
        </Card>

        <Card variants={item} className="mt-3 flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-full grid place-items-center shrink-0 bg-mint/15 text-mint"><Check size={18} strokeWidth={3} /></span>
            <div className="min-w-0">
              <div className="text-[12px] text-muted">What went well</div>
              <div className="font-display font-bold text-[15px] text-ink leading-snug">{dna.strength}</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-full grid place-items-center shrink-0 bg-amber/15 text-amber"><Target size={18} /></span>
            <div className="min-w-0">
              <div className="text-[12px] text-muted">What to work on</div>
              <div className="font-display font-bold text-[15px] text-ink leading-snug">{dna.focus}</div>
            </div>
          </div>
        </Card>

        <Card variants={item} className="mt-3 flex items-start gap-3">
          <IconBadge tone="soft"><Flag size={18} /></IconBadge>
          <div className="min-w-0">
            <div className="text-[12px] text-muted">First milestone</div>
            <p className="font-display font-bold text-[16px] text-ink leading-snug mt-0.5">{dna.milestone}</p>
            <p className="text-muted text-[13px] mt-1">About {weeks} {weeks === 1 ? 'week' : 'weeks'} at {dailyGoal} min/day</p>
          </div>
        </Card>
      </motion.div>
    </Screen>
  );
}

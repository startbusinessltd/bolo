import { motion } from 'framer-motion';
import { ArrowLeftRight, DoorOpen, MapPin, User } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Screen, goBack, item, stagger } from '@/components/ui';
import { MiniOrb } from '@/components/Orb';
import { companionById, scenarioById } from '@/lib/data';
import { PLAY_BUILD } from '@/lib/config';
import { haptic, useStore } from '@/lib/store';
import { HeroPhoto, LockBadge } from './parts/ExploreParts';

type Difficulty = 'easy' | 'normal' | 'hard';
type Mood = 'friendly' | 'formal' | 'tough';

/** Vertical three-way picker (radio group) from the design: pills with a real 44px tap height (the group looks the same: the padding is tighter around them). */
function Stack<T extends string>({ label, options, value, onChange, on }: { label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; on: string }) {
  return (
    <div className="min-w-0">
      <div className="eyebrow mb-2">{label}</div>
      <div role="radiogroup" aria-label={label} className="rounded-[22px] bg-ink/5 p-1 flex flex-col">
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => { haptic(); onChange(o.value); }}
            className={`min-h-[44px] rounded-full text-[14px] font-bold transition-colors ${o.value === value ? on : 'text-ink/75'}`}>{o.label}</button>
        ))}
      </div>
    </div>
  );
}

export default function ScenarioBrief() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const s = scenarioById(id);
  const companion = companionById(s.companionId);
  const plan = useStore((st) => st.plan);
  const showPro = !PLAY_BUILD && !!s.pro && plan === 'free';
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [mood, setMood] = useState<Mood>('friendly');

  const enter = () => navigate(`/live?mode=scenario&scenario=${s.id}&companion=${s.companionId}&difficulty=${difficulty}&mood=${mood}`);

  return (
    <Screen pad={false} footer={
      <div>
        <Button icon={<DoorOpen size={18} />} onClick={enter}>Enter the room</Button>
        <p className="text-center text-[12px] text-muted mt-2.5">Each mission ticks off as you talk.</p>
      </div>
    }>
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6">
        <div className="relative">
        <HeroPhoto image={s.image} alt={s.title} height={290} onBack={() => goBack(navigate)}
          right={<span className="flex items-center gap-2">
            {showPro && <LockBadge />}
            <span className="h-8 px-3 rounded-full bg-black/55 text-violet text-[11px] font-extrabold tracking-[0.06em] uppercase inline-flex items-center whitespace-nowrap">{showPro ? '' : 'Roleplay · '}{s.level} · {s.minutes} min</span>
          </span>}>
          <h1 className="font-display font-extrabold text-[32px] leading-[1.05] tracking-tight">{s.title}</h1>
          <span className="text-[15px] font-semibold text-ink/75 mt-1 flex items-center gap-1.5"><MapPin size={14} className="text-cyan" />{s.place}</span>
        </HeroPhoto>
        {/* covers the anti-aliased seam where the photo fade meets the page */}
        <span aria-hidden className="absolute inset-x-0 -bottom-px h-[3px] bg-bg pointer-events-none" />
        </div>

        <div className="px-5 mt-3 space-y-4">
          <motion.div variants={item} className="glass rounded-[24px] p-3 flex items-center gap-3">
            <span className="w-11 h-11 rounded-full grad-btn grid place-items-center shrink-0"><User size={20} /></span>
            <div className="flex-1 min-w-0">
              <div className="eyebrow !text-[11px]">You</div>
              <div className="font-display font-bold text-[14px] leading-tight mt-0.5 line-clamp-2">{s.you}</div>
            </div>
            <ArrowLeftRight size={18} className="text-dim shrink-0" aria-hidden />
            <div className="flex-1 min-w-0 text-right">
              <div className="eyebrow !text-[11px] !text-cyan">{companion.name}</div>
              <div className="font-display font-bold text-[14px] leading-tight mt-0.5 line-clamp-2">{s.ai}</div>
            </div>
            <MiniOrb size={44} image={companion.image}>{companion.name[0]}</MiniOrb>
          </motion.div>

          <motion.div variants={item} className="glass rounded-[24px] p-5 space-y-3.5">
            <div className="flex items-baseline justify-between gap-3">
              <div className="eyebrow !text-amber">Your mission</div>
              <span className="text-[12px] text-muted">Ticks while you talk</span>
            </div>
            {s.missions.map((m, i) => (
              <div key={m} className="flex items-center gap-3">
                <span className="w-7 h-7 rounded-full grid place-items-center shrink-0 bg-cyan/10 text-cyan font-display font-bold text-[13px] tabular-nums">{i + 1}</span>
                <span className="text-[15px] font-semibold leading-snug">{m}</span>
              </div>
            ))}
          </motion.div>

          <motion.div variants={item} className="grid grid-cols-2 gap-3">
            <Stack<Difficulty> label="Difficulty" value={difficulty} onChange={setDifficulty} on="bg-ink text-bg" options={[{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }]} />
            <Stack<Mood> label={`${companion.name}'s mood`} value={mood} onChange={setMood} on="grad-btn" options={[{ value: 'friendly', label: 'Friendly' }, { value: 'formal', label: 'Formal' }, { value: 'tough', label: 'Tough' }]} />
          </motion.div>
        </div>
      </motion.div>
    </Screen>
  );
}

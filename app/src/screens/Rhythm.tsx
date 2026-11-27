import { motion } from 'framer-motion';
import { ArrowRight, MoonStar, Sunrise, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniOrb } from '@/components/Orb';
import { Aurora, Button, Card, Chip, IconBadge, Screen, Stepper, Toggle, item, stagger } from '@/components/ui';
import { companionById } from '@/lib/data';
import { useStore, type Slot } from '@/lib/store';
import { Heading, StepBar } from './parts/OnboardParts';

const SLOTS: { id: Slot['id']; title: string; sub: string; Icon: LucideIcon; times: string[] }[] = [
  { id: 'morning', title: 'Morning warm-up', sub: '2 min', Icon: Sunrise, times: ['07:00', '08:00', '09:00'] },
  { id: 'lunch', title: 'Lunch roleplay', sub: '3 min', Icon: UtensilsCrossed, times: ['12:30', '13:00', '14:00'] },
  { id: 'night', title: 'Night reflection', sub: '5 min', Icon: MoonStar, times: ['21:00', '21:30', '22:00'] },
];

export default function Rhythm() {
  const navigate = useNavigate();
  const set = useStore((s) => s.set);
  const setSettings = useStore((s) => s.setSettings);
  const smart = useStore((s) => s.settings.smartReminders);
  const companion = companionById(useStore((s) => s.companionId));
  const [slots, setSlots] = useState<Slot[]>(() => {
    const saved = useStore.getState().slots;
    return SLOTS.map((d) => saved.find((s) => s.id === d.id) ?? { id: d.id, on: false, time: d.times[1] });
  });
  const [dailyGoal, setDailyGoal] = useState(() => useStore.getState().dailyGoal);
  const patch = (id: Slot['id'], p: Partial<Slot>) => setSlots((all) => all.map((s) => (s.id === id ? { ...s, ...p } : s)));

  // The community-identity step comes next; it sets `onboarded` when it finishes.
  const enter = () => { set({ slots, dailyGoal }); navigate('/identity'); };

  return (
    <Screen back footer={<Button icon={<ArrowRight size={20} />} onClick={enter}>Continue</Button>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6">
        <StepBar value={100} step={4} />
        <Heading lead="Short calls, at your time" className="mb-4">Daily <em>rhythm</em></Heading>

        <motion.div variants={item} className="flex items-center gap-3 mb-4">
          <MiniOrb size={40} image={companion.image} ring>{companion.name[0]}</MiniOrb>
          <p className="text-[14px] text-muted min-w-0">When should <span className="text-ink font-semibold">{companion.name}</span> call you?</p>
        </motion.div>

        <div className="flex flex-col gap-3">
          {SLOTS.map((d) => {
            const s = slots.find((x) => x.id === d.id)!;
            return (
              <Card key={d.id} variants={item}>
                <div className="flex items-center gap-3">
                  <IconBadge tone="soft" size={44}><d.Icon size={20} /></IconBadge>
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-bold text-[16px] text-ink truncate">{d.title}</div>
                    <div className="text-[13px] text-muted tabular-nums">{d.sub}{s.on ? ` · ${s.time}` : ' · off'}</div>
                  </div>
                  <Toggle on={s.on} onChange={(v) => patch(d.id, { on: v })} label={d.title} />
                </div>
                <motion.div animate={{ opacity: s.on ? 1 : 0.35 }} className={`flex gap-2 mt-3 ${s.on ? '' : 'pointer-events-none'}`} aria-hidden={!s.on}>
                  {d.times.map((t) => <Chip key={t} active={s.on && s.time === t} onClick={() => patch(d.id, { time: t })} className="flex-1 justify-center tabular-nums !px-2">{t}</Chip>)}
                </motion.div>
              </Card>
            );
          })}
        </div>

        <Card variants={item} className="mt-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-display font-bold text-[16px] text-ink">Daily goal</div>
            <div className="text-[13px] text-muted">Total talk time</div>
          </div>
          <Stepper value={dailyGoal} onChange={setDailyGoal} min={5} max={60} step={5} suffix=" min" />
        </Card>

        <Card variants={item} className="mt-3 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="font-display font-bold text-[16px] text-ink">Smart timing</div>
            <div className="text-[13px] text-muted">Learn when I’m free</div>
          </div>
          <Toggle on={smart} onChange={(v) => setSettings({ smartReminders: v })} label="Smart timing — learn when I'm free" />
        </Card>
      </motion.div>
    </Screen>
  );
}

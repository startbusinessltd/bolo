import { motion } from 'framer-motion';
import { Check, Minus, MoonStar, Plus, Sunrise, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniOrb } from '@/components/Orb';
import { Aurora, Button, IconButton, Screen, Sheet, Toggle, item, stagger } from '@/components/ui';
import { companionById } from '@/lib/data';
import { haptic, useStore, type Slot } from '@/lib/store';
import { NOTIFY_TEXT, syncReminders, useReminderPermission } from '@/lib/notify';
import { StepBar } from './parts/OnboardParts';

type Tone = 'amber' | 'cyan' | 'violet';
const SLOTS: { id: Slot['id']; title: string; sub: string; Icon: LucideIcon; times: string[]; tone: Tone }[] = [
  { id: 'morning', title: 'Morning', sub: 'Warm-up · 2 min', Icon: Sunrise, times: ['07:00', '08:00', '09:00'], tone: 'amber' },
  { id: 'lunch', title: 'Lunch', sub: 'Roleplay · 3 min', Icon: UtensilsCrossed, times: ['12:30', '13:00', '14:00'], tone: 'cyan' },
  { id: 'night', title: 'Night', sub: 'Reflection · 5 min', Icon: MoonStar, times: ['21:00', '21:30', '22:00'], tone: 'violet' },
];
const TONE: Record<Tone, { tile: string; border: string; dot: string }> = {
  amber: { tile: 'bg-amber/15 text-amber', border: 'border-amber/50', dot: 'bg-amber' },
  cyan: { tile: 'bg-cyan/10 text-cyan', border: 'border-cyan/50', dot: 'bg-cyan' },
  violet: { tile: 'bg-violet/20 text-violet', border: 'border-violet/60', dot: 'bg-violet' },
};

/** "13:30" -> "1:30 PM" */
function clock(t: string): string {
  const [h, m] = t.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return t;
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
/** Where a time sits on the 6 AM – midnight day strip, 0–100. */
const DAY_START = 6, DAY_END = 24, QUIET = 22;
function dayPos(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return Math.max(0, Math.min(100, ((h + (m || 0) / 60 - DAY_START) / (DAY_END - DAY_START)) * 100));
}

export default function Rhythm() {
  const navigate = useNavigate();
  const set = useStore((s) => s.set);
  const setSettings = useStore((s) => s.setSettings);
  const smart = useStore((s) => s.settings.smartReminders);
  const companion = companionById(useStore((s) => s.companionId));
  const [perm, askPermission] = useReminderPermission();   // web: 'unsupported' (no notes, no claims)
  const [slots, setSlots] = useState<Slot[]>(() => {
    const saved = useStore.getState().slots;
    return SLOTS.map((d) => saved.find((s) => s.id === d.id) ?? { id: d.id, on: false, time: d.times[1] });
  });
  const [dailyGoal, setDailyGoal] = useState(() => useStore.getState().dailyGoal);
  const [picking, setPicking] = useState<Slot['id'] | null>(null);   // slot whose time sheet is open
  const pickDef = SLOTS.find((d) => d.id === picking);
  const pickSlot = slots.find((s) => s.id === picking);
  const patch = (id: Slot['id'], p: Partial<Slot>) => setSlots((all) => all.map((s) => (s.id === id ? { ...s, ...p } : s)));

  // The community-identity step comes next; it sets `onboarded` when it finishes.
  const onSlots = SLOTS.filter((d) => slots.find((s) => s.id === d.id)?.on);
  // FEAT-005 v2: reminders follow the switch only (one nudge at the Profile or learned time), not the call slots above.
  const wantsReminders = smart;
  // Reminders are real: Continue saves the choices, asks the phone once (if it has not been asked) and sets the alarms. A "no" never blocks the step.
  const enter = async () => {
    set({ slots, dailyGoal });
    if (wantsReminders && perm === 'prompt') await askPermission();
    void syncReminders(true);
    if (useStore.getState().onboarded) navigate('/home', { replace: true }); else navigate('/identity');
  };
  // Turning a call on, or the switch on, is a tap: the phone's box appears once, under the one-line reason shown below.
  const turnedOn = () => { if (perm === 'prompt') void askPermission(); };
  const quietAt = ((QUIET - DAY_START) / (DAY_END - DAY_START)) * 100;

  return (
    <Screen back footer={<Button onClick={() => void enter()}>Continue</Button>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6 flex flex-col gap-4">
        <StepBar step={8} />

        <motion.div variants={item} className="flex items-center gap-3.5 -mt-2">
          <MiniOrb size={60} image={companion.image} ring>{companion.name[0]}</MiniOrb>
          <div className="min-w-0">
            <h1 className="font-display font-extrabold text-[25px] leading-[1.15] tracking-tight text-ink">When should {companion.name} call?</h1>
            <p className="text-[14px] text-muted mt-1">Short calls, like a friend checking in.</p>
          </div>
        </motion.div>

        {/* Day strip: where the chosen calls fall */}
        <motion.div variants={item} className="glass rounded-[24px] px-4 pt-4 pb-3 flex flex-col gap-2.5"
          role="img" aria-label={onSlots.length ? `Your day: calls at ${onSlots.map((d) => clock(slots.find((s) => s.id === d.id)!.time)).join(', ')}` : 'Your day: no calls set yet'}>
          <div className="relative h-3.5 rounded-full bg-gradient-to-r from-amber/20 via-cyan/15 to-violet/25">
            <span className="absolute top-0 bottom-0 right-0 rounded-r-full bg-ink/10" style={{ left: `${quietAt}%`, backgroundImage: 'repeating-linear-gradient(45deg, rgb(var(--line) / 0.12) 0 4px, transparent 4px 8px)' }} />
            {SLOTS.map((d) => {
              const s = slots.find((x) => x.id === d.id)!;
              return (
                <motion.span key={d.id} className={`absolute -top-1 w-[22px] h-[22px] -ml-[11px] rounded-full ring-[3px] ring-surface ${TONE[d.tone].dot}`}
                  animate={{ left: `${dayPos(s.time)}%`, opacity: s.on ? 1 : 0.2 }} transition={{ type: 'spring', stiffness: 380, damping: 30 }} />
              );
            })}
          </div>
          <div className="flex justify-between font-display text-[11px] font-bold text-muted"><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>Quiet</span></div>
        </motion.div>

        <div className="flex flex-col gap-2.5">
          {SLOTS.map((d) => {
            const s = slots.find((x) => x.id === d.id)!;
            return (
              <motion.div key={d.id} variants={item}
                className={`rounded-[22px] border-2 px-3.5 py-3 transition-colors ${s.on ? `bg-surface shadow-[var(--card-shadow)] ${TONE[d.tone].border}` : 'bg-ink/[0.04] border-transparent'}`}>
                <div className="flex items-center gap-3">
                  <span className={`w-[42px] h-[42px] rounded-[14px] grid place-items-center shrink-0 ${TONE[d.tone].tile}`}><d.Icon size={21} aria-hidden /></span>
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-[16px] text-ink truncate">{d.title}</div>
                    <div className="text-[12px] text-muted truncate">{d.sub}</div>
                  </div>
                  {s.on
                    ? <motion.button whileTap={{ scale: 0.94 }} onClick={() => { haptic(); setPicking(d.id); }} aria-label={`${d.title} call at ${clock(s.time)}. Change time`} aria-haspopup="dialog"
                        className="shrink-0 min-h-[44px] px-3 rounded-[13px] bg-cyan/10 text-cyan font-display font-extrabold text-[14px] tabular-nums">{clock(s.time)}</motion.button>
                    : <span className="shrink-0 px-2.5 py-1.5 rounded-[11px] bg-ink/5 font-display font-extrabold text-[13px] text-muted">Off</span>}
                  <Toggle on={s.on} onChange={(v) => { patch(d.id, { on: v }); if (v) turnedOn(); }} label={`${d.title} call`} />
                </div>
              </motion.div>
            );
          })}
        </div>

        {perm === 'prompt' && wantsReminders && <p className="text-[12.5px] text-muted px-2 -mt-1">{NOTIFY_TEXT.why.replace('{name}', companion.name)}</p>}
        {perm === 'denied' && wantsReminders && <p role="status" className="text-[12.5px] text-muted px-2 -mt-1">{NOTIFY_TEXT.denied}</p>}

        <motion.div variants={item} className="glass rounded-[24px] px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-display font-extrabold text-[15px] text-ink">Daily goal</div>
            <div className="text-[12px] text-muted">Total talk time</div>
          </div>
          <div className="flex items-center gap-2.5">
            <IconButton label="Less daily talk time" onClick={() => setDailyGoal((g) => Math.max(5, g - 5))}><Minus size={18} /></IconButton>
            <span className="min-w-[64px] text-center font-display font-extrabold text-[24px] leading-none text-amber tabular-nums" aria-live="polite">{dailyGoal}<span className="text-[13px]"> min</span></span>
            <IconButton label="More daily talk time" onClick={() => setDailyGoal((g) => Math.min(60, g + 5))}><Plus size={18} /></IconButton>
          </div>
        </motion.div>

        <motion.div variants={item} className="glass rounded-[24px] pl-4 pr-2 py-2 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="font-display font-extrabold text-[15px] text-ink">{NOTIFY_TEXT.smartRhythm}</div>
            <div className="text-[12px] text-muted">{NOTIFY_TEXT.smartSubRhythm}</div>
          </div>
          <Toggle on={smart} onChange={(v) => { setSettings({ smartReminders: v }); if (v) turnedOn(); }} label={NOTIFY_TEXT.smartRhythm} />
        </motion.div>
      </motion.div>

      <Sheet open={!!picking} onClose={() => setPicking(null)} title={pickDef ? `${pickDef.title} call time` : undefined}>
        {pickDef && pickSlot && (
          <div className="flex flex-col gap-2 pb-2" role="radiogroup" aria-label={`${pickDef.title} call time`}>
            {pickDef.times.map((t) => {
              const on = pickSlot.time === t;
              return (
                <button key={t} role="radio" aria-checked={on} onClick={() => { haptic(); patch(pickDef.id, { time: t }); setPicking(null); turnedOn(); }}
                  className={`min-h-[52px] px-4 rounded-[18px] flex items-center justify-between border-2 font-display font-extrabold text-[16px] tabular-nums transition-colors ${on ? 'bg-cyan/10 border-cyan text-ink' : 'glass !border-transparent text-ink'}`}>
                  {clock(t)}
                  {on && <span className="w-7 h-7 rounded-full bg-mint text-bg grid place-items-center"><Check size={15} strokeWidth={3.2} /></span>}
                </button>
              );
            })}
          </div>
        )}
      </Sheet>
    </Screen>
  );
}

import { motion } from 'framer-motion';
import { Check, Clock, Minus, MoonStar, Plus, Sunrise, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniOrb } from '@/components/Orb';
import { Aurora, Button, IconButton, Screen, Sheet, Toggle, item, stagger } from '@/components/ui';
import { companionById } from '@/lib/data';
import { translate, useT, type Key, type UiLang } from '@/lib/i18n';
import { haptic, useStore, type Slot } from '@/lib/store';
import { syncReminders, useReminderPermission } from '@/lib/notify';
import { StepBar } from './parts/OnboardParts';
import { TimePicker } from './parts/TimePicker';

type Tone = 'amber' | 'cyan' | 'violet';
const SLOTS: { id: Slot['id']; title: Key; sub: Key; Icon: LucideIcon; times: string[]; tone: Tone }[] = [
  { id: 'morning', title: 'rhythm.morning', sub: 'rhythm.morningSub', Icon: Sunrise, times: ['07:00', '08:00', '09:00'], tone: 'amber' },
  { id: 'lunch', title: 'rhythm.lunch', sub: 'rhythm.lunchSub', Icon: UtensilsCrossed, times: ['12:30', '13:00', '14:00'], tone: 'cyan' },
  { id: 'night', title: 'rhythm.night', sub: 'rhythm.nightSub', Icon: MoonStar, times: ['21:00', '21:30', '22:00'], tone: 'violet' },
];
const TONE: Record<Tone, { tile: string; border: string; dot: string }> = {
  amber: { tile: 'bg-amber/15 text-amber', border: 'border-amber/50', dot: 'bg-amber' },
  cyan: { tile: 'bg-cyan/10 text-cyan', border: 'border-cyan/50', dot: 'bg-cyan' },
  violet: { tile: 'bg-violet/20 text-violet', border: 'border-violet/60', dot: 'bg-violet' },
};

/** "13:30" -> "1:30 PM" (Hindi: "दोपहर 1:30"); the same words as the Profile reminder times. */
function clock(t: string, lang: UiLang = 'en'): string {
  const [h, m] = t.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return t;
  const hm = `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}`;
  return lang === 'en' ? `${hm} ${h < 12 ? 'AM' : 'PM'}` : translate(lang, h < 12 ? 'reminders.am' : h < 17 ? 'reminders.noon' : 'reminders.pm', { t: hm });
}
/** An hour mark on the day strip: "6 AM" (Hindi: "सुबह 6"). */
function hourMark(h: number, lang: UiLang): string {
  const n = String(((h + 11) % 12) + 1);
  return lang === 'en' ? `${n} ${h < 12 ? 'AM' : 'PM'}` : translate(lang, h < 12 ? 'reminders.am' : h < 17 ? 'reminders.noon' : 'reminders.pm', { t: n });
}
/** Where a time sits on the 6 AM – midnight day strip, 0–100. */
const DAY_START = 6, DAY_END = 24, QUIET = 22;
function dayPos(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return Math.max(0, Math.min(100, ((h + (m || 0) / 60 - DAY_START) / (DAY_END - DAY_START)) * 100));
}

export default function Rhythm() {
  const navigate = useNavigate();
  const tr = useT();
  const at = (time: string) => clock(time, tr.lang);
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
  const [custom, setCustom] = useState(false);                          // the sheet shows Bolo's own time picker
  const pickDef = SLOTS.find((d) => d.id === picking);
  const pickSlot = slots.find((s) => s.id === picking);
  const patch = (id: Slot['id'], p: Partial<Slot>) => setSlots((all) => all.map((s) => (s.id === id ? { ...s, ...p } : s)));

  const onSlots = SLOTS.filter((d) => slots.find((s) => s.id === d.id)?.on);
  // FEAT-005 v2: reminders follow the switch only (one nudge at the Profile or learned time), not the call slots above.
  const wantsReminders = smart;
  // Reminders are real: Continue saves the choices, asks the phone once (if it has not been asked) and sets the alarms. A "no" never blocks the step.
  const enter = async () => {
    set({ slots, dailyGoal });
    if (wantsReminders && perm === 'prompt') await askPermission();
    void syncReminders(true);
    // the community name is asked on the Connect tab when it is first needed, not during setup
    if (!useStore.getState().onboarded) set({ onboarded: true });
    navigate('/home', { replace: true });
  };
  // Turning a call on, or the switch on, is a tap: the phone's box appears once, under the one-line reason shown below.
  const turnedOn = () => { if (perm === 'prompt') void askPermission(); };
  const quietAt = ((QUIET - DAY_START) / (DAY_END - DAY_START)) * 100;

  return (
    <Screen back footer={<Button onClick={() => void enter()}>{tr('goal.continue')}</Button>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6 flex flex-col gap-4">
        <StepBar step={8} />

        <motion.div variants={item} className="flex items-center gap-3.5 -mt-2">
          <MiniOrb size={60} image={companion.image} ring>{companion.name[0]}</MiniOrb>
          <div className="min-w-0">
            <h1 className="font-display font-extrabold text-[25px] leading-[1.15] tracking-tight text-ink">{tr('rhythm.title', { name: companion.name })}</h1>
            <p className="text-[14px] text-muted mt-1">{tr('rhythm.lead')}</p>
          </div>
        </motion.div>

        {/* Day strip: where the chosen calls fall */}
        <motion.div variants={item} className="glass rounded-[24px] px-4 pt-4 pb-3 flex flex-col gap-2.5"
          role="img" aria-label={onSlots.length ? tr('rhythm.dayCalls', { times: onSlots.map((d) => at(slots.find((s) => s.id === d.id)!.time)).join(', ') }) : tr('rhythm.dayNone')}>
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
          <div className="flex justify-between font-display text-[11px] font-bold text-muted"><span>{hourMark(6, tr.lang)}</span><span>{hourMark(12, tr.lang)}</span><span>{hourMark(18, tr.lang)}</span><span>{tr('rhythm.quiet')}</span></div>
        </motion.div>

        <div className="flex flex-col gap-2.5">
          {SLOTS.map((d) => {
            const s = slots.find((x) => x.id === d.id)!;
            return (
              <motion.div key={d.id} variants={item} data-testid={`slot-${d.id}`}
                onClick={() => { haptic(); if (!s.on) { patch(d.id, { on: true }); turnedOn(); } setPicking(d.id); setCustom(true); }}
                className={`cursor-pointer rounded-[22px] border-2 px-3.5 py-3 transition-colors ${s.on ? `bg-surface shadow-[var(--card-shadow)] ${TONE[d.tone].border}` : 'bg-ink/[0.04] border-transparent'}`}>
                <div className="flex items-center gap-3">
                  <span className={`w-[42px] h-[42px] rounded-[14px] grid place-items-center shrink-0 ${TONE[d.tone].tile}`}><d.Icon size={21} aria-hidden /></span>
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-[16px] text-ink truncate">{tr(d.title)}</div>
                    <div className="text-[12px] text-muted truncate">{tr(d.sub)}</div>
                  </div>
                  {s.on
                    ? <motion.button whileTap={{ scale: 0.94 }} onClick={(e) => { e.stopPropagation(); haptic(); setPicking(d.id); setCustom(true); }} aria-label={tr('rhythm.callAt', { slot: tr(d.title), time: at(s.time) })} aria-haspopup="dialog"
                        className="shrink-0 min-h-[44px] px-3 rounded-[13px] bg-cyan/10 text-cyan font-display font-extrabold text-[14px] tabular-nums">{at(s.time)}</motion.button>
                    : <span className="shrink-0 px-2.5 py-1.5 rounded-[11px] bg-ink/5 font-display font-extrabold text-[13px] text-muted">{tr('rhythm.off')}</span>}
                  <span onClick={(e) => e.stopPropagation()} className="shrink-0"><Toggle on={s.on} onChange={(v) => { patch(d.id, { on: v }); if (v) turnedOn(); }} label={tr('rhythm.call', { slot: tr(d.title) })} /></span>
                </div>
              </motion.div>
            );
          })}
        </div>

        {perm === 'prompt' && wantsReminders && <p className="text-[12.5px] text-muted px-2 -mt-1">{tr('rhythm.why', { name: companion.name })}</p>}
        {perm === 'denied' && wantsReminders && <p role="status" className="text-[12.5px] text-muted px-2 -mt-1">{tr('reminders.denied')}</p>}

        <motion.div variants={item} className="glass rounded-[24px] px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-display font-extrabold text-[15px] text-ink">{tr('rhythm.dailyGoal')}</div>
            <div className="text-[12px] text-muted">{tr('rhythm.talkTime')}</div>
          </div>
          <div className="flex items-center gap-2.5">
            <IconButton label={tr('rhythm.less')} onClick={() => setDailyGoal((g) => Math.max(5, g - 5))}><Minus size={18} /></IconButton>
            <span className="min-w-[64px] text-center font-display font-extrabold text-[24px] leading-none text-amber tabular-nums" aria-live="polite">{dailyGoal}<span className="text-[13px]">{' ' + tr('rhythm.min')}</span></span>
            <IconButton label={tr('rhythm.more')} onClick={() => setDailyGoal((g) => Math.min(60, g + 5))}><Plus size={18} /></IconButton>
          </div>
        </motion.div>

        <motion.div variants={item} className="glass rounded-[24px] pl-4 pr-2 py-2 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="font-display font-extrabold text-[15px] text-ink">{tr('rhythm.smart')}</div>
            <div className="text-[12px] text-muted">{tr('rhythm.smartSub')}</div>
          </div>
          <Toggle on={smart} onChange={(v) => { setSettings({ smartReminders: v }); if (v) turnedOn(); }} label={tr('rhythm.smart')} />
        </motion.div>
      </motion.div>

      <Sheet open={!!picking} onClose={() => { setPicking(null); setCustom(false); }} title={pickDef ? tr('rhythm.callTime', { slot: tr(pickDef.title) }) : undefined}>
        {pickDef && pickSlot && custom && (
          <div className="flex justify-center gap-2 mb-4" role="group" aria-label={tr('rhythm.callTime', { slot: tr(pickDef.title) })}>
            {pickDef.times.map((t) => (
              <button key={t} onClick={() => { haptic(); patch(pickDef.id, { time: t }); setPicking(null); setCustom(false); turnedOn(); }}
                className={`min-h-[40px] px-3.5 rounded-full border-2 font-display font-extrabold text-[14px] tabular-nums ${pickSlot.time === t ? 'bg-cyan/10 border-cyan text-cyan' : 'border-ink/10 text-ink'}`}>{at(t)}</button>
            ))}
          </div>
        )}
        {pickDef && pickSlot && custom && (
          <TimePicker key={pickDef.id} value={pickSlot.time}
            labels={{ am: tr('rhythm.am'), pm: tr('rhythm.pm'), hour: tr('rhythm.hour'), minute: tr('rhythm.minute'), done: tr('rhythm.keepTime'), cancel: tr('rhythm.cancel') }}
            onDone={(v) => { patch(pickDef.id, { time: v }); setPicking(null); setCustom(false); turnedOn(); }}
            onCancel={() => { setPicking(null); setCustom(false); }} />
        )}
        {pickDef && pickSlot && !custom && (
          <div className="flex flex-col gap-2 pb-2" role="radiogroup" aria-label={tr('rhythm.callTime', { slot: tr(pickDef.title) })}>
            {pickDef.times.map((t) => {
              const on = pickSlot.time === t;
              return (
                <button key={t} role="radio" aria-checked={on} onClick={() => { haptic(); patch(pickDef.id, { time: t }); setPicking(null); turnedOn(); }}
                  className={`min-h-[52px] px-4 rounded-[18px] flex items-center justify-between border-2 font-display font-extrabold text-[16px] tabular-nums transition-colors ${on ? 'bg-cyan/10 border-cyan text-ink' : 'glass !border-transparent text-ink'}`}>
                  {at(t)}
                  {on && <span className="w-7 h-7 rounded-full bg-mint text-bg grid place-items-center"><Check size={15} strokeWidth={3.2} /></span>}
                </button>
              );
            })}
            {/* Custom time: opens Bolo's own picker (no typing). A time that is not one of the presets shows here, ticked. */}
            {(() => {
              const own = !pickDef.times.includes(pickSlot.time);
              return (
                <button data-testid="rhythm-custom" onClick={() => { haptic(); setCustom(true); }}
                  className={`min-h-[52px] px-4 rounded-[18px] flex items-center justify-between gap-3 border-2 font-display font-extrabold text-[16px] transition-colors ${own ? 'bg-cyan/10 border-cyan text-ink' : 'glass !border-transparent text-ink'}`}>
                  <span className="flex items-center gap-2.5 tabular-nums"><Clock size={18} className="text-cyan" />{own ? at(pickSlot.time) : tr('rhythm.customTime')}</span>
                  {own ? <span className="w-7 h-7 rounded-full bg-mint text-bg grid place-items-center"><Check size={15} strokeWidth={3.2} /></span>
                    : <span className="text-[13px] text-muted font-sans font-semibold">{tr('rhythm.customHint')}</span>}
                </button>
              );
            })()}
          </div>
        )}
      </Sheet>
    </Screen>
  );
}

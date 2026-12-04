import { AnimatePresence, motion } from 'framer-motion';
import { Check, CreditCard, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniOrb } from '@/components/Orb';
import { Button, Screen, Sheet, goBack, item, spring, stagger } from '@/components/ui';
import { COMPANIONS, PLANS } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';

type PlanId = (typeof PLANS)[number]['id'];
// Only things that exist in the app today (checked in the code): every language and companion, scenarios, stories, and
// pronunciation tips. The tips are a guess from the words the speech-to-text heard, not a sound analysis, so never sell them as more.
const FEATURES = ['All languages and companions', 'Role-play scenarios', 'Stories and pronunciation tips'];
const LINES: Record<string, string> = { free: 'Voice practice with Bolo', pro: 'All languages · all companions · scenarios · stories · pronunciation tips', family: 'Same as Pro (shared seats are not built yet)' };
const TAG: Record<string, { text: string; cls: string }> = {
  pro: { text: 'Best', cls: 'text-amber' },
  };
const inr = (n: number) => '₹' + n.toLocaleString('en-IN');

export default function Membership() {
  const navigate = useNavigate();
  const current = useStore((s) => s.plan);
  const setStore = useStore((s) => s.set);
  const [yearly, setYearly] = useState(true);
  const [selected, setSelected] = useState<PlanId>(current === 'free' ? 'pro' : current);
  const [sheet, setSheet] = useState(false);
  const [activated, setActivated] = useState(false);
  const plan = PLANS.find((p) => p.id === selected) ?? PLANS[1];
  const isCurrent = selected === current;
  const faces = COMPANIONS.slice(0, 5);

  const start = () => {
    if (selected === 'free') { setStore({ plan: 'free' }); return; }
    setActivated(false); setSheet(true);
  };
  const activate = () => { setStore({ plan: selected }); setActivated(true); haptic([30, 40, 80]); };

  return (
    <Screen footer={
      <>
        <button disabled={isCurrent} onClick={() => { haptic(); start(); }}
          className={`w-full min-h-[58px] rounded-[18px] font-display font-extrabold text-[17px] ${selected === 'free' ? 'bg-surface2 text-ink' : 'btn-mango'} ${isCurrent ? 'opacity-40 cursor-not-allowed' : ''}`}>
          {isCurrent ? `You are on ${plan.name}` : selected === 'free' ? 'Switch to Free' : `Start ${plan.name}`}
        </button>
        <p className="text-[12px] text-muted text-center mt-2.5">Free preview. Nothing is charged.</p>
      </>
    }>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3.5 pt-1 pb-4">
        <motion.div variants={item} className="flex items-center justify-between">
          <motion.button whileTap={{ scale: 0.92 }} onClick={() => { haptic(); goBack(navigate); }} aria-label="Close" className="glass w-11 h-11 rounded-[14px] grid place-items-center"><X size={20} /></motion.button>
        </motion.div>

        <motion.div variants={item} className="flex items-center gap-3.5">
          <div className="flex shrink-0" aria-hidden>
            {faces.map((c, i) => (
              <span key={c.id} className={`rounded-full ring-[3px] ring-bg ${i ? '-ml-3' : ''}`}><MiniOrb image={c.image} size={40}>{c.name[0]}</MiniOrb></span>
            ))}
          </div>
          <span className="text-[13px] font-bold text-muted">All {COMPANIONS.length} companions in the Pro preview</span>
        </motion.div>

        <motion.h1 variants={item} className="font-display font-extrabold text-[30px] leading-[1.12] tracking-tight">Talk more. <span className="text-amber">Grow faster.</span></motion.h1>

        <motion.div variants={item} role="radiogroup" aria-label="Billing" className="flex gap-1 p-1 rounded-[16px] bg-surface2">
          {[{ v: false, label: 'Monthly' }, { v: true, label: 'Yearly' }].map((o) => (
            <button key={o.label} role="radio" aria-checked={yearly === o.v} onClick={() => { haptic(); setYearly(o.v); }}
              className={`flex-1 min-h-[44px] rounded-[12px] font-display font-extrabold text-[14px] transition-colors ${yearly === o.v ? 'bg-ink text-bg' : 'text-muted'}`}>{o.label}</button>
          ))}
        </motion.div>

        <motion.p variants={item} role="note" className="text-[13px] text-muted leading-snug rounded-[16px] bg-surface2 px-3.5 py-2.5">Payments are not live yet. Choosing a plan now only turns on a free preview on this phone.</motion.p>

        <div role="radiogroup" aria-label="Plans" className="flex flex-col gap-2.5">
          {PLANS.filter((p) => p.id !== 'family' || current === 'family').map((p) => {
            const on = p.id === selected;
            const price = yearly ? p.year : p.month;
            const tag = p.id === current ? { text: 'Current', cls: 'text-mint' } : TAG[p.id];
            return (
              <motion.div key={p.id} variants={item}>
                <motion.button role="radio" aria-checked={on} onClick={() => { haptic(); setSelected(p.id); }} whileTap={{ scale: 0.98 }} transition={spring}
                  className={`w-full text-left rounded-[22px] p-4 border-2 flex items-center gap-3 ${on ? 'border-amber bg-amber/10' : 'glass !border-2'}`}>
                  <span className={`w-6 h-6 rounded-full grid place-items-center shrink-0 border-[2.5px] ${on ? 'border-amber' : 'border-ink/20'}`}>{on && <span className="w-3 h-3 rounded-full bg-amber" />}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-display font-extrabold text-[17px]">{p.name}{tag && <span className={`ml-1.5 text-[11px] font-extrabold uppercase tracking-wide ${tag.cls}`}>{tag.text}</span>}</span>
                    <span className="block text-[13px] text-muted leading-snug">{LINES[p.id] ?? p.line}</span>
                  </span>
                  <span className="text-right shrink-0 overflow-hidden">
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.span key={price} initial={{ y: 14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -14, opacity: 0 }} transition={{ duration: 0.25 }} className="block font-display font-extrabold text-[20px] leading-none tabular-nums">{inr(price)}</motion.span>
                    </AnimatePresence>
                    <span className="block text-[11px] text-muted mt-1">{price === 0 ? 'forever' : yearly ? `per year · ${inr(Math.round(p.year / 12))}/mo` : 'per month'}</span>
                  </span>
                </motion.button>
              </motion.div>
            );
          })}
        </div>

        <motion.div variants={item} className="glass rounded-[22px] px-4 py-3.5 flex flex-col gap-2.5">
          {FEATURES.map((f) => (
            <div key={f} className="flex items-center gap-3 text-[14px] font-bold">
              <span className="w-6 h-6 rounded-full grid place-items-center bg-mint text-white shrink-0"><Check size={14} strokeWidth={3} aria-hidden /></span>{f}
            </div>
          ))}
        </motion.div>
      </motion.div>

      <Sheet open={sheet} onClose={() => setSheet(false)} title={activated ? 'All set' : 'Payments'}>
        <AnimatePresence mode="wait" initial={false}>
          {activated ? (
            <motion.div key="ok" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center text-center gap-3 py-4">
              <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 18, delay: 0.1 }} className="w-16 h-16 rounded-full grid place-items-center bg-mint/15 text-mint"><Check size={32} strokeWidth={2.5} /></motion.div>
              <h2 className="font-display font-extrabold text-2xl">{plan.name} demo is active</h2>
              <p className="text-muted max-w-[280px]">Everything is unlocked on this device. No money was charged.</p>
              <Button className="mt-2" onClick={() => { setSheet(false); goBack(navigate); }}>Continue</Button>
            </motion.div>
          ) : (
            <motion.div key="ask" exit={{ opacity: 0 }} className="flex flex-col gap-4 pb-1">
              <div className="flex items-start gap-3">
                <span className="w-11 h-11 rounded-full grid place-items-center bg-amber/15 text-amber shrink-0"><CreditCard size={20} /></span>
                <div>
                  <h2 className="font-display font-bold text-xl leading-tight">Payments are not connected in this build</h2>
                  <p className="text-muted text-[14px] mt-1">Nothing will be charged. You can switch on demo access to try {plan.name} ({yearly ? `${inr(plan.year)} a year` : `${inr(plan.month)} a month`}).</p>
                </div>
              </div>
              <div className="flex gap-3">
                <Button variant="ghost" className="flex-1 !px-3" onClick={() => setSheet(false)}>Not now</Button>
                <Button className="flex-1 !px-3" onClick={activate} aria-label="Try Pro preview">Try Pro preview</Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </Sheet>
    </Screen>
  );
}

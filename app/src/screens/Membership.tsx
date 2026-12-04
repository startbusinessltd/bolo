import { AnimatePresence, motion } from 'framer-motion';
import { Check, CreditCard, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniOrb } from '@/components/Orb';
import { Button, Screen, Sheet, goBack, item, spring, stagger } from '@/components/ui';
import { COMPANIONS, PLANS } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { useT, type Key } from '@/lib/i18n';

type PlanId = (typeof PLANS)[number]['id'];
// Only things that exist in the app today (checked in the code): every language and companion, scenarios, stories, and
// pronunciation tips. The tips are a guess from the words the speech-to-text heard, not a sound analysis, so never sell them as more.
const FEATURES = ['membership.f.all', 'membership.f.roleplay', 'membership.f.stories'] as const;
const LINES: Record<string, Key> = { free: 'membership.line.free', pro: 'membership.line.pro', family: 'membership.line.family' };
const TAG: Record<string, { text: Key; cls: string }> = {
  pro: { text: 'membership.best', cls: 'text-amber' },
  };
const inr = (n: number) => '₹' + n.toLocaleString('en-IN');

export default function Membership() {
  const t = useT();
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
          {isCurrent ? t('membership.onPlan', { plan: plan.name }) : selected === 'free' ? t('membership.switchFree') : t('membership.startPlan', { plan: plan.name })}
        </button>
        <p className="text-[12px] text-muted text-center mt-2.5">{t('membership.footNote')}</p>
      </>
    }>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3.5 pt-1 pb-4">
        <motion.div variants={item} className="flex items-center justify-between">
          <motion.button whileTap={{ scale: 0.92 }} onClick={() => { haptic(); goBack(navigate); }} aria-label={t('membership.close')} className="glass w-11 h-11 rounded-[14px] grid place-items-center"><X size={20} /></motion.button>
        </motion.div>

        <motion.div variants={item} className="flex items-center gap-3.5">
          <div className="flex shrink-0" aria-hidden>
            {faces.map((c, i) => (
              <span key={c.id} className={`rounded-full ring-[3px] ring-bg ${i ? '-ml-3' : ''}`}><MiniOrb image={c.image} size={40}>{c.name[0]}</MiniOrb></span>
            ))}
          </div>
          <span className="text-[13px] font-bold text-muted">{t('membership.companions', { n: COMPANIONS.length })}</span>
        </motion.div>

        <motion.h1 variants={item} className="font-display font-extrabold text-[30px] leading-[1.12] tracking-tight">{t('membership.title1')} <span className="text-amber">{t('membership.title2')}</span></motion.h1>

        <motion.div variants={item} role="radiogroup" aria-label={t('membership.billing')} className="flex gap-1 p-1 rounded-[16px] bg-surface2">
          {[{ v: false, label: t('membership.monthly') }, { v: true, label: t('membership.yearly') }].map((o) => (
            <button key={o.label} role="radio" aria-checked={yearly === o.v} onClick={() => { haptic(); setYearly(o.v); }}
              className={`flex-1 min-h-[44px] rounded-[12px] font-display font-extrabold text-[14px] transition-colors ${yearly === o.v ? 'bg-ink text-bg' : 'text-muted'}`}>{o.label}</button>
          ))}
        </motion.div>

        <motion.p variants={item} role="note" className="text-[13px] text-muted leading-snug rounded-[16px] bg-surface2 px-3.5 py-2.5">{t('membership.notLive')}</motion.p>

        <div role="radiogroup" aria-label={t('membership.plans')} className="flex flex-col gap-2.5">
          {PLANS.filter((p) => p.id !== 'family' || current === 'family').map((p) => {
            const on = p.id === selected;
            const price = yearly ? p.year : p.month;
            const tag = p.id === current ? { text: 'membership.current' as Key, cls: 'text-mint' } : TAG[p.id];
            return (
              <motion.div key={p.id} variants={item}>
                <motion.button role="radio" aria-checked={on} onClick={() => { haptic(); setSelected(p.id); }} whileTap={{ scale: 0.98 }} transition={spring}
                  className={`w-full text-left rounded-[22px] p-4 border-2 flex items-center gap-3 ${on ? 'border-amber bg-amber/10' : 'glass !border-2'}`}>
                  <span className={`w-6 h-6 rounded-full grid place-items-center shrink-0 border-[2.5px] ${on ? 'border-amber' : 'border-ink/20'}`}>{on && <span className="w-3 h-3 rounded-full bg-amber" />}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-display font-extrabold text-[17px]">{p.name}{tag && <span className={`ml-1.5 text-[11px] font-extrabold uppercase tracking-wide ${tag.cls}`}>{t(tag.text)}</span>}</span>
                    <span className="block text-[13px] text-muted leading-snug">{LINES[p.id] ? t(LINES[p.id]) : p.line}</span>
                  </span>
                  <span className="text-right shrink-0 overflow-hidden">
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.span key={price} initial={{ y: 14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -14, opacity: 0 }} transition={{ duration: 0.25 }} className="block font-display font-extrabold text-[20px] leading-none tabular-nums">{inr(price)}</motion.span>
                    </AnimatePresence>
                    <span className="block text-[11px] text-muted mt-1">{price === 0 ? t('membership.forever') : yearly ? t('membership.perYear', { mo: inr(Math.round(p.year / 12)) }) : t('membership.perMonth')}</span>
                  </span>
                </motion.button>
              </motion.div>
            );
          })}
        </div>

        <motion.div variants={item} className="glass rounded-[22px] px-4 py-3.5 flex flex-col gap-2.5">
          {FEATURES.map((f) => (
            <div key={f} className="flex items-center gap-3 text-[14px] font-bold">
              <span className="w-6 h-6 rounded-full grid place-items-center bg-mint text-white shrink-0"><Check size={14} strokeWidth={3} aria-hidden /></span>{t(f)}
            </div>
          ))}
        </motion.div>
      </motion.div>

      <Sheet open={sheet} onClose={() => setSheet(false)} title={activated ? t('membership.allSet') : t('membership.payments')}>
        <AnimatePresence mode="wait" initial={false}>
          {activated ? (
            <motion.div key="ok" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center text-center gap-3 py-4">
              <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 18, delay: 0.1 }} className="w-16 h-16 rounded-full grid place-items-center bg-mint/15 text-mint"><Check size={32} strokeWidth={2.5} /></motion.div>
              <h2 className="font-display font-extrabold text-2xl">{t('membership.demoActive', { plan: plan.name })}</h2>
              <p className="text-muted max-w-[280px]">{t('membership.unlocked')}</p>
              <Button className="mt-2" onClick={() => { setSheet(false); goBack(navigate); }}>{t('membership.continue')}</Button>
            </motion.div>
          ) : (
            <motion.div key="ask" exit={{ opacity: 0 }} className="flex flex-col gap-4 pb-1">
              <div className="flex items-start gap-3">
                <span className="w-11 h-11 rounded-full grid place-items-center bg-amber/15 text-amber shrink-0"><CreditCard size={20} /></span>
                <div>
                  <h2 className="font-display font-bold text-xl leading-tight">{t('membership.notConnected')}</h2>
                  <p className="text-muted text-[14px] mt-1">{t('membership.demoBody', { plan: plan.name, price: yearly ? t('membership.aYear', { p: inr(plan.year) }) : t('membership.aMonth', { p: inr(plan.month) }) })}</p>
                </div>
              </div>
              <div className="flex gap-3">
                <Button variant="ghost" className="flex-1 !px-3" onClick={() => setSheet(false)}>{t('membership.notNow')}</Button>
                <Button className="flex-1 !px-3" onClick={activate} aria-label={t('membership.tryPro')}>{t('membership.tryPro')}</Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </Sheet>
    </Screen>
  );
}

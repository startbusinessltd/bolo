import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, Check, CreditCard, Globe, GraduationCap, ScanLine, Users } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Button, Card, IconBadge, PhotoCard, Pill, Screen, Sheet, Title, Toggle, item, spring, stagger } from '@/components/ui';
import { HERO, PLANS } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';

type PlanId = (typeof PLANS)[number]['id'];
const FEATURES = [
  { Icon: Globe, label: 'All languages' }, { Icon: Users, label: 'All companions' }, { Icon: BookOpen, label: 'Stories' },
  { Icon: ScanLine, label: 'Heatmaps' }, { Icon: GraduationCap, label: 'Exam practice' },
];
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

  const start = () => {
    if (selected === 'free') { setStore({ plan: 'free' }); return; }
    setActivated(false); setSheet(true);
  };
  const activate = () => { setStore({ plan: selected }); setActivated(true); haptic([30, 40, 80]); };

  return (
    <Screen back footer={
      <>
        <Button disabled={isCurrent} onClick={start}>{isCurrent ? `You are on ${plan.name}` : selected === 'free' ? 'Switch to Free' : `Start ${plan.name}`}</Button>
        <p className="text-[12px] text-muted text-center mt-2">Cancel anytime. No hidden charges.</p>
      </>
    }>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 pb-4">
        <motion.div variants={item}>
          <PhotoCard image={HERO.membership} side="cover" minH={200}>
            <Title lead="Speak more, unlock everything">Choose your <em>plan</em></Title>
          </PhotoCard>
        </motion.div>

        <motion.div variants={item}>
          <Card className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <div className="font-display font-bold text-[16px]">Yearly · save 40%</div>
              <div className="text-[13px] text-muted">{yearly ? 'Billed once a year' : 'Billed every month'}</div>
            </div>
            <Toggle on={yearly} onChange={setYearly} label="Yearly billing, save 40%" />
          </Card>
        </motion.div>

        <div role="radiogroup" aria-label="Plans" className="flex flex-col gap-3">
          {PLANS.map((p) => {
            const on = p.id === selected;
            const rec = 'recommended' in p && p.recommended;
            const price = yearly ? p.year : p.month;
            return (
              <motion.div key={p.id} variants={item}>
                <motion.button role="radio" aria-checked={on} onClick={() => { haptic(); setSelected(p.id); }} whileTap={{ scale: 0.98 }} transition={spring}
                  className={`w-full text-left glass rounded-xl3 p-4 transition-colors ${rec || on ? '!border-cyan/60' : ''} ${on ? '!bg-cyan/10' : ''}`}>
                  <div className="flex items-center gap-3">
                    <span className={`w-6 h-6 rounded-full grid place-items-center shrink-0 border-2 ${on ? 'bg-cyan border-cyan text-white' : 'border-ink/25'}`}>{on && <Check size={14} strokeWidth={3} />}</span>
                    <div className="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
                      <span className="font-display font-bold text-[18px]">{p.name}</span>
                      {rec && <Pill tone="solid">Recommended</Pill>}
                      {p.id === current && <Pill tone="mint" icon={<Check size={13} aria-hidden />}>Current</Pill>}
                    </div>
                    <div className="text-right shrink-0 overflow-hidden">
                      <AnimatePresence mode="popLayout" initial={false}>
                        <motion.div key={price} initial={{ y: 14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -14, opacity: 0 }} transition={{ duration: 0.25 }} className="font-display font-extrabold text-[28px] leading-none tabular-nums">{price === 0 ? 'Free' : inr(price)}</motion.div>
                      </AnimatePresence>
                      {price > 0 && <div className="text-[12px] text-muted mt-1">{yearly ? 'per year' : 'per month'}</div>}
                    </div>
                  </div>
                  <p className="text-[13px] text-muted mt-3 leading-snug">{p.line}{price > 0 && yearly ? ` · ${inr(Math.round(p.year / 12))}/mo` : ''}</p>
                </motion.button>
              </motion.div>
            );
          })}
        </div>

        <motion.div variants={item} className="font-display font-bold text-[16px] mt-2">What you unlock</motion.div>
        <motion.div variants={item} className="grid grid-cols-3 gap-3">
          {FEATURES.map(({ Icon, label }) => (
            <div key={label} className="glass rounded-xl2 px-2 py-4 flex flex-col items-center gap-2.5 text-center">
              <IconBadge tone="soft" size={44}><Icon size={20} /></IconBadge>
              <div className="text-[13px] font-semibold leading-tight">{label}</div>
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
              <Button className="mt-2" onClick={() => { setSheet(false); navigate(-1); }}>Continue</Button>
            </motion.div>
          ) : (
            <motion.div key="ask" exit={{ opacity: 0 }} className="flex flex-col gap-4 pb-1">
              <div className="flex items-start gap-3">
                <IconBadge tone="soft" size={44}><CreditCard size={20} /></IconBadge>
                <div>
                  <h2 className="font-display font-bold text-xl leading-tight">Payments are not connected in this build</h2>
                  <p className="text-muted text-[14px] mt-1">Nothing will be charged. You can switch on demo access to try {plan.name} ({yearly ? `${inr(plan.year)} a year` : `${inr(plan.month)} a month`}).</p>
                </div>
              </div>
              <div className="flex gap-3">
                <Button variant="ghost" className="flex-1 !px-3" onClick={() => setSheet(false)}>Not now</Button>
                <Button className="flex-1 !px-3" onClick={activate}>Activate demo</Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </Sheet>
    </Screen>
  );
}

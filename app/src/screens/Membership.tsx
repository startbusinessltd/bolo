// Part 1 "Paisa": the plan screen. The plan, its daily limits and the prices come from the server (GET /api/billing);
// buying runs through Google Play in the Android app and is checked by the server before anything unlocks (lib/billing).
// Nothing on this screen can switch a plan on by itself: no demo, no "try" button.
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Crown, ExternalLink, RotateCcw, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniOrb } from '@/components/Orb';
import { Button, Screen, Sheet, goBack, item, spring, stagger } from '@/components/ui';
import { COMPANIONS, PLANS } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { useT, type Key } from '@/lib/i18n';
import { useTd } from '@/lib/dataText';
import { billingInfo, buy, canBuy, loadBilling, manageUrl, offerFor, onBillingChange, restore, type BuyResult } from '@/lib/billing';
import type { Billing } from '@/lib/api';

type Shown = 'free' | 'pro';
const FEATURES = ['membership.f.all', 'membership.f.roleplay', 'membership.f.stories'] as const;
const inr = (n: number) => '₹' + n.toLocaleString('en-IN');
const planName = (id: string) => PLANS.find((p) => p.id === id)?.name ?? 'Free';

export default function Membership() {
  const t = useT();
  const td = useTd();
  const nameOf = (id: string) => td(planName(id));
  const navigate = useNavigate();
  const current = useStore((s) => s.plan);
  const [b, setB] = useState<Billing | null>(billingInfo());
  const [state, setState] = useState<'loading' | 'ready' | 'error'>(billingInfo() ? 'ready' : 'loading');
  const [, bump] = useState(0);
  const [yearly, setYearly] = useState(true);
  const [selected, setSelected] = useState<Shown>('pro');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BuyResult | null>(null);

  const load = () => { setState((s) => (s === 'ready' ? s : 'loading')); loadBilling().then((x) => { if (x) { setB(x); setState('ready'); } else setState('error'); }); };
  useEffect(() => { load(); return onBillingChange(() => { setB(billingInfo()); bump((n) => n + 1); }); }, []);

  const faces = COMPANIONS.slice(0, 5);
  const close = <motion.button whileTap={{ scale: 0.92 }} onClick={() => { haptic(); goBack(navigate); }} aria-label={t('membership.close')} className="glass w-11 h-11 rounded-[14px] grid place-items-center"><X size={20} /></motion.button>;

  if (state !== 'ready' || !b) {
    return (
      <Screen>
        <div className="flex flex-col gap-4 pt-1">
          <div>{close}</div>
          <p className="text-muted text-[15px]" role="status">{state === 'error' ? t('membership.loadFail') : t('membership.loading')}</p>
          {state === 'error' && <Button onClick={load}>{t('membership.retry')}</Button>}
        </div>
      </Screen>
    );
  }

  if (!b.plansOn) {
    return (
      <Screen>
        <div className="flex flex-col gap-4 pt-1">
          <div>{close}</div>
          <div className="w-14 h-14 rounded-full grid place-items-center bg-mint/15 text-mint"><Check size={28} strokeWidth={2.5} aria-hidden /></div>
          <h1 className="font-display font-extrabold text-[28px] leading-tight">{t('membership.allOpen')}</h1>
          <p className="text-muted text-[15px]">{t('membership.allOpenBody')}</p>
          <Button onClick={() => goBack(navigate)}>{t('membership.continue')}</Button>
        </div>
      </Screen>
    );
  }

  const period = yearly ? 'year' : 'month';
  const offer = offerFor('pro', period);
  const priceOf = (id: Shown) => (id === 'free' ? inr(0) : offer?.price || inr(yearly ? b.prices.pro.year : b.prices.pro.month));
  const paidPlan = current !== 'free';
  const date = (ms: number) => new Date(ms).toLocaleDateString(t.lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const status = paidPlan && b.until ? (b.source === 'play' && b.autoRenew ? t('membership.renews', { date: date(b.until) }) : t('membership.ends', { date: date(b.until) })) : '';
  const lines: Record<Shown, string> = { free: t('membership.freeLimit', { n: b.freeLimits.chat }), pro: t('membership.proLimit', { n: b.proLimits.chat }) };

  const onBuy = async () => {
    haptic(); setBusy(true);
    const r = await buy('pro', period);
    setBusy(false);
    if (r !== 'cancelled') { setResult(r); if (r === 'ok') haptic([30, 40, 80]); }
  };
  const openPlay = () => { window.open(manageUrl, '_blank'); };

  // footer: what the selected card can do right now
  let footer: ReactNode;
  if (selected === 'free') {
    footer = paidPlan
      ? <p className="text-[13px] text-muted text-center leading-snug">{b.source === 'play' ? t('membership.cancelHint') : t('membership.adminPlan')}</p>
      : <button disabled className="w-full min-h-[58px] rounded-[18px] font-display font-extrabold text-[17px] bg-surface2 text-ink opacity-40">{t('membership.onPlan', { plan: nameOf('free') })}</button>;
  } else if (paidPlan) {
    footer = <button disabled className="w-full min-h-[58px] rounded-[18px] font-display font-extrabold text-[17px] btn-mango opacity-60">{t('membership.onPlan', { plan: nameOf(current) })}</button>;
  } else {
    footer = (
      <>
        <button disabled={busy || !canBuy()} onClick={onBuy} data-testid="buy-pro"
          className={`w-full min-h-[58px] rounded-[18px] font-display font-extrabold text-[17px] btn-mango ${busy || !canBuy() ? 'opacity-40 cursor-not-allowed' : ''}`}>
          {t('membership.buy', { plan: nameOf('pro') })}
        </button>
        {!canBuy() && <p className="text-[12px] text-muted text-center mt-2">{b.playReady ? t('membership.onlyApp') : t('membership.soon')}</p>}
      </>
    );
  }

  return (
    <Screen footer={<>{footer}<p className="text-[12px] text-muted text-center mt-2.5">{t('membership.footNote')}</p></>}>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3.5 pt-1 pb-4">
        <motion.div variants={item} className="flex items-center justify-between">{close}</motion.div>

        <motion.div variants={item} className="flex items-center gap-3.5">
          <div className="flex shrink-0" aria-hidden>
            {faces.map((c, i) => (
              <span key={c.id} className={`rounded-full ring-[3px] ring-bg ${i ? '-ml-3' : ''}`}><MiniOrb image={c.image} size={40}>{c.name[0]}</MiniOrb></span>
            ))}
          </div>
          <span className="text-[13px] font-bold text-muted">{t('membership.companions', { n: COMPANIONS.length })}</span>
        </motion.div>

        <motion.h1 variants={item} className="font-display font-extrabold text-[30px] leading-[1.12] tracking-tight">{t('membership.title1')} <span className="text-amber">{t('membership.title2')}</span></motion.h1>

        {paidPlan && (
          <motion.div variants={item} className="rounded-[18px] bg-amber/10 px-4 py-3 flex items-center gap-3" data-testid="plan-status">
            <Crown size={20} className="text-amber shrink-0" aria-hidden />
            <div className="flex-1 min-w-0">
              <div className="font-display font-extrabold text-[16px]">{t('membership.onPlan', { plan: nameOf(current) })}</div>
              {status && <div className="text-[13px] text-muted">{status}</div>}
            </div>
            {b.source === 'play' && <button onClick={openPlay} className="text-[13px] font-bold text-amber inline-flex items-center gap-1 shrink-0">{t('membership.manage')}<ExternalLink size={13} aria-hidden /></button>}
          </motion.div>
        )}

        <motion.div variants={item} role="radiogroup" aria-label={t('membership.billing')} className="flex gap-1 p-1 rounded-[16px] bg-surface2">
          {[{ v: false, label: t('membership.monthly') }, { v: true, label: t('membership.yearly') }].map((o) => (
            <button key={o.label} role="radio" aria-checked={yearly === o.v} onClick={() => { haptic(); setYearly(o.v); }}
              className={`flex-1 min-h-[44px] rounded-[12px] font-display font-extrabold text-[14px] transition-colors ${yearly === o.v ? 'bg-ink text-bg' : 'text-muted'}`}>{o.label}</button>
          ))}
        </motion.div>

        <div role="radiogroup" aria-label={t('membership.plans')} className="flex flex-col gap-2.5">
          {(['free', 'pro'] as const).map((id) => {
            const on = id === selected;
            const tag: { text: Key; cls: string } | null = id === current || (id === 'pro' && current === 'family') ? { text: 'membership.current', cls: 'text-mint' } : id === 'pro' ? { text: 'membership.best', cls: 'text-amber' } : null;
            const price = priceOf(id);
            return (
              <motion.div key={id} variants={item}>
                <motion.button role="radio" aria-checked={on} onClick={() => { haptic(); setSelected(id); }} whileTap={{ scale: 0.98 }} transition={spring}
                  className={`w-full text-left rounded-[22px] p-4 border-2 flex items-center gap-3 ${on ? 'border-amber bg-amber/10' : 'glass !border-2'}`}>
                  <span className={`w-6 h-6 rounded-full grid place-items-center shrink-0 border-[2.5px] ${on ? 'border-amber' : 'border-ink/20'}`}>{on && <span className="w-3 h-3 rounded-full bg-amber" />}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-display font-extrabold text-[17px]">{nameOf(id)}{tag && <span className={`ml-1.5 text-[11px] font-extrabold uppercase tracking-wide ${tag.cls}`}>{t(tag.text)}</span>}</span>
                    <span className="block text-[13px] text-muted leading-snug">{lines[id]}</span>
                  </span>
                  <span className="text-right shrink-0 overflow-hidden">
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.span key={price} initial={{ y: 14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -14, opacity: 0 }} transition={{ duration: 0.25 }} className="block font-display font-extrabold text-[20px] leading-none tabular-nums">{price}</motion.span>
                    </AnimatePresence>
                    <span className="block text-[11px] text-muted mt-1">{id === 'free' ? t('membership.forever') : yearly ? t('membership.perYear', { mo: inr(Math.round(b.prices.pro.year / 12)) }) : t('membership.perMonth')}</span>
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

        {b.playReady && (
          <motion.button variants={item} onClick={() => { haptic(); setBusy(true); restore().finally(() => setBusy(false)); }} disabled={busy}
            className="self-center text-[14px] font-bold text-muted inline-flex items-center gap-1.5 min-h-[44px] px-3">
            <RotateCcw size={15} aria-hidden />{t('membership.restore')}
          </motion.button>
        )}
      </motion.div>

      <Sheet open={result !== null} onClose={() => setResult(null)} title={result === 'ok' ? t('membership.success', { plan: nameOf('pro') }) : t('membership.problem')}>
        {result === 'ok' ? (
          <div className="flex flex-col items-center text-center gap-3 py-4">
            <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 18, delay: 0.1 }} className="w-16 h-16 rounded-full grid place-items-center bg-mint/15 text-mint"><Check size={32} strokeWidth={2.5} /></motion.div>
            <p className="text-muted max-w-[280px]">{t('membership.successBody')}</p>
            <Button className="mt-2" onClick={() => { setResult(null); goBack(navigate); }}>{t('membership.continue')}</Button>
          </div>
        ) : result ? (
          <div className="flex flex-col gap-4 pb-1">
            <p className="text-muted text-[15px]">{t(`membership.fail.${result}` as Key)}</p>
            <Button onClick={() => setResult(null)}>{t('membership.continue')}</Button>
          </div>
        ) : null}
      </Sheet>
    </Screen>
  );
}

import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Check, ChevronLeft, PhoneCall } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Img, Screen } from '@/components/ui';
import { HERO } from '@/lib/data';
import { BrandLine } from '@/components/BrandLine';
import { haptic, useStore } from '@/lib/store';
import { APP_LANGS, setAppLang, useT, type Key } from '@/lib/i18n';

/** The greeting on the first card's small tile, in the app language. */
function HiWord() { return <>{useT()('talk.welcome.hi')}</>; }

type Slide = { k: 's1' | 's2' | 's3'; image: string; pos: string; tile: string; icon: ReactNode };
const CARDS: Slide[] = [
  { k: 's1', image: HERO.welcome1, pos: '50% 50%', tile: 'bg-amber text-bg', icon: <span className="font-display font-extrabold text-[14px]"><HiWord /></span> },
  { k: 's2', image: HERO.welcome2, pos: '50% 30%', tile: 'bg-mint text-bg', icon: <Check size={17} strokeWidth={3} /> },
  { k: 's3', image: HERO.welcome3, pos: '50% 50%', tile: 'grad-btn', icon: <PhoneCall size={16} strokeWidth={2.4} /> },
];
const slide = {
  enter: (d: number) => ({ opacity: 0, x: d * 60 }),
  center: { opacity: 1, x: 0 },
  exit: (d: number) => ({ opacity: 0, x: d * -60 }),
};

export default function Welcome() {
  const navigate = useNavigate();
  const t = useT();
  const [[index, dir], setPage] = useState<[number, number]>([0, 1]);
  const [touched, setTouched] = useState(false);
  const card = CARDS[index];
  const s = (f: 't1' | 't2' | 'line' | 'chip' | 'alt') => t(`welcome.${card.k}.${f}` as Key);
  const last = index === CARDS.length - 1;

  const go = (d: number, wrap = false) => setPage(([i]) => {
    const n = wrap ? (i + d + CARDS.length) % CARDS.length : Math.max(0, Math.min(CARDS.length - 1, i + d));
    return [n, d];
  });
  const jump = (n: number) => { setTouched(true); setPage(([i]) => [n, n >= i ? 1 : -1]); };
  useEffect(() => {
    if (touched) return;
    const id = window.setInterval(() => go(1, true), 4000);
    return () => clearInterval(id);
  }, [touched]);
  // Sign-in comes first; a signed-in user skips it.
  const begin = () => { const st = useStore.getState(); navigate(!st.token ? '/login' : st.onboarded ? '/home' : st.onboardAt || '/language'); };

  return (
    <Screen scroll={false}
      footer={
        <div className="flex flex-col gap-2">
          {last
            ? <Button icon={<ArrowRight size={20} />} onClick={begin}>{t('welcome.begin')}</Button>
            : <Button icon={<ArrowRight size={20} />} onClick={() => { setTouched(true); go(1); }}>{t('welcome.next')}</Button>}
          <button onClick={() => { haptic(); begin(); }} className="min-h-[44px] text-[15px] font-display font-bold text-cyan">{t('welcome.haveAccount')}</button>
          <BrandLine />
        </div>
      }>
      <div className="h-full flex flex-col" onPointerDown={() => setTouched(true)}>
        {/* Brand row */}
        <div className="shrink-0 flex items-center justify-between gap-2 min-h-[44px]">
          <div className="flex items-center gap-1">
            {index > 0 && (
              <button aria-label={t('welcome.back')} onClick={() => { haptic(); setTouched(true); go(-1); }} className="w-11 h-11 -ml-2 grid place-items-center rounded-2xl text-ink">
                <ChevronLeft size={22} />
              </button>
            )}
            <div className="font-display font-extrabold text-[26px] tracking-[-0.04em] text-ink leading-none">bolo<span className="text-amber">.</span></div>
          </div>
          <div className="flex items-center gap-1 min-w-0">
            {/* App language: one tap, switches every screen at once (it is the explain language, see lib/i18n.ts). */}
            <div role="group" aria-label={t('app.language')} className="flex shrink-0 rounded-full bg-surface2 border border-ink/10">
              {APP_LANGS.map((l) => {
                const on = t.lang === l.code;
                return (
                  <button key={l.code} lang={l.code} aria-pressed={on} onClick={() => { haptic(); setAppLang(l.code); }}
                    className={`min-h-[44px] px-2.5 rounded-full text-[13px] font-bold whitespace-nowrap transition-colors ${on ? 'bg-ink text-bg' : 'text-muted'}`}>
                    {l.native}
                  </button>
                );
              })}
            </div>
            <button onClick={() => { haptic(); begin(); }} className="min-h-[44px] px-2 -mr-2 text-[15px] font-semibold text-muted whitespace-nowrap">{t('welcome.skip')}</button>
          </div>
        </div>

        <div className="flex-1 min-h-0 flex flex-col justify-center gap-6 py-3">
          <AnimatePresence mode="wait" custom={dir} initial={false}>
            <motion.div key={index} custom={dir} variants={slide} initial="enter" animate="center" exit="exit" transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={0.5}
              onDragEnd={(_, i) => { const s = i.offset.x + i.velocity.x * 0.25; if (s < -70) { haptic(); go(1); } else if (s > 70) { haptic(); go(-1); } }}
              className="flex-1 min-h-0 max-h-[506px] flex flex-col gap-6 cursor-grab active:cursor-grabbing touch-pan-y select-none" aria-roledescription="slide" aria-label={t('welcome.slideOf', { n: index + 1, total: CARDS.length })}>
              {/* Photo card */}
              <div className="relative flex-1 min-h-[200px] max-h-[392px] rounded-[32px] overflow-hidden bg-surface2 shadow-[var(--card-shadow)]">
                <Img src={card.image} alt={s('alt')} className="absolute inset-0 w-full h-full object-cover pointer-events-none" />
                <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgb(8 14 32 / 0) 50%, rgb(8 14 32 / 0.6) 100%)' }} />
                <div className="absolute left-4 right-4 bottom-4 flex items-center gap-2.5 px-3 py-2.5 rounded-2xl bg-surface/95 text-ink shadow-[var(--card-shadow)]">
                  <span className={`shrink-0 w-8 h-8 rounded-[10px] grid place-items-center ${card.tile}`} aria-hidden>{card.icon}</span>
                  <span className="text-[14px] font-bold truncate">{s('chip')}</span>
                </div>
              </div>
              <div className="shrink-0 text-center">
                <h1 className="font-display font-extrabold text-[30px] leading-[1.15] tracking-[-0.035em] text-ink [html[lang=hi]_&]:leading-[1.35] [html[lang=hi]_&]:tracking-normal">{s('t1')}<br /><span className="text-amber">{s('t2')}</span></h1>
                <p className="text-[16px] leading-relaxed text-muted mt-2.5 max-w-[320px] mx-auto [html[lang=hi]_&]:leading-[1.6]">{s('line')}</p>
              </div>
            </motion.div>
          </AnimatePresence>

          <div className="shrink-0 flex justify-center" role="tablist" aria-label={t('welcome.slides')}>
            {CARDS.map((_, k) => (
              <button key={k} role="tab" aria-selected={k === index} aria-label={t('welcome.slide', { n: k + 1 })} onClick={() => { haptic(); jump(k); }} className="h-11 px-1 grid place-items-center">
                <motion.span layout className={`block h-2 rounded-full ${k === index ? 'w-7 bg-amber' : 'w-2 bg-ink/15'}`} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </Screen>
  );
}

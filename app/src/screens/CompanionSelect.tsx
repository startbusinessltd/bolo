import { animate, motion, useMotionValue } from 'framer-motion';
import { Crown, Play, Square, Star } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniOrb } from '@/components/Orb';
import { Aurora, Button, Img, Screen, item, spring, stagger } from '@/components/ui';
import { COMPANIONS, type Companion } from '@/lib/data';
import { PLAY_BUILD } from '@/lib/config';
import { useT, type Key } from '@/lib/i18n';
import { en } from '@/locales';
import { haptic, useStore } from '@/lib/store';
import { speak, stopSpeaking } from '@/lib/voice';
import { StepBar } from './parts/OnboardParts';

const GAP = 12;
/** Phrase-book key for a companion's role or tag; null when there is none. English always shows the lib/data text itself. */
const roleKey = (id: string) => { const k = `companion.role.${id}`; return k in en ? (k as Key) : null; };
const tagKey = (tag: string) => { const k = `companion.tag.${tag.toLowerCase().replace(/[^a-z]+/g, '')}`; return k in en ? (k as Key) : null; };

export default function CompanionSelect() {
  const navigate = useNavigate();
  const t = useT();
  const role = (c: Companion) => { const k = t.lang === 'en' ? null : roleKey(c.id); return k ? t(k) : c.role; };
  const tagText = (tag: string) => { const k = t.lang === 'en' ? null : tagKey(tag); return k ? t(k) : tag; };
  const set = useStore((s) => s.set);
  const goals = useStore((s) => s.goals);
  const [index, setIndex] = useState(() => Math.max(0, COMPANIONS.findIndex((c) => c.id === useStore.getState().companionId)));
  const [playing, setPlaying] = useState<string | null>(null);
  const [width, setWidth] = useState(372);
  const wrap = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const current = COMPANIONS[index];
  const cardW = Math.max(240, width - 64);
  const step = cardW + GAP;

  useLayoutEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el); setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { const a = animate(x, -index * step, spring); return () => a.stop(); }, [index, step, x]);
  useEffect(() => () => stopSpeaking(), []);
  // The row of small portraits scrolls inside itself; the chosen one is kept in view.
  useEffect(() => {
    const row = strip.current; const el = row?.children[index] as HTMLElement | undefined;
    if (row && el) row.scrollTo({ left: el.offsetLeft - (row.clientWidth - el.clientWidth) / 2, behavior: 'smooth' });
  }, [index, width]);

  const goTo = (i: number) => {
    const n = Math.max(0, Math.min(COMPANIONS.length - 1, i));
    if (n !== index) { stopSpeaking(); setPlaying(null); setIndex(n); } else animate(x, -n * step, spring);
  };
  const hear = async (c: Companion) => {
    if (playing === c.id) { stopSpeaking(); setPlaying(null); return; }
    setPlaying(c.id);
    await speak(c.intro, { lang: 'en', voice: c.voice });
    setPlaying((p) => (p === c.id ? null : p));
  };

  return (
    <Screen back pad={false} footer={<Button onClick={() => { stopSpeaking(); set({ companionId: current.id }); if (useStore.getState().onboarded) navigate('/home', { replace: true }); else navigate('/rhythm'); }}>{t('companion.talkWith', { name: current.name })}</Button>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-4">
        <div className="px-5"><StepBar step={7} /></div>
        <motion.div variants={item} className="px-5 -mt-2 mb-4">
          <h1 className="font-display font-extrabold text-[28px] leading-[1.15] tracking-tight text-ink">{t('companion.title')}</h1>
          <p className="text-muted text-[14px] mt-1">{t('companion.lead')}</p>
        </motion.div>

        <motion.div variants={item} ref={wrap} className="overflow-hidden pt-1 pb-3">
          <motion.div className="flex cursor-grab active:cursor-grabbing" style={{ x, gap: GAP, paddingLeft: (width - cardW) / 2, paddingRight: (width - cardW) / 2 }}
            drag="x" dragConstraints={{ left: -(COMPANIONS.length - 1) * step, right: 0 }} dragElastic={0.15}
            onDragEnd={(_, i) => { const moved = i.offset.x + i.velocity.x * 0.2; goTo(index + (moved < -50 ? 1 : moved > 50 ? -1 : 0)); }}>
            {COMPANIONS.map((c, i) => {
              const on = i === index; const speaking = playing === c.id;
              const match = c.bestFor.some((g) => goals.includes(g));
              return (
                <motion.div key={c.id} animate={{ scale: on ? 1 : 0.94, opacity: on ? 1 : 0.5 }} transition={spring} onClick={() => { if (!on) { haptic(); goTo(i); } }}
                  className="relative shrink-0 h-[440px] rounded-[32px] overflow-hidden select-none bg-cyan/15 shadow-glow" style={{ width: cardW }}
                  role="group" aria-roledescription="slide" aria-label={`${c.name}, ${role(c)}`}>
                  <Img src={c.image} alt="" className="absolute inset-0 w-full h-full object-cover object-[50%_20%]" />
                  {/* dark fade where the text sits */}
                  <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgb(0 0 0 / 0) 36%, rgb(0 0 0 / 0.55) 62%, rgb(0 0 0 / 0.85) 100%)' }} />
                  <div className="absolute top-3.5 left-3.5 right-3.5 flex justify-between items-start gap-2">
                    {match ? <span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-white text-cyan text-[12px] font-display font-extrabold"><Star size={13} aria-hidden />{t('companion.fits')}</span> : <span />}
                    {c.pro && !PLAY_BUILD && <span title={t('companion.proTitle')} className="btn-mango inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-display font-extrabold"><Crown size={13} aria-hidden />{t('companion.pro')}</span>}
                  </div>
                  <div className="absolute left-4 right-4 bottom-4 flex flex-col gap-2.5 text-white">
                    <div>
                      <div className="font-display font-extrabold text-[32px] leading-none tracking-tight">{c.name}</div>
                      <div className="font-display text-[15px] font-bold text-white/85 mt-1">{role(c)}</div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {c.tags.map((tag) => <span key={tag} className="inline-flex items-center h-[30px] px-3 rounded-full bg-white/15 text-[12px] font-display font-extrabold">{tagText(tag)}</span>)}
                    </div>
                    <motion.button whileTap={{ scale: 0.97 }} transition={spring} tabIndex={on ? 0 : -1} aria-label={speaking ? t('companion.stop', { name: c.name }) : t('companion.hear', { name: c.name })}
                      onClick={(e) => { e.stopPropagation(); haptic(); if (on) void hear(c); else goTo(i); }}
                      className="flex items-center gap-2.5 min-h-[50px] pl-1.5 pr-3.5 py-1.5 rounded-[16px] bg-white/15 text-left text-[14px] font-semibold leading-snug">
                      <span className="shrink-0 w-[38px] h-[38px] rounded-[12px] bg-white text-cyan grid place-items-center">{speaking ? <Square size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}</span>
                      <span className="min-w-0 line-clamp-2">“{c.intro}”</span>
                    </motion.button>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        </motion.div>

        <motion.div variants={item} ref={strip} className="relative flex gap-2 mt-1 px-5 py-1 overflow-x-auto no-scrollbar" role="tablist" aria-label={t('companion.list')}>
          {COMPANIONS.map((c, i) => (
            <motion.button key={c.id} role="tab" aria-selected={i === index} aria-label={c.name} whileTap={{ scale: 0.9 }} animate={{ opacity: i === index ? 1 : 0.6 }} transition={spring}
              onClick={() => { haptic(); goTo(i); }} className="w-[64px] shrink-0 flex flex-col items-center gap-1.5 pt-1">
              <MiniOrb size={54} image={c.image} ring={i === index}>{c.name[0]}</MiniOrb>
              <span className={`font-display text-[12px] font-bold ${i === index ? 'text-ink' : 'text-muted'}`}>{c.name}</span>
            </motion.button>
          ))}
        </motion.div>
      </motion.div>
    </Screen>
  );
}

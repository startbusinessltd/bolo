import { animate, motion, useMotionValue } from 'framer-motion';
import { ArrowRight, Crown, Square, Star, Volume2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniOrb } from '@/components/Orb';
import { Aurora, Bar, Button, PhotoCard, Pill, Screen, Title, item, spring, stagger } from '@/components/ui';
import { COMPANIONS, type Companion } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { speak, stopSpeaking } from '@/lib/voice';

const GAP = 12;
const METERS = [['patience', 'Patience'], ['strictness', 'Strictness'], ['humour', 'Humour']] as const;

export default function CompanionSelect() {
  const navigate = useNavigate();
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
    <Screen back pad={false} footer={<Button icon={<ArrowRight size={20} />} onClick={() => { stopSpeaking(); set({ companionId: current.id }); navigate('/rhythm'); }}>Talk with {current.name}</Button>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-4">
        <motion.div variants={item} className="px-5 mb-3">
          <Title lead="Meet your tutor">Your <em>companion</em></Title>
          <p className="text-muted text-[13px] mt-2">Swipe to meet them. You can switch any time.</p>
        </motion.div>

        <motion.div variants={item} ref={wrap} className="overflow-hidden py-1">
          <motion.div className="flex cursor-grab active:cursor-grabbing" style={{ x, gap: GAP, paddingLeft: (width - cardW) / 2, paddingRight: (width - cardW) / 2 }}
            drag="x" dragConstraints={{ left: -(COMPANIONS.length - 1) * step, right: 0 }} dragElastic={0.15}
            onDragEnd={(_, i) => { const moved = i.offset.x + i.velocity.x * 0.2; goTo(index + (moved < -50 ? 1 : moved > 50 ? -1 : 0)); }}>
            {COMPANIONS.map((c, i) => {
              const on = i === index; const speaking = playing === c.id;
              const match = c.bestFor.some((g) => goals.includes(g));
              return (
                <motion.div key={c.id} animate={{ scale: on ? 1 : 0.94, opacity: on ? 1 : 0.5 }} transition={spring} onClick={() => { if (!on) { haptic(); goTo(i); } }}
                  className={`glass rounded-xl3 shrink-0 overflow-hidden flex flex-col select-none transition-colors ${on ? '!border-cyan/60' : ''}`} style={{ width: cardW }}
                  role="group" aria-roledescription="slide" aria-label={`${c.name}, ${c.role}`}>
                  <PhotoCard image={c.image} side="cover" minH={250} className="!rounded-none !border-0">
                    <div className="absolute top-4 left-4 right-4 flex justify-between items-center gap-2">
                      {match ? <Pill tone="mint" icon={<Star size={13} />}>Fits your goals</Pill> : <span />}
                      {c.pro && <Pill tone="amber" icon={<Crown size={13} />}>Pro</Pill>}
                    </div>
                    <div className="font-display font-extrabold text-[28px] leading-tight tracking-tight text-ink">{c.name}</div>
                    <div className="text-muted text-[14px]">{c.role}</div>
                  </PhotoCard>
                  <div className="px-4 pb-4 flex flex-col">
                    <div className="flex flex-wrap gap-1.5">
                      {c.tags.map((t) => <Pill key={t}>{t}</Pill>)}
                    </div>
                    <div className="flex flex-col gap-2.5 mt-4">
                      {METERS.map(([k, label]) => (
                        <div key={k} className="flex items-center gap-3">
                          <span className="w-[72px] text-[12px] text-muted">{label}</span>
                          <Bar value={on ? c.meters[k] : 0} className="flex-1 !h-1.5" />
                          <span className="w-7 text-right font-display font-bold text-[13px] text-ink tabular-nums">{c.meters[k]}</span>
                        </div>
                      ))}
                    </div>
                    <Button variant="ghost" className="mt-4 self-start !w-auto !min-h-[44px] !px-5 !text-[14px] !border-cyan/60 !text-cyan" tabIndex={on ? 0 : -1} icon={speaking ? <Square size={15} /> : <Volume2 size={17} />} onClick={(e) => { e.stopPropagation(); if (on) void hear(c); else goTo(i); }}>
                      {speaking ? 'Stop' : 'Hear voice'}
                    </Button>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        </motion.div>

        <motion.div variants={item} ref={strip} className="relative flex gap-1 mt-2 px-5 overflow-x-auto no-scrollbar" role="tablist" aria-label="Companions">
          {COMPANIONS.map((c, i) => (
            <motion.button key={c.id} role="tab" aria-selected={i === index} aria-label={c.name} whileTap={{ scale: 0.9 }} animate={{ opacity: i === index ? 1 : 0.6 }} transition={spring}
              onClick={() => { haptic(); goTo(i); }} className="w-[48px] h-[48px] shrink-0 grid place-items-center rounded-full">
              <MiniOrb size={38} image={c.image} ring={i === index}>{c.name[0]}</MiniOrb>
            </motion.button>
          ))}
        </motion.div>
      </motion.div>
    </Screen>
  );
}

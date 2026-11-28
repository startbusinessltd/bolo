import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Heart, MessageCircle, Sparkles, type LucideIcon } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Button, Dots, PhotoCard, Pill, Screen, Title } from '@/components/ui';
import { HERO } from '@/lib/data';
import { BrandLine } from '@/components/BrandLine';
import { haptic, useStore } from '@/lib/store';

const CARDS: { title: string; line: string; tag: string; image: string; Icon: LucideIcon }[] = [
  { title: 'Talk your way to confidence', line: 'Real conversations, out loud, from day one.', tag: 'Speak out loud', image: HERO.welcome1, Icon: MessageCircle },
  { title: 'Corrections that never interrupt', line: 'Finish your thought. The fix comes gently, after.', tag: 'Gentle fixes', image: HERO.welcome2, Icon: Sparkles },
  { title: 'A companion that remembers you', line: 'Your stories, your goals, your pace.', tag: 'Knows you', image: HERO.welcome3, Icon: Heart },
];
const slide = {
  enter: (d: number) => ({ opacity: 0, x: d * 60 }),
  center: { opacity: 1, x: 0 },
  exit: (d: number) => ({ opacity: 0, x: d * -60 }),
};

export default function Welcome() {
  const navigate = useNavigate();
  const [[index, dir], setPage] = useState<[number, number]>([0, 1]);
  const [touched, setTouched] = useState(false);
  const [boxH, setBoxH] = useState(460);
  const box = useRef<HTMLDivElement>(null);
  const card = CARDS[index];

  const go = (d: number, wrap = false) => setPage(([i]) => {
    const n = wrap ? (i + d + CARDS.length) % CARDS.length : Math.max(0, Math.min(CARDS.length - 1, i + d));
    return [n, d];
  });
  useEffect(() => {
    if (touched) return;
    const id = window.setInterval(() => go(1, true), 4000);
    return () => clearInterval(id);
  }, [touched]);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setBoxH(el.clientHeight));
    ro.observe(el); setBoxH(el.clientHeight);
    return () => ro.disconnect();
  }, []);
  // Sign-in comes first; a signed-in user skips it.
  const begin = () => { const st = useStore.getState(); navigate(!st.token ? '/login' : st.onboarded ? '/home' : st.onboardAt || '/language'); };
  // The photo card takes about 58% of the screen, never more than the free space.
  const cardH = Math.max(260, Math.min(boxH, Math.round((boxH + 240) * 0.58)));

  return (
    <Screen scroll={false} back={index > 0 ? () => { setTouched(true); go(-1); } : false}
      footer={
        <div className="flex flex-col gap-5">
          <Dots count={CARDS.length} active={index} />
          <Button icon={<ArrowRight size={20} />} onClick={begin}>Begin</Button>
          <BrandLine className="-mt-2" />
        </div>
      }>
      <Aurora />
      <div className="h-full flex flex-col" onPointerDown={() => setTouched(true)}>
        <Title lead="Speak any language, every day" className="shrink-0 pt-2 mb-4">Welcome to <em>Bolo</em></Title>
        <div ref={box} className="flex-1 min-h-0 flex items-center">
          <AnimatePresence mode="wait" custom={dir} initial={false}>
            <motion.div key={index} custom={dir} variants={slide} initial="enter" animate="center" exit="exit" transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={0.5}
              onDragEnd={(_, i) => { const s = i.offset.x + i.velocity.x * 0.25; if (s < -70) { haptic(); go(1); } else if (s > 70) { haptic(); go(-1); } }}
              className="w-full cursor-grab active:cursor-grabbing touch-pan-y select-none" aria-roledescription="slide" aria-label={`${index + 1} of ${CARDS.length}`}>
              <PhotoCard image={card.image} side="cover" minH={cardH}>
                <div className="absolute top-4 left-4"><Pill icon={<card.Icon size={14} />}>{card.tag}</Pill></div>
                <h2 className="font-display font-extrabold text-[26px] leading-[1.12] tracking-tight text-ink max-w-[300px]">{card.title}</h2>
                <p className="text-muted text-[15px] mt-2 max-w-[300px]">{card.line}</p>
              </PhotoCard>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </Screen>
  );
}

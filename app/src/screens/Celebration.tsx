// Global overlay rendered by App on top of every screen. Shows store.pendingCelebration.
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, Flame, Share2, Target, Trophy } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button, Card, CountUp, IconBadge, Swoosh } from '@/components/ui';
import { haptic, useStore } from '@/lib/store';

const COLORS = ['var(--cyan)', 'var(--violet)', 'var(--ink)'];
const ICONS = { streak: Flame, level: Trophy, game: Trophy, mission: Target } as const;

/** One burst of accent / light-accent / white pieces; it falls once and is gone. */
function Confetti() {
  const bits = useMemo(() => Array.from({ length: 28 }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 0.5, dur: 2.2 + Math.random() * 1.4, drift: (Math.random() - 0.5) * 120,
    rot: (Math.random() - 0.5) * 720, w: 6 + Math.random() * 5, h: 8 + Math.random() * 8, color: COLORS[i % COLORS.length], round: i % 4 === 0,
  })), []);
  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden pointer-events-none">
      {bits.map((b, i) => (
        <motion.span key={i} className="absolute top-0" style={{ left: `${b.left}%`, width: b.w, height: b.round ? b.w : b.h, borderRadius: b.round ? 999 : 2, background: `rgb(${b.color})` }}
          initial={{ y: -40, x: 0, rotate: 0, opacity: 0 }} animate={{ y: 940, x: b.drift, rotate: b.rot, opacity: [0, 1, 1, 0] }}
          transition={{ duration: b.dur, delay: b.delay, ease: 'linear', opacity: { duration: b.dur, delay: b.delay, times: [0, 0.08, 0.8, 1] } }} />
      ))}
    </div>
  );
}

export default function Celebration() {
  const c = useStore((s) => s.pendingCelebration);
  const celebrate = useStore((s) => s.celebrate);
  const addXp = useStore((s) => s.addXp);
  const reduce = useReducedMotion();
  const [copied, setCopied] = useState(false);

  useEffect(() => { if (c) { haptic([30, 40, 30, 40, 80]); setCopied(false); } }, [c]);

  const close = () => { if (!c) return; if (!useStore.getState().progress) addXp(c.xp); celebrate(null); };   // with server-side progress the XP is already counted
  const share = async () => {
    if (!c) return;
    const text = `${c.title} I just earned +${c.xp} XP on Bolo.`;
    try {
      if (typeof navigator.share === 'function') { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text); setCopied(true);
    } catch { /* share cancelled or clipboard blocked */ }
  };
  const Icon = c ? ICONS[c.kind] : Trophy;

  return (
    <AnimatePresence>
      {c && (
        <motion.div key="celebration" role="dialog" aria-modal="true" aria-label={c.title} className="absolute inset-0 z-[60] flex flex-col items-center justify-center px-5 text-center bg-bg/90"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
          {!reduce && <Confetti />}

          <Card glow className="relative overflow-hidden w-full !px-5 !py-8 flex flex-col items-center" initial={{ opacity: 0, y: 20, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 26, delay: 0.05 }}>
            <Swoosh className="opacity-40" />
            <motion.div className="relative" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 280, damping: 16, delay: 0.15 }}>
              <IconBadge size={84}><Icon size={38} strokeWidth={2.2} /></IconBadge>
            </motion.div>
            <motion.h2 className="relative font-display font-extrabold text-[26px] leading-tight mt-6" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }}>{c.title}</motion.h2>
            <motion.div className="relative font-display font-extrabold text-[56px] leading-none text-cyan tabular-nums mt-4" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.4, type: 'spring', stiffness: 300, damping: 20 }}>
              +<CountUp to={c.xp} duration={1.2} /><span className="text-[20px] font-bold text-muted ml-1.5">XP</span>
            </motion.div>
            <motion.p className="relative text-[15px] text-muted mt-3 max-w-[280px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.55 }}>{c.sub}</motion.p>
          </Card>

          <motion.div className="relative w-full mt-4 flex gap-3" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.65 }}>
            <Button variant="ghost" className="flex-1 !px-3" icon={copied ? <Check size={18} className="text-mint" /> : <Share2 size={18} />} onClick={share}>{copied ? 'Copied' : 'Share'}</Button>
            <Button className="flex-1 !px-3" onClick={close}>Continue</Button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

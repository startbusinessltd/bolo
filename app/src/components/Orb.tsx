import { motion, useSpring, useTransform, type MotionValue, useReducedMotion } from 'framer-motion';
import { useState, type ReactNode } from 'react';
import { micLevel, outLevel } from '@/lib/voice';

export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'paused';

interface OrbProps {
  size?: number;
  /** kept for compatibility; the orb now uses the single brand accent */
  hue?: [string, string];
  state?: OrbState;
  /** override the level source (0..1 MotionValue). Defaults to mic while listening, output while speaking. */
  level?: MotionValue<number>;
  /** portrait shown inside the orb (companion photo). Falls back to `children` if it fails to load. */
  image?: string;
  children?: ReactNode;      // icon / initial when there is no image
  onClick?: () => void;
  label?: string;            // aria-label when clickable
  layoutId?: string;
  className?: string;
}

/**
 * The voice avatar: a clean circular portrait (or icon disc) with a thin accent ring.
 * Rings swell with the voice when speaking and with the mic when listening; a sweep spins while thinking.
 */
export function Orb({ size = 160, state = 'idle', level, image, children, onClick, label, layoutId, className = '' }: OrbProps) {
  const reduce = useReducedMotion();
  const [broken, setBroken] = useState(false);
  const src = level ?? (state === 'listening' ? micLevel : outLevel);
  const smooth = useSpring(src, { stiffness: 260, damping: 22, mass: 0.6 });
  const ring1 = useTransform(smooth, [0, 1], [1.08, 1.32]);
  const ring2 = useTransform(smooth, [0, 1], [1.18, 1.6]);
  const halo = useTransform(smooth, [0, 1], [0.25, 0.7]);
  const Tag = onClick ? motion.button : motion.div;
  const active = state === 'speaking' || state === 'listening';
  const ringColor = state === 'listening' ? 'rgb(var(--mint))' : 'rgb(var(--cyan))';
  const showImage = image && !broken;

  return (
    <div className={`relative grid place-items-center ${className}`} style={{ width: size * 1.7, height: size * 1.7, maxWidth: '100%' }}>
      <motion.div aria-hidden className="absolute rounded-full" style={{ width: size * 1.5, height: size * 1.5, background: 'radial-gradient(circle, rgb(var(--cyan) / 0.35), transparent 68%)', opacity: active ? halo : 0.3 }} />
      {[ring1, ring2].map((r, i) => (
        <motion.div key={i} aria-hidden className="absolute rounded-full" style={{ width: size, height: size, scale: active ? r : 1.08 + i * 0.1, border: `1.5px solid ${ringColor}`, opacity: active ? 0.45 - i * 0.2 : 0.18 - i * 0.08 }} />
      ))}
      {state === 'thinking' && !reduce && (
        <motion.div aria-hidden className="absolute rounded-full" style={{ width: size * 1.1, height: size * 1.1, border: '2px solid transparent', borderTopColor: 'rgb(var(--cyan))' }} animate={{ rotate: 360 }} transition={{ duration: 1.1, repeat: Infinity, ease: 'linear' }} />
      )}
      <Tag
        layoutId={layoutId}
        onClick={onClick}
        aria-label={label}
        whileTap={onClick ? { scale: 0.95 } : undefined}
        className="relative rounded-full grid place-items-center overflow-hidden"
        style={{ width: size, height: size, background: showImage ? 'rgb(var(--surface2))' : 'linear-gradient(145deg, rgb(var(--violet)), rgb(var(--cyan)) 55%, #4a2fd0)', boxShadow: `0 0 0 3px rgb(var(--bg)), 0 0 0 4.5px ${ringColor}, 0 18px 50px rgb(var(--cyan) / 0.35)` }}
        animate={!active && state !== 'paused' && !reduce ? { scale: [1, 1.02, 1] } : { scale: 1 }}
        transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
      >
        {showImage ? (
          <img src={image} alt="" onError={() => setBroken(true)} className="absolute inset-0 w-full h-full object-cover" draggable={false} />
        ) : (
          <div className="relative z-10 text-white font-display font-bold" style={{ fontSize: size * 0.3 }}>{children}</div>
        )}
      </Tag>
    </div>
  );
}

/** Small avatar: portrait if `image` is given, otherwise an accent disc with the initial. */
export function MiniOrb({ size = 40, image, children, ring = false }: { size?: number; hue?: [string, string]; image?: string; children?: ReactNode; ring?: boolean }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="relative rounded-full grid place-items-center shrink-0 overflow-hidden font-display font-bold text-white" style={{ width: size, height: size, fontSize: size * 0.4, background: 'linear-gradient(145deg, rgb(var(--violet)), rgb(var(--cyan)) 60%, #4a2fd0)', boxShadow: ring ? '0 0 0 2px rgb(var(--bg)), 0 0 0 3.5px rgb(var(--cyan))' : undefined }}>
      {image && !broken ? <img src={image} alt="" onError={() => setBroken(true)} className="absolute inset-0 w-full h-full object-cover" draggable={false} /> : children}
    </div>
  );
}

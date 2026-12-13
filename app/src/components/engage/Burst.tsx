// A tiny sparkle burst (10 dots flying out from the middle of the parent). Mount it with a new `key` per burst; it removes itself after 700 ms.
// The parent must be `relative`. Transform + opacity only. Nothing is drawn with reduced motion.
import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

const N = 10;
const COLORS = ['bg-mint', 'bg-amber', 'bg-cyan', 'bg-mint', 'bg-amber'];

export function Burst({ radius = 34 }: { radius?: number }) {
  const reduce = useReducedMotion();
  const [on, setOn] = useState(true);
  useEffect(() => { const id = window.setTimeout(() => setOn(false), 700); return () => window.clearTimeout(id); }, []);
  if (reduce || !on) return null;
  return (
    <span aria-hidden data-testid="burst" className="pointer-events-none absolute inset-0 grid place-items-center">
      {Array.from({ length: N }, (_, i) => {
        const a = (i / N) * Math.PI * 2;
        const r = radius * (i % 2 ? 0.75 : 1);
        return (
          <motion.span key={i} className={`absolute w-1.5 h-1.5 rounded-full ${COLORS[i % COLORS.length]}`}
            initial={{ x: 0, y: 0, scale: 0.4, opacity: 1 }}
            animate={{ x: Math.cos(a) * r, y: Math.sin(a) * r, scale: [0.4, 1.1, 0], opacity: [1, 1, 0] }}
            transition={{ duration: 0.62, ease: 'easeOut' }} />
        );
      })}
    </span>
  );
}

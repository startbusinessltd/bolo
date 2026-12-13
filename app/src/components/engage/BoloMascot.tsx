// Bolo the parrot: an ORIGINAL friendly mascot drawn in inline SVG (no photo, no copied art, no asset files). Palette: Bolo mint body,
// cyan wings, amber beak and tuft. Five moods change the eyes, brows, beak and a little motion (bounce, head tilt, wing flap).
// Reduced motion: the face still changes, nothing moves. `decorative` hides it from screen readers (use it when a label sits next to it).
import { motion, useReducedMotion, type TargetAndTransition } from 'framer-motion';
import { useET } from './text';

export type BoloMascotMood = 'idle' | 'happy' | 'excited' | 'supportive' | 'proud';

const C = { body: '#34E0A1', bodyDark: '#1C9E70', belly: '#C9F7E4', wing: '#2BB6D6', wingDark: '#1B8CA8', amber: '#FFB84D', amberDark: '#D9892A', ink: '#0E1A3C', cheek: '#FF8FA3', white: '#FFFFFF' };

const ROOT: Record<BoloMascotMood, TargetAndTransition> = {
  idle: {},
  happy: { y: [0, -6, 0], transition: { duration: 0.4, ease: 'easeOut' } },
  excited: { y: [0, -12, 0, -7, 0], transition: { duration: 0.7, ease: 'easeOut' } },
  supportive: { rotate: [0, -7, -4], transition: { duration: 0.6, ease: 'easeOut' } },
  proud: { scale: [1, 1.08, 1], transition: { duration: 0.8, ease: 'easeInOut' } },
};

export interface BoloMascotProps {
  mood?: BoloMascotMood;
  /** Width and height in px (default 56). */
  size?: number;
  /** Hide from assistive tech (when a caption already names it). */
  decorative?: boolean;
  className?: string;
}

export function BoloMascot({ mood = 'idle', size = 56, decorative = false, className }: BoloMascotProps) {
  const reduce = useReducedMotion();
  const et = useET();
  const label = `${et('engage.bolo.name')}, ${et(`engage.bolo.mood.${mood}`)}`;
  const flap = reduce || (mood !== 'excited' && mood !== 'happy') ? undefined : { rotate: mood === 'excited' ? [0, -28, 0, -28, 0] : [0, -14, 0], transition: { duration: mood === 'excited' ? 0.7 : 0.4 } };
  const open = { idle: 0, happy: 3, excited: 7, supportive: 0, proud: 2 }[mood];
  const eyeR = mood === 'excited' ? 10 : 8.6;
  const tuftLift = mood === 'excited' ? -4 : 0;
  return (
    <motion.svg key={mood} data-testid="bolo-parrot" data-mood={mood} viewBox="0 0 100 100" width={size} height={size} className={className}
      role={decorative ? undefined : 'img'} aria-label={decorative ? undefined : label} aria-hidden={decorative || undefined} focusable="false"
      animate={reduce ? undefined : ROOT[mood]} style={{ overflow: 'visible', transformOrigin: '50% 90%' }}>
      {/* tail */}
      <path d="M58 82 Q76 88 80 100 Q62 98 54 90 Z" fill={C.wing} stroke={C.wingDark} strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M52 86 Q64 94 62 100 Q50 98 46 90 Z" fill={C.amber} stroke={C.amberDark} strokeWidth="1.2" strokeLinejoin="round" />
      {/* feet */}
      <rect x="38" y="90" width="6" height="7" rx="3" fill={C.amber} /><rect x="56" y="90" width="6" height="7" rx="3" fill={C.amber} />
      {/* body and belly */}
      <ellipse cx="50" cy="64" rx="27" ry="29" fill={C.body} stroke={C.bodyDark} strokeWidth="2" />
      <ellipse cx="50" cy="70" rx="16" ry="19" fill={C.belly} />
      {/* wings (flap in happy / excited) */}
      <motion.g style={{ transformOrigin: '30px 56px' }} animate={flap}>
        <path d="M28 54 Q10 66 26 88 Q40 80 38 62 Z" fill={C.wing} stroke={C.wingDark} strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M27 66 Q22 74 28 82" fill="none" stroke={C.wingDark} strokeWidth="1.5" strokeLinecap="round" />
      </motion.g>
      <motion.g style={{ transformOrigin: '70px 56px' }} animate={flap ? { ...flap, rotate: (flap.rotate as number[]).map((r) => -r) } : undefined}>
        <path d="M72 54 Q90 66 74 88 Q60 80 62 62 Z" fill={C.wing} stroke={C.wingDark} strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M73 66 Q78 74 72 82" fill="none" stroke={C.wingDark} strokeWidth="1.5" strokeLinecap="round" />
      </motion.g>
      {/* head */}
      <circle cx="50" cy="38" r="27" fill={C.body} stroke={C.bodyDark} strokeWidth="2" />
      {/* tuft */}
      <g transform={`translate(0 ${tuftLift})`}>
        <path d="M44 14 Q38 2 33 6 Q36 12 40 17 Z" fill={C.amber} stroke={C.amberDark} strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M50 12 Q50 -2 56 0 Q55 8 54 14 Z" fill={C.wing} stroke={C.wingDark} strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M56 14 Q64 4 68 9 Q63 13 60 18 Z" fill={C.amber} stroke={C.amberDark} strokeWidth="1.2" strokeLinejoin="round" />
      </g>
      {/* cheeks */}
      <circle cx="29" cy="47" r="4.5" fill={C.cheek} opacity="0.55" /><circle cx="71" cy="47" r="4.5" fill={C.cheek} opacity="0.55" />
      {/* eyes */}
      {mood === 'happy' ? (
        <g fill="none" stroke={C.ink} strokeWidth="3.6" strokeLinecap="round"><path d="M32 40 Q40 31 48 40" /><path d="M52 40 Q60 31 68 40" /></g>
      ) : (
        <g>
          <circle cx="40" cy="38" r={eyeR} fill={C.white} stroke={C.ink} strokeWidth="1.6" /><circle cx="60" cy="38" r={eyeR} fill={C.white} stroke={C.ink} strokeWidth="1.6" />
          <circle cx={mood === 'supportive' ? 41.5 : 41} cy={mood === 'supportive' ? 36.5 : 39} r={mood === 'excited' ? 5.8 : 4.6} fill={C.ink} />
          <circle cx={mood === 'supportive' ? 61.5 : 61} cy={mood === 'supportive' ? 36.5 : 39} r={mood === 'excited' ? 5.8 : 4.6} fill={C.ink} />
          <circle cx="43" cy="36.5" r="1.7" fill={C.white} /><circle cx="63" cy="36.5" r="1.7" fill={C.white} />
          {mood === 'excited' && <><circle cx="38.5" cy="41.5" r="1.1" fill={C.white} /><circle cx="58.5" cy="41.5" r="1.1" fill={C.white} /></>}
          {mood === 'proud' && <g fill={C.body} stroke={C.bodyDark} strokeWidth="1.4"><path d="M30 38 H50 V32 Q40 28 30 32 Z" /><path d="M50 38 H70 V32 Q60 28 50 32 Z" /></g>}
        </g>
      )}
      {/* brows */}
      {mood === 'supportive' && <g stroke={C.bodyDark} strokeWidth="2.6" strokeLinecap="round"><path d="M31 27 L46 23" /><path d="M54 23 L69 27" /></g>}
      {mood === 'proud' && <g stroke={C.bodyDark} strokeWidth="2.6" strokeLinecap="round" fill="none"><path d="M31 25 Q40 20 47 24" /><path d="M53 24 Q60 20 69 25" /></g>}
      {mood === 'excited' && <g stroke={C.bodyDark} strokeWidth="2.6" strokeLinecap="round" fill="none"><path d="M31 23 Q40 17 47 22" /><path d="M53 22 Q60 17 69 23" /></g>}
      {/* beak */}
      {open > 0 && <ellipse cx="50" cy={52 + open * 0.5} rx="5.5" ry={open * 0.9} fill={C.ink} opacity="0.85" />}
      <path d="M42 45 Q50 41 58 45 Q55 54 50 55 Q45 54 42 45 Z" fill={C.amber} stroke={C.amberDark} strokeWidth="1.5" strokeLinejoin="round" />
      {open > 0 && <path d={`M45 ${52 + open} Q50 ${57 + open} 55 ${52 + open} Q50 ${55 + open} 45 ${52 + open} Z`} fill={C.amberDark} />}
      {mood === 'supportive' && <path d="M46 52 Q50 55 54 52" fill="none" stroke={C.amberDark} strokeWidth="1.5" strokeLinecap="round" />}
      {mood === 'proud' && !reduce && <motion.path d="M84 20 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 z" fill={C.amber} initial={{ scale: 0, opacity: 0 }} animate={{ scale: [0, 1.2, 1], opacity: [0, 1, 0.95] }} style={{ transformOrigin: '84px 27px' }} transition={{ duration: 0.5 }} />}
      {mood === 'proud' && reduce && <path d="M84 20 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 z" fill={C.amber} />}
    </motion.svg>
  );
}

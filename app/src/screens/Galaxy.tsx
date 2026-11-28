import { motion, useReducedMotion } from 'framer-motion';
import { Check, Lock, Move, Play, TrendingUp } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Chip, IconBadge, Pill, Screen, Sheet, Title, item, spring, stagger } from '@/components/ui';
import { SKILL_CLUSTERS } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';

type StarState = 'mastered' | 'growing' | 'locked';
interface Star { name: string; cluster: string; clusterId: string; state: StarState; x: number; y: number; r: number; k: number; }
interface ClusterNode { id: string; label: string; x: number; y: number; stars: Star[]; }

const W = 920, H = 920, RING = 285;
const TONE: Record<StarState, { label: string; pill: 'mint' | 'accent' | 'neutral' }> = {
  mastered: { label: 'Mastered', pill: 'mint' },
  growing: { label: 'Growing', pill: 'accent' },
  locked: { label: 'Locked', pill: 'neutral' },
};
const DESCRIBE: Record<string, (s: string) => string> = {
  grammar: (s) => `Use ${s.toLowerCase()} correctly without stopping to think.`,
  smalltalk: (s) => `Keep an easy, friendly chat going about ${s.toLowerCase()}.`,
  career: (s) => `Sound confident and clear when it comes to ${s.toLowerCase()}.`,
  travel: (s) => `Handle real ${s.toLowerCase()} situations on a trip.`,
  sound: (s) => `Train your mouth and ear for ${s.toLowerCase()}.`,
};
const StateIcon = ({ state, size = 14 }: { state: StarState; size?: number }) => (state === 'mastered' ? <Check size={size} aria-hidden /> : state === 'growing' ? <TrendingUp size={size} aria-hidden /> : <Lock size={size} aria-hidden />);

function buildGalaxy(mastered: string[]): ClusterNode[] {
  const done = new Set(mastered);
  let k = 0;
  return SKILL_CLUSTERS.map((c, ci) => {
    const a = -Math.PI / 2 + (ci * 2 * Math.PI) / SKILL_CLUSTERS.length;
    const cx = W / 2 + Math.cos(a) * RING, cy = H / 2 + Math.sin(a) * RING;
    let growing = 0;
    const stars = c.skills.map((name, i) => {
      const sa = a + Math.PI / 5 + (i * 2 * Math.PI) / c.skills.length;
      const sr = i % 2 === 0 ? 84 : 122;
      let state: StarState = 'locked';
      if (done.has(name)) state = 'mastered'; else if (growing < 2) { state = 'growing'; growing++; }
      return { name, cluster: c.label, clusterId: c.id, state, x: cx + Math.cos(sa) * sr, y: cy + Math.sin(sa) * sr, r: state === 'locked' ? 5 : 8, k: k++ };
    });
    return { id: c.id, label: c.label, x: cx, y: cy, stars };
  });
}

/** Legend swatch matching the map marks: solid accent + mint tick, accent ring, grey dot. */
function Mark({ state }: { state: StarState }) {
  if (state === 'mastered') return <span className="relative w-3 h-3 rounded-full bg-cyan"><span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-mint" /></span>;
  if (state === 'growing') return <span className="w-3 h-3 rounded-full border-2 border-cyan" />;
  return <span className="w-2 h-2 rounded-full bg-dim" />;
}

function Canvas({ clusters, onPick }: { clusters: ClusterNode[]; onPick: (s: Star) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const minX = size ? Math.min(0, size.w - W) : 0, minY = size ? Math.min(0, size.h - H) : 0;
  const GRID = 'rgb(var(--line) / 0.14)';

  return (
    <div ref={box} className="absolute inset-0 overflow-hidden touch-none">
      {size && (
        <motion.div
          drag dragConstraints={{ left: minX, right: 0, top: minY, bottom: 0 }} dragElastic={0.12} dragMomentum
          onDragStart={() => { dragging.current = true; }} onDragEnd={() => { window.setTimeout(() => { dragging.current = false; }, 60); }}
          initial={{ x: minX / 2, y: minY / 2, opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}
          className="absolute top-0 left-0 cursor-grab active:cursor-grabbing" style={{ width: W, height: H }}
        >
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Skill galaxy. Drag to explore, tap a star for details.">
            {/* spokes from the centre to each cluster */}
            {clusters.map((c) => <line key={c.id} x1={W / 2} y1={H / 2} x2={c.x} y2={c.y} stroke={GRID} strokeWidth={1} strokeDasharray="2 7" />)}
            <circle cx={W / 2} cy={H / 2} r={5} fill="rgb(var(--cyan))" />
            {clusters.map((c, ci) => (
              <g key={c.id}>
                {c.stars.map((s, i) => (
                  <motion.line key={s.name} x1={c.x} y1={c.y} x2={s.x} y2={s.y} stroke={s.state === 'locked' ? GRID : 'rgb(var(--cyan) / 0.45)'} strokeWidth={1}
                    initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} transition={{ duration: 0.6, delay: 0.2 + ci * 0.08 + i * 0.04, ease: [0.22, 1, 0.36, 1] }} />
                ))}
                <circle cx={c.x} cy={c.y} r={26} fill="rgb(var(--surface))" stroke={GRID} strokeWidth={1} />
                <circle cx={c.x} cy={c.y} r={4} fill="rgb(var(--cyan))" />
                <text x={c.x} y={c.y + 46} textAnchor="middle" fontSize={15} fontWeight={800} fill="rgb(var(--ink))" className="font-display">{c.label}</text>
                {c.stars.map((s) => (
                  <motion.g key={s.name} role="button" tabIndex={0} aria-label={`${s.name}, ${c.label}, ${TONE[s.state].label}`} className="cursor-pointer outline-none"
                    onClick={() => { if (!dragging.current) { haptic(); onPick(s); } }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(s); } }}
                    initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 + s.k * 0.02 }} whileTap={{ scale: 1.15 }}>
                    <circle cx={s.x} cy={s.y} r={24} fill="transparent" />
                    {s.state === 'mastered' && (
                      <>
                        <circle cx={s.x} cy={s.y} r={s.r} fill="rgb(var(--cyan))" />
                        <circle cx={s.x + 7} cy={s.y - 7} r={5.5} fill="rgb(var(--mint))" stroke="rgb(var(--bg))" strokeWidth={1.5} />
                        <path d={`M ${s.x + 4.6} ${s.y - 7} l 1.7 1.7 l 3.1 -3.3`} fill="none" stroke="rgb(var(--bg))" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
                      </>
                    )}
                    {s.state === 'growing' && <circle cx={s.x} cy={s.y} r={s.r - 1} fill="rgb(var(--bg))" stroke="rgb(var(--cyan))" strokeWidth={2.5} />}
                    {s.state === 'locked' && <circle cx={s.x} cy={s.y} r={s.r} fill="rgb(var(--dim))" opacity={0.7} />}
                    <text x={s.x} y={s.y + s.r + 17} textAnchor="middle" fontSize={13} fontWeight={s.state === 'locked' ? 400 : 600} fill={s.state === 'locked' ? 'rgb(var(--muted))' : 'rgb(var(--ink))'}>{s.name}</text>
                  </motion.g>
                ))}
              </g>
            ))}
          </svg>
        </motion.div>
      )}
      <div className="absolute top-2 left-1/2 -translate-x-1/2 bg-surface hairline rounded-full px-3 py-1.5 text-[12px] text-muted flex items-center gap-1.5 pointer-events-none"><Move size={13} aria-hidden /> Drag to explore</div>
      <div className="absolute bottom-2 left-1/2 -translate-x-1/2 max-w-[calc(100%-24px)] bg-surface hairline rounded-full px-3 py-1.5 flex gap-3 text-[12px] text-muted whitespace-nowrap pointer-events-none">
        {(['mastered', 'growing', 'locked'] as StarState[]).map((st) => <span key={st} className="inline-flex items-center gap-1.5"><Mark state={st} />{TONE[st].label}</span>)}
      </div>
    </div>
  );
}

function Grid({ clusters, onPick }: { clusters: ClusterNode[]; onPick: (s: Star) => void }) {
  return (
    <motion.div variants={stagger} initial="hidden" animate="show" className="absolute inset-0 overflow-y-auto no-scrollbar px-5 pb-6 flex flex-col gap-3">
      {clusters.map((c) => (
        <motion.div key={c.id} variants={item}>
          <Card>
            <div className="font-display font-bold text-[16px] mb-3">{c.label}</div>
            <div className="flex flex-wrap gap-2">
              {c.stars.map((s) => (
                <Chip key={s.name} onClick={() => onPick(s)} icon={<span className={s.state === 'mastered' ? 'text-mint' : ''}><StateIcon state={s.state} /></span>}
                  className={s.state === 'mastered' ? '!border-cyan/60' : s.state === 'growing' ? '!text-cyan !border-cyan/60' : '!text-dim'}>{s.name}</Chip>
              ))}
            </div>
          </Card>
        </motion.div>
      ))}
    </motion.div>
  );
}

export default function Galaxy() {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const mastered = useStore((s) => s.mastered);
  const [picked, setPicked] = useState<Star | null>(null);
  const [shown, setShown] = useState<Star | null>(null); // keeps sheet content during its exit animation

  // A skill is mastered after two sessions on that exact topic.
  useEffect(() => {
    const st = useStore.getState();
    const counts = new Map<string, number>();
    st.sessions.forEach((s) => { const t = (s.topic || '').trim().toLowerCase(); if (t) counts.set(t, (counts.get(t) ?? 0) + 1); });
    const earned = SKILL_CLUSTERS.flatMap((c) => c.skills).filter((n) => (counts.get(n.toLowerCase()) ?? 0) >= 2 && !st.mastered.includes(n));
    if (earned.length) st.set({ mastered: [...st.mastered, ...earned] });
  }, []);

  const clusters = useMemo(() => buildGalaxy(mastered), [mastered]);
  const all = useMemo(() => clusters.flatMap((c) => c.stars), [clusters]);
  const doneCount = all.filter((s) => s.state === 'mastered').length;
  const nextUp = all.find((s) => s.state === 'growing') ?? null;
  const pick = (s: Star) => { setShown(s); setPicked(s); };
  const practise = (s: Star) => navigate('/live?topic=' + encodeURIComponent(s.name));

  return (
    <Screen back scroll={false} pad={false}
      footer={nextUp ? (
        <Card className="flex items-center gap-3">
          <IconBadge tone="soft" size={44}><TrendingUp size={20} /></IconBadge>
          <div className="flex-1 min-w-0">
            <div className="text-[12px] text-muted">Next unlock</div>
            <div className="font-display font-bold text-[16px] leading-tight line-clamp-2">{nextUp.name}</div>
            <div className="text-[12px] text-muted leading-snug">{nextUp.cluster} · 2 chats to master</div>
          </div>
          <motion.button whileTap={{ scale: 0.95 }} transition={spring} onClick={() => { haptic(); practise(nextUp); }}
            className="shrink-0 min-h-[44px] px-4 rounded-full border border-cyan/60 text-cyan font-display font-semibold text-[14px] inline-flex items-center gap-1.5">
            <Play size={15} aria-hidden />Practise
          </motion.button>
        </Card>
      ) : (
        <Card className="flex items-center justify-center gap-2 font-display font-bold"><Check size={18} className="text-mint" aria-hidden />Every skill mastered</Card>
      )}
    >
      <div className="h-full flex flex-col">
        <div className="shrink-0 px-5 pt-1 pb-4 flex items-end justify-between gap-3">
          <Title lead="What you have mastered">Skill <em>map</em></Title>
          <span className="shrink-0 mb-0.5" aria-label={`${doneCount} of ${all.length} skills mastered`}>
            <Pill tone="accent" icon={<Check size={14} aria-hidden />}><span className="tabular-nums">{doneCount} / {all.length}</span></Pill>
          </span>
        </div>
        <div className="relative flex-1 min-h-0 border-t border-line/10">
          {reduce ? <Grid clusters={clusters} onPick={pick} /> : <Canvas clusters={clusters} onPick={pick} />}
        </div>
      </div>
      <Sheet open={!!picked} onClose={() => setPicked(null)} title={shown?.cluster}>
        {shown && (
          <div className="flex flex-col gap-4 pb-1">
            <div className="flex items-center gap-3">
              <IconBadge tone="soft" size={48}><StateIcon state={shown.state} size={20} /></IconBadge>
              <div className="flex-1 min-w-0">
                <h2 className="font-display font-extrabold text-2xl leading-tight">{shown.name}</h2>
              </div>
              <Pill tone={TONE[shown.state].pill} icon={<StateIcon state={shown.state} />}>{TONE[shown.state].label}</Pill>
            </div>
            <p className="text-muted">{(DESCRIBE[shown.clusterId] ?? DESCRIBE.grammar)(shown.name)}</p>
            <p className="text-[13px] text-muted">{shown.state === 'mastered' ? 'Mastered. A quick practice keeps it fresh.' : 'Finish two chats on this topic to master it.'}</p>
            <Button icon={<Play size={18} />} onClick={() => practise(shown)}>2-minute practice</Button>
          </div>
        )}
      </Sheet>
    </Screen>
  );
}

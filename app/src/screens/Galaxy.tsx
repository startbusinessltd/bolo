import { motion, useReducedMotion } from 'framer-motion';
import { Check, ChevronLeft, Lock, Play, TrendingUp } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Pill, Screen, Sheet, goBack, spring } from '@/components/ui';
import { SKILL_CLUSTERS } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';

type StarState = 'mastered' | 'growing' | 'locked';
interface Star { name: string; cluster: string; clusterId: string; state: StarState; }
interface ClusterNode { id: string; label: string; stars: Star[]; done: number; }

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
/** Each cluster's colour (theme tokens only): solid bubble, soft label tint, bar and outline. */
const HUE: Record<string, { solid: string; soft: string; text: string; border: string; bar: string }> = {
  grammar: { solid: 'bg-violet', soft: 'bg-violet/20', text: 'text-violet', border: 'border-violet', bar: 'bg-violet' },
  smalltalk: { solid: 'bg-rose', soft: 'bg-rose/15', text: 'text-rose', border: 'border-rose', bar: 'bg-rose' },
  career: { solid: 'bg-cyan', soft: 'bg-cyan/15', text: 'text-cyan', border: 'border-cyan', bar: 'bg-cyan' },
  travel: { solid: 'bg-mint', soft: 'bg-mint/15', text: 'text-mint', border: 'border-mint', bar: 'bg-mint' },
  sound: { solid: 'bg-amber', soft: 'bg-amber/15', text: 'text-amber', border: 'border-amber', bar: 'bg-amber' },
};
const hue = (id: string) => HUE[id] ?? HUE.career;
/** Bubble centres inside the map box (percent), one per cluster. */
const SPOTS = [[25, 20], [75, 22], [24, 72], [76, 74], [50, 47]] as const;
/** Decorative background dots: [left %, top %, size px, filled]. */
/** Kept in the gaps between the five bubbles and their labels (the centre one, Pronunciation, spans about 36-64% x 30-70% y). */
const DUST: [number, number, number, boolean][] = [[6, 5, 9, true], [50, 6, 7, true], [95, 4, 9, true], [50, 17, 10, false], [5, 46, 7, true], [94, 46, 10, false], [95, 60, 7, true], [50, 91, 7, true], [4, 96, 7, true], [94, 96, 7, false]];

const StateIcon = ({ state, size = 14 }: { state: StarState; size?: number }) => (state === 'mastered' ? <Check size={size} aria-hidden /> : state === 'growing' ? <TrendingUp size={size} aria-hidden /> : <Lock size={size} aria-hidden />);

function buildGalaxy(mastered: string[]): ClusterNode[] {
  const done = new Set(mastered);
  return SKILL_CLUSTERS.map((c) => {
    let growing = 0;
    const stars = c.skills.map((name) => {
      let state: StarState = 'locked';
      if (done.has(name)) state = 'mastered'; else if (growing < 2) { state = 'growing'; growing++; }
      return { name, cluster: c.label, clusterId: c.id, state };
    });
    return { id: c.id, label: c.label, stars, done: stars.filter((s) => s.state === 'mastered').length };
  });
}

/** Legend swatch: solid dot, ring, faint dot. */
function Mark({ state }: { state: StarState }) {
  if (state === 'mastered') return <span className="w-2.5 h-2.5 rounded-full bg-violet" />;
  if (state === 'growing') return <span className="w-2.5 h-2.5 rounded-full border-2 border-violet" />;
  return <span className="w-2 h-2 rounded-full bg-dim/40" />;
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
  // start on the first cluster that still has something to unlock
  const [sel, setSel] = useState(() => Math.max(0, clusters.findIndex((c) => c.stars.some((s) => s.state === 'growing'))));
  const cur = clusters[sel] ?? clusters[0];
  const h = hue(cur.id);
  const nextUp = cur.stars.find((s) => s.state === 'growing') ?? null;
  const pick = (s: Star) => { setShown(s); setPicked(s); };
  const practise = (s: Star) => navigate('/live?topic=' + encodeURIComponent(s.name));

  return (
    <Screen>
      <div className="flex flex-col gap-3 pt-1 pb-6">
        <div className="flex items-center gap-3.5">
          <motion.button whileTap={{ scale: 0.92 }} onClick={() => { haptic(); goBack(navigate); }} aria-label="Back" className="glass w-11 h-11 rounded-[14px] grid place-items-center shrink-0"><ChevronLeft size={22} /></motion.button>
          <div className="min-w-0">
            <h1 className="font-display font-extrabold text-[24px] leading-tight tracking-tight">Skill Galaxy</h1>
            <p className="text-[13px] text-muted"><b className="text-amber font-extrabold tabular-nums">{doneCount}</b> of {all.length} skills mastered</p>
          </div>
        </div>
        <div className="h-2 rounded-full bg-ink/10 overflow-hidden" role="progressbar" aria-label="Skills mastered" aria-valuenow={doneCount} aria-valuemin={0} aria-valuemax={all.length}>
          <motion.div className="h-full rounded-full bg-violet" initial={{ width: 0 }} animate={{ width: `${(doneCount / Math.max(1, all.length)) * 100}%` }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />
        </div>

        {/* cluster bubbles */}
        <div className="relative h-[340px] -mx-1" role="group" aria-label="Skill clusters. Tap one">
          {DUST.map(([x, y, s, filled], i) => (
            <motion.span key={i} aria-hidden className={`absolute rounded-full ${filled ? 'bg-violet/40' : 'border-2 border-violet/60'}`} style={{ left: `${x}%`, top: `${y}%`, width: s, height: s }}
              animate={reduce || !filled ? undefined : { opacity: [0.4, 1, 0.4] }} transition={{ duration: 3, repeat: Infinity, delay: i * 0.4, ease: 'easeInOut' }} />
          ))}
          {clusters.map((c, i) => {
            const [x, y] = SPOTS[i % SPOTS.length];
            const on = i === sel;
            const ch = hue(c.id);
            const size = 64 + Math.round((c.done / Math.max(1, c.stars.length)) * 34);
            const fresh = c.done === 0;
            return (
              <motion.button key={c.id} whileTap={{ scale: 0.94 }} transition={spring} aria-pressed={on} aria-label={`${c.label}: ${c.done} of ${c.stars.length} mastered`}
                onClick={() => { haptic(); setSel(i); }}
                className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-2.5" style={{ left: `${x}%`, top: `${y}%` }}>
                <span className={`rounded-full grid place-items-center font-display font-extrabold text-[14px] tabular-nums ${fresh ? `border-[2.5px] border-dashed ${ch.border} ${ch.soft} ${ch.text}` : `${ch.solid} text-white`} ${on ? 'ring-4 ring-surface shadow-glow' : ''}`} style={{ width: size, height: size }}>
                  {c.done}/{c.stars.length}
                </span>
                <span className={`px-2.5 py-0.5 rounded-full font-display font-extrabold text-[13px] whitespace-nowrap ${on ? ch.soft : ''}`}>{c.label}</span>
              </motion.button>
            );
          })}
        </div>

        <div className="flex justify-center gap-4 text-[12px] font-bold text-muted">
          {(['mastered', 'growing', 'locked'] as StarState[]).map((st) => <span key={st} className="inline-flex items-center gap-1.5"><Mark state={st} />{TONE[st].label}</span>)}
        </div>

        {/* next unlock in the selected cluster */}
        {nextUp ? (
          <div className="grad-btn rounded-[26px] p-4 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-extrabold tracking-[0.08em] uppercase text-white/85">{cur.label} · Next unlock</span>
              <span className="text-[12px] font-bold text-white/75 tabular-nums">{cur.done} of {cur.stars.length} mastered</span>
            </div>
            <div className="font-display font-extrabold text-[19px] leading-tight">{nextUp.name}</div>
            <div className="h-2 rounded-full bg-white/25 overflow-hidden"><div className="h-full rounded-full bg-white" style={{ width: `${(cur.done / Math.max(1, cur.stars.length)) * 100}%` }} /></div>
            <p className="text-[12px] text-white/80">Finish two chats on this topic to master it.</p>
            <button onClick={() => { haptic(); practise(nextUp); }} className="btn-mango min-h-[52px] rounded-[16px] font-display font-extrabold text-[16px] inline-flex items-center justify-center gap-2 mt-1 mb-1">
              <Play size={17} aria-hidden fill="currentColor" />Practise 2 min
            </button>
          </div>
        ) : (
          <div className="glass rounded-[24px] p-4 flex items-center justify-center gap-2 font-display font-bold"><Check size={18} className="text-mint" aria-hidden />Every {cur.label.toLowerCase()} skill mastered</div>
        )}
        {/* the selected cluster's skills */}
        <div className="glass rounded-[24px] p-4">
          <div className="font-display font-extrabold text-[16px] mb-3">{cur.label}</div>
          <div className="flex flex-wrap gap-2">
            {cur.stars.map((s) => (
              <motion.button key={s.name} whileTap={{ scale: 0.95 }} transition={spring} onClick={() => { haptic(); pick(s); }} aria-label={`${s.name}, ${TONE[s.state].label}`}
                className={`min-h-[44px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-[14px] font-semibold ${s.state === 'mastered' ? `${h.soft} ${h.text}` : s.state === 'growing' ? `border-2 ${h.border} ${h.text}` : 'bg-ink/5 text-dim'}`}>
                <StateIcon state={s.state} />{s.name}
              </motion.button>
            ))}
          </div>
        </div>

      </div>

      <Sheet open={!!picked} onClose={() => setPicked(null)} title={shown?.cluster}>
        {shown && (
          <div className="flex flex-col gap-4 pb-1">
            <div className="flex items-center gap-3">
              <span className={`w-12 h-12 rounded-full grid place-items-center shrink-0 ${hue(shown.clusterId).soft} ${hue(shown.clusterId).text}`}><StateIcon state={shown.state} size={20} /></span>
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

// Hand-built animated charts for the Progress area (no chart library). Accent-only, flat.
import { motion } from 'framer-motion';
import { useT } from '@/lib/i18n';

const EASE = [0.22, 1, 0.36, 1] as const;

/** Thick rounded bars. `highlight` = index of the mint bar (today / this week); the rest are a soft light-accent tint. */
export function MinutesBars({ values, labels, highlight, unit }: { values: number[]; labels: string[]; highlight: number; unit?: string }) {
  const t = useT();
  const max = Math.max(1, ...values);
  return (
    <div className="flex items-end gap-2 h-[150px]" role="img" aria-label={t('progress.barsAria', { list: values.map((v, i) => `${labels[i]} ${v} ${unit ?? t('chartx.min')}`).join(', ') })}>
      {values.map((v, i) => {
        const on = i === highlight;
        const h = Math.max(0.06, v / max);
        return (
          <div key={i} className="flex-1 h-full flex flex-col items-center gap-1.5 min-w-0">
            <motion.div className={`text-[12px] font-semibold tabular-nums ${on ? 'text-mint font-bold' : 'text-muted'}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.35 + i * 0.05 }}>{v}</motion.div>
            {/* The clip keeps the rounded top intact while the bar slides up. */}
            <div className="relative flex-1 w-full max-w-[30px] rounded-t-[10px] rounded-b-[5px] overflow-hidden">
              <motion.div
                className={`absolute inset-0 rounded-t-[10px] rounded-b-[5px] ${on ? 'bg-mint' : 'bg-violet/25'}`}
                initial={{ y: '100%' }} animate={{ y: `${(1 - h) * 100}%` }} transition={{ duration: 0.8, delay: 0.1 + i * 0.06, ease: EASE }}
              />
            </div>
            <div className={`text-[12px] whitespace-nowrap ${on ? 'text-mint font-bold' : 'text-muted font-semibold'}`}>{labels[i]}</div>
          </div>
        );
      })}
    </div>
  );
}

/** Pentagon radar for the five skills (values 0–100): thin grey grid, accent shape. */
export function SkillRadar({ skills, size = 250 }: { skills: { label: string; value: number }[]; size?: number }) {
  const t = useT();
  const cx = size / 2, cy = size / 2, R = size / 2 - 46, n = skills.length;
  const pt = (i: number, r: number) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as const; };
  const ring = (f: number) => skills.map((_, i) => pt(i, R * f).join(',')).join(' ');
  const shape = skills.map((s, i) => pt(i, R * Math.max(0.08, Math.min(1, s.value / 100))));
  const d = `M ${shape.map((p) => p.join(' ')).join(' L ')} Z`;
  return (
    <svg viewBox={`-40 0 ${size + 80} ${size}`} className="w-full max-w-[330px] mx-auto block" role="img" aria-label={t('progress.radarAria', { list: skills.map((s) => `${s.label} ${Math.round(s.value)}`).join(', ') })}>
      {[0.25, 0.5, 0.75, 1].map((f) => <polygon key={f} points={ring(f)} fill="none" stroke="rgb(var(--line) / 0.12)" strokeWidth={1} />)}
      {skills.map((_, i) => { const [x, y] = pt(i, R); return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="rgb(var(--line) / 0.1)" strokeWidth={1} />; })}
      <motion.path d={d} fill="rgb(var(--cyan) / 0.2)" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6, delay: 0.25, ease: EASE }} />
      <motion.path d={d} fill="none" stroke="rgb(var(--cyan))" strokeWidth={2.5} strokeLinejoin="round" initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} transition={{ duration: 1.1, delay: 0.3, ease: EASE }} />
      {shape.map(([x, y], i) => <motion.circle key={i} cx={x} cy={y} r={4} fill="rgb(var(--cyan))" stroke="rgb(var(--surface))" strokeWidth={2} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9 + i * 0.08 }} />)}
      {skills.map((s, i) => {
        const [x, y] = pt(i, R + 18);
        const anchor = Math.abs(x - cx) < 6 ? 'middle' : x > cx ? 'start' : 'end';
        const up = y < cy - R * 0.9;
        return (
          <g key={s.label}>
            <text x={x} y={up ? y - 16 : y} textAnchor={anchor} dominantBaseline="middle" fontSize={12} fill="rgb(var(--muted))">{s.label}</text>
            <text x={x} y={up ? y : y + 16} textAnchor={anchor} dominantBaseline="middle" fontSize={15} fontWeight={800} fill="rgb(var(--ink))" className="font-display">{Math.round(s.value)}</text>
          </g>
        );
      })}
    </svg>
  );
}

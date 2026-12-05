// One multiple-choice run (practice or a unit test): one question at a time, right/wrong with a short reason in the
// app language, then the score. Used by the English Path; shape matches the Grammar Lab exercises.
import { motion } from 'framer-motion';
import { ArrowRight, Check, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Bar, Button } from '@/components/ui';
import type { Exercise } from '@/lib/studio/grammar';
import { haptic } from '@/lib/store';

/** The same question always shows its options in the same mixed order (seeded by its text), so the right answer is not
 *  always in the first places however the content was written. Returns the new order (indexes into options). */
function mixedOrder(q: Exercise): number[] {
  let h = 2166136261; for (let k = 0; k < q.q.length; k++) { h ^= q.q.charCodeAt(k); h = Math.imul(h, 16777619); }
  const order = q.options.map((_, k) => k);
  for (let k = order.length - 1; k > 0; k--) { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; const j = h % (k + 1); [order[k], order[j]] = [order[j], order[k]]; }
  return order;
}

export function McqRun({ items, lang, labels, onDone }: {
  items: Exercise[]; lang: 'en' | 'hi';
  labels: { question: string; next: string; finish: string; correct: string; wrong: string };
  onDone: (right: number) => void;
}) {
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [right, setRight] = useState(0);
  const raw = items[i];
  const q = useMemo(() => { const o = mixedOrder(raw); return { ...raw, options: o.map((k) => raw.options[k]), answer: o.indexOf(raw.answer) }; }, [raw]);
  const last = i === items.length - 1;
  const pick = (k: number) => {
    if (picked !== null) return;
    const ok = k === q.answer;
    haptic(ok ? 12 : [20, 40, 20]);
    setPicked(k); if (ok) setRight((n) => n + 1);
  };
  const next = () => {
    if (last) { onDone(right); return; }
    setI(i + 1); setPicked(null);
  };
  return (
    <div className="flex flex-col gap-3" data-testid="mcq-run">
      <div className="flex items-center gap-3">
        <span className="text-[13px] font-bold text-muted tabular-nums shrink-0">{labels.question.replace('{n}', String(i + 1)).replace('{t}', String(items.length))}</span>
        <Bar value={(100 * (i + (picked !== null ? 1 : 0))) / items.length} className="flex-1 !h-2" />
      </div>
      <motion.div key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="glass rounded-[20px] p-4">
        <p lang="en" className="font-display font-extrabold text-[18px] leading-snug whitespace-pre-line">{q.q}</p>
      </motion.div>
      <div className="flex flex-col gap-2" role="group">
        {q.options.map((o, k) => {
          const isRight = picked !== null && k === q.answer;
          const isWrong = picked === k && k !== q.answer;
          return (
            <button key={k} onClick={() => pick(k)} disabled={picked !== null} lang="en" data-correct={k === q.answer ? '' : undefined}
              className={`min-h-[52px] rounded-[16px] px-4 py-2.5 text-left text-[16px] flex items-center gap-3 border-2 transition-colors ${isRight ? 'border-mint bg-mint/15' : isWrong ? 'border-rose bg-rose/10' : picked !== null ? 'border-transparent bg-surface2 text-muted' : 'border-transparent bg-surface shadow-[var(--card-shadow)]'}`}>
              <span className="flex-1">{o}</span>
              {isRight && <Check size={18} className="text-mint shrink-0" />}{isWrong && <X size={18} className="text-rose shrink-0" />}
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} role="status" className={`rounded-[16px] p-3.5 ${picked === q.answer ? 'bg-mint/10' : 'bg-rose/10'}`}>
          <div className={`font-display font-extrabold text-[14px] ${picked === q.answer ? 'text-mint' : 'text-rose'}`}>{picked === q.answer ? labels.correct : labels.wrong}</div>
          <p className="text-[14px] mt-0.5 leading-snug">{lang === 'hi' ? q.why.hi : q.why.en}</p>
        </motion.div>
      )}
      {picked !== null && <Button icon={<ArrowRight size={18} />} onClick={next}>{last ? labels.finish : labels.next}</Button>}
    </div>
  );
}

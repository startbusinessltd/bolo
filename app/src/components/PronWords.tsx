// FEAT-022 Part 1: the target sentence word by word, coloured by what the speech service HEARD (server/pron.js):
// green = clear, amber = heard but not clearly (also when the text matched: the mumbled-word case), red = wrong or missing.
// Colour is never the only signal: each state has its own icon and underline. Tap a word to hear it. When the optional
// per-sound provider is on, a red/amber sound shows its short tip (v/w, z/j, th ...).
import { AlertTriangle, Check, Minus } from 'lucide-react';
import type { PronWord } from '@/lib/api';
import { useT } from '@/lib/i18n';

const LOOK = [
  { cls: 'border-mint/50 bg-mint/10 text-mint', line: '', Icon: Check },
  { cls: 'border-amber/60 bg-amber/10 text-amber', line: 'underline decoration-dashed underline-offset-4', Icon: Minus },
  { cls: 'border-rose/50 bg-rose/10 text-rose', line: 'underline decoration-wavy underline-offset-4', Icon: AlertTriangle },
] as const;

export interface PronLabels { clear: string; unclear: string; missed: string; }

export function PronWords({ words, labels, onPlay, big = false }: { words: PronWord[]; labels: PronLabels; onPlay?: (w: string) => void; big?: boolean }) {
  const t = useT();
  const name = [labels.clear, labels.unclear, labels.missed];
  const tips = words.flatMap((w) => (w.sounds ?? []).filter((s) => s.hint).map((s) => ({ w: w.w, ph: s.ph, hint: s.hint! }))).slice(0, 2);
  return (
    <div data-pron-words className="space-y-2">
      <div className="flex flex-wrap justify-center gap-1.5" aria-label={t('pron.wordByWord')}>
        {words.map((w, i) => {
          const k = LOOK[w.s] ?? LOOK[0];
          return (
            <button key={i} type="button" data-pron-s={w.s} onClick={() => onPlay?.(w.w)} aria-label={`${w.w}: ${name[w.s] ?? name[0]}`}
              className={`inline-flex items-center gap-1 ${big ? 'min-h-[48px] px-3 text-[19px]' : 'min-h-[40px] px-2.5 text-[15px]'} rounded-xl border-2 font-display font-bold ${k.cls}`}>
              <k.Icon size={big ? 15 : 13} aria-hidden strokeWidth={3} /><span className={k.line}>{w.w}</span>
            </button>
          );
        })}
      </div>
      <div className="flex justify-center gap-4 text-[12px] font-bold text-muted">
        {LOOK.map((k, i) => <span key={i} className="inline-flex items-center gap-1"><k.Icon size={12} aria-hidden className={k.cls.split(' ').pop()} />{name[i]}</span>)}
      </div>
      {tips.map((t, i) => <p key={i} className="text-[14px] text-muted text-center leading-snug"><b className="text-ink">{t.w}</b> · {t.hint}</p>)}
    </div>
  );
}

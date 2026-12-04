// Pieces shared by the identity, privacy, voice and profile screens only.
import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { spring } from '@/components/ui';
import { CORRECTION_MODES, avatarById } from '@/lib/data';
import { haptic, type CorrectionMode } from '@/lib/store';

/** Community avatar: the username's first letter on the avatar's gradient (colours come from AVATARS, never a photo). */
export function Avatar({ id, name, size = 48, ring = false }: { id: string; name: string; size?: number; ring?: boolean }) {
  const a = avatarById(id);
  const letter = (name.trim()[0] || '?').toUpperCase();
  return (
    <span aria-hidden className={`inline-grid place-items-center rounded-full shrink-0 border-2 p-[2px] ${ring ? 'border-cyan' : 'border-transparent'}`}>
      <span className="rounded-full grid place-items-center font-display font-extrabold text-white" style={{ width: size, height: size, fontSize: Math.round(size * 0.42), background: `linear-gradient(135deg, ${a.from}, ${a.to})` }}>{letter}</span>
    </span>
  );
}

/** Pick-one list for when the tutor brings up mistakes. */
export function CorrectionList({ value, onChange, label = 'Correction preference', text }: { value: CorrectionMode; onChange: (v: CorrectionMode) => void; label?: string; text?: (id: CorrectionMode) => { label: string; sub: string } }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-col gap-2">
      {CORRECTION_MODES.map((m) => {
        const on = m.id === value;
        return (
          <motion.button key={m.id} role="radio" aria-checked={on} whileTap={{ scale: 0.98 }} transition={spring} onClick={() => { haptic(); onChange(m.id); }}
            className={`w-full min-h-[60px] rounded-[20px] px-4 py-3 flex items-center gap-3 text-left border-2 transition-colors ${on ? 'bg-surface border-cyan shadow-sm' : 'bg-ink/[0.03] border-ink/10'}`}>
            <span className="flex-1 min-w-0">
              <span className={`block text-[15px] font-semibold ${on ? 'text-cyan' : 'text-ink'}`}>{text ? text(m.id).label : m.label}</span>
              <span className="block text-[12px] text-muted">{text ? text(m.id).sub : m.sub}</span>
            </span>
            <span className={`w-6 h-6 rounded-full grid place-items-center shrink-0 ${on ? 'bg-cyan text-white' : 'border-2 border-ink/20'}`}>{on && <Check size={14} strokeWidth={3} />}</span>
          </motion.button>
        );
      })}
    </div>
  );
}

export const correctionLabel = (id: CorrectionMode) => CORRECTION_MODES.find((m) => m.id === id)?.label ?? 'After I finish';

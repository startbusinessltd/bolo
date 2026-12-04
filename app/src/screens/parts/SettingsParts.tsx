// Building blocks shared by Profile and Settings: section label, setting rows, row card, switch row, segmented control,
// and the small label helpers for correction modes and reminder times.
import { motion } from 'framer-motion';
import { ChevronRight, ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import { Toggle, item } from '@/components/ui';
import { haptic, type CorrectionMode, type Settings } from '@/lib/store';
import { translate, type Key, type UiLang } from '@/lib/i18n';

/** Section label above a group of setting cards. */
export const Group = ({ children }: { children: string }) => <motion.h2 variants={item} className="eyebrow px-1 mt-3 -mb-0.5">{children}</motion.h2>;

/** Settings row: a tinted round icon, a bold title and a muted one-line description. On its own it is a white card;
 *  inside a <RowCard> (`flat`) it is a plain row and the card draws the dividers. */
export function Row({ icon, tint = 'bg-cyan/10 text-cyan', title, sub, onClick, right, flat = false, testId }: { icon: ReactNode; tint?: string; title: ReactNode; sub?: ReactNode; onClick?: () => void; right?: ReactNode; flat?: boolean; testId?: string }) {
  const body = (
    <>
      <span className={`w-11 h-11 rounded-full grid place-items-center shrink-0 overflow-hidden ${tint}`}>{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block font-display font-extrabold text-[15px] leading-tight">{title}</span>
        {sub && <span className="block text-[13px] text-muted leading-snug mt-0.5">{sub}</span>}
      </span>
      {right ?? (onClick ? <ChevronRight size={20} className="text-dim shrink-0" aria-hidden /> : null)}
    </>
  );
  const cls = flat
    ? 'w-full min-h-[68px] px-4 py-3 flex items-center gap-3.5 text-left'
    : 'glass rounded-[22px] w-full min-h-[72px] px-4 py-3 flex items-center gap-3.5 text-left';
  const el = onClick ? <motion.button whileTap={{ scale: 0.98 }} onClick={onClick} className={cls} data-testid={testId}>{body}</motion.button> : <div className={cls} data-testid={testId}>{body}</div>;
  return flat ? el : <motion.div variants={item}>{el}</motion.div>;
}

/** One white card holding several flat rows, separated by hairline dividers (as in the design's settings list). */
export const RowCard = ({ children }: { children: ReactNode }) => (
  <motion.div variants={item}>
    <div className="glass rounded-[24px] overflow-hidden divide-y divide-line/10">{children}</div>
  </motion.div>
);

/** A flat row that opens a web page in the system browser. */
export function LinkRow({ icon, tint, title, sub, href }: { icon: ReactNode; tint: string; title: string; sub: string; href: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="w-full min-h-[68px] px-4 py-3 flex items-center gap-3.5 text-left">
      <span className={`w-11 h-11 rounded-full grid place-items-center shrink-0 ${tint}`}>{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block font-display font-extrabold text-[15px] leading-tight">{title}</span>
        <span className="block text-[13px] text-muted leading-snug mt-0.5">{sub}</span>
      </span>
      <ExternalLink size={18} className="text-dim shrink-0" aria-hidden />
    </a>
  );
}

export function SwitchRow({ icon, tint, label, sub, on, onChange }: { icon: ReactNode; tint?: string; label: string; sub: string; on: boolean; onChange: (v: boolean) => void }) {
  return <Row flat icon={icon} tint={tint} title={label} sub={sub} right={<Toggle on={on} onChange={onChange} label={label} />} />;
}

/** Pill segmented control in a tinted track; the chosen option is a solid block. */
export function Seg<T extends string>({ value, options, onChange, label, solid = 'grad-btn' }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string; solid?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 p-1 rounded-[16px] bg-surface2">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} role="radio" aria-checked={on} onClick={() => { haptic(); onChange(o.value); }}
            className={`flex-1 min-h-[44px] rounded-[12px] font-display font-extrabold text-[14px] transition-colors ${on ? solid : 'text-muted'}`}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export const STYLE_HINT: Record<Settings['correctionStyle'], Key> = {
  gentle: 'profile.style.gentleHint',
  balanced: 'profile.style.balancedHint',
  strict: 'profile.style.strictHint',
};
/** Correction modes in the app language (the list itself lives in lib/data). */
export const CORR_TEXT: Record<CorrectionMode, [Key, Key]> = {
  immediate: ['profile.corr.immediate', 'profile.corr.immediateSub'],
  after: ['profile.corr.after', 'profile.corr.afterSub'],
  important: ['profile.corr.important', 'profile.corr.importantSub'],
  summary: ['profile.corr.summary', 'profile.corr.summarySub'],
};

/** Reminder times offered (tap only). Quiet hours 22:00-07:00; a minor: nothing after 20:30. */
export const REMIND_TIMES = ['07:00', '08:00', '09:00', '12:00', '13:00', '17:00', '18:00', '19:00', '20:00', '21:00', '21:30'];
export const REMIND_TIMES_MINOR = ['07:00', '08:00', '09:00', '12:00', '13:00', '17:00', '18:00', '19:00', '20:00', '20:30'];
/** "19:00" -> "7:00 PM" / "शाम 7:00". */
export function clockLabel(time: string, lang: UiLang): string {
  const [h, m] = time.split(':').map(Number);
  const t = `${h % 12 || 12}:${String(m).padStart(2, '0')}`;
  return translate(lang, h < 12 ? 'reminders.am' : h < 17 ? 'reminders.noon' : 'reminders.pm', { t });
}
/** "2026-12-03" -> "3 Dec" in the app language (the day as written, no time-zone shift). */
export function dayLabel(day: string, lang: UiLang): string {
  const d = new Date(`${day}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

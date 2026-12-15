// Shared bits for the Explore / Play screens: icon lookup and small token-based building blocks.
import { motion } from 'framer-motion';
import { BedDouble, Briefcase, ChevronLeft, CircleHelp, Coffee, Crown, GraduationCap, Handshake, Heart, Link2, MessagesSquare, Phone, Plane, Presentation, ShoppingBag, Signpost, Sparkles, Stethoscope, Swords, Users, Wind, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Img, Pill, spring } from '@/components/ui';
import { PLAY_BUILD } from '@/lib/config';
import { useT } from '@/lib/i18n';
import { haptic } from '@/lib/store';

const ICONS: Record<string, LucideIcon> = { Briefcase, Plane, Stethoscope, Handshake, Coffee, BedDouble, Presentation, Heart, Link2, HelpCircle: CircleHelp, Wind, Swords, GraduationCap, Phone, ShoppingBag, Signpost, Users, MessagesSquare };
/** lucide icon for a catalogue `icon` string (falls back to Sparkles). */
export const iconFor = (name: string): LucideIcon => ICONS[name] ?? Sparkles;

/** Small "Pro preview" pill on Pro items. Nothing is locked (payments are not live), so there is no lock; hidden entirely in the Play build. */
export function LockBadge() {
  const t = useT();
  if (PLAY_BUILD) return null;
  return <span title={t('expx.proTitle')} className="rounded-full bg-surface shadow-sm"><Pill tone="amber" icon={<Crown size={13} aria-hidden />}>{t('tutor.proPreview')}</Pill></span>;
}

/** Sentence-case section heading used above a group of cards. */
export function SectionTitle({ children, aside, className = '' }: { children: ReactNode; aside?: ReactNode; className?: string }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 mb-3 ${className}`}>
      <h2 className="font-display font-bold text-[16px] leading-tight">{children}</h2>
      {aside && <span className="text-[13px] text-muted shrink-0">{aside}</span>}
    </div>
  );
}

/** Numbered solid-accent circle for step / mission / choice rows. */
export function NumDot({ n, size = 28 }: { n: ReactNode; size?: number }) {
  return <span className="grad-btn rounded-full grid place-items-center font-display font-bold tabular-nums shrink-0" style={{ width: size, height: size, fontSize: size * 0.46 }}>{n}</span>;
}

/** Right-aligned speaker tag on a game row: accent outline for the learner, neutral for Bolo. */
export function WhoTag({ who }: { who: 'you' | 'ai' }) {
  const t = useT();
  return <span className={`shrink-0 h-6 px-2.5 rounded-full inline-flex items-center text-[12px] font-semibold ${who === 'you' ? 'text-cyan border border-cyan/60' : 'text-muted bg-ink/5 hairline'}`}>{who === 'you' ? t('expx.you') : 'Bolo'}</span>;   // i18n-ok: brand name
}

/** Small muted caption label that sits above a value inside a card. */
export function Caption({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`text-[13px] text-muted ${className}`}>{children}</div>;
}

// ------------------------------------------------------------------ photo cards (Explore, Scenario, Companion, Story)

type Tone = 'cyan' | 'mint' | 'amber' | 'rose';
const SOFT: Record<Tone, string> = { cyan: 'bg-cyan/10 text-cyan', mint: 'bg-mint/15 text-mint', amber: 'bg-amber/15 text-amber', rose: 'bg-rose/10 text-rose' };
// Tag text on a dark photo fade: the light accent reads better than the deep blue.
const ON_PHOTO: Record<Tone, string> = { cyan: 'text-violet', mint: 'text-mint', amber: 'text-amber', rose: 'text-rose' };

/** Small tinted tag chip (e.g. a level or a duration). */
export function TagChip({ children, tone = 'cyan', icon }: { children: ReactNode; tone?: Tone; icon?: ReactNode }) {
  return <span className={`inline-flex items-center gap-1 h-6 px-2.5 rounded-full text-[12px] font-bold whitespace-nowrap ${SOFT[tone]}`}>{icon}{children}</span>;
}

/** Small "Pro" badge that sits on top of a photo. Honest wording: it is open for free for now. Hidden in the Play build. */
export function ProBadge() {
  const t = useT();
  if (PLAY_BUILD) return null;
  return <span role="img" aria-label={t('expx.proTitle')} title={t('expx.proTitle')} className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-surface text-amber text-[10.5px] font-extrabold tracking-wide shadow-sm"><Crown size={11} strokeWidth={2.6} aria-hidden />PRO</span>;
}

/** Lesson card: photo on top, then title, subtitle and small tinted tag chips. Used in horizontal scrollers and grids. */
export function LessonCard({ image, title, subtitle, tags, pro, onClick, className = '' }: { image?: string; title: string; subtitle?: ReactNode; tags?: ReactNode; pro?: boolean; onClick: () => void; className?: string }) {
  return (
    <motion.button type="button" whileTap={{ scale: 0.97 }} transition={spring} onClick={() => { haptic(); onClick(); }}
      className={`glass rounded-[24px] p-2 pb-3.5 flex flex-col text-left ${className}`}>
      <span className="relative block w-full h-[118px] rounded-[18px] overflow-hidden bg-cyan/10">
        <Img src={image} className="absolute inset-0 w-full h-full object-cover" />
        {pro && <span className="absolute top-2 right-2"><ProBadge /></span>}
      </span>
      <span className="block px-1.5 mt-3 font-display font-bold text-[15px] leading-tight line-clamp-2">{title}</span>
      {subtitle && <span className="block px-1.5 mt-1 text-[13px] text-muted line-clamp-2">{subtitle}</span>}
      {tags && <span className="flex flex-wrap gap-1.5 px-1.5 mt-2.5">{tags}</span>}
    </motion.button>
  );
}

/** Full-bleed photo tile with a dark bottom fade, a type tag top-left and white text at the bottom. */
export function PhotoTile({ image, tag, tone = 'cyan', icon, title, meta, pro, onClick, className = '', imgClass = '', children }: {
  image?: string; tag: string; tone?: Tone; icon?: ReactNode; title: ReactNode; meta?: ReactNode; pro?: boolean; onClick: () => void; className?: string; imgClass?: string; children?: ReactNode;
}) {
  return (
    <motion.button type="button" whileTap={{ scale: 0.97 }} transition={spring} onClick={() => { haptic(); onClick(); }}
      className={`relative isolate overflow-hidden rounded-[24px] grad-btn text-white text-left flex flex-col justify-end p-3.5 shadow-[var(--card-shadow)] ${className}`}>
      <Img src={image} className={`absolute inset-0 -z-20 w-full h-full object-cover ${imgClass}`} />
      <span aria-hidden className="absolute inset-0 -z-10" style={{ background: 'linear-gradient(180deg, rgb(0 0 0 / 0) 30%, rgb(0 0 0 / 0.78) 100%)' }} />
      <span className={`absolute top-3 left-3 inline-flex items-center gap-1 h-6 px-2.5 rounded-full bg-black/55 text-[10.5px] font-extrabold tracking-[0.06em] uppercase ${ON_PHOTO[tone]}`}>{icon}{tag}</span>
      {pro && <span className="absolute top-3 right-3"><ProBadge /></span>}
      <span className="block font-display font-extrabold text-[16px] leading-tight">{title}</span>
      {meta && <span className="block mt-1 text-[12px] font-semibold text-white/80 truncate">{meta}</span>}
      {children}
    </motion.button>
  );
}

/** Full-bleed photo header that fades into the page, with a floating back button and the title at the bottom. */
export function HeroPhoto({ image, alt = '', height = 300, onBack, right, children, imgClass = '' }: { image?: string; alt?: string; height?: number; onBack: () => void; right?: ReactNode; children: ReactNode; imgClass?: string }) {
  const t = useT();
  return (
    <div className="relative overflow-hidden bg-cyan/15" style={{ height, marginTop: 'calc(-1 * max(20px, env(safe-area-inset-top)))' }}>
      <Img src={image} alt={alt} className={`absolute inset-0 w-full h-full object-cover ${imgClass}`} />
      <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgb(0 0 0 / 0.35) 0%, rgb(0 0 0 / 0) 26%, rgb(var(--bg) / 0) 48%, rgb(var(--bg) / 0.85) 80%, rgb(var(--bg)) 100%)' }} />
      <div className="absolute left-5 right-5 flex items-center justify-between gap-3" style={{ top: 'max(14px, env(safe-area-inset-top))' }}>
        <motion.button type="button" aria-label={t('timeline.back')} title={t('timeline.back')} whileTap={{ scale: 0.9 }} transition={spring} onClick={() => { haptic(); onBack(); }}
          className="w-11 h-11 rounded-[14px] grid place-items-center bg-black/40 text-white backdrop-blur-sm shrink-0"><ChevronLeft size={22} /></motion.button>
        {right}
      </div>
      <div className="absolute left-5 right-5 bottom-3">{children}</div>
    </div>
  );
}

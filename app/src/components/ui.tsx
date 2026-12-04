// Shared UI kit. Every screen composes these; do not restyle them per screen.
import { AnimatePresence, motion, useIsPresent, useSpring, useTransform, type HTMLMotionProps } from 'framer-motion';
import { ChevronLeft, Compass, Gamepad2, Home, Mic, Minus, PhoneCall, Plus, User } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { micLevel } from '@/lib/voice';
import { haptic, useStore } from '@/lib/store';
import { translate, uiLangFor, type Key } from '@/lib/i18n';

/** Labels for the shared chrome (Back, bottom nav) in the app language. Does not claim <html lang>: the screen around it decides that. */
function useChromeT() {
  const lang = uiLangFor(useStore((s) => s.explainLang));
  return (key: Key, params?: Record<string, string | number>) => translate(lang, key, params);
}
import { companionById } from '@/lib/data';

export const spring = { type: 'spring', stiffness: 380, damping: 30 } as const;
export const fadeUp = { initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] } } as const;
/** Parent/child variants for staggered lists: <motion.div variants={stagger} initial="hidden" animate="show"> + children variants={item} */
export const stagger = { hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } } };
export const item = { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] } } };

/** The setup steps after sign-in, in order (the app reopens at the one that was reached; Back walks this list). */
/** Setup before Home (Phase 2: three taps, then the first talk with Kai). Level check, tutor, call times, name and the
 *  community identity are asked later, when first needed (see screens/parts/LaterNudge.tsx and the Connect tab). */
export const ONBOARD_ROUTES = ['/language', '/goal', '/permission'];

/**
 * Back from a screen. Normally one step in the history; when this screen is the first entry (the app was reopened
 * straight onto it) the arrow still leads somewhere: the previous setup step, else Home.
 */
export function goBack(navigate: NavigateFunction) {
  if ((window.history.state as { idx?: number } | null)?.idx) return navigate(-1);
  const at = ONBOARD_ROUTES.indexOf(window.location.pathname);
  navigate(at > 0 ? ONBOARD_ROUTES[at - 1] : at === 0 ? '/welcome' : '/home', { replace: true });
}

/**
 * Show the sign-in screen after a sign-out, with nothing of the signed-out person behind it: the history is wound
 * back to its first entry, which becomes `/login`. Back then leaves the app instead of flashing the same screen.
 */
export function goToLogin(navigate: NavigateFunction) {
  const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  if (idx <= 0) return navigate('/login', { replace: true });
  let done = false;
  const land = () => { if (done) return; done = true; window.removeEventListener('popstate', land); navigate('/login', { replace: true }); };
  window.addEventListener('popstate', land);
  window.setTimeout(land, 400);   // the history did not move (should not happen): still end on the sign-in screen
  navigate(-idx);
}

/** Full-height screen wrapper with page transition, safe areas and optional header/footer/nav. */
export function Screen({ children, footer, nav = false, back = false, title, right, scroll = true, className = '', pad = true }: {
  children: ReactNode; footer?: ReactNode; nav?: boolean; back?: boolean | (() => void); title?: ReactNode; right?: ReactNode; scroll?: boolean; className?: string; pad?: boolean;
}) {
  const navigate = useNavigate();
  const tc = useChromeT();
  // The next screen mounts at once (no "wait" mode: its exit could hang and leave an empty screen); the leaving one
  // fades out underneath and can no longer be tapped.
  const present = useIsPresent();
  return (
    <motion.main initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8, transitionEnd: { display: 'none' } }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      style={{ zIndex: present ? 1 : 0, pointerEvents: present ? undefined : 'none' }} aria-hidden={present ? undefined : true} className={`absolute inset-0 flex flex-col ${className}`}>
      {(back || title || right) && (
        <header className="flex items-center gap-2 px-4 pt-[max(14px,env(safe-area-inset-top))] pb-2 min-h-[56px] shrink-0">
          {back && <IconButton label={tc('welcome.back')} onClick={() => (typeof back === 'function' ? back() : goBack(navigate))}><ChevronLeft size={22} /></IconButton>}
          <div className="flex-1 min-w-0 font-display font-semibold text-lg truncate">{title}</div>
          {right}
        </header>
      )}
      {/* With the floating nav, the content keeps 86 px + the safe area free at the bottom so nothing sits behind it. */}
      <div className={`flex-1 min-h-0 ${scroll ? 'overflow-y-auto no-scrollbar' : 'overflow-hidden'} ${pad ? 'px-5' : ''} ${back || title || right ? '' : 'pt-[max(20px,env(safe-area-inset-top))]'} ${nav && !footer ? 'pb-[calc(96px+env(safe-area-inset-bottom))]' : ''}`}>{children}</div>
      {footer && <div className={`shrink-0 px-5 pt-3 ${nav ? 'pb-[calc(92px+env(safe-area-inset-bottom))]' : 'pb-[max(18px,env(safe-area-inset-bottom))]'}`}>{footer}</div>}
      {/* `nav` only keeps room at the bottom: the nav itself is drawn once by App, outside the page transition, so it never blinks or moves between tabs. */}
    </motion.main>
  );
}

export function Button({ children, variant = 'primary', icon, className = '', disabled, ...rest }: { variant?: 'primary' | 'ghost' | 'soft' | 'danger'; icon?: ReactNode } & HTMLMotionProps<'button'>) {
  const styles = { primary: 'grad-btn lip font-bold transition-[transform,box-shadow] duration-75', ghost: 'border border-ink/25 bg-transparent text-ink font-semibold', soft: 'bg-cyan/15 text-cyan font-semibold', danger: 'bg-rose/90 text-white font-semibold' }[variant];
  // The primary button presses down onto its lip (CSS :active); a framer scale would overwrite that transform.
  return (
    <motion.button whileTap={disabled || variant === 'primary' ? undefined : { scale: 0.97 }} transition={spring} disabled={disabled} onPointerDown={() => haptic()} className={`w-full min-h-[56px] rounded-full px-6 flex items-center justify-center gap-2 font-display text-[16px] ${styles} ${disabled ? 'opacity-40 cursor-not-allowed' : ''} ${className}`} {...rest}>
      {icon}{children as ReactNode}
    </motion.button>
  );
}

export function IconButton({ children, label, onClick, active = false, size = 44, className = '' }: { children: ReactNode; label: string; onClick?: () => void; active?: boolean; size?: number; className?: string }) {
  return (
    <motion.button aria-label={label} title={label} whileTap={{ scale: 0.9 }} transition={spring} onClick={() => { haptic(); onClick?.(); }} className={`grid place-items-center rounded-full hairline shrink-0 ${active ? 'bg-cyan/20 text-cyan' : 'bg-ink/5 text-ink'} ${className}`} style={{ width: size, height: size }}>
      {children}
    </motion.button>
  );
}

export function Chip({ children, active = false, onClick, icon, className = '' }: { children: ReactNode; active?: boolean; onClick?: () => void; icon?: ReactNode; className?: string }) {
  return (
    <motion.button whileTap={{ scale: 0.95 }} transition={spring} onClick={() => { haptic(); onClick?.(); }} aria-pressed={active}
      className={`min-h-[44px] px-4 rounded-full inline-flex items-center gap-2 text-[14px] font-medium transition-colors ${active ? 'bg-ink text-bg border border-ink font-semibold' : 'bg-transparent text-ink/85 border border-ink/15'} ${className}`}>
      {icon}{children}
    </motion.button>
  );
}

export function Card({ children, className = '', onClick, glow = false, ...rest }: { children: ReactNode; className?: string; onClick?: () => void; glow?: boolean } & Omit<HTMLMotionProps<'div'>, 'children' | 'onClick'>) {
  return (
    <motion.div {...rest} onClick={onClick ? () => { haptic(); onClick(); } : undefined} whileTap={onClick ? { scale: 0.98 } : undefined} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}
      className={`glass rounded-xl3 p-4 ${glow ? '!border-cyan/60' : ''} ${onClick ? 'cursor-pointer' : ''} ${className}`}>
      {children}
    </motion.div>
  );
}

/** Circular score / progress ring. `value` 0–100. */
export function Ring({ value, size = 72, stroke = 7, color = 'rgb(var(--cyan))', children, label }: { value: number; size?: number; stroke?: number; color?: string; children?: ReactNode; label?: string }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="relative" style={{ width: size, height: size }} role="img" aria-label={`${label ?? 'progress'} ${Math.round(value)}%`}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--line) / 0.1)" strokeWidth={stroke} />
          <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - Math.max(0, Math.min(100, value)) / 100) }} transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1], delay: 0.15 }} />
        </svg>
        <div className="absolute inset-0 grid place-items-center font-display font-semibold" style={{ fontSize: size * 0.28 }}>{children ?? <CountUp to={Math.round(value)} />}</div>
      </div>
      {label && <div className="text-[12px] text-muted">{label}</div>}
    </div>
  );
}

export function CountUp({ to, duration = 1, suffix = '' }: { to: number; duration?: number; suffix?: string }) {
  const [n, setN] = useState(0);
  useEffect(() => { let raf = 0; const t0 = performance.now(); const tick = (t: number) => { const p = Math.min(1, (t - t0) / (duration * 1000)); setN(Math.round(to * (1 - Math.pow(1 - p, 3)))); if (p < 1) raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf); }, [to, duration]);
  return <span className="tabular-nums">{n}{suffix}</span>;
}

export function Bar({ value, color, className = '' }: { value: number; color?: string; className?: string }) {
  return (
    <div className={`h-2 rounded-full bg-ink/10 overflow-hidden ${className}`} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <motion.div className="h-full rounded-full" style={{ background: color ?? 'rgb(var(--cyan))' }} initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(100, value))}%` }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    // the button is the 44 px touch target; the 52×32 track inside it is what is drawn
    <button role="switch" aria-checked={on} aria-label={label} onClick={() => { haptic(); onChange(!on); }} className="w-[52px] h-[44px] shrink-0 grid place-items-center">
      <span className={`relative block w-[52px] h-[32px] rounded-full transition-colors ${on ? 'bg-cyan' : 'bg-ink/15'}`}>
        <motion.span layout transition={spring} className="absolute top-[3px] w-[26px] h-[26px] rounded-full bg-white shadow" style={{ left: on ? 23 : 3 }} />
      </span>
    </button>
  );
}

export function Stepper({ value, onChange, min = 0, max = 99, step = 1, suffix = '' }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; suffix?: string }) {
  return (
    <div className="flex items-center gap-3">
      <IconButton label="Decrease" onClick={() => onChange(Math.max(min, value - step))}><Minus size={18} /></IconButton>
      <div className="min-w-[72px] text-center font-display font-semibold text-xl tabular-nums">{value}{suffix}</div>
      <IconButton label="Increase" onClick={() => onChange(Math.min(max, value + step))}><Plus size={18} /></IconButton>
    </div>
  );
}

/** Segmented control (replaces radio/text inputs). */
export function Segmented<T extends string | number>({ options, value, onChange, id }: { options: { value: T; label: ReactNode; sub?: string }[]; value: T; onChange: (v: T) => void; id: string }) {
  return (
    <div className="glass rounded-xl2 p-1 flex gap-1" role="radiogroup">
      {options.map((o) => (
        <button key={String(o.value)} role="radio" aria-checked={o.value === value} onClick={() => { haptic(); onChange(o.value); }} className="relative flex-1 min-h-[48px] rounded-2xl px-2 py-1.5 text-center">
          {/* No shared layoutId here: a layoutId inside a leaving screen kept its exit from ever finishing. */}
          {o.value === value && <motion.span key={`seg-${id}`} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={spring} className="absolute inset-0 rounded-2xl bg-cyan/15 border border-cyan/50" />}
          <span className={`relative block text-[14px] font-medium ${o.value === value ? 'text-cyan' : 'text-ink/80'}`}>{o.label}</span>
          {o.sub && <span className="relative block text-[12px] text-muted">{o.sub}</span>}
        </button>
      ))}
    </div>
  );
}

/** Slider driven by pointer (no keyboard needed, but arrow keys work). */
export function Slider({ value, min, max, step = 0.1, onChange, label }: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; label: string }) {
  return <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full h-11 accent-[rgb(var(--cyan))]" />;
}

/**
 * Bottom sheet with drag-to-dismiss. Drawn on the app stage (a portal), above the shared bottom nav; it slides away by
 * itself when its screen is leaving, so it never stays over the next screen.
 */
export function Sheet({ open, onClose, children, title }: { open: boolean; onClose: () => void; children: ReactNode; title?: string }) {
  const routePresent = useIsPresent();
  const stage = typeof document !== 'undefined' ? document.getElementById('stage') : null;
  // Escape (a keyboard, a TV remote, a screen reader) closes the sheet too, like a tap on the dimmed backdrop
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  const sheet = (
    <AnimatePresence>
      {open && routePresent && (
        <>
          <motion.div aria-hidden className="absolute inset-0 z-40 bg-black/55" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div role="dialog" aria-modal="true" aria-label={title} className="absolute left-0 right-0 bottom-0 z-50 rounded-t-[28px] bg-surface border-t border-ink/10 px-5 pt-3 pb-[max(20px,env(safe-area-inset-bottom))] max-h-[86%] overflow-y-auto no-scrollbar shadow-[0_-20px_60px_rgb(0_0_0/0.5)]"
            initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 320, damping: 34 }} drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.6 }} onDragEnd={(_, i) => { if (i.offset.y > 120 || i.velocity.y > 600) onClose(); }}>
            <div className="w-10 h-1.5 rounded-full bg-ink/20 mx-auto mb-4" />
            {title && <div className="text-[13px] font-semibold text-cyan mb-2">{title}</div>}
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
  return stage ? createPortal(sheet, stage) : sheet;
}

/** Live waveform bars. Pass a 0..1 MotionValue (defaults to the mic level). */
export function Wave({ bars = 28, height = 44, level = micLevel, color }: { bars?: number; height?: number; level?: typeof micLevel; color?: string }) {
  const s = useSpring(level, { stiffness: 300, damping: 20 });
  return (
    <div className="flex items-center justify-center gap-[3px]" style={{ height }} aria-hidden>
      {Array.from({ length: bars }, (_, i) => <WaveBar key={i} i={i} n={bars} s={s} h={height} color={color} />)}
    </div>
  );
}
function WaveBar({ i, n, s, h, color }: { i: number; n: number; s: ReturnType<typeof useSpring>; h: number; color?: string }) {
  const shape = 0.35 + 0.65 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.45 + 1)) * (1 - Math.abs(i - n / 2) / n);
  const height = useTransform(s, (v: number) => 4 + v * h * shape);
  return <motion.span className="w-[3px] rounded-full" style={{ height, background: color ?? 'rgb(var(--cyan))' }} />;
}

export function Dots({ count, active }: { count: number; active: number }) {
  return <div className="flex gap-1.5 justify-center" aria-hidden>{Array.from({ length: count }, (_, i) => <motion.span key={i} layout transition={spring} className={`h-1.5 rounded-full ${i === active ? 'w-5 bg-cyan' : 'w-1.5 bg-ink/20'}`} />)}</div>;
}

export function Eyebrow({ children, className = '' }: { children: ReactNode; className?: string }) { return <div className={`eyebrow ${className}`}>{children}</div>; }

export function Skeleton({ className = '' }: { className?: string }) { return <div className={`rounded-2xl bg-ink/10 animate-pulse ${className}`} />; }

export function EmptyState({ icon, title, action, onAction }: { icon: ReactNode; title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="flex flex-col items-center text-center gap-4 py-12">
      <div className="w-16 h-16 rounded-full grid place-items-center bg-cyan/10 text-cyan hairline">{icon}</div>
      <p className="text-muted max-w-[240px]">{title}</p>
      {action && <Button variant="soft" className="!w-auto" onClick={onAction}>{action}</Button>}
    </div>
  );
}

/** The tabs. `label` is a locale key (Phase 2: the Call tab is now "Connect" / "लोगों से बात"; for a 13-17 account it holds the Kai call). */
export const TABS: { to: string; label: Key; Icon: typeof Home }[] = [{ to: '/home', label: 'nav.home', Icon: Home }, { to: '/explore', label: 'nav.explore', Icon: Compass }, { to: '/tutor', label: 'nav.tutor', Icon: Mic }, { to: '/community', label: 'nav.connect', Icon: PhoneCall }, { to: '/games', label: 'nav.games', Icon: Gamepad2 }, { to: '/profile', label: 'nav.profile', Icon: User }];
/** The tab each route belongs to (first path segment → tab), so a sub-screen keeps its parent tab lit. */
const TAB_OF: Record<string, string> = {
  home: '/home', learn: '/home', explore: '/explore', plan: '/home', progress: '/home', vocab: '/home', timeline: '/home', galaxy: '/home',
  tutor: '/tutor', live: '/tutor', recap: '/tutor', voices: '/tutor', companion: '/tutor', scenario: '/tutor', story: '/tutor',
  community: '/community',
  games: '/games', quiz: '/games', game: '/games', leaderboard: '/games', rewards: '/games',
  profile: '/profile', privacy: '/profile', identity: '/profile', membership: '/profile',
};
/** The tabs inside the floating pill; Tutor has its own round "Talk to Kai" button beside it. */
const PILL_TABS = TABS.filter((t) => t.to !== '/tutor');
const NAV_SHADOW = '0 12px 30px rgba(0,0,0,.45)';
/** Floating bottom nav: a pill of tabs plus the round Kai button, over the bottom of the screen. */
export function BottomNav() {
  const { pathname } = useLocation(); const navigate = useNavigate();
  const current = TAB_OF[pathname.split('/')[1] || ''];
  const onTutor = current === '/tutor';
  const tc = useChromeT();
  const tutorName = companionById(useStore((st) => st.companionId)).name;
  const minor = useStore((st) => st.ageGate && st.ageBand === '13-17');   // a 13-17 account: that tab only holds the call with the tutor
  return (
    <nav className="absolute inset-x-0 bottom-0 z-30 flex items-center gap-[10px] px-[14px] pt-[6px] pb-[max(18px,env(safe-area-inset-bottom))] pointer-events-none" aria-label={tc('nav.main')}>
      <div className="pointer-events-auto flex-1 h-[62px] p-[5px] rounded-[31px] bg-surface border border-ink/10 flex" style={{ boxShadow: NAV_SHADOW }}>
        {PILL_TABS.map(({ to, label, Icon }) => {
          const on = current === to;
          return (
            <button key={to} onClick={() => { haptic(); navigate(to); }} aria-current={on ? 'page' : undefined}
              className={`flex-1 h-full rounded-[26px] flex flex-col items-center justify-center gap-[3px] transition-colors duration-200 ${on ? 'bg-cyan/15 text-[rgb(var(--nav-on))]' : 'bg-transparent text-dim'}`}>
              <Icon size={22} strokeWidth={on ? 2.4 : 2} fill={on ? 'currentColor' : 'none'} fillOpacity={on ? 0.25 : undefined} />
              <span className="text-[11px] font-bold leading-none whitespace-nowrap">{minor && to === '/community' ? tc('nav.connectTeen', { name: tutorName }) : tc(label)}</span>
            </button>
          );
        })}
      </div>
      <motion.button whileTap={{ scale: 0.94 }} transition={spring} onClick={() => { haptic(); navigate('/tutor'); }} aria-label={tc('nav.talkTo', { name: tutorName })} aria-current={onTutor ? 'page' : undefined}
        className="pointer-events-auto shrink-0 w-[62px] h-[62px] rounded-full grid place-items-center text-white"
        style={{ background: 'radial-gradient(circle at 32% 26%, #CFE6FF 0%, #6FA8FF 30%, #3468F5 65%, #1C3FB8 100%)', boxShadow: `0 0 0 4px rgb(var(--bg)), ${NAV_SHADOW}` }}>
        <Mic size={26} />
      </motion.button>
    </nav>
  );
}

/** Quiet page backdrop: one soft accent glow at the top. Put once behind a screen's content. */
export function Aurora(_props: { hue?: [string, string] } = {}) {
  return (
    <div aria-hidden className="absolute inset-0 -z-10 overflow-hidden pointer-events-none">
      <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[620px] h-[420px] rounded-full" style={{ background: 'radial-gradient(closest-side, rgb(var(--cyan) / 0.12), transparent)' }} />
    </div>
  );
}

/** Screen heading: small muted lead line + big two-tone title. Wrap the accent word in <em>: <Title lead="Rest and recover">Your <em>sleep</em></Title> */
export function Title({ lead, children, className = '' }: { lead?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      {lead && <p className="text-[15px] text-muted mb-1">{lead}</p>}
      <h1 className="font-display font-extrabold text-[30px] leading-[1.1] tracking-tight [&_em]:not-italic [&_em]:text-cyan">{children}</h1>
    </div>
  );
}

/** Image with graceful fallback (renders nothing if the file is missing, so the parent's background shows). */
export function Img({ src, alt = '', className = '' }: { src?: string; alt?: string; className?: string }) {
  const [ok, setOk] = useState(true);
  if (!src || !ok) return null;
  return <img src={src} alt={alt} loading="lazy" draggable={false} onError={() => setOk(false)} className={className} />;
}

/**
 * Hero card with a photo that fades into the card colour.
 * `side="right"`: photo on the right, content on the left. `side="cover"`: full-bleed photo with a bottom fade.
 */
export function PhotoCard({ image, side = 'cover', children, className = '', onClick, minH = 180 }: { image?: string; side?: 'cover' | 'right'; children: ReactNode; className?: string; onClick?: () => void; minH?: number }) {
  return (
    <motion.div onClick={onClick ? () => { haptic(); onClick(); } : undefined} whileTap={onClick ? { scale: 0.985 } : undefined} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
      className={`relative overflow-hidden rounded-xl3 hairline bg-surface ${onClick ? 'cursor-pointer' : ''} ${className}`} style={{ minHeight: minH }}>
      {/* flat accent tint so the card still reads as a hero when the photo is missing */}
      <div aria-hidden className="absolute inset-0 bg-cyan/10" />
      <Img src={image} className={side === 'right' ? 'absolute top-0 right-0 h-full w-[62%] object-cover' : 'absolute inset-0 w-full h-full object-cover'} />
      <div aria-hidden className="absolute inset-0" style={{ background: side === 'right' ? 'linear-gradient(90deg, rgb(var(--surface)) 34%, rgb(var(--surface) / 0.55) 58%, transparent 90%)' : 'linear-gradient(180deg, rgb(var(--surface) / 0.05) 20%, rgb(var(--surface) / 0.7) 62%, rgb(var(--surface)) 100%)' }} />
      <div className="relative h-full p-4 flex flex-col justify-end" style={{ minHeight: minH }}>{children}</div>
    </motion.div>
  );
}

/** Decorative accent streak for a card corner (place inside a `relative overflow-hidden` card). */
export function Swoosh({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 200 120" className={`absolute right-0 bottom-0 w-[58%] pointer-events-none ${className}`} fill="none">
      <path d="M40 130 C 90 80, 140 70, 210 10" stroke="rgb(var(--cyan))" strokeOpacity="0.22" strokeWidth="8" strokeLinecap="round" />
    </svg>
  );
}

/** Round accent icon badge used at the top-left of metric cards. */
export function IconBadge({ children, size = 40, tone = 'solid' }: { children: ReactNode; size?: number; tone?: 'solid' | 'soft' }) {
  return <div className={`rounded-full grid place-items-center shrink-0 ${tone === 'solid' ? 'grad-btn' : 'bg-cyan/15 text-cyan'}`} style={{ width: size, height: size }}>{children}</div>;
}

/** Small status pill: <Pill tone="accent" icon={<Flame size={14} />}>15 days left</Pill> */
export function Pill({ children, icon, tone = 'neutral' }: { children: ReactNode; icon?: ReactNode; tone?: 'neutral' | 'accent' | 'solid' | 'mint' | 'amber' | 'rose' }) {
  const t = { neutral: 'bg-ink/5 text-ink/90 hairline', accent: 'text-cyan border border-cyan/60', solid: 'grad-btn', mint: 'text-mint bg-mint/10 border border-mint/40', amber: 'text-amber bg-amber/10 border border-amber/40', rose: 'text-rose bg-rose/10 border border-rose/40' }[tone];
  return <span className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[13px] font-semibold whitespace-nowrap ${t}`}>{icon}{children}</span>;
}

// Global overlay rendered by App on top of every screen. Shows store.pendingCelebration.
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, Flame, Share2, Star, Target, Trophy } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button, CountUp } from '@/components/ui';
import { MiniOrb } from '@/components/Orb';
import { companionById } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { useT } from '@/lib/i18n';

const COLORS = ['var(--cyan)', 'var(--violet)', 'var(--amber)', 'var(--mint)', 'var(--rose)'];
/** Every kind the overlay can show ('lesson' = a FEAT-021 course lesson, with its stars). */
type Kind = NonNullable<ReturnType<typeof useStore.getState>['pendingCelebration']>['kind'];
const ICONS: Record<Kind, typeof Trophy> = { streak: Flame, level: Trophy, game: Trophy, mission: Target, lesson: Star };
/** Day initials, Sunday first (phrase-book keys shared with Progress). */
const INITIALS = ['progress.day0', 'progress.day1', 'progress.day2', 'progress.day3', 'progress.day4', 'progress.day5', 'progress.day6'] as const;
/** The companion's word of praise: generic on purpose, it never quotes a number the app did not measure. */
const PRAISE = {
  streak: 'celebration.praise.streak',
  level: 'celebration.praise.level',
  game: 'celebration.praise.game',
  mission: 'celebration.praise.mission',
  lesson: 'celebration.praise.lesson',
} as const satisfies Record<Kind, string>;

/** A lesson's stars (0-3): the `stars` field when given, else the ★ marks the lesson player puts at the start of `sub`. */
function lessonStars(c: { sub: string } & { stars?: unknown }): number {
  if (typeof c.stars === 'number' && Number.isFinite(c.stars)) return Math.max(0, Math.min(3, Math.round(c.stars)));
  return Math.min(3, (/^★*/.exec(c.sub)?.[0].length ?? 0));
}

/** One burst of colourful pieces; it falls once and is gone. */
function Confetti() {
  const bits = useMemo(() => Array.from({ length: 28 }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 0.5, dur: 2.2 + Math.random() * 1.4, drift: (Math.random() - 0.5) * 120,
    rot: (Math.random() - 0.5) * 720, w: 6 + Math.random() * 5, h: 8 + Math.random() * 8, color: COLORS[i % COLORS.length], round: i % 4 === 0,
  })), []);
  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden pointer-events-none">
      {bits.map((b, i) => (
        <motion.span key={i} className="absolute top-0" style={{ left: `${b.left}%`, width: b.w, height: b.round ? b.w : b.h, borderRadius: b.round ? 999 : 3, background: `rgb(${b.color})` }}
          initial={{ y: -40, x: 0, rotate: 0, opacity: 0 }} animate={{ y: 940, x: b.drift, rotate: b.rot, opacity: [0, 1, 1, 0] }}
          transition={{ duration: b.dur, delay: b.delay, ease: 'linear', opacity: { duration: b.dur, delay: b.delay, times: [0, 0.08, 0.8, 1] } }} />
      ))}
    </div>
  );
}

/** The last seven days ending today; a streak of N means the last N days were all practice days. */
function WeekStrip({ streak }: { streak: number }) {
  const t = useT();
  const today = new Date().getDay();
  const days = Array.from({ length: 7 }, (_, i) => ({ label: i === 6 ? t('celebration.today') : t(INITIALS[(today - 6 + i + 14) % 7]), on: 6 - i < streak, today: i === 6 }));
  return (
    <div className="glass w-full rounded-[22px] px-2 py-3 flex" role="img" aria-label={t('celebration.weekAria', { n: Math.min(7, streak) })}>
      {days.map((d, i) => (
        <div key={i} className={`flex-1 flex flex-col items-center gap-1.5 text-[11px] font-extrabold ${d.today ? 'text-amber' : 'text-muted'}`}>
          <span className={`w-[34px] h-[34px] rounded-full grid place-items-center ${d.today && d.on ? 'bg-amber text-white ring-[3px] ring-amber/30' : d.on ? 'bg-amber/20 text-amber' : 'bg-ink/5 text-dim'}`}>
            {d.today && d.on ? <Flame size={16} fill="currentColor" aria-hidden /> : d.on ? <Check size={15} strokeWidth={3} aria-hidden /> : null}
          </span>
          {d.label}
        </div>
      ))}
    </div>
  );
}

export default function Celebration() {
  const t = useT();
  const c = useStore((s) => s.pendingCelebration);
  const celebrate = useStore((s) => s.celebrate);
  const addXp = useStore((s) => s.addXp);
  const streak = useStore((s) => s.streak);
  const companion = companionById(useStore((s) => s.companionId));
  const reduce = useReducedMotion();
  const [copied, setCopied] = useState(false);

  useEffect(() => { if (c) { haptic([30, 40, 30, 40, 80]); setCopied(false); } }, [c]);

  const close = () => { if (!c) return; if (!useStore.getState().progress) addXp(c.xp); celebrate(null); };   // with server-side progress the XP is already counted
  // the streak milestone is written by the store in English, so its two lines are said here in the app language
  const title = c?.kind === 'streak' ? t('play.celebrate.streakTitle', { n: streak }) : c?.title ?? '';
  const sub = c?.kind === 'streak' ? t('play.celebrate.streakSub') : c?.sub ?? '';
  const share = async () => {
    if (!c) return;
    const text = t('celebration.shareText', { title, n: c.xp });
    try {
      if (typeof navigator.share === 'function') { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text); setCopied(true);
    } catch { /* share cancelled or clipboard blocked */ }
  };
  const kind: Kind = c && (c.kind as Kind) in ICONS ? (c.kind as Kind) : 'game';
  const Icon = c ? ICONS[kind] : Trophy;
  const isStreak = kind === 'streak' && streak > 0;
  const isLesson = !!c && kind === 'lesson';
  const stars = isLesson && c ? lessonStars(c) : 0;

  return (
    <AnimatePresence>
      {c && (
        <motion.div key="celebration" role="dialog" aria-modal="true" aria-label={title} data-kind={kind} className="absolute inset-0 z-[60] flex flex-col items-center pad-x pt-[max(20px,env(safe-area-inset-top))] pb-[max(16px,env(safe-area-inset-bottom))] text-center bg-bg/95 overflow-y-auto no-scrollbar"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
          {!reduce && <Confetti />}

          <div className="flex-1 min-h-[16px]" />

          {/* the badge: a big 3D mango squircle */}
          <motion.div className="relative btn-mango w-badge h-badge rounded-[46px] flex flex-col items-center justify-center gap-1"
            initial={reduce ? false : { scale: 0.6, rotate: -10 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 14, delay: 0.1 }}>
            {isLesson ? (
              <span className="flex items-end gap-1" role="img" aria-label={t('celebration.stars', { n: stars })} data-celebration-stars={stars}>
                {[1, 2, 3].map((n) => (
                  <motion.span key={n} initial={reduce ? false : { scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 14, delay: reduce ? 0 : 0.2 + 0.15 * n }}
                    className={n <= stars ? '' : 'opacity-30'} style={{ marginBottom: n === 2 ? 10 : 0 }}>
                    <Star size={n === 2 ? 46 : 36} fill="currentColor" strokeWidth={1.5} aria-hidden />
                  </motion.span>
                ))}
              </span>
            ) : <Icon size={isStreak ? 40 : 56} strokeWidth={2.2} fill={isStreak ? 'currentColor' : 'none'} aria-hidden />}
            {isStreak && <span className="font-display font-extrabold text-[38px] leading-none tabular-nums">{streak}</span>}
          </motion.div>

          <motion.h2 className="relative font-display font-extrabold text-[28px] leading-tight tracking-tight mt-7" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }}>{title}</motion.h2>
          <motion.div className="relative mt-2 inline-flex items-center px-4 py-1.5 rounded-full bg-amber/15 text-amber font-display font-extrabold text-[15px] tabular-nums" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.4, type: 'spring', stiffness: 300, damping: 20 }}>
            +<CountUp to={c.xp} duration={1.2} /> XP
          </motion.div>
          {sub && <motion.p className="relative text-[15px] text-muted mt-3 max-w-[300px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }}>{sub}</motion.p>}

          {isStreak && (
            <motion.div className="relative w-full mt-5" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.55 }}>
              <WeekStrip streak={streak} />
            </motion.div>
          )}

          {/* the companion's word of praise */}
          <motion.figure className="relative w-full mt-3 glass rounded-[22px] p-3.5 flex items-center gap-3 text-left" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.58 }}>
            <MiniOrb image={companion.image} size={48}>{companion.name[0]}</MiniOrb>
            <div className="flex-1 min-w-0">
              <blockquote className="font-display font-bold text-[15px] leading-snug">&ldquo;{t(PRAISE[kind])}&rdquo;</blockquote>
              <figcaption className="text-[12px] text-muted mt-0.5">{companion.name}</figcaption>
            </div>
          </motion.figure>

          {/* what Share sends, as a card: a photo with a dark fade under the text */}
          <motion.div className="relative w-full mt-3 rounded-[22px] overflow-hidden text-left min-h-[124px] bg-cyan" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.62 }}>
            <img src="/img/hero/welcome1.jpg" alt="" aria-hidden className="absolute inset-0 w-full h-full object-cover" />
            <span aria-hidden className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/45 to-black/10" />
            <div className="relative p-4 flex flex-col gap-1.5 text-white max-w-[75%]">
              <span className="text-[11px] font-extrabold tracking-[0.08em] uppercase text-white/80">{t('celebration.shareCard')}</span>
              <span className="font-display font-extrabold text-[19px] leading-tight">{title}</span>
              <span className="font-display font-extrabold text-[18px] tracking-tight">bolo<span className="text-amber">.</span></span>
            </div>
          </motion.div>

          <div className="flex-1 min-h-[24px]" />

          <motion.div className="relative w-full flex gap-3" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7 }}>
            <Button variant="ghost" className="flex-1 !px-3" icon={copied ? <Check size={18} className="text-mint" /> : <Share2 size={18} />} onClick={share}>{copied ? t('celebration.copied') : t('celebration.share')}</Button>
            <Button className="flex-1 !px-3" onClick={close}>{t('celebration.continue')}</Button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

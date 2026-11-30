// Shared bits for the Games / Quiz / Leaderboard / Rewards screens: icon lookup, small building blocks and
// the pure scoring helpers used by the voice rounds.
import {
  ArrowLeftRight, AudioLines, BookMarked, BookOpen, CalendarCheck, Drama, Feather, Flame, Headphones, Image, Lightbulb, Medal as MedalGlyph,
  MessagesSquare, Mic, Sparkles, SpellCheck, TextCursorInput, Type, Users, Zap, type LucideIcon,
} from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, Loader2, Minus, Square, X } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { MEDALS, avatarById } from '@/lib/data';
import type { Difficulty } from '@/lib/api';
import { haptic, type Dna, type Medal } from '@/lib/store';

const ICONS: Record<string, LucideIcon> = {
  BookOpen, BookMarked, SpellCheck, AudioLines, Headphones, TextCursorInput, ArrowLeftRight, CalendarCheck, Image, Feather, Zap,
  MessagesSquare, Type, Lightbulb, Drama, Users, Mic, Flame,
};
/** lucide icon for a `QUIZ_GAMES[].icon` / `BADGES[].icon` name (falls back to Sparkles). */
export const quizIcon = (name: string): LucideIcon => ICONS[name] ?? Sparkles;

export const SKILL_LABEL: Record<string, string> = { vocabulary: 'Vocabulary', grammar: 'Grammar', pronunciation: 'Pronunciation', listening: 'Listening', speaking: 'Speaking', conversation: 'Conversation' };
export const DIFFICULTIES: { value: Difficulty; label: string; sub: string }[] = [{ value: 'easy', label: 'Easy', sub: '4 XP each' }, { value: 'medium', label: 'Medium', sub: '6 XP each' }, { value: 'hard', label: 'Hard', sub: '9 XP each' }];
/**
 * The server's reward rules (CONTRACT-V4, section 2). The server alone decides XP and medals; these numbers are used
 * only to explain an answer it already gave ("this round added 4 of 24 XP: daily limit").
 */
export const XP_PER: Record<Difficulty, number> = { easy: 4, medium: 6, hard: 9 };
export const DAILY_XP_CAP = 600;
export const MEDALS_A_DAY = 12;
export function medalRule(correct: number, total: number, difficulty: Difficulty): Medal | null {
  if (total < 5) return null;
  const pct = correct / total;
  if (pct >= 1 && difficulty === 'hard') return 'platinum';
  return pct >= 0.9 ? 'gold' : pct >= 0.75 ? 'silver' : pct >= 0.6 ? 'bronze' : null;
}
/** A sensible starting difficulty from the learner's assessed level. */
export const difficultyFor = (dna: Dna | null): Difficulty => { const l = dna?.level ?? ''; return l.startsWith('A') ? 'easy' : l.startsWith('C') ? 'hard' : 'medium'; };

/** What one finished round looked like (kept for the result list). */
export interface Outcome {
  q: string;
  /** the correct answer / model line / stronger version */
  answer: string;
  /** label shown before `answer` in the result list */
  answerLabel?: string;
  why: string;
  yours?: string;
  correct: boolean;
  /** not attempted (mic, speech-to-text or audio unavailable): never rewarded */
  skipped?: boolean;
  /** skipped because it could not be attempted at all (microphone blocked, speech-to-text down): never the learner's miss */
  unable?: boolean;
  /** attempted, but no judge was available: no score, not a win, left out of the total */
  notJudged?: boolean;
  score?: number;
}
/** Props every round component receives. `lang` is the language the round content is written in. */
export interface RoundProps { lang: string; voice: string; last: boolean; onDone: (o: Outcome) => void; /** the game is covered by a sheet (Quit this game?): countdowns wait */ paused?: boolean; }

// ---- "played today" marker for the daily challenge (this screen family's own localStorage key)
const DAILY_KEY = 'bolo-games-daily-done';
const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
export const dailyDoneToday = (): boolean => { try { return localStorage.getItem(DAILY_KEY) === today(); } catch { return false; } };
export const markDailyDone = () => { try { localStorage.setItem(DAILY_KEY, today()); } catch { /* storage off */ } };

// ---- speech scoring
/** Lowercase words with punctuation removed (letters, marks, digits and apostrophes are kept, in any script). */
export function normWords(text: string): string[] {
  return text.toLowerCase().replace(/[’‘`]/g, '\'').replace(/[^\p{L}\p{M}\p{N}'\s]/gu, ' ').split(/\s+/).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean);
}
/**
 * Word-level match between a target line and what speech-to-text heard: the longest run of target words that
 * appear in the same order in the transcript. Returns one hit/miss flag per target word and a 0-100 score.
 */
export function scoreSpeech(target: string, heard: string): { words: { w: string; hit: boolean }[]; score: number; matched: number } {
  const key = (w: string) => w.replace(/'/g, '');
  // hyphenated words are heard as separate words ("thirty-three"), and "it's" may come back as "its"
  const shown = target.split(/[\s\-–—]+/).filter((w) => normWords(w).length > 0);
  const a = shown.map((w) => key(normWords(w).join(''))), b = normWords(heard.replace(/[-–—]/g, ' ')).map(key);
  const n = a.length, k = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(k + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = k - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const hit = new Array<boolean>(n).fill(false);
  let i = 0, j = 0;
  while (i < n && j < k) { if (a[i] === b[j]) { hit[i] = true; i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++; }
  const matched = hit.filter(Boolean).length;
  return { words: shown.map((w, x) => ({ w, hit: hit[x] })), matched, score: n ? Math.round((matched / n) * 100) : 0 };
}

// ---- small visual pieces
/** Round avatar: the user's two-colour gradient with the first letter of the username (never a photo). */
export function Avatar({ avatar, name, size = 40 }: { avatar: string; name: string; size?: number }) {
  const a = avatarById(avatar);
  return (
    <div aria-hidden className="rounded-full grid place-items-center shrink-0 font-display font-bold text-white" style={{ width: size, height: size, fontSize: size * 0.42, background: `linear-gradient(135deg, ${a.from}, ${a.to})` }}>
      {(name.trim().charAt(0) || '?').toUpperCase()}
    </div>
  );
}

/** A medal disc in the catalogue's own colour (dimmed when not earned yet). */
export function MedalDisc({ id, size = 48, dim = false }: { id: Medal; size?: number; dim?: boolean }) {
  const medal = MEDALS.find((x) => x.id === id) ?? MEDALS[0];
  return (
    <div className={`rounded-full grid place-items-center shrink-0 bg-ink/5 hairline ${dim ? 'opacity-40' : ''}`} style={{ width: size, height: size, color: medal.color, borderColor: dim ? undefined : medal.color }} role="img" aria-label={`${medal.title} medal`}>
      <MedalGlyph size={size * 0.5} strokeWidth={2.2} />
    </div>
  );
}
export const medalTitle = (id: Medal) => MEDALS.find((x) => x.id === id)?.title ?? id;

/** Calm explanation box shown after an answer. */
export function WhyBox({ tone, title, children }: { tone: 'mint' | 'rose' | 'accent'; title: string; children: ReactNode }) {
  const t = { mint: 'border-mint/40 bg-mint/10', rose: 'border-rose/40 bg-rose/10', accent: 'border-cyan/30 bg-cyan/10' }[tone];
  const head = { mint: 'text-mint', rose: 'text-rose', accent: 'text-cyan' }[tone];
  return (
    <div role="status" className={`rounded-2xl border-2 px-4 py-3 ${t}`}>
      <div className={`font-display font-extrabold text-[15px] ${head}`}>{title}</div>
      <div className="text-[14px] text-ink/90 leading-snug mt-1">{children}</div>
    </div>
  );
}

/** Flex column that keeps a round's action button at the bottom of the screen. With `bar`, a feedback strip takes the action's place. */
export function RoundShell({ children, action, bar }: { children: ReactNode; action: ReactNode; bar?: ReactNode }) {
  return (
    <div className="flex-1 flex flex-col">
      <div className="flex-1 space-y-4">{children}</div>
      {bar ?? <div className="pt-5 pb-[max(18px,env(safe-area-inset-bottom))] space-y-3">{action}</div>}
    </div>
  );
}

/** Solid 3D game button in a fixed brand colour (index.css `.btn-*`); `accent` is the theme accent with its lip. */
export function ToneButton({ tone, icon, children, className = '', disabled, onPointerDown, ...rest }: { tone: 'mint' | 'coral' | 'mango' | 'accent'; icon?: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const t = { mint: 'btn-mint', coral: 'btn-coral', mango: 'btn-mango', accent: 'grad-btn lip' }[tone];
  return (
    <button disabled={disabled} onPointerDown={(e) => { haptic(); onPointerDown?.(e); }} {...rest}
      className={`w-full min-h-[56px] rounded-full px-6 flex items-center justify-center gap-2 font-display font-extrabold text-[16px] tracking-wide transition-[transform,box-shadow] duration-75 ${t} ${disabled ? 'opacity-40 cursor-not-allowed' : ''} ${className}`}>
      {icon}{children}
    </button>
  );
}

/**
 * Bottom feedback strip after an answer: tinted mint (right) or rose (wrong), a short message and the Continue action.
 * It sticks to the bottom edge of the round and runs edge to edge.
 */
export function FeedbackBar({ tone, title, children, action }: { tone: 'mint' | 'rose' | 'neutral'; title: string; children?: ReactNode; action: ReactNode }) {
  const reduce = useReducedMotion();
  const tint = { mint: 'bg-mint/15 border-mint/40', rose: 'bg-rose/15 border-rose/40', neutral: 'bg-ink/5 border-ink/10' }[tone];
  const head = { mint: 'text-mint', rose: 'text-rose', neutral: 'text-ink' }[tone];
  const disc = { mint: 'bg-mint/20 text-mint', rose: 'bg-rose/20 text-rose', neutral: 'bg-ink/10 text-muted' }[tone];
  const Glyph = tone === 'mint' ? Check : tone === 'rose' ? X : Minus;
  return (
    <motion.div initial={reduce ? { opacity: 0 } : { y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 32 }}
      className="sticky bottom-0 z-10 -mx-5 mt-5 bg-surface rounded-t-[28px]">
      <div className={`rounded-t-[28px] border-t-2 px-5 pt-4 pb-[max(18px,env(safe-area-inset-bottom))] ${tint}`}>
        <div role="status" className="flex items-start gap-3">
          <span aria-hidden className={`w-10 h-10 rounded-full grid place-items-center shrink-0 ${disc}`}><Glyph size={22} strokeWidth={3} /></span>
          <div className="flex-1 min-w-0 pt-1">
            <div className={`font-display font-extrabold text-[19px] leading-tight ${head}`}>{title}</div>
            {children && <div className="text-[14px] text-ink/90 leading-snug mt-1.5">{children}</div>}
          </div>
        </div>
        <div className="mt-4 space-y-3">{action}</div>
      </div>
    </motion.div>
  );
}

/**
 * Big round accent mic button with a 3D lip for the voice rounds. `state` only changes how it looks:
 * idle = mic, listening = stop square with a mint ring, thinking = spinner (and disabled).
 */
export function MicButton({ state, label, onClick, disabled = false, size = 88 }: { state: 'idle' | 'listening' | 'thinking'; label: string; onClick?: () => void; disabled?: boolean; size?: number }) {
  const reduce = useReducedMotion();
  const listening = state === 'listening', thinking = state === 'thinking';
  return (
    <div className="relative grid place-items-center" style={{ width: size + 28, height: size + 28 }}>
      {listening && !reduce && (
        <motion.span aria-hidden className="absolute rounded-full border-[3px] border-mint" style={{ width: size + 8, height: size + 8 }}
          animate={{ scale: [1, 1.18, 1], opacity: [0.7, 0.15, 0.7] }} transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }} />
      )}
      {listening && <span aria-hidden className="absolute rounded-full border-[3px] border-mint/70" style={{ width: size + 8, height: size + 8 }} />}
      <button aria-label={label} title={label} disabled={disabled || thinking} onPointerDown={() => haptic()} onClick={onClick}
        className={`relative rounded-full grid place-items-center text-white grad-btn lip transition-[transform,box-shadow] duration-75 ${disabled && !thinking ? 'opacity-40 cursor-not-allowed' : ''}`}
        style={{ width: size, height: size }}>
        {thinking ? <Loader2 size={size * 0.36} className="animate-spin" /> : listening ? <Square size={size * 0.3} fill="currentColor" /> : <Mic size={size * 0.4} />}
      </button>
    </div>
  );
}

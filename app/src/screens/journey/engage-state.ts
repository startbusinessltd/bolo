// Small helpers of the Journey feedback screens: the deterministic shuffle of the matching game, and what this tab saw during one day
// (XP the SERVER reported per answer, badges it reported, the questions that went wrong at the first try). Nothing here earns or invents XP:
// it only adds up numbers the server already sent. Kept in memory and in sessionStorage; a new tab or a cleared storage simply knows less.
import { authHeaders } from '@/lib/config';
import { learningApi, type WeakWord } from '@/lib/learning-api';
import type { AnswerOut, ItemView, MatchAttempt, Reward } from '@/lib/learning/day';

// ------------------------------------------------------------------ shuffle
function hash(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function mulberry(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** The order of the right-hand column: a Fisher-Yates shuffle seeded by the exercise id (the same on every render and reload). Never the identity when n > 1. */
export function shuffledOrder(n: number, seedText: string): number[] {
  const out = Array.from({ length: n }, (_, k) => k);
  const rnd = mulberry(hash(seedText || 'x'));
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  if (n > 1 && out.every((v, k) => v === k)) out.push(out.shift() as number);
  return out;
}

// ------------------------------------------------------------------ what this tab saw today
export interface Mistake { exId: string; prompt: string; answer: string }
export interface DayTrack { gained: number; badges: string[]; blocks: Record<string, number>; mistakes: Mistake[] }
const mem = new Map<string, DayTrack>();
const key = (id: number, seq: number) => `bolo-day-engage-${id}-${seq}`;
const empty = (): DayTrack => ({ gained: 0, badges: [], blocks: {}, mistakes: [] });

export function readTrack(id: number, seq: number): DayTrack {
  const k = key(id, seq);
  const hit = mem.get(k); if (hit) return hit;
  let t = empty();
  try {
    const v = JSON.parse(sessionStorage.getItem(k) || 'null') as Partial<DayTrack> | null;
    if (v && typeof v === 'object') t = { gained: Number(v.gained) || 0, badges: Array.isArray(v.badges) ? v.badges.map(String) : [], blocks: v.blocks && typeof v.blocks === 'object' ? v.blocks : {}, mistakes: Array.isArray(v.mistakes) ? v.mistakes.filter((m) => m && typeof m.prompt === 'string' && typeof m.answer === 'string') : [] };
  } catch { /* storage off: start empty */ }
  mem.set(k, t);
  return t;
}
const save = (id: number, seq: number, t: DayTrack) => { mem.set(key(id, seq), t); try { sessionStorage.setItem(key(id, seq), JSON.stringify(t)); } catch { /* storage off: memory only */ } };

/** Adds one server answer: its `reward.gained` (the real credit), its badges and, when it went wrong at the first try, the question and the answer shown. */
export function trackAnswer(id: number, seq: number, block: string, exId: string, res: AnswerOut, mistake?: { prompt: string; answer: string }) {
  const t = readTrack(id, seq);
  const g = Math.max(0, Math.floor(res.reward?.gained ?? 0));
  const next: DayTrack = { gained: t.gained + g, badges: [...new Set([...t.badges, ...(res.reward?.badges ?? [])])], blocks: { ...t.blocks, [block]: (t.blocks[block] ?? 0) + g }, mistakes: t.mistakes };
  if (res.correct === false && mistake && mistake.prompt && !next.mistakes.some((m) => m.exId === exId)) next.mistakes = [...next.mistakes, { exId, ...mistake }].slice(-40);
  save(id, seq, next);
}
export function clearTrack(id: number, seq: number) { mem.delete(key(id, seq)); try { sessionStorage.removeItem(key(id, seq)); } catch { /* none */ } }

/** The XP the server really gave (0 when it said nothing: an older server). */
export const gainedOf = (r?: Reward | null): number => Math.max(0, Math.floor(r?.gained ?? 0));

// ------------------------------------------------------------------ matching game helpers (docs/prd/premium-word-matching.md)
/**
 * Both columns of the matching game: the right one keeps its old seed at counter 0 (so a reload shows the same cards), the left one is shuffled
 * on its own seed. A reshuffle (counter + 1) gives new orders; with 3+ pairs both columns really change (up to a few seeds are tried).
 */
export function matchOrders(n: number, seed: string, counter: number, prev?: { l: number[]; r: number[] }): { l: number[]; r: number[]; counter: number } {
  const make = (c: number) => ({ l: shuffledOrder(n, c === 0 ? `${seed}:L` : `${seed}:L#${c}`), r: shuffledOrder(n, c === 0 ? seed : `${seed}#${c}`) });
  const same = (a: number[], b: number[]) => a.length === b.length && a.every((v, k) => v === b[k]);
  let c = counter; let o = make(c);
  if (prev && n >= 3) for (let t = 0; t < 12 && (same(o.l, prev.l) || same(o.r, prev.r)); t++) { c++; o = make(c); }
  return { ...o, counter: c };
}

/** The same first-try rule the server uses (server/learning/programs/blocks.js scoreAttempts), for the practice rounds and the live combo. */
export function scoreLocal(attempts: MatchAttempt[], n: number, hints: number[] = []): { correct: number; order: boolean[]; best: number; miss: number[] } {
  const hinted = new Set(hints); const first = new Map<number, boolean>(); const order: boolean[] = [];
  for (const a of attempts) {
    const ok = a.l === a.r;
    for (const k of ok ? [a.l] : [a.l, a.r]) if (!first.has(k)) { const f = ok && !hinted.has(k); first.set(k, f); order.push(f); }
  }
  let best = 0; let run = 0;
  for (const o of order) { run = o ? run + 1 : 0; if (run > best) best = run; }
  const miss: number[] = []; for (let k = 0; k < n; k++) if (first.get(k) !== true) miss.push(k);
  return { correct: order.filter(Boolean).length, order, best, miss };
}

/** Devanagari text is spoken with the Hindi voice, everything else with the learning language: never Hindi with the English voice. */
export const isDeva = (s: string): boolean => /[\u0900-\u097F]/.test(s);
export const speakLangOf = (text: string, learnLang: string): string => (isDeva(text) ? 'hi' : learnLang || 'en');

/** The example sentence with the word blanked (null when the word cannot be found in it: then it is not shown, so it never gives the word away). */
export function blankWord(example: string, word: string): string | null {
  const w = word.trim(); if (!w || !example) return null;
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(esc(w), 'ig');
  if (re.test(example)) return example.replace(new RegExp(esc(w), 'ig'), '____');
  const stem = w.slice(0, Math.max(3, Math.ceil(w.length * 0.6)));
  if (stem.length >= 3) { const r2 = new RegExp(`\\b${esc(stem)}\\p{L}*`, 'igu'); if (r2.test(example)) return example.replace(new RegExp(`\\b${esc(stem)}\\p{L}*`, 'igu'), '____'); }
  return null;
}

export type HintShape = { level: 1 | 2 | 3; kind: 'letter' | 'letters' | 'clue' | 'example' | 'noexample'; value: string };
/** Hint `level` of one word: 1 first letter, 2 the item's clue (gloss; else the letter count), 3 the example with the word blanked. Never the answer text. */
export function hintOf(level: 1 | 2 | 3, word: string, item?: ItemView | null, answer?: string): HintShape {
  const same = (a: string, b: string) => { const x = a.trim().toLowerCase(); const y = b.trim().toLowerCase(); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };
  if (level === 1) return { level, kind: 'letter', value: Array.from(word.trim())[0] ?? '' };
  if (level === 2) {
    const g = (item?.gloss || '').trim();
    // a clue that is the very text of the partner card would give the answer away: use the letter count instead
    return g && !(answer && same(g, answer)) ? { level, kind: 'clue', value: g } : { level, kind: 'letters', value: String(Array.from(word.replace(/\s+/g, '')).length) };
  }
  const ex = item?.example?.text ? blankWord(item.example.text, word) : null;
  return ex && !(answer && same(ex, answer)) ? { level, kind: 'example', value: ex } : { level, kind: 'noexample', value: '' };
}

// ------------------------------------------------------------------ the learner's weakest words (the review round), cached for two minutes
let weakCache: { at: number; who: string; items: WeakWord[] } | null = null;
const whoAmI = () => authHeaders().Authorization || '';
let weakAsk: Promise<WeakWord[]> | null = null;
/** Forget the cached list (a graded answer may have changed it). */
export function forgetWeakWords() { weakCache = null; }
/** Never throws: an old server, no path or no network gives an empty list (the review mode then stays hidden). */
export function loadWeakWords(limit = 10): Promise<WeakWord[]> {
  if (weakCache && weakCache.who === whoAmI() && Date.now() - weakCache.at < 120000) return Promise.resolve(weakCache.items);
  if (weakAsk) return weakAsk;
  weakAsk = (async () => {
    try {
      const cur = await learningApi.current();
      if (!cur.enrollment) return [];
      const r = await learningApi.weakWords(cur.enrollment.id, limit);
      const items = (r.items ?? []).filter((w) => w && w.text && w.meaning);
      weakCache = { at: items.length ? Date.now() : Date.now() - 105000, who: whoAmI(), items };   // an empty list is trusted for 15 s only
      return items;
    } catch { return []; }
    finally { weakAsk = null; }
  })();
  return weakAsk;
}

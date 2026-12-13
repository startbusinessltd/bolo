// Small teaching helpers built ONLY from what the server returned for a photo (the object names and meanings). Nothing here decides what is in
// a photo. The sentence patterns are fixed English study sentences (English is the only practice language for now).
import type { VisionObject } from './api';

export type Level = 'beginner' | 'intermediate' | 'advanced';
export const LEVELS: Level[] = ['beginner', 'intermediate', 'advanced'];

/** a / an for a name ("an apple", "a cup"). A plain rule, good enough for study sentences. */
export const article = (name: string) => (/^[aeiou]/i.test(name.trim()) ? 'an' : 'a');

/** The study sentence of a level for one object. */
export function sentenceFor(level: Level, name: string): string {
  const n = name.trim().toLowerCase();
  const a = article(n);
  if (level === 'beginner') return `This is ${a} ${n}.`;
  if (level === 'intermediate') return `I can see ${a} ${n} near me.`;
  return `There is ${a} ${n} in front of me. I would like to describe it.`;
}

/** The words of a sentence, as tiles (punctuation stays with its word). */
export const tilesOf = (sentence: string): string[] => sentence.split(/\s+/).filter(Boolean);

/** Same tiles in a different order (a fixed seed keeps it steady between renders; never the same as the answer when it can be avoided). */
export function shuffled<T>(items: T[], seed: number): T[] {
  const a = items.slice();
  let s = (seed >>> 0) || 1;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  if (a.length > 1 && a.every((x, i) => x === items[i])) a.push(a.shift() as T);
  return a;
}

/** The meaning of an object in the learner's explain language. '' when the server gave none (nothing is invented). */
export const meaningOf = (o: VisionObject, explain: string): string => o.meanings[explain] || '';

export interface Question { kind: 'meaning' | 'listen'; word: string; answer: string; options: string[] }
/**
 * Quiz questions from the objects of this photo plus words scanned before (`extra`: name + meaning pairs from the phone list).
 * 'meaning': the name is shown, pick its meaning. 'listen': the name is spoken, pick the name. A kind with fewer than 2 options is left out.
 */
export function buildQuiz(objs: VisionObject[], explain: string, extra: { name: string; meaning: string }[], seed: number): Question[] {
  const pool = new Map<string, string>();
  for (const o of objs) pool.set(o.name.toLowerCase(), meaningOf(o, explain));
  for (const x of extra) if (!pool.has(x.name.toLowerCase())) pool.set(x.name.toLowerCase(), x.meaning);
  const names = [...pool.keys()];
  const meanings = [...new Set([...pool.values()].filter(Boolean))];
  const out: Question[] = [];
  objs.slice(0, 4).forEach((o, i) => {
    const m = meaningOf(o, explain);
    if (m && meanings.length >= 2) out.push({ kind: 'meaning', word: o.name, answer: m, options: shuffled([m, ...meanings.filter((x) => x !== m).slice(0, 2)], seed + i) });
    if (names.length >= 2) out.push({ kind: 'listen', word: o.name, answer: o.name.toLowerCase(), options: shuffled([o.name.toLowerCase(), ...names.filter((x) => x !== o.name.toLowerCase()).slice(0, 2)], seed + 7 + i) });
  });
  return out.slice(0, 6);
}

export type Verdict = 'good' | 'short' | 'miss';
/** The "describe it yourself" check: only that the sentence has at least 3 words and uses the object's name. It is not a grammar grade. */
export function checkDescription(sentence: string, name: string): Verdict {
  const words = sentence.trim().split(/\s+/).filter(Boolean);
  if (words.length < 3) return 'short';
  const esc = name.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}(s|es)?($|[^\\p{L}\\p{N}])`, 'iu').test(sentence) ? 'good' : 'miss';
}

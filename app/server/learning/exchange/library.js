// The static topic cards and hint library (exchange/topic-cards.json). Read once. Authored text only; nothing here is made by AI.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'topic-cards.json');
let data = null;
export const cards = () => (data ||= JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, '')));
export const topicCodes = () => cards().topics.map((t) => t.code);
export const topicOf = (code) => cards().topics.find((t) => t.code === code) || null;
/** 'easy' (A1, A2) or 'mid' (B1 and up, and an unknown level). */
export const bandOfLevel = (level) => (cards().levels.easy.includes(level) ? 'easy' : 'mid');

/** The card of one topic for one level, in the shape of contract 8.6. */
export function cardFor(code, level) {
  const t = topicOf(code); if (!t) return null;
  const b = bandOfLevel(level);
  return { topic: t.code, title: t.title, openers: t.openers[b], questions: t.questions[b], vocab: t.vocab };
}

/** Library hints for a moment of the session: [{ text, kind }]. Deterministic: the same inputs give the same hints. */
export function libraryHints({ topicCode, level, segment, max = 3, meanings = false }) {
  const b = bandOfLevel(level);
  const t = topicOf(topicCode);
  const out = [];
  if (segment === 'warmup' && t) for (const o of t.openers[b].slice(0, 1)) out.push({ text: o, kind: 'question' });
  if (t) for (const q of t.questions[b].slice(0, 2)) out.push({ text: q, kind: 'question' });
  for (const p of cards().hints.phrase[b].slice(0, 2)) out.push({ text: p, kind: 'phrase' });
  if (t) for (const v of t.vocab.slice(0, 1)) out.push({ text: meanings ? `${v.text} (${v.meaning})` : v.text, kind: 'vocab' });
  return out.slice(0, max);
}

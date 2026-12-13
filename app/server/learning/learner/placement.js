// Placement (contract 7.9, 45-day path only): which units an initial assessment credits, and which roadmap days that makes `credited`.
// PURE. Rules from rules.placement (G8). A credited unit gets mastery `creditedMastery`; a day is credited only when it is a plain LESSON,
// has no milestone, and every primary unit it names is credited. Reviews, stage days, final days and days with no primary unit never are.
import { unitInfo } from '../tools/lib/catalogue.mjs';

/**
 * items: the served items of the assessment [{ unit, v (0..1 or null), w }]; rules = rules.placement; releaseUnits = optional Set of unit codes
 * the release teaches. A unit is credited with at least `minItemsPerUnit` graded items tagged to it, at least `creditAccuracy` of them
 * correct by weight, and the unit is `placement: true` in the catalogue (5.1). Returns the credited unit codes, sorted.
 */
export function creditedUnits(items, rules, releaseUnits = null) {
  const by = new Map();
  for (const it of items || []) {
    if (!it?.unit || typeof it.v !== 'number' || !(it.w > 0)) continue;
    const g = by.get(it.unit) || { n: 0, w: 0, wv: 0 };
    g.n += 1; g.w += it.w; g.wv += it.w * it.v;
    by.set(it.unit, g);
  }
  const out = [];
  for (const [unit, g] of by) {
    if (g.n < rules.minItemsPerUnit) continue;
    if (g.wv / g.w < rules.creditAccuracy) continue;
    if (!unitInfo(unit)?.placement) continue;
    if (releaseUnits && !releaseUnits.has(unit)) continue;
    out.push(unit);
  }
  return out.sort();
}

/** The `seq` (= day number) of every day that placement credits. cards = the program's day cards. Never a milestone day. */
export function creditedSeqs(cards, credited) {
  const set = new Set(credited);
  const out = [];
  for (const c of cards || []) {
    if (c.type !== 'LESSON' || c.milestone) continue;
    const primary = (c.unitRefs || []).filter((r) => r.role === 'primary').map((r) => r.unit);
    if (primary.length && primary.every((u) => set.has(u))) out.push(c.day);
  }
  return out;
}

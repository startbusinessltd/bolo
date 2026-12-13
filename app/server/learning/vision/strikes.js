// Blocked photos and the camera pause (PRD 9A). Only the type and the time are kept (table vision_blocks), never a photo or a description.
//   adult, violence  count: 3 in one India day pause the camera for 24 hours; if that happens again, for 7 days
//   child            pauses at once, with no end time: a person at Bolo lifts it (server/learning/tools/vision-unblock.mjs)
//   person, document are kept (to see how often normal users are refused) but never count
// Rows other than `child` are deleted after 90 days, so "again" means within 90 days.
import { query } from '../../db/pool.js';
import { istDay, now } from '../clock.js';

export const CATEGORIES = ['adult', 'child', 'violence', 'person', 'document'];
export const COUNTED = ['adult', 'violence'];
export const PER_DAY = 3;
const HOUR = 3600000;
export const FIRST_PAUSE_MS = 24 * HOUR;
export const REPEAT_PAUSE_MS = 7 * 24 * HOUR;
const KEEP_MS = 90 * 24 * HOUR;

/** rows [{ category, at (ms) }] -> null, or { until: ms | null } (null = until a person lifts it). Pure. */
export function pauseFrom(rows, t) {
  if (rows.some((r) => r.category === 'child')) return { until: null };
  const days = new Map();
  for (const r of rows.filter((x) => COUNTED.includes(x.category)).sort((a, b) => a.at - b.at)) {
    const d = istDay(r.at);
    days.set(d, [...(days.get(d) || []), r.at]);
  }
  let until = 0; let times = 0;
  for (const list of days.values()) {
    if (list.length < PER_DAY) continue;
    until = Math.max(until, list[PER_DAY - 1] + (times++ ? REPEAT_PAUSE_MS : FIRST_PAUSE_MS));
  }
  return until > t ? { until } : null;
}

/** The pause of this account now, as the phone gets it: null or { until: ISO string | null }. */
export async function pauseOf(mobile) {
  const [rows] = await query('SELECT category, at FROM vision_blocks WHERE mobile = ?', [mobile]);
  const p = pauseFrom(rows.map((r) => ({ category: r.category, at: new Date(r.at).getTime() })), now());
  return p ? { until: p.until === null ? null : new Date(p.until).toISOString() } : null;
}

/** Removes every record (except `child`) older than 90 days, for all accounts. */
export async function pruneBlocks() {
  await query("DELETE FROM vision_blocks WHERE category <> 'child' AND at < ?", [new Date(now() - KEEP_MS)]);
}

export async function recordBlock(mobile, category) {
  await query('INSERT INTO vision_blocks (mobile, category, at) VALUES (?,?,?)', [mobile, category, new Date(now())]);
}

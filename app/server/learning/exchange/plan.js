// The session plan (contract 8.6): 25 minutes = 3 warm-up, 10 + 10 swap, 2 wrap-up; 15 minutes = 2, 5, 5, 3. The server sends it, the phones show a
// gentle countdown and a "time to switch" prompt; nothing is forced. Minutes come from topic-cards.json, not from code.
import { cards } from './library.js';

export const SESSION_MINUTES = [15, 25];

/**
 * buildPlan(sessionMin, { aTeaches, bTeaches }) -> { sessionMin, totalSec, segments: [{ key, minutes, startSec, practiser, speak }] }
 * Person A (the inviter) practises what B teaches (B's native language) in the first main segment, then they swap.
 * `practiser` is 'a' | 'b' | null (null = both); `speak` is the language the practiser tries to speak (null for warm-up and wrap-up).
 */
export function buildPlan(sessionMin, { aTeaches = null, bTeaches = null } = {}) {
  const m = cards().plans[String(sessionMin)] || cards().plans['25'];
  const rows = [
    { key: 'warmup', minutes: m.warmup, practiser: null, speak: null },
    { key: 'first', minutes: m.first, practiser: 'a', speak: bTeaches },
    { key: 'second', minutes: m.second, practiser: 'b', speak: aTeaches },
    { key: 'wrapup', minutes: m.wrapup, practiser: null, speak: null },
  ];
  let at = 0;
  const segments = rows.map((r) => { const s = { ...r, startSec: at }; at += r.minutes * 60; return s; });
  return { sessionMin: SESSION_MINUTES.includes(sessionMin) ? sessionMin : 25, totalSec: at, segments };
}

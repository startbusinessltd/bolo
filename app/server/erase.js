// Account deletion: the ONE place that knows every store holding per-account data.
//
// RULE: every new store that keeps per-account data (a JSON file, a .jsonl log, a MySQL table, a cache on disk) MUST add
// its eraser to ERASERS below. qa/v6-erase-all.mjs walks the whole data folder after a deletion and fails when the
// person's number, uid, username or event hash is still anywhere, so a forgotten store is caught by the test.
//
// Each eraser: async (mobile) => anything. Its in-memory part must run before its first await (so nothing can bring the
// account back while the files are written), and it must be safe to call twice. The users file is NOT here: account.js
// removes the account record first (every token dies) and writes users.json last, so a crash in between leaves the
// account in place and the deletion can simply be repeated.
//
// Kept on purpose (not erased): the anonymous totals (events-daily.json, usage-history.json), the call log rows with the
// person replaced by "deleted" (community.js), and for a banned person a keyed hash of the number (ban evasion, modcore.js).
import { eraseActivity } from './admin.js';
import { eraseCommunity } from './community.js';
import { eraseEvents } from './events.js';
import { eraseProgress } from './progress.js';
import { eraseUsage } from './usage.js';
import { eraseUserData } from './userdata.js';

/** In this order. Add new stores at the end (before users.json, which account.js writes last). */
export const ERASERS = [
  ['community', eraseCommunity],   // community.json (+.bak), calls.json (+.bak), reports.jsonl, moderation.json, live sockets
  ['progress', eraseProgress],     // progress.json (+.bak)
  ['usage', eraseUsage],           // usage.json (+.bak): today's AI counters
  ['userdata', eraseUserData],     // userdata.json (+.bak): the saved learner document
  ['events', eraseEvents],         // events/YYYY-MM-DD.jsonl: raw product events, by keyed hash
  ['activity', eraseActivity],     // activity.json (+.bak/.tmp copies): admin sign-in log and "used the app" days
];

/**
 * Erases one account from every store. All erasers are started in the order above, one call after the other, so all of
 * their memory changes happen at once; then every file write is awaited. Never throws.
 * Returns { ok, results: [{ store, ok, error? }] }: ok is false when any store could not be written.
 */
export async function eraseAccount(mobile) {
  const started = ERASERS.map(([store, fn]) => {
    try { return [store, Promise.resolve(fn(mobile))]; } catch (e) { return [store, Promise.reject(e)]; }
  });
  const done = await Promise.allSettled(started.map(([, p]) => p));
  const results = done.map((d, i) => (d.status === 'fulfilled' ? { store: started[i][0], ok: true } : { store: started[i][0], ok: false, error: d.reason?.message || String(d.reason) }));
  return { ok: results.every((r) => r.ok), results };
}

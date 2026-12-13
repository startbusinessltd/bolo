// Account deletion: the ONE place that knows every store holding per-account data.
//
// RULE: every new store that keeps per-account data (a JSON file, a .jsonl log, a MySQL table, a cache on disk) MUST add
// its eraser to ERASERS below. qa/v6-erase-all.mjs walks the whole data folder after a deletion and fails when the
// person's number, uid, username or event hash is still anywhere, so a forgotten store is caught by the test.
//
// Each eraser: async (mobile) => anything. Its in-memory part must run before its first await (so nothing can bring the
// account back while the files are written), and it must be safe to call twice: when one store fails, the whole deletion
// is run again later (by the app's retry), including the stores that already succeeded. The users file is NOT here:
// account.js locks the account (its tokens are refused) while the erasers run, puts it back if any of them fails (the app
// stays signed in and can retry), and writes users.json last, so a crash in between leaves the account in place and the
// deletion can simply be repeated.
//
// Kept on purpose (not erased): the anonymous totals (events-daily.json, usage-history.json), the call log rows with the
// person replaced by "deleted" (community.js), and for a banned person a keyed hash of the number (ban evasion, modcore.js).
import { eraseActivity } from './admin.js';
import { eraseCommunity } from './community.js';
import { eraseConsent } from './consent.js';
import { eraseEvents } from './events.js';
import { eraseMemory } from './memory.js';
import { eraseProgress } from './progress.js';
import { eraseUsage } from './usage.js';
import { eraseUserData } from './userdata.js';
import { eraseCerts } from './growth/cert.js';
import { eraseFriends } from './growth/friends.js';
import { eraseBilling } from './billing.js';
import { eraseGrievances } from './grievance.js';

/** In this order. Add new stores at the end, but before 'events', which must stay last (users.json is written by account.js, after all of them). */
export const ERASERS = [
  ['community', eraseCommunity],   // community.json (+.bak), calls.json (+.bak), reports.jsonl, moderation.json, live sockets
  ['progress', eraseProgress],     // progress.json (+.bak)
  ['usage', eraseUsage],           // usage.json (+.bak): today's AI counters
  ['userdata', eraseUserData],     // userdata.json (+.bak): the saved learner document
  ['activity', eraseActivity],     // activity.json (+.bak/.tmp copies): admin sign-in log and "used the app" days
  ['consent', eraseConsent],       // FEAT-007 parent consent: pending codes and send counters (memory); the consent record itself is in users.json
  // DPDP consent log (consentlog.js): no eraser needed, the rows live in the users record (users.json), which account.js removes last
  // (and scrubs from users.json.bak). Same for the parent's consent record and the parent self-service page (parent.js keeps nothing else).
  ['certs', eraseCerts],           // FEAT-030 certs.json (+.bak): stored level check and certificates (their check links stop working)
  ['friends', eraseFriends],       // FEAT-032 friends.json (+.bak): friend pairs, open invites and removal records
  ['memory', eraseMemory],         // FEAT-022 Part 4: memory.json (+.bak) / learner_memory: what Kai remembers
  ['billing', eraseBilling],       // plans.json (+.bak): the plan entry and its Play purchase token (purchases.json keeps no number, only the obfuscated id)
  ['grievances', eraseGrievances], // grievances.json (+.bak): tickets become anonymous audit rows (id, category, dates, status; no number, no text), kept 1 year
  ['events', eraseEvents],         // events/YYYY-MM-DD.jsonl: raw product events, by keyed hash  (runs last of the erasers above: it also clears the analytics opt-out, so a failed delete before it keeps that choice)
];

/**
 * Adaptive Learning (and later areas) add their own eraser here at startup. It runs in the same pass, before 'events' (which stays last).
 * fn(mobile) may be async; a name can be registered once (a second call with the same name replaces the first).
 */
export function registerEraser(name, fn) {
  if (typeof name !== 'string' || !name || typeof fn !== 'function') throw new Error('registerEraser needs a name and a function');
  const at = ERASERS.findIndex(([n]) => n === name);
  if (at >= 0) { ERASERS[at] = [name, fn]; return; }
  const events = ERASERS.findIndex(([n]) => n === 'events');
  ERASERS.splice(events < 0 ? ERASERS.length : events, 0, [name, fn]);
}

// TEST HOOK, never active in production: with BOLO_TEST_ERASE_FAIL=<store name> and NODE_ENV not "production", that
// eraser runs normally and then fails, the first time only (qa/v6-shutdown.mjs checks a failed deletion can be retried).
let testFail = process.env.NODE_ENV !== 'production' ? String(process.env.BOLO_TEST_ERASE_FAIL || '') : '';
const run = (store, fn, mobile) => {
  if (store !== testFail) return fn(mobile);
  testFail = '';
  return Promise.resolve(fn(mobile)).then(() => { throw new Error('test hook: forced failure'); });
};

/**
 * Erases one account from every store. All erasers are started in the order above, one call after the other, so all of
 * their memory changes happen at once; then every file write is awaited. Never throws.
 * Returns { ok, results: [{ store, ok, error? }] }: ok is false when any store could not be written.
 */
export async function eraseAccount(mobile) {
  const started = ERASERS.map(([store, fn]) => {
    try { return [store, Promise.resolve(run(store, fn, mobile))]; } catch (e) { return [store, Promise.reject(e)]; }
  });
  const done = await Promise.allSettled(started.map(([, p]) => p));
  const results = done.map((d, i) => (d.status === 'fulfilled' ? { store: started[i][0], ok: true } : { store: started[i][0], ok: false, error: d.reason?.message || String(d.reason) }));
  return { ok: results.every((r) => r.ok), results };
}

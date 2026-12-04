// The "dual" adapter: one repository that writes to two stores.
//
//   DB_MODE=dual   primary = JSON (the truth: every answer comes from it), secondary = MySQL (written too, compared on reads)
//   DB_MODE=mysql  primary = MySQL (the truth), secondary = JSON (written too while DB_JSON_SHADOW=1, never compared)
//
// A failed secondary write is logged and counted, never shown to the user. A compare runs after the answer, in the
// background, and only logs. Exception: erase. Deleting a person must succeed in BOTH stores, else it fails (and the
// account deletion can be repeated), because a copy left behind in either store is a privacy failure.
import { keyTag } from './canon.js';

export const dbStats = { mirrorWrites: 0, mirrorFailures: 0, compares: 0, mismatches: 0, lastMismatchAt: null, lastFailureAt: null };

let logged = 0; let windowStart = 0;
/** At most 30 lines a minute (the counters still count everything). */
function logLine(line) {
  const now = Date.now();
  if (now - windowStart > 60000) { windowStart = now; logged = 0; }
  if (++logged <= 30) console.error(line);
  else if (logged === 31) console.error('db: more mismatch/failure lines this minute are not shown (still counted in the keyed /api/health answer)');
}
export function noteMismatch(store, key, what) {
  dbStats.mismatches++; dbStats.lastMismatchAt = new Date().toISOString();
  logLine(`db: dual MISMATCH store=${store} key=${keyTag(key)} ${what} (the user got the JSON answer; run server/db/verify.mjs)`);
}
function noteFailure(store, method, role, e) {
  dbStats.mirrorFailures++; dbStats.lastFailureAt = new Date().toISOString();
  logLine(`db: ${role} write FAILED store=${store} op=${method}: ${e?.code || ''} ${String(e?.message || e).split('\n')[0].slice(0, 160)} (the user was not affected)`);
}

/**
 * spec.writes[method](primaryResult, args) -> a promise for the secondary write, or null to skip.
 * spec.compare[method](primaryResult, args) -> a promise for the compare (it calls noteMismatch itself), only when compare is on.
 * Methods not named in spec are served by the primary alone (sync "peek" methods included).
 */
export function mirrorRepo({ store, primary, secondary, secondaryRole, compare, spec }) {
  const repo = Object.create(primary);
  repo.kind = `${primary.kind}+${secondary.kind}`;
  for (const [method, toSecondary] of Object.entries(spec.writes || {})) {
    repo[method] = async (...args) => {
      const result = await primary[method](...args);
      const p = toSecondary(result, args, secondary);
      if (p) {
        dbStats.mirrorWrites++;
        try { await p; } catch (e) { noteFailure(store, method, secondaryRole, e); }
      }
      return result;
    };
  }
  if (compare) {
    for (const [method, check] of Object.entries(spec.compare || {})) {
      const write = repo[method];
      repo[method] = async (...args) => {
        const result = await write.apply(repo, args);
        dbStats.compares++;
        Promise.resolve().then(() => check(result, args, secondary)).catch((e) => noteFailure(store, `${method}-compare`, secondaryRole, e));
        return result;
      };
    }
  }
  // erase: both start before anything is awaited (the JSON part is synchronous), and both must succeed
  repo.erase = async (key) => {
    const both = [primary.erase(key), secondary.erase(key)];
    const done = await Promise.allSettled(both);
    const bad = done.find((d) => d.status === 'rejected');
    if (bad) throw bad.reason;
  };
  repo.warm = async () => { await primary.warm?.(); await secondary.warm?.(); };
  repo.stop = () => { primary.stop?.(); secondary.stop?.(); };
  return repo;
}

// Retention jobs (PRD: error samples 30 days, signals 180 days; contract 9.5: a case about a deleted account is purged after its date).
// One daily timer (unref, so it never keeps the process alive) and runRetention(), which the admin route "run now" and the tests call.
// The numbers come from rules.retention (G8). Nothing here reads or writes a mobile number outside the learner's own rows.
import { query } from '../repo/db.js';
import { getRules } from '../rules.js';
import { now, istDay } from '../clock.js';
import { mysqlConfigured } from '../../db/config.js';

const DAY = 86400000;
const BATCH = 500;

/** Cuts every error-pattern sample older than `days`. Returns the number of samples removed. */
export async function purgeSamples(nowMs, days) {
  const limit = nowMs - days * DAY;
  let removed = 0; let after = '';
  for (;;) {
    const [rows] = await query("SELECT mobile, pattern_key, samples FROM learner_error_patterns WHERE JSON_LENGTH(samples) > 0 AND CONCAT(mobile, '|', pattern_key) > ? ORDER BY mobile, pattern_key LIMIT ?", [after, BATCH]);
    if (!rows.length) break;
    for (const r of rows) {
      const list = Array.isArray(r.samples) ? r.samples : (() => { try { return JSON.parse(r.samples); } catch { return []; } })();
      const keep = list.filter((s) => Number(s?.at) >= limit);
      if (keep.length !== list.length) {
        removed += list.length - keep.length;
        await query('UPDATE learner_error_patterns SET samples = ? WHERE mobile = ? AND pattern_key = ?', [JSON.stringify(keep), r.mobile, r.pattern_key]);
      }
    }
    after = `${rows[rows.length - 1].mobile}|${rows[rows.length - 1].pattern_key}`;
    if (rows.length < BATCH) break;
  }
  return removed;
}

/** Runs every retention rule once. Returns the counts (no learner data). */
export async function runRetention(nowMs = now()) {
  const rules = (await getRules({ fresh: true })).rules;
  const out = {};
  out.samplesRemoved = await purgeSamples(nowMs, rules.retention.errorSampleDays);
  const [s] = await query('DELETE FROM learner_signals WHERE at < ?', [new Date(nowMs - rules.retention.signalDays * DAY)]);
  out.signalsRemoved = s.affectedRows;
  const [e] = await query("UPDATE learner_recommendations SET status = 'expired' WHERE status = 'open' AND expires_at <= ?", [new Date(nowMs)]);
  out.recommendationsExpired = e.affectedRows;
  const [r] = await query("DELETE FROM learner_recommendations WHERE status <> 'open' AND COALESCE(acted_at, expires_at) < ?", [new Date(nowMs - rules.retention.signalDays * DAY)]);
  out.recommendationsRemoved = r.affectedRows;
  // exchange cases about a person who deleted the account: the erase wrote evidence.purgeAfter (an IST date); the case and its events go after it
  out.casesPurged = 0;
  try {
    const today = istDay(nowMs);
    const [cs] = await query("SELECT id FROM exchange_cases WHERE JSON_UNQUOTE(JSON_EXTRACT(evidence, '$.purgeAfter')) <= ?", [today]);
    if (cs.length) {
      const ids = cs.map((c) => c.id);
      await query('DELETE FROM exchange_case_events WHERE case_id IN (?)', [ids]);
      await query('DELETE FROM exchange_cases WHERE id IN (?)', [ids]);
      out.casesPurged = ids.length;
    }
  } catch (err) { if (err?.code !== 'ER_NO_SUCH_TABLE') throw err; }
  return out;
}

let timer = null;
/** Starts the daily job once (first run 10 minutes after start, then every 24 hours). A failure is logged by code only. */
export function startJobs() {
  if (timer || !mysqlConfigured()) return;
  const tick = () => runRetention().catch((e) => console.error('learning: retention job failed', e?.code || e?.message));
  timer = setInterval(tick, DAY); timer.unref();
  const first = setTimeout(tick, 10 * 60000); first.unref();
}

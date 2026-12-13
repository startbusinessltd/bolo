// Error patterns of one learner (contract 6.8): learner_error_patterns. The only place where a few own sentences (up to 3 short samples per pattern,
// 30 days) are kept (G10, S3). The pure counting is in scoring.js (recordOccurrence, cleanErrors, soundFlags).
import { tx, fromJson, toJson, all } from '../repo/db.js';
import { recordOccurrence } from '../scoring.js';

const dateOf = (ms) => new Date(ms);

/** All patterns of a learner, JSON columns parsed: [{ key, kind, total, recent[], samples[], dismissed, lastSeenAt }]. */
export async function loadPatterns(mobile) {
  return (await all('SELECT pattern_key, kind, total, recent, samples, dismissed, last_seen_at FROM learner_error_patterns WHERE mobile = ?', [mobile])).map((r) => ({
    key: r.pattern_key, kind: r.kind, total: r.total, recent: fromJson(r.recent) || [], samples: fromJson(r.samples) || [], dismissed: !!r.dismissed, lastSeenAt: r.last_seen_at,
  }));
}

/**
 * Records occurrences. list = [{ key, wrong?, right? }] (already cleaned), errorPatterns = rules.errorPatterns (gives the kind), nowMs = the engine clock.
 * One transaction; the same key twice in the list counts twice (the caller removes repeats of the same wrong sentence). Returns the number recorded.
 */
export async function recordPatterns(mobile, list, errorPatterns, nowMs) {
  let n = 0;
  for (const e of list || []) {
    const kind = errorPatterns?.[e.key]?.kind;
    if (!kind) continue;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await tx(async (t) => {
          const [[row]] = await t.query('SELECT total, recent, samples FROM learner_error_patterns WHERE mobile = ? AND pattern_key = ? FOR UPDATE', [mobile, e.key]);
          const next = recordOccurrence(row ? { total: row.total, recent: fromJson(row.recent) || [], samples: fromJson(row.samples) || [] } : null, nowMs, e);
          if (row) await t.query('UPDATE learner_error_patterns SET total = ?, recent = ?, samples = ?, last_seen_at = ? WHERE mobile = ? AND pattern_key = ?', [next.total, toJson(next.recent), toJson(next.samples), dateOf(nowMs), mobile, e.key]);
          else await t.query('INSERT INTO learner_error_patterns (mobile, pattern_key, kind, total, recent, samples, dismissed, last_seen_at) VALUES (?,?,?,?,?,?,0,?)', [mobile, e.key, kind, next.total, toJson(next.recent), toJson(next.samples), dateOf(nowMs)]);
        });
        n++; break;
      } catch (err) { if (!(err?.code === 'ER_LOCK_DEADLOCK' || err?.code === 'ER_DUP_ENTRY') || attempt === 1) throw err; }
    }
  }
  return n;
}

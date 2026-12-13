// What a scored level checkpoint does (called by gates.applyOutcome inside the submit transaction). Pass: the level is passed for good and the next one
// opens; the last level's checkpoint is the plan's final test. Fail: the weak topics and skills are kept for the revision; nothing else is lost.
import { now } from '../clock.js';
import * as signals from '../signals.js';
import { SKILLS } from '../scoring.js';
import { fromJson, toJson } from '../repo/db.js';
import { levelCount } from './mapping.js';

const at = () => new Date(now());

/** The units answered less than fully right in this check, weakest first. */
export function weakUnits(served, max) {
  const acc = new Map();
  for (const s of served) if (s.unit && s.answered && typeof s.v === 'number') { const g = acc.get(s.unit) || { n: 0, v: 0 }; g.n++; g.v += s.v; acc.set(s.unit, g); }
  return [...acc].map(([unit, g]) => ({ unit, share: g.v / g.n })).filter((x) => x.share < 1).sort((a, b) => a.share - b.share || a.unit.localeCompare(b.unit)).slice(0, max).map((x) => x.unit);
}

export async function levelOutcome(t, { row, targets, result, judged, rules, served, mobile, e }, { applySkills }) {
  const ms = targets.milestone; const n = ms.level; const ts = at(); const id = e.id;
  const last = n === levelCount(e.days_total);
  const passed = judged.passed;
  await applySkills(t, { mobile, enrollmentId: id, assessmentId: row.id, source: last ? 'final' : 'checkpoint', scores: result.scores, rules });
  const [[lp]] = await t.query('SELECT * FROM level_progress WHERE enrollment_id = ? AND level_no = ? FOR UPDATE', [id, n]);
  const body = { level: n, passPct: ms.passPct };
  if (!lp || lp.status === 'passed') return { body };
  const attempts = Math.min(255, lp.attempts + 1);
  const best = Math.max(lp.best_score ?? 0, result.scores.overall);
  const revision = passed ? null : { attempt: attempts, units: weakUnits(served, rules.rules.R10.weakUnits), skills: SKILLS.filter((s) => typeof result.scores[s] === 'number' && result.scores[s] < ms.passPct), items: null, talk: false, completedAt: null };
  await t.query('UPDATE level_progress SET status = ?, attempts = ?, best_score = ?, last_scores = ?, revision = ?, source = ?, passed_at = ?, updated_at = ? WHERE enrollment_id = ? AND level_no = ?',
    [passed ? 'passed' : lp.status, attempts, best, toJson(result.scores), toJson(revision), passed ? 'earned' : lp.source, passed ? ts : null, ts, id, n]);
  if (passed && !last) await t.query("UPDATE level_progress SET status = 'current', updated_at = ? WHERE enrollment_id = ? AND level_no = ? AND status = 'locked'", [ts, id, n + 1]);
  if (last) {                                                                     // the plan's final test: the old final gate row mirrors it for the report
    const [[g]] = await t.query("SELECT best FROM enrollment_gates WHERE enrollment_id = ? AND gate_key = 'final' FOR UPDATE", [id]);
    if (g) {
      const b = { ...(fromJson(g.best) || {}) };
      for (const s of [...SKILLS, 'overall']) if (typeof result.scores[s] === 'number') b[s] = Math.max(b[s] ?? 0, result.scores[s]);
      await t.query("UPDATE enrollment_gates SET attempts = ?, status = IF(?, 'passed', status), best = ?, last_assessment_id = ?, updated_at = ? WHERE enrollment_id = ? AND gate_key = 'final'", [attempts, passed ? 1 : 0, toJson(b), row.id, ts, id]);
    }
    if (passed) {
      body.finalResult = 'target_reached'; body.enrollmentStatus = 'completed';
      await t.query("UPDATE enrollments SET status = 'completed', completed_at = ?, version = version + 1, updated_at = ? WHERE id = ?", [ts, ts, id]);
      await t.query("UPDATE enrollment_days SET state = 'done', note_key = 'final_assessed', completed_at = COALESCE(completed_at, ?), updated_at = ? WHERE enrollment_id = ? AND day_no = ? AND state IN ('planned','in_progress')", [ts, ts, id, ms.day]);
    }
  }
  return {
    body,
    after: async (ctx) => {
      try { ctx.track?.('program_milestone', { program: e.program_code, key: `level_${n}`, passed: !!passed, attempt: Math.min(20, attempts) }, { mobile }); } catch { /* events never break a request */ }
      await signals.record(mobile, 'program', 'milestone_result', { key: `level_${n}`, passed: !!passed });
      if (last && passed) { const { buildFinalReport } = await import('../programs/report.js'); await buildFinalReport(mobile, id, ctx); }
    },
  };
}

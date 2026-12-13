// What a scored milestone check or mini check does (contract 7.7): pass or below target, soft and hard gates, R10 revision plan, retest, the repair row
// of the 45-day path, the final result. Called from submitAssessment() inside its transaction. No AI here. The learner is never told "fail":
// below target means "revise and try again"; the final gives target_reached or not_yet.
import { bandFor, ewmaUpdate, overallScore, SKILLS } from '../scoring.js';
import { applyMastery } from '../learner/mastery.js';
import { addDays, daysBetween, istDay, now } from '../clock.js';
import * as signals from '../signals.js';
import { fromJson, toJson } from '../repo/db.js';
import { dayStr } from './ctx6.js';
import { insertExtraRows, writeAdjustment } from './catchup.js';
import { levelOutcome } from '../levels/outcome.js';

const at = () => new Date(now());
/** A unit whose items were answered with less than this share right is lowered by the mini check (7.8: "item accuracy under 50%"). */
const MINI_WEAK_BELOW = 0.5;
const HOUR = 3600000;
const SOURCE = { checkpoint: 'checkpoint', listening_check: 'checkpoint', stage: 'stage', final: 'final' };

/** PURE. { status: 'scored'|'partial', passed: bool|null, missing }. A required score that is null (rubric failed, no speech) makes the check partial: neither pass nor below. */
export function judge(kind, targets, result) {
  if (kind === 'mini') return { status: 'scored', passed: null, missing: [] };
  if (targets?.milestone?.level) {                                                // level checkpoint: the overall score against the pass mark
    if (result.rubricState === 'failed' || typeof result.scores.overall !== 'number') return { status: 'partial', passed: null, missing: ['overall'] };
    return { status: 'scored', passed: result.scores.overall >= targets.milestone.passPct, missing: [] };
  }
  const req = targets?.milestone?.required || {};
  const keys = Object.keys(req);
  const missing = keys.filter((k) => typeof result.scores[k] !== 'number');
  if (missing.length) return { status: 'partial', passed: null, missing };
  return { status: 'scored', passed: keys.every((k) => result.scores[k] >= req[k]), missing: [] };
}

/** Profile skills after an assessment: EWMA with assessmentAlpha (a null old value takes the new one). Also one history row. */
async function applySkills(t, { mobile, enrollmentId, assessmentId, source, scores, rules }) {
  const [[p]] = await t.query('SELECT skills FROM learner_profiles WHERE mobile = ? FOR UPDATE', [mobile]);
  const before = fromJson(p?.skills) || {}; const next = { ...before };
  for (const s of SKILLS) {
    const obs = scores[s]; if (typeof obs !== 'number') continue;
    next[s] = typeof before[s] === 'number' ? ewmaUpdate(before[s], obs, rules.scoring.ewma.assessmentAlpha) : obs;
  }
  const overall = overallScore(next, rules.scoring.overallWeights);
  const ts = at();
  const band = typeof scores.overall === 'number' ? bandFor(scores.overall, rules.scoring.bands) : null;
  await t.query('UPDATE learner_profiles SET skills = ?, ai_level = COALESCE(?, ai_level), ai_level_at = IF(? IS NULL, ai_level_at, ?), version = version + 1, updated_at = ? WHERE mobile = ?', [toJson(next), band, band, ts, ts, mobile]);
  await t.query('INSERT INTO learner_skill_history (mobile, enrollment_id, assessment_id, source, skills, overall, taken_at) VALUES (?,?,?,?,?,?,?)', [mobile, enrollmentId, assessmentId, source, toJson(next), overall, ts]);
  return next;
}

/** The weak units of a check: the covered units with the lowest mastery (accuracy of this check when the unit has no mastery yet), at most R10.weakUnits. */
async function weakUnitsOf(t, { mobile, lang, units, served, rules }) {
  const acc = new Map();
  for (const s of served) if (s.unit && s.answered && typeof s.v === 'number') { const g = acc.get(s.unit) || { n: 0, v: 0 }; g.n++; g.v += s.v; acc.set(s.unit, g); }
  const out = [];
  for (const u of units) {
    const [[m]] = await t.query('SELECT mastery FROM topic_mastery WHERE mobile = ? AND lang = ? AND unit_code = ?', [mobile, lang, u]);
    const a = acc.get(u);
    const score = m ? m.mastery : (a ? Math.round(100 * a.v / a.n) : null);
    if (score !== null) out.push({ unit: u, score });
  }
  return out.sort((x, y) => x.score - y.score || x.unit.localeCompare(y.unit)).slice(0, rules.rules.R10.weakUnits).map((x) => x.unit);
}
async function triggeredPatterns(t, mobile, rules) {
  const [rows] = await t.query('SELECT pattern_key, recent, dismissed FROM learner_error_patterns WHERE mobile = ? AND dismissed = 0', [mobile]);
  return rows.map((r) => ({ key: r.pattern_key, count: (fromJson(r.recent) || []).length })).filter((p) => p.count >= rules.rules.R5.sameErrorCount).sort((a, b) => b.count - a.count).slice(0, 3);
}

/**
 * Inside the submit transaction. Returns { body (added to the answer and stored on the assessment), after(ctx) (runs after the commit: events, report) }.
 */
export async function applyOutcome(t, { row, targets, result, judged, rules, served, mobile }) {
  const today = istDay(); const ts = at();
  const enrollmentId = row.enrollment_id;
  const [[e]] = await t.query('SELECT * FROM enrollments WHERE id = ? AND mobile = ? FOR UPDATE', [enrollmentId, mobile]);
  if (!e) return { body: {} };
  if (row.kind === 'mini') return miniOutcome(t, { row, targets, result, rules, served, mobile, e, today, ts });
  const ms = targets.milestone;
  if (ms.level) return levelOutcome(t, { row, targets, result, judged, rules, served, mobile, e }, { applySkills });
  const source = SOURCE[ms.kind] || 'checkpoint';
  await applySkills(t, { mobile, enrollmentId, assessmentId: row.id, source, scores: result.scores, rules });
  const [[g]] = await t.query('SELECT * FROM enrollment_gates WHERE enrollment_id = ? AND gate_key = ? FOR UPDATE', [enrollmentId, ms.key]);
  const attempts = (g?.attempts || 0) + 1;
  const prevBest = fromJson(g?.best) || {};
  const best = { ...prevBest };
  for (const s of [...SKILLS, 'overall']) if (typeof result.scores[s] === 'number') best[s] = Math.max(best[s] ?? 0, result.scores[s]);
  const passed = judged.passed;
  const hard = ms.gateType === 'hard';
  const priorBelow = g && ['below', 'retest_due'].includes(g.status);
  const body = {}; let status; let retestDueBy = null; let revisionPlan = null;
  if (ms.kind === 'final') {
    status = passed ? 'passed' : 'accepted';
  } else if (passed) {
    status = 'passed';
    if (hard) body.unlocked = true;
  } else if (!hard && priorBelow) {
    status = 'accepted';                                                          // soft gate: a second miss is accepted, extra revision only
  } else {
    status = 'below';
    const units = await weakUnitsOf(t, { mobile, lang: e.target_lang, units: ms.units || [], served, rules });
    revisionPlan = { units, patterns: await triggeredPatterns(t, mobile, rules) };
    retestDueBy = new Date(now() + rules.rules.R10.retestWithinHours * HOUR);
    if (hard) {
      const [[failed]] = await t.query("SELECT COUNT(*) AS n FROM assessments WHERE enrollment_id = ? AND milestone_key = ? AND passed = 0", [enrollmentId, ms.key]);
      if (Number(failed.n) >= rules.rules.R10.maxAttemptsBeforeHelp) body.helpOffer = 'revision_week';
      await insertRepairRow(t, { enrollmentId, gate: g, key: ms.key, e, today });
    }
  }
  await t.query('UPDATE enrollment_gates SET status = ?, attempts = ?, best = ?, last_assessment_id = ?, revision_plan = ?, retest_due_by = ?, updated_at = ? WHERE enrollment_id = ? AND gate_key = ?',
    [status, attempts, toJson(best), row.id, revisionPlan ? toJson(revisionPlan) : (status === 'below' ? g?.revision_plan ?? null : null), status === 'below' ? retestDueBy : null, ts, enrollmentId, ms.key]);
  body.gate = { key: ms.key, status, attempts, type: ms.gateType };
  if (revisionPlan) body.revisionPlan = revisionPlan;
  if (retestDueBy) body.retestDueBy = retestDueBy.toISOString();
  if (status === 'below') body.retestAvailableFrom = new Date(now() + rules.gates.retestCooldownHours * HOUR).toISOString();
  if (ms.kind === 'final') {
    body.finalResult = passed ? 'target_reached' : 'not_yet';
    await t.query("UPDATE enrollments SET status = 'completed', completed_at = ?, version = version + 1, updated_at = ? WHERE id = ?", [ts, ts, enrollmentId]);
    await t.query("UPDATE enrollment_days SET state = 'done', note_key = 'final_assessed', completed_at = COALESCE(completed_at, ?), updated_at = ? WHERE enrollment_id = ? AND day_no = ? AND state IN ('planned','in_progress')", [ts, ts, enrollmentId, ms.day]);
    body.enrollmentStatus = 'completed';
  }
  await writeAdjustment(t, enrollmentId, { ruleKey: 'R10', reason: `${ms.key}_${status}`, msgKey: status === 'below' ? 'learning.adj.r10' : 'learning.adj.milestone', params: { key: ms.key, status, attempts }, after: { gate: status } });
  return {
    body,
    after: async (ctx) => {
      try { ctx.track?.('program_milestone', { program: e.program_code, key: ms.key, passed: !!passed, attempt: Math.min(20, attempts) }, { mobile }); } catch { /* events never break a request */ }
      await signals.record(mobile, 'program', 'milestone_result', { key: ms.key, passed: !!passed });
      if (ms.kind === 'final') { const { buildFinalReport } = await import('./report.js'); await buildFinalReport(mobile, enrollmentId, ctx); }
    },
  };
}

/** The mini check after a long break: lowers the mastery of units answered below 50%, puts them in the warm-ups, finishes the mini row. */
async function miniOutcome(t, { row, targets, result, rules, served, mobile, e, today, ts }) {
  await applySkills(t, { mobile, enrollmentId: e.id, assessmentId: row.id, source: 'mini', scores: result.scores, rules });
  const acc = new Map();
  for (const s of served) if (s.unit && s.answered && typeof s.v === 'number') { const g = acc.get(s.unit) || { n: 0, v: 0 }; g.n++; g.v += s.v; acc.set(s.unit, g); }
  const weak = [];
  for (const [unit, g] of acc) {
    const share = g.v / g.n;
    if (share >= MINI_WEAK_BELOW) continue;
    const [[m]] = await t.query('SELECT unit_code FROM topic_mastery WHERE mobile = ? AND lang = ? AND unit_code = ?', [mobile, e.target_lang, unit]);
    if (!m) continue;
    await applyMastery(t, { mobile, lang: e.target_lang, unit, day: Math.round(100 * share), rules, scoring: rules.scoring, today, at: ts });
    weak.push(unit);
  }
  weak.sort();
  const dayId = targets.dayId;
  if (dayId) await t.query("UPDATE enrollment_days SET state = 'done', completed_at = ?, score = ?, version = version + 1, updated_at = ? WHERE id = ? AND enrollment_id = ?", [ts, toJson({ weakUnits: weak, assessmentId: row.id }), ts, dayId, e.id]);
  await writeAdjustment(t, e.id, { dayId, ruleKey: 'CATCHUP', reason: 'mini_check', msgKey: 'learning.adj.mini', params: { weak: weak.length }, after: { weakUnits: weak } });
  return { body: { weakUnits: weak, dayDone: !!dayId } };
}

/** 45-day hard gate: a repair row after the stage day (the weak units' warm-up and a speaking block), the later days move by one each time. */
async function insertRepairRow(t, { enrollmentId, gate, key, e, today }) {
  const note = `repair:${key}`;
  const [open] = await t.query("SELECT id FROM enrollment_days WHERE enrollment_id = ? AND kind = 'repair' AND note_key = ? AND state IN ('planned','in_progress')", [enrollmentId, note]);
  if (open.length) return;
  const stageDay = gate?.day_no ?? 0;
  const [next] = await t.query("SELECT seq, planned_on FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'planned' AND day_no > ? ORDER BY seq LIMIT 1", [enrollmentId, stageDay]);
  let pos; let base = today;
  if (next.length) { pos = next[0].seq; const d = dayStr(next[0].planned_on); base = d > today ? d : today; } else { const [[mx]] = await t.query('SELECT MAX(seq) AS m FROM enrollment_days WHERE enrollment_id = ?', [enrollmentId]); pos = (mx.m || 0) + 1; }
  await insertExtraRows(t, enrollmentId, pos, [{ kind: 'repair', dayType: 'REPAIR', note }], base);
  const [rows] = await t.query("SELECT id FROM enrollment_days WHERE enrollment_id = ? AND kind IN ('program','repair') AND state = 'planned' AND seq >= ? ORDER BY seq", [enrollmentId, pos]);
  const ts = at();
  for (let i = 0; i < rows.length; i++) await t.query('UPDATE enrollment_days SET planned_on = ?, updated_at = ? WHERE id = ?', [addDays(base, i), ts, rows[i].id]);
  const [[last]] = await t.query("SELECT MAX(planned_on) AS m FROM enrollment_days WHERE enrollment_id = ? AND state NOT IN ('missed','merged','absorbed')", [enrollmentId]);
  const end = dayStr(last.m);
  const ext = Math.max(0, daysBetween(dayStr(e.planned_end), end));
  await t.query('UPDATE enrollments SET planned_end = ?, extension_days = extension_days + ?, version = version + 1, updated_at = ? WHERE id = ?', [end, ext, ts, enrollmentId]);
}

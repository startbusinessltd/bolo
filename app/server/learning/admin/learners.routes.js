// Admin: learners and enrollments lookup (contract 8.4). For support and for checking how a path runs.
//   GET /api/admin/learning/learners?program=&status=&suffix=&limit=&offset=     suffix = the last 3 to 6 digits of the number (the number itself is never shown)
//   GET /api/admin/learning/learners/:enrollmentId                                the enrollment, its day rows, gates, the plan changes and the stored skill history
// The number is shown masked (the same mask as the other admin pages). There is no speech, no sentence of the learner and no photo in any of this: the
// tables hold none (G10). Error-pattern samples are not returned.
import { all, one, fromJson } from '../repo/db.js';
import { HttpError, PROGRAMS, idOf, wrap } from '../programs/common.js';
import { isoOrNull } from './common.js';

const STATUSES = ['active', 'paused', 'completed', 'switched', 'stopped'];
const day = (v) => (v ? String(v).slice(0, 10) : null);

export function mount(router, deps) {
  const { adminGate, learningAdminOn, maskMobile } = deps;
  const base = [adminGate, learningAdminOn];

  router.get('/learning/learners', ...base, wrap(async (req, res) => {
    const w = []; const p = [];
    const { program, status, suffix } = req.query;
    if (program !== undefined) { if (!PROGRAMS.includes(program)) throw new HttpError(400, 'BAD_INPUT'); w.push('e.program_code = ?'); p.push(program); }
    if (status !== undefined) { if (!STATUSES.includes(status)) throw new HttpError(400, 'BAD_INPUT'); w.push('e.status = ?'); p.push(status); }
    if (suffix !== undefined) { if (!/^\d{3,6}$/.test(String(suffix))) throw new HttpError(400, 'BAD_INPUT'); w.push('e.mobile LIKE ?'); p.push(`%${suffix}`); }
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
    const rows = await all(`SELECT e.id, e.mobile, e.program_code, e.target_lang, e.goal, e.status, e.started_on, e.planned_end, e.days_total, e.learning_days_done, e.extension_days, e.release_id FROM enrollments e ${w.length ? `WHERE ${w.join(' AND ')}` : ''} ORDER BY e.id DESC LIMIT ? OFFSET ?`, [...p, limit, offset]);
    res.json({
      learners: rows.map((r) => ({ enrollmentId: Number(r.id), mobile: maskMobile(r.mobile), program: r.program_code, lang: r.target_lang, goal: r.goal, status: r.status, startedOn: day(r.started_on), plannedEnd: day(r.planned_end), daysTotal: r.days_total, daysDone: r.learning_days_done, extensionDays: r.extension_days, releaseId: r.release_id })),
      limit, offset,
    });
  }));

  router.get('/learning/learners/:id', ...base, wrap(async (req, res) => {
    const id = idOf(req.params.id);
    if (!id) throw new HttpError(404, 'NOT_FOUND');
    const e = await one('SELECT * FROM enrollments WHERE id = ?', [id]);
    if (!e) throw new HttpError(404, 'NOT_FOUND');
    const days = await all('SELECT seq, day_no, kind, day_type, state, planned_on, tier, tier_by, minutes_today, actual_sec, started_at, completed_at, note_key FROM enrollment_days WHERE enrollment_id = ? ORDER BY seq', [id]);
    const gates = await all('SELECT gate_key, day_no, gate_type, status, attempts, retest_due_by FROM enrollment_gates WHERE enrollment_id = ? ORDER BY day_no', [id]);
    const adj = await all('SELECT rule_key, reason_code, msg_key, created_at FROM plan_adjustments WHERE enrollment_id = ? ORDER BY id DESC LIMIT 50', [id]);
    const hist = await all('SELECT source, overall, taken_at FROM learner_skill_history WHERE enrollment_id = ? ORDER BY id DESC LIMIT 20', [id]);
    res.json({
      enrollment: {
        id, mobile: maskMobile(e.mobile), program: e.program_code, lang: e.target_lang, explainLang: e.explain_lang, goal: e.goal, minutesPerDay: e.minutes_per_day, status: e.status, releaseId: e.release_id,
        startedOn: day(e.started_on), plannedEnd: day(e.planned_end), deadlineOn: day(e.deadline_on), daysTotal: e.days_total, daysDone: e.learning_days_done, extensionDays: e.extension_days, absorbedDays: e.absorbed_days,
        recommendation: fromJson(e.recommendation), createdAt: isoOrNull(e.created_at), completedAt: isoOrNull(e.completed_at),
      },
      days: days.map((d) => ({ seq: d.seq, dayNo: d.day_no, kind: d.kind, type: d.day_type, state: d.state, plannedOn: day(d.planned_on), tier: d.tier, tierBy: d.tier_by, minutes: d.minutes_today, seconds: d.actual_sec, startedAt: isoOrNull(d.started_at), completedAt: isoOrNull(d.completed_at), note: d.note_key })),
      gates: gates.map((g) => ({ key: g.gate_key, dayNo: g.day_no, type: g.gate_type, status: g.status, attempts: g.attempts, retestDueBy: isoOrNull(g.retest_due_by) })),
      adjustments: adj.map((a) => ({ rule: a.rule_key, reason: a.reason_code, msgKey: a.msg_key, at: isoOrNull(a.created_at) })),
      skillHistory: hist.map((h) => ({ source: h.source, overall: h.overall, at: isoOrNull(h.taken_at) })),
    });
  }));
}

// Roadmap generation and reading (contract 7.2, 7.9 placement, 8.2). The building of rows is PURE (buildRoadmap); the rest talks to MySQL
// through the learning repo layer. One transaction creates an enrollment with exactly durationDays day rows, its gates, its first
// plan_adjustments row and (45-day placement) the credited mastery rows. Nothing here calls the AI.
import { tx, one, all, fromJson, toJson } from '../repo/db.js';
import { publishedRelease, getProgram } from '../repo/content.js';
import { ensureProfile } from '../repo/learner.js';
import { addDays, istDay, now } from '../clock.js';
import { getRules } from '../rules.js';
import { creditedSeqs, creditedUnits } from '../learner/placement.js';
import { HttpError, PROGRAMS, lText } from './common.js';
import { levelsOn } from '../levels/config.js';

const at = () => new Date(now());

/** Day cards of one release, sorted by day. */
export async function loadCards(program, daysVersion, lang) {
  const rows = await all('SELECT day_no, day_type, primary_unit, card FROM program_days WHERE program_code = ? AND days_version = ? AND language = ? ORDER BY day_no', [program, daysVersion, lang]);
  return rows.map((r) => ({ ...fromJson(r.card), day: r.day_no, type: r.day_type }));
}

/**
 * PURE. program = the program config (4.3), cards = its day cards, startedOn = 'YYYY-MM-DD' (IST), credited = Set of day numbers placement credits.
 * Rows: seq = day_no, kind 'program'; a non-credited row is dated startedOn + (its place among the non-credited rows); a credited row is
 * dated startedOn. plannedEnd = the last row's date. Gates: one per assessment milestone (the `repair` day is a lesson day, not a gate).
 * Throws Error('CONTENT_BROKEN') when the cards are not exactly 1..durationDays.
 */
export function buildRoadmap({ program, cards, startedOn, credited = new Set() }) {
  const n = program.durationDays;
  if (!Array.isArray(cards) || cards.length !== n || cards.some((c, i) => c.day !== i + 1)) throw new Error('CONTENT_BROKEN');
  let offset = 0;
  const rows = cards.map((c) => {
    const isCredited = credited.has(c.day);
    const plannedOn = isCredited ? startedOn : addDays(startedOn, offset++);
    return { seq: c.day, dayNo: c.day, dayType: c.type, state: isCredited ? 'credited' : 'planned', plannedOn, noteKey: isCredited ? 'credited' : null };
  });
  const gates = (program.milestones || []).filter((m) => m.kind !== 'repair').map((m) => ({ key: m.key, dayNo: m.day, type: program.gating === 'hard' ? 'hard' : 'soft' }));
  const firstSeq = rows.find((r) => r.state !== 'credited')?.seq ?? null;
  return { rows, gates, plannedEnd: rows[rows.length - 1].plannedOn, firstSeq };
}

/** The learner's explain language (profile row, created on first use). */
export async function explainLangOf(mobile) { return (await ensureProfile(mobile)).explain_lang || 'hi'; }

/**
 * Creates an enrollment. input (already validated by the route): { lang, programCode, goal, minutesPerDay, deadlineOn|null, startOn ('today'|'tomorrow'),
 * initialAssessmentId|null, recommendation:{ ruleId, recommended } }. Returns the 8.2 response. Errors: 409 ACTIVE_EXISTS, 422 CONTENT_NOT_READY, 422 ASSESSMENT_NOT_READY.
 */
export async function createEnrollment(mobile, input) {
  const { lang, programCode } = input;
  if (!PROGRAMS.includes(programCode)) throw new HttpError(400, 'BAD_INPUT');
  const rel = await publishedRelease(programCode, lang);
  if (!rel) throw new HttpError(422, 'CONTENT_NOT_READY');
  const prog = await getProgram(programCode, rel.program_version);
  if (!prog) throw new HttpError(422, 'CONTENT_NOT_READY');
  const cards = await loadCards(programCode, rel.days_version, lang);
  const rules = (await getRules()).rules;
  const profile = await ensureProfile(mobile);

  // initial assessment (optional): must be this learner's, in this language, scored or partial
  let assessment = null;
  if (input.initialAssessmentId) {
    assessment = await one("SELECT id, lang, kind, status, items FROM assessments WHERE id = ? AND mobile = ?", [input.initialAssessmentId, mobile]);
    if (!assessment) throw new HttpError(404, 'NOT_FOUND');
    if (assessment.kind !== 'initial' || assessment.lang !== lang || !['scored', 'partial'].includes(assessment.status)) throw new HttpError(422, 'ASSESSMENT_NOT_READY');
  }
  // placement: 45-day path only, with a scored start
  let credited = []; let creditedDaySet = new Set();
  if (assessment && rules.placement.onlyPrograms.includes(programCode)) {
    credited = creditedUnits(fromJson(assessment.items) || [], rules.placement, new Set(Object.keys(rel.units || {})));
    creditedDaySet = new Set(creditedSeqs(cards, credited));
  }
  const startedOn = input.startOn === 'tomorrow' ? addDays(istDay(), 1) : istDay();
  let plan;
  try { plan = buildRoadmap({ program: prog.config, cards, startedOn, credited: creditedDaySet }); } catch (e) {
    if (e.message === 'CONTENT_BROKEN') throw new HttpError(422, 'CONTENT_NOT_READY');
    throw e;
  }
  const placement = assessment && rules.placement.onlyPrograms.includes(programCode) ? { creditedUnits: credited, startSeq: plan.firstSeq } : null;
  const recommendation = { ruleId: input.recommendation.ruleId, reasonKey: `learning.rec.reason.${input.recommendation.ruleId}`, recommended: input.recommendation.recommended, chosen: programCode };

  try {
    return await tx(async (t) => {
      const [dup] = await t.query("SELECT id FROM enrollments WHERE mobile = ? AND target_lang = ? AND status IN ('active','paused') LIMIT 1 FOR UPDATE", [mobile, lang]);
      if (dup.length) throw new HttpError(409, 'ACTIVE_EXISTS', { enrollmentId: dup[0].id });
      const ts = at();
      const [ins] = await t.query(
        'INSERT INTO enrollments (mobile, program_code, release_id, target_lang, explain_lang, goal, minutes_per_day, deadline_on, started_on, planned_end, status, days_total, learning_days_done, extension_days, absorbed_days, recommendation, placement, initial_assessment_id, version, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [mobile, programCode, rel.id, lang, profile.explain_lang || 'hi', input.goal, input.minutesPerDay, input.deadlineOn, startedOn, plan.plannedEnd, 'active', prog.config.durationDays, 0, 0, 0, toJson(recommendation), toJson(placement), assessment ? assessment.id : null, 1, ts, ts]);
      const id = ins.insertId;
      await t.query('INSERT INTO enrollment_days (enrollment_id, seq, day_no, kind, day_type, state, planned_on, note_key, version, created_at, updated_at) VALUES ?',
        [plan.rows.map((r) => [id, r.seq, r.dayNo, 'program', r.dayType, r.state, r.plannedOn, r.noteKey, 1, ts, ts])]);
      if (plan.gates.length) await t.query('INSERT INTO enrollment_gates (enrollment_id, gate_key, day_no, gate_type, status, attempts, updated_at) VALUES ?', [plan.gates.map((g) => [id, g.key, g.dayNo, g.type, 'pending', 0, ts])]);
      if (credited.length) {
        // credited units start at the configured mastery; an existing higher mastery is kept
        for (const u of credited) {
          await t.query('INSERT INTO topic_mastery (mobile, lang, unit_code, mastery, attempts, high_streak, last_day_mastery, next_review_on, credited, last_seen_at, updated_at) VALUES (?,?,?,?,0,0,?,NULL,1,?,?) ON DUPLICATE KEY UPDATE credited = IF(mastery < VALUES(mastery), 1, credited), mastery = GREATEST(mastery, VALUES(mastery)), updated_at = VALUES(updated_at)',
            [mobile, lang, u, rules.placement.creditedMastery, rules.placement.creditedMastery, ts, ts]);
        }
      }
      const placed = credited.length > 0;
      await t.query('INSERT INTO plan_adjustments (enrollment_id, rule_key, reason_code, msg_key, msg_params, before_state, after_state, created_at) VALUES (?,?,?,?,?,?,?,?)',
        [id, placed ? 'PLACEMENT' : 'RECOMMEND', placed ? 'placement_credit' : String(input.recommendation.ruleId).slice(0, 40), placed ? 'learning.adj.placement' : 'learning.adj.recommend',
          toJson({ program: programCode, ruleId: input.recommendation.ruleId, creditedUnits: credited }), null, toJson({ plannedEnd: plan.plannedEnd, creditedSeqs: [...creditedDaySet] }), ts]);
      await t.query('UPDATE learner_profiles SET goal = ?, minutes_per_day = ?, deadline_on = ?, version = version + 1, updated_at = ? WHERE mobile = ?', [input.goal, input.minutesPerDay, input.deadlineOn, ts, mobile]);
      return {
        enrollmentId: id, programCode, startedOn, plannedEnd: plan.plannedEnd, daysTotal: prog.config.durationDays,
        ...(placement ? { placement: { creditedUnits: credited, creditedSeqs: [...creditedDaySet] } } : {}), firstSeq: plan.firstSeq,
      };
    });
  } catch (e) {
    if (e?.code === 'ER_DUP_ENTRY') {
      const ex = await one("SELECT id FROM enrollments WHERE mobile = ? AND target_lang = ? AND status IN ('active','paused') LIMIT 1", [mobile, lang]);
      throw new HttpError(409, 'ACTIVE_EXISTS', ex ? { enrollmentId: ex.id } : {});
    }
    throw e;
  }
}

// ---------------------------------------------------------------- reading
/** Rows that are planned, a program day and dated before today (7.8). A paused enrollment has no clock. */
export async function behindOf(enrollment, today = istDay()) {
  if (enrollment.status === 'paused' || levelsOn()) return 0;                       // level plans have no calendar
  const r = await one("SELECT COUNT(*) AS n FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'planned' AND planned_on < ?", [enrollment.id, today]);
  return Number(r?.n || 0);
}
export async function todaySeqOf(enrollmentId) {
  const r = await one("SELECT seq FROM enrollment_days WHERE enrollment_id = ? AND state IN ('planned','in_progress') ORDER BY seq LIMIT 1", [enrollmentId]);
  return r ? r.seq : null;
}
/** The 8.2 `enrollment` object. */
export async function enrollmentView(e) {
  const behind = await behindOf(e);
  return {
    id: e.id, programCode: e.program_code, status: e.status, startedOn: e.started_on, plannedEnd: e.planned_end, extensionDays: e.extension_days,
    learningDaysDone: e.learning_days_done, daysTotal: e.days_total, behind, todaySeq: await todaySeqOf(e.id), version: e.version, _behind: behind,
  };
}
/** GET /api/enrollments/current. catchupRequired: two or more days behind (7.8: from level 2 the learner must choose). */
export async function currentView(mobile, lang) {
  const last = await one("SELECT e.id, e.program_code, e.completed_at, e.days_total, e.learning_days_done, (SELECT COUNT(*) FROM learning_reports r WHERE r.enrollment_id = e.id AND r.kind = 'final' AND r.status = 'ready') AS rep FROM enrollments e WHERE e.mobile = ? AND e.target_lang = ? AND e.status = 'completed' ORDER BY e.completed_at DESC, e.id DESC LIMIT 1", [mobile, lang]);
  // the newest finished path, so the app can find its report (an active or paused path is the `enrollment` below)
  const lastCompleted = last ? { id: last.id, programCode: last.program_code, completedAt: last.completed_at ? new Date(last.completed_at).toISOString() : null, daysTotal: last.days_total, learningDaysDone: last.learning_days_done, reportReady: Number(last.rep) > 0 } : null;
  const e = await one("SELECT * FROM enrollments WHERE mobile = ? AND target_lang = ? AND status IN ('active','paused') ORDER BY id DESC LIMIT 1", [mobile, lang]);
  if (!e) return { enrollment: null, lastCompleted };
  const v = await enrollmentView(e);
  const { _behind, ...enrollment } = v;
  return { enrollment, catchupRequired: _behind >= 2, lastCompleted };
}

/** GET /api/enrollments/:id/roadmap. null when the enrollment is not this learner's (the route answers 404). */
export async function roadmapView(mobile, id) {
  const e = await one('SELECT * FROM enrollments WHERE id = ? AND mobile = ?', [id, mobile]);
  if (!e) return null;
  const explain = e.explain_lang || 'hi';
  const rel = await one('SELECT * FROM content_releases WHERE id = ?', [e.release_id]);
  const prog = rel ? await getProgram(e.program_code, rel.program_version) : null;
  const cards = rel ? await loadCards(e.program_code, rel.days_version, e.target_lang) : [];
  const cardOf = new Map(cards.map((c) => [c.day, c]));
  const unitsMap = rel ? fromJson(rel.units) || {} : {};
  const unitRows = Object.keys(unitsMap).length ? await all('SELECT code, version, JSON_EXTRACT(content, \'$.title\') AS title FROM topic_units WHERE language = ? AND code IN (?)', [e.target_lang, Object.keys(unitsMap)]) : [];
  const unitTitle = new Map(unitRows.filter((u) => unitsMap[u.code] === u.version).map((u) => [u.code, lText(fromJson(u.title), explain)]));
  const days = (await all('SELECT * FROM enrollment_days WHERE enrollment_id = ? ORDER BY seq', [id])).map((d) => {
    const c = d.day_no ? cardOf.get(d.day_no) : null;
    const primary = c ? ((c.unitRefs || []).find((r) => r.role === 'primary') || (c.unitRefs || [])[0])?.unit || null : null;
    const opt = c?.optional || {};
    return {
      seq: d.seq, dayNo: d.day_no, kind: d.kind, type: d.day_type, title: c ? lText(c.title, explain) : null, unit: primary, unitTitle: primary ? unitTitle.get(primary) || null : null,
      state: d.state, plannedOn: d.planned_on, tier: d.tier, milestoneKey: levelsOn() ? null : c?.milestone?.key || null, credited: d.state === 'credited',
      optional: { vision: opt.vision ? { task: lText(opt.vision.task, explain), unit: opt.vision.unit || null } : null, humanPartner: !!opt.humanPartner },
    };
  });
  const phases = (prog?.config?.phases || []).map((p) => ({ key: p.key, label: lText(p.label, explain), days: Array.from({ length: Math.max(0, p.days[1] - p.days[0] + 1) }, (_, i) => p.days[0] + i) }));
  const gates = (levelsOn() ? [] : await all('SELECT * FROM enrollment_gates WHERE enrollment_id = ? ORDER BY day_no', [id])).map((g) => ({ key: g.gate_key, dayNo: g.day_no, type: g.gate_type, status: g.status, attempts: g.attempts, best: fromJson(g.best), retestDueBy: g.retest_due_by ? new Date(g.retest_due_by).toISOString() : null }));
  const profile = await ensureProfile(mobile);
  const skills = Object.fromEntries(['speaking', 'listening', 'vocabulary', 'grammar', 'pronunciation', 'communication'].map((s) => [s, profile.skills?.[s] ?? null]));
  const rep = await one("SELECT id FROM learning_reports WHERE enrollment_id = ? AND kind = 'final' AND status = 'ready' LIMIT 1", [id]);
  const { _behind, ...enrollment } = await enrollmentView(e);
  return { enrollment, phases, days, gates, skills, reportReady: !!rep };
}

/**
 * POST .../days/:seq/uncredit: a credited day becomes a normal planned day ("teach me this day anyway"). The remaining planned days
 * are dated again one per day from the first of them, so the end date moves by one day. Returns { ok, seq, state } or throws 404 / 409.
 */
export async function uncreditDay(mobile, id, seq) {
  return tx(async (t) => {
    const [[e]] = await t.query('SELECT * FROM enrollments WHERE id = ? AND mobile = ? FOR UPDATE', [id, mobile]);
    if (!e) throw new HttpError(404, 'NOT_FOUND');
    const [[d]] = await t.query('SELECT * FROM enrollment_days WHERE enrollment_id = ? AND seq = ? FOR UPDATE', [id, seq]);
    if (!d) throw new HttpError(404, 'NOT_FOUND');
    if (d.state !== 'credited') throw new HttpError(409, 'NOT_CREDITED');
    const ts = at();
    await t.query("UPDATE enrollment_days SET state = 'planned', note_key = NULL, version = version + 1, updated_at = ? WHERE id = ?", [ts, d.id]);
    const [open] = await t.query("SELECT id, seq, planned_on FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'planned' ORDER BY seq FOR UPDATE", [id]);
    const base = open.filter((r) => r.id !== d.id).map((r) => r.planned_on).sort()[0] || istDay();
    let i = 0;
    for (const r of open) await t.query('UPDATE enrollment_days SET planned_on = ?, updated_at = ? WHERE id = ?', [addDays(base, i++), ts, r.id]);
    const [[last]] = await t.query('SELECT MAX(planned_on) AS m FROM enrollment_days WHERE enrollment_id = ?', [id]);
    await t.query('UPDATE enrollments SET planned_end = ?, version = version + 1, updated_at = ? WHERE id = ?', [last.m, ts, id]);
    await t.query('INSERT INTO plan_adjustments (enrollment_id, seq, rule_key, reason_code, msg_key, msg_params, created_at) VALUES (?,?,?,?,?,?,?)',
      [id, seq, 'PLACEMENT', 'uncredit', 'learning.adj.uncredit', toJson({ seq }), ts]);
    return { ok: true, seq, state: 'planned' };
  });
}

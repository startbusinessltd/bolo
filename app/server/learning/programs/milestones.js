// Milestone and mini checks (contract 7.7, 7.8): start. Scoring and the gate result are in gates.js, called by submitAssessment().
// Items come from the same bank as the level check (assessment.js), with the composition of rules.assessment, the covered units first and never an item
// of an earlier attempt of the same check when others exist. The thresholds of the program are copied into the assessment row at start.
import { all, fromJson, one, query } from '../repo/db.js';
import { getRules } from '../rules.js';
import { istDay, now } from '../clock.js';
import { startAssessment } from './assessment.js';
import { HttpError } from './common.js';
import { levelsOn } from '../levels/config.js';
import { loadEnrollment, primaryUnits, dayStr } from './ctx6.js';

const HOUR = 3600000;
const KIND_OF = { checkpoint: 'checkpoint', listening_check: 'listening', stage: 'stage', final: 'final' };

async function required(c, dayRow) {
  const plan = fromJson(dayRow.plan);
  const req = plan?.requiredBlocks || c.program.requiredBlocks || [];
  const blocks = await all('SELECT block_key, state FROM day_blocks WHERE day_id = ?', [dayRow.id]);
  return req.every((k) => blocks.find((b) => b.block_key === k)?.state === 'done');
}

/** The learner's gate view for the answers: { key, status, attempts, type }. */
export const gateView = (g) => ({ key: g.gate_key, status: g.status, attempts: g.attempts, type: g.gate_type });

/** Why the final cannot open yet: [] when it can. */
export function finalMissing(c, gates, credited = 0) {
  const fu = c.program.finalUnlock || {}; const out = [];
  const need = Math.ceil((fu.minDoneShare ?? 0) * (c.program.durationDays - 1));
  if (c.e.learning_days_done + credited < need) out.push('days');                // credited days count: the learner already knows them
  for (const g of gates) {
    if (g.gate_key === 'final') continue;
    const ok = fu.gatesRequired === 'passed' ? ['passed', 'accepted'].includes(g.status) : g.attempts >= 1;
    if (!ok) out.push(`gate:${g.gate_key}`);
  }
  return out;
}

/** POST /api/enrollments/:id/milestones/:key/start (also used by POST /api/assessments for the milestone kinds). */
export async function startMilestone(mobile, id, key) {
  const c = await loadEnrollment(mobile, id);
  const { e, program } = c;
  if (e.status === 'paused') throw new HttpError(409, 'PAUSED');
  if (e.status !== 'active') throw new HttpError(409, 'NOT_ACTIVE');
  if (levelsOn()) throw new HttpError(409, 'LEVELS_ACTIVE');                       // level plans: the level checkpoints take the place of the milestones
  const ms = (program.milestones || []).find((m) => m.key === key);
  if (!ms) throw new HttpError(404, 'NOT_FOUND');
  if (ms.kind === 'repair') throw new HttpError(409, 'NOT_ASSESSMENT');
  const gates = await all('SELECT * FROM enrollment_gates WHERE enrollment_id = ?', [id]);
  const gate = gates.find((g) => g.gate_key === key);
  if (!gate) throw new HttpError(404, 'NOT_FOUND');
  const today = istDay();
  const open = await one("SELECT id FROM assessments WHERE enrollment_id = ? AND milestone_key = ? AND status = 'in_progress' ORDER BY id DESC LIMIT 1", [id, key]);
  const lock = gates.find((g) => g.gate_type === 'hard' && g.status === 'below' && g.day_no < ms.day && g.gate_key !== key);
  if (!open) {
    if (lock) throw new HttpError(409, 'STAGE_LOCKED', { gate: lock.gate_key });
    const dayRow = await one("SELECT * FROM enrollment_days WHERE enrollment_id = ? AND day_no = ? AND kind = 'program'", [id, ms.day]);
    if (!dayRow) throw new HttpError(404, 'NOT_FOUND');
    let ok = ['done', 'credited', 'missed', 'absorbed', 'merged'].includes(dayRow.state);
    if (dayRow.state === 'in_progress') ok = await required(c, dayRow);
    if (dayRow.state === 'planned') ok = dayStr(dayRow.planned_on) < today;
    if (!ok) throw new HttpError(409, 'NOT_YET');
    if (['passed', 'accepted'].includes(gate.status)) throw new HttpError(409, 'ALREADY_DONE', { gate: gateView(gate) });
    if (ms.kind === 'final') { const credited = await one("SELECT COUNT(*) AS n FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'credited'", [id]); const missing = finalMissing(c, gates, Number(credited?.n || 0)); if (missing.length) throw new HttpError(409, 'FINAL_NOT_READY', { missing }); }
  }
  const retest = ['below', 'retest_due'].includes(gate.status);
  if (!open && retest) {
    if (gate.gate_type === 'hard') {
      const rep = await one("SELECT id FROM enrollment_days WHERE enrollment_id = ? AND kind = 'repair' AND note_key = ? AND state = 'done'", [id, `repair:${key}`]);
      if (!rep) throw new HttpError(409, 'STAGE_LOCKED', { gate: key, reason: 'REPAIR_FIRST' });
    }
    const last = await one("SELECT scored_at FROM assessments WHERE enrollment_id = ? AND milestone_key = ? AND status = 'scored' ORDER BY id DESC LIMIT 1", [id, key]);
    const cool = c.rules.gates.retestCooldownHours * HOUR;
    if (last?.scored_at && now() < new Date(last.scored_at).getTime() + cool) throw new HttpError(409, 'RETEST_LATER', { availableAt: new Date(new Date(last.scored_at).getTime() + cool).toISOString() });
  }
  const kind = retest ? 'retest' : KIND_OF[ms.kind];
  const sizeKey = retest ? 'retest' : ms.kind;
  const composition = c.rules.assessment.checkpointSize[sizeKey];
  if (!composition) throw new HttpError(422, 'CONTENT_NOT_READY');
  const merged = (await getRules()).programs?.[e.program_code]?.targets || program.targets || {};
  const required_ = ms.targetOverride || merged[ms.target] || {};
  const days = c.cards.filter((x) => x.milestone).map((x) => x.day).filter((d) => d < ms.day);
  const prevDay = days.length ? Math.max(...days) : 0;
  const units = ms.kind === 'final' ? primaryUnits(c.cards, 0, ms.day) : primaryUnits(c.cards, prevDay, ms.day);
  const prior = await all('SELECT id, items FROM assessments WHERE enrollment_id = ? AND milestone_key = ? ORDER BY id', [id, key]);
  const used = prior.flatMap((a) => fromJson(a.items) || []);
  const plan = {
    enrollmentId: id, milestoneKey: key, attemptNo: prior.length + 1, retestOf: prior.length ? prior[prior.length - 1].id : null, composition, maxMinutes: null,
    prefer: { units: ms.kind === 'final' ? [] : units, avoidCodes: used.map((s) => s.code), avoidGroups: used.map((s) => s.group).filter(Boolean) },
    milestone: { key, day: ms.day, kind: ms.kind, gateType: gate.gate_type, required: required_, units, program: e.program_code },
  };
  const view = await startAssessment(mobile, { lang: e.target_lang, kind, plan });
  return { ...view, gate: gateView(gate), milestone: { key, kind: ms.kind, day: ms.day } };
}

/** The mini check of a catch-up (row of kind mini_assessment). Returns the assessment view plus the row. */
export async function startMini(mobile, id, seq) {
  const c = await loadEnrollment(mobile, id);
  if (c.e.status !== 'active') throw new HttpError(409, c.e.status === 'paused' ? 'PAUSED' : 'NOT_ACTIVE');
  const d = await one("SELECT * FROM enrollment_days WHERE enrollment_id = ? AND seq = ? AND kind = 'mini_assessment'", [id, seq]);
  if (!d) throw new HttpError(404, 'NOT_FOUND');
  if (!['planned', 'in_progress'].includes(d.state)) throw new HttpError(409, 'LOCKED', { reason: 'NOT_PLANNED', state: d.state });
  const doneDays = await all("SELECT day_no FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'done'", [id]);
  const done = new Set(doneDays.map((r) => r.day_no));
  const units = [...new Set(c.cards.filter((x) => done.has(x.day)).flatMap((x) => (x.unitRefs || []).filter((r) => r.role === 'primary').map((r) => r.unit)))];
  const plan = {
    enrollmentId: id, milestoneKey: 'mini', attemptNo: 1, composition: c.rules.assessment.mini, maxMinutes: null, dayId: d.id,
    prefer: units.length ? { units, avoidCodes: [], avoidGroups: [] } : null, milestone: null,
  };
  const view = await startAssessment(mobile, { lang: c.e.target_lang, kind: 'mini', plan });
  if (d.state === 'planned') await query("UPDATE enrollment_days SET state = 'in_progress', started_at = ?, plan = ?, version = version + 1, updated_at = ? WHERE id = ? AND state = 'planned'", [new Date(now()), JSON.stringify({ kind: 'mini_assessment', assessmentId: view.assessmentId, blocks: [], requiredBlocks: [] }), new Date(now()), d.id]);
  return { ...view, day: { seq, state: 'in_progress', kind: 'mini_assessment' } };
}

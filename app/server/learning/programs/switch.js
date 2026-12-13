// Path switching (contract 7.9, D-11): any path to another, nothing lost. Preview shows what would be credited; confirm repeats the preview hash.
// Credit = the learner's topic mastery of a unit is at least rules.credit.byProgram[target]. Checkpoint, stage and final days are never credited.
// The old enrollment stays as `switched` with all its days, scores and reports; mastery, skills, revision items and patterns belong to the learner.
import { all, one, toJson, tx } from '../repo/db.js';
import { addDays, istDay, now } from '../clock.js';
import { publishedRelease, getProgram } from '../repo/content.js';
import { creditedSeqs } from '../learner/placement.js';
import { HttpError, PROGRAMS, lText } from './common.js';
import { loadEnrollment, sha, dayStr, cardsOf } from './ctx6.js';
import { buildRoadmap } from './roadmap.js';

const at = () => new Date(now());

async function buildPreview(c, toProgram) {
  const { e, rules } = c;
  if (!PROGRAMS.includes(toProgram)) throw new HttpError(400, 'BAD_INPUT');
  if (!['active', 'paused'].includes(e.status)) throw new HttpError(409, 'NOT_NOW');
  if (toProgram === e.program_code) throw new HttpError(409, 'NOT_NOW');
  const open = await one("SELECT id FROM assessments WHERE enrollment_id = ? AND status = 'in_progress' LIMIT 1", [e.id]);
  if (open) throw new HttpError(409, 'NOT_NOW', { reason: 'ASSESSMENT_OPEN' });
  const rel = await publishedRelease(toProgram, e.target_lang);
  if (!rel) throw new HttpError(422, 'CONTENT_NOT_READY');
  const prog = await getProgram(toProgram, rel.program_version);
  if (!prog) throw new HttpError(422, 'CONTENT_NOT_READY');
  const cards = await cardsOf(toProgram, rel.days_version, e.target_lang);
  const threshold = rules.credit.byProgram[toProgram];
  const m = await all('SELECT unit_code, mastery FROM topic_mastery WHERE mobile = ? AND lang = ? AND mastery >= ? ORDER BY unit_code', [c.mobile, e.target_lang, threshold]);
  const teaches = new Set(Object.keys(rel.units || {}));
  const credited = m.filter((r) => teaches.has(r.unit_code)).map((r) => ({ unit: r.unit_code, mastery: r.mastery }));
  const creditedDays = new Set(creditedSeqs(cards, credited.map((x) => x.unit)));
  const today = istDay();
  let plan;
  try { plan = buildRoadmap({ program: prog.config, cards, startedOn: today, credited: creditedDays }); } catch { throw new HttpError(422, 'CONTENT_NOT_READY'); }
  const notes = ['learning.switch.nothingLost'];
  if (e.program_code === 'p45' || (prog.config.gating === 'soft' && c.program.gating === 'hard')) notes.push('learning.switch.softNote');
  if (prog.config.gating === 'hard' && c.program.gating !== 'hard') notes.push('learning.switch.hardNote');
  const days = plan.rows.map((r) => ({ seq: r.seq, dayNo: r.dayNo, type: r.dayType, state: r.state, plannedOn: r.plannedOn, title: lText(cards.find((x) => x.day === r.dayNo)?.title, c.explain) }));
  const body = { credited, days, startSeq: plan.firstSeq, newEndDate: plan.plannedEnd, notes, losing: [] };
  const previewHash = sha({ from: e.id, v: e.version, to: toProgram, rel: rel.id, today, credited, startSeq: plan.firstSeq, end: plan.plannedEnd, st: e.status });
  return { body: { ...body, previewHash }, rel, prog, plan, credited, creditedDays };
}

export async function switchPreview(mobile, id, toProgram) {
  const c = await loadEnrollment(mobile, id);
  return (await buildPreview(c, toProgram)).body;
}

export async function switchConfirm(mobile, id, toProgram, previewHash, deps = {}) {
  const c = await loadEnrollment(mobile, id);
  const p = await buildPreview(c, toProgram);
  if (p.body.previewHash !== previewHash) throw new HttpError(409, 'STALE_PREVIEW', { previewHash: p.body.previewHash });
  const { e } = c; const ts = at(); const today = istDay();
  const creditedUnits = p.credited.map((x) => x.unit);
  const out = await tx(async (t) => {
    const [[cur]] = await t.query('SELECT * FROM enrollments WHERE id = ? AND mobile = ? FOR UPDATE', [id, mobile]);
    if (!cur || cur.version !== e.version) throw new HttpError(409, 'STALE_PREVIEW');
    const [[openA]] = await t.query("SELECT COUNT(*) AS n FROM assessments WHERE enrollment_id = ? AND status = 'in_progress'", [id]);
    if (Number(openA.n)) throw new HttpError(409, 'NOT_NOW', { reason: 'ASSESSMENT_OPEN' });
    await t.query("UPDATE enrollments SET status = 'switched', version = version + 1, updated_at = ? WHERE id = ?", [ts, id]);        // frees the one-active slot of this language
    const recommendation = { ruleId: 'SWITCH', reasonKey: 'learning.rec.reason.switch', recommended: toProgram, chosen: toProgram };
    const placement = { creditedUnits, startSeq: p.plan.firstSeq, fromSwitch: true };
    const [ins] = await t.query(
      'INSERT INTO enrollments (mobile, program_code, release_id, target_lang, explain_lang, goal, minutes_per_day, deadline_on, started_on, planned_end, status, days_total, learning_days_done, extension_days, absorbed_days, recommendation, placement, initial_assessment_id, version, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [mobile, toProgram, p.rel.id, e.target_lang, e.explain_lang, e.goal, e.minutes_per_day, e.deadline_on, today, p.plan.plannedEnd, 'active', p.prog.config.durationDays, 0, 0, 0, toJson(recommendation), toJson(placement), e.initial_assessment_id, 1, ts, ts]);
    const nid = ins.insertId;
    await t.query('INSERT INTO enrollment_days (enrollment_id, seq, day_no, kind, day_type, state, planned_on, note_key, version, created_at, updated_at) VALUES ?',
      [p.plan.rows.map((r) => [nid, r.seq, r.dayNo, 'program', r.dayType, r.state, r.plannedOn, r.noteKey, 1, ts, ts])]);
    if (p.plan.gates.length) await t.query('INSERT INTO enrollment_gates (enrollment_id, gate_key, day_no, gate_type, status, attempts, updated_at) VALUES ?', [p.plan.gates.map((g) => [nid, g.key, g.dayNo, g.type, 'pending', 0, ts])]);
    await t.query('UPDATE enrollments SET switched_to = ? WHERE id = ?', [nid, id]);
    const [sw] = await t.query('INSERT INTO path_switches (mobile, from_enrollment_id, to_enrollment_id, from_program, to_program, credited, preview_hash, created_at, confirmed_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [mobile, id, nid, e.program_code, toProgram, toJson(p.credited), previewHash, ts, ts]);
    await t.query('INSERT INTO plan_adjustments (enrollment_id, rule_key, reason_code, msg_key, msg_params, before_state, after_state, created_at) VALUES (?,?,?,?,?,?,?,?)',
      [nid, 'SWITCH', `from_${e.program_code}`, 'learning.adj.switch', toJson({ from: e.program_code, to: toProgram, credited: creditedUnits.length }), toJson({ enrollmentId: id }), toJson({ plannedEnd: p.plan.plannedEnd, startSeq: p.plan.firstSeq }), ts]);
    await t.query('INSERT INTO plan_adjustments (enrollment_id, rule_key, reason_code, msg_key, msg_params, created_at) VALUES (?,?,?,?,?,?)', [id, 'SWITCH', `to_${toProgram}`, 'learning.adj.switched', toJson({ to: toProgram }), ts]);
    return { newEnrollmentId: nid, switchId: sw.insertId };
  });
  try { deps.track?.('program_switched', { from: e.program_code, to: toProgram }, { mobile }); } catch { /* events never break a request */ }
  try { (await import('../signals.js')).record(mobile, 'program', 'path_switched', { to: toProgram }); } catch { /* signals never break a request */ }
  return out;
}

// Account deletion and data export for the learning tables (contract 9.5). Registered with server/erase.js and server/account.js.
import { query, isDbUnavailable } from '../db/pool.js';
import { needsMysql, mysqlConfigured } from '../db/config.js';
import { anySwitchOn } from './config.js';

const BY_MOBILE = ['learner_profiles', 'learner_skill_history', 'learner_error_patterns', 'topic_mastery', 'revision_items', 'assessments', 'learning_reports', 'path_switches', 'learner_signals', 'learner_recommendations', 'vision_blocks'];
const noTable = (e) => e?.code === 'ER_NO_SUCH_TABLE';
/** Tables erased by mobile directly (used by the generated test list). */
export const ERASED_TABLES = ['enrollments', 'enrollment_days', 'day_blocks', 'plan_adjustments', 'enrollment_gates', 'level_progress', ...BY_MOBILE];

/** Deletes everything the learning tables hold about this account. A missing table = nothing to erase. */
export async function eraseLearning(mobile) {
  if (!mysqlConfigured() && !needsMysql()) return;
  try {
    const [en] = await query('SELECT id FROM enrollments WHERE mobile = ?', [mobile]);
    const ids = en.map((r) => r.id);
    if (ids.length) {
      const [days] = await query('SELECT id FROM enrollment_days WHERE enrollment_id IN (?)', [ids]);
      if (days.length) await query('DELETE FROM day_blocks WHERE day_id IN (?)', [days.map((d) => d.id)]);
      await query('DELETE FROM enrollment_days WHERE enrollment_id IN (?)', [ids]);
      await query('DELETE FROM plan_adjustments WHERE enrollment_id IN (?)', [ids]);
      await query('DELETE FROM enrollment_gates WHERE enrollment_id IN (?)', [ids]);
      await query('DELETE FROM level_progress WHERE enrollment_id IN (?)', [ids]).catch((e) => { if (!noTable(e)) throw e; });
    }
    for (const t of BY_MOBILE) await query(`DELETE FROM ${t} WHERE mobile = ?`, [mobile]);
    await query('DELETE FROM enrollments WHERE mobile = ?', [mobile]);
  } catch (e) {
    if (noTable(e)) return;
    if (isDbUnavailable(e) && !anySwitchOn() && !needsMysql()) { console.error('learning: erase skipped (database not reachable and no learning switch is on)'); return; }
    throw e;
  }
}

/** The learning part of the data export: only this account's rows, never another person's. null when nothing. */
export async function exportLearning(mobile) {
  if (!mysqlConfigured() && !needsMysql()) return null;
  const out = {};
  try {
    const one = async (key, sql, p = [mobile]) => { const [r] = await query(sql, p); if (r.length) out[key] = r; };
    await one('learnerProfile', 'SELECT * FROM learner_profiles WHERE mobile = ?');
    await one('enrollments', 'SELECT * FROM enrollments WHERE mobile = ?');
    // the child tables of the learner's own enrollments (M11 check: they were erased but not exported)
    const ids = (out.enrollments || []).map((r) => r.id);
    if (ids.length) {
      await one('enrollmentDays', 'SELECT * FROM enrollment_days WHERE enrollment_id IN (?) ORDER BY enrollment_id, seq', [ids]);
      await one('dayBlocks', 'SELECT b.* FROM day_blocks b JOIN enrollment_days d ON d.id = b.day_id WHERE d.enrollment_id IN (?) ORDER BY b.day_id, b.position', [ids]);
      await one('planAdjustments', 'SELECT * FROM plan_adjustments WHERE enrollment_id IN (?) ORDER BY id', [ids]);
      await one('enrollmentGates', 'SELECT * FROM enrollment_gates WHERE enrollment_id IN (?)', [ids]);
      await one('levelProgress', 'SELECT * FROM level_progress WHERE enrollment_id IN (?) ORDER BY enrollment_id, level_no', [ids]).catch((e) => { if (!noTable(e)) throw e; });
    }
    await one('skillHistory', 'SELECT * FROM learner_skill_history WHERE mobile = ? ORDER BY id');
    await one('topicMastery', 'SELECT * FROM topic_mastery WHERE mobile = ?');
    await one('errorPatterns', 'SELECT * FROM learner_error_patterns WHERE mobile = ?');
    await one('revisionItems', 'SELECT * FROM revision_items WHERE mobile = ?');
    await one('assessments', 'SELECT * FROM assessments WHERE mobile = ?');
    await one('reports', 'SELECT * FROM learning_reports WHERE mobile = ?');
    await one('pathSwitches', 'SELECT * FROM path_switches WHERE mobile = ?');
    await one('signals', 'SELECT * FROM learner_signals WHERE mobile = ? ORDER BY id');
    await one('recommendations', 'SELECT * FROM learner_recommendations WHERE mobile = ?');
    await one('visionBlocks', 'SELECT category, at FROM vision_blocks WHERE mobile = ? ORDER BY at');
  } catch (e) {
    if (noTable(e)) return null;
    if (isDbUnavailable(e) && !anySwitchOn() && !needsMysql()) return null;
    throw e;
  }
  return Object.keys(out).length ? out : null;
}

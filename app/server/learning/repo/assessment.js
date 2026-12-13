// assessments, learning_reports, path_switches, learning_admin_audit.
import { all, one, query, toJson } from './db.js';
import { now } from '../clock.js';

export async function assessmentsOf(mobile, kind = null) { return kind ? all('SELECT * FROM assessments WHERE mobile = ? AND kind = ? ORDER BY id DESC', [mobile, kind]) : all('SELECT * FROM assessments WHERE mobile = ? ORDER BY id DESC', [mobile]); }
export async function reportsOf(mobile) { return all('SELECT * FROM learning_reports WHERE mobile = ? ORDER BY created_at DESC', [mobile]); }
export async function switchesOf(mobile) { return all('SELECT * FROM path_switches WHERE mobile = ? ORDER BY created_at DESC', [mobile]); }
/** Every admin change of a rule or release goes here (who, what, the new value). Never holds a learner's data. */
export async function audit(actor, action, target, detail = null) {
  await query('INSERT INTO learning_admin_audit (at, actor, action, target, detail) VALUES (?,?,?,?,?)', [new Date(now()), String(actor || 'admin').slice(0, 24), String(action).slice(0, 40), String(target).slice(0, 80), toJson(detail)]);
}
export async function lastAudit(limit = 20) { return all('SELECT * FROM learning_admin_audit ORDER BY id DESC LIMIT ?', [Math.min(200, Math.max(1, limit | 0))]); }
export const oneAssessment = (id, mobile) => one('SELECT * FROM assessments WHERE id = ? AND mobile = ?', [id, mobile]);

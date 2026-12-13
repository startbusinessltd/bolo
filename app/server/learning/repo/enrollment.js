// enrollments, enrollment_days, day_blocks, plan_adjustments, enrollment_gates (read helpers for M1; the planner milestones add the writers).
import { all, one } from './db.js';

export async function activeEnrollment(mobile, lang = 'en') { return one("SELECT * FROM enrollments WHERE mobile = ? AND target_lang = ? AND status IN ('active','paused') LIMIT 1", [mobile, lang]); }
export async function enrollmentById(id, mobile) { return one('SELECT * FROM enrollments WHERE id = ? AND mobile = ?', [id, mobile]); }
export async function daysOf(enrollmentId) { return all('SELECT * FROM enrollment_days WHERE enrollment_id = ? ORDER BY seq', [enrollmentId]); }
export async function blocksOf(dayId) { return all('SELECT * FROM day_blocks WHERE day_id = ? ORDER BY position', [dayId]); }
export async function adjustmentsOf(enrollmentId) { return all('SELECT * FROM plan_adjustments WHERE enrollment_id = ? ORDER BY seq', [enrollmentId]); }
export async function gatesOf(enrollmentId) { return all('SELECT * FROM enrollment_gates WHERE enrollment_id = ?', [enrollmentId]); }

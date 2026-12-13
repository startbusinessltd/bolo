// Shared helpers of the M6 tests (catch-up, milestones). Not a test itself.
import fs from 'node:fs';
import path from 'node:path';
import { call, q } from './_v19-lib.mjs';
import { FIXTURE } from './_v19-seed.mjs';

export const DAY_MS = 86400000;
export const SPEECH = { text: 'I go to the market every morning with my mother', speechMs: 6000, pauses: 1, durationMs: 9000 };
const bankFile = (root) => path.join(root, 'bank', 'en', 'assessment.items.json');
export const loadBank = (root = FIXTURE) => new Map(JSON.parse(fs.readFileSync(bankFile(root), 'utf8')).items.map((i) => [i.code, i]));

/**
 * Answers every served item of an assessment (one at a time). mode: 'right' | 'wrong' | 'nospeech' | 'half' (listening right, speaking by marker).
 * speechText overrides the spoken text (the stub AI reads markers like [[score:40]]). Returns { log, last } (last = the final answer reply).
 */
export async function answerAll(s, u, id, first, bank, mode = 'right', speechText = null) {
  const log = []; let item = first; let last = null;
  while (item && log.length < 60) {
    const b = bank.get(item.code);
    const body = { code: item.code, ms: 4000 };
    if (['listen_mcq', 'vocab_mcq', 'grammar_gap'].includes(b.kind)) body.choice = mode === 'wrong' ? (b.answer + 1) % b.options.length : b.answer;
    else if (b.kind === 'read_aloud') body.pron = { score: mode === 'wrong' ? 20 : 85, measured: true };
    else if (mode !== 'nospeech') body.speech = { ...SPEECH, text: speechText || SPEECH.text };
    const r = await call(s, u.token, 'POST', `/api/assessments/${id}/answer`, body);
    log.push({ code: item.code, status: r.status }); last = r; item = r.json.next;
    if (r.status !== 200) break;
  }
  return { log, last };
}
export const submitAssessment = (s, u, id, rid = 'req-m6-0001-abcdef', extra = {}) => call(s, u.token, 'POST', `/api/assessments/${id}/submit`, { clientRequestId: rid, ...extra });

/** Marks the program rows up to `seq` as done (SQL), with learning_days_done and a completed_at on the given IST date. */
export async function markDone(db, enrollmentId, uptoDayNo, completedAt) {
  await q(db, "UPDATE DB.enrollment_days SET state = 'done', completed_at = ?, actual_sec = 1500 WHERE enrollment_id = ? AND kind = 'program' AND day_no <= ? AND state IN ('planned','in_progress','missed')", [completedAt, enrollmentId, uptoDayNo]);
  await q(db, "UPDATE DB.enrollments SET learning_days_done = (SELECT COUNT(*) FROM DB.enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'done') WHERE id = ?", [enrollmentId, enrollmentId]);
}
/** Dates of the rows: the first `behind` planned program rows are put on the days before `today`, the others from `today` on. */
export async function shiftRows(db, enrollmentId, behind, today) {
  const rows = await q(db, "SELECT id FROM DB.enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'planned' ORDER BY seq", [enrollmentId]);
  const base = Date.parse(`${today}T00:00:00Z`);
  for (let i = 0; i < rows.length; i++) {
    const d = new Date(base + (i - behind) * DAY_MS).toISOString().slice(0, 10);
    await q(db, 'UPDATE DB.enrollment_days SET planned_on = ? WHERE id = ?', [d, rows[i].id]);
  }
  const last = await q(db, 'SELECT MAX(planned_on) m FROM DB.enrollment_days WHERE enrollment_id = ?', [enrollmentId]);
  await q(db, 'UPDATE DB.enrollments SET planned_end = ? WHERE id = ?', [last[0].m, enrollmentId]);
}
export const ymd = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

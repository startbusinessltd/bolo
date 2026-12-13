// Path recommendation (contract 7.9, rules P1 to P7). PURE: the numbers come from rules.recommend (G8), nothing from the database.
// First match wins. P1 and P2 need a scored initial assessment; without one the answer says "no starting point yet" and only the time rules apply.
import { daysBetween } from '../clock.js';
import { isDate } from './common.js';

/** Whole days from `today` to a deadline (YYYY-MM-DD), or null with no deadline. Negative = in the past. */
export const deadlineDays = (deadlineOn, today) => (typeof deadlineOn === 'string' && isDate(deadlineOn) ? daysBetween(today, deadlineOn) : null);

/**
 * input: { minutesPerDay, goal, deadlineDays|null, start: { overall, vocabulary, grammar }|null }, rec = rules.recommend.
 * Returns { programCode, ruleId ('P1'..'P7' | 'default'), reasonKey, placement: bool, noStartingPoint: bool }.
 */
export function recommend(input, rec) {
  const m = input.minutesPerDay; const dd = input.deadlineDays; const st = input.start;
  const hasStart = !!st && Number.isFinite(st.overall);
  const out = (programCode, ruleId, placement = false) => ({ programCode, ruleId, reasonKey: `learning.rec.reason.${ruleId}`, placement, noStartingPoint: !hasStart });
  const midDeadline = dd === null || (dd > rec.deadlineDaysMax20 && dd < rec.deadlineDaysMin45);        // no deadline, or 22 to 41 days
  // P1 placement: a scored start with overall, vocabulary and grammar above the lines
  if (hasStart && st.overall >= rec.placementAbove.overall && Number.isFinite(st.vocabulary) && st.vocabulary >= rec.placementAbove.vocabulary
      && Number.isFinite(st.grammar) && st.grammar >= rec.placementAbove.grammar) return out('p45', 'P1', true);
  // P2 very low start and little time
  if (hasStart && st.overall < rec.veryLow.overallBelow && m < rec.veryLow.minutesBelow) return out('p45', 'P2');
  // P3 a lot of time per day and a close deadline
  if (m >= rec.minutes20 && dd !== null && dd <= rec.deadlineDaysMax20) return out('p20', 'P3');
  // P4 work goal, or a far deadline
  if ((Array.isArray(rec.work_goals) && rec.work_goals.includes(input.goal)) || (dd !== null && dd >= rec.deadlineDaysMin45)) return out('p45', 'P4');
  // P5 balanced time and a middle deadline (or none)
  if (m >= rec.minutes30[0] && m <= rec.minutes30[1] && midDeadline) return out('p30', 'P5');
  // P6 plenty of time and a middle deadline (or none): gap fill (D-09)
  if (m >= rec.minutes20 && midDeadline) return out('p30', 'P6');
  // P7 little time
  if (m < rec.minutes30[0]) return out('p45', 'P7');
  return out(rec.default, 'default');
}

/** The other two paths, each with its own reason key. */
export function alternatives(chosen, available) {
  return ['p20', 'p30', 'p45'].filter((p) => p !== chosen && available.includes(p)).map((programCode) => ({ programCode, reasonKey: `learning.rec.alt.${programCode}` }));
}

/** Short text keys that explain the answer (the phone shows them from its phrase book). */
export function explainKeys(r, { usedAssessment }) {
  const keys = [r.reasonKey];
  if (r.noStartingPoint) keys.push('learning.rec.explain.no_start');
  else if (usedAssessment) keys.push('learning.rec.explain.estimated');
  if (r.placement) keys.push('learning.rec.explain.placement');
  return keys;
}

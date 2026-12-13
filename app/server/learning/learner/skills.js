// Skill scores of the learner (contract 6.5): learner_profiles.skills / skills_n and learner_skill_history. Used inside the day-complete transaction.
import { fromJson, toJson } from '../repo/db.js';
import { SKILLS, overallScore, skillAfterDay } from '../scoring.js';

/**
 * EWMA update after one day. t = the open transaction, scores / n = aggregateDay output, rules = rules.scoring.
 * Locks the profile row. Returns { before, after, deltas: { skill: { before, after, change } }, overall }.
 * Every call appends one learner_skill_history row (source 'daily').
 */
export async function applyDaySkills(t, { mobile, enrollmentId, scores, n, scoring, at }) {
  const [[p]] = await t.query('SELECT skills, skills_n FROM learner_profiles WHERE mobile = ? FOR UPDATE', [mobile]);
  const before = fromJson(p?.skills) || {}; const nBefore = fromJson(p?.skills_n) || {};
  const after = {}; const nAfter = { ...nBefore }; const deltas = {};
  for (const s of SKILLS) {
    const old = before[s] ?? null;
    after[s] = skillAfterDay(old, scores[s] ?? null, n[s] || 0, scoring.ewma);
    if ((n[s] || 0) > 0 && scores[s] !== null && scores[s] !== undefined) nAfter[s] = (nAfter[s] || 0) + n[s];
    deltas[s] = { before: old, after: after[s], change: old !== null && after[s] !== null ? after[s] - old : null, observed: scores[s] ?? null };
  }
  await t.query('UPDATE learner_profiles SET skills = ?, skills_n = ?, version = version + 1, updated_at = ? WHERE mobile = ?', [toJson(after), toJson(nAfter), at, mobile]);
  const overall = overallScore(after, scoring.overallWeights);
  await t.query("INSERT INTO learner_skill_history (mobile, enrollment_id, assessment_id, source, skills, overall, taken_at) VALUES (?,?,NULL,'daily',?,?,?)", [mobile, enrollmentId, toJson(after), overall, at]);
  return { before, after, deltas, overall };
}

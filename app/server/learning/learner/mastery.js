// Topic mastery of the learner (contract 6.4): topic_mastery. Used inside the day-complete transaction.
import { masteryNew, nextHighStreak } from '../scoring.js';
import { addDays } from '../clock.js';

/**
 * Writes the mastery of one unit after a day. t = the open transaction, day = mastery_day (0-100, not null), rules = the whole merged rules file (R4 and R2 are read from rules.rules),
 * today = IST 'YYYY-MM-DD'. Returns { unit, mastery, change, before }.
 * New value: the day value for a first lesson or a credited unit, otherwise round(keepPrev * old + (1 - keepPrev) * day). high_streak rises while
 * mastery is above R4.masteryAbove. next_review_on = today + R2.repeatAfterDays[0] when mastery is below R2.masteryBelow, else NULL.
 * The credited flag is cleared once the learner has had a real lesson on the unit.
 */
export async function applyMastery(t, { mobile, lang, unit, day, rules, scoring, today, at }) {
  const [[row]] = await t.query('SELECT mastery, attempts, high_streak, credited FROM topic_mastery WHERE mobile = ? AND lang = ? AND unit_code = ? FOR UPDATE', [mobile, lang, unit]);
  const old = row ? row.mastery : null;
  const mastery = masteryNew(old, day, { credited: !!row?.credited, keepPrev: scoring.mastery.revisitKeepPrev });
  const streak = nextHighStreak(row?.high_streak, mastery, rules.rules.R4.masteryAbove);
  const next = mastery < rules.rules.R2.masteryBelow ? addDays(today, rules.rules.R2.repeatAfterDays[0]) : null;
  if (row) {
    await t.query('UPDATE topic_mastery SET mastery = ?, attempts = attempts + 1, high_streak = ?, last_day_mastery = ?, next_review_on = ?, credited = 0, last_seen_at = ?, updated_at = ? WHERE mobile = ? AND lang = ? AND unit_code = ?',
      [mastery, streak, day, next, at, at, mobile, lang, unit]);
  } else {
    await t.query('INSERT INTO topic_mastery (mobile, lang, unit_code, mastery, attempts, high_streak, last_day_mastery, next_review_on, credited, last_seen_at, updated_at) VALUES (?,?,?,?,1,?,?,?,0,?,?)',
      [mobile, lang, unit, mastery, streak, day, next, at, at]);
  }
  return { unit, mastery, before: old, change: old === null ? null : mastery - old };
}

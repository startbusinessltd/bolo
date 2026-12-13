// learner_profiles, learner_skill_history, learner_error_patterns, topic_mastery, revision_items, learner_recommendations.
import { all, one, query, fromJson, toJson } from './db.js';
import { now } from '../clock.js';

const at = () => new Date(now());
export async function getProfile(mobile) {
  const r = await one('SELECT * FROM learner_profiles WHERE mobile = ?', [mobile]);
  return r ? { ...r, skills: fromJson(r.skills) || {}, skills_n: fromJson(r.skills_n) || {}, prefs: fromJson(r.prefs) || {} } : null;
}
/** Creates the profile when missing (defaults from the table), otherwise leaves it; returns the profile. */
export async function ensureProfile(mobile) {
  await query('INSERT IGNORE INTO learner_profiles (mobile, skills, skills_n, prefs, created_at, updated_at) VALUES (?,?,?,?,?,?)', [mobile, '{}', '{}', '{}', at(), at()]);
  return getProfile(mobile);
}
export async function skillHistory(mobile, limit = 50) { return all('SELECT * FROM learner_skill_history WHERE mobile = ? ORDER BY id DESC LIMIT ?', [mobile, Math.min(500, Math.max(1, limit | 0))]); }
export async function errorPatterns(mobile) { return all('SELECT * FROM learner_error_patterns WHERE mobile = ?', [mobile]); }
export async function masteryOf(mobile, lang = 'en') { return all('SELECT * FROM topic_mastery WHERE mobile = ? AND lang = ?', [mobile, lang]); }
export async function dueRevision(mobile, lang, nowMs = now(), limit = 20) { return all('SELECT * FROM revision_items WHERE mobile = ? AND lang = ? AND due_ms <= ? ORDER BY due_ms LIMIT ?', [mobile, lang, nowMs, Math.min(200, Math.max(1, limit | 0))]); }
export async function openRecommendations(mobile) { return all("SELECT id, kind, reason_code, params, source_module, created_at, expires_at FROM learner_recommendations WHERE mobile = ? AND status = 'open' AND expires_at > ? ORDER BY id", [mobile, at()]).then((rs) => rs.map((r) => ({ ...r, params: fromJson(r.params) }))); }
/** One open recommendation per (mobile, kind, dedupe key): a repeat does nothing. Returns true when a new one was written. */
export async function addRecommendation(mobile, { kind, dedupeKey, reason, params = null, module, expiresAt }) {
  const [r] = await query('INSERT IGNORE INTO learner_recommendations (mobile, kind, dedupe_key, reason_code, params, source_module, status, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?)', [mobile, kind, dedupeKey, reason, toJson(params), module, 'open', at(), expiresAt]);
  return r.affectedRows === 1;
}

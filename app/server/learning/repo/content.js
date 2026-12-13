// Content tables: programs, topic_units, program_days, content_releases, adaptation_rule_sets, assessment_items (written by the seed tool,
// read here). Reading never changes anything.
import { all, one, fromJson } from './db.js';

/** The newest published release of a program in a language, or null. */
export async function publishedRelease(program, lang = 'en') {
  const r = await one("SELECT * FROM content_releases WHERE language = ? AND program_code = ? AND status = 'published' ORDER BY release_no DESC LIMIT 1", [lang, program]);
  return r ? { ...r, units: fromJson(r.units) } : null;
}
export async function releaseById(id) { const r = await one('SELECT * FROM content_releases WHERE id = ?', [id]); return r ? { ...r, units: fromJson(r.units) } : null; }
export async function getUnit(code, version, lang = 'en') {
  const r = await one('SELECT code, version, language, level_band, status, title, content FROM topic_units WHERE code = ? AND version = ? AND language = ?', [code, version, lang]);
  return r ? { ...r, content: fromJson(r.content) } : null;
}
export async function getProgram(code, version) {
  const r = await one('SELECT code, version, duration_days, config, status FROM programs WHERE code = ? AND version = ?', [code, version]);
  return r ? { ...r, config: fromJson(r.config) } : null;
}
export async function getDayCard(program, daysVersion, lang, dayNo) {
  const r = await one('SELECT day_no, day_type, primary_unit, card FROM program_days WHERE program_code = ? AND days_version = ? AND language = ? AND day_no = ?', [program, daysVersion, lang, dayNo]);
  return r ? { ...r, card: fromJson(r.card) } : null;
}
export async function bankItems(version, lang = 'en') {
  return (await all('SELECT code, kind, skill, unit_code, difficulty, variant_group, payload FROM assessment_items WHERE version = ? AND language = ? AND status <> ?', [version, lang, 'retired'])).map((r) => ({ ...r, payload: fromJson(r.payload) }));
}
export async function ruleSet(version) { const r = await one('SELECT version, config, status FROM adaptation_rule_sets WHERE version = ?', [version]); return r ? { ...r, config: fromJson(r.config) } : null; }
export async function releases(lang = 'en') { return all('SELECT id, language, program_code, release_no, status, manifest_checksum, created_at, published_at FROM content_releases WHERE language = ? ORDER BY program_code, release_no', [lang]); }

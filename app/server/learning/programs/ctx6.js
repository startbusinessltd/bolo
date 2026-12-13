// Shared helpers of the M6 modules (revision, catch-up, milestones, gates, report, switch, pause): load an enrollment with its release, program,
// day cards and units; a stable hash for previews; small date helpers. Reads only. Content of a release never changes, so it is cached.
import crypto from 'node:crypto';
import { one } from '../repo/db.js';
import { getProgram, getUnit, releaseById } from '../repo/content.js';
import { getRules } from '../rules.js';
import { loadCards } from './roadmap.js';
import { HttpError } from './common.js';

const programCache = new Map(); const cardCache = new Map(); const unitCache = new Map();
export const clearCtxCaches = () => { programCache.clear(); cardCache.clear(); unitCache.clear(); };

export async function programOf(code, version) {
  const k = `${code}:${version}`;
  if (!programCache.has(k)) programCache.set(k, (await getProgram(code, version))?.config || null);
  return programCache.get(k);
}
export async function cardsOf(program, daysVersion, lang) {
  const k = `${program}:${daysVersion}:${lang}`;
  if (!cardCache.has(k)) cardCache.set(k, await loadCards(program, daysVersion, lang));
  return cardCache.get(k);
}
export async function unitContent(code, version, lang) {
  const k = `${code}:${version}:${lang}`;
  if (!unitCache.has(k)) unitCache.set(k, (await getUnit(code, version, lang))?.content || null);
  return unitCache.get(k);
}
/** { CODE: unit file } for the codes the release teaches. */
export async function unitsOfRelease(rel, lang, codes) {
  const out = {};
  for (const c of new Set(codes)) { const v = rel.units?.[c]; if (!v) continue; const u = await unitContent(c, v, lang); if (u) out[c] = u; }
  return out;
}

/** The learner's enrollment (404 when it is not theirs, S5) with release, program config, cards and the merged rules. */
export async function loadEnrollment(mobile, id) {
  const e = await one('SELECT * FROM enrollments WHERE id = ? AND mobile = ?', [id, mobile]);
  if (!e) throw new HttpError(404, 'NOT_FOUND');
  const rel = await releaseById(e.release_id);
  const program = rel ? await programOf(e.program_code, rel.program_version) : null;
  if (!rel || !program) throw new HttpError(422, 'CONTENT_NOT_READY');
  const cards = await cardsOf(e.program_code, rel.days_version, e.target_lang);
  const rules = (await getRules()).rules;
  return { e, rel, program, cards, rules, lang: e.target_lang, explain: e.explain_lang || 'hi', mobile };
}

export const sha = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const dayStr = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
/** The primary units of the day cards from day `fromDay` (exclusive) to `toDay` (inclusive). */
export const primaryUnits = (cards, fromDay, toDay) => [...new Set(cards.filter((c) => c.day > fromDay && c.day <= toDay).flatMap((c) => (c.unitRefs || []).filter((r) => r.role === 'primary').map((r) => r.unit)))];

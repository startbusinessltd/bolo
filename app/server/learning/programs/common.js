// Small helpers shared by the program routes (M4): error replies, input readers, language text, dates. No database access here.
import { isDbUnavailable } from '../../db/pool.js';
import { COURSE_LANGS, EXPLAIN_LANGS } from '../../course.js';

export const PROGRAMS = ['p20', 'p30', 'p45'];
/** The five goals of the paths (D-21). */
export const GOALS = ['daily', 'travel', 'work', 'study', 'confidence'];
export const LEARNER_TYPES = ['student', 'jobseeker', 'professional', 'daily'];
export const SELF_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export { COURSE_LANGS, EXPLAIN_LANGS };

/** Thrown inside a handler to answer with a status and an error code. */
export class HttpError extends Error {
  constructor(status, code, extra = {}) { super(code); this.status = status; this.code = code; this.extra = extra; }
}
export const fail = (res, status, error, extra = {}) => res.status(status).json({ error, ...extra });

/** Wraps a handler: HttpError -> its answer, database down -> 503 DB_DOWN, anything else -> 500 (logged by code only: SQL messages can carry values). */
export const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    if (res.headersSent) return;
    if (e instanceof HttpError) return fail(res, e.status, e.code, e.extra);
    if (isDbUnavailable(e)) return fail(res, 503, 'DB_DOWN');
    console.error('learning: request failed', e?.sqlState ? (e.code || 'sql') : String(e?.stack || e?.name || 'error').split('\n').slice(0, 3).join(' | '));
    return fail(res, 500, 'SERVER_ERROR');
  }
};

/** A positive integer id from a URL part, or null. */
export const idOf = (v) => (/^[1-9][0-9]{0,15}$/.test(String(v ?? '')) ? Number(v) : null);
/** A JSON number that is a whole number inside [lo, hi], else null. Strings are not accepted. */
export const intIn = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);

/** True for a real calendar date written YYYY-MM-DD. */
export function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

/** A language-keyed text ({ en, hi, ... }) resolved for the learner: explain language, then hi, then en. */
export function lText(v, explain = 'hi') {
  if (typeof v === 'string') return v;
  if (!v || typeof v !== 'object') return '';
  return v[explain] ?? v.hi ?? v.en ?? '';
}

/** The learning-language codes the app knows (contract G14: all 16 stay). */
export const knownLang = (l) => typeof l === 'string' && COURSE_LANGS.includes(l);
export const knownExplain = (l) => typeof l === 'string' && EXPLAIN_LANGS.includes(l);

/** Mobile of the signed-in account (from the token only, S5). */
export const mobileOf = (req) => String(req.user?.mobile || '');

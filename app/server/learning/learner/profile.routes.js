// Learner profile routes (contract 8.1): GET and PUT /api/learner/profile. The one shared learner profile (learner_profiles).
// Mounted by the learning loader when PROGRAMS_ON is on. The account comes from the token only (S5); optimistic concurrency by `version` (G12).
import { query } from '../repo/db.js';
import { ensureProfile, skillHistory } from '../repo/learner.js';
import { activeEnrollment } from '../repo/enrollment.js';
import { now } from '../clock.js';
import { SKILLS } from '../scoring.js';
import { GOALS, HttpError, LEARNER_TYPES, SELF_LEVELS, intIn, isDate, knownExplain, knownLang, mobileOf, wrap } from '../programs/common.js';

const PREF_DEFAULTS = { cameraOk: false, micOk: false, retentionDays: 30, tutorSpeed: 'normal', hints: 'off' };

/** The 8.1 profile object (the stored row, shaped for the phone). */
export function profileView(p) {
  return {
    explainLang: p.explain_lang, targetLang: p.target_lang, goal: p.goal, learnerType: p.learner_type, minutesPerDay: p.minutes_per_day, deadlineOn: p.deadline_on,
    selfLevel: p.self_level, aiLevel: p.ai_level, aiLevelAt: p.ai_level_at ? new Date(p.ai_level_at).toISOString() : null,
    skills: Object.fromEntries(SKILLS.map((s) => [s, p.skills?.[s] ?? null])), prefs: { ...PREF_DEFAULTS, ...(p.prefs || {}) }, version: p.version,
  };
}

/** Reads the allowed fields of a PUT body. Returns { sets:[sql fragment], vals:[...] } or throws 400. Unknown fields are ignored; bad values are refused. */
function readChanges(b, current) {
  const sets = []; const vals = [];
  const put = (col, v) => { sets.push(`${col} = ?`); vals.push(v); };
  const bad = () => { throw new HttpError(400, 'BAD_INPUT'); };
  if (b.explainLang !== undefined) { if (!knownExplain(b.explainLang)) bad(); put('explain_lang', b.explainLang); }
  if (b.targetLang !== undefined) { if (!knownLang(b.targetLang)) bad(); put('target_lang', b.targetLang); }
  if (b.goal !== undefined) { if (!GOALS.includes(b.goal)) bad(); put('goal', b.goal); }
  if (b.learnerType !== undefined) { if (b.learnerType !== '' && !LEARNER_TYPES.includes(b.learnerType)) bad(); put('learner_type', b.learnerType); }
  if (b.minutesPerDay !== undefined) { if (b.minutesPerDay === null) put('minutes_per_day', null); else { const m = intIn(b.minutesPerDay, 10, 120); if (m === null) bad(); put('minutes_per_day', m); } }
  if (b.deadlineOn !== undefined) { if (b.deadlineOn === null) put('deadline_on', null); else { if (!isDate(b.deadlineOn)) bad(); put('deadline_on', b.deadlineOn); } }
  if (b.selfLevel !== undefined) { if (b.selfLevel === null) put('self_level', null); else { if (!SELF_LEVELS.includes(b.selfLevel)) bad(); put('self_level', b.selfLevel); } }
  if (b.prefs !== undefined) {
    if (!b.prefs || typeof b.prefs !== 'object' || Array.isArray(b.prefs)) bad();
    const next = { ...PREF_DEFAULTS, ...(current.prefs || {}) }; const p = b.prefs;
    if (p.cameraOk !== undefined) { if (typeof p.cameraOk !== 'boolean') bad(); next.cameraOk = p.cameraOk; }
    if (p.micOk !== undefined) { if (typeof p.micOk !== 'boolean') bad(); next.micOk = p.micOk; }
    if (p.retentionDays !== undefined) { const d = intIn(p.retentionDays, 7, 90); if (d === null) bad(); next.retentionDays = d; }
    if (p.tutorSpeed !== undefined) { if (!['slow', 'normal'].includes(p.tutorSpeed)) bad(); next.tutorSpeed = p.tutorSpeed; }
    if (p.hints !== undefined) { if (!['off', 'private', 'end'].includes(p.hints)) bad(); next.hints = p.hints; }
    put('prefs', JSON.stringify(next));
  }
  return { sets, vals };
}

export function mount(router, deps) {
  const { auth, adultsOnly, limit, obj } = deps;

  router.get('/learner/profile', auth, adultsOnly, limit('learner.profile', 60, 60000), wrap(async (req, res) => {
    const mobile = mobileOf(req);
    const p = await ensureProfile(mobile);                                    // created on the first call
    const enr = await activeEnrollment(mobile, p.target_lang);
    const hist = (await skillHistory(mobile, 20)).reverse().map((h) => ({ at: new Date(h.taken_at).toISOString(), source: h.source, overall: h.overall ?? null }));
    res.json({ profile: profileView(p), activeEnrollmentId: enr ? enr.id : null, history: hist });
  }));

  router.put('/learner/profile', auth, adultsOnly, limit('learner.profile.put', 20, 60000), wrap(async (req, res) => {
    const mobile = mobileOf(req);
    const b = obj(req.body);
    if (!Number.isInteger(b.version) || b.version < 1) throw new HttpError(400, 'BAD_INPUT');
    const cur = await ensureProfile(mobile);
    const { sets, vals } = readChanges(b, cur);
    if (sets.length) {
      const [r] = await query(`UPDATE learner_profiles SET ${sets.join(', ')}, version = version + 1, updated_at = ? WHERE mobile = ? AND version = ?`, [...vals, new Date(now()), mobile, b.version]);
      if (r.affectedRows !== 1) throw new HttpError(409, 'CONFLICT');
    } else if (cur.version !== b.version) throw new HttpError(409, 'CONFLICT');
    res.json({ profile: profileView(await ensureProfile(mobile)) });
  }));
}

// Shared learner intelligence routes (contract 8.3, switch LEARNER_ON): what Bolo knows about the learner, recommendations, "this is wrong about me",
// the learner's own consent switch, and a reset. One profile row per account (learner_profiles) is read here; programs, vision and exchange feed it
// through learner_signals and the day / assessment results. The account comes from the token only (S5). No text of the learner is read or written here.
//
//   GET  /api/learner/summary                          the summary of 8.3 (also refreshes the recommendations)
//   GET  /api/learner/intelligence                     "what Bolo knows about me": the summary + consent + what is kept and for how long
//   PUT  /api/learner/intelligence/consent             { on: bool }  off = no new signals, no recommendations (existing data stays until reset)
//   POST /api/learner/intelligence/reset               { scope: 'insights' | 'all', confirm: true }
//   GET  /api/learner/recommendations                  the open ones (at most 3)
//   POST /api/learner/recommendations/:id/act          { action: 'accept' | 'dismiss' }
//   POST /api/learner/patterns/:key/dismiss            the learner says "this is wrong about me"
import { query } from '../repo/db.js';
import { ensureProfile, masteryOf, openRecommendations } from '../repo/learner.js';
import { loadPatterns } from './patterns.js';
import { profileView } from './profile.routes.js';
import { ROUTES, hookSignals, refreshRecommendations } from './recommend.js';
import { startJobs } from './jobs.js';
import { consentOn } from '../signals.js';
import { now } from '../clock.js';
import { HttpError, idOf, mobileOf, wrap } from '../programs/common.js';
import { getRules } from '../rules.js';

export const feature = 'learner';
const KEY = /^[a-z][a-z0-9_.]{0,47}$/;

/** The body of GET /api/learner/summary. */
export async function buildSummary(mobile) {
  const p = await ensureProfile(mobile);
  const lang = p.target_lang;
  await refreshRecommendations(mobile);
  const mastery = (await masteryOf(mobile, lang)).map((m) => ({ unit: m.unit_code, mastery: m.mastery }));
  const topMastery = [...mastery].sort((a, b) => b.mastery - a.mastery || (a.unit < b.unit ? -1 : 1)).slice(0, 5);
  const weakest = [...mastery].sort((a, b) => a.mastery - b.mastery || (a.unit < b.unit ? -1 : 1)).slice(0, 5);
  const patterns = (await loadPatterns(mobile)).filter((x) => !x.dismissed).sort((a, b) => b.total - a.total || (a.key < b.key ? -1 : 1)).slice(0, 10)
    .map((x) => ({ key: x.key, total: x.total, lastSeenAt: new Date(x.lastSeenAt).toISOString(), samples: (x.samples || []).map((s) => String(s?.wrong ?? '')).filter(Boolean).slice(0, 3) }));
  const [[due]] = await query('SELECT COUNT(*) AS n FROM revision_items WHERE mobile = ? AND lang = ? AND due_ms <= ?', [mobile, lang, now()]);
  const recs = (await openRecommendations(mobile)).map((r) => ({ id: Number(r.id), kind: r.kind, reasonCode: r.reason_code, params: r.params || {} }));
  const [[a]] = await query("SELECT (SELECT COUNT(*) FROM enrollments WHERE mobile = ?) + (SELECT COUNT(*) FROM assessments WHERE mobile = ?) AS n", [mobile, mobile]);
  const [[v]] = await query("SELECT COUNT(*) AS n FROM learner_signals WHERE mobile = ? AND module = 'vision'", [mobile]);
  const [[x]] = await query('SELECT (SELECT COUNT(*) FROM exchange_session_stats WHERE mobile = ?) + (SELECT COUNT(*) FROM exchange_profiles WHERE mobile = ? AND enabled = 1) AS n', [mobile, mobile]).catch(() => [[{ n: 0 }]]);
  const prof = profileView(p);
  return {
    profile: prof, skills: prof.skills, band: p.ai_level || null, topMastery, weakest, patterns, revisionDue: Number(due.n), recommendations: recs,
    modules: { program: Number(a.n) > 0, vision: Number(v.n) > 0, exchange: Number(x.n) > 0 },
  };
}

export function mount(router, deps) {
  const { auth, adultsOnly, limit, obj } = deps;
  const guard = [auth, adultsOnly];
  hookSignals();
  startJobs();

  router.get('/learner/summary', ...guard, limit('learner.summary', 60, 60000), wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await buildSummary(mobileOf(req)));
  }));

  router.get('/learner/intelligence', ...guard, limit('learner.intel', 30, 60000), wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const mobile = mobileOf(req);
    const summary = await buildSummary(mobile);
    const [counts] = await query('SELECT signal_key AS k, COUNT(*) AS n, MAX(at) AS last FROM learner_signals WHERE mobile = ? GROUP BY signal_key ORDER BY signal_key', [mobile]);
    const rules = await getRules();
    res.json({
      ...summary,
      consent: await consentOn(mobile),
      signals: counts.map((c) => ({ key: c.k, count: Number(c.n), lastAt: new Date(c.last).toISOString() })),
      kept: { signalsDays: rules.rules.retention?.signalDays ?? 180, sampleDays: rules.rules.retention?.errorSampleDays ?? 30, note: 'estimated' },
    });
  }));

  router.put('/learner/intelligence/consent', ...guard, limit('learner.consent', 20, 60000), wrap(async (req, res) => {
    const mobile = mobileOf(req);
    const b = obj(req.body);
    if (typeof b.on !== 'boolean') throw new HttpError(400, 'BAD_INPUT');
    await ensureProfile(mobile);
    await query("UPDATE learner_profiles SET prefs = JSON_SET(COALESCE(prefs, JSON_OBJECT()), '$.intelligence', CAST(? AS JSON)), version = version + 1, updated_at = ? WHERE mobile = ?", [b.on ? 'true' : 'false', new Date(now()), mobile]);
    await refreshRecommendations(mobile);
    res.json({ ok: true, consent: b.on });
  }));

  router.post('/learner/intelligence/reset', ...guard, limit('learner.reset', 6, 60000), wrap(async (req, res) => {
    const mobile = mobileOf(req);
    const b = obj(req.body);
    if (b.confirm !== true || !['insights', 'all'].includes(b.scope)) throw new HttpError(400, 'BAD_INPUT');
    const out = {};
    const del = async (k, t) => { const [r] = await query(`DELETE FROM ${t} WHERE mobile = ?`, [mobile]); out[k] = r.affectedRows; };
    await del('signals', 'learner_signals'); await del('recommendations', 'learner_recommendations'); await del('patterns', 'learner_error_patterns');
    if (b.scope === 'all') {
      await del('skillHistory', 'learner_skill_history'); await del('mastery', 'topic_mastery');
      await query("UPDATE learner_profiles SET skills = '{}', skills_n = '{}', ai_level = NULL, ai_level_at = NULL, version = version + 1, updated_at = ? WHERE mobile = ?", [new Date(now()), mobile]);
    }
    res.json({ ok: true, scope: b.scope, removed: out });
  }));

  router.get('/learner/recommendations', ...guard, limit('learner.reco', 60, 60000), wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const mobile = mobileOf(req);
    await refreshRecommendations(mobile);
    res.json({ recommendations: (await openRecommendations(mobile)).map((r) => ({ id: Number(r.id), kind: r.kind, reasonCode: r.reason_code, params: r.params || {}, expiresAt: new Date(r.expires_at).toISOString() })) });
  }));

  router.post('/learner/recommendations/:id/act', ...guard, limit('learner.act', 30, 60000), wrap(async (req, res) => {
    const mobile = mobileOf(req);
    const id = idOf(req.params.id);
    const action = obj(req.body).action;
    if (!['accept', 'dismiss'].includes(action)) throw new HttpError(400, 'BAD_INPUT');
    if (!id) throw new HttpError(404, 'NOT_FOUND');
    const [rows] = await query('SELECT id, kind, status, expires_at FROM learner_recommendations WHERE id = ? AND mobile = ?', [id, mobile]);
    if (!rows.length) throw new HttpError(404, 'NOT_FOUND');                      // another learner's id looks the same as no id (S5)
    const r = rows[0];
    if (r.status !== 'open' || new Date(r.expires_at).getTime() <= now()) throw new HttpError(409, 'NOT_OPEN');
    const [u] = await query("UPDATE learner_recommendations SET status = ?, acted_at = ? WHERE id = ? AND mobile = ? AND status = 'open'", [action === 'accept' ? 'accepted' : 'dismissed', new Date(now()), id, mobile]);
    if (u.affectedRows !== 1) throw new HttpError(409, 'NOT_OPEN');
    res.json(action === 'accept' ? { ok: true, route: ROUTES[r.kind] || '/learner' } : { ok: true });
  }));

  router.post('/learner/patterns/:key/dismiss', ...guard, limit('learner.dismiss', 30, 60000), wrap(async (req, res) => {
    const mobile = mobileOf(req);
    const key = String(req.params.key || '');
    if (!KEY.test(key)) throw new HttpError(404, 'NOT_FOUND');
    const [u] = await query('UPDATE learner_error_patterns SET dismissed = 1 WHERE mobile = ? AND pattern_key = ?', [mobile, key]);
    if (u.affectedRows !== 1) throw new HttpError(404, 'NOT_FOUND');
    await refreshRecommendations(mobile);
    res.json({ ok: true });
  }));
}

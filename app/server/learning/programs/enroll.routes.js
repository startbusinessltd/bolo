// Programs, recommendation, enrollment, roadmap routes (contract 8.1, 8.2). Mounted by the learning loader when PROGRAMS_ON is on (G3).
// Signed in, adult, validated input, rate limited per account; the account comes from the token only and another learner's enrollment
// answers 404, not 403 (S5). Nothing here calls the AI.
import { fromJson, one } from '../repo/db.js';
import { getProgram, publishedRelease } from '../repo/content.js';
import { getProfile } from '../repo/learner.js';
import { getRules } from '../rules.js';
import { istDay } from '../clock.js';
import { startFromRow } from './assessment.js';
import { creditedUnits } from '../learner/placement.js';
import { alternatives, deadlineDays, explainKeys, recommend } from './recommend.js';
import { createEnrollment, currentView, roadmapView, uncreditDay } from './roadmap.js';
import { GOALS, HttpError, LEARNER_TYPES, PROGRAMS, idOf, intIn, isDate, knownLang, lText, mobileOf, wrap } from './common.js';

const goalOf = (v) => (GOALS.includes(v) ? v : null);

export function mount(router, deps) {
  const { auth, adultsOnly, limit, obj, text, track } = deps;
  const guard = (name, max) => [auth, adultsOnly, limit(name, max, 60000)];

  // ---- GET /api/programs?lang=en: only published releases, text in the learner's explain language
  router.get('/programs', ...guard('programs.list', 60), wrap(async (req, res) => {
    const mobile = mobileOf(req);
    const profile = await getProfile(mobile);
    const lang = text(req.query.lang, 8) || profile?.target_lang || 'en';
    if (!knownLang(lang)) throw new HttpError(400, 'BAD_INPUT');
    const explain = profile?.explain_lang || 'hi';
    const programs = [];
    for (const code of PROGRAMS) {
      const rel = await publishedRelease(code, lang);
      if (!rel) continue;
      const p = await getProgram(code, rel.program_version);
      if (!p) continue;
      const c = p.config;
      programs.push({
        code, label: lText(c.label, explain), badge: c.badge, durationDays: c.durationDays, dailyMinutes: c.dailyMinutes, goalText: lText(c.goalText, explain),
        phases: (c.phases || []).map((ph) => ({ key: ph.key, label: lText(ph.label, explain), days: ph.days })),
        milestoneDays: (c.milestones || []).map((m) => m.day), milestones: (c.milestones || []).map((m) => ({ key: m.key, day: m.day, kind: m.kind })),
        gating: c.gating, releaseId: rel.id,
      });
    }
    res.json({ lang, programs });
  }));

  // ---- POST /api/programs/recommend
  router.post('/programs/recommend', ...guard('programs.recommend', 30), wrap(async (req, res) => {
    const mobile = mobileOf(req);
    const b = obj(req.body);
    const lang = text(b.lang, 8); const goal = goalOf(text(b.goal, 12));
    const minutes = intIn(b.minutesPerDay, 10, 120);
    if (!knownLang(lang) || !goal || minutes === null) throw new HttpError(400, 'BAD_INPUT');
    if (b.learnerType !== undefined && b.learnerType !== '' && !LEARNER_TYPES.includes(b.learnerType)) throw new HttpError(400, 'BAD_INPUT');
    const today = istDay();
    let dd = null;
    if (b.deadlineOn !== undefined && b.deadlineOn !== null && b.deadlineOn !== '') {
      if (!isDate(b.deadlineOn)) throw new HttpError(400, 'BAD_INPUT');
      dd = deadlineDays(b.deadlineOn, today);
      if (dd < 0) throw new HttpError(400, 'BAD_INPUT');
    }
    let start = null; let assessment = null;
    if (b.assessmentId !== undefined && b.assessmentId !== null) {
      const aid = idOf(String(b.assessmentId));
      if (!aid || typeof b.assessmentId !== 'number') throw new HttpError(400, 'BAD_INPUT');
      assessment = await one('SELECT id, lang, kind, status, scores, items FROM assessments WHERE id = ? AND mobile = ?', [aid, mobile]);
      if (!assessment) throw new HttpError(404, 'NOT_FOUND');
      if (assessment.kind !== 'initial' || assessment.lang !== lang) throw new HttpError(400, 'BAD_INPUT');
      if (!['scored', 'partial', 'skipped'].includes(assessment.status)) throw new HttpError(422, 'ASSESSMENT_NOT_READY');
      start = startFromRow(assessment);                                      // skipped or without an overall = no starting point
    }
    const available = [];
    for (const code of PROGRAMS) if (await publishedRelease(code, lang)) available.push(code);
    const rules = (await getRules()).rules;
    const r = recommend({ minutesPerDay: minutes, goal, deadlineDays: dd, start }, rules.recommend);
    if (!available.includes(r.programCode)) throw new HttpError(422, 'NO_PROGRAM');
    const body = {
      programCode: r.programCode, ruleId: r.ruleId, reasonKey: r.reasonKey, alternatives: alternatives(r.programCode, available),
      explain: explainKeys(r, { usedAssessment: !!start }), noStartingPoint: r.noStartingPoint,
    };
    if (start && assessment) {
      const rel = await publishedRelease('p45', lang);
      body.placementPreview = { creditedUnits: creditedUnits(fromJson(assessment.items) || [], rules.placement, rel ? new Set(Object.keys(rel.units || {})) : null) };
    }
    try { track?.('program_recommended', { program: r.programCode, rule: r.ruleId }, { mobile }); } catch { /* never breaks a request */ }
    res.json(body);
  }));

  // ---- POST /api/enrollments
  router.post('/enrollments', ...guard('enroll.create', 20), wrap(async (req, res) => {
    const mobile = mobileOf(req);
    const b = obj(req.body);
    const lang = text(b.lang, 8); const programCode = text(b.programCode, 8);
    const minutes = intIn(b.minutesPerDay, 10, 120);
    if (!knownLang(lang) || !PROGRAMS.includes(programCode) || minutes === null) throw new HttpError(400, 'BAD_INPUT');
    const goal = goalOf(text(b.goal, 12));
    if (!goal) throw new HttpError(422, 'GOAL_BAD');
    let deadlineOn = null;
    if (b.deadlineOn !== undefined && b.deadlineOn !== null && b.deadlineOn !== '') {
      if (!isDate(b.deadlineOn) || deadlineDays(b.deadlineOn, istDay()) < 0) throw new HttpError(400, 'BAD_INPUT');
      deadlineOn = b.deadlineOn;
    }
    const startOn = b.startOn === undefined ? 'today' : text(b.startOn, 10);
    if (!['today', 'tomorrow'].includes(startOn)) throw new HttpError(400, 'BAD_INPUT');
    let initialAssessmentId = null;
    if (b.initialAssessmentId !== undefined && b.initialAssessmentId !== null) {
      if (typeof b.initialAssessmentId !== 'number' || !idOf(String(b.initialAssessmentId))) throw new HttpError(400, 'BAD_INPUT');
      initialAssessmentId = b.initialAssessmentId;
    }
    const rec = obj(b.recommendation);
    const ruleId = text(rec.ruleId, 12); const recommended = text(rec.recommended, 8);
    const okRule = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'default', 'MANUAL'].includes(ruleId);
    if (!okRule || !PROGRAMS.includes(recommended)) throw new HttpError(400, 'BAD_INPUT');
    const out = await createEnrollment(mobile, { lang, programCode, goal, minutesPerDay: minutes, deadlineOn, startOn, initialAssessmentId, recommendation: { ruleId, recommended } });
    try { track?.('program_enrolled', { program: programCode, placement: !!out.placement?.creditedUnits?.length }, { mobile }); } catch { /* never breaks a request */ }
    res.json(out);
  }));

  // ---- GET /api/enrollments/current?lang=en
  router.get('/enrollments/current', ...guard('enroll.current', 60), wrap(async (req, res) => {
    const mobile = mobileOf(req);
    const profile = await getProfile(mobile);
    const lang = text(req.query.lang, 8) || profile?.target_lang || 'en';
    if (!knownLang(lang)) throw new HttpError(400, 'BAD_INPUT');
    res.json(await currentView(mobile, lang));
  }));

  // ---- GET /api/enrollments/:id/roadmap
  router.get('/enrollments/:id/roadmap', ...guard('enroll.roadmap', 60), wrap(async (req, res) => {
    const id = idOf(req.params.id);
    const out = id ? await roadmapView(mobileOf(req), id) : null;
    if (!out) throw new HttpError(404, 'NOT_FOUND');
    res.json(out);
  }));

  // ---- POST /api/enrollments/:id/days/:seq/uncredit ("teach me this day anyway")
  router.post('/enrollments/:id/days/:seq/uncredit', ...guard('enroll.uncredit', 20), wrap(async (req, res) => {
    const id = idOf(req.params.id); const seq = idOf(req.params.seq);
    if (!id || !seq) throw new HttpError(404, 'NOT_FOUND');
    res.json(await uncreditDay(mobileOf(req), id, seq));
  }));
}

// Report and enrollment-list routes (contract 8.2, 8.5). Mounted when PROGRAMS_ON is on (G3).
import { all } from '../repo/db.js';
import { HttpError, idOf, knownLang, mobileOf, wrap } from './common.js';
import { getReport, refreshSummary } from './report.js';
import { dayStr } from './ctx6.js';

const STATUSES = ['active', 'paused', 'completed', 'switched', 'stopped'];

export function mount(router, deps) {
  const { auth, adultsOnly, limit, text } = deps;
  const guard = (name, max) => [auth, adultsOnly, limit(name, max, 60000)];

  // the finished paths of a learner (the app finds a completed path here; GET /enrollments/current only answers an active or paused one)
  router.get('/enrollments', ...guard('enr.list', 60), wrap(async (req, res) => {
    const status = text(req.query.status, 10) || 'all'; const lang = text(req.query.lang, 8);
    if ((status !== 'all' && !STATUSES.includes(status)) || (lang && !knownLang(lang))) throw new HttpError(400, 'BAD_INPUT');
    const rows = await all(`SELECT e.id, e.program_code, e.target_lang, e.status, e.started_on, e.planned_end, e.completed_at, e.days_total, e.learning_days_done, e.extension_days,
      (SELECT COUNT(*) FROM learning_reports r WHERE r.enrollment_id = e.id AND r.kind = 'final' AND r.status = 'ready') AS rep FROM enrollments e WHERE e.mobile = ?${status === 'all' ? '' : ' AND e.status = ?'}${lang ? ' AND e.target_lang = ?' : ''} ORDER BY e.id DESC LIMIT 50`,
    [mobileOf(req), ...(status === 'all' ? [] : [status]), ...(lang ? [lang] : [])]);
    res.json({ enrollments: rows.map((r) => ({ id: r.id, programCode: r.program_code, lang: r.target_lang, status: r.status, startedOn: dayStr(r.started_on), plannedEnd: dayStr(r.planned_end), completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null, daysTotal: r.days_total, learningDaysDone: r.learning_days_done, extensionDays: r.extension_days, reportReady: Number(r.rep) > 0 })) });
  }));

  router.get('/enrollments/:id/report', ...guard('report.get', 60), wrap(async (req, res) => {
    const id = idOf(req.params.id); if (!id) throw new HttpError(404, 'NOT_FOUND');
    const period = text(req.query.period, 4) || null;
    if (period && !/^w[1-9]$/.test(period)) throw new HttpError(400, 'BAD_INPUT');
    const r = await getReport(mobileOf(req), id, period);
    if (r.none) throw new HttpError(404, 'NO_REPORT');
    if (!r.ready) { res.status(202).json({ status: 'pending' }); return; }
    res.json(r.report);
  }));

  router.post('/enrollments/:id/report/refresh', ...guard('report.refresh', 10), wrap(async (req, res) => {
    const id = idOf(req.params.id); if (!id) throw new HttpError(404, 'NOT_FOUND');
    const mobile = mobileOf(req);
    const exists = await getReport(mobile, id);
    if (!exists.ready || exists.report.kind === 'weekly') throw new HttpError(404, 'NO_REPORT');
    // one `lesson` use, through the existing usage middleware (a 429 is answered there and nothing changes)
    if (deps.daily) {
      const ok = await new Promise((resolve) => { let done = false; res.once('finish', () => { if (!done) resolve(false); }); deps.daily('lesson')(req, res, () => { done = true; resolve(true); }); });
      if (!ok) return;
    }
    const out = await refreshSummary(mobile, id, { llm: deps.llm });
    if (out?.summary?.state !== 'ai' && deps.refundUse) { try { await deps.refundUse(req); } catch { /* never breaks a request */ } }
    res.json(out);
  }));
}

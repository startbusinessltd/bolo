// Assessment routes (contract 8.1): start, answer, submit, skip. Mounted by the learning loader when PROGRAMS_ON is on (G3).
// Every route: signed in, adult, rate limited per account, the account comes from the token only (S5).
import { answerAssessment, skipAssessment, startAssessment, submitAssessment } from './assessment.js';
import { HttpError, idOf, knownLang, mobileOf, wrap } from './common.js';
import { one } from '../repo/db.js';
import { startMilestone, startMini } from './milestones.js';

const KINDS = ['initial', 'mini', 'checkpoint', 'listening', 'stage', 'final', 'retest'];
const REQUEST_ID = /^[A-Za-z0-9_-]{8,40}$/;
const HOUR = 3600000;

export function mount(router, deps) {
  const { auth, adultsOnly, limit, obj, text, list } = deps;
  const guard = (name, max) => [auth, adultsOnly, limit(name, max, HOUR)];

  router.post('/assessments', ...guard('assess.start', 10), wrap(async (req, res) => {
    const b = obj(req.body);
    const lang = text(b.lang, 8); const kind = text(b.kind, 12) || 'initial';
    if (!knownLang(lang) || !KINDS.includes(kind)) throw new HttpError(400, 'BAD_INPUT');
    if (kind === 'initial') { res.json(await startAssessment(mobileOf(req), { lang, kind })); return; }
    // the other kinds belong to an enrollment: the milestone routes are the main door, this one reaches the same code
    const enrollmentId = typeof b.enrollmentId === 'number' ? idOf(String(b.enrollmentId)) : null;
    if (!enrollmentId) throw new HttpError(400, 'BAD_INPUT');
    const mobile = mobileOf(req);
    if (kind === 'mini') {
      const row = await one("SELECT e.seq FROM enrollment_days e JOIN enrollments n ON n.id = e.enrollment_id WHERE n.id = ? AND n.mobile = ? AND e.kind = 'mini_assessment' AND e.state IN ('planned','in_progress') ORDER BY e.seq LIMIT 1", [enrollmentId, mobile]);
      if (!row) throw new HttpError(409, 'NOT_NOW', { reason: 'NO_MINI_DUE' });
      res.json(await startMini(mobile, enrollmentId, row.seq)); return;
    }
    const key = text(b.milestoneKey, 12);
    if (!/^[a-z0-9]{2,12}$/.test(key)) throw new HttpError(400, 'BAD_INPUT');
    res.json(await startMilestone(mobile, enrollmentId, key));
  }));

  router.post('/assessments/:id/answer', ...guard('assess.answer', 120), wrap(async (req, res) => {
    const id = idOf(req.params.id);
    if (!id) throw new HttpError(404, 'NOT_FOUND');
    res.json(await answerAssessment(mobileOf(req), id, obj(req.body)));
  }));

  router.post('/assessments/:id/submit', ...guard('assess.submit', 10), wrap(async (req, res) => {
    const id = idOf(req.params.id);
    if (!id) throw new HttpError(404, 'NOT_FOUND');
    const b = obj(req.body);
    if (!REQUEST_ID.test(text(b.clientRequestId, 40))) throw new HttpError(400, 'BAD_INPUT');
    const rubricTexts = list(b.rubricTexts).slice(0, 6).map((x) => ({ code: text(obj(x).code, 40), text: text(obj(x).text, 600) })).filter((x) => x.code && x.text);
    const out = await submitAssessment(mobileOf(req), id, { rubricTexts }, { req, res, daily: deps.daily, refundUse: deps.refundUse, track: deps.track, llm: deps.llm });
    if (out === null) return;                                               // the usage check already answered (429)
    res.json(out);
  }));

  router.post('/assessments/:id/skip', ...guard('assess.skip', 10), wrap(async (req, res) => {
    const id = idOf(req.params.id);
    if (!id) throw new HttpError(404, 'NOT_FOUND');
    res.json(await skipAssessment(mobileOf(req), id));
  }));
}

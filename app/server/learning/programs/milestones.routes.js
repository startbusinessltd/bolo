// Milestone routes (contract 8.2): start and submit a checkpoint, listening check, stage test or final. Mounted when PROGRAMS_ON is on (G3).
import { one } from '../repo/db.js';
import { submitAssessment } from './assessment.js';
import { HttpError, idOf, mobileOf, wrap } from './common.js';
import { startMilestone } from './milestones.js';
import { loadEnrollment } from './ctx6.js';

const REQUEST_ID = /^[A-Za-z0-9_-]{8,40}$/;
const KEY = /^[a-z0-9]{2,12}$/;

export function mount(router, deps) {
  const { auth, adultsOnly, limit, obj, text, list } = deps;
  const guard = (name, max) => [auth, adultsOnly, limit(name, max, 60000)];

  router.post('/enrollments/:id/milestones/:key/start', ...guard('ms.start', 20), wrap(async (req, res) => {
    const id = idOf(req.params.id);
    if (!id || !KEY.test(req.params.key)) throw new HttpError(404, 'NOT_FOUND');
    res.json(await startMilestone(mobileOf(req), id, req.params.key));
  }));

  router.post('/enrollments/:id/milestones/:key/submit', ...guard('ms.submit', 20), wrap(async (req, res) => {
    const id = idOf(req.params.id);
    if (!id || !KEY.test(req.params.key)) throw new HttpError(404, 'NOT_FOUND');
    const b = obj(req.body);
    const aid = typeof b.assessmentId === 'number' ? idOf(String(b.assessmentId)) : null;
    if (!aid || !REQUEST_ID.test(text(b.clientRequestId, 40))) throw new HttpError(400, 'BAD_INPUT');
    const mobile = mobileOf(req);
    await loadEnrollment(mobile, id);                                           // 404 when the enrollment is not this learner's
    const a = await one('SELECT id FROM assessments WHERE id = ? AND mobile = ? AND enrollment_id = ? AND milestone_key = ?', [aid, mobile, id, req.params.key]);
    if (!a) throw new HttpError(404, 'NOT_FOUND');
    const rubricTexts = list(b.rubricTexts).slice(0, 6).map((x) => ({ code: text(obj(x).code, 40), text: text(obj(x).text, 600) })).filter((x) => x.code && x.text);
    const out = await submitAssessment(mobile, aid, { rubricTexts }, { req, res, daily: deps.daily, refundUse: deps.refundUse, track: deps.track, llm: deps.llm });
    if (out === null) return;                                                   // the usage check already answered (429)
    res.json(out);
  }));
}

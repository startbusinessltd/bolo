// Level routes (docs/features/level-progression-CONTRACT.md): the levels of an enrollment and the level checkpoint. Mounted when PROGRAMS_ON is on;
// registers nothing unless LEVELS_ON is on too, so with the switch off these paths answer 404 as before.
// Signed in, adult, rate limited per account; the account comes from the token only; another learner's enrollment = 404.
import { levelsOn } from '../levels/config.js';
import { levelsView, startCheckpoint, submitCheckpoint } from '../levels/service.js';
import { HttpError, idOf, mobileOf, wrap } from './common.js';

const REQUEST_ID = /^[A-Za-z0-9_-]{8,40}$/;

export function mount(router, deps) {
  if (!levelsOn()) return;
  const { auth, adultsOnly, limit, obj, text, list } = deps;
  const guard = (name, max) => [auth, adultsOnly, limit(name, max, 60000)];
  const ids = (req) => {
    const id = idOf(req.params.id); const n = req.params.n === undefined ? null : idOf(req.params.n);
    if (!id || (req.params.n !== undefined && !n)) throw new HttpError(404, 'NOT_FOUND');
    return { id, n };
  };

  router.get('/enrollments/:id/levels', ...guard('levels.read', 60), wrap(async (req, res) => {
    res.json(await levelsView(mobileOf(req), ids(req).id, req.query));
  }));

  router.post('/enrollments/:id/levels/:n/checkpoint/start', ...guard('levels.start', 20), wrap(async (req, res) => {
    const { id, n } = ids(req);
    if (!REQUEST_ID.test(text(obj(req.body).clientRequestId, 40))) throw new HttpError(400, 'BAD_INPUT');
    res.json(await startCheckpoint(mobileOf(req), id, n));
  }));

  router.post('/enrollments/:id/levels/:n/checkpoint/submit', ...guard('levels.submit', 20), wrap(async (req, res) => {
    const { id, n } = ids(req);
    const b = obj(req.body);
    const assessmentId = typeof b.assessmentId === 'number' ? idOf(String(b.assessmentId)) : null;
    if (!REQUEST_ID.test(text(b.clientRequestId, 40)) || (b.assessmentId !== undefined && !assessmentId)) throw new HttpError(400, 'BAD_INPUT');
    const rubricTexts = list(b.rubricTexts).slice(0, 6).map((x) => ({ code: text(obj(x).code, 40), text: text(obj(x).text, 600) })).filter((x) => x.code && x.text);
    const out = await submitCheckpoint(mobileOf(req), id, n, { assessmentId, rubricTexts, reqLangs: b }, { req, res, daily: deps.daily, refundUse: deps.refundUse, track: deps.track, llm: deps.llm });
    if (out === null) return;                                                   // the usage check already answered (429)
    res.json(out);
  }));
}

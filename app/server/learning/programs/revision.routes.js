// Revision routes (contract 8.2): GET revision/due, POST revision/review. Mounted by the learning loader when PROGRAMS_ON is on (G3).
import { HttpError, idOf, intIn, mobileOf, wrap } from './common.js';
import { loadEnrollment } from './ctx6.js';
import { applyReview, dueList, weakList } from './revision.js';

const REQ = /^[A-Za-z0-9_.:-]{6,40}$/;

export function mount(router, deps) {
  const { auth, adultsOnly, limit, obj } = deps;
  const guard = (name, max) => [auth, adultsOnly, limit(name, max, 60000)];

  router.get('/enrollments/:id/revision/due', ...guard('rev.due', 60), wrap(async (req, res) => {
    const id = idOf(req.params.id); if (!id) throw new HttpError(404, 'NOT_FOUND');
    const lim = req.query.limit === undefined ? 20 : Number(req.query.limit);
    if (!Number.isInteger(lim) || lim < 1 || lim > 100) throw new HttpError(400, 'BAD_INPUT');
    res.json(await dueList(await loadEnrollment(mobileOf(req), id), lim));
  }));

  router.get('/enrollments/:id/revision/weak', ...guard('rev.weak', 60), wrap(async (req, res) => {
    const id = idOf(req.params.id); if (!id) throw new HttpError(404, 'NOT_FOUND');
    const lim = req.query.limit === undefined ? 20 : Number(req.query.limit);
    if (!Number.isInteger(lim) || lim < 1 || lim > 100) throw new HttpError(400, 'BAD_INPUT');
    res.json(await weakList(await loadEnrollment(mobileOf(req), id), lim));
  }));

  router.post('/enrollments/:id/revision/review', ...guard('rev.review', 240), wrap(async (req, res) => {
    const id = idOf(req.params.id); if (!id) throw new HttpError(404, 'NOT_FOUND');
    const ctx = await loadEnrollment(mobileOf(req), id);
    const b = obj(req.body);
    const grade = intIn(b.grade, 1, 4);
    if (typeof b.itemKey !== 'string' || b.itemKey.length > 80 || !/^[A-Z0-9]+\.[A-Za-z0-9_.-]+$/.test(b.itemKey) || grade === null) throw new HttpError(400, 'BAD_INPUT');
    if (b.clientRequestId !== undefined && !(typeof b.clientRequestId === 'string' && REQ.test(b.clientRequestId))) throw new HttpError(400, 'BAD_INPUT');
    if (b.card !== undefined && (typeof b.card !== 'object' || b.card === null || Array.isArray(b.card))) throw new HttpError(400, 'BAD_CARD');
    const out = await applyReview(ctx.mobile, ctx.lang, ctx.program.revision?.ladderDays, { itemKey: b.itemKey, grade, card: b.card });
    if (!out) throw new HttpError(404, 'NO_ITEM');
    res.json(out);
  }));
}

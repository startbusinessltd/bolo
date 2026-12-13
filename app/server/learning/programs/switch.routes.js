// Path switching routes (contract 8.2). Mounted when PROGRAMS_ON is on (G3).
import { HttpError, PROGRAMS, idOf, mobileOf, wrap } from './common.js';
import { switchConfirm, switchPreview } from './switch.js';

export function mount(router, deps) {
  const { auth, adultsOnly, limit, obj, text, track } = deps;
  const guard = (name, max) => [auth, adultsOnly, limit(name, max, 60000)];

  router.post('/enrollments/:id/switch/preview', ...guard('switch.preview', 20), wrap(async (req, res) => {
    const id = idOf(req.params.id); const to = text(obj(req.body).toProgram, 8);
    if (!id) throw new HttpError(404, 'NOT_FOUND');
    if (!PROGRAMS.includes(to)) throw new HttpError(400, 'BAD_INPUT');
    res.json(await switchPreview(mobileOf(req), id, to));
  }));

  router.post('/enrollments/:id/switch/confirm', ...guard('switch.confirm', 20), wrap(async (req, res) => {
    const id = idOf(req.params.id); const b = obj(req.body);
    const to = text(b.toProgram, 8); const hash = text(b.previewHash, 64);
    if (!id) throw new HttpError(404, 'NOT_FOUND');
    if (!PROGRAMS.includes(to) || !/^[a-f0-9]{64}$/.test(hash)) throw new HttpError(400, 'BAD_INPUT');
    res.json(await switchConfirm(mobileOf(req), id, to, hash, { track }));
  }));
}

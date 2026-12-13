// Catch-up, pause, resume, stop routes (contract 8.2). Mounted when PROGRAMS_ON is on (G3).
import { HttpError, idOf, mobileOf, wrap } from './common.js';
import { catchupView, chooseCatchup, pauseEnrollment, resumeEnrollment, stopEnrollment } from './catchup.js';
import { loadEnrollment } from './ctx6.js';

const HASH = /^[a-f0-9]{64}$/;

export function mount(router, deps) {
  const { auth, adultsOnly, limit, obj, text, track } = deps;
  const guard = (name, max) => [auth, adultsOnly, limit(name, max, 60000)];
  const idOrThrow = (req) => { const id = idOf(req.params.id); if (!id) throw new HttpError(404, 'NOT_FOUND'); return id; };
  const ev = (name, mobile) => { try { track?.(name, {}, { mobile }); } catch { /* events never break a request */ } };

  router.get('/enrollments/:id/catchup', ...guard('catchup.get', 60), wrap(async (req, res) => { res.json(await catchupView(mobileOf(req), idOrThrow(req))); }));

  router.post('/enrollments/:id/catchup', ...guard('catchup.post', 20), wrap(async (req, res) => {
    const id = idOrThrow(req); const b = obj(req.body);
    const option = text(b.option, 8); const hash = text(b.previewHash, 64);
    if (!['A', 'B', 'PAUSE', 'SWITCH'].includes(option) || !HASH.test(hash)) throw new HttpError(400, 'BAD_INPUT');
    res.json(await chooseCatchup(mobileOf(req), id, option, hash, { track }));
  }));

  router.post('/enrollments/:id/pause', ...guard('enr.pause', 20), wrap(async (req, res) => {
    const id = idOrThrow(req); const mobile = mobileOf(req);
    await loadEnrollment(mobile, id);
    const out = await pauseEnrollment(mobile, id); ev('program_paused', mobile); res.json(out);
  }));
  router.post('/enrollments/:id/resume', ...guard('enr.resume', 20), wrap(async (req, res) => {
    const id = idOrThrow(req); const mobile = mobileOf(req);
    const out = await resumeEnrollment(mobile, id); ev('program_resumed', mobile); res.json(out);
  }));
  router.post('/enrollments/:id/stop', ...guard('enr.stop', 20), wrap(async (req, res) => {
    const id = idOrThrow(req); const b = obj(req.body);
    res.json(await stopEnrollment(mobileOf(req), id, text(b.reason, 30)));
  }));
}

// GET /api/exchange/sessions/:callId/report and POST .../rating (contract 8.6). A session of somebody else answers 404 (no leak).
import { bad } from './core.js';
import { reportFor } from './sessions.js';
import * as repo from './repo.js';

export function mount(router, d) {
  const { auth, adultsOnly, limit } = d;
  router.get('/exchange/sessions/:callId/report', auth, adultsOnly, limit('xsreport', 60), async (req, res) => {
    const callId = typeof req.params.callId === 'string' ? req.params.callId.slice(0, 40) : '';
    const r = await reportFor(callId, req.user.mobile);
    if (!r) return bad(res, 'NO_SESSION', 404);
    res.json(r);
  });
  router.post('/exchange/sessions/:callId/rating', auth, adultsOnly, limit('xsrating', 30), async (req, res) => {
    const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    if (!Number.isInteger(b.rating) || b.rating < 1 || b.rating > 5 || typeof b.wantAgain !== 'boolean') return bad(res);
    const callId = typeof req.params.callId === 'string' ? req.params.callId.slice(0, 40) : '';
    const s = await repo.getSession(callId);
    if (!s || (s.a !== req.user.mobile && s.b !== req.user.mobile)) return bad(res, 'NO_SESSION', 404);
    if (!(await repo.setRating(callId, req.user.mobile, b.rating))) return bad(res, 'NO_SESSION', 404);
    res.json({ ok: true });
  });
}

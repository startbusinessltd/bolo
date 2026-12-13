// POST /api/exchange/appeals (contract 8.6): a person who was paused or banned through a case may write one short appeal.
import { profileOf } from '../../community.js';
import { bad } from './core.js';
import { appeal } from './cases.js';

export function mount(router, d) {
  const { auth, adultsOnly, limit } = d;
  router.post('/exchange/appeals', auth, adultsOnly, limit('xappeal', 10, 3600000), async (req, res) => {
    const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const text = typeof b.text === 'string' ? b.text.trim() : '';
    if (!text || text.length > 300) return bad(res);
    if (b.caseId !== undefined && (!Number.isSafeInteger(b.caseId) || b.caseId < 1)) return bad(res);
    const r = await appeal(profileOf(req.user.mobile).uid, { caseId: b.caseId, text });
    if (!r.ok) return bad(res, r.error, r.error === 'NO_CASE' ? 404 : 409);
    res.json({ ok: true, caseId: r.caseId });
  });
}

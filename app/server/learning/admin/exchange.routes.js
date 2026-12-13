// Admin: exchange moderation queue and overview (contract 8.4). Needs the exchange feature to be on.
//   GET  /api/admin/exchange/cases?status=&limit=&offset=
//   GET  /api/admin/exchange/cases/:id
//   POST /api/admin/exchange/cases/:id/action     { action: note | warning | suspend_24h | suspend_7d | ban | dismiss | uphold_appeal | reject_appeal, note? }
//   GET  /api/admin/exchange/overview
// The decision goes through cases.applyAction: the case status and the moderation state (modApply) change together, and learning_admin_audit gets a row.
import { all, one } from '../repo/db.js';
import { addDays, istDay } from '../clock.js';
import { HttpError, idOf, wrap } from '../programs/common.js';
import { ACTIONS, decide, detailForAdmin, listForAdmin } from '../exchange/cases.admin.js';
import { oneLine } from './common.js';

const STATUSES = ['open', 'in_review', 'actioned', 'dismissed', 'appealed', 'appeal_upheld', 'appeal_denied', 'appeal_rejected'];
const IST = (col) => `DATE(DATE_ADD(${col}, INTERVAL 330 MINUTE))`;
const n = (v) => Number(v || 0);

export function mount(router, deps) {
  const { adminGate, exchangeAdminOn, maskMobile } = deps;
  const base = [adminGate, exchangeAdminOn];

  router.get('/exchange/cases', ...base, wrap(async (req, res) => {
    const status = req.query.status;
    if (status !== undefined && !STATUSES.includes(status)) throw new HttpError(400, 'BAD_INPUT');
    const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
    const counts = await all('SELECT status, COUNT(*) AS n FROM exchange_cases GROUP BY status');
    res.json({ cases: await listForAdmin(status, limit, offset, maskMobile), counts: Object.fromEntries(counts.map((c) => [c.status, n(c.n)])), limit, offset });
  }));

  router.get('/exchange/cases/:id', ...base, wrap(async (req, res) => {
    const id = idOf(req.params.id);
    const d = id ? await detailForAdmin(id, maskMobile) : null;
    if (!d) throw new HttpError(404, 'NOT_FOUND');
    res.json(d);
  }));

  router.post('/exchange/cases/:id/action', ...base, wrap(async (req, res) => {
    const id = idOf(req.params.id);
    const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    if (!id || !ACTIONS.includes(b.action)) throw new HttpError(400, 'BAD_INPUT');
    const r = await decide(id, b.action, oneLine(b.note, 300), maskMobile);
    if (!r.ok) throw new HttpError(r.error === 'NO_CASE' ? 404 : r.error === 'BAD_ACTION' ? 400 : 409, r.error);
    res.json(r);
  }));

  router.get('/exchange/overview', ...base, wrap(async (_req, res) => {
    const today = istDay(); const from = addDays(today, -13);
    const pe = await one('SELECT COUNT(*) AS n, COALESCE(SUM(paused_until IS NOT NULL AND paused_until > NOW(3)), 0) AS paused FROM exchange_profiles WHERE enabled = 1');
    const inv = await all('SELECT status, COUNT(*) AS n FROM exchange_invitations GROUP BY status ORDER BY status');
    const perDay = await all(`SELECT ${IST('started_at')} AS day, COUNT(*) AS sessions FROM exchange_sessions WHERE ${IST('started_at')} BETWEEN ? AND ? GROUP BY day ORDER BY day`, [from, today]);
    const se = await one('SELECT COUNT(*) AS sessions, AVG(CASE WHEN ended_at IS NOT NULL THEN seconds END) / 60 AS avgMin FROM exchange_sessions');
    const rt = await one('SELECT AVG(rating) AS r FROM exchange_session_stats WHERE rating IS NOT NULL');
    const cs = await one('SELECT COUNT(*) AS n, COALESCE(SUM(status IN (\'open\',\'in_review\',\'appealed\')), 0) AS pending FROM exchange_cases');
    res.json({
      profilesEnabled: n(pe.n), profilesPaused: n(pe.paused), invitationsByStatus: Object.fromEntries(inv.map((r) => [r.status, n(r.n)])),
      sessionsPerDay: perDay.map((r) => ({ day: String(r.day).slice(0, 10), sessions: n(r.sessions) })), sessions: n(se.sessions),
      avgMinutes: se.avgMin === null ? null : Math.round(n(se.avgMin) * 10) / 10, avgRating: rt.r === null ? null : Math.round(n(rt.r) * 10) / 10,
      cases: n(cs.n), casesPending: n(cs.pending), reportsPer100: n(se.sessions) ? Math.round((n(cs.n) * 1000) / n(se.sessions)) / 10 : null,
    });
  }));
}

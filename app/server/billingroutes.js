// Routes for plans and Google Play subscriptions (the logic is in billing.js; this file may import auth / admin, billing.js may not).
//   GET  /api/billing                 (signed in) this account's plan, limits, prices and Play product ids
//   POST /api/billing/play/verify     (signed in) { productId, purchaseToken } -> the same answer as GET, after the plan was applied
//        errors { error }: 400 BAD_REQUEST, 503 BILLING_OFF, 402 NOT_ACTIVE, 403 WRONG_ACCOUNT, 409 TOKEN_USED, 502 PLAY_ERROR
//   GET  /api/admin/billing           (admin) active plans and the revenue ESTIMATE (our price table, before Google's fee)
//   POST /api/admin/plan              (admin) { mobile, plan: 'free' | 'pro' | 'family', days?: 1..3650 } -> that account's billing info
import { adminGate, maskMobile } from './admin.js';
import { limit, national, requireAuth, userRecord } from './auth.js';
import { auditLog } from './modcore.js';
import { adminSetPlan, billingInfo, billingSummary, verifyPlay } from './billing.js';

const TOKEN_MAX = 4096;
const noStore = (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); };

export function mountBilling(app) {
  const auth = requireAuth(true);

  app.get('/api/billing', noStore, auth, limit('billingget', 120), (req, res) => res.json(billingInfo(req.user.mobile)));

  app.post('/api/billing/play/verify', noStore, auth, limit('billingverify', 30, 3600000), async (req, res) => {
    const { productId, purchaseToken } = req.body;
    if (typeof productId !== 'string' || !productId || productId.length > 100 || typeof purchaseToken !== 'string' || !purchaseToken || purchaseToken.length > TOKEN_MAX) {
      return res.status(400).json({ error: 'BAD_REQUEST' });
    }
    let r;
    try { r = await verifyPlay(req.user.mobile, productId, purchaseToken); } catch (e) {
      console.error('billing: verify failed', e.message);                  // e.g. plans.json not written: the app can simply send it again
      return res.status(500).json({ error: 'SERVER' });
    }
    if (!r.ok) return res.status(r.status).json({ error: r.error });
    res.json(billingInfo(req.user.mobile));
  });

  app.get('/api/admin/billing', adminGate, (_req, res) => res.json(billingSummary()));

  app.post('/api/admin/plan', adminGate, async (req, res) => {
    const b = req.body;
    const mobile = national(b.mobile);
    if (!mobile || !['free', 'pro', 'family'].includes(b.plan)) return res.status(400).json({ error: 'BAD_REQUEST' });
    if (b.days !== undefined && !(Number.isInteger(b.days) && b.days >= 1 && b.days <= 3650)) return res.status(400).json({ error: 'BAD_REQUEST' });
    if (!userRecord(mobile)) return res.status(404).json({ error: 'NO_USER' });
    const days = b.days ?? 30;
    let r;
    try { r = await adminSetPlan(mobile, b.plan, days); } catch (e) { console.error('billing: plans.json was not written', e.message); return res.status(500).json({ error: 'SERVER' }); }
    if (!r.ok) return res.status(r.status).json({ error: r.error });
    // the audit line has the number masked only, like the other admin actions
    await auditLog({ action: b.plan === 'free' ? 'plan_revoke' : 'plan_grant', note: `account ${maskMobile(mobile)}${b.plan === 'free' ? '' : `: ${b.plan} for ${days} days`}` })
      .catch((e) => console.error('billing: audit log failed', e.message));
    res.json(billingInfo(mobile));
  });
}

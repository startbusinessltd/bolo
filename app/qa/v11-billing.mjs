// Part 1 "Paisa" server checks: plans, per-plan daily AI limits, Google Play subscription verify (against an in-process mock Google),
// the admin Plans & revenue numbers and the admin grant. Plain PASS / FAIL lines, exit code 1 when anything failed.
//
// 1. Start your own API (fresh DATA_DIR; dev mode so the OTP code comes back; BOLO_TEST_LLM=stub so no AI key is needed), from app/:
//      PORT=18990 DATA_DIR=<fresh temp folder> AUTH_REQUIRED=true ADMIN_KEY=v11-admin-key-0123456789 BOLO_TEST_LLM=stub \
//      PLANS_ON=1 FREE_DAILY_OTHER=3 PLAY_PACKAGE_NAME=ltd.bsoft.bolo PLAY_SERVICE_ACCOUNT_FILE=<temp folder>/bolo-v11-sa.json \
//      PLAY_API_BASE=http://127.0.0.1:18992 PLAY_TOKEN_URL=http://127.0.0.1:18992/token node server/index.js
// 2. With the SAME PLAY_SERVICE_ACCOUNT_FILE (and DATA_DIR, for the deletion check) in the environment:
//      BOLO_URL=http://127.0.0.1:18990 node qa/v11-billing.mjs
// The script writes a fresh service-account key to PLAY_SERVICE_ACCOUNT_FILE (the server re-reads the file when it changes), runs the
// mock Google on 18992, and starts a second throwaway API itself on 18993 with PLANS_ON unset (plans off) and its own temp DATA_DIR.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const B = (process.env.BOLO_URL || 'http://127.0.0.1:18990').replace(/\/$/, '');
const MOCK_PORT = Number(process.env.MOCK_PORT || 18992);
const OFF_PORT = Number(process.env.OFF_PORT || 18993);
const SA = process.env.PLAY_SERVICE_ACCOUNT_FILE || path.join(os.tmpdir(), 'bolo-v11-sa.json');
const KEY = process.env.ADMIN_KEY || 'v11-admin-key-0123456789';
const PKG = 'ltd.bsoft.bolo';
const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let ok = 0, bad = 0;
const c = (n, v, x) => { if (v) { ok++; console.log('PASS', n); } else { bad++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x)); } };
const J = { 'Content-Type': 'application/json' };
const DAY = 86400000;

// ---------------------------------------------------------------- mock Google (token endpoint, subscriptionsv2 GET, acknowledge POST)
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
fs.writeFileSync(SA, JSON.stringify({ type: 'service_account', client_email: 'bolo-test@example.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }));
const subs = new Map();          // purchase token -> subscriptionsv2 answer
const acks = new Map();          // purchase token -> number of acknowledge calls
let tokenCalls = 0; let badJwt = 0; let badAuth = 0;
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    const send = (st, j) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
    const u = new URL(req.url, 'http://x');
    if (req.method === 'POST' && u.pathname === '/token') {
      const f = new URLSearchParams(body); const [h, p, s] = String(f.get('assertion') || '').split('.');
      const claims = JSON.parse(Buffer.from(p || '', 'base64url').toString() || '{}');
      const good = f.get('grant_type') === 'urn:ietf:params:oauth:grant-type:jwt-bearer' && crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), publicKey, Buffer.from(s || '', 'base64url'))
        && claims.scope === 'https://www.googleapis.com/auth/androidpublisher' && claims.aud === `http://127.0.0.1:${MOCK_PORT}/token` && claims.exp > claims.iat;
      if (!good) { badJwt++; return send(400, { error: 'invalid_grant' }); }
      tokenCalls++; return send(200, { access_token: `mock-at-${tokenCalls}`, expires_in: 3600, token_type: 'Bearer' });
    }
    if (!/^Bearer mock-at-\d+$/.test(req.headers.authorization || '')) { badAuth++; return send(401, { error: { code: 401 } }); }
    const base = `/androidpublisher/v3/applications/${PKG}/purchases/`;
    if (req.method === 'GET' && u.pathname.startsWith(`${base}subscriptionsv2/tokens/`)) {
      const tok = decodeURIComponent(u.pathname.slice(`${base}subscriptionsv2/tokens/`.length));
      if (tok === 'boom') return send(500, { error: { code: 500 } });
      const s = subs.get(tok);
      return s ? send(200, s) : send(404, { error: { code: 404, message: 'not found' } });
    }
    const m = req.method === 'POST' && u.pathname.match(new RegExp(`^${base}subscriptions/([^/]+)/tokens/(.+):acknowledge$`));
    if (m) {
      const tok = decodeURIComponent(m[2]); acks.set(tok, (acks.get(tok) || 0) + 1);
      const s = subs.get(tok);
      if (!s) return send(404, { error: { code: 404 } });
      if (s.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED') return send(400, { error: { code: 400, message: 'The subscription purchase is already acknowledged.' } });
      s.acknowledgementState = 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED'; return send(200, {});
    }
    send(404, { error: { code: 404 } });
  });
});
await new Promise((r) => mock.listen(MOCK_PORT, '127.0.0.1', r));
const sub = (o) => ({
  kind: 'androidpublisher#subscriptionPurchaseV2', regionCode: 'IN', startTime: new Date().toISOString(),
  subscriptionState: `SUBSCRIPTION_STATE_${o.state || 'ACTIVE'}`, latestOrderId: o.order, acknowledgementState: `ACKNOWLEDGEMENT_STATE_${o.ack || 'PENDING'}`,
  ...(o.owner ? { externalAccountIdentifiers: { obfuscatedExternalAccountId: o.owner } } : {}),
  lineItems: [{ productId: o.product || 'bolo_pro', expiryTime: new Date(Date.now() + (o.ms ?? 30 * DAY)).toISOString(), autoRenewingPlan: { autoRenewEnabled: o.renew !== false }, offerDetails: { basePlanId: o.base || 'monthly' } }],
});

// ---------------------------------------------------------------- helpers
async function signIn(base, mobile) {
  const s = await fetch(`${base}/api/auth/otp/send`, { method: 'POST', headers: J, body: JSON.stringify({ mobile }) }).then((r) => r.json());
  const v = await fetch(`${base}/api/auth/otp/verify`, { method: 'POST', headers: J, body: JSON.stringify({ mobile, code: s.devCode, ...(s.sid ? { sid: s.sid } : {}) }) }).then((r) => r.json());
  if (!v.token) throw new Error(`sign-in failed for ${mobile}: ${JSON.stringify(s)} ${JSON.stringify(v)}`);
  return { Authorization: `Bearer ${v.token}`, ...J };
}
const get = (base, p, H) => fetch(base + p, { headers: H }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
const post = (base, p, H, body) => fetch(base + p, { method: 'POST', headers: H, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
const verify = (H, productId, purchaseToken) => post(B, '/api/billing/play/verify', H, { productId, purchaseToken });
const explain = (H) => post(B, '/api/explain', H, { correction: { wrong: 'I goed', right: 'I went' } });
const ADM = { 'X-Admin-Key': KEY, ...J };
const near = (a, b, tol = 120000) => Math.abs(a - b) <= tol;

try {
  // ======================================================== plans ON (the server started for this test)
  const A = await signIn(B, '9000011101'); const Bb = await signIn(B, '9000011102'); const C = await signIn(B, '9000011103'); const D = await signIn(B, '9000011104');
  let r = await get(B, '/api/billing', A);
  const accA = r.json.accountId;
  c('billing: plans on, new account is free', r.status === 200 && r.json.plansOn === true && r.json.plan === 'free' && r.json.until === 0 && r.json.source === '' && r.json.autoRenew === false, r.json);
  c('billing: free limits for this account', r.json.limits?.other === 3 && r.json.freeLimits?.other === 3 && r.json.freeLimits?.chat === 25 && r.json.freeLimits?.tts === 80 && r.json.proLimits?.other === 150 && r.json.proLimits?.chat === 400, r.json);
  c('billing: Play ready, products, base plans, prices', r.json.playReady === true && r.json.products?.pro === 'bolo_pro' && r.json.products?.family === 'bolo_family' && r.json.basePlans?.month === 'monthly' && r.json.basePlans?.year === 'yearly'
    && r.json.prices?.pro?.month === 199 && r.json.prices?.pro?.year === 1499 && r.json.prices?.family?.month === 349 && r.json.prices?.family?.year === 2499, r.json);
  c('billing: account id is 32 hex and not the number', /^[0-9a-f]{32}$/.test(accA) && !accA.includes('9000011101'), accA);
  c('billing: needs sign-in', (await get(B, '/api/billing', J)).status === 401);
  r = await get(B, '/api/me?usage=1', A);
  c('me: plan free, usage limits follow the plan', r.json.plan === 'free' && r.json.usage?.limitOther === 3 && r.json.usage?.limitChat === 25 && r.json.usage?.limitTts === 80 && r.json.usage?.limitStt === 25, r.json);

  // free: the 4th "other" AI use today is refused
  const free = [];
  for (let i = 0; i < 4; i++) free.push((await explain(A)).status);
  c('free: 3 other uses, then 429 DAILY_LIMIT', free.join() === '200,200,200,429', free);

  // bad bodies
  c('verify: empty body is 400', (await post(B, '/api/billing/play/verify', A, {})).status === 400);
  c('verify: token over 4096 chars is 400', (await verify(A, 'bolo_pro', 'x'.repeat(4097))).status === 400);
  c('verify: productId not a string is 400', (await post(B, '/api/billing/play/verify', A, { productId: 7, purchaseToken: 'abc' })).status === 400);
  c('verify: needs sign-in', (await post(B, '/api/billing/play/verify', J, { productId: 'bolo_pro', purchaseToken: 'abc' })).status === 401);

  // happy path: Pro monthly, acknowledgement pending
  const expA = Date.now() + 30 * DAY;
  subs.set('tok-a1', sub({ order: 'GPA.3300-0001-0001-00001', owner: accA, ms: 30 * DAY }));
  r = await verify(A, 'bolo_pro', 'tok-a1');
  c('verify: happy path makes the account pro until the Play expiry', r.status === 200 && r.json.plan === 'pro' && r.json.source === 'play' && near(r.json.until, expA) && r.json.autoRenew === true && r.json.limits?.other === 150, r.json);
  c('verify: pending purchase acknowledged once', acks.get('tok-a1') === 1, acks.get('tok-a1'));
  r = await get(B, '/api/me?usage=1', A);
  c('me: plan pro, usage limits pro', r.json.plan === 'pro' && r.json.usage?.limitOther === 150 && r.json.usage?.other === 3, r.json);
  c('pro: the same account can use AI again (limit 150)', (await explain(A)).status === 200);
  r = await verify(A, 'bolo_pro', 'tok-a1');
  c('verify: same token again is fine, no second acknowledge', r.status === 200 && r.json.plan === 'pro' && acks.get('tok-a1') === 1, [r.status, acks.get('tok-a1')]);

  // errors
  r = await verify(Bb, 'bolo_pro', 'tok-a1');
  c('verify: a token held by another account is 409 TOKEN_USED', r.status === 409 && r.json.error === 'TOKEN_USED', r);
  subs.set('tok-wrong', sub({ order: 'GPA.3300-0002-0002-00002', owner: accA }));
  r = await verify(Bb, 'bolo_pro', 'tok-wrong');
  c('verify: bought on another account is 403 WRONG_ACCOUNT', r.status === 403 && r.json.error === 'WRONG_ACCOUNT', r);
  subs.set('tok-exp', sub({ order: 'GPA.3300-0003-0003-00003', state: 'EXPIRED', ms: -DAY }));
  r = await verify(Bb, 'bolo_pro', 'tok-exp');
  c('verify: expired is 402 NOT_ACTIVE', r.status === 402 && r.json.error === 'NOT_ACTIVE', r);
  subs.set('tok-cancel-old', sub({ order: 'GPA.3300-0004-0004-00004', state: 'CANCELED', ms: -60000 }));
  r = await verify(Bb, 'bolo_pro', 'tok-cancel-old');
  c('verify: canceled and past its expiry is 402 NOT_ACTIVE', r.status === 402 && r.json.error === 'NOT_ACTIVE', r);
  r = await verify(Bb, 'bolo_pro', 'tok-nobody-knows');
  c('verify: Google 404 is 402 NOT_ACTIVE', r.status === 402 && r.json.error === 'NOT_ACTIVE', r);
  r = await verify(Bb, 'bolo_gold', 'tok-a1');
  c('verify: unknown product is 402 NOT_ACTIVE', r.status === 402 && r.json.error === 'NOT_ACTIVE', r);
  r = await verify(Bb, 'bolo_pro', 'boom');
  c('verify: Google error is 502 PLAY_ERROR', r.status === 502 && r.json.error === 'PLAY_ERROR', r);
  r = await get(B, '/api/billing', Bb);
  c('after the failures the account is still free', r.json.plan === 'free', r.json);

  // Family yearly, canceled but paid until a future date, already acknowledged
  const accC = (await get(B, '/api/billing', C)).json.accountId;
  subs.set('tok-c1', sub({ order: 'GPA.3300-0005-0005-00005', owner: accC, product: 'bolo_family', base: 'yearly', state: 'CANCELED', ack: 'ACKNOWLEDGED', renew: false, ms: 200 * DAY }));
  r = await verify(C, 'bolo_family', 'tok-c1');
  c('verify: canceled with a future expiry still counts (family)', r.status === 200 && r.json.plan === 'family' && r.json.autoRenew === false, r.json);
  c('verify: an acknowledged purchase is not acknowledged again', !acks.has('tok-c1'), acks.get('tok-c1'));
  c('Google token fetched once and reused', tokenCalls === 1 && badJwt === 0 && badAuth === 0, { tokenCalls, badJwt, badAuth });

  // admin numbers
  c('admin billing: needs the key', (await get(B, '/api/admin/billing', J)).status === 401);
  r = await get(B, '/api/admin/billing', ADM);
  const R = r.json.revenue || {};
  c('admin billing: plans on, Play ready, active counts', r.status === 200 && r.json.plansOn === true && r.json.playReady === true && r.json.active?.pro === 1 && r.json.active?.family === 1, r.json);
  c('admin billing: each order once, revenue estimate (199 + 2499)', R.estimate === true && R.orders === 2 && R.totalInr === 2698 && R.last30Inr === 2698 && R.monthInr === 2698, R);
  c('admin billing: newest order first, obfuscated id, no number', r.json.recent?.length === 2 && r.json.recent[0].plan === 'family' && r.json.recent[0].basePlan === 'yearly' && r.json.recent[0].priceInr === 2499 && r.json.recent[0].who === accC && r.json.recent[0].source === 'play'
    && !JSON.stringify(r.json).includes('90000111'), r.json.recent);

  // admin grant and take back
  r = await post(B, '/api/admin/plan', ADM, { mobile: '9000011104', plan: 'family', days: 7 });
  c('admin grant: family for 7 days', r.status === 200 && r.json.plan === 'family' && r.json.source === 'admin' && near(r.json.until, Date.now() + 7 * DAY), r.json);
  c('admin grant: the account sees it', (await get(B, '/api/me', D)).json.plan === 'family');
  r = await post(B, '/api/admin/plan', ADM, { mobile: '9000011104', plan: 'pro' });
  c('admin grant: days default to 30', r.status === 200 && r.json.plan === 'pro' && near(r.json.until, Date.now() + 30 * DAY), r.json);
  r = await post(B, '/api/admin/plan', ADM, { mobile: '9000011104', plan: 'free' });
  c('admin take back: free again', r.status === 200 && r.json.plan === 'free' && r.json.until === 0, r.json);
  r = await post(B, '/api/admin/plan', ADM, { mobile: '9000011101', plan: 'free' });
  c('admin take back never removes a Play subscription', r.status === 200 && r.json.plan === 'pro' && r.json.source === 'play', r.json);
  r = await post(B, '/api/admin/plan', ADM, { mobile: '9000011101', plan: 'family', days: 5 });
  c('admin grant over a live Play subscription is 409 PLAY_ACTIVE', r.status === 409 && r.json.error === 'PLAY_ACTIVE', r);
  c('admin grant: bad days is 400', (await post(B, '/api/admin/plan', ADM, { mobile: '9000011104', plan: 'pro', days: 0 })).status === 400);
  c('admin grant: bad plan is 400', (await post(B, '/api/admin/plan', ADM, { mobile: '9000011104', plan: 'gold' })).status === 400);
  c('admin grant: unknown account is 404', (await post(B, '/api/admin/plan', ADM, { mobile: '9000019999', plan: 'pro' })).status === 404);
  c('admin grant: needs the key', (await post(B, '/api/admin/plan', J, { mobile: '9000011104', plan: 'pro' })).status === 401);
  r = await get(B, '/api/admin/billing', ADM);
  c('admin billing: admin grants are not orders', r.json.revenue?.orders === 2 && r.json.active?.pro === 1, r.json);

  // export and deletion
  r = await fetch(`${B}/api/account/export`, { headers: A }).then((x) => x.json());
  c('export: plan entry without the purchase token', r.plan?.plan === 'pro' && r.plan?.source === 'play' && !JSON.stringify(r).includes('tok-a1'), r.plan);
  r = await post(B, '/api/account/delete', A, {});
  c('account delete works', r.status === 200, r);
  if (process.env.DATA_DIR) {
    const plansFile = fs.readFileSync(path.join(process.env.DATA_DIR, 'plans.json'), 'utf8');
    const buys = fs.readFileSync(path.join(process.env.DATA_DIR, 'purchases.json'), 'utf8');
    c('delete: plans.json no longer has the account', !plansFile.includes('9000011101') && !plansFile.includes('tok-a1'));
    c('delete: orders stay, without any number', JSON.parse(buys).length === 2 && !buys.includes('90000111'));
  }
  r = await get(B, '/api/admin/billing', ADM);
  c('delete: revenue kept, active count drops', r.json.revenue?.orders === 2 && r.json.active?.pro === 0, r.json);

  // ======================================================== plans OFF (a second throwaway server, PLANS_ON unset)
  const offDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-v11-off-'));
  const envOff = { ...process.env, PORT: String(OFF_PORT), DATA_DIR: offDir, AUTH_REQUIRED: 'true', NODE_ENV: 'development', BOLO_TEST_LLM: 'stub', PLAY_PACKAGE_NAME: PKG, PLAY_SERVICE_ACCOUNT_FILE: SA, PLAY_API_BASE: `http://127.0.0.1:${MOCK_PORT}`, PLAY_TOKEN_URL: `http://127.0.0.1:${MOCK_PORT}/token` };
  for (const k of ['PLANS_ON', 'FREE_DAILY_CHAT', 'FREE_DAILY_STT', 'FREE_DAILY_TTS', 'FREE_DAILY_OTHER', 'DAILY_CHAT', 'DAILY_STT', 'DAILY_TTS', 'DAILY_OTHER']) delete envOff[k];
  const child = spawn(process.execPath, ['server/index.js'], { cwd: APP, env: envOff, stdio: 'ignore' });
  const OFF = `http://127.0.0.1:${OFF_PORT}`;
  try {
    let up = false;
    for (let i = 0; i < 100 && !up; i++) { up = await fetch(`${OFF}/api/health`).then((x) => x.ok, () => false); if (!up) await new Promise((res) => setTimeout(res, 200)); }
    c('plans off: second server started', up);
    const X = await signIn(OFF, '9000011105');
    r = await get(OFF, '/api/billing', X);
    c('plans off: plan pro with the free-launch DAILY limits (60, 60, 600, 40)', r.status === 200 && r.json.plansOn === false && r.json.plan === 'pro' && r.json.playReady === false && r.json.limits?.chat === 60 && r.json.limits?.stt === 60 && r.json.limits?.tts === 600 && r.json.limits?.other === 40, r.json);
    r = await get(OFF, '/api/me?usage=1', X);
    c('plans off: me says pro, usage limits unchanged', r.json.plan === 'pro' && r.json.usage?.limitOther === 40 && r.json.usage?.limitChat === 60, r.json);
    subs.set('tok-off', sub({ order: 'GPA.3300-0009-0009-00009' }));
    r = await post(OFF, '/api/billing/play/verify', X, { productId: 'bolo_pro', purchaseToken: 'tok-off' });
    c('plans off: verify is 503 BILLING_OFF', r.status === 503 && r.json.error === 'BILLING_OFF', r);
    r = await get(OFF, '/api/admin/billing', ADM);
    c('plans off: admin card says off', r.status === 401 || (r.json.plansOn === false && r.json.playReady === false), r.json);
  } finally { child.kill(); }
} catch (e) { bad++; console.log('FAIL unexpected error', e.stack || e.message); }

mock.close();
console.log(`${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);

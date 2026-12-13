// Plans and money (Part 1 "Paisa"): which plan an account is on, its daily AI limits, and Google Play subscriptions.
//
// PLANS_ON=0 (the default): everyone is 'pro' and keeps today's DAILY_* limits, exactly the old behaviour; nothing can be bought.
// PLANS_ON=1: an account with no live entry is 'free' (FREE_DAILY_* limits); a Play subscription or an admin grant makes it 'pro' or 'family'.
//
// plans.json      mobile -> { plan, until (ms), source: 'play' | 'admin', productId?, basePlan?, token?, orderId?, autoRenew?, checkedAt?, ackDue? }
// purchases.json  [ { orderId, at, plan, basePlan, priceInr, source, who } ]: one row per NEW Play order id (a renewal has a new one,
//                 GPA.x..0, GPA.x..1). `who` is the obfuscated account id, never the number, so these rows outlive an account deletion
//                 and the revenue totals stay right. priceInr comes from our own price table: an ESTIMATE before Google's fee, not a bill.
//
// This file must not import usage.js (usage.js imports this one), and keeps away from auth.js / admin.js for the same reason:
// the routes live in billingroutes.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA, jsonStore } from './store.js';

const env = (name, def = '') => String(process.env[name] ?? def).trim() || def;
const count = (name, def) => { const raw = String(process.env[name] ?? '').trim(); const v = Number(raw); return raw !== '' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : def; };   // empty = the default (not 0)
const money = (name, def) => { const v = Number(process.env[name]); return Number.isFinite(v) && v >= 0 ? v : def; };

const HOUR = 3600000;
const DAY = 86400000;
const IST = 5.5 * HOUR;
const TIMEOUT_MS = 10000;
const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

export const PLANS_ON = env('PLANS_ON', '0') === '1';
/** Free launch (PLANS_ON=0): everyone gets small DAILY_* defaults (about 15 minutes of AI talk a day). With plans on, pro and family keep the larger ones. Free: the smaller FREE_DAILY_*. */
export const PRO_LIMITS = Object.freeze({ chat: count('DAILY_CHAT', PLANS_ON ? 400 : 60), stt: count('DAILY_STT', PLANS_ON ? 400 : 60), tts: count('DAILY_TTS', PLANS_ON ? 1200 : 600), other: count('DAILY_OTHER', PLANS_ON ? 150 : 40), lesson: count('DAILY_LESSON', 90), vision: count('DAILY_VISION', 10), visionask: count('DAILY_VISION_ASK', 30) });
export const FREE_LIMITS = Object.freeze({ chat: count('FREE_DAILY_CHAT', 25), stt: count('FREE_DAILY_STT', 25), tts: count('FREE_DAILY_TTS', 80), other: count('FREE_DAILY_OTHER', 20), lesson: count('FREE_DAILY_LESSON', 60), vision: count('FREE_DAILY_VISION', 3), visionask: count('FREE_DAILY_VISION_ASK', 8) });
const PRODUCTS = { pro: env('PLAY_PRODUCT_PRO', 'bolo_pro'), family: env('PLAY_PRODUCT_FAMILY', 'bolo_family') };
const BASE_PLANS = { month: 'monthly', year: 'yearly' };
const PRICES = {
  pro: { month: money('PRICE_PRO_MONTH_INR', 199), year: money('PRICE_PRO_YEAR_INR', 1499) },
  family: { month: money('PRICE_FAMILY_MONTH_INR', 349), year: money('PRICE_FAMILY_YEAR_INR', 2499) },
};
const PKG = env('PLAY_PACKAGE_NAME');
const KEY_FILE = env('PLAY_SERVICE_ACCOUNT_FILE');
// overridable only so qa/v11-billing.mjs can point them at its mock Google
const API = env('PLAY_API_BASE', 'https://androidpublisher.googleapis.com').replace(/\/+$/, '');
const TOKEN_URL = env('PLAY_TOKEN_URL', 'https://oauth2.googleapis.com/token');

const planDb = jsonStore('plans.json', {});
const plans = planDb.data;
const buyDb = jsonStore('purchases.json', []);
const orders = buyDb.data;
const orderIds = new Set(orders.map((o) => o?.orderId).filter(Boolean));

const planOfProduct = (id) => (id && id === PRODUCTS.pro ? 'pro' : id && id === PRODUCTS.family ? 'family' : null);
const entryOf = (mobile) => (typeof mobile === 'string' && Object.hasOwn(plans, mobile) ? plans[mobile] : null);
const liveEntry = (mobile, now = Date.now()) => { const e = entryOf(mobile); return e && e.until > now ? e : null; };
const istMonth = (t) => new Date(t + IST).toISOString().slice(0, 7);
export const priceOf = (plan, basePlan) => (PRICES[plan] ? (basePlan === BASE_PLANS.year ? PRICES[plan].year : PRICES[plan].month) : 0);

// ---------------------------------------------------------------- the obfuscated account id
// The app passes it to Play when buying (obfuscatedAccountId); Google sends it back with the purchase, so a token bought on one
// account cannot be claimed by another. It must never change for an account: BILLING_SALT should be set once and kept.
let salt = null;
function billingSalt() {
  if (salt) return salt;
  const set = env('BILLING_SALT');
  if (set) return (salt = set);
  // read lazily: by the first purchase auth.js has made DATA/.secret (or AUTH_SECRET is set)
  let secret = env('AUTH_SECRET');
  if (!secret) { try { secret = fs.readFileSync(path.join(DATA, '.secret'), 'utf8').trim(); } catch { secret = ''; } }
  if (secret) return (salt = crypto.createHmac('sha256', secret).update('bolo-billing-salt').digest('hex'));
  console.warn('billing: BILLING_SALT is not set and no server secret was found; using a fixed salt. Set BILLING_SALT in .env (and never change it).');
  return (salt = 'bolo-billing-default-salt');
}
/** hex sha256 of `BILLING_SALT:mobile`, first 32 characters. Sent to Play as the obfuscated account id. */
export const accountIdOf = (mobile) => crypto.createHash('sha256').update(`${billingSalt()}:${mobile}`).digest('hex').slice(0, 32);

// ---------------------------------------------------------------- plan and limits
/** 'free' | 'pro' | 'family'. With PLANS_ON=0 always 'pro'. A read may start a background renewal check (never waited for). */
export function planOf(mobile) {
  if (!PLANS_ON) return 'pro';
  maybeRecheck(mobile);
  return liveEntry(mobile)?.plan || 'free';
}
/** This account's daily AI limits: { chat, stt, tts, other, lesson, vision }. */
export const limitsOf = (mobile) => ({ ...(planOf(mobile) === 'free' ? FREE_LIMITS : PRO_LIMITS) });

/** Answer of GET /api/billing (and of the verify and admin plan routes). */
export function billingInfo(mobile) {
  const plan = planOf(mobile);
  const e = liveEntry(mobile);
  return {
    plansOn: PLANS_ON, plan, until: e ? e.until : 0, source: e ? e.source : '', autoRenew: !!e && e.source === 'play' && e.autoRenew === true,
    playReady: playReady(), accountId: accountIdOf(mobile), products: { ...PRODUCTS }, basePlans: { ...BASE_PLANS },
    prices: { pro: { ...PRICES.pro }, family: { ...PRICES.family } },
    limits: plan === 'free' ? { ...FREE_LIMITS } : { ...PRO_LIMITS }, freeLimits: { ...FREE_LIMITS }, proLimits: { ...PRO_LIMITS },
  };
}

// ---------------------------------------------------------------- Google service account and access token
let key = null; let keyStamp = '';
let token = null;        // the cached access token: { value, until }
/** The service-account key ({ client_email, private_key, token_uri? }), re-read when the file changes; null when missing or unusable. */
function playKey() {
  if (!KEY_FILE) return null;
  let st;
  try { st = fs.statSync(KEY_FILE); } catch { key = null; keyStamp = ''; return null; }
  const stamp = `${st.size}:${st.mtimeMs}`;
  if (stamp === keyStamp) return key;
  keyStamp = stamp; key = null; token = null;
  try {
    const j = JSON.parse(fs.readFileSync(KEY_FILE, 'utf8'));
    if (typeof j.client_email === 'string' && typeof j.private_key === 'string' && j.private_key.includes('PRIVATE KEY')) key = { email: j.client_email, pem: j.private_key };
    else console.error('billing: PLAY_SERVICE_ACCOUNT_FILE has no client_email / private_key');
  } catch (e) { console.error('billing: PLAY_SERVICE_ACCOUNT_FILE cannot be read', e.code || e.message); }
  return key;
}
/** Plans are on, and Play is configured (package name + a usable key file): purchases can be checked. */
export const playReady = () => PLANS_ON && !!PKG && !!playKey();

const b64u = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
async function accessToken() {
  const k = playKey();
  if (!k) throw new Error('no key');
  if (token && token.until > Date.now()) return token.value;
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64u({ alg: 'RS256', typ: 'JWT' })}.${b64u({ iss: k.email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 })}`;
  const sig = crypto.createSign('RSA-SHA256').update(body).sign(k.pem).toString('base64url');
  const r = await fetch(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(TIMEOUT_MS),
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${body}.${sig}` }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || typeof j.access_token !== 'string') throw new Error(`token endpoint answered ${r.status}`);
  const life = Number(j.expires_in) > 0 ? Number(j.expires_in) : 3600;
  token = { value: j.access_token, until: Date.now() + Math.max(30, life - 120) * 1000 };     // renewed 2 minutes before Google's expiry
  return token.value;
}
async function play(method, url) {
  const r = await fetch(url, { method, headers: { Authorization: `Bearer ${await accessToken()}`, ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) }, body: method === 'POST' ? '{}' : undefined, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (r.status === 401) token = null;                                                         // a revoked token is not reused
  const text = await r.text().catch(() => '');
  let json = {}; try { json = text ? JSON.parse(text) : {}; } catch { /* not JSON */ }
  return { status: r.status, json, text };
}
const appPath = () => `${API}/androidpublisher/v3/applications/${encodeURIComponent(PKG)}/purchases`;

/**
 * Asks Google about one purchase token. { ok: true, sub } or { ok: false, status, error }.
 * sub: { productId, plan, basePlan, until, autoRenew, orderId, linked, ackPending }
 */
async function checkPurchase(mobile, purchaseToken, wantProduct) {
  let r;
  try { r = await play('GET', `${appPath()}/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`); } catch (e) {
    console.error('billing: Google Play not reachable', e.name === 'TimeoutError' ? 'timeout' : e.message);
    return { ok: false, status: 502, error: 'PLAY_ERROR' };
  }
  if (r.status === 404 || r.status === 410) return { ok: false, status: 402, error: 'NOT_ACTIVE' };
  if (r.status < 200 || r.status > 299) { console.error('billing: Google Play answered', r.status); return { ok: false, status: 502, error: 'PLAY_ERROR' }; }
  const j = r.json;
  const items = Array.isArray(j.lineItems) ? j.lineItems.filter((li) => li && typeof li === 'object') : [];
  const item = items.find((li) => li.productId === wantProduct && planOfProduct(li.productId)) || items.find((li) => planOfProduct(li.productId));
  if (!item) return { ok: false, status: 402, error: 'NOT_ACTIVE' };
  const now = Date.now();
  const state = String(j.subscriptionState || '').replace(/^SUBSCRIPTION_STATE_/, '');
  let until = Date.parse(item.expiryTime);
  if (!Number.isFinite(until)) until = 0;
  // CANCELED = will not renew but paid until expiry. ACTIVE / grace with a past expiry is odd: give an hour and look again then.
  const live = state === 'CANCELED' ? until > now : state === 'ACTIVE' || state === 'IN_GRACE_PERIOD';
  if (!live) return { ok: false, status: 402, error: 'NOT_ACTIVE' };
  if (until <= now) until = now + HOUR;
  const owner = j.externalAccountIdentifiers?.obfuscatedExternalAccountId;
  if (typeof owner === 'string' && owner && owner !== accountIdOf(mobile)) return { ok: false, status: 403, error: 'WRONG_ACCOUNT' };
  return { ok: true, sub: {
    productId: item.productId, plan: planOfProduct(item.productId), basePlan: typeof item.offerDetails?.basePlanId === 'string' ? item.offerDetails.basePlanId.slice(0, 40) : '',
    until, autoRenew: item.autoRenewingPlan?.autoRenewEnabled === true, orderId: typeof j.latestOrderId === 'string' ? j.latestOrderId.slice(0, 80) : '',
    linked: typeof j.linkedPurchaseToken === 'string' ? j.linkedPurchaseToken : '', ackPending: /PENDING$/.test(String(j.acknowledgementState || '')),
  } };
}
/** Google refunds a purchase that is not acknowledged within 3 days. true when done (or it was already done). */
async function acknowledge(productId, purchaseToken) {
  try {
    const r = await play('POST', `${appPath()}/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`);
    if (r.status >= 200 && r.status < 300) return true;
    if (/already\s+acknowledged|acknowledged/i.test(r.text)) return true;
    console.error('billing: acknowledge answered', r.status);
  } catch (e) { console.error('billing: acknowledge failed', e.name === 'TimeoutError' ? 'timeout' : e.message); }
  return false;
}

/** The account (other than `mobile`) holding this purchase token, or null. */
const holderOf = (purchaseToken, mobile) => {
  for (const [m, e] of Object.entries(plans)) if (m !== mobile && e?.source === 'play' && e.token === purchaseToken) return m;
  return null;
};
function recordOrder(mobile, sub) {
  if (!sub.orderId || orderIds.has(sub.orderId)) return;
  orderIds.add(sub.orderId);
  orders.push({ orderId: sub.orderId, at: Date.now(), plan: sub.plan, basePlan: sub.basePlan, priceInr: priceOf(sub.plan, sub.basePlan), source: 'play', who: accountIdOf(mobile) });
  buyDb.save();
}
async function applySub(mobile, purchaseToken, sub) {
  let ackDue = false;
  if (sub.ackPending) ackDue = !(await acknowledge(sub.productId, purchaseToken));
  plans[mobile] = { plan: sub.plan, until: sub.until, source: 'play', productId: sub.productId, basePlan: sub.basePlan, token: purchaseToken, orderId: sub.orderId, autoRenew: sub.autoRenew, checkedAt: Date.now(), ...(ackDue ? { ackDue: true } : {}) };
  recordOrder(mobile, sub);
}

/**
 * POST /api/billing/play/verify. { ok: true } or { ok: false, status, error } (see the API contract in billingroutes.js).
 * The plan is on disk before this resolves.
 */
export async function verifyPlay(mobile, productId, purchaseToken) {
  if (!playReady()) return { ok: false, status: 503, error: 'BILLING_OFF' };
  if (!planOfProduct(productId)) return { ok: false, status: 402, error: 'NOT_ACTIVE' };
  if (holderOf(purchaseToken, mobile)) return { ok: false, status: 409, error: 'TOKEN_USED' };
  const r = await checkPurchase(mobile, purchaseToken, productId);
  if (!r.ok) return r;
  if (holderOf(purchaseToken, mobile)) return { ok: false, status: 409, error: 'TOKEN_USED' };     // claimed while Google was asked
  await applySub(mobile, purchaseToken, r.sub);
  await Promise.all([planDb.flush(), buyDb.flush()]);
  return { ok: true };
}

// ---------------------------------------------------------------- renewals
// Google renews on its own; we only learn about it by asking. Near the end of a Play entry (within the hour, or up to 3 days
// after it), any read of the plan starts one check in the background, at most one per hour per account and one at a time.
// A purchase whose acknowledgement failed is asked about again after 10 minutes.
const checking = new Set();
function maybeRecheck(mobile) {
  const e = entryOf(mobile);
  if (!e || e.source !== 'play' || !e.token || checking.has(mobile) || !playReady()) return;
  const now = Date.now();
  const nearEnd = e.until - now <= HOUR && e.until > now - 3 * DAY;
  const wait = e.ackDue ? 10 * 60000 : HOUR;
  if (!(nearEnd || e.ackDue) || now - (e.checkedAt || 0) < wait) return;
  checking.add(mobile);
  e.checkedAt = now;
  void (async () => {
    const r = await checkPurchase(mobile, e.token, e.productId);
    if (plans[mobile] !== e) return;                                     // replaced or erased meanwhile
    if (r.ok) await applySub(mobile, e.token, r.sub);
    else if (r.status === 402 || r.status === 403) e.until = Math.min(e.until, Date.now());     // ended or refunded
    planDb.save();
  })().catch((err) => console.error('billing: renewal check failed', err.message)).finally(() => checking.delete(mobile));
}

// ---------------------------------------------------------------- admin
/** Admin grant: `plan` 'pro' | 'family' for `days`, or 'free' to take back an admin grant (a Play subscription is never removed). */
export async function adminSetPlan(mobile, plan, days) {
  const e = entryOf(mobile);
  if (plan === 'free') {
    if (e && e.source === 'admin') { delete plans[mobile]; await planDb.flush(); }
    return { ok: true };
  }
  if (e && e.source === 'play' && e.until > Date.now()) return { ok: false, status: 409, error: 'PLAY_ACTIVE' };
  plans[mobile] = { plan, until: Date.now() + days * DAY, source: 'admin' };
  await planDb.flush();
  return { ok: true };
}
/** GET /api/admin/billing: counts and the revenue ESTIMATE. No numbers, only obfuscated account ids. */
export function billingSummary() {
  const now = Date.now();
  const active = { pro: 0, family: 0 };
  for (const e of Object.values(plans)) if (e && e.until > now && Object.hasOwn(active, e.plan)) active[e.plan]++;
  const month = istMonth(now); const cut = now - 30 * DAY;
  let monthInr = 0; let last30Inr = 0; let totalInr = 0;
  for (const o of orders) {
    const p = Number(o.priceInr) || 0;
    totalInr += p; if (o.at >= cut) last30Inr += p; if (istMonth(o.at) === month) monthInr += p;
  }
  const r2 = (n) => Math.round(n * 100) / 100;
  return {
    plansOn: PLANS_ON, playReady: playReady(), active,
    revenue: { estimate: true, monthInr: r2(monthInr), last30Inr: r2(last30Inr), totalInr: r2(totalInr), orders: orders.length },
    recent: orders.slice(-20).reverse().map((o) => ({ at: o.at, plan: o.plan, basePlan: o.basePlan, priceInr: o.priceInr, source: o.source, who: o.who })),
  };
}

// ---------------------------------------------------------------- account export and deletion
/** The plan entry for the data export (never the purchase token), or null. */
export function exportBilling(mobile) {
  const e = entryOf(mobile);
  if (!e) return null;
  const { token: _t, ackDue: _a, ...rest } = e;
  return rest;
}
/** Account deletion (server/erase.js): the plan entry goes, also from plans.json.bak. Orders stay: they hold no number. */
export async function eraseBilling(mobile) {
  if (entryOf(mobile)) delete plans[mobile];
  planDb.scrubBak((v) => { if (v && typeof v === 'object') delete v[mobile]; });
  await planDb.flush();
}

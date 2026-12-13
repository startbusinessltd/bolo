// Part 1 "Paisa": plans come from the server (GET /api/billing), never from this phone. Buying runs through Google Play
// Billing (the cordova-plugin-purchase native plugin, global `CdvPurchase`), and every purchase is checked by the server
// (POST /api/billing/play/verify) before anything unlocks. On the web, or in a build without the plugin, buying is simply
// not offered: `canBuy()` is false and the plan screen says so.
import { api, ApiError, type Billing, type PlanId } from './api';
import { useStore } from './store';

type Period = 'month' | 'year';
export interface PlayOffer { plan: Exclude<PlanId, 'free'>; period: Period; price: string; order: () => Promise<unknown> }
export type BuyResult = 'ok' | 'cancelled' | 'unavailable' | 'wrong_account' | 'token_used' | 'not_active' | 'failed';

/* eslint-disable @typescript-eslint/no-explicit-any */
const cdv = (): any => (typeof window !== 'undefined' ? (window as any).CdvPurchase : undefined);

/** What an older server (no /api/billing) means: no plans, everything open. */
const OFF: Billing = { plansOn: false, plan: 'pro', until: 0, source: '', autoRenew: false, playReady: false, accountId: '', products: { pro: '', family: '' }, basePlans: { month: 'monthly', year: 'yearly' },
  prices: { pro: { month: 0, year: 0 }, family: { month: 0, year: 0 } }, limits: { chat: 0, stt: 0, tts: 0, other: 0 }, freeLimits: { chat: 0, stt: 0, tts: 0, other: 0 }, proLimits: { chat: 0, stt: 0, tts: 0, other: 0 } };
let info: Billing | null = null;
let ready: Promise<boolean> | null = null;
let offers: PlayOffer[] = [];
/** The purchase waiting for the server's answer (one at a time). */
let waiting: ((r: BuyResult) => void) | null = null;
const subs = new Set<() => void>();
const changed = () => subs.forEach((f) => f());
export const onBillingChange = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** Copy the server's answer into the store (plan and whether plans are on). */
function keep(b: Billing) {
  info = b;
  useStore.getState().set({ plan: b.plan, plansOn: b.plansOn });
  changed();
}

/** Ask the server for this account's plan. Safe to call often; quietly does nothing for a guest or an old server. */
export async function refreshBilling(): Promise<Billing | null> {
  if (!useStore.getState().token) return null;
  try { const b = await api.billing(); keep(b); return b; } catch (e) {
    // an older server has no plans at all: everything stays open, exactly as before
    if (e instanceof ApiError && e.status === 404) { info = { ...OFF }; useStore.getState().set({ plansOn: false }); changed(); return info; }
    return null;
  }
}
export const billingInfo = () => info;

const errorOf = (e: unknown): BuyResult => {
  if (!(e instanceof ApiError)) return 'failed';
  return e.code === 'WRONG_ACCOUNT' ? 'wrong_account' : e.code === 'TOKEN_USED' ? 'token_used' : e.code === 'NOT_ACTIVE' ? 'not_active' : e.code === 'BILLING_OFF' ? 'unavailable' : 'failed';
};

/** Start the Play store once (native app with the plugin, plans on, Play set up on the server). */
function start(b: Billing): Promise<boolean> {
  if (ready) return ready;
  const C = cdv();
  if (!C || !b.plansOn || !b.playReady) return Promise.resolve(false);
  ready = (async () => {
    const { store, ProductType, Platform } = C;
    store.register([
      { id: b.products.pro, type: ProductType.PAID_SUBSCRIPTION, platform: Platform.GOOGLE_PLAY },
      { id: b.products.family, type: ProductType.PAID_SUBSCRIPTION, platform: Platform.GOOGLE_PLAY },
    ]);
    // Google keeps this id with the purchase; the server refuses a token bought for a different account.
    store.applicationUsername = () => b.accountId;
    // Every approved purchase (new, renewed or restored) is checked by our server before it counts.
    store.validator = (body: any, callback: (r: any) => void) => {
      const t = body?.transaction || {};
      const productId = String(body?.id || body?.products?.[0]?.id || t.productId || '');
      const purchaseToken = String(t.purchaseToken || '');
      if (!productId || !purchaseToken) { callback({ ok: false, code: 6778003, message: 'no token' }); return; }   // i18n-ok: internal validator reason, never shown
      api.verifyPlay(productId, purchaseToken).then((nb) => {
        keep(nb);
        callback({ ok: true, data: { id: productId, latest_receipt: true, transaction: t } });
        waiting?.('ok'); waiting = null;
      }, (e) => {
        callback({ ok: false, code: 6778003, message: e instanceof ApiError ? e.code : 'failed' });
        waiting?.(errorOf(e)); waiting = null;
      });
    };
    store.when().approved((tx: any) => tx.verify()).verified((receipt: any) => receipt.finish()).updated(() => { offers = readOffers(b); changed(); });
    store.error(() => { /* shown through the result of order() */ });
    await store.initialize([Platform.GOOGLE_PLAY]);
    offers = readOffers(b);
    changed();
    return true;
  })().catch(() => { ready = null; return false; });
  return ready;
}

/** The monthly and yearly offers Google has for our products, with Google's own price text. */
function readOffers(b: Billing): PlayOffer[] {
  const C = cdv(); if (!C) return [];
  const out: PlayOffer[] = [];
  for (const plan of ['pro', 'family'] as const) {
    const p = C.store.get(b.products[plan], C.Platform.GOOGLE_PLAY);
    for (const o of p?.offers || []) {
      const phases = Array.isArray(o.pricingPhases) ? o.pricingPhases : [];
      const last = phases[phases.length - 1];
      const period: Period | null = /Y/.test(String(last?.billingPeriod || '')) ? 'year' : /M/.test(String(last?.billingPeriod || '')) ? 'month' : null;
      if (!period || out.some((x) => x.plan === plan && x.period === period)) continue;
      out.push({ plan, period, price: String(last?.price || ''), order: () => o.order() });
    }
  }
  return out;
}

/** Load the plan and, in the Android app, the Play prices. */
export async function loadBilling(): Promise<Billing | null> {
  const b = await refreshBilling();
  if (b) await start(b);
  return b;
}
export const canBuy = () => offers.length > 0;
export const offerFor = (plan: Exclude<PlanId, 'free'>, period: Period) => offers.find((o) => o.plan === plan && o.period === period) || null;

/** Buy a plan through Google Play. Resolves once our server has checked the purchase (or it failed / was cancelled). */
export async function buy(plan: Exclude<PlanId, 'free'>, period: Period): Promise<BuyResult> {
  const o = offerFor(plan, period);
  if (!o) return 'unavailable';
  const done = new Promise<BuyResult>((res) => { waiting = res; });
  const err: any = await o.order().catch((e: unknown) => e);
  if (err) {
    waiting = null;
    const C = cdv();
    return err.code === C?.ErrorCode?.PAYMENT_CANCELLED ? 'cancelled' : 'failed';
  }
  return done;
}

/** "Restore purchase": asks Google for subscriptions this Google account owns; each one is checked by the server again. */
export async function restore(): Promise<void> {
  const C = cdv();
  if (C && ready && (await ready)) { try { await C.store.restorePurchases(); } catch { /* nothing to restore */ } }
  await refreshBilling();
}

/** Google Play's own page where a subscriber cancels or changes their plan. */
export const manageUrl = 'https://play.google.com/store/account/subscriptions';

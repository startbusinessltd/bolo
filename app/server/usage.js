// Daily AI allowance per account (cost protection). The per-minute limits in auth.js stop bursts; this stops a slow,
// steady drain. Counters reset at midnight Asia/Kolkata and live in usage.json (kept small: only today is stored),
// or in MySQL when DB_STORES includes usage (server/DATABASE.md).
// A signed-in account is counted by mobile number; an unsigned request (only possible when sign-in is off) by a
// hash of its IP, so no raw IP is written to disk.
import crypto from 'node:crypto';
import { jsonStore } from './store.js';
import { opsAlert } from './ops.js';
import { registerRepo } from './db/index.js';
import { createUsageRepo } from './db/repos/usage.js';
import { PRO_LIMITS, limitsOf } from './billing.js';

// The limits come from the account's plan (billing.js: DAILY_* for pro / family and everyone while PLANS_ON=0, FREE_DAILY_* for free).
// An unsigned request has no plan: it keeps the DAILY_* limits.
const limitsFor = (mobile) => (mobile ? limitsOf(mobile) : PRO_LIMITS);
const DAY = 86400000;
const IST = 5.5 * 3600000;

const db = jsonStore('usage.json', {});            // { day: 'YYYY-MM-DD', c: { key: { chat, stt, tts, other } } }
// usage-history.json: { days: { 'YYYY-MM-DD': { chat, stt, tts, other, people } }, alerted: 'YYYY-MM-DD' }: 90 India days of TOTALS (no account ids;
// `people` = how many different accounts used AI that day). Fed by the same daily() calls; `alerted` = the day the budget alert went out.
const hist = jsonStore('usage-history.json', {});
// FEAT-002: every read and write goes through the repository (server/db/repos/usage.js). DB_MODE=json (the default) is
// exactly the old behaviour on these two files; dual and mysql modes add the MySQL tables usage_daily and usage_totals.
const repo = registerRepo('usage', createUsageRepo(db, hist));
const istDay = (t = Date.now()) => new Date(t + IST).toISOString().slice(0, 10);
/** Seconds until the next midnight in India. */
export const secondsToReset = (t = Date.now()) => Math.max(1, Math.ceil((DAY - ((t + IST) % DAY)) / 1000));
const emptyDay = () => ({ chat: 0, stt: 0, tts: 0, other: 0, vision: 0, lesson: 0, visionask: 0, people: 0 });
const keyOf = (req) => (req.user?.mobile ? req.user.mobile : `ip:${crypto.createHash('sha256').update(String(req.ip || 'x')).digest('hex').slice(0, 16)}`);

// ---------------------------------------------------------------- price table and budget (the owner's own estimate, not a bill)
const price = (name) => { const v = Number(process.env[name]); return Number.isFinite(v) && v > 0 ? v : 0; };
/** Rupees per use of each kind (0 = unknown). Read when used. */
export const prices = () => ({ chat: price('AI_COST_CHAT_INR'), stt: price('AI_COST_STT_INR'), tts: price('AI_COST_TTS_INR'), other: price('AI_COST_OTHER_INR'), lesson: price('AI_COST_LESSON_INR'), vision: price('AI_COST_VISION_INR'), visionask: price('AI_COST_VISION_ASK_INR') });
export const pricesSet = (p = prices()) => p.chat > 0 || p.stt > 0 || p.tts > 0 || p.other > 0 || p.lesson > 0 || p.vision > 0 || p.visionask > 0;
export const budgetInr = () => price('AI_DAILY_BUDGET_INR');
/** Estimated rupees for a day's counts (rounded to paise). */
export const costOf = (c, p = prices()) => Math.round(((c.chat || 0) * p.chat + (c.stt || 0) * p.stt + (c.tts || 0) * p.tts + (c.other || 0) * p.other + (c.lesson || 0) * (p.lesson || 0) + (c.vision || 0) * (p.vision || 0) + (c.visionask || 0) * (p.visionask || 0)) * 100) / 100;

// Built-in prices (Groq, about Rs 88 per US dollar), used for the budget stop when the owner has not set AI_COST_*_INR. TTS is free of AI cost here.
export const DEFAULT_PRICES = Object.freeze({ chat: 0.06, stt: 0.02, tts: 0, other: 0.05, lesson: 0.06, vision: 0.05, visionask: 0.05 });
export const DEFAULT_BUDGET_INR = 400;
/** The prices the budget uses: the owner's AI_COST_*_INR where set, the built-in ones otherwise. (prices() above stays "what the owner set": the admin cost columns use it.) */
export const effectivePrices = () => { const p = prices(); return { chat: p.chat || DEFAULT_PRICES.chat, stt: p.stt || DEFAULT_PRICES.stt, tts: p.tts || DEFAULT_PRICES.tts, other: p.other || DEFAULT_PRICES.other, lesson: p.lesson || DEFAULT_PRICES.lesson, vision: p.vision || DEFAULT_PRICES.vision, visionask: p.visionask || DEFAULT_PRICES.visionask }; };
/** Daily budget in rupees for all accounts together: AI_DAILY_BUDGET_INR (empty or not a number = 400, 0 = off). */
export function dailyBudgetInr() {
  const raw = String(process.env.AI_DAILY_BUDGET_INR ?? '').trim();
  const v = Number(raw);
  return raw !== '' && Number.isFinite(v) && v >= 0 ? v : DEFAULT_BUDGET_INR;
}
const resetsAt = () => new Date(Date.now() + secondsToReset() * 1000).toISOString();
let stopAlertedDay = '';                                       // the day the "AI is paused" alert went out (this process)

/** Where today's estimated spend stands against the budget. Synchronous (JSON: memory; MySQL: the 10 s cache). */
export function budgetState() {
  const budget = dailyBudgetInr();
  const spent = costOf(repo.peekToday(), effectivePrices());
  const on = budget > 0;
  const pct = on ? Math.round((spent / budget) * 100) : null;
  return { on, budgetInr: budget, spentInr: spent, leftInr: on ? Math.max(0, Math.round((budget - spent) * 100) / 100) : null, pct, stopped: on && spent >= budget, warned: repo.peekAlerted() === istDay(), resetsAt: resetsAt() };
}

/** The AI stop as the admin shows it (read fresh on every request, not from the 10 s cache of the history). */
export function budgetStop(b = budgetState()) {
  return { on: b.on, budgetInr: b.budgetInr, spentInr: b.spentInr, leftInr: b.leftInr, pct: b.pct, active: b.stopped, resetsAt: b.resetsAt };
}

/** After each counted use: at 80% of the budget one ops alert per India day (also not again after a restart); at 100% one "paused" alert. */
function checkBudget() {
  const b = budgetState();
  if (!b.on) return;
  const d = istDay();
  if (b.stopped && stopAlertedDay !== d) {
    stopAlertedDay = d;
    void opsAlert('budget-stop', `AI is paused for today: the estimated AI cost reached the daily budget of Rs ${b.budgetInr.toFixed(2)}. Chat, speech and other AI calls answer "resting" until midnight India time; lessons without AI keep working. This is an estimate from your own price table, not a bill.`, { bypassCap: true });
  }
  if (b.pct < 80 || repo.peekAlerted() === d) return;
  // markAlerted is true for exactly one caller per day (JSON: set before its first await; MySQL: one atomic UPDATE)
  void repo.markAlerted(d).then((won) => {
    if (won) void opsAlert('budget', `AI budget alert: estimated AI cost today is about Rs ${b.spentInr.toFixed(2)}, ${b.pct}% of the daily budget of Rs ${b.budgetInr.toFixed(2)}. At 100% the AI pauses until midnight India time. This is an estimate from your own price table, not a bill.`, { bypassCap: true });
  }, (e) => console.error('usage: budget alert state not saved', e?.code || e?.message));
}

/**
 * Express middleware: counts one use of `kind` ('chat' | 'stt' | 'tts' | 'other' | 'lesson' | 'vision' | 'visionask') or answers 429 DAILY_LIMIT (503 DB_DOWN when MySQL cannot count it).
 * Once today's estimated cost of all accounts reaches the budget it answers 429 BUDGET first (nothing is counted). 'tts' is never stopped: it speaks
 * text that already exists, and lessons that need no AI do not pass here at all.
 */
export function daily(kind) {
  return (req, res, next) => {
    if (kind !== 'tts') {
      const b = budgetState();
      if (b.stopped) return res.status(429).json({ error: 'BUDGET', retryIn: secondsToReset(), resetsAt: b.resetsAt });
    }
    const day = istDay();
    repo.count(keyOf(req), day, kind, limitsFor(req.user?.mobile)[kind]).then((r) => {
      if (!r.ok) return res.status(429).json({ error: 'DAILY_LIMIT', retryIn: secondsToReset() });
      req.charged = { key: keyOf(req), day, kind };
      checkBudget();
      next();
    }, (e) => {
      console.error('usage: this use could not be counted', e?.code || e?.message);
      if (!res.headersSent) res.status(503).json({ error: 'DB_DOWN' });
    });
  };
}

// A turn that failed on our side is given back (the app retries it by itself). At most DAILY_REFUNDS per account per India day (default 20),
// so a request that can be made to fail is not an endless free one. The tally is in memory: a restart starts it again.
const refunds = { day: '', n: new Map() };
const maxRefunds = () => { const raw = String(process.env.DAILY_REFUNDS ?? '').trim(); const v = Number(raw); return raw !== '' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 20; };
/**
 * Give back the use daily() counted for this request (once). `billable: true` = a provider did produce output: the account gets its use back,
 * but it stays in the day's totals, so the budget estimate still includes it. Never throws.
 */
export async function refundUse(req, { billable = false } = {}) {
  const c = req.charged;
  if (!c || c.day !== istDay()) return;
  req.charged = null;
  if (refunds.day !== c.day) { refunds.day = c.day; refunds.n = new Map(); }
  const used = refunds.n.get(c.key) || 0;
  if (used >= maxRefunds()) return;
  refunds.n.set(c.key, used + 1);
  try { await repo.refund(c.key, c.day, c.kind, !billable); } catch (e) { console.error('usage: this use could not be given back', e?.code || e?.message); }
}

/** Today's use of an account, with the limits: for GET /api/me?usage=1 and the data export. Synchronous in every mode (MySQL: from the cache). */
export function usageOf(mobile) {
  const day = repo.peekDay();
  const row = repo.peekRow(mobile) || {};
  const L = limitsFor(mobile);
  return { day, chat: row.chat || 0, stt: row.stt || 0, tts: row.tts || 0, other: row.other || 0, lesson: row.lesson || 0, vision: row.vision || 0, visionask: row.visionask || 0, limitChat: L.chat, limitStt: L.stt, limitTts: L.tts, limitOther: L.other, limitLesson: L.lesson, limitVision: L.vision, limitVisionask: L.visionask, resetsIn: secondsToReset() };
}

/** Account deletion: the counters of this account are removed (memory now, the file / the table before the promise resolves; both in dual mode). */
export async function eraseUsage(mobile) {
  await repo.erase(mobile);
}

/**
 * The daily totals for the admin AI card: the last `days` India days, oldest first. A day before the first one we have is `tracked: false`
 * (unknown, not zero). Cost is an estimate from the price table, or null when no price is set. perPerson = cost (or calls) / different people that day.
 */
export function usageHistory(days) {
  const all = repo.peekHistory();
  const p = prices(); const known = pricesSet(p);
  const first = Object.keys(all).sort()[0] || null;
  const rows = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = istDay(Date.now() - i * DAY);
    const r = all[day] || emptyDay();
    const total = (r.chat || 0) + (r.stt || 0) + (r.tts || 0) + (r.other || 0) + (r.lesson || 0) + (r.vision || 0) + (r.visionask || 0);
    const cost = known ? costOf(r, p) : null;
    const people = r.people || 0;
    rows.push({ day, tracked: !!first && day >= first, chat: r.chat || 0, stt: r.stt || 0, tts: r.tts || 0, other: r.other || 0, lesson: r.lesson || 0, vision: r.vision || 0, visionask: r.visionask || 0, total, people, costInr: cost,
      callsPerPerson: people ? Math.round((total / people) * 10) / 10 : null, costPerPersonInr: known && people ? Math.round((cost / people) * 100) / 100 : null });
  }
  const sum = (f) => rows.reduce((a, r) => a + (f(r) || 0), 0);
  const personDays = sum((r) => r.people);
  const totals = { chat: sum((r) => r.chat), stt: sum((r) => r.stt), tts: sum((r) => r.tts), other: sum((r) => r.other), lesson: sum((r) => r.lesson), vision: sum((r) => r.vision), visionask: sum((r) => r.visionask), total: sum((r) => r.total), personDays, costInr: known ? Math.round(sum((r) => r.costInr) * 100) / 100 : null };
  const budget = budgetInr(); const t = rows[rows.length - 1];
  const stop = budgetState();
  const spent = known ? t.costInr : null;
  return {
    estimate: true, pricesSet: known, prices: p, days: rows, totals, firstDay: first,
    budget: { inr: budget, on: budget > 0 && known, spentTodayInr: spent, pct: budget > 0 && known ? Math.round((spent / budget) * 100) : null, over: budget > 0 && known && spent > budget, alertedToday: repo.peekAlerted() === istDay() },
    // the AI stop (all accounts together, built-in prices where none are set): used / left today and whether the AI is paused
    stop: budgetStop(stop),
    generatedAt: new Date().toISOString(),
  };
}

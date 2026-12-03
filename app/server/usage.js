// Daily AI allowance per account (cost protection). The per-minute limits in auth.js stop bursts; this stops a slow,
// steady drain. Counters reset at midnight Asia/Kolkata and live in usage.json (kept small: only today is stored).
// A signed-in account is counted by mobile number; an unsigned request (only possible when sign-in is off) by a
// hash of its IP, so no raw IP is written to disk.
import crypto from 'node:crypto';
import { jsonStore } from './store.js';
import { opsAlert } from './ops.js';

const num = (name, def) => { const v = Number(process.env[name]); return Number.isFinite(v) && v >= 0 ? Math.floor(v) : def; };
const LIMITS = { chat: num('DAILY_CHAT', 400), stt: num('DAILY_STT', 400), tts: num('DAILY_TTS', 1200), other: num('DAILY_OTHER', 150) };
const DAY = 86400000;
const IST = 5.5 * 3600000;

const db = jsonStore('usage.json', {});            // { day: 'YYYY-MM-DD', c: { key: { chat, stt, tts, other } } }
// usage-history.json: { days: { 'YYYY-MM-DD': { chat, stt, tts, other, people } }, alerted: 'YYYY-MM-DD' }: 90 India days of TOTALS (no account ids;
// `people` = how many different accounts used AI that day). Fed by the same daily() calls; `alerted` = the day the budget alert went out.
const hist = jsonStore('usage-history.json', {});
const KEEP_DAYS = 90;
const istDay = (t = Date.now()) => new Date(t + IST).toISOString().slice(0, 10);
/** Seconds until the next midnight in India. */
export const secondsToReset = (t = Date.now()) => Math.max(1, Math.ceil((DAY - ((t + IST) % DAY)) / 1000));

let prunedOn = '';
function histDays() {
  if (typeof hist.data.days !== 'object' || hist.data.days === null || Array.isArray(hist.data.days)) hist.data.days = {};
  const now = istDay();
  if (prunedOn !== now) {                                  // old days go once per India day (and at the start)
    prunedOn = now;
    const cut = istDay(Date.now() - (KEEP_DAYS - 1) * DAY);
    for (const d of Object.keys(hist.data.days)) if (d < cut || !/^\d{4}-\d{2}-\d{2}$/.test(d) || typeof hist.data.days[d] !== 'object' || hist.data.days[d] === null) delete hist.data.days[d];
  }
  return hist.data.days;
}
const emptyDay = () => ({ chat: 0, stt: 0, tts: 0, other: 0, people: 0 });
const histToday = () => { const days = histDays(); return (days[istDay()] ||= emptyDay()); };

function today() {
  const d = istDay();
  if (db.data.day !== d || typeof db.data.c !== 'object' || db.data.c === null) { db.data.day = d; db.data.c = {}; }      // old days are dropped here
  return db.data.c;
}
const keyOf = (req) => (req.user?.mobile ? req.user.mobile : `ip:${crypto.createHash('sha256').update(String(req.ip || 'x')).digest('hex').slice(0, 16)}`);

// the file is written at most every 2 s; a clean stop writes it too (flushAllSync), a crash loses at most the last 2 s
let timer = null;
const later = () => { if (!timer) { timer = setTimeout(() => { timer = null; db.save(); hist.save(); }, 2000); timer.unref(); } };

// ---------------------------------------------------------------- price table and budget (the owner's own estimate, not a bill)
const price = (name) => { const v = Number(process.env[name]); return Number.isFinite(v) && v > 0 ? v : 0; };
/** Rupees per use of each kind (0 = unknown). Read when used. */
export const prices = () => ({ chat: price('AI_COST_CHAT_INR'), stt: price('AI_COST_STT_INR'), tts: price('AI_COST_TTS_INR'), other: price('AI_COST_OTHER_INR') });
export const pricesSet = (p = prices()) => p.chat > 0 || p.stt > 0 || p.tts > 0 || p.other > 0;
export const budgetInr = () => price('AI_DAILY_BUDGET_INR');
/** Estimated rupees for a day's counts (rounded to paise). */
export const costOf = (c, p = prices()) => Math.round(((c.chat || 0) * p.chat + (c.stt || 0) * p.stt + (c.tts || 0) * p.tts + (c.other || 0) * p.other) * 100) / 100;

/** Once per India day: when the estimated cost of today passes AI_DAILY_BUDGET_INR, one ops alert (and never again that day, also not after a restart). */
function checkBudget() {
  const budget = budgetInr();
  if (!budget || !pricesSet()) return;
  const d = istDay();
  if (hist.data.alerted === d) return;
  const spent = costOf(histToday());
  if (spent <= budget) return;
  hist.data.alerted = d; hist.save();
  void opsAlert('budget', `AI budget alert: estimated AI cost today is about Rs ${spent.toFixed(2)}, over the daily budget of Rs ${budget.toFixed(2)}. This is an estimate from your own price table, not a bill.`, { bypassCap: true });
}
// first start with this file on a day that already has counters: start today's totals from them
{ const t = histToday(); if (db.data.day === istDay() && db.data.c && !(t.chat + t.stt + t.tts + t.other)) for (const r of Object.values(db.data.c)) { for (const k of ['chat', 'stt', 'tts', 'other']) t[k] += r?.[k] || 0; t.people++; } }

/** Express middleware: counts one use of `kind` ('chat' | 'stt' | 'tts' | 'other') or answers 429 DAILY_LIMIT. */
export function daily(kind) {
  return (req, res, next) => {
    const all = today();
    const k = keyOf(req);
    const row = (all[k] ||= { chat: 0, stt: 0, tts: 0, other: 0 });
    if ((row[kind] || 0) >= LIMITS[kind]) return res.status(429).json({ error: 'DAILY_LIMIT', retryIn: secondsToReset() });
    const first = !(row.chat || row.stt || row.tts || row.other);
    row[kind] = (row[kind] || 0) + 1;
    const h = histToday(); h[kind] = (h[kind] || 0) + 1; if (first) h.people = (h.people || 0) + 1;
    checkBudget();
    later();
    next();
  };
}

/** Today's use of an account, with the limits: for GET /api/me?usage=1 and the data export. */
export function usageOf(mobile) {
  const row = today()[mobile] || {};
  return { day: db.data.day, chat: row.chat || 0, stt: row.stt || 0, tts: row.tts || 0, other: row.other || 0, limitChat: LIMITS.chat, limitStt: LIMITS.stt, limitTts: LIMITS.tts, limitOther: LIMITS.other, resetsIn: secondsToReset() };
}

/** Account deletion: the counters of this account are removed (memory now, disk when the promise resolves). */
export async function eraseUsage(mobile) {
  if (db.data.c) delete db.data.c[mobile];
  db.scrubBak((v) => { if (v && v.c) delete v.c[mobile]; });
  await db.flush();
}

/**
 * The daily totals for the admin AI card: the last `days` India days, oldest first. A day before the first one we have is `tracked: false`
 * (unknown, not zero). Cost is an estimate from the price table, or null when no price is set. perPerson = cost (or calls) / different people that day.
 */
export function usageHistory(days) {
  const all = histDays();
  const p = prices(); const known = pricesSet(p);
  const first = Object.keys(all).sort()[0] || null;
  const rows = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = istDay(Date.now() - i * DAY);
    const r = all[day] || emptyDay();
    const total = (r.chat || 0) + (r.stt || 0) + (r.tts || 0) + (r.other || 0);
    const cost = known ? costOf(r, p) : null;
    const people = r.people || 0;
    rows.push({ day, tracked: !!first && day >= first, chat: r.chat || 0, stt: r.stt || 0, tts: r.tts || 0, other: r.other || 0, total, people, costInr: cost,
      callsPerPerson: people ? Math.round((total / people) * 10) / 10 : null, costPerPersonInr: known && people ? Math.round((cost / people) * 100) / 100 : null });
  }
  const sum = (f) => rows.reduce((a, r) => a + (f(r) || 0), 0);
  const personDays = sum((r) => r.people);
  const totals = { chat: sum((r) => r.chat), stt: sum((r) => r.stt), tts: sum((r) => r.tts), other: sum((r) => r.other), total: sum((r) => r.total), personDays, costInr: known ? Math.round(sum((r) => r.costInr) * 100) / 100 : null };
  const budget = budgetInr(); const t = rows[rows.length - 1];
  const spent = known ? t.costInr : null;
  return {
    estimate: true, pricesSet: known, prices: p, days: rows, totals, firstDay: first,
    budget: { inr: budget, on: budget > 0 && known, spentTodayInr: spent, pct: budget > 0 && known ? Math.round((spent / budget) * 100) : null, over: budget > 0 && known && spent > budget, alertedToday: hist.data.alerted === istDay() },
    generatedAt: new Date().toISOString(),
  };
}

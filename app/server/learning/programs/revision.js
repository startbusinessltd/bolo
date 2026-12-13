// Revision (contract 6.6, 6.7, D-12): the server copy of the FSRS scheduler of src/lib/srs.ts (same weights and formulas, tested against it over
// 1000 random cards), the path ladder, and the two functions the routes and the warm-up use: review one item, list the due items.
// The phone may send the card it computed (checked); when it sends none, the server computes the next card itself from the stored one.
import { all, one, tx } from '../repo/db.js';
import { itemStrength, weakFirst } from '../scoring.js';
import { now } from '../clock.js';
import { HttpError } from './common.js';
import { indexUnits, itemViews } from './blocks.js';
import { unitsOfRelease } from './ctx6.js';

// ---------------------------------------------------------------- FSRS (port of src/lib/srs.ts: keep the two in step)
const W = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
const DECAY = -0.5; const FACTOR = 19 / 81; const DAY = 86400000; const MIN = 60000; const RETENTION = 0.9; const MAX_DAYS = 365;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v) => typeof v === 'number' && Number.isFinite(v);
export const retrievability = (days, s) => (s > 0 ? Math.pow(1 + FACTOR * Math.max(0, days) / s, DECAY) : 0);
export const intervalDays = (s) => clamp(Math.round((s / FACTOR) * (Math.pow(RETENTION, 1 / DECAY) - 1)), 1, MAX_DAYS);
const initS = (g) => Math.max(0.1, W[g - 1]);
const initD = (g) => clamp(W[4] - Math.exp(W[5] * (g - 1)) + 1, 1, 10);
function nextD(d, g) { const delta = -W[6] * (g - 3); const d1 = d + delta * (10 - d) / 9; return clamp(W[7] * initD(4) + (1 - W[7]) * d1, 1, 10); }
function recallS(d, s, r, g) { const hard = g === 2 ? W[15] : 1; const easy = g === 4 ? W[16] : 1; return s * (Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy + 1); }
const forgetS = (d, s, r) => Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)));
const sameDayS = (s, g) => s * Math.exp(W[17] * (g - 3 + W[18]));
const round3 = (v) => Math.round(v * 1000) / 1000;
export const newCard = (t = Date.now()) => ({ s: 0, d: 0, reps: 0, lapses: 0, last: 0, due: t, state: 0 });
export function cleanCard(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  if (!num(v.s) || !num(v.due)) return null;
  return { s: clamp(v.s, 0, 36500), d: num(v.d) ? clamp(v.d, 0, 10) : 0, reps: num(v.reps) ? clamp(Math.floor(v.reps), 0, 100000) : 0, lapses: num(v.lapses) ? clamp(Math.floor(v.lapses), 0, 100000) : 0, last: num(v.last) ? Math.max(0, v.last) : 0, due: Math.max(0, v.due), state: v.state === 1 || v.state === 2 ? v.state : 0 };
}
export function review(card, g, t = Date.now()) {
  const c = cleanCard(card) ?? newCard(t);
  const grade = [1, 2, 3, 4].includes(g) ? g : 3;
  let s; let d;
  if (c.state === 0 || c.s <= 0) { s = initS(grade); d = initD(grade); }
  else {
    const days = Math.max(0, (t - c.last) / DAY);
    d = nextD(c.d || initD(3), grade);
    if (days < 0.5) s = sameDayS(c.s, grade);
    else { const r = retrievability(days, c.s); s = grade === 1 ? forgetS(c.d || initD(3), c.s, r) : recallS(c.d || initD(3), c.s, r, grade); }
  }
  s = clamp(s, 0.1, 36500);
  const wrong = grade === 1;
  const due = wrong ? t + (c.state === 0 ? MIN : 10 * MIN) : t + intervalDays(s) * DAY;
  return { s: round3(s), d: round3(d), reps: c.reps + 1, lapses: c.lapses + (wrong && c.state === 2 ? 1 : 0), last: t, due, state: wrong ? 1 : 2 };
}

// ---------------------------------------------------------------- the ladder (6.7) and storing one review
const CARD_WINDOW_MS = 5 * 60000;
export const rowCard = (r) => ({ s: Number(r.s), d: Number(r.d), reps: Number(r.reps), lapses: Number(r.lapses), last: Number(r.last_ms), due: Number(r.due_ms), state: Number(r.state) });

/**
 * PURE. The row after one review: card = the next card, grade, ladderDays of the path, the stored ladder_step. Recalled (grade >= 2) while the ladder has steps
 * left: due = min(card.due, now + next ladder days), step + 1; ladder used up: due = card.due; grade 1: step 0, due = card.due (FSRS).
 */
export function ladderNext(card, grade, ladderDays, step, t) {
  const days = Array.isArray(ladderDays) ? ladderDays : [];
  if (grade === 1) return { dueMs: card.due, ladderStep: 0 };
  if (step < days.length - 1) return { dueMs: Math.min(card.due, t + days[step + 1] * DAY), ladderStep: step + 1 };
  return { dueMs: card.due, ladderStep: step };
}

/**
 * Applies one review inside a transaction. entry = { itemKey, grade (1-4), card? }. Returns { itemKey, dueMs, strength, ladderStep } or null when the item is
 * not in the learner's revision list. Throws 400 BAD_CARD when the phone's card is not exactly the next review (reps + 1, last within 5 minutes of now).
 * A repeat of an already stored review (same reps and last) answers with the stored state.
 */
export async function applyReviewTx(t, mobile, lang, ladderDays, entry, t0 = now()) {
  const [[row]] = await t.query('SELECT * FROM revision_items WHERE mobile = ? AND lang = ? AND item_key = ? FOR UPDATE', [mobile, lang, entry.itemKey]);
  if (!row) return null;
  const out = (r) => ({ itemKey: r.item_key, dueMs: Number(r.due_ms), strength: r.strength, ladderStep: r.ladder_step });
  let next;
  if (entry.card !== undefined && entry.card !== null) {
    const c = cleanCard(entry.card);
    if (!c) throw new HttpError(400, 'BAD_CARD');
    if (c.reps === Number(row.reps) && c.last === Number(row.last_ms) && c.last > 0) return out(row);                       // the same review sent again
    if (c.reps !== Number(row.reps) + 1 || Math.abs(c.last - t0) > CARD_WINDOW_MS) throw new HttpError(400, 'BAD_CARD');
    next = c;
  } else next = review(rowCard(row), entry.grade, t0);
  const lad = ladderNext(next, entry.grade, ladderDays, row.ladder_step, t0);
  const strength = itemStrength({ s: next.s, last_ms: next.last }, t0);
  await t.query('UPDATE revision_items SET s = ?, d = ?, reps = ?, lapses = ?, last_ms = ?, due_ms = ?, state = ?, ladder_step = ?, strength = ?, updated_at = ? WHERE mobile = ? AND lang = ? AND item_key = ?',
    [next.s, next.d, next.reps, next.lapses, next.last, lad.dueMs, next.state, lad.ladderStep, strength, new Date(t0), mobile, lang, entry.itemKey]);
  return { itemKey: entry.itemKey, dueMs: lad.dueMs, strength, ladderStep: lad.ladderStep };
}
export async function applyReview(mobile, lang, ladderDays, entry) { return tx((t) => applyReviewTx(t, mobile, lang, ladderDays, entry)); }

/**
 * A matching miss on an item (answer of a match_pairs exercise): inside the answer transaction, for an item that ALREADY has a revision row only:
 *   lapses + 1 (so weakFirst puts it earlier) and due_ms = min(due_ms, now + 10 min) (it comes up in revision/due soon) and ladder_step = 0.
 * It does NOT touch s, d, reps, last_ms, state or strength (no fake review grade; the next real review still needs reps + 1, so a phone card stays valid).
 * No row = nothing (rows are created when the vocab block is done). Idempotency is the caller's: the answer is stored once, duplicates never get here.
 * Returns true when a row was touched.
 */
export async function touchLapseTx(t, mobile, lang, itemKey, t0 = now()) {
  const [r] = await t.query('UPDATE revision_items SET lapses = lapses + 1, due_ms = LEAST(due_ms, ?), ladder_step = 0, updated_at = ? WHERE mobile = ? AND lang = ? AND item_key = ?', [t0 + 10 * MIN, new Date(t0), mobile, lang, itemKey]);
  return r.affectedRows === 1;
}

/** Items of a list of warm-up reviews [{ itemKey, grade, card? }] (used by block complete). Items not in the list are ignored. */
export async function applyReviews(mobile, lang, ladderDays, entries) {
  const done = [];
  for (const en of entries) { const r = await applyReview(mobile, lang, ladderDays, en); if (r) done.push(r); }
  return done;
}

// ---------------------------------------------------------------- listing
/** The learner's revision rows with a live strength, weakest first. */
export async function revisionRows(mobile, lang, t0 = now()) {
  const rows = await all('SELECT item_key, unit_code, item_type, s, last_ms, lapses, due_ms, ladder_step FROM revision_items WHERE mobile = ? AND lang = ?', [mobile, lang]);
  return rows.map((r) => ({ ...r, strength: itemStrength(r, t0) })).sort(weakFirst);
}

/** GET revision/due: due items (due_ms <= now + 15 min), earliest due first, with text and meaning in the explain language. */
export async function dueList(ctx, limit = 20) {
  const t0 = now();
  const lim = Math.min(100, Math.max(1, limit | 0));
  const slack = 15 * 60000;
  const rows = await all('SELECT item_key, unit_code, item_type, s, last_ms, due_ms FROM revision_items WHERE mobile = ? AND lang = ? AND due_ms <= ? ORDER BY due_ms LIMIT ?', [ctx.mobile, ctx.lang, t0 + slack, lim]);
  const cnt = await one('SELECT COUNT(*) AS n FROM revision_items WHERE mobile = ? AND lang = ? AND due_ms <= ?', [ctx.mobile, ctx.lang, t0 + slack]);
  const units = await unitsOfRelease(ctx.rel, ctx.lang, rows.map((r) => r.unit_code));
  const idx = indexUnits(units);
  const views = itemViews(rows.map((r) => r.item_key), idx, ctx.explain);
  const byKey = new Map(views.map((v) => [v.itemKey, v]));
  const items = rows.map((r) => ({ itemKey: r.item_key, type: r.item_type, unit: r.unit_code, text: byKey.get(r.item_key)?.text ?? null, meaning: byKey.get(r.item_key)?.meaning ?? null, strength: itemStrength(r, t0), dueMs: Number(r.due_ms) }));
  return { items, count: Number(cnt?.n || 0) };
}

/** GET revision/weak: the weakest items first (reviewed at least once or lapsed), for a "review mistakes" round. Same item shape as dueList plus gloss, example, lapses. */
export async function weakList(ctx, limit = 20) {
  const t0 = now();
  const lim = Math.min(100, Math.max(1, limit | 0));
  const rows = (await revisionRows(ctx.mobile, ctx.lang, t0)).filter((r) => Number(r.last_ms) > 0 || Number(r.lapses) > 0).slice(0, lim);
  const units = await unitsOfRelease(ctx.rel, ctx.lang, rows.map((r) => r.unit_code));
  const byKey = new Map(itemViews(rows.map((r) => r.item_key), indexUnits(units), ctx.explain).map((v) => [v.itemKey, v]));
  const items = rows.filter((r) => byKey.has(r.item_key)).map((r) => { const v = byKey.get(r.item_key); return { itemKey: r.item_key, type: r.item_type, unit: r.unit_code, text: v.text, meaning: v.meaning, example: v.example, gloss: v.gloss, strength: r.strength, lapses: Number(r.lapses) }; });
  return { items, count: items.length };
}

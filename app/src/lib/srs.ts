// FEAT-022 Part 2: spaced review with FSRS (Free Spaced Repetition Scheduler, version 5, the published default weights).
// One small card per thing to remember (a word card, a missed lesson item, a sentence Kai corrected):
//   s = stability in days (how long until the chance of remembering falls to 90%), d = difficulty 1..10,
//   reps / lapses = times reviewed / forgotten, last = time of the last review (ms), due = next review (ms),
//   state 0 new, 1 learning (just failed or brand new), 2 review.
// Grades: 1 again (wrong), 2 hard (right but unclear / slow), 3 good (right), 4 easy (right first time, at once).
// Pure functions with no imports: server/userdata.js checks the same fields, qa/v8-srs.mjs tests them.

export type Grade = 1 | 2 | 3 | 4;
export interface SrsCard { s: number; d: number; reps: number; lapses: number; last: number; due: number; state: 0 | 1 | 2; }

const W = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
const DECAY = -0.5;
const FACTOR = 19 / 81;                     // so that retrievability is 90% after exactly `s` days
export const DAY = 86400000;
const MIN = 60000;
/** Target chance of remembering at the next review. */
export const RETENTION = 0.9;
/** Never wait longer than this (days). */
export const MAX_DAYS = 365;
/** A mistake that reaches this stability (days) after a right answer is well learned: it leaves "Fix my mistakes". */
export const GRADUATE_DAYS = 21;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Chance (0..1) of remembering after `days`. */
export const retrievability = (days: number, s: number) => (s > 0 ? Math.pow(1 + FACTOR * Math.max(0, days) / s, DECAY) : 0);
/** Days until the chance falls to RETENTION. */
export const intervalDays = (s: number) => clamp(Math.round((s / FACTOR) * (Math.pow(RETENTION, 1 / DECAY) - 1)), 1, MAX_DAYS);

const initS = (g: Grade) => Math.max(0.1, W[g - 1]);
const initD = (g: Grade) => clamp(W[4] - Math.exp(W[5] * (g - 1)) + 1, 1, 10);
function nextD(d: number, g: Grade) {
  const delta = -W[6] * (g - 3);
  const d1 = d + delta * (10 - d) / 9;                      // linear damping (FSRS-5)
  return clamp(W[7] * initD(4) + (1 - W[7]) * d1, 1, 10);   // mean reversion toward an "easy" card
}
function recallS(d: number, s: number, r: number, g: Grade) {
  const hard = g === 2 ? W[15] : 1, easy = g === 4 ? W[16] : 1;
  return s * (Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy + 1);
}
const forgetS = (d: number, s: number, r: number) => Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)));
const sameDayS = (s: number, g: Grade) => s * Math.exp(W[17] * (g - 3 + W[18]));

/** A card that was never reviewed, due now. */
export const newCard = (now = Date.now()): SrsCard => ({ s: 0, d: 0, reps: 0, lapses: 0, last: 0, due: now, state: 0 });

/**
 * The card after one review with grade `g` at time `now`. Wrong (1) = due again in 10 minutes (1 minute for a brand-new
 * card), and a lapse is counted; otherwise due after the FSRS interval (at least 1 day). Never throws.
 */
export function review(card: SrsCard | null | undefined, g: Grade, now = Date.now()): SrsCard {
  const c = cleanCard(card) ?? newCard(now);
  const grade = ([1, 2, 3, 4].includes(g) ? g : 3) as Grade;
  let s: number, d: number;
  if (c.state === 0 || c.s <= 0) { s = initS(grade); d = initD(grade); }
  else {
    const days = Math.max(0, (now - c.last) / DAY);
    d = nextD(c.d || initD(3), grade);
    if (days < 0.5) s = sameDayS(c.s, grade);                // again within the same day: a small step only
    else { const r = retrievability(days, c.s); s = grade === 1 ? forgetS(c.d || initD(3), c.s, r) : recallS(c.d || initD(3), c.s, r, grade); }
  }
  s = clamp(s, 0.1, 36500);
  const wrong = grade === 1;
  const due = wrong ? now + (c.state === 0 ? MIN : 10 * MIN) : now + intervalDays(s) * DAY;
  return { s: round3(s), d: round3(d), reps: c.reps + 1, lapses: c.lapses + (wrong && c.state === 2 ? 1 : 0), last: now, due, state: wrong ? 1 : 2 };
}
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** A card read from storage or the cloud: every field checked; null when it is not a card. */
export function cleanCard(v: unknown): SrsCard | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (!num(o.s) || !num(o.due)) return null;
  return {
    s: clamp(o.s, 0, 36500), d: num(o.d) ? clamp(o.d, 0, 10) : 0, reps: num(o.reps) ? clamp(Math.floor(o.reps), 0, 100000) : 0,
    lapses: num(o.lapses) ? clamp(Math.floor(o.lapses), 0, 100000) : 0, last: num(o.last) ? Math.max(0, o.last) : 0,
    due: Math.max(0, o.due), state: o.state === 1 || o.state === 2 ? o.state : 0,
  };
}

/** The old fixed boxes (0/1/3/7/16/35 days): used for the migration and kept for older app versions that read `box`. */
export const BOX_DAYS = [0, 1, 3, 7, 16, 35];
/** The rough box (0..5) for a stability, so an older app still shows something sensible (new or just failed = 0, as before). */
export const boxOf = (s: number, state: number) => (state !== 2 ? 0 : s < 1 ? 0 : s < 2.5 ? 1 : s < 5 ? 2 : s < 11 ? 3 : s < 25 ? 4 : 5);

/**
 * An old box card (FEAT-021 and before: { box, due, added }) as an FSRS card. Box 0 never reviewed = new; otherwise
 * stability = the box's days (at least 0.4), difficulty middle (5), reviews = box, the due time kept as it was, the
 * last review guessed as due minus the box's days. Safe to run again on a card that already has FSRS fields (returned as is).
 */
export function fromBox(box: unknown, due: unknown, added: unknown, now = Date.now()): SrsCard {
  const b = num(box) ? clamp(Math.floor(box), 0, 5) : 0;
  const when = num(due) ? due : now;
  const at = num(added) ? added : now;
  if (b === 0 && when <= at + 1000) return { ...newCard(when), due: when };
  const s = Math.max(0.4, BOX_DAYS[b]);
  return { s, d: 5, reps: Math.max(1, b), lapses: 0, last: Math.max(at, when - BOX_DAYS[b] * DAY), due: when, state: b === 0 ? 1 : 2 };
}

/** "Next review in …" in whole days (0 = today). */
export const daysUntil = (due: number, now = Date.now()) => Math.max(0, Math.ceil((due - now) / DAY));
/** True when the card is due at `now`. */
export const isDue = (c: { due: number } | null | undefined, now = Date.now()) => !!c && c.due <= now;
/** True when a mistake can leave the list: answered right and stable for GRADUATE_DAYS. */
export const graduated = (c: SrsCard) => c.state === 2 && c.s >= GRADUATE_DAYS;

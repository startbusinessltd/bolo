// Reciprocal matching (contract 8.6). Pure and deterministic: the same inputs always give the same order. No database, no sockets, no mobile numbers.
// A candidate fits only when A.native = B.target and B.native = A.target. The caller removes blocked, under-age, suspended, disabled and paused
// people BEFORE scoring (matching.js never sees them). Score 0 to 100 is used for the order only; the person sees the order and the reason codes.
export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export const W = Object.freeze({ levelWithin1: 40, levelWithin2: 20, topicEach: 5, topicMax: 25, goal: 10, callPref: 10, availNow: 15, availWeek: 8 });

export const reciprocal = (a, b) => !!a.nativeLang && !!a.targetLang && a.nativeLang === b.targetLang && b.nativeLang === a.targetLang && a.nativeLang !== a.targetLang;
/** voice + video do not fit; "either" fits everything. Video is never switched on by this: it only says who would be happy to. */
export const prefOk = (x, y) => x === 'either' || y === 'either' || x === y;

const IST = 5.5 * 3600000;
/** { dow: 0 = Monday .. 6, min: minutes after midnight } in India time. */
export function istSlot(ms) {
  const d = new Date(ms + IST);
  return { dow: (d.getUTCDay() + 6) % 7, min: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
const covers = (slots, dow, min) => (slots || []).some((s) => s.dow === dow && s.startMin <= min && min < s.endMin);
/** Weekly slots both people share: [{ dow, startMin, endMin }] (empty when none). */
export function overlapSlots(a, b) {
  const out = [];
  for (const x of a || []) for (const y of b || []) {
    if (x.dow !== y.dow) continue;
    const s = Math.max(x.startMin, y.startMin); const e = Math.min(x.endMin, y.endMin);
    if (e > s) out.push({ dow: x.dow, startMin: s, endMin: e });
  }
  return out;
}

/**
 * score(me, cand, nowMs) -> { score, reasons: [code], topicsShared: [code], overlap: { now, slots } }
 * me / cand = { selfLevel, goal, callPref, topics: [code], availability: [{ dow, startMin, endMin }] } (the person's exchange profile).
 */
export function score(me, cand, nowMs = Date.now()) {
  const reasons = ['LANG_RECIPROCAL'];
  let s = 0;
  const i = LEVELS.indexOf(me.selfLevel); const j = LEVELS.indexOf(cand.selfLevel);
  if (i >= 0 && j >= 0) {
    const d = Math.abs(i - j);
    if (d <= 1) { s += W.levelWithin1; reasons.push('LEVEL_CLOSE'); } else if (d <= 2) { s += W.levelWithin2; reasons.push('LEVEL_NEAR'); }
  }
  const mine = new Set(me.topics || []);
  const topicsShared = (cand.topics || []).filter((t) => mine.has(t));
  if (topicsShared.length) { s += Math.min(W.topicMax, topicsShared.length * W.topicEach); reasons.push('TOPICS_SHARED'); }
  if (me.goal && me.goal === cand.goal) { s += W.goal; reasons.push('GOAL_MATCH'); }
  if (prefOk(me.callPref, cand.callPref)) { s += W.callPref; reasons.push('CALL_PREF_OK'); }
  const slots = overlapSlots(me.availability, cand.availability);
  const t = istSlot(nowMs);
  const nowFree = covers(me.availability, t.dow, t.min) && covers(cand.availability, t.dow, t.min);
  if (nowFree) { s += W.availNow; reasons.push('AVAILABLE_NOW'); } else if (slots.length) { s += W.availWeek; reasons.push('AVAILABLE_WEEKLY'); }
  return { score: Math.min(100, s), reasons, topicsShared, overlap: { now: nowFree, slots: slots.slice(0, 6) } };
}

/**
 * rank(me, list, nowMs, limit) -> the list ordered by score (best first), ties by uid, cut to `limit` (max 10).
 * Every list item = { uid, profile: {...exchange profile fields}, ...whatever the caller needs }. Only reciprocal ones are returned.
 */
export function rank(me, list, nowMs = Date.now(), limit = 10) {
  const out = [];
  for (const c of list) {
    if (!reciprocal(me, c.profile)) continue;
    out.push({ ...c, ...score(me, c.profile, nowMs) });
  }
  out.sort((x, y) => y.score - x.score || String(x.uid).localeCompare(String(y.uid)));
  return out.slice(0, Math.max(1, Math.min(10, limit | 0 || 10)));
}

// Caption text lives only here, in server memory (human-practice-call.md): never in a file, never in MySQL, never in a log. Lost on a restart (then no report is
// made, and the phone says so). A person's lines are removed when their report is made; everything older than 2 hours is dropped.
const KEEP_MS = 2 * 3600000;
const MAX_LINES = 400;
const calls = new Map();        // callId -> { at, users: Map(mobile -> { lines: [{ seq, text }], fixes: [{ wrong, right, note }], uses: n }), paused }

const entry = (callId) => { let c = calls.get(callId); if (!c) { c = { at: Date.now(), users: new Map(), paused: false }; calls.set(callId, c); } return c; };
const user = (callId, mobile) => { const c = entry(callId); let u = c.users.get(mobile); if (!u) { u = { lines: [], fixes: [], uses: 0 }; c.users.set(mobile, u); } return u; };

export function addLine(callId, mobile, seq, text) {
  const u = user(callId, mobile);
  u.uses++;
  if (u.lines.some((l) => l.seq === seq)) return false;           // the same clip uploaded twice is one line
  if (u.lines.length >= MAX_LINES) return false;
  u.lines.push({ seq, text: String(text).slice(0, 500) });
  return true;
}
export const usesOf = (callId, mobile) => calls.get(callId)?.users.get(mobile)?.uses || 0;
export const linesOf = (callId, mobile) => [...(calls.get(callId)?.users.get(mobile)?.lines || [])].sort((a, b) => a.seq - b.seq);
export const addFix = (callId, mobile, fix) => { const u = user(callId, mobile); if (u.fixes.length < 20) u.fixes.push(fix); };
export const fixesOf = (callId, mobile) => [...(calls.get(callId)?.users.get(mobile)?.fixes || [])];
/** captions were paused by a problem (budget, speech failure): the next good clip tells the phones it works again. */
export const setPaused = (callId, v) => { const c = calls.get(callId); const was = !!c?.paused; if (c) c.paused = !!v; else if (v) entry(callId).paused = true; return was; };
export function drop(callId, mobile) {
  const c = calls.get(callId); if (!c) return;
  c.users.delete(mobile);
  if (!c.users.size) calls.delete(callId);
}
export const forgetAll = () => calls.clear();
export const sizeNow = () => calls.size;
setInterval(() => { const t = Date.now(); for (const [id, c] of calls) if (t - c.at > KEEP_MS) calls.delete(id); }, 600000).unref();

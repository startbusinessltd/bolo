// A tiny event emitter for AI calls. A handler that throws never breaks a call (or another handler).
// Events carry NUMBERS AND NAMES ONLY: never a prompt, a learner's text, audio, an answer, a key or a phone number.
// See server/AI.md for the exact shape of each event.
const handlers = new Map();            // event name -> Set of functions

/** Subscribe. Returns a function that unsubscribes. Names: 'call' (one per finished call), 'attempt' (one per provider tried), 'breaker' (a circuit opened / closed). */
export function on(name, fn) {
  if (typeof fn !== 'function') return () => {};
  if (!handlers.has(name)) handlers.set(name, new Set());
  handlers.get(name).add(fn);
  return () => off(name, fn);
}
export function off(name, fn) { handlers.get(name)?.delete(fn); }
export function emit(name, payload) {
  const set = handlers.get(name);
  if (!set || !set.size) return;
  const frozen = Object.freeze({ ...payload });
  for (const fn of [...set]) {
    try { const r = fn(frozen); if (r && typeof r.then === 'function') r.then(undefined, () => {}); } catch { /* a bad handler must not break a call */ }
  }
}

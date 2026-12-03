// Circuit breaker, one per provider+model+kind. After N failures in a row the provider is skipped for a cooldown; when the cooldown is over
// ONE call is let through as a probe: if it works the circuit closes, if it fails the cooldown starts again.
// N = AI_BREAKER_FAILS (default 3, 0 = never open), cooldown = AI_BREAKER_COOLDOWN_MS (default 60000).
import { breakerSettings } from './config.js';
import { emit } from './events.js';

const circuits = new Map();           // id -> { fails, openUntil, probing, calls, failures, lastError, lastOkAt, lastErrorAt, lat: [] , name, model, kind }

function get(slot, kind) {
  let c = circuits.get(slot.id);
  if (!c) { c = { fails: 0, openUntil: 0, probing: false, calls: 0, failures: 0, lastError: null, lastOkAt: 0, lastErrorAt: 0, lat: [], provider: slot.name, model: slot.model, kind }; circuits.set(slot.id, c); }
  return c;
}

/** May this provider be tried now? (Marks a probe when the cooldown has just ended.) */
export function canTry(slot, kind, now = Date.now()) {
  const c = get(slot, kind);
  if (!c.openUntil) return true;
  if (now < c.openUntil) return false;
  if (c.probing) return false;                 // one probe at a time
  c.probing = true;
  return true;
}

/** result: 'ok' (it answered, even a bad request or prose counts as alive) | 'fail' (down, slow, 5xx, 429, bad key, nothing usable back). */
export function record(slot, kind, result, { latencyMs = 0, error = null } = {}, now = Date.now()) {
  const c = get(slot, kind); const { fails, cooldownMs } = breakerSettings();
  c.calls++; c.lat.push(latencyMs); if (c.lat.length > 50) c.lat.shift();
  if (result === 'ok') {
    const wasOpen = !!c.openUntil;
    c.fails = 0; c.openUntil = 0; c.probing = false; c.lastOkAt = now;
    if (wasOpen) emit('breaker', { provider: slot.name, model: slot.model, kind, state: 'closed', at: new Date(now).toISOString() });
    return;
  }
  c.failures++; c.lastError = error; c.lastErrorAt = now;
  c.fails++;
  if (fails > 0 && (c.probing || c.fails >= fails)) {
    const wasOpen = !!c.openUntil;
    c.openUntil = now + cooldownMs; c.probing = false;
    if (!wasOpen) emit('breaker', { provider: slot.name, model: slot.model, kind, state: 'open', cooldownMs, at: new Date(now).toISOString() });
  }
}
/** A skipped call changes nothing; a call that never got an answer for a reason of ours (not the provider's) releases a probe. */
export function release(slot, kind) { const c = circuits.get(slot.id); if (c) c.probing = false; }

const pct = (arr, p) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
/** Per provider: state, counts, last error CODE, latency p50/p95 of the last 50 calls. No keys, no text. */
export function snapshot(now = Date.now()) {
  return [...circuits.values()].map((c) => ({
    provider: c.provider, model: c.model, kind: c.kind,
    state: !c.openUntil ? 'closed' : now < c.openUntil ? 'open' : 'half-open',
    consecutiveFailures: c.fails, calls: c.calls, failures: c.failures, lastError: c.lastError,
    lastOkAt: c.lastOkAt ? new Date(c.lastOkAt).toISOString() : null, lastErrorAt: c.lastErrorAt ? new Date(c.lastErrorAt).toISOString() : null,
    reopensInMs: c.openUntil && now < c.openUntil ? c.openUntil - now : 0, p50Ms: pct(c.lat, 0.5), p95Ms: pct(c.lat, 0.95),
  }));
}
/** For tests: forget everything. */
export function reset() { circuits.clear(); }

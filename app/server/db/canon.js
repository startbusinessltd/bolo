// Small helpers shared by the adapters, the dual-mode compare and the verify tool.
import crypto from 'node:crypto';

/**
 * Half an emoji (a "lone surrogate", which a cut at a length limit can leave) becomes U+FFFD. The user_data table keeps
 * the exact JSON text, so this never changes stored data; it only keeps the compare and the checksums stable.
 */
export function wellFormed(v) {
  if (typeof v === 'string') return v.toWellFormed();
  if (Array.isArray(v)) return v.map(wellFormed);
  if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k.toWellFormed()] = wellFormed(x); return o; }
  return v;
}

/** JSON text with object keys sorted (MySQL stores JSON keys in its own order), after `wellFormed`. */
export function canonical(v) {
  const walk = (x) => {
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === 'object') { const o = {}; for (const k of Object.keys(x).sort()) o[k] = walk(x[k]); return o; }
    return x;
  };
  return JSON.stringify(walk(wellFormed(v)));
}

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** A short tag for a key in a log line: never the phone number itself. */
export const keyTag = (k) => sha256(`bolo-db-log:${k}`).slice(0, 10);

/** India day (Asia/Kolkata), YYYY-MM-DD: the same rule as usage.js. */
export const istDay = (t = Date.now()) => new Date(t + 5.5 * 3600000).toISOString().slice(0, 10);

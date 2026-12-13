// Speech receipt: POST /api/stt signs what the server's speech-to-text heard (account, text, time); a tutor turn that sends it back with the same
// text is "verified". It is never required: turns without it are accepted and counted as not verified. Nothing is stored here.
import crypto from 'node:crypto';
import { now } from '../clock.js';

const TTL_MS = 30 * 60000;
const fallback = crypto.randomBytes(32);                     // no AUTH_SECRET: receipts stop being valid at a restart (the turn is then "not verified")
const key = () => (process.env.AUTH_SECRET ? crypto.createHmac('sha256', process.env.AUTH_SECRET).update('bolo-stt-receipt-v1').digest() : fallback);
const mac = (mobile, text, ts) => crypto.createHmac('sha256', key()).update(JSON.stringify([String(mobile), String(text).trim(), ts])).digest('base64url');

export function signReceipt(mobile, text) { const ts = now(); return `${ts}.${mac(mobile, text, ts)}`; }
export function checkReceipt(mobile, text, receipt) {
  if (typeof receipt !== 'string' || receipt.length > 100) return false;
  const m = /^(\d{10,16})\.([A-Za-z0-9_-]{43})$/.exec(receipt);
  if (!m) return false;
  const ts = Number(m[1]); const age = now() - ts;
  if (age > TTL_MS || age < -60000) return false;
  return crypto.timingSafeEqual(Buffer.from(m[2]), Buffer.from(mac(mobile, text, ts)));
}

// The speech service failed for this account (POST /api/stt answered 502). A level checkpoint then does not count an unspoken answer as zero.
// In memory only: after a restart an unspoken answer counts as zero again, and the learner can retry the checkpoint.
const down = new Map();
export function noteSttDown(mobile) { if (down.size > 10000) down.clear(); down.set(String(mobile), now()); }
export const sttWasDown = (mobile) => { const t = down.get(String(mobile)); return t !== undefined && now() - t < 10 * 60000; };

// Daily AI allowance per account (cost protection). The per-minute limits in auth.js stop bursts; this stops a slow,
// steady drain. Counters reset at midnight Asia/Kolkata and live in usage.json (kept small: only today is stored).
// A signed-in account is counted by mobile number; an unsigned request (only possible when sign-in is off) by a
// hash of its IP, so no raw IP is written to disk.
import crypto from 'node:crypto';
import { jsonStore } from './store.js';

const num = (name, def) => { const v = Number(process.env[name]); return Number.isFinite(v) && v >= 0 ? Math.floor(v) : def; };
const LIMITS = { chat: num('DAILY_CHAT', 400), stt: num('DAILY_STT', 400), tts: num('DAILY_TTS', 1200), other: num('DAILY_OTHER', 150) };
const DAY = 86400000;
const IST = 5.5 * 3600000;

const db = jsonStore('usage.json', {});            // { day: 'YYYY-MM-DD', c: { key: { chat, stt, tts, other } } }
const istDay = (t = Date.now()) => new Date(t + IST).toISOString().slice(0, 10);
/** Seconds until the next midnight in India. */
export const secondsToReset = (t = Date.now()) => Math.max(1, Math.ceil((DAY - ((t + IST) % DAY)) / 1000));

function today() {
  const d = istDay();
  if (db.data.day !== d || typeof db.data.c !== 'object' || db.data.c === null) { db.data.day = d; db.data.c = {}; }      // old days are dropped here
  return db.data.c;
}
const keyOf = (req) => (req.user?.mobile ? req.user.mobile : `ip:${crypto.createHash('sha256').update(String(req.ip || 'x')).digest('hex').slice(0, 16)}`);

// the file is written at most every 2 s; a clean stop writes it too (flushAllSync), a crash loses at most the last 2 s
let timer = null;
const later = () => { if (!timer) { timer = setTimeout(() => { timer = null; db.save(); }, 2000); timer.unref(); } };

/** Express middleware: counts one use of `kind` ('chat' | 'stt' | 'tts' | 'other') or answers 429 DAILY_LIMIT. */
export function daily(kind) {
  return (req, res, next) => {
    const all = today();
    const k = keyOf(req);
    const row = (all[k] ||= { chat: 0, stt: 0, tts: 0, other: 0 });
    if ((row[kind] || 0) >= LIMITS[kind]) return res.status(429).json({ error: 'DAILY_LIMIT', retryIn: secondsToReset() });
    row[kind] = (row[kind] || 0) + 1;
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

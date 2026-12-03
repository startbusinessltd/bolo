// Production operations: alerts to the team (a Slack-compatible webhook), health internals, and the admin routes for them.
// Rules for everything in this file: it never throws into a request, never waits for the webhook on a user's request, never
// writes a secret or a phone number into an alert, and does nothing at all when OPS_WEBHOOK_URL is not set.
// See server/OPS.md for the plain-language guide.
import fs from 'node:fs';
import path from 'node:path';

const PROD = process.env.NODE_ENV === 'production';
const dataDir = () => process.env.DATA_DIR || path.resolve('data');       // same rule as store.js
/** A number from the environment (read when used, so a test can change it); anything unusable gives the default. */
const envNum = (name, def) => { const raw = (process.env[name] ?? '').trim(); const v = Number(raw); return raw !== '' && Number.isFinite(v) && v >= 0 ? v : def; };

let VERSION = 'unknown';
try { VERSION = String(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || 'unknown').slice(0, 24); } catch { /* keep unknown */ }

// ---------------------------------------------------------------- the channel
const validUrl = (u) => /^https?:\/\/\S+$/i.test(u);
/** Where alerts go: OPS_WEBHOOK_URL; MOD_WEBHOOK_URL only when OPS_WEBHOOK_URL is empty AND OPS_ALERT_FALLBACK=1. Otherwise null. */
function channel() {
  const own = (process.env.OPS_WEBHOOK_URL || '').trim();
  if (own) return validUrl(own) ? { url: own, fallback: false } : null;
  const mod = (process.env.MOD_WEBHOOK_URL || '').trim();
  if (process.env.OPS_ALERT_FALLBACK === '1' && validUrl(mod)) return { url: mod, fallback: true };
  return null;
}
export const opsConfigured = () => channel() !== null;

/** One plain line: no links (they may carry a key), no long digit runs (a phone number), no control characters or angle brackets. */
export const scrub = (s, n = 300) => String(s ?? '')
  .replace(/https?:\/\/\S+/gi, 'link').replace(/[\u0000-\u001f\u007f<>]/g, ' ')
  .replace(/\d[\d \-]{5,}\d/g, 'xxxx').replace(/\s+/g, ' ').trim().slice(0, n);
const label = () => scrub(process.env.OPS_HOST_LABEL || 'bolo', 40) || 'bolo';

// ---------------------------------------------------------------- sending
const CAP = 20;                                                            // hard cap: alerts per hour, all kinds together
const SHORT_GAP = { started: 120000, stopping: 120000 };                  // a restart loop should still be heard, but not every second
const last = new Map();                                                    // kind -> time of the last alert (any result)
let hour = [];                                                             // times of the alerts sent in the last hour (the cap counts these)
const recent = [];                                                         // newest first, at most 20: { at, kind, text, delivered }
const counts = { duplicate: 0, capped: 0, sent: 0, failed: 0 };

/**
 * Tell the team. Returns a promise that ALWAYS resolves ({ sent, delivered?, reason? }) and is fine to ignore.
 * Rules: one alert per kind per OPS_ALERT_COOLDOWN_MIN (default 30), at most 20 per hour in all (opts.bypassCap skips this,
 * used for the once-a-day budget alert), a 5 second timeout, and the URL is never logged.
 * opts.test: a test alert from the admin: no cooldown, not counted in the cap.
 */
export function opsAlert(kind, text, opts = {}) {
  try {
    const ch = channel();
    if (!ch) return Promise.resolve({ sent: false, reason: 'not_configured' });
    const k = String(kind).replace(/[^a-z0-9_]/gi, '').slice(0, 24) || 'misc';
    const now = Date.now();
    if (!opts.test) {
      const gap = SHORT_GAP[k] !== undefined ? Math.min(SHORT_GAP[k], envNum('OPS_ALERT_COOLDOWN_MIN', 30) * 60000) : envNum('OPS_ALERT_COOLDOWN_MIN', 30) * 60000;
      if (now - (last.get(k) || 0) < gap) { counts.duplicate++; return Promise.resolve({ sent: false, reason: 'duplicate' }); }
      hour = hour.filter((t) => now - t < 3600000);
      if (!opts.bypassCap && hour.length >= CAP) { counts.capped++; last.set(k, now); return Promise.resolve({ sent: false, reason: 'rate_cap' }); }
      last.set(k, now); hour.push(now);
    }
    const body = scrub(text);
    const entry = { at: new Date(now).toISOString(), kind: k, text: body.slice(0, 160), delivered: null };
    recent.unshift(entry); if (recent.length > 20) recent.pop();
    return fetch(ch.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: `${label()}: ${body}` }), signal: AbortSignal.timeout(5000) })
      .then((r) => { entry.delivered = r.ok; r.ok ? counts.sent++ : counts.failed++; if (!r.ok) console.error(`ops alert (${k}): webhook answered ${r.status}`); r.body?.cancel?.().catch(() => {}); return { sent: true, delivered: r.ok }; })
      .catch((e) => { entry.delivered = false; counts.failed++; console.error(`ops alert (${k}) failed: ${e?.name || 'error'}`); return { sent: true, delivered: false }; });
  } catch (e) { console.error('ops alert failed', e?.message); return Promise.resolve({ sent: false, reason: 'error' }); }
}

// ---------------------------------------------------------------- spike counters (a ring of small buckets; nothing about a request is kept)
/** A sliding count over `ms`, kept in `n` buckets. add() counts one event and returns the total in the window. */
export function makeWindow(ms, n = 12) {
  const w = ms / n; const val = new Array(n).fill(0); const id = new Array(n).fill(-1);
  const total = (now = Date.now()) => { const cur = Math.floor(now / w); let s = 0; for (let i = 0; i < n; i++) if (id[i] > cur - n && id[i] <= cur) s += val[i]; return s; };
  const add = (now = Date.now()) => { const cur = Math.floor(now / w); const i = cur % n; if (id[i] !== cur) { id[i] = cur; val[i] = 0; } val[i]++; return total(now); };
  return { add, total };
}
const err5 = makeWindow(60000, 12);
const aiBad = makeWindow(600000, 20);

/** Express middleware: counts HTTP 5xx answers. The admin routes and the speech routes (counted as AI trouble) are left out. */
export function countServerErrors(req, res, next) {
  res.on('finish', () => {
    try {
      if (res.statusCode < 500) return;
      const p = req.originalUrl || '';
      if (p.startsWith('/api/admin') || p.startsWith('/api/stt') || p.startsWith('/api/tts')) return;
      const n = err5.add(); const max = envNum('OPS_5XX_PER_MIN', 20);
      if (n > max) void opsAlert('error_spike', `Error spike: ${n} server errors (HTTP 5xx) in the last minute, more than ${max}. Check the API logs.`);
    } catch { /* never break a request */ }
  });
  next();
}
/** Call when an AI step failed or answered degraded (model, speech to text, text to speech). */
export function noteAiTrouble() {
  try {
    const n = aiBad.add(); const max = envNum('OPS_AI_FAIL_PER_10MIN', 15);
    if (n > max) void opsAlert('ai_trouble', `AI trouble: ${n} AI answers failed or came back degraded in the last 10 minutes, more than ${max}. The AI provider may be down or out of credit.`);
  } catch { /* ignore */ }
}

// ---------------------------------------------------------------- health internals
/** Free space of the data volume: { freeMB, ok } or null when this system cannot say. */
export async function diskInfo() {
  try {
    if (typeof fs.promises.statfs !== 'function') return null;
    const s = await fs.promises.statfs(dataDir());
    const freeMB = Math.floor((Number(s.bavail) * Number(s.bsize)) / 1048576);
    if (!Number.isFinite(freeMB)) return null;
    return { freeMB, ok: freeMB >= envNum('OPS_DISK_MIN_MB', 500) };
  } catch { return null; }
}
let backupSeen = { at: 0, v: null };
/** Time of the last backup as an ISO string, read from <DATA_DIR>/.last-backup (written by deploy/backup.sh); null = unknown. */
async function lastBackupAt() {
  if (Date.now() - backupSeen.at < 10000) return backupSeen.v;
  let v = null;
  try {
    const raw = (await fs.promises.readFile(path.join(dataDir(), '.last-backup'), 'utf8')).slice(0, 80).trim().split(/\s+/)[0];
    const t = Date.parse(raw);
    if (Number.isFinite(t) && t < Date.now() + 300000) v = new Date(t).toISOString();
  } catch { /* missing = unknown */ }
  backupSeen = { at: Date.now(), v };
  return v;
}
/** The safe, internal health fields: for /api/health with HEALTH_KEY and for the admin System page. Never a value of a secret. */
export async function healthExtra() {
  return {
    disk: await diskInfo(), lastBackupAt: await lastBackupAt(),
    turn: !!((process.env.TURN_URLS || '').trim() && (process.env.TURN_SECRET || '').trim()),
    uptimeSec: Math.round(process.uptime()), version: VERSION, nodeEnv: process.env.NODE_ENV || 'development',
  };
}

// ---------------------------------------------------------------- life cycle
let diskTimer = null;
async function checkDisk() {
  const d = await diskInfo();
  if (d && !d.ok) void opsAlert('disk', `Disk almost full: ${d.freeMB.toLocaleString('en-US')} MB free on the data volume (alert below ${envNum('OPS_DISK_MIN_MB', 500).toLocaleString('en-US')} MB). See OPS.md, "Disk full".`);
}
const oneLine = (e) => scrub(`${e?.name || 'Error'}: ${String(e?.message ?? e).split('\n')[0]}`, 140);
/** Call once the server listens: "started" alert, the disk check every 10 minutes, and a hook on the last-resort error handlers. */
export function startOps() {
  try {
    void opsAlert('started', `Server started. Version ${VERSION}, NODE_ENV=${process.env.NODE_ENV || 'development'}.`);
    setTimeout(() => void checkDisk(), 2000).unref();
    diskTimer = setInterval(() => void checkDisk(), 600000); diskTimer.unref();
    // extra listeners only: safe.js keepServing() still logs and keeps the server running
    process.on('uncaughtException', (e) => void opsAlert('uncaught', `Unexpected error that no code caught (the server kept running): ${oneLine(e)}`));
    process.on('unhandledRejection', (e) => void opsAlert('uncaught', `Unexpected failed promise that no code caught (the server kept running): ${oneLine(e)}`));
  } catch (e) { console.error('ops start failed', e?.message); }
}
/** On SIGTERM / SIGINT: the "stopping" alert. Resolves within 1.5 s whatever the webhook does. */
export function stopOps(signal) {
  try {
    clearInterval(diskTimer);
    return Promise.race([opsAlert('stopping', `Server is shutting down (${scrub(signal, 12)}). If this was not a planned deploy or restart, check it.`), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
  } catch { return Promise.resolve(); }
}

// ---------------------------------------------------------------- admin routes
let lastTest = { at: 0, delivered: false, pending: null };
/**
 * GET  /api/admin/ops       which alerts are on, the last 20 alerts (time, kind, short text), counts. Booleans and counts only.
 * POST /api/admin/ops/test  sends one test alert and answers whether the channel took it. At most one real send a minute (a repeat gets the last answer).
 * `gate` is the admin-key guard from admin.js (passed in so the two files do not import each other).
 */
export function mountOps(app, gate, { budgetOn = () => false } = {}) {
  app.get('/api/admin/ops', gate, (_req, res) => {
    const on = opsConfigured();
    res.json({
      configured: on, viaFallback: on && channel().fallback,
      alerts: { started: on, stopping: on, disk: on, errorSpike: on, aiTrouble: on, uncaught: on, budget: on && budgetOn() },
      limits: { cooldownMin: envNum('OPS_ALERT_COOLDOWN_MIN', 30), perHour: CAP, diskMinMB: envNum('OPS_DISK_MIN_MB', 500), errorsPerMin: envNum('OPS_5XX_PER_MIN', 20), aiFailsPer10Min: envNum('OPS_AI_FAIL_PER_10MIN', 15) },
      counts: { sent: counts.sent, failed: counts.failed, duplicate: counts.duplicate, capped: counts.capped, lastHour: hour.filter((t) => Date.now() - t < 3600000).length },
      recent: recent.map((r) => ({ at: r.at, kind: r.kind, text: r.text, delivered: r.delivered })),
    });
  });
  app.post('/api/admin/ops/test', gate, async (_req, res) => {
    if (!opsConfigured()) return res.json({ configured: false, delivered: false, repeated: false });
    if (lastTest.pending) { const r = await lastTest.pending; return res.json({ configured: true, delivered: r.delivered === true, repeated: true }); }
    if (Date.now() - lastTest.at < 60000) return res.json({ configured: true, delivered: lastTest.delivered, repeated: true });
    lastTest.at = Date.now();
    lastTest.pending = opsAlert('test', 'Test alert from the Bolo admin. If you can read this, the alert channel works.', { test: true });
    const r = await lastTest.pending;
    lastTest = { at: Date.now(), delivered: r.delivered === true, pending: null };
    res.json({ configured: true, delivered: lastTest.delivered, repeated: false });
  });
  // for the QA suite only, never in production: a route that answers 500 on purpose
  if (process.env.BOLO_TEST_OPS === '1' && !PROD) app.get('/api/__ops/fail', (_req, res) => res.status(500).json({ error: 'SERVER' }));
}

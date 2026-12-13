// DPDP Act (India): the grievance desk, and the public facts the in-app Privacy Notice shows (who we are, who handles complaints).
//
// Routes:
//   GET  /api/legal                       public: { org, grievance: { name, email, phone } | null, slaDays, targetDays, noticeVersion, noticeUpdated, processors[] }
//   POST /api/grievances                  signed in, { category, text 10-2000 } -> { ticket }   (5 open at most, 10 a day)
//   GET  /api/grievances                  signed in -> { tickets: [...] } newest first, with status, due date and the team's reply
//   GET  /api/admin/grievances            admin key, ?status=open|in_progress|resolved|rejected|overdue|active|all -> { rows, counts }
//   POST /api/admin/grievances/:id        admin key, { status: in_progress|resolved|rejected, reply } -> { ticket }
//
// Store grievances.json: { tickets: [{ id, m, category, text, status, createdAt, dueAt, updatedAt, reply, repliedAt, closedAt }],
//                          audit: [{ id, category, status, createdAt, dueAt, closedAt, erasedAt }] }
// Account deletion (erase.js) moves a person's tickets to `audit`: ticket id, category, dates and status only (no number, no text,
// no reply), kept AUDIT_DAYS (1 year) as the record that the complaint was handled, then dropped.
import crypto from 'node:crypto';
import { limit, requireAuth } from './auth.js';
import { adminGate, istDay, maskMobile, intIn } from './admin.js';
import { auditLog } from './modcore.js';
import { jsonStore } from './store.js';
import { slotsFor, TASKS } from './ai/config.js';
import { pronProvider } from './pron/index.js';
import { playReady } from './billing.js';
import { teensAllowed } from './age.js';
import { switchOf, visionProvider } from './learning/config.js';

/** Bump both when the wording of the in-app notice changes in a way people should know about (the app shows them). */
export const NOTICE_VERSION = '1.1';
export const NOTICE_UPDATED = '2026-12-12';

export const CATEGORIES = ['privacy', 'data_correction', 'data_erasure', 'consent', 'child', 'safety', 'billing', 'other'];
const STATUSES = ['open', 'in_progress', 'resolved', 'rejected'];
const OPEN = new Set(['open', 'in_progress']);
const TEXT_MIN = 10, TEXT_MAX = 2000, REPLY_MAX = 2000;
const OPEN_MAX = 5, DAY_MAX = 10;
const DAY = 86400000;
const AUDIT_DAYS = 365;
const TARGET_DAYS = 7;                                         // what we aim for; the legal limit is the SLA below

const env = (k) => String(process.env[k] ?? '').trim();
const slaDays = () => { const n = Number(env('GRIEVANCE_SLA_DAYS')); return Number.isInteger(n) && n >= 1 && n <= 90 ? n : 90; };
const clean = (s, max) => String(s).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);

const db = jsonStore('grievances.json', { tickets: [], audit: [] });
if (!Array.isArray(db.data.tickets)) db.data.tickets = [];
if (!Array.isArray(db.data.audit)) db.data.audit = [];

function pruneAudit() {
  const cut = Date.now() - AUDIT_DAYS * DAY;
  const before = db.data.audit.length;
  db.data.audit = db.data.audit.filter((a) => Date.parse(a.erasedAt) > cut);
  if (db.data.audit.length !== before) void db.save();
}
pruneAudit();
setInterval(pruneAudit, 6 * 3600000).unref();

// ---------------------------------------------------------------- public facts for the Privacy Notice
/** Outside services the server can send personal data to, as it is set up right now (ids the app knows how to name). */
function activeProcessors() {
  const ai = new Set();
  const photos = switchOf('vision') && visionProvider() === 'cloudflare';   // Cloudflare is named only when photos can actually be sent
  for (const t of TASKS) { if (t === 'vision' && !photos) continue; for (const s of slotsFor(t, 'chat')) ai.add(s.name); }
  for (const s of slotsFor('stt', 'stt')) ai.add(s.name);
  const out = [...ai].map((n) => String(n).slice(0, 40));
  const pron = pronProvider(); if (pron !== 'off') out.push(pron);
  if (env('FAST2SMS_API_KEY')) out.push('fast2sms');
  if (playReady()) out.push('play');
  return out;
}

export function legalInfo() {
  const name = env('GRIEVANCE_OFFICER_NAME').slice(0, 120), email = env('GRIEVANCE_EMAIL').slice(0, 160), phone = env('GRIEVANCE_PHONE').slice(0, 40);
  return {
    org: env('ORG_NAME').slice(0, 120) || 'BSoft Digital Private Limited',
    grievance: name && email ? { name, email, ...(phone ? { phone } : {}) } : null,
    slaDays: slaDays(),
    targetDays: Math.min(TARGET_DAYS, slaDays()),
    noticeVersion: NOTICE_VERSION,
    noticeUpdated: NOTICE_UPDATED,
    processors: activeProcessors(),
    teens: teensAllowed(),          // false when the app is adults-only (MIN_AGE=18): the notice then hides the parents' part
  };
}

// ---------------------------------------------------------------- tickets
const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';     // no 0/O, 1/I
function newId() {
  const day = istDay().replace(/-/g, '');
  for (;;) {
    const b = crypto.randomBytes(4);
    const id = `BOLO-${day}-${[...b].map((x) => ID_CHARS[x % ID_CHARS.length]).join('')}`;
    if (!db.data.tickets.some((t) => t.id === id) && !db.data.audit.some((a) => a.id === id)) return id;
  }
}
const overdue = (t, now = Date.now()) => OPEN.has(t.status) && now > Date.parse(t.dueAt);
/** What the learner sees of a ticket (no account field). */
const mine = (t) => ({ id: t.id, category: t.category, text: t.text, status: t.status, createdAt: t.createdAt, dueAt: t.dueAt, updatedAt: t.updatedAt, reply: t.reply || '', repliedAt: t.repliedAt || null, closedAt: t.closedAt || null, overdue: overdue(t) });
const ticketsOf = (mobile) => db.data.tickets.filter((t) => t.m === mobile);

export function exportGrievances(mobile) {
  const list = ticketsOf(mobile).map(mine).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return list.length ? list : null;
}

/** erase.js: the person's tickets become anonymous audit rows (id, category, dates, status). Safe to run twice. */
export async function eraseGrievances(mobile) {
  const now = new Date().toISOString();
  const gone = [];
  db.data.tickets = db.data.tickets.filter((t) => { if (t.m !== mobile) return true; gone.push(t); return false; });
  for (const t of gone) db.data.audit.push({ id: t.id, category: t.category, status: t.status, createdAt: t.createdAt, dueAt: t.dueAt, closedAt: t.closedAt || null, erasedAt: now });
  db.scrubBak((v) => { if (Array.isArray(v.tickets)) v.tickets = v.tickets.filter((t) => t?.m !== mobile); });
  await db.flush();
}

export function mountGrievance(app) {
  const auth = requireAuth(true);
  const noStore = (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); };

  app.get('/api/legal', limit('legal', 120), (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json(legalInfo());
  });

  app.post('/api/grievances', auth, limit('grievance', 20, 3600000), async (req, res) => {
    const { category, text } = req.body;
    if (typeof category !== 'string' || !CATEGORIES.includes(category)) return res.status(400).json({ error: 'BAD_CATEGORY' });
    if (typeof text !== 'string') return res.status(400).json({ error: 'BAD_TEXT' });
    const body = clean(text, TEXT_MAX + 1);
    if (body.length < TEXT_MIN) return res.status(400).json({ error: 'TOO_SHORT', min: TEXT_MIN });
    if (body.length > TEXT_MAX) return res.status(400).json({ error: 'TOO_LONG', max: TEXT_MAX });
    const now = Date.now();
    const own = ticketsOf(req.user.mobile);
    if (own.filter((t) => OPEN.has(t.status)).length >= OPEN_MAX) return res.status(429).json({ error: 'OPEN_LIMIT', max: OPEN_MAX });
    if (own.filter((t) => now - Date.parse(t.createdAt) < DAY).length >= DAY_MAX) return res.status(429).json({ error: 'DAY_LIMIT', max: DAY_MAX });
    const at = new Date(now).toISOString();
    const t = { id: newId(), m: req.user.mobile, category, text: body, status: 'open', createdAt: at, dueAt: new Date(now + slaDays() * DAY).toISOString(), updatedAt: at, reply: '', repliedAt: null, closedAt: null };
    db.data.tickets.push(t);
    try { await db.flush(); } catch {
      db.data.tickets = db.data.tickets.filter((x) => x !== t);
      return res.status(500).json({ error: 'SERVER' });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ticket: mine(t), targetDays: Math.min(TARGET_DAYS, slaDays()) });
  });

  app.get('/api/grievances', auth, limit('grievances', 60), noStore, (req, res) => {
    res.json({ tickets: exportGrievances(req.user.mobile) || [] });
  });

  // ---- admin
  app.get('/api/admin/grievances', adminGate, (req, res) => {
    const want = String(req.query.status || 'active');
    const now = Date.now();
    const pick = {
      all: () => true, active: (t) => OPEN.has(t.status), overdue: (t) => overdue(t, now),
      open: (t) => t.status === 'open', in_progress: (t) => t.status === 'in_progress', resolved: (t) => t.status === 'resolved', rejected: (t) => t.status === 'rejected',
    }[want];
    if (!pick) return res.status(400).json({ error: 'BAD_STATUS' });
    const n = intIn(req.query.limit, 200, 1, 500);
    const all = db.data.tickets;
    const counts = { open: 0, in_progress: 0, resolved: 0, rejected: 0, overdue: 0, pastTarget: 0, anonymised: db.data.audit.length };
    for (const t of all) {
      counts[t.status] = (counts[t.status] || 0) + 1;
      if (overdue(t, now)) counts.overdue++;
      if (OPEN.has(t.status) && now - Date.parse(t.createdAt) > TARGET_DAYS * DAY) counts.pastTarget++;
    }
    const rows = all.filter(pick)
      .sort((a, b) => (OPEN.has(a.status) && OPEN.has(b.status) ? a.dueAt.localeCompare(b.dueAt) : b.createdAt.localeCompare(a.createdAt)))
      .slice(0, n)
      .map((t) => ({ ...mine(t), account: maskMobile(t.m), pastTarget: OPEN.has(t.status) && now - Date.parse(t.createdAt) > TARGET_DAYS * DAY }));
    res.json({ rows, counts, slaDays: slaDays(), targetDays: TARGET_DAYS });
  });

  app.post('/api/admin/grievances/:id', adminGate, async (req, res) => {
    const t = db.data.tickets.find((x) => x.id === String(req.params.id || ''));
    if (!t) return res.status(404).json({ error: 'NOT_FOUND' });
    const { status, reply } = req.body;
    if (typeof status !== 'string' || !STATUSES.includes(status) || status === 'open') return res.status(400).json({ error: 'BAD_STATUS' });
    if (reply !== undefined && typeof reply !== 'string') return res.status(400).json({ error: 'BAD_REPLY' });
    const text = typeof reply === 'string' ? clean(reply, REPLY_MAX + 1) : '';
    if (text.length > REPLY_MAX) return res.status(400).json({ error: 'TOO_LONG', max: REPLY_MAX });
    if (status !== 'in_progress' && !text && !t.reply) return res.status(400).json({ error: 'REPLY_REQUIRED' });
    const before = { ...t };
    const now = new Date().toISOString();
    t.status = status; t.updatedAt = now;
    if (text) { t.reply = text; t.repliedAt = now; }
    t.closedAt = OPEN.has(status) ? null : now;
    try { await db.flush(); } catch {
      Object.assign(t, before);
      return res.status(500).json({ error: 'SERVER' });
    }
    await auditLog({ action: 'grievance', note: `${t.id} ${status}${text ? ' (reply sent)' : ''}, account ${maskMobile(t.m)}` }).catch((e) => console.error('grievance: audit log failed', e.message));
    res.json({ ticket: { ...mine(t), account: maskMobile(t.m) } });
  });
}

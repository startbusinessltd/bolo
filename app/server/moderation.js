// Moderation tools for the Bolo admins: the review queue of user reports, the actions (dismiss / pause / ban / lift) and the
// activity log. The page itself is adminui.js. Everything here goes through adminGate (ADMIN_KEY, header X-Admin-Key, wrong-key limit);
// with no ADMIN_KEY set every route refuses.
//   GET  /api/admin/moderation            redirects to the page, Reports tab
//   GET  /api/admin/mod/queue?status=open|review|paused|banned|attention|all&limit=&offset=&search=&uid=
//   POST /api/admin/mod/action            { uid, action, note?, reportIds?, requestId? }  (the same requestId again gets the same answer; nothing is done twice)
//   GET  /api/admin/mod/audit?limit=200   the newest admin actions (no numbers)
// Privacy: admins see the uid, the username and the number MASKED (98xxxx3210). A full number is never sent to the page,
// never written to the audit log (moderation-actions.jsonl) and never put in an alert.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { adminGate, intIn, maskMobile, parseLines, tailLines } from './admin.js';
import { limit } from './auth.js';
import { avatarOf, modApply, modFind, modFlush, modProfiles, modSuspended, modUncount } from './community.js';
import { alertMod, alertName, auditLog, modDb, reviewed } from './modcore.js';
import { DATA } from './store.js';

const REPORTS = path.join(DATA, 'reports.jsonl');
const AUDIT = path.join(DATA, 'moderation-actions.jsonl');
const LINES_MAX = 5000;
const TAIL_KB = 1024;                  // reports.jsonl: only the newest megabyte is read
const REPORTS_PER_CASE = 60;
const CACHE_MS = 10000;
const ACTIONS = ['dismiss', 'suspend_24h', 'suspend_7d', 'ban', 'lift'];

/** The newest (up to 5000) lines of reports.jsonl (the last megabyte at most) as objects with an `id`. A bad line is skipped; an old line without an id gets a stable one from its text. */
async function readReports() {
  const out = [];
  for (const l of (await tailLines(REPORTS, TAIL_KB)).slice(-LINES_MAX)) {
    let r;
    try { r = JSON.parse(l); } catch { continue; }
    if (!r || typeof r !== 'object' || !r.reported || typeof r.reported !== 'object') continue;
    out.push({ ...r, id: typeof r.id === 'string' && r.id ? r.id : crypto.createHash('sha1').update(l).digest('hex').slice(0, 12) });
  }
  return out;
}

const iso = (t) => new Date(t).toISOString();

/** One case. `lines` = the report lines about this person. */
function caseOf(uid, mobile, p, lines, now) {
  const mine = [...lines].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const reasons = {};
  for (const r of mine) reasons[r.reason] = (reasons[r.reason] || 0) + 1;
  const status = (r) => reviewed[r.id]?.status || 'open';
  return {
    uid, username: p.username || '', mobileMasked: maskMobile(mobile), avatar: avatarOf(p),
    strikes: p.strikes || 0, needsReview: p.needsReview === true, suspendedUntil: modSuspended(p, now) ? p.suspendedUntil : 0, banned: p.banned === true,
    openReports: mine.filter((r) => status(r) === 'open').length, totalReports: mine.length, reasons,
    firstAt: mine.length ? mine[mine.length - 1].at : null, lastAt: mine.length ? mine[0].at : null,
    reports: mine.slice(0, REPORTS_PER_CASE).map((r) => ({ id: r.id, at: r.at, reason: r.reason, callSeconds: r.callSeconds || 0, reporterUsername: typeof r.reporter?.username === 'string' ? r.reporter.username : '', counted: r.counted === true, status: status(r) })),
  };
}

// The list of cases is built at most once every 10 s, and again at once when reports.jsonl changed or an admin acted.
let built = null; let version = 0;
async function allCases() {
  let sig = 'none';
  try { const st = await fs.promises.stat(REPORTS); sig = `${st.size}:${st.mtimeMs}`; } catch { /* no file yet */ }
  sig += `:${version}`;
  if (built && built.sig === sig && Date.now() - built.at < CACHE_MS) return built;
  const now = Date.now();
  const group = new Map();
  for (const r of await readReports()) {
    if (typeof r.reported.uid !== 'string') continue;
    if (!group.has(r.reported.uid)) group.set(r.reported.uid, []);
    group.get(r.reported.uid).push(r);
  }
  const all = [];
  for (const [mobile, p] of modProfiles()) if (group.has(p.uid)) all.push(caseOf(p.uid, mobile, p, group.get(p.uid), now));
  const urgent = (c) => (c.needsReview || c.reasons.underage ? 1 : 0);
  all.sort((a, b) => urgent(b) - urgent(a) || String(b.lastAt).localeCompare(String(a.lastAt)));
  const counts = {
    open: all.filter(FILTERS.open).length, needsReview: all.filter(FILTERS.review).length, suspended: all.filter(FILTERS.paused).length,
    banned: all.filter(FILTERS.banned).length, attention: all.filter(FILTERS.attention).length, all: all.length,
  };
  built = { sig, at: Date.now(), all, counts };
  return built;
}
const FILTERS = {
  open: (c) => c.openReports > 0, review: (c) => c.needsReview, paused: (c) => c.suspendedUntil > 0, banned: (c) => c.banned, all: () => true,
  attention: (c) => c.needsReview || (c.reasons.underage > 0 && c.openReports > 0),
};

// An action that was already done once (same person, action and requestId) is answered again from memory, not done again.
const done = new Map();
const DONE_MS = 10 * 60 * 1000;

export function mountModeration(app) {
  const slow = limit('modadmin', 240);                                  // a wrong key cannot be guessed at speed

  app.get('/api/admin/moderation', (_req, res) => res.redirect(302, '/api/admin#/reports'));

  // paged: limit 1-200 (default 50), offset, search (part of a username), uid (one exact case). `counts` and `total` are for everybody.
  app.get('/api/admin/mod/queue', adminGate, slow, async (req, res) => {
    const status = req.query.status === undefined ? 'open' : req.query.status;
    if (typeof status !== 'string' || !Object.hasOwn(FILTERS, status)) return res.status(400).json({ error: 'BAD_REQUEST' });
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase().slice(0, 40) : '';
    const uid = typeof req.query.uid === 'string' ? req.query.uid.slice(0, 64) : '';
    const lim = intIn(req.query.limit, 50, 1, 200);
    const off = intIn(req.query.offset, 0, 0, 1e7);
    const b = await allCases();
    let list = b.all.filter(FILTERS[status]);
    if (search) list = list.filter((c) => c.username.toLowerCase().includes(search));
    if (uid) list = b.all.filter((c) => c.uid === uid);
    res.json({ cases: list.slice(off, off + lim), counts: b.counts, total: list.length, offset: off, limit: lim });
  });

  app.post('/api/admin/mod/action', adminGate, slow, async (req, res) => {
    const b = req.body;
    const bad = () => res.status(400).json({ error: 'BAD_REQUEST' });
    if (typeof b.uid !== 'string' || !b.uid || b.uid.length > 64 || !ACTIONS.includes(b.action)) return bad();
    if (b.note !== undefined && (typeof b.note !== 'string' || b.note.length > 300)) return bad();
    if (b.reportIds !== undefined && (!Array.isArray(b.reportIds) || b.reportIds.length > 500 || b.reportIds.some((x) => typeof x !== 'string' || !x || x.length > 64))) return bad();
    if (b.requestId !== undefined && (typeof b.requestId !== 'string' || !b.requestId || b.requestId.length > 64)) return bad();
    const dkey = b.requestId ? `${b.uid}:${b.action}:${b.requestId}` : '';
    const again = dkey && done.get(dkey);
    if (again && Date.now() - again.at < DONE_MS) return res.json(again.body);
    const who = modFind(b.uid);
    if (!who) return res.status(404).json({ error: 'NO_USER' });
    const { mobile, p } = who;
    const now = Date.now();
    const note = typeof b.note === 'string' ? b.note.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '';
    const lines = (await readReports()).filter((r) => r.reported.uid === p.uid);
    // the reports this action is about: the ones listed (that belong to this person), or all of their open ones
    const wanted = b.reportIds ? new Set(b.reportIds) : null;
    const picked = lines.filter((r) => (wanted ? wanted.has(r.id) : !reviewed[r.id]));
    const mark = (st) => { for (const r of picked) reviewed[r.id] = { status: st, by: 'admin', at: iso(now), note }; };

    if (b.action === 'dismiss') {
      mark('dismissed');
      modUncount(p, picked.map((r) => ({ by: r.reporter?.uid, at: Date.parse(r.at) })));
      modApply(mobile, p, 'clear_review', now);
    } else if (b.action === 'lift') {
      modApply(mobile, p, 'lift', now);
    } else {
      mark('actioned');
      modApply(mobile, p, b.action, now);
      if (b.action === 'ban') alertMod(p.uid, `Admin ban: ${alertName(p.username)} was banned after ${lines.length} report(s).`);
    }
    version++;
    await Promise.all([modFlush(), modDb.flush(), auditLog({ action: b.action, uid: p.uid, username: p.username, note, reportIds: picked.map((r) => r.id) }).catch((e) => console.error('moderation log failed', e.message))]);
    const body = { ok: true, case: caseOf(p.uid, mobile, p, lines, now) };
    if (dkey) {
      done.set(dkey, { at: Date.now(), body });
      if (done.size > 500) done.delete(done.keys().next().value);
    }
    res.json(body);
  });

  // The newest admin actions, newest first. Only the end of the file is read; a bad line is skipped; a number typed into a note is hidden.
  app.get('/api/admin/mod/audit', adminGate, slow, async (req, res) => {
    const n = intIn(req.query.limit, 200, 1, 200);
    const hide = (s) => String(s || '').replace(/\+?\d[\d\s-]{7,}\d/g, '[number]').slice(0, 300);
    const rows = parseLines(await tailLines(AUDIT, 256)).reverse().slice(0, n).map((r) => ({
      at: String(r.at || ''), action: String(r.action || ''), uid: String(r.uid || '').slice(0, 64), username: String(r.username || '').slice(0, 40),
      note: hide(r.note), reports: Array.isArray(r.reportIds) ? r.reportIds.length : 0,
    }));
    res.json({ rows });
  });
}

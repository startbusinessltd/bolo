// Account deletion and data export (Google Play data-deletion rule, India's DPDP Act), and the crash-report intake.
import crypto from 'node:crypto';
import { pageLang } from './applang.js';
import fs from 'node:fs';
import path from 'node:path';
import { allUsers, exportUser, flushUsers, hasUser, limit, removeUser, requireAuth } from './auth.js';
import { exportAge, exportConsent } from './age.js';
import { exportConsents } from './consentlog.js';
import { exportCommunity } from './community.js';
import { eraseAccount } from './erase.js';
import { exportProgress } from './progress.js';
import { DATA } from './store.js';
import { exportUserData } from './userdata.js';
import { exportCerts } from './growth/cert.js';
import { exportFriends } from './growth/friends.js';
import { exportMemory } from './memory.js';
import { usageOf } from './usage.js';
import { exportBilling } from './billing.js';
import { track } from './events.js';
import { exportGrievances } from './grievance.js';

const EXPORTERS = [];
/**
 * Adaptive Learning (and later areas) add a part of the data export here: fn(mobile) returns the JSON to put under `name`
 * (null or undefined = nothing to add). An exporter that throws makes the export answer 503 DB_DOWN rather than hand over a
 * file with a part silently missing.
 */
export function registerExporter(name, fn) {
  if (typeof name !== 'string' || !name || typeof fn !== 'function') throw new Error('registerExporter needs a name and a function');
  const at = EXPORTERS.findIndex(([n]) => n === name);
  if (at >= 0) EXPORTERS[at] = [name, fn]; else EXPORTERS.push([name, fn]);
}

/**
 * Permanently removes the account and everything stored for it. Used by POST /api/account/delete and by the under-13 path of the
 * age gate (server/ageroutes.js). Never throws. Returns { ok: true } | { ok: false, error: 'SIGN_IN' (no such account, or a parallel
 * deletion got there first) | 'SERVER' (a file was not written; the account is back exactly as it was, so the caller can simply retry) }.
 *
 * Safe to retry: while the erasers run, the account is only locked (its record is out of the users list in memory, so every token is
 * refused and nothing can write new data for it, but users.json is not touched). If any store fails, the record is put back exactly as
 * it was. Only when every store is written does the account go for good, and users.json is written last, so a crash at any point leaves
 * the account on disk and the deletion can be repeated after the restart.
 */
export async function deleteAccount(mobile) {
  if (!hasUser(mobile)) return { ok: false, error: 'SIGN_IN' };
  const users = allUsers();
  const record = users[mobile];
  const unlock = () => { if (!hasUser(mobile)) users[mobile] = record; };
  delete users[mobile];                                                            // locked: from here every token of the account is refused
  // every store (erase.js) changes memory immediately (no await before it), then writes its file
  const done = await eraseAccount(mobile);
  if (!done.ok) {
    unlock();
    console.error('account delete: a file was not written, account kept so the app can retry:', done.results.filter((r) => !r.ok).map((r) => `${r.store}: ${r.error}`).join('; '));
    return { ok: false, error: 'SERVER' };
  }
  removeUser(mobile);                                                              // also out of users.json.bak
  try { await flushUsers(); } catch (e) {
    unlock();
    console.error('account delete: users.json was not written, account kept so the app can retry:', e.message);
    return { ok: false, error: 'SERVER' };
  }
  track('account_deleted');                                                        // anonymous: no account id, so it is not erased with the rest
  console.log('account deleted');                                                  // never the number
  return { ok: true };
}

/** One-time export links: code -> { mobile, until } (memory only; a restart simply expires them). */
const exportLinks = new Map();

export function mountAccount(app) {
  const auth = requireAuth(true);

  // A second call has a dead token and gets the usual 401. A failed deletion answers 500 and the app, still signed in, calls again.
  app.post('/api/account/delete', auth, limit('accdelete', 5, 3600000), async (req, res) => {
    const r = await deleteAccount(req.user.mobile);
    if (r.ok) return res.json({ ok: true });
    return r.error === 'SIGN_IN' ? res.status(401).json({ error: 'SIGN_IN' }) : res.status(500).json({ error: 'SERVER' });
  });

  // A file with everything the server keeps about this account. Nobody else's data, no secrets.
  app.get('/api/account/export', auth, limit('accexport', 5, 3600000), (req, res) => sendExport(req.user.mobile, res));
  // The phone app cannot save a file from its own WebView: it asks for a one-time link (5 minutes, used once) and opens it
  // in the phone's browser, which downloads the same file. The link holds a random code only, never the sign-in token.
  app.post('/api/account/export-link', auth, limit('accexport', 5, 3600000), (req, res) => {
    const now = Date.now();
    for (const [k, v] of exportLinks) if (v.until < now) exportLinks.delete(k);
    const code = crypto.randomBytes(18).toString('base64url');
    exportLinks.set(code, { mobile: req.user.mobile, until: now + 5 * 60000 });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ path: `/api/account/export/file/${code}` });
  });
  app.get('/api/account/export/file/:code', limit('accexportfile', 20, 3600000), (req, res) => {
    const hit = exportLinks.get(String(req.params.code || ''));
    exportLinks.delete(String(req.params.code || ''));
    if (!hit || hit.until < Date.now()) {
      res.setHeader('Vary', 'Accept-Language');
      return res.status(410).send(pageLang(req) === 'hi' ? 'यह डाउनलोड लिंक अब काम नहीं करता। Bolo खोलिए और "मेरा डेटा डाउनलोड करें" फिर से दबाइए।' : 'This download link has expired. Open Bolo and tap "Download my data" again.');
    }
    return sendExport(hit.mobile, res);
  });

  async function sendExport(mobile, res) {
    const community = exportCommunity(mobile);
    const out = {
      exportedAt: new Date().toISOString(),
      account: exportUser(mobile),
      profile: community?.profile ?? null,
      leaderboard: community ? { appearsOnLeaderboard: community.profile.privacy?.onLeaderboard === true } : null,
      moderation: community?.moderation ?? null,
      blocked: community?.blocked ?? [],
      calls: community?.calls ?? [],
      progress: exportProgress(mobile),
      // await: in DB_MODE=mysql this is a promise; Express 4 does not catch async errors, so answer 503 ourselves.
      savedData: await Promise.resolve(exportUserData(mobile)).catch(() => undefined),
      aiUsageToday: usageOf(mobile),
      // FEAT-022 Part 4: what Kai remembers (null when nothing)
      tutorMemory: await exportMemory(mobile).catch(() => undefined),
      // DPDP: every consent answer (purpose, yes/no, notice version, when), oldest first (server/consentlog.js)
      consents: exportConsents(mobile),
    };
    // FEAT-007: the age answer and a parent's consent, only when there is one (the parent's number is never kept, only its fingerprint)
    const age = exportAge(mobile); const parentConsent = exportConsent(mobile);
    if (age) out.age = age;
    if (parentConsent) out.parentConsent = parentConsent;
    // Phase 4 growth: level certificates (FEAT-030) and friends (FEAT-032), only when there are some
    const certs = exportCerts(mobile); const friends = exportFriends(mobile);
    if (certs) out.certificates = certs;
    const plan = exportBilling(mobile);                                            // the plan entry, never the Play purchase token
    if (plan) out.plan = plan;
    if (friends) out.friends = friends;
    const grievances = exportGrievances(mobile);                                    // DPDP grievance tickets, only when there are some
    if (grievances) out.grievances = grievances;
    for (const [name, fn] of EXPORTERS) {
      try { const v = await fn(mobile); if (v !== null && v !== undefined) out[name] = v; } catch (e) { console.error(`export: ${name} could not be read`, e?.code || e?.message); return res.status(503).json({ error: 'DB_DOWN' }); }
    }
    if (out.savedData === undefined || out.tutorMemory === undefined) return res.status(503).json({ error: 'DB_DOWN' });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="bolo-data.json"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(JSON.stringify(out, null, 2));
  }

  // ---- crash reports from the app (no sign-in: the app may crash before it has one) ----
  const LOG = path.join(DATA, 'client-errors.jsonl');
  const LOG_MAX = 2 * 1024 * 1024;
  let busy = Promise.resolve();
  const append = (line) => { const run = busy.then(async () => {
    try { if ((await fs.promises.stat(LOG)).size >= LOG_MAX) await fs.promises.rename(LOG, `${LOG}.1`); } catch { /* no file yet */ }
    await fs.promises.appendFile(LOG, line, { mode: 0o600 });
  }); busy = run.catch(() => {}); return run; };
  // a string, cut to `max`, control characters out (a log line stays one line); anything that is not a string is refused
  const field = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').slice(0, max) : null);
  app.post('/api/log', limit('clientlog', 20, 3600000), async (req, res) => {
    const b = req.body;
    const row = { kind: field(b.kind, 200), message: field(b.message, 300), stack: b.stack === undefined ? '' : field(b.stack, 2000), path: b.path === undefined ? '' : field(b.path, 200), app: b.app === undefined ? '' : field(b.app, 200), ua: b.ua === undefined ? '' : field(b.ua, 200) };
    if (Object.values(row).some((v) => v === null) || !row.kind || !row.message) return res.status(400).json({ error: 'BAD_REQUEST' });
    try { await append(`${JSON.stringify({ at: new Date().toISOString(), ...row })}\n`); } catch (e) { console.error('client log append failed', e.message); }
    res.json({ ok: true });
  });
}

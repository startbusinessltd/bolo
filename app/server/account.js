// Account deletion and data export (Google Play data-deletion rule, India's DPDP Act), and the crash-report intake.
import fs from 'node:fs';
import path from 'node:path';
import { exportUser, flushUsers, hasUser, limit, removeUser, requireAuth } from './auth.js';
import { eraseCommunity, exportCommunity } from './community.js';
import { eraseProgress, exportProgress } from './progress.js';
import { DATA } from './store.js';
import { eraseUserData, exportUserData } from './userdata.js';
import { eraseUsage, usageOf } from './usage.js';
import { eraseEvents, track } from './events.js';

export function mountAccount(app) {
  const auth = requireAuth(true);

  // Permanently removes the account and everything stored for it. A second call has a dead token and gets the usual 401.
  app.post('/api/account/delete', auth, limit('accdelete', 5, 3600000), async (req, res) => {
    const mobile = req.user.mobile;
    if (!hasUser(mobile)) return res.status(401).json({ error: 'SIGN_IN' });         // a parallel call got here first
    removeUser(mobile);                                                              // from this line every token of the account is dead
    // all of these change memory immediately (no await before it), then write their file; the users file goes last so a
    // crash in between leaves the account in place and the call can simply be repeated
    const jobs = [eraseCommunity(mobile), eraseProgress(mobile), eraseUsage(mobile), eraseUserData(mobile), eraseEvents(mobile)];
    track('account_deleted');                                                        // anonymous: no account id, so it is not erased with the rest
    const done = await Promise.allSettled(jobs);
    const failed = done.find((d) => d.status === 'rejected');
    if (failed) { console.error('account delete: a file was not written:', failed.reason?.message); return res.status(500).json({ error: 'SERVER' }); }
    await flushUsers();
    console.log('account deleted');                                                  // never the number
    res.json({ ok: true });
  });

  // A file with everything the server keeps about this account. Nobody else's data, no secrets.
  app.get('/api/account/export', auth, limit('accexport', 5, 3600000), (req, res) => {
    const mobile = req.user.mobile;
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
      savedData: exportUserData(mobile),
      aiUsageToday: usageOf(mobile),
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="bolo-data.json"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(JSON.stringify(out, null, 2));
  });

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

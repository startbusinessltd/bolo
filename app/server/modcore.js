// Shared pieces of the moderation tools, kept apart from community.js and moderation.js so neither has to import the other
// at load time: the moderation.json store, the admin audit log, the ban-evasion fingerprint and the webhook alert.
import fs from 'node:fs';
import path from 'node:path';
import { fingerprint } from './auth.js';
import { DATA, jsonStore } from './store.js';

// moderation.json: { reviewed: { [reportId]: { status:'actioned'|'dismissed', by:'admin', at, note } },
//                    safetyFlags: { [fingerprint of a deleted account's number]: { banned, strikes, at } } }
export const modDb = jsonStore('moderation.json', {});
if (!modDb.data.reviewed || typeof modDb.data.reviewed !== 'object') modDb.data.reviewed = {};
if (!modDb.data.safetyFlags || typeof modDb.data.safetyFlags !== 'object') modDb.data.safetyFlags = {};
export const reviewed = modDb.data.reviewed;
export const safetyFlags = modDb.data.safetyFlags;

/** The key of a ban-evasion record: a keyed one-way hash of the mobile number. The number itself is never stored. */
export const safetyKey = (mobile) => fingerprint(`safety:${mobile}`);

// ---------------------------------------------------------------- audit log (moderation-actions.jsonl, 2 MB then rotated to .1)
const LOG = path.join(DATA, 'moderation-actions.jsonl');
const LOG_MAX = 2 * 1024 * 1024;
let busy = Promise.resolve();
/** One line per admin action: time, action, uid, username at that time, note, report ids. Never a mobile number. */
export function auditLog(row) {
  const line = `${JSON.stringify({ at: new Date().toISOString(), ...row })}\n`;
  const run = busy.then(async () => {
    try { if ((await fs.promises.stat(LOG)).size >= LOG_MAX) await fs.promises.rename(LOG, `${LOG}.1`); } catch { /* no file yet */ }
    await fs.promises.appendFile(LOG, line, { mode: 0o600 });
  });
  busy = run.catch(() => {});
  return run;
}

// ---------------------------------------------------------------- alerts (Slack-compatible incoming webhook)
const ALERT_GAP_MS = 3600000;            // at most one alert per person per hour
const sentAt = new Map();                // uid -> time of the last alert
const oneLine = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * Tell the team about a person who needs a human. Fire and forget: it returns at once, never throws, never waits for the
 * webhook, and does nothing when MOD_WEBHOOK_URL is not set. `text` must not contain a mobile number.
 */
export function alertMod(uid, text) {
  try {
    const url = (process.env.MOD_WEBHOOK_URL || '').trim();
    if (!url || !/^https?:\/\//i.test(url)) return;
    const now = Date.now();
    if (now - (sentAt.get(uid) || 0) < ALERT_GAP_MS) return;
    sentAt.set(uid, now);
    if (sentAt.size > 2000) for (const [k, t] of sentAt) if (now - t >= ALERT_GAP_MS) sentAt.delete(k);
    const base = (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
    const msg = `${oneLine(text, 400)}${base ? ` Review: ${base}/api/admin#/reports` : ''}`;
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: msg }), signal: AbortSignal.timeout(5000) })
      .then((r) => { if (!r.ok) console.error(`moderation alert: webhook answered ${r.status}`); })
      .catch((e) => console.error(`moderation alert failed: ${e.name}`));
  } catch (e) { console.error('moderation alert failed', e?.message); }
}
export const alertName = (s) => oneLine(s, 24);

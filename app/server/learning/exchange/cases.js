// Exchange moderation cases and appeals (contract 3.5, 8.6). A report about an exchange call opens one case (unique per report). The ADMIN screens and
// routes are M11's: they call applyAction() / the repo list functions. Suspend and ban go through modApply() of community.js, so the existing
// moderation state (strikes, suspendedUntil, banned) stays the one source; the case only records what was decided and why.
// Evidence is policy-allowed facts only: reason, call length, call day, the reporter's short note, a count. Never audio, never caption text, never a mobile.
import { modApply, modFind, modFlush } from '../../community.js';
import { auditLog, modDb, reviewed } from '../../modcore.js';
import { now } from '../clock.js';
import * as repo from './repo.js';
import * as signals from '../signals.js';

export const ACTIONS = ['note', 'warning', 'suspend_24h', 'suspend_7d', 'ban', 'dismiss', 'uphold_appeal', 'reject_appeal'];
const SEVERITY = { underage: 3, harassment: 2, inappropriate: 2, personal_info: 2, spam: 1, other: 1 };
const PURGE_AFTER_MS = 90 * 86400000;                       // a case about a person who deleted the account is kept this long for safety, then purged

const oneLine = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/** The hook of community.js `onReport` for a report about an exchange call. Opens a case once per report. Returns the case id (0 = none or already there). */
export async function openFromReport(info, track = () => {}) {
  if (!info?.exchange || typeof info.reportId !== 'string') return 0;
  const evidence = { reason: info.reason, callSeconds: Math.max(0, info.callSeconds | 0), callDate: info.callAt ? new Date(info.callAt).toISOString().slice(0, 10) : null, counted: info.counted === true };
  const note = oneLine(info.note, 300);
  if (note) evidence.note = note;
  const id = await repo.insertCase({ reportId: info.reportId, callId: info.callId, reportedUid: info.reported.uid, reporterUid: info.reporter.uid, reason: info.reason, severity: SEVERITY[info.reason] || 1, evidence });
  track('exchange_report_filed', {}, { mobile: info.reporter.mobile });
  signals.record(info.reporter.mobile, 'exchange', 'exchange_report_filed').catch(() => {});
  return id;
}

/**
 * One admin decision on a case. -> { ok: true, case } | { ok: false, error: 'NO_CASE' | 'BAD_ACTION' | 'NO_USER' | 'NOT_APPEALED' }.
 * suspend_24h, suspend_7d, ban: modApply on the reported person (strike, pause or ban; a running call ends); uphold_appeal: modApply 'lift'.
 * The review record that the existing report screen reads (reviewed[reportId]) is updated too, and the action is written to the audit log (no mobile).
 */
export async function applyAction({ caseId, action, note = '', actor = 'admin' }) {
  if (!ACTIONS.includes(action)) return { ok: false, error: 'BAD_ACTION' };
  const c = await repo.getCase(caseId);
  if (!c) return { ok: false, error: 'NO_CASE' };
  const text = oneLine(note, 300);
  if ((action === 'uphold_appeal' || action === 'reject_appeal') && c.status !== 'appealed') return { ok: false, error: 'NOT_APPEALED' };
  const who = modFind(c.reportedUid);
  if (['suspend_24h', 'suspend_7d', 'ban', 'uphold_appeal'].includes(action) && !who) return { ok: false, error: 'NO_USER' };
  const t = now();
  if (action === 'note') {
    await repo.updateCase(c.id, { status: c.status === 'open' ? 'in_review' : c.status }, { kind: 'note', actor, detail: { text } });
  } else if (action === 'warning') {
    await repo.updateCase(c.id, { status: 'actioned', action: 'warning', closed: true }, { kind: 'warning', actor, detail: { text } });
  } else if (action === 'suspend_24h' || action === 'suspend_7d' || action === 'ban') {
    modApply(who.mobile, who.p, action, t);
    await repo.updateCase(c.id, { status: 'actioned', action, closed: true }, { kind: 'action', actor, detail: { action, text } });
  } else if (action === 'dismiss') {
    if (who) modApply(who.mobile, who.p, 'clear_review', t);
    await repo.updateCase(c.id, { status: 'dismissed', action: 'none', closed: true }, { kind: 'status', actor, detail: { to: 'dismissed', text } });
  } else if (action === 'uphold_appeal') {
    modApply(who.mobile, who.p, 'lift', t);                                          // the suspension or ban is taken back
    await repo.updateCase(c.id, { status: 'appeal_upheld', closed: true }, { kind: 'status', actor, detail: { to: 'appeal_upheld', text } });
  } else {
    await repo.updateCase(c.id, { status: 'appeal_denied', closed: true }, { kind: 'status', actor, detail: { to: 'appeal_denied', text } });
  }
  if (action !== 'note') {
    reviewed[c.reportId] = { status: action === 'dismiss' || action === 'uphold_appeal' ? 'dismissed' : 'actioned', by: 'admin', at: new Date(t).toISOString(), note: text };
    await Promise.all([modDb.flush(), modFlush()]);
  }
  await auditLog({ action: `exchange_${action}`, uid: c.reportedUid, username: who?.p?.username || '', note: text, reportIds: [c.reportId] }).catch((e) => console.error('exchange: audit not written', e?.message));
  return { ok: true, case: await repo.getCase(c.id) };
}

/** The reported person appeals a case that ended in a suspension or ban. -> { ok, caseId } | { ok: false, error: 'NO_CASE' | 'ALREADY_APPEALED' }. */
export async function appeal(uid, { caseId, text }) {
  const c = caseId ? await repo.caseById(caseId, uid) : await repo.appealableCase(uid);
  if (!c) return { ok: false, error: 'NO_CASE' };
  if (c.status !== 'actioned') return { ok: false, error: 'ALREADY_APPEALED' };
  const done = await repo.markAppealed(c.id, oneLine(text, 300));
  return done ? { ok: true, caseId: c.id } : { ok: false, error: 'ALREADY_APPEALED' };
}

/** A case about a person whose account was deleted: kept 90 days, then the daily job (M11) removes it. The date is written into the evidence. */
export const purgeAfterOf = (t = now()) => new Date(t + PURGE_AFTER_MS).toISOString().slice(0, 10);

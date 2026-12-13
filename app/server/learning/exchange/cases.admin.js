// What the admin sees of exchange cases (contract 8.4). Reads through exchange/repo.js and community.js (the people are found by public uid); the
// decision itself is cases.applyAction (suspend and ban go through modApply, so the moderation state stays the one source). A mobile number is
// shown masked only; evidence is the policy-allowed set (reason, call length, call date, the reporter's short note, a count).
import { modFind, modSuspended } from '../../community.js';
import * as repo from './repo.js';
import { applyAction, ACTIONS } from './cases.js';
import { audit } from '../repo/assessment.js';

const iso = (ms) => (ms ? new Date(ms).toISOString() : null);

/** The person behind a uid, for the admin: masked number, nickname, and the moderation numbers. */
export function personOf(uid, maskMobile) {
  const f = uid && uid !== 'deleted' ? modFind(uid) : null;
  if (!f) return { uid, known: false };
  const p = f.p;
  return { uid, known: true, mobile: maskMobile(f.mobile), username: p.username || '', strikes: p.strikes || 0, banned: p.banned === true, suspendedUntil: modSuspended(p) ? iso(p.suspendedUntil) : null };
}

export const caseView = (c, maskMobile) => ({
  id: c.id, reportId: c.reportId, callId: c.callId, status: c.status, severity: c.severity, reason: c.reason, action: c.action, evidence: c.evidence,
  reported: personOf(c.reportedUid, maskMobile), reporter: { uid: c.reporterUid }, openedAt: iso(c.openedAt), updatedAt: iso(c.updatedAt), closedAt: iso(c.closedAt),
});

export async function listForAdmin(status, limit, offset, maskMobile) {
  const rows = await repo.listCases(status || null, limit, offset);
  return rows.map((c) => caseView(c, maskMobile));
}

/** One case with its events and the counts about the reported person. null when there is no such case. */
export async function detailForAdmin(id, maskMobile) {
  const c = await repo.getCase(id);
  if (!c) return null;
  const events = await repo.caseEvents(id);
  const others = await repo.listCases(null, 500, 0);
  const history = { casesAgainst: others.filter((x) => x.reportedUid === c.reportedUid).length, casesActioned: others.filter((x) => x.reportedUid === c.reportedUid && ['actioned', 'appeal_upheld'].includes(x.status)).length };
  return { case: caseView(c, maskMobile), events: events.map((e) => ({ id: e.id, at: iso(e.at), kind: e.kind, actor: e.actor, detail: e.detail })), history };
}

/** The admin's decision. Writes the learning audit row (no mobile) after the case changed. -> { ok, case } | { ok: false, error }. */
export async function decide(id, action, note, maskMobile) {
  const r = await applyAction({ caseId: id, action, note, actor: 'admin' });
  if (!r.ok) return r;
  await audit('admin', 'case_action', `case#${id}`, { action, status: r.case.status, note: String(note || '').slice(0, 300) });
  return { ok: true, case: caseView(r.case, maskMobile) };
}
export { ACTIONS };

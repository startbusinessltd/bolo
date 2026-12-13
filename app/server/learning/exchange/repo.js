// SQL of the exchange tables (migrations 035 to 041) and the two call tables (005, 006). Every value is a `?` parameter. No mobile number leaves here
// except to the code that asked for its own rows; routes turn mobiles into public uids before anything is sent to a person.
import { all, fromJson, one, query, toJson, tx } from '../repo/db.js';
import { now } from '../clock.js';

export const at = (ms = now()) => new Date(ms);
const ms = (d) => (d ? new Date(d).getTime() : null);

// ---------------------------------------------------------------- profile and availability (035, 036)
const profileRow = (r) => (r ? { mobile: r.mobile, enabled: r.enabled === 1, nativeLang: r.native_lang, targetLang: r.target_lang, selfLevel: r.self_level || null, goal: r.goal, callPref: r.call_pref, sessionMin: r.session_min, topics: fromJson(r.topics) || [], hintsPref: r.hints_pref, pausedUntil: ms(r.paused_until) } : null);
export const getProfile = async (mobile) => profileRow(await one('SELECT * FROM exchange_profiles WHERE mobile = ?', [mobile]));
export async function getAvailability(mobile) {
  return (await all('SELECT dow, start_min, end_min FROM exchange_availability WHERE mobile = ? ORDER BY dow, start_min', [mobile])).map((r) => ({ dow: r.dow, startMin: r.start_min, endMin: r.end_min }));
}
/** Writes the whole profile (and, when given, replaces the availability) in one transaction. `p` is the merged, validated profile. */
export async function saveProfile(mobile, p, availability) {
  await tx(async (c) => {
    await c.query(
      `INSERT INTO exchange_profiles (mobile, enabled, native_lang, target_lang, self_level, goal, call_pref, session_min, topics, hints_pref, paused_until, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), native_lang = VALUES(native_lang), target_lang = VALUES(target_lang), self_level = VALUES(self_level), goal = VALUES(goal),
         call_pref = VALUES(call_pref), session_min = VALUES(session_min), topics = VALUES(topics), hints_pref = VALUES(hints_pref), paused_until = VALUES(paused_until), updated_at = VALUES(updated_at)`,
      [mobile, p.enabled ? 1 : 0, p.nativeLang, p.targetLang, p.selfLevel, p.goal, p.callPref, p.sessionMin, toJson(p.topics), p.hintsPref, p.pausedUntil ? at(p.pausedUntil) : null, at(), at()]);
    if (availability) {
      await c.query('DELETE FROM exchange_availability WHERE mobile = ?', [mobile]);
      for (const s of availability) await c.query('INSERT INTO exchange_availability (mobile, dow, start_min, end_min) VALUES (?,?,?,?)', [mobile, s.dow, s.startMin, s.endMin]);
    }
  });
}
/** Enabled, not paused profiles that teach `native` and learn `target` (a candidate list; the caller filters blocks, age and suspension). */
export async function candidates(native, target, exceptMobile, limit = 400) {
  const rows = await all('SELECT * FROM exchange_profiles WHERE enabled = 1 AND native_lang = ? AND target_lang = ? AND mobile <> ? AND (paused_until IS NULL OR paused_until < ?) ORDER BY updated_at DESC LIMIT ?',
    [native, target, exceptMobile, at(), limit]);
  return rows.map(profileRow);
}
export async function availabilityOf(mobiles) {
  const out = new Map();
  if (!mobiles.length) return out;
  for (const r of await all('SELECT mobile, dow, start_min, end_min FROM exchange_availability WHERE mobile IN (?) ORDER BY dow, start_min', [mobiles])) {
    if (!out.has(r.mobile)) out.set(r.mobile, []);
    out.get(r.mobile).push({ dow: r.dow, startMin: r.start_min, endMin: r.end_min });
  }
  return out;
}
export async function aiLevelOf(mobile) { const r = await one('SELECT ai_level FROM learner_profiles WHERE mobile = ?', [mobile]).catch(() => null); return r?.ai_level || null; }

// ---------------------------------------------------------------- invitations (037)
const invRow = (r) => (r ? {
  id: Number(r.id), a: r.a_mobile, b: r.b_mobile, status: r.status, aAcceptedAt: ms(r.a_accepted_at), bAcceptedAt: ms(r.b_accepted_at), aJoinedAt: ms(r.a_joined_at), bJoinedAt: ms(r.b_joined_at),
  topicCode: r.topic_code || null, langPair: fromJson(r.lang_pair) || {}, reasons: fromJson(r.match_reasons) || [], callId: r.call_id || null, expiresAt: ms(r.expires_at), createdAt: ms(r.created_at),
} : null);
export const getInvitation = async (id) => invRow(await one('SELECT * FROM exchange_invitations WHERE id = ?', [id]));
/** Open invitations whose time is up become `expired` (only this person's, so the sweep stays cheap). */
export async function expireFor(mobile) {
  await query("UPDATE exchange_invitations SET status = 'expired', updated_at = ? WHERE status IN ('pending','ready') AND expires_at < ? AND (a_mobile = ? OR b_mobile = ?)", [at(), at(), mobile, mobile]);
}
export async function expireAll() {
  const [r] = await query("UPDATE exchange_invitations SET status = 'expired', updated_at = ? WHERE status IN ('pending','ready') AND expires_at < ?", [at(), at()]);
  return r.affectedRows || 0;
}
/** Inserts a pending invitation. Throws the MySQL error ER_DUP_ENTRY when the pair already has an open one (the unique key ux_open_pair). */
export async function createInvitation({ a, b, topicCode, langPair, reasons, expiresAt }) {
  const [r] = await query('INSERT INTO exchange_invitations (a_mobile, b_mobile, status, a_accepted_at, topic_code, lang_pair, match_reasons, expires_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [a, b, 'pending', at(), topicCode || null, toJson(langPair), toJson(reasons), at(expiresAt), at(), at()]);
  return Number(r.insertId);
}
export async function countInvitations(mobile, sinceMs, toMobile = null) {
  const r = toMobile
    ? await one('SELECT COUNT(*) AS n FROM exchange_invitations WHERE a_mobile = ? AND b_mobile = ? AND created_at >= ?', [mobile, toMobile, at(sinceMs)])
    : await one('SELECT COUNT(*) AS n FROM exchange_invitations WHERE a_mobile = ? AND created_at >= ?', [mobile, at(sinceMs)]);
  return Number(r.n);
}
export async function listInvitations(mobile, box, limit = 50) {
  const col = box === 'in' ? 'b_mobile' : 'a_mobile';
  return (await all(`SELECT * FROM exchange_invitations WHERE ${col} = ? ORDER BY id DESC LIMIT ?`, [mobile, limit])).map(invRow);
}
/** pending -> ready: the invitee accepts and the 10 minute join window starts. Returns true when this call made the change. */
export async function acceptInvitation(id, expiresAt) {
  const [r] = await query("UPDATE exchange_invitations SET status = 'ready', b_accepted_at = ?, expires_at = ?, updated_at = ? WHERE id = ? AND status = 'pending' AND expires_at >= ?", [at(), at(expiresAt), at(), id, at()]);
  return r.affectedRows === 1;
}
/** Moves an open invitation to a closed status. `from` is the list of statuses it may leave. Returns true when it changed. */
export async function closeInvitation(id, to, from = ['pending', 'ready']) {
  const [r] = await query('UPDATE exchange_invitations SET status = ?, updated_at = ? WHERE id = ? AND status IN (?)', [to, at(), id, from]);
  return r.affectedRows === 1;
}
/** Every open invitation between two people (a block closes them). Returns the ids that were closed. */
export async function cancelBetween(m1, m2) {
  const ids = (await all("SELECT id FROM exchange_invitations WHERE status IN ('pending','ready') AND ((a_mobile = ? AND b_mobile = ?) OR (a_mobile = ? AND b_mobile = ?))", [m1, m2, m2, m1])).map((r) => Number(r.id));
  if (ids.length) await query("UPDATE exchange_invitations SET status = 'cancelled', updated_at = ? WHERE id IN (?) AND status IN ('pending','ready')", [at(), ids]);
  return ids;
}
/**
 * A person presses join (xjoin). In one transaction: the invitation must be `ready` and not out of time; the join time of this side is set.
 * Returns { state, inv } with state = 'waiting' | 'both' | 'expired' | 'not_ready' | 'none'.
 */
export async function markJoined(id, mobile) {
  return tx(async (c) => {
    const [rows] = await c.query('SELECT * FROM exchange_invitations WHERE id = ? FOR UPDATE', [id]);
    const inv = invRow(rows[0]);
    if (!inv || (inv.a !== mobile && inv.b !== mobile)) return { state: 'none', inv: null };
    if (inv.status === 'pending') {
      if (inv.expiresAt < now()) { await c.query("UPDATE exchange_invitations SET status = 'expired', updated_at = ? WHERE id = ?", [at(), id]); return { state: 'expired', inv }; }
      return { state: 'not_ready', inv };
    }
    if (inv.status !== 'ready') return { state: 'expired', inv };            // declined, cancelled, expired, started, completed, failed: it never starts again
    if (inv.expiresAt < now()) { await c.query("UPDATE exchange_invitations SET status = 'expired', updated_at = ? WHERE id = ?", [at(), id]); return { state: 'expired', inv }; }
    const col = inv.a === mobile ? 'a_joined_at' : 'b_joined_at';
    await c.query(`UPDATE exchange_invitations SET ${col} = ?, updated_at = ? WHERE id = ?`, [at(), at(), id]);
    const aJ = inv.a === mobile ? now() : inv.aJoinedAt; const bJ = inv.b === mobile ? now() : inv.bJoinedAt;
    return { state: aJ && bJ ? 'both' : 'waiting', inv: { ...inv, aJoinedAt: aJ, bJoinedAt: bJ } };
  });
}
/** A person leaves before the call started: their join time is cleared, no penalty. */
export async function unmarkJoined(id, mobile) {
  await query("UPDATE exchange_invitations SET a_joined_at = IF(a_mobile = ?, NULL, a_joined_at), b_joined_at = IF(b_mobile = ?, NULL, b_joined_at), updated_at = ? WHERE id = ? AND status = 'ready'", [mobile, mobile, at(), id]);
}
/** ready + both joined -> started, with the call id and the session row (and one empty stats row each), in one transaction. false when it was not startable. */
export async function startSession({ invitationId, callId, topicCode, plan }) {
  return tx(async (c) => {
    const [rows] = await c.query('SELECT * FROM exchange_invitations WHERE id = ? FOR UPDATE', [invitationId]);
    const inv = invRow(rows[0]);
    if (!inv || inv.status !== 'ready' || !inv.aJoinedAt || !inv.bJoinedAt || inv.expiresAt < now()) return false;
    await c.query("UPDATE exchange_invitations SET status = 'started', call_id = ?, updated_at = ? WHERE id = ?", [callId, at(), invitationId]);
    await c.query('INSERT INTO exchange_sessions (call_id, invitation_id, a_mobile, b_mobile, topic_code, plan, started_at) VALUES (?,?,?,?,?,?,?)', [callId, invitationId, inv.a, inv.b, topicCode || null, toJson(plan), at()]);
    for (const m of [inv.a, inv.b]) await c.query('INSERT IGNORE INTO exchange_session_stats (call_id, mobile, created_at) VALUES (?,?,?)', [callId, m, at()]);
    return true;
  });
}
export async function failInvitation(id) { await query("UPDATE exchange_invitations SET status = 'failed', updated_at = ? WHERE id = ? AND status IN ('ready','started')", [at(), id]); }

// ---------------------------------------------------------------- sessions and stats (038, 039)
export const getSession = async (callId) => { const r = await one('SELECT * FROM exchange_sessions WHERE call_id = ?', [callId]); return r ? { callId: r.call_id, invitationId: Number(r.invitation_id), a: r.a_mobile, b: r.b_mobile, topicCode: r.topic_code || null, plan: fromJson(r.plan), startedAt: ms(r.started_at), endedAt: ms(r.ended_at), seconds: r.seconds, endReason: r.end_reason || null } : null; };
export async function endSession(callId, seconds, reason) {
  await query('UPDATE exchange_sessions SET ended_at = ?, seconds = ?, end_reason = ? WHERE call_id = ?', [at(), seconds, String(reason || '').slice(0, 12), callId]);
  await query("UPDATE exchange_invitations SET status = 'completed', updated_at = ? WHERE call_id = ? AND status = 'started'", [at(), callId]);
}
export const getStats = async (callId, mobile) => one('SELECT * FROM exchange_session_stats WHERE call_id = ? AND mobile = ?', [callId, mobile]);
export const statsOfCall = async (callId) => all('SELECT * FROM exchange_session_stats WHERE call_id = ?', [callId]);
/** Numbers from the phone. Counters only grow inside one call (the larger value wins), so a late or repeated frame cannot lower them. */
export async function saveTalk(callId, mobile, { talkMs = 0, turns = 0, hintsUsed = 0, wordsSaved = 0 }) {
  await query('UPDATE exchange_session_stats SET talk_ms = GREATEST(talk_ms, ?), turns = GREATEST(turns, ?), hints_used = GREATEST(hints_used, ?), words_saved = GREATEST(words_saved, ?) WHERE call_id = ? AND mobile = ?', [talkMs, turns, hintsUsed, wordsSaved, callId, mobile]);
}
export const addHintsShown = (callId, mobile, n) => query('UPDATE exchange_session_stats SET hints_shown = LEAST(65535, hints_shown + ?) WHERE call_id = ? AND mobile = ?', [n, callId, mobile]);
export const setCaptionsOn = (callId, mobile) => query('UPDATE exchange_session_stats SET captions_on = 1 WHERE call_id = ? AND mobile = ?', [callId, mobile]);
export async function setRating(callId, mobile, rating) { const [r] = await query('UPDATE exchange_session_stats SET rating = ? WHERE call_id = ? AND mobile = ?', [rating, callId, mobile]); return r.affectedRows === 1; }

// ---------------------------------------------------------------- cases (040, 041)
const caseRow = (r) => (r ? { id: Number(r.id), reportId: r.report_id, callId: r.call_id, reportedUid: r.reported_uid, reporterUid: r.reporter_uid, reason: r.reason, status: r.status, severity: r.severity, action: r.action || null, evidence: fromJson(r.evidence) || {}, openedAt: ms(r.opened_at), updatedAt: ms(r.updated_at), closedAt: ms(r.closed_at) } : null);
export const getCase = async (id) => caseRow(await one('SELECT * FROM exchange_cases WHERE id = ?', [id]));
export const getCaseByReport = async (reportId) => caseRow(await one('SELECT * FROM exchange_cases WHERE report_id = ?', [reportId]));
export async function listCases(status, limit = 100, offset = 0) {
  const rows = status ? await all('SELECT * FROM exchange_cases WHERE status = ? ORDER BY id DESC LIMIT ? OFFSET ?', [status, limit, offset]) : await all('SELECT * FROM exchange_cases ORDER BY id DESC LIMIT ? OFFSET ?', [limit, offset]);
  return rows.map(caseRow);
}
export async function caseEvents(caseId) { return (await all('SELECT * FROM exchange_case_events WHERE case_id = ? ORDER BY id', [caseId])).map((r) => ({ id: Number(r.id), at: ms(r.at), kind: r.kind, actor: r.actor, detail: fromJson(r.detail) })); }
/** Inserts a case and its first event; a report that already has a case changes nothing (unique report_id). Returns the case id, or 0 when it existed. */
export async function insertCase(c) {
  return tx(async (q) => {
    // one case per person per call: reporting the same call again adds nothing
    const [dup] = await q.query('SELECT id FROM exchange_cases WHERE call_id = ? AND reporter_uid = ? LIMIT 1 FOR UPDATE', [c.callId, c.reporterUid]);
    if (dup.length) return 0;
    const [r] = await q.query('INSERT IGNORE INTO exchange_cases (report_id, call_id, reported_uid, reporter_uid, reason, status, severity, evidence, opened_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [c.reportId, c.callId, c.reportedUid, c.reporterUid, c.reason, 'open', c.severity, toJson(c.evidence), at(), at()]);
    if (r.affectedRows !== 1) return 0;
    await q.query("INSERT INTO exchange_case_events (case_id, at, kind, actor, detail) VALUES (?,?,'opened','system',?)", [r.insertId, at(), toJson({ reason: c.reason, severity: c.severity })]);
    return Number(r.insertId);
  });
}
export async function updateCase(id, { status, action, closed = false }, event) {
  await tx(async (q) => {
    await q.query('UPDATE exchange_cases SET status = ?, action = COALESCE(?, action), updated_at = ?, closed_at = ? WHERE id = ?', [status, action ?? null, at(), closed ? at() : null, id]);
    if (event) await q.query('INSERT INTO exchange_case_events (case_id, at, kind, actor, detail) VALUES (?,?,?,?,?)', [id, at(), event.kind, event.actor, toJson(event.detail ?? null)]);
  });
}
export async function addCaseEvent(id, kind, actor, detail) { await query('INSERT INTO exchange_case_events (case_id, at, kind, actor, detail) VALUES (?,?,?,?,?)', [id, at(), kind, actor, toJson(detail ?? null)]); }
/** The newest case against a person (by uid) that ended in a suspension or ban, for the appeal. */
export async function appealableCase(uid) {
  return caseRow(await one("SELECT * FROM exchange_cases WHERE reported_uid = ? AND status IN ('actioned','appealed','appeal_upheld','appeal_denied') AND action IN ('suspend_24h','suspend_7d','ban') ORDER BY id DESC LIMIT 1", [uid]));
}
export const caseById = async (id, uid) => caseRow(await one("SELECT * FROM exchange_cases WHERE id = ? AND reported_uid = ? AND action IN ('suspend_24h','suspend_7d','ban')", [id, uid]));
/** Only the first caller changes the case to `appealed` (the status must still be `actioned`). */
export async function markAppealed(id, text) {
  return tx(async (q) => {
    const [r] = await q.query("UPDATE exchange_cases SET status = 'appealed', updated_at = ? WHERE id = ? AND status = 'actioned'", [at(), id]);
    if (r.affectedRows !== 1) return false;
    await q.query("INSERT INTO exchange_case_events (case_id, at, kind, actor, detail) VALUES (?,?,'appeal','learner',?)", [id, at(), toJson({ text })]);
    return true;
  });
}

// ---------------------------------------------------------------- call features: budgets and reports (005, 006)
const dayOf = (t = now()) => new Date(t + 5.5 * 3600000).toISOString().slice(0, 10);
export async function addUse(feature, { requests = 1, audioMs = 0, tokensIn = 0, tokensOut = 0, paise = 0 } = {}) {
  await query(`INSERT INTO call_feature_daily (day, feature, requests, audio_ms, tokens_in, tokens_out, cost_paise, updated_at) VALUES (?,?,?,?,?,?,?,?)
    ON DUPLICATE KEY UPDATE requests = requests + VALUES(requests), audio_ms = audio_ms + VALUES(audio_ms), tokens_in = tokens_in + VALUES(tokens_in), tokens_out = tokens_out + VALUES(tokens_out), cost_paise = cost_paise + VALUES(cost_paise), updated_at = VALUES(updated_at)`,
  [dayOf(), feature, requests, audioMs, tokensIn, tokensOut, paise, at()]);
}
export async function spentPaise(feature) { const r = await one('SELECT cost_paise FROM call_feature_daily WHERE day = ? AND feature = ?', [dayOf(), feature]); return r ? Number(r.cost_paise) : 0; }
export async function usesToday() { return all('SELECT feature, requests, audio_ms, tokens_in, tokens_out, cost_paise FROM call_feature_daily WHERE day = ?', [dayOf()]); }
export const getCallReport = async (callId, mobile) => { const r = await one('SELECT * FROM call_reports WHERE call_id = ? AND mobile = ?', [callId, mobile]); return r ? { callId: r.call_id, status: r.status, data: r.data ? fromJson(r.data) : null, createdAt: ms(r.created_at) } : null; };
export async function saveCallReport(callId, mobile, status, data) {
  await query('INSERT INTO call_reports (call_id, mobile, status, data, created_at) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE status = VALUES(status), data = VALUES(data)', [callId, mobile, status, data === null || data === undefined ? null : JSON.stringify(data), at()]);
}

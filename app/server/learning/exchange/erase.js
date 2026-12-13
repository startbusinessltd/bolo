// Account deletion and data export for the exchange tables (contract 9.5). Registered by hooks.routes.js with server/erase.js and server/account.js.
import { query, isDbUnavailable } from '../../db/pool.js';
import { needsMysql, mysqlConfigured } from '../../db/config.js';
import { anySwitchOn } from '../config.js';
import { all, fromJson } from '../repo/db.js';
import crypto from 'node:crypto';
import { purgeAfterOf } from './cases.js';

const noTable = (e) => e?.code === 'ER_NO_SUCH_TABLE';
/** Tables with a person's number in them and what happens to them at deletion (the generated test list reads this). */
export const ERASED_TABLES = ['exchange_profiles', 'exchange_availability', 'exchange_invitations', 'exchange_session_stats', 'exchange_sessions', 'call_reports'];
/** Tables with no number: kept. call_feature_daily = day totals; exchange_cases / exchange_case_events = public uids, anonymised or kept 90 days. */
export const KEPT_TABLES = ['call_feature_daily', 'exchange_cases', 'exchange_case_events'];

const uids = new Map();       // mobile -> uid, filled by the community.js hook at the start of a deletion (the profile is gone a moment later)
export const rememberUid = (mobile, uid) => { if (mobile && uid) { uids.set(mobile, uid); if (uids.size > 500) uids.delete(uids.keys().next().value); } };

/**
 * Deletes what the exchange tables hold about this account. Own rows go. A session keeps only the other person's data (this number is replaced by
 * `deleted:<random>`). A case where the person reported someone is kept with the reporter anonymised; a case against the person is kept 90 days
 * (the date is written into its evidence) and purged by the daily job of M11.
 */
export async function eraseExchange(mobile) {
  if (!mysqlConfigured() && !needsMysql()) return;
  const uid = uids.get(mobile);
  uids.delete(mobile);
  try {
    await query('DELETE FROM exchange_profiles WHERE mobile = ?', [mobile]);
    await query('DELETE FROM exchange_availability WHERE mobile = ?', [mobile]);
    await query('DELETE FROM exchange_invitations WHERE a_mobile = ? OR b_mobile = ?', [mobile, mobile]);
    await query('DELETE FROM exchange_session_stats WHERE mobile = ?', [mobile]);
    for (const col of ['a_mobile', 'b_mobile']) {
      await query(`UPDATE exchange_sessions SET ${col} = ? WHERE ${col} = ?`, [`deleted:${crypto.randomBytes(8).toString('hex')}`, mobile]);
    }
    await query("DELETE FROM exchange_sessions WHERE a_mobile LIKE 'deleted:%' AND b_mobile LIKE 'deleted:%'");
    await query('DELETE FROM call_reports WHERE mobile = ?', [mobile]);
    if (uid) {
      await query("UPDATE exchange_cases SET reporter_uid = 'deleted' WHERE reporter_uid = ?", [uid]);
      await query("UPDATE exchange_cases SET evidence = JSON_SET(evidence, '$.purgeAfter', ?) WHERE reported_uid = ?", [purgeAfterOf(), uid]);
    }
  } catch (e) {
    if (noTable(e)) return;
    if (isDbUnavailable(e) && !anySwitchOn() && !needsMysql()) { console.error('exchange: erase skipped (database not reachable and no learning switch is on)'); return; }
    throw e;
  }
}

/** The exchange part of the data export: this account's own rows only. Never the partner's data, never another number. null when nothing. */
export async function exportExchange(mobile) {
  if (!mysqlConfigured() && !needsMysql()) return null;
  const out = {};
  try {
    const one = async (key, sql, p = [mobile], map = (r) => r) => { const rows = await all(sql, p); if (rows.length) out[key] = rows.map(map); };
    await one('profile', 'SELECT enabled, native_lang, target_lang, self_level, goal, call_pref, session_min, topics, hints_pref, paused_until, created_at, updated_at FROM exchange_profiles WHERE mobile = ?', [mobile], (r) => ({ ...r, topics: fromJson(r.topics) }));
    await one('availability', 'SELECT dow, start_min, end_min FROM exchange_availability WHERE mobile = ?');
    await one('invitations', 'SELECT id, a_mobile = ? AS inviter, status, topic_code, lang_pair, match_reasons, expires_at, created_at FROM exchange_invitations WHERE a_mobile = ? OR b_mobile = ? ORDER BY id', [mobile, mobile, mobile], (r) => ({ ...r, inviter: !!r.inviter, lang_pair: fromJson(r.lang_pair), match_reasons: fromJson(r.match_reasons) }));
    await one('sessionStats', 'SELECT call_id, talk_ms, turns, captions_on, hints_shown, hints_used, words_saved, rating, created_at FROM exchange_session_stats WHERE mobile = ? ORDER BY created_at');
    await one('callReports', 'SELECT call_id, status, data, created_at FROM call_reports WHERE mobile = ? ORDER BY created_at', [mobile], (r) => ({ ...r, data: fromJson(r.data) }));
  } catch (e) {
    if (noTable(e)) return null;
    if (isDbUnavailable(e) && !anySwitchOn() && !needsMysql()) return null;
    throw e;
  }
  return Object.keys(out).length ? out : null;
}

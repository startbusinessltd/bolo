// Recommendations of the shared learner profile (contract 8.8, rules.intelligence, D-29). At most `maxOpen` (3) open per learner, each expires after
// `expireDays` (7), one row per (learner, kind, dedupe key). Few, explained, easy to ignore. "AI before Human": a learner whose speaking is low is nudged
// to practise with the AI first, and only a learner with enough speaking and enough learning days is told that the exchange is a good next step.
// The numbers come from the rules file (G8). The rules are computed from stored facts only (profile, patterns, day rows, exchange stats); no text of the learner.
import { query } from '../repo/db.js';
import { getRules } from '../rules.js';
import { now, addDays, istDay } from '../clock.js';
import { featureOn } from '../gate.js';
import { getProfile } from '../repo/learner.js';
import { getDayCard, releaseById } from '../repo/content.js';
import { loadPatterns } from './patterns.js';
import { consentOn, onSignal } from '../signals.js';

/** Order of importance when more than `maxOpen` things could be said. */
export const KINDS = ['ai_speaking_first', 'exchange_ready', 'grammar_drill', 'vision_scan', 'revision_add', 'next_challenge'];
/** Where the phone goes when the learner says yes. */
export const ROUTES = { grammar_drill: '/journey', ai_speaking_first: '/journey', exchange_ready: '/exchange', vision_scan: '/camera', next_challenge: '/journey/start', revision_add: '/journey/revision' };

/** Pure: the recommendations that are true for this learner right now, most important first. facts = see gather(); cfg = rules.intelligence. */
export function candidates(facts, cfg) {
  const out = [];
  const sp = facts.skills?.speaking;
  if (facts.exchangeOn && typeof sp === 'number' && sp < cfg.aiFirstSpeakingBelow) out.push({ kind: 'ai_speaking_first', dedupeKey: 'low_speaking', reason: 'speaking_low', params: { speaking: sp } });
  if (facts.exchangeOn && typeof sp === 'number' && sp >= cfg.exchangeReadySpeaking && facts.daysDone >= cfg.exchangeReadyDaysDone) out.push({ kind: 'exchange_ready', dedupeKey: 'ready', reason: 'speaking_ready', params: { speaking: sp, daysDone: facts.daysDone } });
  for (const p of [...(facts.patterns || [])].filter((x) => x.kind === 'grammar' && !x.dismissed && x.total >= cfg.grammarDrillMinTotal).sort((a, b) => b.total - a.total || (a.key < b.key ? -1 : 1))) {
    out.push({ kind: 'grammar_drill', dedupeKey: String(p.key).slice(0, 60), reason: 'pattern_repeated', params: { pattern: p.key, total: p.total } });
  }
  if (facts.visionReady && facts.visionDay) out.push({ kind: 'vision_scan', dedupeKey: `d${facts.visionDay.enrollmentId}-${facts.visionDay.dayNo}`, reason: 'vision_day', params: { day: facts.visionDay.dayNo } });
  if (facts.wordsSaved?.n > 0) out.push({ kind: 'revision_add', dedupeKey: `x${String(facts.wordsSaved.callId).slice(0, 40)}`, reason: 'exchange_words_saved', params: { words: facts.wordsSaved.n } });
  if (facts.completedEnrollmentId && !facts.hasActive) out.push({ kind: 'next_challenge', dedupeKey: `e${facts.completedEnrollmentId}`, reason: 'path_completed', params: { program: facts.completedProgram || '' } });
  return out;
}

async function one(sql, params) { const [r] = await query(sql, params); return r[0] || null; }

/** Reads the facts for the rules from the tables (no writes). */
export async function gather(mobile) {
  const profile = await getProfile(mobile);
  const lang = profile?.target_lang || 'en';
  const patterns = await loadPatterns(mobile);
  const days = await one("SELECT COUNT(*) AS n FROM enrollment_days d JOIN enrollments e ON e.id = d.enrollment_id WHERE e.mobile = ? AND d.kind = 'program' AND d.state = 'done'", [mobile]);
  const active = await one("SELECT id, program_code, release_id, target_lang FROM enrollments WHERE mobile = ? AND status IN ('active','paused') LIMIT 1", [mobile]);
  const done = await one("SELECT id, program_code FROM enrollments WHERE mobile = ? AND status = 'completed' ORDER BY id DESC LIMIT 1", [mobile]);
  let visionReady = false; let visionDay = null;
  if (featureOn('vision') && active) {
    try { visionReady = (await (await import('../vision/adapter.js')).resolveAdapter()).state === 'READY'; } catch { visionReady = false; }
    if (visionReady) {
      const d = await one("SELECT day_no FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state IN ('planned','in_progress') ORDER BY seq LIMIT 1", [active.id]);
      const rel = d ? await releaseById(active.release_id) : null;
      const card = d && rel ? await getDayCard(active.program_code, rel.days_version, active.target_lang, d.day_no) : null;
      if (card?.card?.vision) visionDay = { enrollmentId: active.id, dayNo: d.day_no };
    }
  }
  const since = new Date(now() - 7 * 86400000);
  const w = featureOn('exchange') ? await one('SELECT SUM(words_saved) AS n, MAX(call_id) AS c FROM exchange_session_stats WHERE mobile = ? AND created_at >= ? AND words_saved > 0', [mobile, since]).catch(() => null) : null;
  return {
    lang, skills: profile?.skills || {}, patterns, daysDone: Number(days?.n || 0), hasActive: !!active,
    completedEnrollmentId: done ? Number(done.id) : 0, completedProgram: done?.program_code || '', exchangeOn: featureOn('exchange'),
    visionReady, visionDay, wordsSaved: w && Number(w.n) > 0 ? { n: Number(w.n), callId: w.c } : null,
  };
}

/** Opens the rows that are true now (up to the cap) and closes the open rows that are no longer true. Returns { open, added }. Never throws to the caller of a signal. */
export async function refreshRecommendations(mobile) {
  const rules = await getRules();
  const cfg = rules.rules.intelligence;
  const t = new Date(now());
  await query("UPDATE learner_recommendations SET status = 'expired' WHERE mobile = ? AND status = 'open' AND expires_at <= ?", [mobile, t]);
  if (!(await consentOn(mobile))) {
    await query("UPDATE learner_recommendations SET status = 'expired' WHERE mobile = ? AND status = 'open'", [mobile]);
    return { open: 0, added: 0 };
  }
  const facts = await gather(mobile);
  const want = candidates(facts, cfg).sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  const key = (k, d) => `${k}\u0000${d}`;
  const wantKeys = new Set(want.map((c) => key(c.kind, c.dedupeKey)));
  const [open] = await query("SELECT id, kind, dedupe_key FROM learner_recommendations WHERE mobile = ? AND status = 'open'", [mobile]);
  const stale = open.filter((r) => !wantKeys.has(key(r.kind, r.dedupe_key))).map((r) => r.id);
  if (stale.length) await query("DELETE FROM learner_recommendations WHERE id IN (?) AND status = 'open'", [stale]);      // no longer true: taken back, and it may come again later
  let room = cfg.maxOpen - (open.length - stale.length);
  let added = 0;
  const expires = new Date(now() + cfg.expireDays * 86400000);
  for (const c of want) {
    if (room <= 0) break;
    const [r] = await query('INSERT IGNORE INTO learner_recommendations (mobile, kind, dedupe_key, reason_code, params, source_module, status, created_at, expires_at) VALUES (?,?,?,?,?,?,\'open\',?,?)',
      [mobile, c.kind, c.dedupeKey, c.reason, JSON.stringify(c.params || {}), c.kind === 'vision_scan' ? 'vision' : c.kind === 'exchange_ready' || c.kind === 'revision_add' || c.kind === 'ai_speaking_first' ? 'exchange' : 'program', t, expires]);
    if (r.affectedRows === 1) { added++; room--; }
    else { /* already there (open, dismissed, accepted, expired): it takes no room and is not offered again */ }
  }
  const [[n]] = await query("SELECT COUNT(*) AS n FROM learner_recommendations WHERE mobile = ? AND status = 'open' AND expires_at > ?", [mobile, t]);
  return { open: Number(n.n), added };
}

// one refresh at a time per learner; a signal that arrives meanwhile asks for one more run afterwards
const running = new Map();
export function refreshSoon(mobile) {
  if (running.has(mobile)) { running.set(mobile, true); return; }
  running.set(mobile, false);
  (async () => {
    for (;;) {
      try { await refreshRecommendations(mobile); } catch (e) { console.error('learning: recommendations not refreshed', e?.code || e?.message); }
      if (!running.get(mobile)) break;
      running.set(mobile, false);
    }
    running.delete(mobile);
  })();
}
let hooked = false;
/** Called once when the learner routes are mounted: every stored signal asks for a fresh look at the recommendations. */
export function hookSignals() {
  if (hooked) return;
  hooked = true;
  onSignal((mobile) => { if (featureOn('learner')) refreshSoon(mobile); });
}
export { addDays, istDay };

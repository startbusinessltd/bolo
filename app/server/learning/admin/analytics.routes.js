// Admin: analytics (contract 8.10). GET /api/admin/learning/analytics?from=&to=&program=&lang=&goal=
// Every number is computed from the new tables with SQL (a few medians and per-item counts are finished in code from SQL rows). Days are India days (IST).
// Privacy (D-31): a group of fewer than 5 different learners is shown as "<5" (its numbers and rates too). No mobile number is ever sent: rows carry
// only program codes, day numbers, unit codes, rule keys and counts. Default window: the last 30 India days.
import { all, one, query } from '../repo/db.js';
import { addDays, daysBetween, istDay } from '../clock.js';
import { HttpError, PROGRAMS, GOALS, isDate, knownLang, wrap } from '../programs/common.js';
import { MIN_GROUP } from './common.js';
import { usageHistory } from '../../usage.js';

const IST = (col) => `DATE(DATE_ADD(${col}, INTERVAL 330 MINUTE))`;
const small = (n) => Number(n) < MIN_GROUP;
const LESS = '<5';
/** Hides the numbers of a group with fewer than MIN_GROUP learners. id = the identifying keys (shown), vals = the numbers. */
const shown = (id, learners, vals) => (small(learners) ? { ...id, learners: LESS, ...Object.fromEntries(Object.keys(vals).map((k) => [k, LESS])) } : { ...id, learners: Number(learners), ...vals });
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const num = (v) => Number(v || 0);

/** Reads and checks the query: { from, to, program, lang, goal }. */
export function readFilters(qs) {
  const to = qs.to === undefined ? istDay() : qs.to;
  const from = qs.from === undefined ? addDays(to, -29) : qs.from;
  if (!isDate(to) || !isDate(from) || from > to || daysBetween(from, to) > 365) throw new HttpError(400, 'BAD_RANGE');
  if (qs.program !== undefined && !PROGRAMS.includes(qs.program)) throw new HttpError(400, 'BAD_INPUT');
  if (qs.lang !== undefined && !knownLang(qs.lang)) throw new HttpError(400, 'BAD_INPUT');
  if (qs.goal !== undefined && !GOALS.includes(qs.goal)) throw new HttpError(400, 'BAD_INPUT');
  return { from, to, program: qs.program || null, lang: qs.lang || null, goal: qs.goal || null };
}
/** SQL pieces for enrollment alias e: the enrollment filters (program, language, goal). */
const enrWhere = (f) => {
  const w = []; const p = [];
  if (f.program) { w.push('e.program_code = ?'); p.push(f.program); }
  if (f.lang) { w.push('e.target_lang = ?'); p.push(f.lang); }
  if (f.goal) { w.push('e.goal = ?'); p.push(f.goal); }
  return { sql: w.length ? ` AND ${w.join(' AND ')}` : '', params: p };
};

export async function buildAnalytics(f) {
  const ew = enrWhere(f);
  const R = [f.from, f.to];
  const out = { from: f.from, to: f.to, timeZone: 'Asia/Kolkata', filters: { program: f.program, lang: f.lang, goal: f.goal }, privacy: { minGroup: MIN_GROUP, small: LESS } };

  // ---- funnel: one row per program (enrollments started in the window)
  const [fun] = await query(
    `SELECT program, COUNT(DISTINCT mobile) AS learners, COUNT(*) AS enrollments, SUM(d1s) AS day1Started, SUM(d1d) AS day1Done, SUM(w1) AS week1Done, SUM(comp) AS completed FROM (
       SELECT e.program_code AS program, e.mobile, e.id,
         EXISTS(SELECT 1 FROM enrollment_days d WHERE d.enrollment_id = e.id AND d.kind = 'program' AND d.day_no = 1 AND d.started_at IS NOT NULL) AS d1s,
         EXISTS(SELECT 1 FROM enrollment_days d WHERE d.enrollment_id = e.id AND d.kind = 'program' AND d.day_no = 1 AND d.state = 'done') AS d1d,
         ((SELECT COUNT(*) FROM enrollment_days d WHERE d.enrollment_id = e.id AND d.kind = 'program' AND d.day_no <= 7 AND d.state = 'done') >= 7) AS w1,
         (e.status = 'completed') AS comp
       FROM enrollments e WHERE e.started_on BETWEEN ? AND ?${ew.sql}) x GROUP BY program ORDER BY program`, [...R, ...ew.params]);
  const aw = f.lang ? ' AND lang = ?' : '';
  const [[asm]] = await query(`SELECT COUNT(DISTINCT mobile) AS learners, COUNT(*) AS started, COALESCE(SUM(status IN ('scored','partial')), 0) AS scored FROM assessments WHERE kind = 'initial' AND ${IST('started_at')} BETWEEN ? AND ?${aw}`, [...R, ...(f.lang ? [f.lang] : [])]);
  out.funnel = {
    assessments: shown({}, asm.learners, { assessmentsStarted: num(asm.started), assessmentsScored: num(asm.scored) }),
    byProgram: fun.map((r) => shown({ program: r.program }, r.learners, { enrollments: num(r.enrollments), day1Started: num(r.day1Started), day1Done: num(r.day1Done), week1Done: num(r.week1Done), completed: num(r.completed) })),
  };

  // ---- completion rate: of the paths that ended (completed, stopped or switched), how many were completed
  const [cr] = await query(`SELECT e.program_code AS program, COUNT(DISTINCT e.mobile) AS learners, COUNT(*) AS ended, SUM(e.status = 'completed') AS completed FROM enrollments e WHERE e.started_on BETWEEN ? AND ? AND e.status IN ('completed','stopped','switched')${ew.sql} GROUP BY e.program_code ORDER BY e.program_code`, [...R, ...ew.params]);
  out.completionRate = cr.map((r) => shown({ program: r.program }, r.learners, { ended: num(r.ended), completed: num(r.completed), ratePct: pct(num(r.completed), num(r.ended)) }));

  // ---- drop-off by day: how many learners started and finished each program day
  const [dd] = await query(
    `SELECT e.program_code AS program, d.day_no AS dayNo, COUNT(DISTINCT e.mobile) AS learners, COUNT(DISTINCT CASE WHEN d.started_at IS NOT NULL THEN e.mobile END) AS started, COUNT(DISTINCT CASE WHEN d.state = 'done' THEN e.mobile END) AS done
     FROM enrollment_days d JOIN enrollments e ON e.id = d.enrollment_id WHERE d.kind = 'program' AND d.day_no IS NOT NULL AND e.started_on BETWEEN ? AND ?${ew.sql}
     GROUP BY e.program_code, d.day_no HAVING started > 0 ORDER BY e.program_code, d.day_no`, [...R, ...ew.params]);
  out.dropOffByDay = dd.map((r) => shown({ program: r.program, dayNo: r.dayNo }, r.started, { started: num(r.started), done: num(r.done) }));

  // ---- milestones: attempts and pass rate per milestone, median attempts per learner path, and where the gates stand
  const [mp] = await query(
    `SELECT e.program_code AS program, a.milestone_key AS mkey, COUNT(*) AS attempts, COUNT(DISTINCT e.mobile) AS learners, SUM(a.passed = 1) AS passed
     FROM assessments a JOIN enrollments e ON e.id = a.enrollment_id WHERE a.milestone_key IS NOT NULL AND a.status IN ('scored','partial') AND e.started_on BETWEEN ? AND ?${ew.sql}
     GROUP BY e.program_code, a.milestone_key ORDER BY e.program_code, a.milestone_key`, [...R, ...ew.params]);
  const [per] = await query(
    `SELECT e.program_code AS program, a.milestone_key AS mkey, COUNT(*) AS n FROM assessments a JOIN enrollments e ON e.id = a.enrollment_id
     WHERE a.milestone_key IS NOT NULL AND a.status IN ('scored','partial') AND e.started_on BETWEEN ? AND ?${ew.sql} GROUP BY e.id, e.program_code, a.milestone_key`, [...R, ...ew.params]);
  const perKey = new Map();
  for (const r of per) { const k = `${r.program}|${r.mkey}`; if (!perKey.has(k)) perKey.set(k, []); perKey.get(k).push(num(r.n)); }
  out.milestonePass = mp.map((r) => shown({ program: r.program, key: r.mkey }, r.learners, { attempts: num(r.attempts), passRate: pct(num(r.passed), num(r.attempts)), medianAttempts: median(perKey.get(`${r.program}|${r.mkey}`) || []) }));
  const [gs] = await query(
    `SELECT e.program_code AS program, g.gate_key AS gkey, g.status AS status, COUNT(*) AS n, COUNT(DISTINCT e.mobile) AS learners FROM enrollment_gates g JOIN enrollments e ON e.id = g.enrollment_id
     WHERE e.started_on BETWEEN ? AND ?${ew.sql} GROUP BY e.program_code, g.gate_key, g.status ORDER BY e.program_code, g.gate_key, g.status`, [...R, ...ew.params]);
  out.milestoneResults = gs.map((r) => shown({ program: r.program, key: r.gkey, status: r.status }, r.learners, { count: num(r.n) }));

  // ---- adaptation: how often each rule changed a plan
  const [ad] = await query(
    `SELECT p.rule_key AS ruleKey, COUNT(*) AS fired, COUNT(DISTINCT e.mobile) AS learners FROM plan_adjustments p JOIN enrollments e ON e.id = p.enrollment_id
     WHERE ${IST('p.created_at')} BETWEEN ? AND ?${ew.sql} GROUP BY p.rule_key ORDER BY p.rule_key`, [...R, ...ew.params]);
  out.adaptation = ad.map((r) => shown({ ruleKey: r.ruleKey }, r.learners, { fired: num(r.fired), learnersAffected: num(r.learners) }));

  // ---- catch-up: which option was chosen, and how far behind learners were
  const [cu] = await query(
    `SELECT p.reason_code AS reason, COUNT(*) AS n, COUNT(DISTINCT e.mobile) AS learners FROM plan_adjustments p JOIN enrollments e ON e.id = p.enrollment_id
     WHERE p.rule_key = 'CATCHUP' AND p.reason_code IN ('option_A','option_B') AND ${IST('p.created_at')} BETWEEN ? AND ?${ew.sql} GROUP BY p.reason_code ORDER BY p.reason_code`, [...R, ...ew.params]);
  out.catchup = cu.map((r) => shown({ option: r.reason.slice(-1) }, r.learners, { count: num(r.n) }));
  const [bh] = await query(
    `SELECT CASE WHEN b >= 8 THEN '8+' WHEN b >= 4 THEN '4-7' WHEN b >= 2 THEN '2-3' ELSE '1' END AS bucket, COUNT(*) AS n, COUNT(DISTINCT mobile) AS learners FROM (
       SELECT CAST(JSON_UNQUOTE(JSON_EXTRACT(p.msg_params, '$.behind')) AS UNSIGNED) AS b, e.mobile FROM plan_adjustments p JOIN enrollments e ON e.id = p.enrollment_id
       WHERE p.rule_key = 'CATCHUP' AND p.reason_code IN ('option_A','option_B') AND JSON_EXTRACT(p.msg_params, '$.behind') IS NOT NULL AND ${IST('p.created_at')} BETWEEN ? AND ?${ew.sql}) x GROUP BY bucket ORDER BY MIN(b)`, [...R, ...ew.params]);
  out.behindDistribution = bh.map((r) => shown({ behind: r.bucket }, r.learners, { count: num(r.n) }));

  // ---- switches between paths
  const [sw] = await query(`SELECT from_program AS fromP, to_program AS toP, COUNT(*) AS n, COUNT(DISTINCT mobile) AS learners FROM path_switches WHERE confirmed_at IS NOT NULL AND ${IST('created_at')} BETWEEN ? AND ?${f.program ? ' AND (from_program = ? OR to_program = ?)' : ''} GROUP BY from_program, to_program ORDER BY from_program, to_program`, [...R, ...(f.program ? [f.program, f.program] : [])]);
  out.switches = sw.map((r) => shown({ from: r.fromP, to: r.toP }, r.learners, { count: num(r.n) }));

  // ---- skill change per program: median of (last - first) skill score of each enrollment that has at least two history rows
  const [sh] = await query(
    `SELECT h.enrollment_id AS eid, e.program_code AS program, e.mobile, h.skills FROM learner_skill_history h JOIN enrollments e ON e.id = h.enrollment_id
     WHERE e.started_on BETWEEN ? AND ?${ew.sql} ORDER BY h.enrollment_id, h.taken_at, h.id LIMIT 200000`, [...R, ...ew.params]);
  const byEnr = new Map();
  for (const r of sh) { if (!byEnr.has(r.eid)) byEnr.set(r.eid, { program: r.program, mobile: r.mobile, rows: [] }); byEnr.get(r.eid).rows.push(typeof r.skills === 'string' ? JSON.parse(r.skills) : r.skills); }
  const sc = new Map();
  for (const e of byEnr.values()) {
    if (e.rows.length < 2) continue;
    const a = e.rows[0]; const z = e.rows[e.rows.length - 1];
    for (const sk of Object.keys(z)) {
      if (typeof a[sk] !== 'number' || typeof z[sk] !== 'number') continue;
      const k = `${e.program}|${sk}`;
      if (!sc.has(k)) sc.set(k, { program: e.program, skill: sk, deltas: [], learners: new Set() });
      sc.get(k).deltas.push(z[sk] - a[sk]); sc.get(k).learners.add(e.mobile);
    }
  }
  out.skillChange = [...sc.values()].sort((a, b) => (a.program + a.skill < b.program + b.skill ? -1 : 1)).map((g) => shown({ program: g.program, skill: g.skill }, g.learners.size, { medianDelta: median(g.deltas) }));

  // ---- minutes learners spend on a finished day
  const [lm] = await query(
    `SELECT e.program_code AS program, COUNT(DISTINCT e.mobile) AS learners, COUNT(*) AS days, AVG(d.actual_sec) / 60 AS avgMin FROM enrollment_days d JOIN enrollments e ON e.id = d.enrollment_id
     WHERE d.kind = 'program' AND d.state = 'done' AND d.actual_sec > 0 AND ${IST('d.completed_at')} BETWEEN ? AND ?${ew.sql} GROUP BY e.program_code ORDER BY e.program_code`, [...R, ...ew.params]);
  out.lessonMinutes = lm.map((r) => shown({ program: r.program }, r.learners, { days: num(r.days), avgMinutes: Math.round(num(r.avgMin) * 10) / 10 }));

  // ---- AI use: lesson calls per day, how many tutor blocks fell back to the library, how many scored blocks had a failed rubric
  const [ac] = await query(
    `SELECT ${IST('COALESCE(b.completed_at, b.started_at)')} AS day, SUM(b.ai_calls) AS calls, COUNT(DISTINCT e.mobile) AS learners FROM day_blocks b JOIN enrollment_days d ON d.id = b.day_id JOIN enrollments e ON e.id = d.enrollment_id
     WHERE ${IST('COALESCE(b.completed_at, b.started_at)')} BETWEEN ? AND ?${ew.sql} GROUP BY day ORDER BY day`, [...R, ...ew.params]);
  const [[ai]] = await query(
    `SELECT COUNT(DISTINCT e.mobile) AS learners,
       COALESCE(SUM(b.block_key IN ('speaking','roleplay') AND b.started_at IS NOT NULL), 0) AS tutorBlocks,
       COALESCE(SUM(b.block_key IN ('speaking','roleplay') AND b.started_at IS NOT NULL AND COALESCE(CAST(JSON_UNQUOTE(JSON_EXTRACT(b.metrics, '$.degraded')) AS UNSIGNED), 0) > 0), 0) AS degraded,
       COALESCE(SUM(b.score_state <> 'none'), 0) AS scored, COALESCE(SUM(b.score_state = 'failed'), 0) AS failed
     FROM day_blocks b JOIN enrollment_days d ON d.id = b.day_id JOIN enrollments e ON e.id = d.enrollment_id
     WHERE ${IST('COALESCE(b.completed_at, b.started_at)')} BETWEEN ? AND ?${ew.sql}`, [...R, ...ew.params]);
  out.aiUsage = {
    lessonCallsPerDay: ac.map((r) => shown({ day: String(r.day).slice(0, 10) }, r.learners, { calls: num(r.calls) })),
    overall: shown({}, ai.learners, { tutorBlocks: num(ai.tutorBlocks), degradedBlocks: num(ai.degraded), degradedShare: pct(num(ai.degraded), num(ai.tutorBlocks)), scoredBlocks: num(ai.scored), rubricFailed: num(ai.failed), rubricFailShare: pct(num(ai.failed), num(ai.scored)) }),
  };

  // ---- content quality: average mastery and item accuracy per unit, and the ten weakest items (an item counts only when 5 or more learners answered it)
  const lw = f.lang ? ' AND lang = ?' : '';
  const [qm] = await query(`SELECT unit_code AS unit, COUNT(DISTINCT mobile) AS learners, AVG(last_day_mastery) AS avgMastery FROM topic_mastery WHERE ${IST('updated_at')} BETWEEN ? AND ?${lw} GROUP BY unit_code ORDER BY unit_code`, [...R, ...(f.lang ? [f.lang] : [])]);
  const [ba] = await query(
    `SELECT e.mobile, JSON_EXTRACT(b.metrics, '$.answers') AS ans FROM day_blocks b JOIN enrollment_days d ON d.id = b.day_id JOIN enrollments e ON e.id = d.enrollment_id
     WHERE b.state = 'done' AND b.metrics IS NOT NULL AND ${IST('b.completed_at')} BETWEEN ? AND ?${ew.sql} LIMIT 100000`, [...R, ...ew.params]);
  const units = new Map(); const items = new Map();
  for (const r of ba) {
    const ans = typeof r.ans === 'string' ? (() => { try { return JSON.parse(r.ans); } catch { return null; } })() : r.ans;
    if (!ans || typeof ans !== 'object') continue;
    for (const [id, a] of Object.entries(ans)) {
      if (typeof a?.correct !== 'boolean' || typeof a?.unit !== 'string') continue;
      const u = units.get(a.unit) || { n: 0, ok: 0 }; u.n++; if (a.correct) u.ok++; units.set(a.unit, u);
      const it = items.get(id) || { unit: a.unit, n: 0, ok: 0, who: new Set() }; it.n++; if (a.correct) it.ok++; it.who.add(r.mobile); items.set(id, it);
    }
  }
  const weakBy = new Map();
  for (const [id, it] of items) if (it.n >= MIN_GROUP && it.who.size >= MIN_GROUP) { if (!weakBy.has(it.unit)) weakBy.set(it.unit, []); weakBy.get(it.unit).push({ id, acc: it.ok / it.n, n: it.n }); }
  out.contentQuality = qm.map((r) => {
    const u = units.get(r.unit);
    const weak = (weakBy.get(r.unit) || []).sort((a, b) => a.acc - b.acc || b.n - a.n || (a.id < b.id ? -1 : 1)).slice(0, 10).map((x) => x.id);
    return shown({ unit: r.unit }, r.learners, { avgDayMastery: Math.round(num(r.avgMastery) * 10) / 10, avgItemAccuracy: u ? pct(u.ok, u.n) : null, weakestItems: weak });
  });

  // ---- vision: the scans that worked (a status "pending" hit is not stored anywhere, so that number is null)
  const [[vs]] = await query(`SELECT COUNT(*) AS n, COUNT(DISTINCT mobile) AS learners FROM learner_signals WHERE signal_key = 'vision_scan' AND ${IST('at')} BETWEEN ? AND ?`, R);
  // camera: questions come from the daily usage totals (kept 90 days); refused photos by type (same "<5" rule); words reported wrong are counts on the
  // shared word, never who reported. Cloudflare errors and Neurons are not stored here: see the Cloudflare dashboard.
  const questions = usageHistory(90).days.filter((d) => d.day >= f.from && d.day <= f.to).reduce((n, d) => n + num(d.visionask), 0);
  const [refusals] = await query(`SELECT category, COUNT(*) AS n, COUNT(DISTINCT mobile) AS learners FROM vision_blocks WHERE ${IST('at')} BETWEEN ? AND ? GROUP BY category ORDER BY category`, R);
  const [wrong] = await query('SELECT word_key AS word, learn_lang AS lang, category, n FROM word_reports ORDER BY n DESC, word_key LIMIT 20');
  out.vision = {
    statusPendingHits: null, scans: shown({}, vs.learners, { count: num(vs.n) }), questions,
    blocked: refusals.map((r) => shown({ category: r.category }, r.learners, { count: num(r.n) })),
    wrongWords: wrong.map((r) => ({ word: r.word, lang: r.lang, category: r.category, reports: num(r.n) })),
  };

  // ---- exchange
  const x = { profilesEnabled: null, invitationsByStatus: [], sessions: null, avgRating: null, reportsPer100: null };
  try {
    const [[pe]] = await query('SELECT COUNT(*) AS n FROM exchange_profiles WHERE enabled = 1');
    x.profilesEnabled = small(pe.n) ? LESS : num(pe.n);
    const [inv] = await query(`SELECT status, COUNT(*) AS n, COUNT(DISTINCT a_mobile) AS learners FROM exchange_invitations WHERE ${IST('created_at')} BETWEEN ? AND ? GROUP BY status ORDER BY status`, R);
    x.invitationsByStatus = inv.map((r) => shown({ status: r.status }, r.learners, { count: num(r.n) }));
    const [[se]] = await query(`SELECT COUNT(*) AS sessions, COALESCE(SUM(ended_at IS NOT NULL), 0) AS ended, AVG(CASE WHEN ended_at IS NOT NULL THEN seconds END) / 60 AS avgMin FROM exchange_sessions WHERE ${IST('started_at')} BETWEEN ? AND ?`, R);
    const [[who]] = await query(`SELECT COUNT(DISTINCT m) AS learners FROM (SELECT a_mobile AS m FROM exchange_sessions WHERE ${IST('started_at')} BETWEEN ? AND ? UNION SELECT b_mobile FROM exchange_sessions WHERE ${IST('started_at')} BETWEEN ? AND ?) u`, [...R, ...R]);
    const [[rt]] = await query(`SELECT AVG(rating) AS r, COUNT(DISTINCT mobile) AS learners FROM exchange_session_stats WHERE rating IS NOT NULL AND ${IST('created_at')} BETWEEN ? AND ?`, R);
    const [[cs]] = await query(`SELECT COUNT(*) AS n FROM exchange_cases WHERE ${IST('opened_at')} BETWEEN ? AND ?`, R);
    x.sessions = shown({}, who.learners, { count: num(se.sessions), ended: num(se.ended), avgMinutes: se.avgMin === null ? null : Math.round(num(se.avgMin) * 10) / 10, reportsPer100: pct(num(cs.n) * 100, num(se.sessions)) === null ? null : Math.round(((num(cs.n) * 100) / num(se.sessions)) * 10) / 10 });
    x.avgRating = shown({}, rt.learners, { rating: rt.r === null ? null : Math.round(num(rt.r) * 10) / 10 });
    x.reportsPer100 = x.sessions.reportsPer100;
  } catch (e) { if (e?.code !== 'ER_NO_SUCH_TABLE') throw e; }
  out.exchange = x;
  return out;
}

export function mount(router, deps) {
  const { adminGate, learningAdminOn } = deps;
  router.get('/learning/analytics', adminGate, learningAdminOn, wrap(async (req, res) => {
    res.json(await buildAnalytics(readFilters(req.query)));
  }));
}

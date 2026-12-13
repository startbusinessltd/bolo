// Missed days and catch-up (contract 7.8), pause and resume (7.10). The numbers (welcome-back minutes, pause after 8 days, compress and absorb limits)
// come from the rules file and the program file (G8). Nothing here shames the learner: a miss is a date change, never a mark.
//   level 0  on time          level 1  one day behind (automatic recap)        level 2  2-3 days (welcome-back, choose A or B)
//   level 3  4-7 days (welcome-back + mini check)                              level 4  8 or more (also pause or a longer path)
// Reading (GET) never writes. The one-day settle (settleBehind) runs when the learner starts a day.
import { all, one, query, toJson, tx, fromJson } from '../repo/db.js';
import { addDays, daysBetween, istDay, now } from '../clock.js';
import { HttpError, PROGRAMS } from './common.js';
import { loadEnrollment, sha, dayStr, unitsOfRelease } from './ctx6.js';
import { indexUnits, itemKeyOf } from './blocks.js';
import { revisionRows } from './revision.js';

const at = () => new Date(now());
/** Where the levels start (7.8 names them; the rules file has only the 8-day number). */
const DAYS_MINI = 4;            // 4 or more days behind: a mini check too (level 3)
const LEVEL_MINI = 3;

export function levelOf(behind, rules) {
  if (behind <= 0) return 0;
  if (behind === 1) return 1;
  if (behind >= rules.catchup.pauseAfterDays) return 4;
  return behind >= DAYS_MINI ? LEVEL_MINI : 2;
}
const LONGER = { p20: ['p30', 'p45'], p30: ['p45'], p45: [] };

const adj = (t, enrollmentId, a) => t.query('INSERT INTO plan_adjustments (enrollment_id, day_id, seq, rule_key, reason_code, msg_key, msg_params, before_state, after_state, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
  [enrollmentId, a.dayId ?? null, a.seq ?? null, a.ruleKey, String(a.reason).slice(0, 40), a.msgKey, toJson(a.params ?? null), toJson(a.before ?? null), toJson(a.after ?? null), at()]);
export const writeAdjustment = adj;

/** Item keys '<UNIT>.<id>' of the new items of a day card (resolved through the units of the release). */
export async function cardItemKeys(ctx, card) {
  if (!card) return [];
  const units = await unitsOfRelease(ctx.rel, ctx.lang, (card.unitRefs || []).map((r) => r.unit));
  const idx = indexUnits(units);
  const ids = [...(card.vocabPhrases?.newItemIds || []), ...(card.vocabPhrases?.exposureItemIds || [])];
  return ids.map((id) => (idx.items.has(id) ? itemKeyOf(idx.items.get(id).unit, id) : null)).filter(Boolean);
}

// ---------------------------------------------------------------- automatic settle (behind = 1) and expiry of unused extra rows
/**
 * Called when the learner opens the plan. Extra rows (welcome-back, mini check) whose day has passed expire quietly. When exactly one program day is
 * behind it becomes `missed` and the next planned day gets a recap (5 minutes, 10 when many items are weak). End date unchanged.
 * Returns { behind } (the count BEFORE settling, so the screen can say "you missed 1 day").
 */
export async function settleBehind(mobile, id) {
  const e = await one("SELECT * FROM enrollments WHERE id = ? AND mobile = ? AND status = 'active'", [id, mobile]);
  if (!e) return { behind: 0 };
  const today = istDay();
  await query("UPDATE enrollment_days SET state = 'missed', note_key = 'expired', version = version + 1, updated_at = ? WHERE enrollment_id = ? AND kind IN ('welcome_back','mini_assessment') AND state = 'planned' AND planned_on < ?", [at(), id, today]);
  const behindRows = await all("SELECT id, seq, day_no FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'planned' AND planned_on < ? ORDER BY seq", [id, today]);
  if (behindRows.length !== 1) return { behind: behindRows.length };
  const ctx = await loadEnrollment(mobile, id);
  const missed = behindRows[0];
  const card = ctx.cards.find((c) => c.day === missed.day_no) || null;
  const keys = (await cardItemKeys(ctx, card)).slice(0, 5);
  const weak = (await revisionRows(mobile, ctx.lang)).filter((r) => r.strength < ctx.rules.rules.R2.masteryBelow).length;
  await tx(async (t) => {
    const [[row]] = await t.query('SELECT id, state, planned_on FROM enrollment_days WHERE id = ? FOR UPDATE', [missed.id]);
    if (row.state !== 'planned') return;
    await t.query("UPDATE enrollment_days SET state = 'missed', note_key = 'missed_one', version = version + 1, updated_at = ? WHERE id = ?", [at(), missed.id]);
    const [[next]] = await t.query("SELECT id, seq, state, plan FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'planned' AND seq > ? ORDER BY seq LIMIT 1 FOR UPDATE", [id, missed.seq]);
    if (next && !next.plan) {
      await t.query('UPDATE enrollment_days SET plan = ?, updated_at = ? WHERE id = ?', [toJson({ recap: { itemIds: keys, weakCount: weak, fromSeq: missed.seq } }), at(), next.id]);
    }
    await adj(t, id, { dayId: next?.id, seq: next?.seq, ruleKey: 'CATCHUP', reason: 'one_day_missed', msgKey: 'learning.adj.missed', params: { seq: missed.seq, dayNo: missed.day_no, weak }, before: { state: 'planned' }, after: { state: 'missed' } });
  });
  return { behind: 1 };
}

// ---------------------------------------------------------------- the plan of one option (pure)
/**
 * PURE. rows = planned program rows [{ id, seq, day_no, day_type, planned_on }] in seq order, behind = how many are dated before today, level,
 * option 'A'|'B', program config, cards, absorbedDays, oldEnd. Returns { insert, insertSeq, merged:[{aId,bId}], absorbed:[id], absorbTargetId, redate:[{id, from, to}],
 * newEnd, extension, compressed, shortBy }.
 */
export function planOption({ rows, behind, level, option, program, cards, absorbedDays, oldEnd, today }) {
  const cardOf = (d) => cards.find((c) => c.day === d) || null;
  const isMilestone = (r) => !!cardOf(r.day_no)?.milestone;
  const isLesson = (r) => r.day_type === 'LESSON' && !isMilestone(r);
  const cu = program.catchup || {};
  let merged = []; let absorbed = []; let absorbTargetId = null;
  if (option === 'B' && cu.optionB === 'lighter') {
    const pairs = [];
    for (let i = 0; i + 1 < rows.length && pairs.length < (cu.compressMax || 0);) {
      const a = rows[i]; const b = rows[i + 1];
      const after = cardOf(b.day_no + 1);
      if (b.day_no === a.day_no + 1 && isLesson(a) && isLesson(b) && !after?.milestone) { pairs.push({ aId: a.id, bId: b.id }); i += 2; } else i += 1;
    }
    merged = pairs.slice(0, Math.min(behind, pairs.length));
  } else if (option === 'B' && cu.optionB === 'absorb') {
    const eligible = rows.slice(0, behind).filter(isLesson);
    const cap = Math.max(0, (cu.absorbCapacity || 0) - (absorbedDays || 0));
    const reviewDays = new Set([...(program.weeklyReviewDays || []), ...(cu.dayAbsorbs ? [cu.dayAbsorbs] : [])]);
    let take = eligible.slice(0, cap);
    if (take.length) {
      const lastSeq = take[take.length - 1].seq;
      const target = rows.find((r) => r.seq > lastSeq && reviewDays.has(r.day_no));
      if (target) { absorbTargetId = target.id; absorbed = take.map((r) => r.id); } else take = [];
    }
  }
  const gone = new Set([...merged.map((m) => m.aId), ...absorbed]);
  const remaining = rows.filter((r) => !gone.has(r.id));
  const insert = level >= 2 ? (level >= LEVEL_MINI ? 2 : 1) : 0;
  const stillBehind = remaining.some((r) => dayStr(r.planned_on) < today);
  const redate = [];
  if (stillBehind) remaining.forEach((r, i) => redate.push({ id: r.id, from: dayStr(r.planned_on), to: addDays(today, 1 + i) }));
  const dates = remaining.map((r) => redate.find((x) => x.id === r.id)?.to || dayStr(r.planned_on));
  const newEnd = dates.length ? dates.sort().at(-1) : oldEnd;
  const compressed = merged.length + absorbed.length;
  return { insert, insertSeq: rows[0]?.seq ?? null, merged, absorbed, absorbTargetId, redate, newEnd, extension: Math.max(0, daysBetween(oldEnd, newEnd)), compressed, shortBy: option === 'B' ? Math.max(0, behind - compressed) : 0 };
}

async function plannedRows(id) {
  return all("SELECT id, seq, day_no, day_type, planned_on FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'planned' ORDER BY seq", [id]);
}

// ---------------------------------------------------------------- GET catchup
function optionsOf(c, rows, behind, level, today) {
  const { e, program, cards, rules } = c;
  const oldEnd = dayStr(e.planned_end);
  const base = { rows, behind, level, program, cards, absorbedDays: e.absorbed_days, oldEnd, today };
  const out = [];
  const view = (id, p, note, extra = {}) => ({
    id, endDate: p ? p.newEnd : null,
    changes: p ? [
      ...(p.insert ? [{ seq: p.insertSeq, from: null, to: today, kind: 'welcome_back' }, ...(p.insert > 1 ? [{ seq: p.insertSeq, from: null, to: today, kind: 'mini_assessment' }] : [])] : []),
      ...p.merged.map((m) => ({ seq: rows.find((r) => r.id === m.aId).seq, from: dayStr(rows.find((r) => r.id === m.aId).planned_on), to: 'merged' })),
      ...p.absorbed.map((i) => ({ seq: rows.find((r) => r.id === i).seq, from: dayStr(rows.find((r) => r.id === i).planned_on), to: 'absorbed' })),
      ...p.redate.map((r) => ({ seq: rows.find((x) => x.id === r.id).seq, from: r.from, to: r.to })),
    ] : [],
    note, ...extra,
  });
  const A = planOption({ ...base, option: 'A' });
  out.push(view('A', A, 'learning.catchup.noteA', { extensionDays: A.extension }));
  if (program.catchup?.optionB) {
    const B = planOption({ ...base, option: 'B' });
    out.push(view('B', B, B.compressed === 0 ? 'learning.catchup.noteBNone' : (B.shortBy > 0 ? 'learning.catchup.noteBPart' : 'learning.catchup.noteB'),
      { mode: program.catchup.optionB, compressed: B.compressed, shortBy: B.shortBy, extensionDays: B.extension }));
  }
  if (level >= 4) {
    out.push({ id: 'PAUSE', endDate: null, changes: [], note: 'learning.catchup.notePause' });
    if (LONGER[e.program_code]?.length) out.push({ id: 'SWITCH', endDate: null, changes: [], note: 'learning.catchup.noteSwitch', programs: LONGER[e.program_code] });
  }
  return out;
}
async function stateHash(c, today) {
  const rows = await all('SELECT id, seq, state, planned_on, kind FROM enrollment_days WHERE enrollment_id = ? ORDER BY seq', [c.e.id]);
  return sha({ v: c.e.version, today, ab: c.e.absorbed_days, st: c.e.status, rows: rows.map((r) => [r.id, r.seq, r.state, dayStr(r.planned_on), r.kind]) });
}

/** GET /api/enrollments/:id/catchup */
export async function catchupView(mobile, id) {
  const c = await loadEnrollment(mobile, id);
  const today = istDay();
  const rows = await plannedRows(id);
  const behind = c.e.status === 'active' ? rows.filter((r) => dayStr(r.planned_on) < today).length : 0;
  const level = levelOf(behind, c.rules);
  const wb = level >= 2 ? await one("SELECT seq FROM enrollment_days WHERE enrollment_id = ? AND kind = 'welcome_back' AND state IN ('planned','in_progress') ORDER BY seq LIMIT 1", [id]) : null;
  return {
    behind, level, welcomeBack: level >= 2 ? { rowSeq: wb ? wb.seq : rows[0]?.seq ?? null, created: !!wb } : null, miniAssessmentRequired: level >= LEVEL_MINI,
    options: level >= 2 ? optionsOf(c, rows, behind, level, today) : [], previewHash: await stateHash(c, today),
  };
}

// ---------------------------------------------------------------- inserting extra rows (welcome-back, mini check)
/** Makes room at `atSeq` and inserts rows [{ kind, dayType, note }] dated `date`. Returns the new seqs. Seqs after the insert are renumbered (descending, unique key safe). */
export async function insertExtraRows(t, enrollmentId, atSeq, specs, date) {
  const n = specs.length;
  await t.query('UPDATE enrollment_days SET seq = seq + ? WHERE enrollment_id = ? AND seq >= ? ORDER BY seq DESC', [n, enrollmentId, atSeq]);
  const ts = at(); const seqs = [];
  for (let i = 0; i < n; i++) {
    const s = specs[i]; seqs.push(atSeq + i);
    await t.query("INSERT INTO enrollment_days (enrollment_id, seq, day_no, kind, day_type, state, planned_on, note_key, version, created_at, updated_at) VALUES (?,?,NULL,?,?,'planned',?,?,1,?,?)",
      [enrollmentId, atSeq + i, s.kind, s.dayType, date, s.note || s.kind, ts, ts]);
  }
  return seqs;
}
export const EXTRA_SPECS = {
  welcome: { kind: 'welcome_back', dayType: 'WELCOME_BACK', note: 'welcome_back' },
  mini: { kind: 'mini_assessment', dayType: 'MINI_ASSESSMENT', note: 'mini_check' },
};

// ---------------------------------------------------------------- POST catchup
export async function chooseCatchup(mobile, id, option, previewHash, deps = {}) {
  const view = await catchupView(mobile, id);
  if (view.previewHash !== previewHash) throw new HttpError(409, 'STALE_PREVIEW', { previewHash: view.previewHash });
  if (!view.options.some((o) => o.id === option)) throw new HttpError(409, 'OPTION_NOT_OFFERED');
  let result;
  if (option === 'PAUSE') result = { ok: true, ...(await pauseEnrollment(mobile, id)), changes: [] };
  else if (option === 'SWITCH') result = { ok: true, next: 'switch', plannedEnd: null, changes: [] };
  else result = await applyOption(mobile, id, option, view);
  try { deps.track?.('program_catchup', { option: option.toLowerCase() }, { mobile }); } catch { /* events never break a request */ }
  try { (await import('../signals.js')).record(mobile, 'program', 'catchup_chosen', { level: view.level }); } catch { /* signals never break a request */ }
  return result;
}

async function applyOption(mobile, id, option, view) {
  const c = await loadEnrollment(mobile, id);
  const today = istDay();
  // item keys for absorbed rows are resolved before the transaction (units are read from the release)
  const preRows = await plannedRows(id);
  const keysByRow = new Map();
  if (c.program.catchup?.optionB === 'absorb' && option === 'B') {
    for (const r of preRows.slice(0, view.behind)) keysByRow.set(r.id, await cardItemKeys(c, c.cards.find((x) => x.day === r.day_no)));
  }
  return tx(async (t) => {
    const [[e]] = await t.query('SELECT * FROM enrollments WHERE id = ? AND mobile = ? FOR UPDATE', [id, mobile]);
    if (!e || e.status !== 'active' || e.version !== c.e.version) throw new HttpError(409, 'STALE_PREVIEW');
    const [rows] = await t.query("SELECT id, seq, day_no, day_type, planned_on FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'planned' ORDER BY seq FOR UPDATE", [id]);
    const behind = rows.filter((r) => dayStr(r.planned_on) < today).length;
    const level = levelOf(behind, c.rules);
    const p = planOption({ rows, behind, level, option, program: c.program, cards: c.cards, absorbedDays: e.absorbed_days, oldEnd: dayStr(e.planned_end), today });
    const ts = at();
    if (p.insert) await insertExtraRows(t, id, p.insertSeq, [EXTRA_SPECS.welcome, ...(p.insert > 1 ? [EXTRA_SPECS.mini] : [])], today);
    for (const m of p.merged) {
      const [[b]] = await t.query('SELECT seq FROM enrollment_days WHERE id = ?', [m.bId]);
      await t.query("UPDATE enrollment_days SET state = 'merged', note_key = 'merged', merged_with_seq = ?, version = version + 1, updated_at = ? WHERE id = ?", [b.seq, ts, m.aId]);
      await t.query("UPDATE enrollment_days SET note_key = 'merged_pair', version = version + 1, updated_at = ? WHERE id = ?", [ts, m.bId]);
    }
    if (p.absorbed.length) {
      const keys = [];
      for (const aid of p.absorbed) { await t.query("UPDATE enrollment_days SET state = 'absorbed', note_key = 'absorbed', version = version + 1, updated_at = ? WHERE id = ?", [ts, aid]); keys.push(...(keysByRow.get(aid) || [])); }
      const [[tg]] = await t.query('SELECT plan FROM enrollment_days WHERE id = ?', [p.absorbTargetId]);
      const plan = fromJson(tg.plan) || {};
      plan.absorbKeys = [...new Set([...(plan.absorbKeys || []), ...keys])];
      await t.query('UPDATE enrollment_days SET plan = ?, updated_at = ? WHERE id = ?', [toJson(plan), ts, p.absorbTargetId]);
    }
    for (const r of p.redate) await t.query('UPDATE enrollment_days SET planned_on = ?, updated_at = ? WHERE id = ?', [r.to, ts, r.id]);
    const [[last]] = await t.query('SELECT MAX(planned_on) AS m FROM enrollment_days WHERE enrollment_id = ? AND state NOT IN (\'missed\',\'merged\',\'absorbed\')', [id]);
    const end = dayStr(last.m || e.planned_end);
    const ext = Math.max(0, daysBetween(dayStr(e.planned_end), end));
    await t.query('UPDATE enrollments SET planned_end = ?, extension_days = extension_days + ?, absorbed_days = absorbed_days + ?, version = version + 1, updated_at = ? WHERE id = ?', [end, ext, p.absorbed.length, ts, id]);
    await adj(t, id, { ruleKey: 'CATCHUP', reason: `option_${option}`, msgKey: `learning.adj.catchup${option}`, params: { behind, level, option, merged: p.merged.length, absorbed: p.absorbed.length }, before: { plannedEnd: dayStr(e.planned_end) }, after: { plannedEnd: end, extensionDays: ext } });
    return { ok: true, plannedEnd: end, changes: view.options.find((o) => o.id === option)?.changes || [] };
  });
}

// ---------------------------------------------------------------- pause and resume (7.10)
export async function pauseEnrollment(mobile, id) {
  return tx(async (t) => {
    const [[e]] = await t.query('SELECT * FROM enrollments WHERE id = ? AND mobile = ? FOR UPDATE', [id, mobile]);
    if (!e) throw new HttpError(404, 'NOT_FOUND');
    if (e.status === 'paused') return { status: 'paused', plannedEnd: dayStr(e.planned_end) };
    if (e.status !== 'active') throw new HttpError(409, 'NOT_ACTIVE');
    const ts = at();
    await t.query("UPDATE enrollments SET status = 'paused', paused_at = ?, version = version + 1, updated_at = ? WHERE id = ?", [ts, ts, id]);
    await adj(t, id, { ruleKey: 'CATCHUP', reason: 'paused', msgKey: 'learning.adj.paused', params: { on: istDay() } });
    return { status: 'paused', plannedEnd: dayStr(e.planned_end) };
  });
}

export async function resumeEnrollment(mobile, id) {
  const c = await loadEnrollment(mobile, id);
  return tx(async (t) => {
    const [[e]] = await t.query('SELECT * FROM enrollments WHERE id = ? AND mobile = ? FOR UPDATE', [id, mobile]);
    if (e.status === 'active') return { status: 'active', plannedEnd: dayStr(e.planned_end) };
    if (e.status !== 'paused') throw new HttpError(409, 'NOT_PAUSED');
    const today = istDay();
    const pausedDays = Math.max(0, daysBetween(istDay(new Date(e.paused_at).getTime()), today));
    const [rows] = await t.query("SELECT id, seq FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'planned' ORDER BY seq FOR UPDATE", [id]);
    const long = pausedDays > c.rules.catchup.pauseAfterDays;
    if (long && rows.length) await insertExtraRows(t, id, rows[0].seq, [EXTRA_SPECS.welcome, EXTRA_SPECS.mini], today);
    const ts = at();
    for (let i = 0; i < rows.length; i++) await t.query('UPDATE enrollment_days SET planned_on = ?, updated_at = ? WHERE id = ?', [addDays(today, (long ? 1 : 0) + i), ts, rows[i].id]);
    const [[last]] = await t.query('SELECT MAX(planned_on) AS m FROM enrollment_days WHERE enrollment_id = ?', [id]);
    const end = dayStr(last.m || e.planned_end);
    await t.query("UPDATE enrollments SET status = 'active', paused_at = NULL, planned_end = ?, extension_days = extension_days + ?, version = version + 1, updated_at = ? WHERE id = ?", [end, pausedDays, ts, id]);
    await adj(t, id, { ruleKey: 'CATCHUP', reason: 'resumed', msgKey: 'learning.adj.resumed', params: { pausedDays, welcomeBack: long }, before: { plannedEnd: dayStr(e.planned_end) }, after: { plannedEnd: end } });
    return { status: 'active', plannedEnd: end, pausedDays, welcomeBack: long };
  });
}

export async function stopEnrollment(mobile, id, reason) {
  return tx(async (t) => {
    const [[e]] = await t.query('SELECT * FROM enrollments WHERE id = ? AND mobile = ? FOR UPDATE', [id, mobile]);
    if (!e) throw new HttpError(404, 'NOT_FOUND');
    if (e.status === 'stopped') return { status: 'stopped' };
    if (!['active', 'paused'].includes(e.status)) throw new HttpError(409, 'NOT_ACTIVE');
    const ts = at();
    await t.query("UPDATE enrollments SET status = 'stopped', version = version + 1, updated_at = ? WHERE id = ?", [ts, id]);
    await adj(t, id, { ruleKey: 'CATCHUP', reason: /^[a-z_]{1,30}$/.test(reason || '') ? `stopped_${reason}`.slice(0, 40) : 'stopped', msgKey: 'learning.adj.stopped' });
    return { status: 'stopped' };
  });
}
export { PROGRAMS };

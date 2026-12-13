// Level system, server side (contract docs/features/level-progression-CONTRACT.md): backfill, the levels view, the locks of the day routes, the level
// checkpoint and the revision after a failed one. Everything here is used only when LEVELS_ON is on. Every read is by enrollment id of the signed-in
// learner (loadEnrollment answers 404 for anyone else's).
import { all, fromJson, one, query, toJson, tx } from '../repo/db.js';
import { learnerLangs } from '../../applang.js';
import { now } from '../clock.js';
import { startAssessment, submitAssessment } from '../programs/assessment.js';
import { loadEnrollment, primaryUnits, unitsOfRelease } from '../programs/ctx6.js';
import { indexUnits, itemKeyOf, TUTOR_BLOCKS } from '../programs/blocks.js';
import { HttpError, lText } from '../programs/common.js';
import { passPctOf } from './config.js';
import { blockMet, evaluateLevel, SPEAK_KEYS } from './evaluate.js';
import { levelCount, levelName, levelOfDay, DAYS_PER_LEVEL, SKILL_LABELS } from './mapping.js';

const at = () => new Date(now());
const ITEMS_PER_UNIT = 4;
const ITEMS_MAX = 8;
const countOf = (e) => levelCount(e.days_total);
const msKey = (e, n) => (n === countOf(e) ? 'final' : `level-${n}`);
const programKeys = (program) => (program.blocks || []).map((b) => b.key);
const levelRows = async (id) => (await all('SELECT * FROM level_progress WHERE enrollment_id = ? ORDER BY level_no', [id]));

// ---------------------------------------------------------------- rows and backfill
/**
 * The level rows of an enrollment, written on the first read (idempotent). From level 1: a level whose five lesson days are all done or credited,
 * with at least one really done (credit alone is never enough: the checkpoint is never credited) and no milestone check inside it below target, is
 * passed / migrated without a score. The first level not passed is current, the rest locked.
 */
export async function ensureRows(e) {
  const n = countOf(e);
  let rows = await levelRows(e.id);
  if (rows.length >= n) return rows;
  await tx(async (t) => {
    await t.query('SELECT id FROM enrollments WHERE id = ? FOR UPDATE', [e.id]);
    const [[has]] = await t.query('SELECT COUNT(*) AS n FROM level_progress WHERE enrollment_id = ?', [e.id]);
    if (Number(has.n) >= n) return;
    const [days] = await t.query("SELECT day_no, state FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program'", [e.id]);
    const [below] = await t.query("SELECT day_no FROM enrollment_gates WHERE enrollment_id = ? AND status = 'below'", [e.id]);
    const ts = at(); let open = true;
    for (let lv = 1; lv <= n; lv++) {
      const mine = days.filter((d) => levelOfDay(d.day_no) === lv);
      const migrated = open && mine.length > 0 && mine.every((d) => ['done', 'credited'].includes(d.state)) && mine.some((d) => d.state === 'done') && !below.some((g) => levelOfDay(g.day_no) === lv);
      const status = migrated ? 'passed' : (open ? 'current' : 'locked');
      if (!migrated) open = false;
      await t.query('INSERT IGNORE INTO level_progress (enrollment_id, level_no, status, attempts, source, passed_at, updated_at) VALUES (?,?,?,0,?,?,?)', [e.id, lv, status, migrated ? 'migrated' : 'earned', migrated ? ts : null, ts]);
    }
  });
  rows = await levelRows(e.id);
  return rows;
}

/** The lesson days of the levels with their blocks: { levelNo: [{ seq, dayNo, state, blocks: [{ key, state, m }] }] }. */
async function daysByLevel(enrollmentId) {
  const days = await all("SELECT id, seq, day_no, state FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' ORDER BY day_no", [enrollmentId]);
  const blocks = days.length ? await all('SELECT day_id, block_key, state, metrics FROM day_blocks WHERE day_id IN (?) ORDER BY day_id, position', [days.map((d) => d.id)]) : [];
  const out = {};
  for (const d of days) {
    (out[levelOfDay(d.day_no)] ||= []).push({ seq: d.seq, dayNo: d.day_no, state: d.state, blocks: blocks.filter((b) => b.day_id === d.id).map((b) => ({ key: b.block_key, state: b.state, m: fromJson(b.metrics) || {} })) });
  }
  return out;
}

// ---------------------------------------------------------------- locks of the day routes
/** The level of a day row. Extra rows (welcome-back, mini check, repair) belong to the level of the lesson day after them, else before them. */
async function levelOfRow(enrollmentId, d) {
  if (d.day_no) return levelOfDay(d.day_no);
  const next = await one("SELECT day_no FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND seq > ? ORDER BY seq LIMIT 1", [enrollmentId, d.seq]);
  const near = next || await one("SELECT day_no FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND seq < ? ORDER BY seq DESC LIMIT 1", [enrollmentId, d.seq]);
  return near ? levelOfDay(near.day_no) : 1;
}
/** 403 LEVEL_LOCKED {level} when the day belongs to a level that is not open yet. Call after the ownership check, before any content. */
export async function assertDayOpen(e, d) {
  const rows = await ensureRows(e);
  const level = await levelOfRow(e.id, d);
  if (rows.find((r) => r.level_no === level)?.status === 'locked') throw new HttpError(403, 'LEVEL_LOCKED', { level });
}

const revisionOpen = (row) => { const r = fromJson(row?.revision); return !!r && !r.completedAt; };
/**
 * May a finished, skipped or deferred block be opened again? Yes when it does not meet its requirement yet, and (speaking / roleplay) while the
 * level's revision waits for its tutor talk. `block` = the day_blocks row.
 */
export async function mayReopen(enrollmentId, d, block) {
  if (['skipped', 'deferred'].includes(block.state)) return true;
  if (block.state !== 'done') return false;
  if (!blockMet({ key: block.block_key, state: block.state, m: fromJson(block.metrics) || {} })) return true;
  if (!TUTOR_BLOCKS.includes(block.block_key)) return false;
  const level = await levelOfRow(enrollmentId, d);
  return revisionOpen(await one('SELECT revision FROM level_progress WHERE enrollment_id = ? AND level_no = ?', [enrollmentId, level]));
}

/** One real tutor answer in a level with an open revision is the revision talk. */
export async function noteTalk(enrollmentId, d) {
  const level = await levelOfRow(enrollmentId, d);
  await tx(async (t) => {
    const [[row]] = await t.query('SELECT revision FROM level_progress WHERE enrollment_id = ? AND level_no = ? FOR UPDATE', [enrollmentId, level]);
    const r = fromJson(row?.revision);
    if (!r || r.completedAt || r.talk) return;
    r.talk = true;
    await t.query('UPDATE level_progress SET revision = ?, updated_at = ? WHERE enrollment_id = ? AND level_no = ?', [toJson(r), at(), enrollmentId, level]);
  });
}

// ---------------------------------------------------------------- revision after a failed checkpoint
/** The units of the level's lesson days (all cards of those days). */
const levelCards = (c, n) => c.cards.filter((x) => levelOfDay(x.day) === n);
async function unitIndex(c, codes) { return indexUnits(await unitsOfRelease(c.rel, c.lang, codes)); }

/** The review items of a new revision: words of the weak units (else of the level's units), put into the learner's revision list so the review route works. */
async function buildItems(c, n, rev) {
  const cards = levelCards(c, n);
  const own = primaryUnits(cards, 0, c.e.days_total);
  const units = rev.units.length ? rev.units : own;
  const idx = await unitIndex(c, [...units, ...cards.flatMap((x) => (x.unitRefs || []).map((r) => r.unit))]);
  const taught = (id) => idx.items.get(id) && idx.items.get(id).item.taught !== false;
  const fromCards = cards.flatMap((x) => [...(x.vocabPhrases?.newItemIds || []), ...(x.vocabPhrases?.exposureItemIds || [])]).filter(taught);
  const picked = [];
  for (const unit of units) {
    let ids = fromCards.filter((id) => idx.items.get(id).unit === unit);
    if (!ids.length) ids = [...idx.items.keys()].filter((id) => idx.items.get(id).unit === unit && taught(id));
    picked.push(...[...new Set(ids)].slice(0, ITEMS_PER_UNIT));
  }
  const items = []; const ts = at(); const nowMs = now();
  for (const id of picked.slice(0, ITEMS_MAX)) {
    const { unit, item } = idx.items.get(id); const key = itemKeyOf(unit, id).slice(0, 80);
    await query('INSERT INTO revision_items (mobile, lang, item_key, unit_code, item_type, s, d, reps, lapses, last_ms, due_ms, state, ladder_step, strength, source, created_at, updated_at) VALUES (?,?,?,?,?,0,0,0,0,0,?,0,0,0,?,?,?) ON DUPLICATE KEY UPDATE due_ms = LEAST(due_ms, VALUES(due_ms))',
      [c.mobile, c.lang, key, unit, item.type === 'phrase' ? 'phrase' : 'word', nowMs, 'program', ts, ts]);
    const row = await one('SELECT reps FROM revision_items WHERE mobile = ? AND lang = ? AND item_key = ?', [c.mobile, c.lang, key]);
    items.push({ itemKey: key, reps: Number(row?.reps || 0) });
  }
  return items;
}

/**
 * The state of a level's revision, or null when there is none. Done = every listed item reviewed again since the fail and recalled (grade 2 or more on
 * its last review), and one tutor talk (when a day of the level has a speaking or roleplay block to talk in). Completion is stored once.
 */
async function revisionState(c, row, days) {
  const r = fromJson(row.revision);
  if (!r) return null;
  if (!r.items) {                                                   // first read after the fail: build the list once
    const items = await buildItems(c, row.level_no, r);
    await tx(async (t) => {
      const [[cur]] = await t.query('SELECT revision FROM level_progress WHERE enrollment_id = ? AND level_no = ? FOR UPDATE', [c.e.id, row.level_no]);
      const v = fromJson(cur.revision);
      if (v && !v.items) { v.items = items; await t.query('UPDATE level_progress SET revision = ? WHERE enrollment_id = ? AND level_no = ?', [toJson(v), c.e.id, row.level_no]); }
      Object.assign(r, v);
    });
  }
  const keys = (r.items || []).map((x) => x.itemKey);
  const cur = keys.length ? await all('SELECT item_key, reps, state FROM revision_items WHERE mobile = ? AND lang = ? AND item_key IN (?)', [c.mobile, c.lang, keys]) : [];
  const items = (r.items || []).map((x) => { const v = cur.find((y) => y.item_key === x.itemKey); return { itemKey: x.itemKey, done: !!v && Number(v.reps) > x.reps && Number(v.state) === 2 }; });
  let talk = null;
  for (const key of SPEAK_KEYS) { const d = days.find((x) => x.blocks.some((b) => b.key === key)); if (d) { talk = { seq: d.seq, block: key }; break; } }
  const talkDone = !talk || !!r.talk;
  let complete = !!r.completedAt;
  if (!complete && talkDone && items.every((x) => x.done)) {
    complete = true;
    r.completedAt = at().toISOString();
    await query('UPDATE level_progress SET revision = ?, updated_at = ? WHERE enrollment_id = ? AND level_no = ?', [toJson(r), at(), c.e.id, row.level_no]);
  }
  return { items: complete ? items.map((x) => ({ ...x, done: true })) : items, talk, talkDone, complete, units: r.units || [], skills: r.skills || [] };
}

/** The revision as the screens get it: text and meaning of the items, the talk, the weak list. */
async function revisionView(c, state, ui) {
  if (!state) return { weak: [], revision: null };
  const units = [...new Set([...state.units, ...state.items.map((x) => x.itemKey.split('.')[0])])];
  const idx = await unitIndex(c, units);
  const weak = [
    ...state.units.map((u) => ({ kind: 'topic', key: u, label: lText(idx.units[u]?.title, ui) || u })),
    ...state.skills.map((s) => ({ kind: 'skill', key: s, label: SKILL_LABELS[s]?.[ui] || s })),
  ];
  const items = state.items.map((x) => {
    const item = idx.items.get(x.itemKey.slice(x.itemKey.indexOf('.') + 1))?.item;
    return { itemKey: x.itemKey, text: item?.text ?? null, meaning: item ? (item.meanings?.[c.explain] ?? item.meanings?.hi ?? null) : null, done: x.done };
  });
  return { weak, revision: { items, talk: state.talk, talkDone: state.talkDone, complete: state.complete } };
}

// ---------------------------------------------------------------- GET levels
function nextOf(levels, keyOrder) {
  const l = levels.find((x) => x.status === 'current');
  if (!l) return { type: 'done', level: levels.length };
  if (l.revision && !l.revision.complete) {
    const item = l.revision.items.find((x) => !x.done);
    const talk = l.revision.talk;
    return { type: 'revision', level: l.n, ...(talk ? { seq: talk.seq, block: talk.block } : {}), ...(item ? { itemKey: item.itemKey } : {}) };
  }
  if (l._pending.length) {
    const first = [...l._pending].sort((a, b) => a.seq - b.seq || keyOrder.indexOf(a.key) - keyOrder.indexOf(b.key))[0];
    return { type: 'block', level: l.n, seq: first.seq, block: first.key };
  }
  return { type: 'checkpoint', level: l.n, seq: l.days[l.days.length - 1]?.seq ?? null };
}

export async function levelsView(mobile, id, reqLangs) {
  const c = await loadEnrollment(mobile, id);
  const { ui } = await learnerLangs(mobile, reqLangs);
  const rows = await ensureRows(c.e);
  const byLevel = await daysByLevel(id);
  const keys = programKeys(c.program);
  const levels = [];
  for (const row of rows) {
    const n = row.level_no; const passed = row.status === 'passed';
    const days = byLevel[n] || [];
    const ev = evaluateLevel(days, keys);
    const state = passed ? null : await revisionState(c, row, days);
    const { weak, revision } = await revisionView(c, state, ui);
    const pending = passed ? { lessons: 0, speaking: 0, checkpoint: false } : { ...ev.pending, checkpoint: true };
    let check = 'ready';
    if (passed) check = 'passed';
    else if (row.status === 'locked') check = 'locked';
    else if (revision && !revision.complete) check = 'revision';
    else if (ev.pending.lessons || ev.pending.speaking) check = 'locked';
    const total = ev.total + 1;
    levels.push({
      n, ...levelName(c.e.program_code, n, ui), status: row.status,
      days: ev.days.map((d) => ({ seq: d.seq, dayNo: d.dayNo, title: lText(c.cards.find((x) => x.day === d.dayNo)?.title, ui), state: d.state, lessonsDone: passed || d.lessonsDone, speakingDone: passed || d.speakingDone })),
      progress: { done: passed ? total : ev.done, total },
      pending,
      checkpoint: { status: check, attempts: row.attempts, best: row.best_score ?? null, scores: fromJson(row.last_scores) },
      weak, revision, unverifiedSpeech: ev.unverified,
      passedAt: row.passed_at ? new Date(row.passed_at).toISOString() : null, source: passed ? row.source : null,
      _pending: passed ? [] : ev.pendingList,
    });
  }
  const next = nextOf(levels, keys);
  const current = levels.find((l) => l.status === 'current')?.n ?? levels.length;
  return { enrollmentId: id, program: c.e.program_code, passPct: passPctOf(c.e.program_code), current, levels: levels.map(({ _pending, ...l }) => l), next };
}

// ---------------------------------------------------------------- checkpoint
function levelRow(c, rows, n) {
  const row = rows.find((r) => r.level_no === n);
  if (!row) throw new HttpError(404, 'NOT_FOUND');
  return row;
}

export async function startCheckpoint(mobile, id, n) {
  const c = await loadEnrollment(mobile, id);
  const rows = await ensureRows(c.e);
  const row = levelRow(c, rows, n);
  if (row.status === 'locked') throw new HttpError(403, 'LEVEL_LOCKED', { level: n });
  if (row.status === 'passed') throw new HttpError(409, 'ALREADY_DONE');
  if (c.e.status === 'paused') throw new HttpError(409, 'PAUSED');
  if (c.e.status !== 'active') throw new HttpError(409, 'NOT_ACTIVE');
  const key = msKey(c.e, n); const last = key === 'final';
  const days = (await daysByLevel(id))[n] || [];
  const open = await one("SELECT id FROM assessments WHERE enrollment_id = ? AND milestone_key = ? AND status = 'in_progress' ORDER BY id DESC LIMIT 1", [id, key]);
  if (!open) {
    const ev = evaluateLevel(days, programKeys(c.program));
    if (ev.pending.lessons || ev.pending.speaking) throw new HttpError(409, 'REQUIREMENTS_PENDING', { pending: { ...ev.pending, checkpoint: true } });
    const state = await revisionState(c, row, days);
    if (state && !state.complete) throw new HttpError(409, 'REVISION_PENDING');
  }
  const composition = c.rules.assessment.checkpointSize[last ? 'final' : 'checkpoint'];
  if (!composition) throw new HttpError(422, 'CONTENT_NOT_READY');
  const units = primaryUnits(levelCards(c, n), 0, c.e.days_total);
  const prior = await all('SELECT id, items FROM assessments WHERE enrollment_id = ? AND milestone_key = ? ORDER BY id', [id, key]);
  const used = prior.flatMap((a) => fromJson(a.items) || []);
  const day = Math.min(n * DAYS_PER_LEVEL, c.e.days_total);
  const passPct = passPctOf(c.e.program_code);
  const plan = {
    enrollmentId: id, milestoneKey: key, attemptNo: Math.min(255, prior.length + 1), retestOf: prior.length ? prior[prior.length - 1].id : null, composition, maxMinutes: null,
    prefer: { units: last ? [] : units, avoidCodes: used.map((s) => s.code), avoidGroups: used.map((s) => s.group).filter(Boolean) },
    milestone: { key, day, kind: last ? 'final' : 'level', gateType: 'soft', required: {}, units, program: c.e.program_code, level: n, passPct },
  };
  const view = await startAssessment(mobile, { lang: c.e.target_lang, kind: last ? 'final' : 'checkpoint', plan });
  return { ...view, gate: { key, status: 'pending', attempts: row.attempts, type: 'soft' }, milestone: { key, kind: plan.milestone.kind, day }, level: n, passPct };
}

/** ctx = what submitAssessment needs from the route. Returns null when the usage check already answered. Safe to repeat. */
export async function submitCheckpoint(mobile, id, n, { assessmentId, rubricTexts, reqLangs }, ctx) {
  const c = await loadEnrollment(mobile, id);
  const rows = await ensureRows(c.e);
  levelRow(c, rows, n);
  const key = msKey(c.e, n);
  const a = assessmentId
    ? await one('SELECT id, targets FROM assessments WHERE id = ? AND mobile = ? AND enrollment_id = ? AND milestone_key = ?', [assessmentId, mobile, id, key])
    : await one("SELECT id, targets FROM assessments WHERE mobile = ? AND enrollment_id = ? AND milestone_key = ? AND status <> 'abandoned' ORDER BY id DESC LIMIT 1", [mobile, id, key]);
  if (!a || fromJson(a.targets)?.milestone?.level !== n) throw new HttpError(404, 'NOT_FOUND');
  const out = await submitAssessment(mobile, a.id, { rubricTexts }, ctx);
  if (out === null) return null;
  const view = await levelsView(mobile, id, reqLangs);
  const level = view.levels.find((l) => l.n === n);
  return { ...out, passed: out.passed, score: out.overall, passPct: fromJson(a.targets).milestone.passPct, scores: out.scores, weak: level.weak, revision: level.revision, next: view.next };
}

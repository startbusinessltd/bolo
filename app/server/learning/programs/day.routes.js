// Daily lesson routes (contract 7.3 to 7.6, 8.2): the day plan (planner R1 to R9), blocks, graded answers, the tutor turn, block and day completion,
// "why this lesson", tier switch. Mounted by the learning loader when PROGRAMS_ON is on (G3).
//   - Signed in, adult, validated input, rate limited per account; the account comes from the token only; another learner's enrollment = 404 (S5).
//   - The server decides the plan, grades every answer, and keeps no learner text (S3): spoken text is held in memory for the one rubric call.
//   - AI failure never gives a fake reply or a fake score (G6): the tutor turn answers `degraded` with an authored prompt; a failed rubric = `partial`.
import crypto from 'node:crypto';
import { all, fromJson, one, query, toJson, tx } from '../repo/db.js';
import { getProgram, getUnit, releaseById } from '../repo/content.js';
import { ensureProfile } from '../repo/learner.js';
import { getRules } from '../rules.js';
import { istDay, now } from '../clock.js';
import * as llmDefault from '../llm.js';
import * as signals from '../signals.js';
import { clarityOf } from '../../pron.js';
import {
  aggregateDay, blockSpoken, checkRubric, cleanErrors, countMoves, hesitationOf, itemStrength, masteryDay, recallScore, skillScore, soundFlags, spokenMeasures, weakFirst,
} from '../scoring.js';
import { rubricMessages } from '../prompts.js';
import { planDay } from './planner.js';
import { BLOCK_KEYS, TUTOR_BLOCKS, blockContent, dayContent, findExercise, gradeExercise, indexUnits, itemKeyOf, itemViews, splitKey, tutorTargets } from './blocks.js';
import { cleanHistory, runTutorTurn } from './tutor.js';
import { loadPatterns, recordPatterns } from '../learner/patterns.js';
import { applyDaySkills } from '../learner/skills.js';
import { applyMastery } from '../learner/mastery.js';
import { loadCards } from './roadmap.js';
import { HttpError, idOf, intIn, lText, mobileOf, wrap } from './common.js';
import { completeExtraDay, extraDayPlan, lightenMerged } from './extra-days.js';
import { startMini } from './milestones.js';
import { settleBehind } from './catchup.js';
import { dayStr } from './ctx6.js';
import { applyReviews, touchLapseTx } from './revision.js';
import { journeyDay, journeyItem, xpTodayOf, zeroReward } from '../../progress.js';
import { levelsOn } from '../levels/config.js';
import { blockMet } from '../levels/evaluate.js';
import { checkReceipt } from '../levels/receipt.js';
import { assertDayOpen, mayReopen, noteTalk } from '../levels/service.js';

const at = () => new Date(now());
const DAY_MS = 86400000;
const DUE_SLACK_MS = 15 * 60000;                 // "due" = due_ms <= now + 15 min (6.6)
const REQ_ID = /^[A-Za-z0-9_.:-]{6,40}$/;
const TIERS = ['support', 'core', 'stretch'];
const MEMORY_MS = 2 * 3600000;
const TURN_CACHE_MS = 10 * 60000;
const NEXT_DAYS_AFTER_CHECK = 2;                    // a below-target soft check (R10) and a mini check shape the warm-ups of the next two lesson days (7.7, 7.8)
const LIGHT_VOCAB = 4;                              // the 'lighter' merged day keeps 4 key vocabulary items of each day (7.8)
const STARTED = 'started';                         // day_blocks.state is VARCHAR(10): 'in_progress' (11) does not fit, so a block in progress is stored as 'started'
const MAX_TEXTS = 6;                              // contract 6.2: at most 6 responses per rubric call

// ---------------------------------------------------------------- caches of immutable content (a release never changes)
const unitCache = new Map(); const cardCache = new Map(); const programCache = new Map();
async function unitOf(code, version, lang) {
  const k = `${code}:${version}:${lang}`;
  if (unitCache.has(k)) return unitCache.get(k);
  const u = await getUnit(code, version, lang);
  if (u) unitCache.set(k, u.content);
  return u ? u.content : null;
}
async function cardsOf(rel, program, lang) {
  const k = `${program}:${rel.days_version}:${lang}`;
  if (!cardCache.has(k)) cardCache.set(k, await loadCards(program, rel.days_version, lang));
  return cardCache.get(k);
}
async function programOf(code, version) {
  const k = `${code}:${version}`;
  if (!programCache.has(k)) programCache.set(k, (await getProgram(code, version))?.config || null);
  return programCache.get(k);
}
export const clearDayCaches = () => { unitCache.clear(); cardCache.clear(); programCache.clear(); };

// ---------------------------------------------------------------- memory: learner text for the one rubric call (never stored in MySQL, S3) and turn replies
const texts = new Map(); const turnCache = new Map();
const sweep = () => {
  const t = Date.now();
  for (const [k, v] of texts) if (t - v.at > MEMORY_MS) texts.delete(k);
  for (const [k, v] of turnCache) if (t - v.at > TURN_CACHE_MS) turnCache.delete(k);
};
const holdText = (blockId, text) => { sweep(); const m = texts.get(blockId) || { at: Date.now(), list: [] }; m.list = [...m.list, String(text).slice(0, 600)].slice(-MAX_TEXTS); m.at = Date.now(); texts.set(blockId, m); };
const heldTexts = (blockId) => texts.get(blockId)?.list || [];
const forgetTexts = (blockId) => texts.delete(blockId);

// ---------------------------------------------------------------- loading
async function loadCtx(mobile, id, seq) {
  const e = await one('SELECT * FROM enrollments WHERE id = ? AND mobile = ?', [id, mobile]);
  if (!e) throw new HttpError(404, 'NOT_FOUND');
  const d = await one('SELECT * FROM enrollment_days WHERE enrollment_id = ? AND seq = ?', [id, seq]);
  if (!d) throw new HttpError(404, 'NOT_FOUND');
  const rel = await releaseById(e.release_id);
  const program = rel ? await programOf(e.program_code, rel.program_version) : null;
  if (!rel || !program) throw new HttpError(422, 'CONTENT_NOT_READY');
  const cards = await cardsOf(rel, e.program_code, e.target_lang);
  const card = d.day_no ? cards.find((c) => c.day === d.day_no) || null : null;
  const rules = (await getRules()).rules;
  return { mobile, e, d, rel, program, cards, card, rules, lang: e.target_lang, explain: e.explain_lang || 'hi' };
}
/** The unit files of the codes (versions of the learner's release), skipping codes the release does not have. */
async function unitsFor(ctx, codes) {
  const out = {};
  for (const code of new Set(codes)) {
    const ver = ctx.rel.units?.[code];
    if (!ver) continue;
    const u = await unitOf(code, ver, ctx.lang);
    if (u) out[code] = u;
  }
  return out;
}
const cardUnits = (card) => (card?.unitRefs || []).map((r) => r.unit);
const keysUnits = (keys) => (keys || []).map((k) => splitKey(k).unit).filter(Boolean);
const planKeys = (plan) => (plan?.blocks || []).flatMap((b) => [...(b.items || []), ...(b.flags?.revision || []), ...((b.flags?.microDrills || []).flatMap((m) => m.items))]);
const parsePlan = (d) => fromJson(d?.plan);
const blockRowView = (b) => ({ key: b.block_key, plannedMin: b.planned_min, tier: b.tier, state: b.state === STARTED ? 'in_progress' : b.state, scoreState: b.score_state });
const obj0 = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

// ---------------------------------------------------------------- locks (7.3 / 8.2)
async function behindCount(e, today) {
  if (e.status === 'paused') return 0;
  const r = await one("SELECT COUNT(*) AS n FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'planned' AND planned_on < ?", [e.id, today]);
  return Number(r?.n || 0);
}
/** null or { reason, gate? }: PAUSED, NOT_ACTIVE, NOT_A_LESSON, STAGE_LOCKED, CATCHUP_REQUIRED. Reading a day never needs a lock. */
async function lockOf(ctx, today) {
  const { e, d } = ctx;
  if (e.status === 'paused') return { reason: 'PAUSED' };
  if (e.status !== 'active') return { reason: 'NOT_ACTIVE' };
  if (!['program', 'welcome_back', 'repair', 'mini_assessment'].includes(d.kind)) return { reason: 'NOT_A_LESSON' };
  if (d.state !== 'planned') return null;
  if (levelsOn()) return null;                                                     // level plans: the level is the lock (no gate, no "behind")
  if (d.kind !== 'program') return null;                                          // extra rows (welcome-back, mini check, repair) are never behind and never locked by a gate
  const hard = await one("SELECT gate_key FROM enrollment_gates WHERE enrollment_id = ? AND gate_type = 'hard' AND status = 'below' AND day_no < ? LIMIT 1", [e.id, d.day_no || 0]);
  if (hard) return { reason: 'STAGE_LOCKED', gate: hard.gate_key };
  if ((await behindCount(e, today)) >= 2) return { reason: 'CATCHUP_REQUIRED' };
  return null;
}

// ---------------------------------------------------------------- planning: gather the learner state, run the pure planner
async function gather(ctx, { minutesToday, tierChoice }) {
  const { mobile, e, d, card, program, rules, lang } = ctx;
  const nowMs = now();
  const profile = await ensureProfile(mobile);
  const primaryUnit = (card?.unitRefs || []).find((r) => r.role === 'primary')?.unit || null;
  const mrow = primaryUnit ? await one('SELECT mastery, high_streak FROM topic_mastery WHERE mobile = ? AND lang = ? AND unit_code = ?', [mobile, lang, primaryUnit]) : null;
  const patterns = await loadPatterns(mobile);
  const lastBlocks = rules.rules.R7.lastBlocks;
  const rs = await all(
    "SELECT b.metrics FROM day_blocks b JOIN enrollment_days dd ON dd.id = b.day_id JOIN enrollments en ON en.id = dd.enrollment_id WHERE en.mobile = ? AND en.target_lang = ? AND b.block_key = 'speaking' AND b.state = 'done' ORDER BY b.completed_at DESC, b.id DESC LIMIT ?",
    [mobile, lang, lastBlocks]);
  const recentSpeaking = rs.map((r) => fromJson(r.metrics)?.speakStats).filter(Boolean);
  const rev = (await all('SELECT item_key, unit_code, s, last_ms, lapses, due_ms FROM revision_items WHERE mobile = ? AND lang = ?', [mobile, lang]))
    .map((r) => ({ ...r, strength: itemStrength(r, nowMs) })).sort(weakFirst);
  const weak = {};
  for (const r of rev) (weak[r.unit_code] ||= []).push(r.item_key);
  const warmCap = program.revision?.warmupItems ?? 8;
  const due = rev.filter((r) => r.due_ms <= nowMs + DUE_SLACK_MS).sort((a, b) => a.due_ms - b.due_ms).map((r) => r.item_key).slice(0, warmCap);
  // carry-over of a block deferred or trimmed on the last finished day
  const prev = await one("SELECT plan FROM enrollment_days WHERE enrollment_id = ? AND state = 'done' AND seq < ? ORDER BY seq DESC LIMIT 1", [e.id, d.seq]);
  const carry = parsePlan(prev)?.carry || [];
  // gate repair (R10): the units of an open revision plan, for the days after the gate
  const gates = await all("SELECT gate_key, gate_type, updated_at, revision_plan FROM enrollment_gates WHERE enrollment_id = ? AND status IN ('below','retest_due') AND revision_plan IS NOT NULL", [e.id]);
  const doneSince = async (when) => Number((await one("SELECT COUNT(*) AS n FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'done' AND completed_at > ?", [e.id, when]))?.n || 0);
  const gateList = [];
  for (const g of gates) if (g.gate_type === 'hard' || (await doneSince(g.updated_at)) < NEXT_DAYS_AFTER_CHECK) gateList.push(g);           // soft gate: the next two days (7.7)
  const miniRow = await one("SELECT score, completed_at FROM enrollment_days WHERE enrollment_id = ? AND kind = 'mini_assessment' AND state = 'done' AND seq < ? ORDER BY seq DESC LIMIT 1", [e.id, d.seq]);
  const miniUnits = miniRow && (await doneSince(miniRow.completed_at)) < NEXT_DAYS_AFTER_CHECK ? (fromJson(miniRow.score)?.weakUnits || []) : [];
  const gateUnits = [...new Set([...gateList.flatMap((g) => fromJson(g.revision_plan)?.units || []), ...miniUnits])];
  // checkpoint pull-forward (6.7): the day before a milestone day
  let pull = [];
  const nextCard = ctx.cards.find((c) => c.day === (d.day_no || 0) + 1);
  if (nextCard?.milestone && !card?.milestone) {
    const prevMs = Math.max(0, ...ctx.cards.filter((c) => c.milestone && c.day <= (d.day_no || 0)).map((c) => c.day));
    const covered = new Set(ctx.cards.filter((c) => c.day > prevMs && c.day < nextCard.day).flatMap((c) => (c.unitRefs || []).filter((r) => r.role === 'primary').map((r) => r.unit)));
    pull = rev.filter((r) => covered.has(r.unit_code) && !due.includes(r.item_key)).slice(0, warmCap).map((r) => r.item_key);
  }
  const preset = parsePlan(d)?.recap || null;                                        // a recap row written before the start by the catch-up logic
  const recap = preset ? { itemIds: preset.itemIds || [], weakCount: preset.weakCount ?? 0 } : null;
  const adaptive = card?.vocabPhrases?.adaptive;
  const absorbKeys = parsePlan(d)?.absorbKeys || [];                                   // days absorbed by the catch-up (7.8, 30-day path) come back here as weak items
  const adaptiveKeys = [...new Set([...absorbKeys, ...(adaptive?.kind === 'weak_items' ? rev.slice(0, Math.max(1, adaptive.count || 0)).map((r) => r.item_key) : [])])];
  const mergedRow = await one("SELECT day_no FROM enrollment_days WHERE enrollment_id = ? AND state = 'merged' AND merged_with_seq = ?", [e.id, d.seq]);
  const partnerCard = mergedRow ? ctx.cards.find((c) => c.day === mergedRow.day_no) || null : null;
  const soundTags = patterns.filter((p) => p.kind === 'sound' && !p.dismissed).map((p) => p.key.replace(/^sound\./, ''));
  const units = await unitsFor(ctx, [...cardUnits(card), ...cardUnits(partnerCard), ...keysUnits(adaptiveKeys), ...(soundTags.length ? ['PRONUN'] : [])]);
  const idx = indexUnits(units);
  const content = dayContent(card || {}, idx, { adaptiveItems: adaptiveKeys.length ? adaptiveKeys : null });
  if (partnerCard) {                                                                  // p20 'lighter' catch-up (7.8): two days in one session
    const pc = dayContent(partnerCard, idx, {});
    const both = [...pc.vocab, ...content.vocab];
    content.vocab = [...new Set([...pc.vocab.slice(0, LIGHT_VOCAB), ...content.vocab.slice(0, LIGHT_VOCAB)])];
    content.speaking = [...pc.speaking, ...content.speaking];
    due.push(...both.filter((k) => !content.vocab.includes(k)), ...pc.listening);
  }
  Object.assign(content, { due: [...new Set(due)], weak, pull, carry, pairMerged: !!partnerCard });
  content.pairs = {};
  for (const tag of soundTags) content.pairs[tag] = [...idx.pairs.values()].filter((x) => x.pair.soundTag === tag).map((x) => itemKeyOf(x.unit, x.pair.id));
  const learner = { skills: profile.skills || {}, primaryUnit, mastery: mrow ? { mastery: mrow.mastery, highStreak: mrow.high_streak } : null, patterns, recentSpeaking, gateUnits };
  return { input: { program, card, rules, learner, content, minutesToday, tierChoice, nowMs, recap } };
}

/** Writes (or rewrites) the plan: the day row, its blocks and the adjustments. Locks the day row; false when the day was started by someone else. */
async function writePlan(ctx, result, { replace }) {
  const { e, d } = ctx; const { plan, adjustments } = result;
  return tx(async (t) => {
    const [[cur]] = await t.query('SELECT state FROM enrollment_days WHERE id = ? FOR UPDATE', [d.id]);
    if (!replace && cur.state !== 'planned' && !(levelsOn() && ['missed', 'merged', 'absorbed'].includes(cur.state))) return false;
    if (replace) {
      if (cur.state !== 'in_progress') throw new HttpError(409, 'BLOCK_STARTED');
      const [b] = await t.query("SELECT COUNT(*) AS n FROM day_blocks WHERE day_id = ? AND (state NOT IN ('planned','deferred') OR attempts > 0)", [d.id]);
      if (Number(b[0].n) > 0) throw new HttpError(409, 'BLOCK_STARTED');
      await t.query('DELETE FROM day_blocks WHERE day_id = ?', [d.id]);
      await t.query('DELETE FROM plan_adjustments WHERE day_id = ?', [d.id]);
    }
    const ts = at();
    await t.query("UPDATE enrollment_days SET state = 'in_progress', plan = ?, tier = ?, tier_by = ?, minutes_today = ?, started_at = COALESCE(started_at, ?), version = version + 1, updated_at = ? WHERE id = ?",
      [toJson(plan), plan.tier, plan.tierBy, plan.minutesToday, ts, ts, d.id]);
    let pos = 0;
    for (const b of plan.blocks) {
      await t.query('INSERT INTO day_blocks (day_id, block_key, position, planned_min, tier, state, attempts, actual_sec, score_state, ai_calls, ai_tokens) VALUES (?,?,?,?,?,?,0,0,?,0,0)',
        [d.id, b.key, ++pos, Math.min(255, b.plannedMin), b.tier, b.deferred ? 'deferred' : 'planned', 'none']);
    }
    for (const a of adjustments) {
      await t.query('INSERT INTO plan_adjustments (enrollment_id, day_id, seq, rule_key, reason_code, msg_key, msg_params, before_state, after_state, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [e.id, d.id, d.seq, a.ruleKey, String(a.reasonCode).slice(0, 40), a.msgKey, toJson(a.msgParams), toJson(a.before), toJson(a.after), ts]);
    }
    return true;
  });
}

/** The 8.2 start answer, from the stored day. */
async function startView(ctx) {
  const d = await one('SELECT * FROM enrollment_days WHERE id = ?', [ctx.d.id]);
  const plan = parsePlan(d);
  const blocks = await all('SELECT * FROM day_blocks WHERE day_id = ? ORDER BY position', [d.id]);
  const adj = await all('SELECT rule_key, msg_key, msg_params FROM plan_adjustments WHERE day_id = ? ORDER BY id', [d.id]);
  const units = await unitsFor(ctx, [...cardUnits(ctx.card), ...keysUnits(plan?.dueItems || [])]);
  const idx = indexUnits(units);
  const due = itemViews(plan?.dueItems || [], idx, ctx.explain).map((x) => ({ itemKey: x.itemKey, type: x.type, text: x.text, meaning: x.meaning }));
  return {
    plan, state: d.state, tier: d.tier,
    blocks: blocks.map((b) => ({ ...blockRowView(b), flags: (plan?.blocks || []).find((x) => x.key === b.block_key)?.flags || {} })),
    adjustments: adj.map((a) => ({ ruleKey: a.rule_key, msgKey: a.msg_key, msgParams: fromJson(a.msg_params) })), dueRevision: due,
  };
}

const tierOf = (v) => (v === undefined || v === null ? null : (TIERS.includes(v) ? v : false));

async function startDay(mobile, id, seq, body, deps) {
  const levels = levelsOn();
  if (!levels) try { const own = await one("SELECT planned_on, state FROM enrollment_days WHERE enrollment_id = ? AND seq = ?", [id, seq]); const late = own && own.state === 'planned' && dayStr(own.planned_on) < istDay(); if (!late) await settleBehind(mobile, id); } catch (e) { console.error('learning: settle failed', e?.code || e?.message); }       // one day behind: the missed day is marked, the next day gets a recap (7.8)
  const ctx = await loadCtx(mobile, id, seq);
  if (levels) await assertDayOpen(ctx.e, ctx.d);
  const today = istDay();
  if (ctx.e.status === 'paused') throw new HttpError(409, 'PAUSED');
  if (ctx.e.status !== 'active') throw new HttpError(409, 'LOCKED', { reason: 'NOT_ACTIVE' });
  const extra = ['welcome_back', 'repair'].includes(ctx.d.kind);
  if (ctx.d.kind === 'mini_assessment') {
    if (!levels && ctx.d.state === 'planned' && ctx.d.planned_on > today) throw new HttpError(409, 'NOT_TODAYS_DAY');
    const a = await startMini(mobile, id, seq);
    return { plan: { kind: 'mini_assessment', assessmentId: a.assessmentId, blocks: [] }, state: 'in_progress', tier: null, blocks: [], adjustments: [], dueRevision: [], assessment: a };
  }
  if (!extra && (ctx.d.kind !== 'program' || !ctx.card)) throw new HttpError(409, 'LOCKED', { reason: 'NOT_A_LESSON' });
  const minutes = body.minutesToday === undefined ? Math.min(120, Math.max(5, ctx.e.minutes_per_day || ctx.program.dailyMinutes?.target || 30)) : intIn(body.minutesToday, 5, 120);
  const tier = tierOf(body.tier);
  if (minutes === null || tier === false || (body.replan !== undefined && typeof body.replan !== 'boolean')) throw new HttpError(400, 'BAD_INPUT');
  const replan = body.replan === true;
  // a day that is already started or finished answers with its stored plan (idempotent start)
  if (['in_progress', 'done'].includes(ctx.d.state) && !replan) return startView(ctx);
  const reusable = levels && ['missed', 'merged', 'absorbed'].includes(ctx.d.state);
  if (!['planned', 'in_progress'].includes(ctx.d.state) && !reusable) throw new HttpError(409, 'LOCKED', { reason: 'NOT_PLANNED', state: ctx.d.state });
  if (ctx.d.state === 'planned') {
    const lock = await lockOf(ctx, today);
    if (lock) throw new HttpError(409, ['NOT_A_LESSON', 'NOT_ACTIVE'].includes(lock.reason) ? 'LOCKED' : lock.reason, lock.gate ? { gate: lock.gate } : {});
    const max = ctx.program.maxDaysPerIstDay || 1;
    const done = (await all("SELECT completed_at FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'done' AND completed_at IS NOT NULL ORDER BY completed_at DESC LIMIT 10", [id]))
      .filter((r) => istDay(new Date(r.completed_at).getTime()) === today).length;
    if (!levels && !extra && done >= max) throw new HttpError(409, 'ONE_DAY_ONLY');
    if (!levels && ctx.d.planned_on > today) throw new HttpError(409, 'NOT_TODAYS_DAY');
  }
  let result;
  if (extra) result = await extraDayPlan(ctx);
  else {
    const g = await gather(ctx, { minutesToday: minutes, tierChoice: tier });
    result = planDay(g.input);
    if (g.input.content.pairMerged) lightenMerged(result, ctx.program);
  }
  const wrote = await writePlan(ctx, result, { replace: ctx.d.state === 'in_progress' });
  const view = await startView(ctx);
  if (wrote) {
    try { deps.track?.('program_day_started', { program: ctx.e.program_code, day: ctx.d.day_no, tier: view.tier }, { mobile }); } catch { /* events never break a request */ }
    for (const a of result.adjustments) if ((a.ruleKey === 'R5' || a.ruleKey === 'R6') && a.msgParams?.pattern) await signals.record(mobile, 'program', 'pattern_flagged', { key: a.msgParams.pattern });
  }
  return view;
}

// ---------------------------------------------------------------- usage helper: counts one `lesson` use through the existing daily() middleware
function charge(daily, kind, req, res, { silent = false } = {}) {
  if (!daily) return Promise.resolve({ ok: true });
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const target = silent ? { headersSent: false, status() { return this; }, json(b) { done({ ok: false, body: b }); return this; }, setHeader() {} } : res;
    if (!silent) res.once('finish', () => done({ ok: false }));
    daily(kind)(req, target, () => done({ ok: true }));
  });
}
async function refund(deps, req, opts) { try { await deps.refundUse?.(req, opts); } catch { /* never breaks a request */ } }

// ---------------------------------------------------------------- blocks
const cleanReq = (v) => (typeof v === 'string' && REQ_ID.test(v) ? v : null);
const blockKeyOf = (v) => (BLOCK_KEYS.includes(v) ? v : null);
const getBlock = (dayId, key) => one('SELECT * FROM day_blocks WHERE day_id = ? AND block_key = ?', [dayId, key]);
const planBlockOf = (plan, key) => (plan?.blocks || []).find((b) => b.key === key) || null;

async function blockCtx(ctx, planBlock) {
  const plan = parsePlan(ctx.d);
  const units = await unitsFor(ctx, [...cardUnits(ctx.card), ...keysUnits(planBlock.items), ...keysUnits(planBlock.flags?.revision), ...keysUnits((planBlock.flags?.microDrills || []).flatMap((m) => m.items)), ...keysUnits(plan?.dueItems || [])]);
  const idx = indexUnits(units);
  const nextCard = ctx.cards.find((c) => c.day === (ctx.d.day_no || 0) + 1) || null;
  const tm = ctx.rules.planner?.tutorMaxTurns;
  const tutorMax = TUTOR_BLOCKS.includes(planBlock.key) ? (tm?.[planBlock.key] ?? tm?.speaking ?? null) : null;
  return { idx, explain: ctx.explain, card: ctx.card, program: ctx.program, unitOrder: cardUnits(ctx.card), tutorMax, nextCard, units };
}
const exerciseIdsOf = (content) => [...(content.exercises || []).map((x) => x.id), ...(content.scripts || []).flatMap((s) => s.questions.map((q) => q.id))];

async function startBlock(ctx, key, reqId) {
  const levels = levelsOn();
  if (ctx.d.state !== 'in_progress' && !(levels && ctx.d.state === 'done')) throw new HttpError(409, 'BLOCK_NOT_OPEN', { reason: 'DAY_NOT_STARTED' });
  const plan = parsePlan(ctx.d);
  const pb = planBlockOf(plan, key);
  const row = await getBlock(ctx.d.id, key);
  if (!pb || !row) throw new HttpError(404, 'NOT_FOUND');
  // level plans: a skipped, deferred or not yet sufficient block can be done (again)
  const reopen = levels && !['planned', STARTED].includes(row.state) && (await mayReopen(ctx.e.id, ctx.d, row));
  if (!['planned', STARTED].includes(row.state) && !reopen) throw new HttpError(409, 'BLOCK_NOT_OPEN', { state: row.state });
  const bc = await blockCtx(ctx, pb);
  const target = TUTOR_BLOCKS.includes(key) ? tutorTargets(pb, bc.idx, ctx.explain) : null;
  const content = blockContent(pb, bc);
  const view = (state) => ({ block: { key, state, plannedMin: row.planned_min, tier: row.tier, flags: pb.flags || {} }, content });
  if (row.state === STARTED) {
    if (row.request_id === reqId) return view('in_progress');
    throw new HttpError(409, 'BLOCK_STARTED_ALREADY', view('in_progress'));
  }
  const metrics = { served: exerciseIdsOf(content), answers: {}, turns: 0, degraded: 0, spoken: [], units: target ? [target.unit] : [], moves: { questions: 0, clarifications: 0, followUps: 0 }, pvals: [], soundWords: [], errHashes: [] };
  if (TUTOR_BLOCKS.includes(key)) Object.assign(metrics, { counted: 0, minTurns: target ? Math.min(target.expectedTurns, bc.tutorMax ?? target.expectedTurns) : 0 });
  if (reopen && blockMet({ key, state: row.state, m: fromJson(row.metrics) || {} })) metrics.met = true;
  const [r] = await query("UPDATE day_blocks SET state = 'started', attempts = attempts + 1, request_id = ?, metrics = ?, started_at = ? WHERE id = ? AND state = ?", [reqId, toJson(metrics), at(), row.id, row.state]);
  if (r.affectedRows !== 1) {
    const again = await getBlock(ctx.d.id, key);
    if (again.state === STARTED) throw new HttpError(409, 'BLOCK_STARTED_ALREADY', view('in_progress'));
    throw new HttpError(409, 'BLOCK_NOT_OPEN');
  }
  return view('in_progress');
}

const num = (v, hi) => (v === undefined ? 0 : (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= hi ? v : null));
/** Spoken-turn numbers from the phone, checked. words = a number or [{ w, p }]. Returns { words, speechMs, pauses, durationMs, restarts, pvals, wordList } or throws 400. */
function cleanSpeech(s, text = '') {
  if (s === undefined || s === null) return null;
  if (typeof s !== 'object' || Array.isArray(s)) throw new HttpError(400, 'BAD_INPUT');
  let wordList = []; let words;
  if (Array.isArray(s.words)) {
    wordList = s.words.slice(0, 200).filter((w) => w && typeof w === 'object' && typeof w.w === 'string').map((w) => ({ w: w.w.slice(0, 40), p: typeof w.p === 'number' && w.p >= 0 && w.p <= 1 ? w.p : null, s: [0, 1, 2].includes(w.s) ? w.s : undefined }));
    words = Math.min(s.words.length, 2000);
  } else words = num(s.words, 2000);
  const speechMs = num(s.speechMs, 3600000); const pauses = num(s.pauses, 2000); const durationMs = num(s.durationMs, 3600000); const restarts = num(s.restarts, 200);
  if ([words, speechMs, pauses, durationMs, restarts].includes(null)) throw new HttpError(400, 'BAD_INPUT');
  return { words, speechMs, pauses, durationMs, restarts, text, pvals: wordList.filter((w) => w.p !== null).map((w) => Math.round(w.p * 100) / 100), wordList };
}
const storedSpoken = (m) => ({ words: m.words, restarts: m.restarts, speechMs: m.speechMs, pauses: m.pauses, durationMs: m.durationMs, included: m.included, tooShort: m.tooShort, invalid: m.invalid, fluency: m.fluency === null ? null : Math.round(m.fluency * 100) / 100 });
const hashOf = (s) => crypto.createHash('sha1').update(String(s).toLowerCase().replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 10);

/** Sound flags of a list of words: records `sound.*` patterns, once per word per block. Mutates m.soundWords. */
async function recordSounds(mobile, m, wordList, rules, nowMs) {
  m.soundWords ||= [];
  const flags = soundFlags(wordList, rules.rules.R6).filter((f) => !m.soundWords.includes(f.word));
  for (const f of flags) m.soundWords.push(f.word);
  if (flags.length) await recordPatterns(mobile, flags.map((f) => ({ key: f.key, wrong: '', right: '' })), rules.errorPatterns, nowMs);
}

/** match_pairs extras of a stored answer: best run, missed item keys, hinted count (nothing for other kinds or an old-style match). */
const matchOut = (p) => (p.best === undefined ? {} : { best: p.best, misses: p.missKeys || [], hinted: p.hinted || 0 });

async function answerBlock(ctx, key, body) {
  const exerciseId = typeof body.exerciseId === 'string' && body.exerciseId.length <= 80 ? body.exerciseId : null;
  const ms = body.ms === undefined ? null : (Number.isInteger(body.ms) && body.ms >= 0 && body.ms <= 3600000 ? body.ms : -1);
  if (!exerciseId || ms === -1) throw new HttpError(400, 'BAD_INPUT');
  const row = await getBlock(ctx.d.id, key);
  if (!row) throw new HttpError(404, 'NOT_FOUND');
  if (row.state !== STARTED) throw new HttpError(409, 'BLOCK_NOT_OPEN', { state: row.state });
  const m0 = fromJson(row.metrics) || {};
  if (!(m0.served || []).includes(exerciseId)) throw new HttpError(404, 'NO_EXERCISE');
  const again = (p) => ({ correct: p.correct ?? null, explain: p.explain ?? null, answerShown: !!p.shown, v: p.v, duplicate: true, reward: zeroReward(ctx.mobile), ...matchOut(p), ...(p.shown && p.answer !== undefined && p.answer !== null ? { answer: p.answer } : {}) });
  if (m0.answers?.[exerciseId]) return again(m0.answers[exerciseId]);
  const plan = parsePlan(ctx.d);
  const units = await unitsFor(ctx, [...cardUnits(ctx.card), ...keysUnits(planKeys(plan))]);
  const ex = findExercise(indexUnits(units), exerciseId);
  if (!ex) throw new HttpError(404, 'NO_EXERCISE');
  const g = gradeExercise(ex, body, ctx.rules.scoring, ctx.explain);
  if (g.error) throw new HttpError(400, g.error);
  const nowMs = now();
  return tx(async (t) => {
    const [[cur]] = await t.query('SELECT metrics, state FROM day_blocks WHERE id = ? FOR UPDATE', [row.id]);
    if (cur.state !== STARTED) throw new HttpError(409, 'BLOCK_NOT_OPEN', { state: cur.state });
    const m = fromJson(cur.metrics) || {};
    m.answers ||= {};
    if (m.answers[exerciseId]) return again(m.answers[exerciseId]);
    const shown = g.correct === false;
    const missKeys = g.match ? g.match.miss.map((k) => (ex.itemRefs[k] ? itemKeyOf(ex.unit, ex.itemRefs[k]) : null)).filter(Boolean) : [];
    m.answers[exerciseId] = { v: g.v === null ? null : Math.round(g.v * 1000) / 1000, w: g.w === null ? null : Math.round(g.w * 1000) / 1000, skill: ex.skill, unit: ex.unit, kind: ex.kind, tier: ex.tier, correct: g.correct, ms, shown, answer: g.answer, explain: g.explain || null, ...(g.pay?.match ? { n: g.pay.items, ft: g.pay.firstTry } : {}), ...(g.match ? { best: g.match.best, hinted: g.match.hinted, miss: g.match.miss, missKeys } : {}) };
    if (g.unmeasured) m.unmeasured = (m.unmeasured || 0) + 1;
    if (['say_it', 'read_aloud'].includes(ex.kind) && Array.isArray(body.pron?.words)) {
      await recordSounds(ctx.mobile, m, body.pron.words.slice(0, 40).filter((x) => x && typeof x.w === 'string').map((x) => ({ w: x.w, p: typeof x.p === 'number' ? x.p : null, s: x.s })), ctx.rules, nowMs);
    }
    await t.query('UPDATE day_blocks SET metrics = ? WHERE id = ?', [toJson(m), row.id]);
    // XP from the server's own grading only, through the one XP pipeline (progress.js). The event id makes a retry or a double tap pay once.
    for (const k of missKeys) await touchLapseTx(t, ctx.mobile, ctx.lang, k, nowMs);       // once per missed item: the answer row above is written once (duplicates returned earlier)
    const reward = await journeyItem(ctx.mobile, `jx-${ctx.e.id}-${ctx.d.seq}-${key}-${exerciseId}`, g.pay);          // the progress record runs on the real clock, like every other XP route
    return { correct: g.correct, explain: g.explain || null, answerShown: shown, v: m.answers[exerciseId].v, reward, ...(g.match ? { best: g.match.best, misses: missKeys, hinted: g.match.hinted } : {}), ...(shown && g.answer !== null ? { answer: g.answer } : {}), ...(g.unmeasured ? { unmeasured: true } : {}) };
  });
}

// ---------------------------------------------------------------- tutor turn (7.6)
async function tutorTurn(ctx, key, body, req, res, deps) {
  const turn = obj0(body.turn);
  const reqId = cleanReq(body.clientRequestId);
  if (!reqId || typeof turn.text !== 'string') throw new HttpError(400, 'BAD_INPUT');
  if (turn.text.length > 600) throw new HttpError(400, 'TOO_LONG');
  const learnerText = turn.text.trim();
  if (!learnerText) throw new HttpError(400, 'BAD_INPUT');
  if (turn.ms !== undefined && !(Number.isInteger(turn.ms) && turn.ms >= 0 && turn.ms <= 3600000)) throw new HttpError(400, 'BAD_INPUT');
  const speech = cleanSpeech(turn.speech, learnerText);
  const row = await getBlock(ctx.d.id, key);
  const pb = planBlockOf(parsePlan(ctx.d), key);
  if (!row || !pb) throw new HttpError(404, 'NOT_FOUND');
  if (row.state !== STARTED) throw new HttpError(409, 'BLOCK_NOT_OPEN', { state: row.state });
  const tm = ctx.rules.planner?.tutorMaxTurns;
  const maxTurns = tm?.[key] ?? tm?.speaking ?? 14;
  const m0 = fromJson(row.metrics) || {};
  if ((m0.turns || 0) >= maxTurns) throw new HttpError(409, 'BLOCK_FULL', { maxTurns });
  sweep();
  const ck = `${row.id}:${reqId}`;
  if (turnCache.has(ck)) { res.json(turnCache.get(ck).body); return; }                  // same clientRequestId: same answer, counted once
  const charged = await charge(deps.daily, 'lesson', req, res);
  if (!charged.ok) return;                                                               // 429 already sent: nothing is counted or changed
  const bc = await blockCtx(ctx, pb);
  const target = tutorTargets(pb, bc.idx, ctx.explain);
  const profile = await ensureProfile(ctx.mobile);
  const patterns = (await loadPatterns(ctx.mobile)).filter((p) => !p.dismissed);
  const force = (pb.flags?.drills || []).map((dr) => ({ key: dr.pattern, label: ctx.rules.errorPatterns?.[dr.pattern]?.label || '', samples: dr.samples || [] }));
  for (const rp of pb.flags?.requirePatterns || []) if (!force.some((f) => f.key === rp)) force.push({ key: rp, label: ctx.rules.errorPatterns?.[rp]?.label || '', samples: patterns.find((p) => p.key === rp)?.samples?.slice(-3) || [] });
  const unitTitle = lText(bc.units[target?.unit]?.title, 'en') || ctx.card?.title?.en || '';
  const out = await runTutorTurn({
    llm: deps.llm || llmDefault, rules: ctx.rules, errorPatterns: ctx.rules.errorPatterns, target, profile: { ...profile, target_lang: ctx.lang, explain_lang: ctx.explain, goal: ctx.e.goal },
    block: { key, tier: pb.tier, flags: pb.flags }, turnNo: (m0.turns || 0) + 1, maxTurns, text: learnerText, history: cleanHistory(body.history), force, unitTitle, degradedCount: m0.degraded || 0,
  });
  const nowMs = now();
  if (!out.ok) {
    await refund(deps, req, { billable: out.billable });
    await tx(async (t) => {
      const [[cur]] = await t.query('SELECT metrics FROM day_blocks WHERE id = ? FOR UPDATE', [row.id]);
      const m = fromJson(cur.metrics) || {}; m.degraded = (m.degraded || 0) + 1;
      await t.query('UPDATE day_blocks SET metrics = ? WHERE id = ?', [toJson(m), row.id]);
    });
    await signals.record(ctx.mobile, 'tutor', 'tutor_degraded', { block: key });
    res.json({ degraded: true, retry: true, reason: out.reason, fallback: out.fallback });
    return;
  }
  // persist the turn: counts, spoken measures (no text), moves, error patterns (own sentences only here, G10)
  const levels = levelsOn();
  const receipt = turn.receipt ?? body.receipt;
  let blockDone = out.answer.blockDone; let turns = 0; let full = false; let counted = 0; let needed = 0;
  await tx(async (t) => {
    const [[cur]] = await t.query('SELECT metrics, state FROM day_blocks WHERE id = ? FOR UPDATE', [row.id]);
    const m = fromJson(cur.metrics) || {};
    if (cur.state !== STARTED || (m.turns || 0) >= maxTurns) { full = true; return; }
    m.turns = (m.turns || 0) + 1; turns = m.turns;
    m.spoken ||= []; m.pvals ||= []; m.errHashes ||= []; m.moves ||= { questions: 0, clarifications: 0, followUps: 0 };
    if (speech) {
      const sm = spokenMeasures({ words: speech.wordList.length ? speech.wordList.length : speech.words, speechMs: speech.speechMs, pauses: speech.pauses, durationMs: speech.durationMs, text: learnerText }, ctx.rules.scoring.fluency);
      m.spoken.push(storedSpoken(sm));
      if (sm.included) {
        holdText(row.id, learnerText); m.pvals = [...m.pvals, ...speech.pvals].slice(-200);
        if (Number.isInteger(m.counted)) m.counted += 1;
        if (levels) {                                                       // the server's own speech-to-text signed this text, and it is not reused
          const h = typeof receipt === 'string' ? hashOf(receipt) : null;
          if (h && checkReceipt(ctx.mobile, learnerText, receipt) && !(m.receipts || []).includes(h)) m.receipts = [...(m.receipts || []), h];
          else m.unverified = (m.unverified || 0) + 1;
        }
      }
      await recordSounds(ctx.mobile, m, speech.wordList, ctx.rules, nowMs);
    }
    if (key === 'roleplay') { const c = countMoves(learnerText, ctx.rules.scoring.clarificationPhrases); for (const k of Object.keys(c)) m.moves[k] = (m.moves[k] || 0) + c[k]; }
    const fresh = out.answer.errors.filter((e) => { const h = hashOf(e.wrong || e.key); if (m.errHashes.includes(h)) return false; m.errHashes.push(h); return true; });
    if (fresh.length) await recordPatterns(ctx.mobile, fresh, ctx.rules.errorPatterns, nowMs);
    if (m.turns >= (target?.expectedTurns || maxTurns)) blockDone = true;
    counted = m.counted || 0; needed = m.minTurns || 0;
    if (levels && Number.isInteger(m.counted)) blockDone = counted >= needed ? blockDone || needed > 0 : m.turns >= maxTurns;
    await t.query('UPDATE day_blocks SET metrics = ?, ai_calls = ai_calls + 1 WHERE id = ?', [toJson(m), row.id]);
  });
  if (full) { await refund(deps, req, { billable: true }); throw new HttpError(409, 'BLOCK_FULL', { maxTurns }); }
  if (levels) await noteTalk(ctx.e.id, ctx.d);
  const answer = { reply: out.answer.reply, correction: out.answer.correction, suggestions: out.answer.suggestions, blockDone, degraded: false, turn: turns, maxTurns, ...(levels ? { spoken: { counted, needed } } : {}) };
  turnCache.set(ck, { at: Date.now(), body: answer });
  res.json(answer);
}

// ---------------------------------------------------------------- block complete
const summarise = (m) => {
  const answers = Object.values(m.answers || {});
  return {
    answered: answers.length, correct: answers.filter((a) => a.correct === true).length, unmeasured: m.unmeasured || 0, turns: m.turns || 0, degradedTurns: m.degraded || 0,
    spokenIncluded: (m.spoken || []).filter((s) => s.included).length, tooShort: (m.spoken || []).filter((s) => s.tooShort).length,
  };
};
const itemsBySkill = (m) => {
  const out = { listening: [], vocabulary: [], grammar: [], pronunciation: [] };
  for (const a of Object.values(m.answers || {})) if (out[a.skill] && typeof a.v === 'number' && a.w > 0) out[a.skill].push({ v: a.v, w: a.w, unit: a.unit });
  return out;
};
function observationsOf(m) {
  const it = itemsBySkill(m); const out = {};
  for (const [s, list] of Object.entries(it)) if (list.length) out[s] = { n: list.length, score: skillScore(list) };
  const sp = m.spokenResult;
  if (sp && sp.state === 'ok') {
    if (sp.speaking !== null) out.speaking = { n: sp.n, score: sp.speaking };
    if (sp.communication !== null && sp.communication !== undefined) out.communication = { n: sp.n, score: sp.communication };
  }
  return out;
}

async function completeBlock(ctx, key, body, req, res, deps) {
  const reqId = cleanReq(body.clientRequestId);
  if (!reqId) throw new HttpError(400, 'BAD_INPUT');
  const mt = obj0(body.metrics);
  const actualSec = mt.actualSec === undefined ? 0 : intIn(mt.actualSec, 0, 7200);
  if (actualSec === null || (mt.review !== undefined && !Array.isArray(mt.review)) || (mt.speechTurns !== undefined && !Array.isArray(mt.speechTurns))) throw new HttpError(400, 'BAD_INPUT');
  const review = (mt.review || []).slice(0, 60).map((r) => {
    if (!r || typeof r !== 'object' || typeof r.itemKey !== 'string' || r.itemKey.length > 80 || !Number.isInteger(r.grade) || r.grade < 1 || r.grade > 4) throw new HttpError(400, 'BAD_CARD');
    return { itemKey: r.itemKey, grade: r.grade, card: r.card };
  });
  const turns = (mt.speechTurns || []).slice(0, 40).map((s) => cleanSpeech(s, ''));
  const rt = body.rubricTexts;
  if (rt !== undefined && !Array.isArray(rt)) throw new HttpError(400, 'BAD_INPUT');
  const given = (rt || []).slice(0, MAX_TEXTS).filter((x) => x && typeof x.text === 'string' && x.text.trim()).map((x) => ({ promptId: typeof x.promptId === 'string' ? x.promptId.slice(0, 80) : '', text: x.text.slice(0, 600) }));
  const row = await getBlock(ctx.d.id, key);
  if (!row) throw new HttpError(404, 'NOT_FOUND');
  const m0 = fromJson(row.metrics) || {};
  if (row.state === 'done' && m0.completeId === reqId && m0.response) { res.json(m0.response); return; }          // idempotent
  if (ctx.d.state === 'done' && !(levelsOn() && row.state === STARTED)) throw new HttpError(409, 'BLOCK_NOT_OPEN', { state: 'done' });
  if (row.state === 'done') {
    if (!(row.score_state === 'partial' && (given.length || heldTexts(row.id).length))) throw new HttpError(409, 'BLOCK_NOT_OPEN', { state: 'done' });
  } else if (row.state !== STARTED) throw new HttpError(409, 'BLOCK_NOT_OPEN', { state: row.state });
  const plan = parsePlan(ctx.d);
  const pb = planBlockOf(plan, key) || { key, items: [], flags: {}, tier: row.tier };

  // spoken: the tutor turns the server saw; when there were none, the numbers the phone measured
  const m = { ...m0 };
  if (TUTOR_BLOCKS.includes(key) && !(m.spoken || []).length && turns.length) {
    m.spoken = turns.map((s) => { const sm = spokenMeasures({ words: s.words, speechMs: s.speechMs, pauses: s.pauses, durationMs: s.durationMs, text: '' }, ctx.rules.scoring.fluency); sm.restarts = s.restarts || 0; return storedSpoken(sm); });
  }
  if (review.length) m.review = review.map((r) => ({ itemKey: r.itemKey, grade: r.grade }));
  if (review.length && row.state !== 'done' && ['warmup', 'vocab'].includes(key)) await applyReviews(ctx.mobile, ctx.lang, ctx.program.revision?.ladderDays, review);   // 6.7: the ladder (BAD_CARD = 400)
  m.actualSec = actualSec;
  let retryRubric = false; let rubricBlocked = null; let rubric = null; let state = 'ok';
  const included = (m.spoken || []).filter((s) => s.included);
  const target = TUTOR_BLOCKS.includes(key) ? tutorTargets(pb, indexUnits(await unitsFor(ctx, [...cardUnits(ctx.card), ...keysUnits(pb.items)])), ctx.explain) : null;
  if (TUTOR_BLOCKS.includes(key) && included.length) {
    const prompts = given.length ? given : heldTexts(row.id).map((t) => ({ promptId: '', text: t }));
    if (!prompts.length) { rubric = { ok: false }; state = 'partial'; retryRubric = true; }
    else {
      const c = await charge(deps.daily, 'lesson', req, res, { silent: true });
      if (!c.ok) { rubric = { ok: false }; state = 'partial'; retryRubric = true; rubricBlocked = c.body?.error || 'LIMIT'; }
      else {
        const question = target?.prompt?.text || target?.roleplay?.situation || '';
        const r = await (deps.llm || llmDefault).ask({ task: 'assess', json: true, temperature: 0.2, maxTokens: 400, messages: rubricMessages(prompts.map((p) => ({ prompt: question, text: p.text })), Object.keys(ctx.rules.errorPatterns || {})) });
        rubric = r.ok ? checkRubric(r.data) : { ok: false };
        if (rubric.ok) {
          const seen = new Set(m.errHashes || []);
          const fresh = cleanErrors(r.data.errors, ctx.rules.errorPatterns, 6).filter((e) => { const h = hashOf(e.wrong || e.key); if (seen.has(h)) return false; seen.add(h); return true; });
          m.errHashes = [...seen];
          if (fresh.length) await recordPatterns(ctx.mobile, fresh, ctx.rules.errorPatterns, now());
          forgetTexts(row.id);
        } else { state = 'partial'; retryRubric = true; await refund(deps, req); }
      }
    }
  } else if (TUTOR_BLOCKS.includes(key)) state = 'none';
  else if (['vocab', 'listening', 'grammar'].includes(key)) state = Object.keys(m.answers || {}).length ? 'ok' : 'none';
  else if (key === 'warmup') state = (m.review || []).length ? 'ok' : 'none';
  else state = 'none';
  if (TUTOR_BLOCKS.includes(key)) {
    m.spokenResult = blockSpoken(m.spoken, rubric, ctx.rules.scoring, { moves: m.moves, tierTurns: target?.expectedTurns ?? null, communication: key === 'roleplay' });
    if (rubric?.ok) m.rubric = { ...rubric.rubric };
    if (key === 'speaking') m.speakStats = hesitationOf(m.spoken);
  }
  const resp = {
    block: { key, state: 'done', scoreState: state, metrics: summarise(m) }, observations: observationsOf(m),
    ...(retryRubric ? { retryRubric: true, ...(rubricBlocked ? { rubricBlocked } : {}) } : {}), dayCompletable: false,
  };
  m.completeId = reqId;
  if (blockMet({ key, state: 'done', m })) m.met = true;
  const required = parsePlan(ctx.d)?.requiredBlocks || ctx.program.requiredBlocks || [];
  resp.dayCompletable = await tx(async (t) => {
    const [[cur]] = await t.query('SELECT state FROM day_blocks WHERE id = ? FOR UPDATE', [row.id]);
    if (![STARTED, 'done'].includes(cur.state)) throw new HttpError(409, 'BLOCK_NOT_OPEN', { state: cur.state });
    const [rows] = await t.query('SELECT block_key, state FROM day_blocks WHERE day_id = ?', [ctx.d.id]);
    const ok = required.every((k) => (k === key ? true : rows.find((r) => r.block_key === k)?.state === 'done'));
    m.response = { ...resp, dayCompletable: ok };
    await t.query("UPDATE day_blocks SET state = 'done', score_state = ?, metrics = ?, actual_sec = ?, completed_at = COALESCE(completed_at, ?) WHERE id = ?", [state, toJson(m), actualSec, at(), row.id]);
    return ok;
  });
  res.json({ ...resp, dayCompletable: resp.dayCompletable });
}

// ---------------------------------------------------------------- day complete (7.5)
/** Correct and total from what the server graded in the day's blocks (match_pairs counts first-try pairs when the phone sent attempts). null when nothing was measured. */
function dayAccuracy(blocks) {
  let correct = 0; let total = 0;
  for (const b of blocks) for (const a of Object.values(b.m.answers || {})) {
    if (a.correct === null || a.correct === undefined) continue;
    if (Number.isInteger(a.ft) && Number.isInteger(a.n) && a.n > 0) { correct += a.ft; total += a.n; } else { correct += a.correct ? 1 : 0; total += 1; }
  }
  return total > 0 ? { correct, total } : null;
}
/** +20 XP once per finished day (id jd-<enrollmentId>-<seq>); the reward is stored with the day's response so a replay shows the same screen. */
async function attachDayReward(ctx, response) {
  const reward = await journeyDay(ctx.mobile, `jd-${ctx.e.id}-${ctx.d.seq}`);
  response.reward = reward; response.xpToday = xpTodayOf(ctx.mobile);
  await query("UPDATE enrollment_days SET score = JSON_SET(score, '$.response.reward', CAST(? AS JSON), '$.response.xpToday', ?) WHERE id = ?", [toJson(reward), response.xpToday, ctx.d.id]);
}
/** A replayed finish answers the stored response. One written before the reward existed (or a crash between the commit and the credit) gets it now; the id keeps it to once. */
async function rewardOnReplay(ctx, response) {
  if (response.reward) return response;
  await attachDayReward(ctx, response);
  return response;
}
async function completeDay(ctx, body, deps) {
  const reqId = cleanReq(body.clientRequestId);
  const actualSec = body.actualSec === undefined ? 0 : intIn(body.actualSec, 0, 14400);
  if (!reqId || actualSec === null) throw new HttpError(400, 'BAD_INPUT');
  if (ctx.d.kind !== 'program') {
    if (ctx.d.kind === 'mini_assessment' && ctx.d.state !== 'done') throw new HttpError(409, 'BLOCKS_PENDING', { missing: ['assessment'] });
    return completeExtraDay(ctx, reqId, actualSec);
  }
  const stored = fromJson(ctx.d.score);
  if (ctx.d.state === 'done') {
    if (stored?.requestId === reqId && stored.response) return rewardOnReplay(ctx, stored.response);
    throw new HttpError(409, 'ALREADY_DONE');
  }
  if (ctx.d.state !== 'in_progress') throw new HttpError(409, 'BLOCKS_PENDING', { missing: ctx.program.requiredBlocks });
  const today = istDay();
  const { rules } = ctx; const scoring = rules.scoring;
  const max = ctx.program.maxDaysPerIstDay || 1;
  const nowMs = now(); const ts = at();
  const result = await tx(async (t) => {
    const [[dayRow]] = await t.query('SELECT * FROM enrollment_days WHERE id = ? FOR UPDATE', [ctx.d.id]);
    if (dayRow.state === 'done') { const s = fromJson(dayRow.score); if (s?.requestId === reqId && s.response) return { replay: s.response }; throw new HttpError(409, 'ALREADY_DONE'); }
    const [blocks] = await t.query('SELECT * FROM day_blocks WHERE day_id = ? ORDER BY position', [ctx.d.id]);
    const missing = (ctx.program.requiredBlocks || []).filter((k) => blocks.find((b) => b.block_key === k)?.state !== 'done');
    if (missing.length) throw new HttpError(409, 'BLOCKS_PENDING', { missing });
    const [doneBefore] = await t.query("SELECT completed_at FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'done' AND completed_at IS NOT NULL AND id <> ? ORDER BY completed_at DESC LIMIT 10", [ctx.e.id, ctx.d.id]);
    if (!levelsOn() && doneBefore.filter((r) => istDay(new Date(r.completed_at).getTime()) === today).length >= max) throw new HttpError(409, 'ONE_DAY_ONLY');
    // 1. observations of the whole day
    const ms = blocks.map((b) => ({ key: b.block_key, state: b.state, m: fromJson(b.metrics) || {} }));
    const items = { listening: [], vocabulary: [], grammar: [], pronunciation: [] };
    const spokenBlocks = []; const pvalTurns = [];
    for (const b of ms) {
      const it = itemsBySkill(b.m);
      for (const s of Object.keys(items)) items[s].push(...it[s]);
      if (b.m.spokenResult) spokenBlocks.push({ ...b.m.spokenResult, units: b.m.units || [], key: b.key });
      if ((b.m.pvals || []).length) pvalTurns.push(b.m.pvals.map((p) => ({ w: 'x', p })));
    }
    const clarity = clarityOf(pvalTurns)?.pronunciation ?? null;
    const agg = aggregateDay({ items, spokenBlocks, clarity }, scoring);
    // 2. skills (6.5)
    const sk = await applyDaySkills(t, { mobile: ctx.mobile, enrollmentId: ctx.e.id, scores: agg.scores, n: agg.n, scoring, at: ts });
    // 3. topic mastery (6.4)
    const revisionOnly = ['REVIEW_STAGE', 'REVISION_CATCHUP'].includes(dayRow.day_type) || !(ctx.card?.unitRefs || []).some((r) => r.role === 'primary');
    const [[pair]] = await t.query("SELECT day_no FROM enrollment_days WHERE enrollment_id = ? AND state = 'merged' AND merged_with_seq = ?", [ctx.e.id, ctx.d.seq]);
    const pairCard = pair ? ctx.cards.find((c) => c.day === pair.day_no) || null : null;
    const units = [...new Set([ctx.card, pairCard].filter(Boolean).flatMap((cd) => (cd.unitRefs || []).filter((r) => revisionOnly || ['primary', 'secondary'].includes(r.role)).map((r) => r.unit)))];
    const warm = ms.find((b) => b.key === 'warmup')?.m.review || [];
    const masteries = [];
    for (const u of units) {
      const own = (skill) => items[skill].filter((x) => x.unit === u);
      const spokenU = revisionOnly ? [] : spokenBlocks.filter((b) => b.state === 'ok' && (b.units || []).includes(u)).map((b) => b.taskCompletion).filter((x) => typeof x === 'number');
      const comps = {
        items: skillScore([...own('vocabulary'), ...own('grammar'), ...own('pronunciation')]), spoken: spokenU.length ? Math.round(spokenU.reduce((a, b) => a + b, 0) / spokenU.length) : null,
        listening: revisionOnly ? null : skillScore(own('listening')), recall: recallScore(warm.filter((r) => splitKey(r.itemKey).unit === u).map((r) => r.grade)),
      };
      const day = masteryDay(comps, scoring.mastery.w);
      if (day === null) continue;
      masteries.push(await applyMastery(t, { mobile: ctx.mobile, lang: ctx.lang, unit: u, day, rules, scoring, today, at: ts }));
    }
    // 4. taught items enter revision (6.7): new card, first review after ladderDays[0] days
    if (ms.some((b) => b.key === 'vocab' && b.state === 'done')) {
      const pb = planBlockOf(parsePlan(dayRow), 'vocab');
      const idx = indexUnits(await unitsFor(ctx, keysUnits(pb?.items)));
      const step = ctx.program.revision?.ladderDays?.[0] ?? 1;
      for (const k of pb?.items || []) {
        const { unit, id } = splitKey(k); const e = idx.items.get(id);
        if (!e || e.unit !== unit || e.item.taught === false) continue;
        await t.query('INSERT IGNORE INTO revision_items (mobile, lang, item_key, unit_code, item_type, s, d, reps, lapses, last_ms, due_ms, state, ladder_step, strength, source, created_at, updated_at) VALUES (?,?,?,?,?,0,0,0,0,0,?,0,0,0,?,?,?)',
          [ctx.mobile, ctx.lang, k.slice(0, 80), unit, e.item.type === 'phrase' ? 'phrase' : 'word', nowMs + step * DAY_MS, 'program', ts, ts]);
      }
    }
    // the blocks the learner left are skipped (the day is finished by the learner's own choice, C-04)
    await t.query("UPDATE day_blocks SET state = 'skipped' WHERE day_id = ? AND state IN ('planned','started')", [ctx.d.id]);
    // 5. the day and the enrollment
    const [[nextRow]] = await t.query("SELECT seq FROM enrollment_days WHERE enrollment_id = ? AND seq > ? AND state = 'planned' ORDER BY seq LIMIT 1", [ctx.e.id, ctx.d.seq]);
    const nextCard = ctx.cards.find((c) => c.day === (ctx.d.day_no || 0) + 1) || null;
    const acc = dayAccuracy(ms);
    const response = {
      day: { seq: ctx.d.seq, dayNo: ctx.d.day_no, state: 'done', completedOn: today },
      ...(acc ? { accuracy: acc } : {}), ...(actualSec > 0 ? { seconds: actualSec } : {}),
      skills: sk.after, deltas: sk.deltas, overall: sk.overall,
      masteries: masteries.map((x) => ({ unit: x.unit, mastery: x.mastery, change: x.change })),
      nextSeq: nextRow ? nextRow.seq : null, milestoneDue: !levelsOn() && ctx.card?.milestone?.key && (ctx.program.milestones || []).find((m) => m.key === ctx.card.milestone.key)?.kind !== 'repair' ? { key: ctx.card.milestone.key } : null,       // the p30 day-28 "repair" day is a normal revision day, not a test
      homework: ctx.card?.homework ? { task: lText(ctx.card.homework.task, ctx.explain), extensionTask: ctx.card.homework.extensionTask ? lText(ctx.card.homework.extensionTask, ctx.explain) : null } : null,
      tomorrow: nextCard ? { title: lText(nextCard.title, ctx.explain), objective: lText(nextCard.objective, ctx.explain) } : null, adjustmentsPreview: [],
    };
    await t.query("UPDATE enrollment_days SET state = 'done', completed_at = ?, actual_sec = ?, score = ?, version = version + 1, updated_at = ? WHERE id = ?",
      [ts, actualSec, toJson({ requestId: reqId, response, observed: agg.scores, n: agg.n }), ts, ctx.d.id]);
    await t.query('UPDATE enrollments SET learning_days_done = learning_days_done + ?, version = version + 1, updated_at = ? WHERE id = ?', [pair ? 2 : 1, ts, ctx.e.id]);                   // a merged pair counts as two learning days (7.8)
    return { response, minutes: Math.round(actualSec / 60) || dayRow.minutes_today || 0 };
  });
  if (result.replay) return rewardOnReplay(ctx, result.replay);
  const { response } = result;
  await attachDayReward(ctx, response);
  try { deps.track?.('program_day_completed', { program: ctx.e.program_code, day: ctx.d.day_no, minutes: Math.min(240, result.minutes) }, { mobile: ctx.mobile }); } catch { /* events never break a request */ }
  await signals.record(ctx.mobile, 'program', 'day_completed', { day: ctx.d.day_no || 0, minutes: Math.min(240, result.minutes) });
  // tomorrow's adjustments, shown as a preview (nothing is written)
  if (response.nextSeq) {
    try {
      const nctx = await loadCtx(ctx.mobile, ctx.e.id, response.nextSeq);
      if (nctx.card) {
        const g = await gather(nctx, { minutesToday: Math.min(120, Math.max(5, ctx.e.minutes_per_day || 30)), tierChoice: null });
        response.adjustmentsPreview = planDay(g.input).adjustments.map((a) => ({ msgKey: a.msgKey, msgParams: a.msgParams }));
        await query('UPDATE enrollment_days SET score = JSON_SET(score, \'$.response.adjustmentsPreview\', CAST(? AS JSON)) WHERE id = ?', [toJson(response.adjustmentsPreview), ctx.d.id]);
      }
    } catch (e) { console.error('learning: tomorrow preview not built', e?.code || e?.message); }
  }
  return response;
}

// ---------------------------------------------------------------- reading
async function dayView(ctx) {
  const { d, card, explain } = ctx;
  const lock = await lockOf(ctx, istDay());
  const base = { seq: d.seq, dayNo: d.day_no, kind: d.kind, type: d.day_type, state: d.state, plannedOn: d.planned_on, locked: lock ? { reason: lock.reason, ...(lock.gate ? { gate: lock.gate } : {}) } : null };
  if (!card) {
    const blocks0 = d.state === 'planned' ? [] : (await all('SELECT * FROM day_blocks WHERE day_id = ? ORDER BY position', [d.id])).map(blockRowView);
    const why0 = (await all('SELECT rule_key, msg_key, msg_params FROM plan_adjustments WHERE day_id = ? ORDER BY id', [d.id])).map((a) => ({ ruleKey: a.rule_key, msgKey: a.msg_key, msgParams: fromJson(a.msg_params) }));
    return { ...base, noteKey: d.note_key || null, card: null, plan: parsePlan(d), blocks: blocks0, why: why0 };
  }
  const idx = indexUnits(await unitsFor(ctx, cardUnits(card)));
  const vp = card.vocabPhrases || {};
  const keyOf = (id) => (idx.items.has(id) ? itemKeyOf(idx.items.get(id).unit, id) : null);
  const blocks = d.state === 'planned' ? [] : (await all('SELECT * FROM day_blocks WHERE day_id = ? ORDER BY position', [d.id])).map(blockRowView);
  const why = (await all('SELECT rule_key, msg_key, msg_params FROM plan_adjustments WHERE day_id = ? ORDER BY id', [d.id])).map((a) => ({ ruleKey: a.rule_key, msgKey: a.msg_key, msgParams: fromJson(a.msg_params) }));
  const t = (v) => (v ? lText(v, explain) : null);
  return {
    ...base,
    card: {
      title: t(card.title), objective: t(card.objective), unitRefs: card.unitRefs,
      vocabPhrases: { newItems: itemViews((vp.newItemIds || []).map(keyOf).filter(Boolean), idx, explain), exposureItems: itemViews((vp.exposureItemIds || []).map(keyOf).filter(Boolean), idx, explain), adaptive: vp.adaptive || null },
      speaking: card.speaking ? { task: t(card.speaking.task), pronunciationFocus: t(card.speaking.pronunciationFocus), targetSeconds: card.speaking.targetSeconds } : null,
      listening: card.listening ? { task: t(card.listening.task), speeds: card.listening.speeds } : null,
      grammar: card.grammar ? { pattern: t(card.grammar.pattern) } : null,
      roleplay: card.roleplay ? { scenario: t(card.roleplay.scenario), aiPersona: t(card.roleplay.aiPersona), turns: card.roleplay.turns } : null,
      homework: card.homework ? { task: t(card.homework.task), extensionTask: t(card.homework.extensionTask) } : null,
      expectedOutcome: t(card.expectedOutcome), milestone: card.milestone || null, optional: card.optional || { vision: null, humanPartner: false },
    },
    plan: parsePlan(d), blocks, why,
  };
}

export function mount(router, deps) {
  const { auth, adultsOnly, limit, obj } = deps;
  const guard = (name, max) => [auth, adultsOnly, limit(name, max, 60000)];
  const ids = (req) => { const id = idOf(req.params.id); const seq = idOf(req.params.seq); if (!id || !seq) throw new HttpError(404, 'NOT_FOUND'); return { id, seq }; };
  const base = '/enrollments/:id/days/:seq';
  const openCtx = async (mobile, id, seq) => { const ctx = await loadCtx(mobile, id, seq); if (levelsOn()) await assertDayOpen(ctx.e, ctx.d); return ctx; };

  router.get(base, ...guard('day.read', 60), wrap(async (req, res) => { const { id, seq } = ids(req); res.json(await dayView(await openCtx(mobileOf(req), id, seq))); }));

  router.post(`${base}/start`, ...guard('day.start', 20), wrap(async (req, res) => {
    const { id, seq } = ids(req);
    res.json(await startDay(mobileOf(req), id, seq, obj(req.body), deps));
  }));

  router.get(`${base}/why`, ...guard('day.why', 60), wrap(async (req, res) => {
    const { id, seq } = ids(req);
    const ctx = await openCtx(mobileOf(req), id, seq);
    const adj = await all('SELECT rule_key, msg_key, msg_params, created_at FROM plan_adjustments WHERE enrollment_id = ? AND day_id = ? ORDER BY id', [id, ctx.d.id]);
    const rec = fromJson(ctx.e.recommendation) || {};
    res.json({ program: { reasonKey: rec.reasonKey || null, ruleId: rec.ruleId || null }, adjustments: adj.map((a) => ({ ruleKey: a.rule_key, msgKey: a.msg_key, msgParams: fromJson(a.msg_params), at: new Date(a.created_at).toISOString() })) });
  }));

  router.post(`${base}/tier`, ...guard('day.tier', 20), wrap(async (req, res) => {
    const { id, seq } = ids(req);
    const tier = tierOf(obj(req.body).tier);
    if (!tier) throw new HttpError(400, 'BAD_INPUT');
    const ctx = await openCtx(mobileOf(req), id, seq);
    if (ctx.d.state !== 'in_progress') throw new HttpError(409, ctx.d.state === 'planned' ? 'NOT_STARTED' : 'BLOCK_STARTED');
    const g = await gather(ctx, { minutesToday: ctx.d.minutes_today || ctx.program.dailyMinutes?.target || 30, tierChoice: tier });
    await writePlan(ctx, planDay(g.input), { replace: true });
    res.json(await startView(ctx));
  }));

  router.post(`${base}/blocks/:key/start`, ...guard('block.start', 120), wrap(async (req, res) => {
    const { id, seq } = ids(req); const key = blockKeyOf(req.params.key); const reqId = cleanReq(obj(req.body).clientRequestId);
    if (!key) throw new HttpError(404, 'NOT_FOUND');
    if (!reqId) throw new HttpError(400, 'BAD_INPUT');
    res.json(await startBlock(await openCtx(mobileOf(req), id, seq), key, reqId));
  }));

  router.post(`${base}/blocks/:key/answer`, ...guard('block.answer', 240), wrap(async (req, res) => {
    const { id, seq } = ids(req); const key = blockKeyOf(req.params.key);
    if (!key) throw new HttpError(404, 'NOT_FOUND');
    const b = obj(req.body);
    if (b.clientRequestId !== undefined && !cleanReq(b.clientRequestId)) throw new HttpError(400, 'BAD_INPUT');
    res.json(await answerBlock(await openCtx(mobileOf(req), id, seq), key, b));
  }));

  router.post(`${base}/blocks/:key/tutor/turn`, ...guard('block.tutor', 40), wrap(async (req, res) => {
    const { id, seq } = ids(req); const key = blockKeyOf(req.params.key);
    if (!key || !TUTOR_BLOCKS.includes(key)) throw new HttpError(404, 'NOT_FOUND');
    await tutorTurn(await openCtx(mobileOf(req), id, seq), key, obj(req.body), req, res, deps);
  }));

  router.post(`${base}/blocks/:key/complete`, ...guard('block.complete', 120), wrap(async (req, res) => {
    const { id, seq } = ids(req); const key = blockKeyOf(req.params.key);
    if (!key) throw new HttpError(404, 'NOT_FOUND');
    await completeBlock(await openCtx(mobileOf(req), id, seq), key, obj(req.body), req, res, deps);
  }));

  router.post(`${base}/complete`, ...guard('day.complete', 20), wrap(async (req, res) => {
    const { id, seq } = ids(req);
    res.json(await completeDay(await openCtx(mobileOf(req), id, seq), obj(req.body), deps));
  }));
}

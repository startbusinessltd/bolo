// The rows that are not a program lesson (contract 7.7, 7.8): welcome_back (a short recap after a break) and repair (the 45-day path after a stage test below
// target). Each gets a plan of the usual blocks (warm-up, speaking) so the learner uses the same block routes. The mini check row is started in milestones.js.
// None of these counts as a learning day. Nothing here calls the AI (the speaking block uses the normal tutor turn).
import { all, fromJson, one, toJson, tx } from '../repo/db.js';
import { istDay, now } from '../clock.js';
import { masteryDay, recallScore } from '../scoring.js';
import { applyMastery } from '../learner/mastery.js';
import { HttpError } from './common.js';
import { splitKey } from './blocks.js';
import { cardItemKeys } from './catchup.js';
import { revisionRows } from './revision.js';
import { unitsOfRelease } from './ctx6.js';

const at = () => new Date(now());
const uniq = (xs) => [...new Set(xs)];
/** 7.7 names the repair day as 20-30 minutes: warm-up on the weak units, speaking on the weak patterns. */
const REPAIR_MIN = { warmup: 10, speaking: 15 };

const block = (key, plannedMin, tier, items, flags = {}) => ({ key, plannedMin, minMin: plannedMin, tier, items, flags });

async function welcomeBackPlan(ctx) {
  const { e, rules, cards } = ctx; const cu = rules.catchup;
  const last = await all("SELECT day_no FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'done' ORDER BY seq DESC LIMIT 3", [e.id]);
  const lastCards = last.map((r) => cards.find((c) => c.day === r.day_no)).filter(Boolean);
  const units = new Set(lastCards.flatMap((c) => (c.unitRefs || []).filter((r) => r.role === 'primary').map((r) => r.unit)));
  const rows = await revisionRows(ctx.mobile, ctx.lang);
  let items = uniq([...rows.filter((r) => units.has(r.unit_code)).slice(0, cu.welcomeBackWeakItems).map((r) => r.item_key), ...rows.slice(0, cu.welcomeBackWeakItems).map((r) => r.item_key)]);
  if (!items.length) for (const c of lastCards) items.push(...await cardItemKeys(ctx, c));
  items = uniq(items);
  return { plan: planOf('welcome_back', [block('warmup', cu.welcomeBackMin, 'core', items, { welcomeBack: true })], items, ['warmup']), adjustments: [{ ruleKey: 'CATCHUP', reasonCode: 'welcome_back', msgKey: 'learning.adj.welcome', msgParams: { items: items.length }, before: null, after: { items: items.length } }] };
}

async function repairPlan(ctx) {
  const { e, rules } = ctx;
  const key = String(ctx.d.note_key || '').replace(/^repair:/, '');
  const g = await one('SELECT revision_plan FROM enrollment_gates WHERE enrollment_id = ? AND gate_key = ?', [e.id, key]);
  const rp = fromJson(g?.revision_plan) || {};
  let units = (rp.units || []).slice(0, rules.rules.R10.weakUnits);
  if (!units.length) units = (await all('SELECT unit_code FROM topic_mastery WHERE mobile = ? AND lang = ? ORDER BY mastery LIMIT ?', [ctx.mobile, ctx.lang, rules.rules.R10.weakUnits])).map((r) => r.unit_code);
  const rows = await revisionRows(ctx.mobile, ctx.lang);
  const items = uniq(rows.filter((r) => units.includes(r.unit_code)).slice(0, rules.catchup.welcomeBackWeakItems).map((r) => r.item_key));
  const udata = await unitsOfRelease(ctx.rel, ctx.lang, units);
  const prompts = units.flatMap((u) => (udata[u]?.speaking || []).slice(0, 2).map((p) => `${u}.${p.id}`));
  const patterns = (rp.patterns || []).map((p) => p.key).filter((k) => k.startsWith('gram.'));
  const blocks = [block('warmup', REPAIR_MIN.warmup, 'support', items, { repair: true })];
  const req = ['warmup'];
  if (prompts.length) { blocks.push(block('speaking', REPAIR_MIN.speaking, 'support', prompts, { frames: true, requirePatterns: patterns, repair: true })); req.push('speaking'); }
  return { plan: planOf('repair', blocks, items, req, { gate: key, units }), adjustments: [{ ruleKey: 'R10', reasonCode: 'repair_day', msgKey: 'learning.adj.repair', msgParams: { gate: key, units: units.length }, before: null, after: { units } }] };
}

function planOf(kind, blocks, dueItems, requiredBlocks, extra = {}) {
  const total = blocks.reduce((a, b) => a + b.plannedMin, 0);
  return { kind, blocks, tier: blocks[0]?.tier || 'core', tierBy: 'planner', tierRule: 'R3', plannerTier: 'core', recap: null, carry: [], rules: kind === 'repair' ? ['R10'] : ['CATCHUP'], dueItems, minutesToday: total, totalMin: total, shortDay: false, requiredBlocks, ...extra };
}

/** The plan of a welcome_back or repair row (ctx = the day context of day.routes). */
export async function extraDayPlan(ctx) {
  if (ctx.d.kind === 'welcome_back') return welcomeBackPlan(ctx);
  if (ctx.d.kind === 'repair') return repairPlan(ctx);
  throw new HttpError(409, 'LOCKED', { reason: 'NOT_A_LESSON' });
}

/** POST .../complete on an extra row: needs its required blocks done, updates the mastery of the reviewed units from the warm-up recall (revision-only formula, 6.4). Not a learning day. */
export async function completeExtraDay(ctx, reqId, actualSec) {
  const stored = fromJson(ctx.d.score);
  if (ctx.d.state === 'done') { if (stored?.requestId === reqId && stored.response) return stored.response; throw new HttpError(409, 'ALREADY_DONE'); }
  const plan = fromJson(ctx.d.plan) || {};
  if (ctx.d.state !== 'in_progress') throw new HttpError(409, 'BLOCKS_PENDING', { missing: plan.requiredBlocks || [] });
  const ts = at(); const today = istDay(); const scoring = ctx.rules.scoring;
  return tx(async (t) => {
    const [[dayRow]] = await t.query('SELECT * FROM enrollment_days WHERE id = ? FOR UPDATE', [ctx.d.id]);
    if (dayRow.state === 'done') { const s = fromJson(dayRow.score); if (s?.requestId === reqId && s.response) return s.response; throw new HttpError(409, 'ALREADY_DONE'); }
    const [blocks] = await t.query('SELECT * FROM day_blocks WHERE day_id = ? ORDER BY position', [ctx.d.id]);
    const missing = (plan.requiredBlocks || []).filter((k) => blocks.find((b) => b.block_key === k)?.state !== 'done');
    if (missing.length) throw new HttpError(409, 'BLOCKS_PENDING', { missing });
    const warm = blocks.find((b) => b.block_key === 'warmup');
    const review = fromJson(warm?.metrics)?.review || [];
    const byUnit = new Map();
    for (const r of review) { const u = splitKey(r.itemKey).unit; if (u) (byUnit.get(u) || byUnit.set(u, []).get(u)).push(r.grade); }
    const masteries = [];
    for (const [unit, grades] of byUnit) {
      const day = masteryDay({ items: null, spoken: null, listening: null, recall: recallScore(grades) }, scoring.mastery.w);
      if (day === null) continue;
      const m = await applyMastery(t, { mobile: ctx.mobile, lang: ctx.lang, unit, day, rules: ctx.rules, scoring, today, at: ts });
      masteries.push({ unit: m.unit, mastery: m.mastery, change: m.change });
    }
    await t.query("UPDATE day_blocks SET state = 'skipped' WHERE day_id = ? AND state IN ('planned','started')", [ctx.d.id]);
    const [[next]] = await t.query("SELECT seq FROM enrollment_days WHERE enrollment_id = ? AND seq > ? AND state = 'planned' ORDER BY seq LIMIT 1", [ctx.e.id, ctx.d.seq]);
    const response = { day: { seq: ctx.d.seq, dayNo: null, kind: ctx.d.kind, state: 'done', completedOn: today }, masteries, nextSeq: next ? next.seq : null, milestoneDue: null, counted: false };
    await t.query("UPDATE enrollment_days SET state = 'done', completed_at = ?, actual_sec = ?, score = ?, version = version + 1, updated_at = ? WHERE id = ?", [ts, actualSec, toJson({ requestId: reqId, response }), ts, ctx.d.id]);
    return response;
  });
}

/**
 * PURE, mutates `result` (the planDay output) for a p20 'lighter' merged day (7.8): listening and grammar are deferred into the revision warm-ups, and the
 * minutes of vocab, speaking and roleplay are scaled so that each of the two days gets `lighterMinutes` (25), the whole day at most dailyMinutes.max.
 */
export function lightenMerged(result, program) {
  const per = program.catchup?.lighterMinutes || 25;
  const by = (k) => result.plan.blocks.find((b) => b.key === k);
  for (const k of ['listening', 'grammar']) { const b = by(k); if (b) { b.plannedMin = 0; b.deferred = true; b.items = []; } }
  const keys = ['vocab', 'speaking', 'roleplay'].filter(by);
  const base = keys.reduce((a, k) => a + by(k).plannedMin, 0);
  if (base > 0) {
    let left = 2 * per;
    for (const k of keys) { const v = Math.max(1, Math.round((2 * per * by(k).plannedMin) / base)); by(k).plannedMin = v; left -= v; }
    by(keys.includes('speaking') ? 'speaking' : keys[0]).plannedMin += left;
  }
  const total = result.plan.blocks.filter((b) => !b.flags?.optional).reduce((a, b) => a + b.plannedMin, 0);
  const cap = program.dailyMinutes?.max || total;
  result.plan.totalMin = Math.min(total, cap); result.plan.minutesToday = result.plan.totalMin; result.plan.merged = true;
  if (!result.plan.rules.includes('CATCHUP')) result.plan.rules.push('CATCHUP');
  result.adjustments.push({ ruleKey: 'CATCHUP', reasonCode: 'merged_pair', msgKey: 'learning.adj.merged', msgParams: { minutes: result.plan.totalMin }, before: null, after: { merged: true } });
}

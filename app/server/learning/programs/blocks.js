// Blocks of a lesson day (contract 7.1, 8.2): what each block serves (never an answer), how an answer is graded (the SERVER grades, 6.3), and the
// helpers that turn a day card plus its units into the content the planner works with. Pure except for the unit objects passed in.
import { gradeChoice, gradeMatchPairs, gradeOrder, gradePron, itemWeight, listeningValue, listeningWeight } from '../scoring.js';
import { lText } from './common.js';

export const BLOCK_KEYS = ['warmup', 'vocab', 'speaking', 'listening', 'grammar', 'roleplay', 'wrapup', 'ext'];
/** Blocks where the learner talks to the AI tutor. */
export const TUTOR_BLOCKS = ['speaking', 'roleplay', 'ext'];
/** Revision and library keys are "<UNIT>.<id>" (the id is the unit's own id, e.g. ROUTINE.routine.v.wake_up). */
export const itemKeyOf = (unit, id) => `${unit}.${id}`;
export function splitKey(key) { const i = String(key).indexOf('.'); return i < 1 ? { unit: '', id: String(key) } : { unit: key.slice(0, i), id: key.slice(i + 1) }; }

// ---------------------------------------------------------------- index of the units of a day
/** units = { CODE: unit file content }. Returns lookup maps keyed by plain id. */
export function indexUnits(units) {
  const idx = { units, items: new Map(), patterns: new Map(), scripts: new Map(), questions: new Map(), prompts: new Map(), roleplays: new Map(), exercises: new Map(), pairs: new Map() };
  for (const [code, u] of Object.entries(units || {})) {
    for (const it of u.items || []) idx.items.set(it.id, { unit: code, item: it });
    for (const p of u.patterns || []) idx.patterns.set(p.id, { unit: code, pattern: p });
    for (const s of u.listening || []) { idx.scripts.set(s.id, { unit: code, script: s }); for (const q of s.questions || []) idx.questions.set(q.id, { unit: code, script: s, q }); }
    for (const p of u.speaking || []) idx.prompts.set(p.id, { unit: code, prompt: p });
    for (const r of u.roleplays || []) idx.roleplays.set(r.id, { unit: code, roleplay: r });
    for (const x of u.exercises || []) idx.exercises.set(x.id, { unit: code, ex: x });
    for (const m of u.minimalPairs || []) idx.pairs.set(m.id, { unit: code, pair: m });
  }
  return idx;
}
const keyOfId = (map, id) => (map.has(id) ? itemKeyOf(map.get(id).unit, id) : null);

/** What the planner needs from a day card (7.3 step 1): the ordered keys of items, scripts, prompts, the roleplay and the grammar drill. */
export function dayContent(card, idx, { adaptiveItems = null } = {}) {
  const vp = card.vocabPhrases || {};
  const own = [...(vp.newItemIds || []), ...(vp.exposureItemIds || [])].map((id) => keyOfId(idx.items, id)).filter(Boolean);
  return {
    vocab: adaptiveItems && adaptiveItems.length ? adaptiveItems : own,
    listening: (card.listening?.scriptIds || []).map((id) => keyOfId(idx.scripts, id)).filter(Boolean),
    speaking: (card.speaking?.promptIds || []).map((id) => keyOfId(idx.prompts, id)).filter(Boolean),
    roleplay: card.roleplay?.roleplayId ? keyOfId(idx.roleplays, card.roleplay.roleplayId) : null,
    grammarKeys: (card.grammar?.patternIds || []).map((id) => keyOfId(idx.patterns, id)).filter(Boolean),
    grammarCount: card.grammar?.drill?.count ?? 0,
  };
}

// ---------------------------------------------------------------- exercises: one shape for exercises and listening questions
const DIFF_DEFAULT = 2;
/** { id, unit, kind, skill, tier, answer, options, itemRefs, difficulty, ex } or null. exerciseId may be an exercise id or a listening question id. */
export function findExercise(idx, exerciseId) {
  const e = idx.exercises.get(exerciseId);
  if (e) {
    const ref = (e.ex.itemRefs || [])[0];
    const diff = ref && idx.items.get(ref)?.item?.difficulty;
    return { id: e.ex.id, unit: e.unit, kind: e.ex.kind, skill: e.ex.skill, tier: e.ex.tier, answer: e.ex.answer, options: e.ex.options || null, itemRefs: e.ex.itemRefs || [], difficulty: Number.isInteger(diff) ? diff : DIFF_DEFAULT, raw: e.ex };
  }
  const q = idx.questions.get(exerciseId);
  if (q) return { id: q.q.id, unit: q.unit, kind: 'listen_q', skill: 'listening', tier: q.q.tier || 'core', answer: q.q.answer, options: q.q.options || null, itemRefs: [], difficulty: DIFF_DEFAULT, script: q.script.id, raw: q.q };
  return null;
}
/** What the phone sees: no answer, no explain. */
export function exerciseView(ex, explain) {
  const r = ex.raw; const v = { id: ex.id, kind: ex.kind, skill: ex.skill, tier: ex.tier, unit: ex.unit, prompt: lText(r.prompt, explain) };
  if (r.stem) v.stem = r.stem;
  if (ex.options) v.options = ex.options;
  if (r.tokens) v.tokens = r.tokens;
  if (r.target) v.target = r.target;
  if (r.pairs) v.pairs = r.pairs.map((p) => (Array.isArray(p) ? p : [p.left, p.right]));
  if (ex.itemRefs?.length) v.itemRefs = ex.itemRefs;
  if (r.pairs) v.itemKeys = r.pairs.map((_, k) => (ex.itemRefs?.[k] ? itemKeyOf(ex.unit, ex.itemRefs[k]) : ''));   // parallel to pairs: lets the phone join hints and learn-more with the block's items
  return v;
}

/**
 * match_pairs from the attempts the phone sends: [{ l, r }] = left card and right card tried together, as indexes in the ORIGINAL pair order
 * (a right match is l === r). A pair counts as first try when the first attempt that touched either of its cards was the right match.
 * A card that is already matched is locked: using it again (also a repeated right match) is a bad input, so is an index out of range.
 * Returns { error } or { correct, total, order: [bool per pair, in the order the pairs were first tried], perfect }.
 */
export function scoreAttempts(attempts, n, hints = []) {
  const bad = { error: 'BAD_INPUT' };
  if (!Array.isArray(attempts) || attempts.length > 60 || !Number.isInteger(n) || n < 1 || n > 20) return bad;
  const hinted = new Set(hints);                                  // original pair indexes that used a hint: they count as not first try
  const locked = new Set(); const first = new Map(); const order = [];
  for (const a of attempts) {
    if (!a || typeof a !== 'object' || Array.isArray(a) || !Number.isInteger(a.l) || !Number.isInteger(a.r) || a.l < 0 || a.r < 0 || a.l >= n || a.r >= n) return bad;
    if (locked.has(a.l) || locked.has(a.r)) return bad;
    const ok = a.l === a.r;
    for (const k of ok ? [a.l] : [a.l, a.r]) if (!first.has(k)) { const f = ok && !hinted.has(k); first.set(k, f); order.push(f); }
    if (ok) locked.add(a.l);
  }
  const correct = order.filter(Boolean).length;
  let best = 0; let run = 0;
  for (const o of order) { run = o ? run + 1 : 0; if (run > best) best = run; }
  const miss = []; for (let k = 0; k < n; k++) if (first.get(k) !== true) miss.push(k);
  return { correct, total: n, order, perfect: n >= 3 && correct === n, best, miss, hinted: [...hinted].filter((k) => k < n).length };
}

/**
 * Grades one answer on the server (6.3). body = { choice?, order?, pron?, matched?, replays?, transcriptOpened?, speed? }.
 * Returns { error } (a code for a bad body) or { v (0..1 or null), w, correct (bool|null), unmeasured, answer, explain }.
 * Listening: v is lowered by replays and an opened transcript, w is raised for a clip at normal speed (practice only); the lowered value is stored.
 */
export function gradeExercise(ex, body, scoring, explain = 'hi') {
  let v = null; let answerOut = null; let match = null;
  if (['mcq_meaning', 'gap_fill', 'listen_pick', 'listen_q'].includes(ex.kind)) {
    if (!Number.isInteger(body.choice) || body.choice < 0 || body.choice >= (ex.options || []).length) return { error: 'BAD_INPUT' };
    v = gradeChoice(body.choice, ex.answer); answerOut = ex.answer;
  } else if (ex.kind === 'order_words') {
    const n = (ex.raw.tokens || []).length;
    if (!Array.isArray(body.order) || body.order.length !== n || body.order.some((x) => !Number.isInteger(x) || x < 0 || x >= n)) return { error: 'BAD_INPUT' };
    v = gradeOrder(body.order, ex.answer); answerOut = ex.answer;
  } else if (ex.kind === 'match_pairs') {
    if (body.attempts !== undefined) {                           // verified: the server counts first-try pairs itself and ignores any `matched`
      const np = (ex.raw.pairs || []).length; const hs = body.hints;
      if (hs !== undefined && (!Array.isArray(hs) || hs.length > 20 || hs.some((x) => !Number.isInteger(x) || x < 0 || x >= np))) return { error: 'BAD_INPUT' };
      match = scoreAttempts(body.attempts, np, hs || []);
      if (match.error) return { error: 'BAD_INPUT' };
      v = gradeMatchPairs(match.correct, match.total);
    } else {
    const m = body.matched;
    if (!m || typeof m !== 'object' || !Number.isInteger(m.correct) || !Number.isInteger(m.total) || m.total < 1 || m.total > 20 || m.correct < 0 || m.correct > m.total) return { error: 'BAD_INPUT' };
    v = gradeMatchPairs(m.correct, m.total);
    }
  } else if (['say_it', 'read_aloud'].includes(ex.kind)) {
    const p = body.pron;
    if (p !== undefined && (typeof p !== 'object' || p === null || Array.isArray(p) || (p.score !== undefined && !(typeof p.score === 'number' && p.score >= 0 && p.score <= 100)))) return { error: 'BAD_INPUT' };
    v = gradePron(p);
  } else return { error: 'BAD_INPUT' };
  if (v === null) return { v: null, w: null, correct: null, unmeasured: true, answer: null, explain: lText(ex.raw.explain, explain) };
  let w = itemWeight(scoring, { difficulty: ex.difficulty, tier: ex.tier });
  if (ex.skill === 'listening') {
    const speed = ['slow', 'normal', 'fast'].includes(body.speed) ? body.speed : 'normal';
    v = listeningValue(v, { replays: Number.isInteger(body.replays) ? Math.min(body.replays, 20) : 0, transcriptOpened: body.transcriptOpened === true }, scoring.listening);
    w = listeningWeight(w, speed, scoring.listening);
  }
  const correct = ['say_it', 'read_aloud', 'match_pairs'].includes(ex.kind) ? v >= 0.6 : (ex.kind === 'order_words' ? gradeOrder(body.order, ex.answer) === 1 : gradeChoice(body.choice, ex.answer) === 1);
  // pay: what the server may reward, from its OWN grading (null = nothing verified: an old-style match_pairs without attempts is a practice estimate)
  const pay = ex.kind === 'match_pairs' ? (match ? { items: match.total, firstTry: match.correct, order: match.order, match: true } : null)
    : { items: 1, firstTry: correct ? 1 : 0, order: [!!correct], match: false };
  return { v, w, correct, unmeasured: false, answer: answerOut, explain: lText(ex.raw.explain, explain), pay, ...(match ? { match: { best: match.best, hinted: match.hinted, miss: match.miss } } : {}) };
}

// ---------------------------------------------------------------- what a block serves
const itemView = (key, idx, explain) => {
  const { unit, id } = splitKey(key); const e = idx.items.get(id);
  if (!e || e.unit !== unit) return null;
  const it = e.item; const ex = (it.examples || [])[0];
  return { itemKey: key, type: it.type, text: it.text, pos: it.pos || null, gloss: it.gloss, meaning: it.meanings?.[explain] ?? it.meanings?.hi ?? null, example: ex ? { text: ex.text, meaning: ex.meanings?.[explain] ?? ex.meanings?.hi ?? null } : null, taught: it.taught !== false };
};
export const itemViews = (keys, idx, explain) => (keys || []).map((k) => itemView(k, idx, explain)).filter(Boolean);
const patternView = (key, idx, explain) => {
  const { unit, id } = splitKey(key); const e = idx.patterns.get(id);
  if (!e || e.unit !== unit) return null;
  const p = e.pattern;
  return { id, unit, title: lText(p.title, explain), formula: p.formula, explain: lText(p.explain, explain), examples: (p.examples || []).slice(0, 2).map((x) => ({ text: x.text, meaning: x.meanings?.[explain] ?? x.meanings?.hi ?? null })) };
};
const byTier = (list, tier, get = (x) => x.tier) => {
  const a = list.filter((x) => get(x) === tier);
  return a.length ? a : (list.filter((x) => get(x) === 'core').length ? list.filter((x) => get(x) === 'core') : list);
};
/** Exercises of a skill for given item ids and tier: one per item (first match at the tier, else core, else any). */
function exercisesForItems(idx, itemKeys, skill, tier, max) {
  const out = []; const used = new Set();
  const all = [...idx.exercises.keys()].map((id) => findExercise(idx, id)).filter((x) => x && x.skill === skill);
  for (const k of itemKeys) {
    if (out.length >= max) break;
    const { id } = splitKey(k);
    const mine = all.filter((x) => x.itemRefs.includes(id) && !used.has(x.id));
    const pick = byTier(mine, tier)[0];
    if (pick) { out.push(pick); used.add(pick.id); }
  }
  return out;
}
/** Grammar drill: `count` grammar exercises of the units, the wanted kind first, at the tier (else core, else any). */
function grammarExercises(idx, count, tier, kind, unitOrder = []) {
  const all = [...idx.exercises.keys()].map((id) => findExercise(idx, id)).filter((x) => x && x.skill === 'grammar');
  const rank = (x) => (unitOrder.indexOf(x.unit) < 0 ? 99 : unitOrder.indexOf(x.unit)) * 10 + (x.kind === kind ? 0 : 1);
  return byTier(all, tier).sort((a, b) => rank(a) - rank(b)).slice(0, Math.max(0, count));
}
const tierSetting = (rp, tier) => rp.tiers?.[tier] || rp.tiers?.core || {};

/**
 * Content of one block for the learner (no answers). block = the stored plan block { key, tier, items, flags }; ctx = { idx, explain, card, program,
 * unitOrder, tutorMax, nextCard }. Returns an object whose keys depend on the block (items, scripts, questions, prompts, roleplay, exercises ...).
 */
export function blockContent(block, ctx) {
  const { idx, explain, card } = ctx; const f = block.flags || {}; const tier = block.tier;
  switch (block.key) {
    case 'warmup':
      return { items: itemViews(block.items, idx, explain), spoken: true };
    case 'vocab': {
      const keys = block.items;
      const vocab = exercisesForItems(idx, keys, 'vocabulary', tier, keys.length);
      const say = exercisesForItems(idx, keys, 'pronunciation', tier, 4);
      const gram = f.grammarDrill ? grammarExercises(idx, f.grammarDrill, tier, card.grammar?.drill?.exerciseKind, ctx.unitOrder) : [];
      const out = { items: itemViews(keys, idx, explain), exercises: [...vocab, ...say, ...gram].map((x) => exerciseView(x, explain)) };
      if (f.grammarDrill) out.patterns = (card.grammar?.patternIds || []).map((id) => patternView(itemKeyOf(idx.patterns.get(id)?.unit, id), idx, explain)).filter(Boolean);
      if (f.revision?.length) out.revision = itemViews(f.revision, idx, explain);
      return out;
    }
    case 'listening': {
      const scripts = block.items.map((k) => { const { unit, id } = splitKey(k); const e = idx.scripts.get(id); return e && e.unit === unit ? e : null; }).filter(Boolean);
      return {
        scripts: scripts.map((e) => ({ id: e.script.id, unit: e.unit, title: lText(e.script.title, explain), script: e.script.script, speeds: e.script.speeds || null,
          questions: byTier(e.script.questions || [], tier).map((q) => exerciseView(findExercise(idx, q.id), explain)) })),
        slowFirst: !!f.slowFirst, transcriptAfterFirst: !!f.transcriptAfterFirst,
      };
    }
    case 'grammar': {
      const ex = grammarExercises(idx, f.drillCount ?? card.grammar?.drill?.count ?? 0, tier, card.grammar?.drill?.exerciseKind, ctx.unitOrder);
      return { patterns: block.items.map((k) => patternView(k, idx, explain)).filter(Boolean), exercises: ex.map((x) => exerciseView(x, explain)), drills: f.drills || [], skipOptionalDrills: !!f.skipOptionalDrills };
    }
    case 'speaking':
    case 'ext': {
      const prompts = block.items.map((k) => { const { unit, id } = splitKey(k); const e = idx.prompts.get(id); return e && e.unit === unit ? e : null; }).filter(Boolean);
      const use = byTier(prompts, tier, (e) => e.prompt.tier);
      return {
        prompts: use.map((e) => ({ id: e.prompt.id, unit: e.unit, text: lText(e.prompt.prompt, explain), frames: tier === 'support' || f.frames ? (e.prompt.frames || []) : [], targetItems: itemViews((e.prompt.targetItemIds || []).map((i) => itemKeyOf(e.unit, i)), idx, explain), expectedTurns: e.prompt.expectedTurns || null })),
        tutor: { maxTurns: ctx.tutorMax ?? null, frames: !!f.frames, shorterTargets: !!f.shorterTargets, slowAi: !!f.slowAi },
        microDrills: (f.microDrills || []).map((d) => ({ sound: d.sound, pairs: d.items.map((k) => { const e = idx.pairs.get(splitKey(k).id); return e ? { id: e.pair.id, a: e.pair.a, b: e.pair.b } : null; }).filter(Boolean) })),
        focus: f.drills || [],
      };
    }
    case 'roleplay': {
      const k = block.items[0]; const e = k ? idx.roleplays.get(splitKey(k).id) : null;
      if (!e) return { roleplay: null };
      const r = e.roleplay; const t = tierSetting(r, tier);
      return { roleplay: { id: r.id, title: lText(r.title, explain), aiRole: r.aiRole, learnerRole: r.learnerRole, situation: lText(r.situation, explain), openingLine: r.openingLine, tier: { aiSpeed: f.slowAi ? 'slow' : t.aiSpeed, hints: !!t.hints, turns: t.turns, twist: t.twist ? lText(t.twist, explain) : null }, objectives: r.objectives || [] }, requirePatterns: f.requirePatterns || [], tutor: { maxTurns: ctx.tutorMax ?? null } };
    }
    case 'wrapup':
      return {
        homework: card.homework ? { task: lText(card.homework.task, explain), extensionTask: card.homework.extensionTask ? lText(card.homework.extensionTask, explain) : null } : null,
        tomorrow: ctx.nextCard ? { title: lText(ctx.nextCard.title, explain), objective: lText(ctx.nextCard.objective, explain) } : null,
      };
    default:
      return {};
  }
}

/** Tutor context pieces for a block: the prompt or roleplay the AI works with, the target item strings, the fallback prompt. */
export function tutorTargets(block, idx, explain) {
  const tier = block.tier; const f = block.flags || {};
  if (block.key === 'roleplay') {
    const e = block.items[0] ? idx.roleplays.get(splitKey(block.items[0]).id) : null;
    if (!e) return null;
    const r = e.roleplay; const t = tierSetting(r, tier);
    return { unit: e.unit, roleplay: { aiRole: r.aiRole, situation: lText(r.situation, 'en'), openingLine: r.openingLine, tier: { aiSpeed: f.slowAi ? 'slow' : t.aiSpeed, hints: !!t.hints, turns: t.turns, twist: t.twist ? lText(t.twist, 'en') : null }, objectives: r.objectives || [] }, prompt: null, targets: [], expectedTurns: t.turns || 6, fallbackId: r.id, fallbackText: `${lText(r.situation, 'en')} ${r.openingLine || ''}`.trim(), fallbackFrames: [] };
  }
  const prompts = block.items.map((k) => { const { unit, id } = splitKey(k); const e = idx.prompts.get(id); return e && e.unit === unit ? e : null; }).filter(Boolean);
  const use = byTier(prompts, tier, (e) => e.prompt.tier);
  const e = use[0];
  if (!e) return null;
  const targets = (e.prompt.targetItemIds || []).map((i) => idx.items.get(i)?.item).filter(Boolean).map((it) => `${it.text} (${it.gloss})`);
  return { unit: e.unit, roleplay: null, prompt: { text: lText(e.prompt.prompt, 'en'), frames: e.prompt.frames || [] }, targets, expectedTurns: e.prompt.expectedTurns || 4, fallbackId: e.prompt.id, fallbackText: lText(e.prompt.prompt, 'en'), fallbackFrames: e.prompt.frames || [], fallbackAll: use.map((x) => ({ id: x.prompt.id, text: lText(x.prompt.prompt, 'en'), frames: x.prompt.frames || [] })) };
}

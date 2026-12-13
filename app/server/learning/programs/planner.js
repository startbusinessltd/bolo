// The daily planner (contract 7.3): PURE. Numbers in, a plan and the list of adjustments out. No database, no clock, no AI.
// Every threshold comes from `rules` (adaptation.rules.json -> rules, G8) and from the program config; the only literals are the three
// small helpers named below, which the contract writes inline and the rules file does not list (each can be given in the rules file).
//
// planDay(input) -> { plan, adjustments }
//   input.program   the program config (4.3): blocks [{ key, min, minMin, priority }], requiredBlocks, extension, revision, newItemsCap, exposureExtra
//   input.card      the day card (4.4), only `grammar.drill.count`, `milestone` and the ids are read through input.content
//   input.rules     the whole rules file (adaptation.rules.json): .rules = R1..R10, .catchup, .planner
//   input.learner   { skills, primaryUnit, mastery: { mastery, highStreak } | null, patterns: [{ key, kind, dismissed, recent[], samples[] }],
//                     recentSpeaking: [{ pausesPerMin, restartsPerResponse }] (newest first), gateUnits: [] }
//   input.content   { vocab: [itemKey], listening: [scriptKey], speaking: [promptKey], roleplay: roleplayKey|null, grammarCount, grammarKeys: [],
//                     due: [itemKey], weak: { [unit]: [itemKey weakest first] }, pull: [itemKey], recapItems: [itemKey], pairs: { [soundTag]: [pairKey] },
//                     carry: [{ block, items?, count? }], hasWeakItemsCount }
//   input.minutesToday (5-120), input.tierChoice ('support'|'core'|'stretch'|null), input.nowMs, input.recap { itemIds, weakCount } | null
// A rule that does not change the plan writes no adjustment (3.3 R3 is the normal case and is only named in plan.tierRule).

/** R4 moves min(2, vocab slack) minutes to roleplay (7.3 step 5). */
const R4_SHIFT_DEFAULT = 2;
/** R6 micro-drill: 4 minimal-pair items (7.3 step 7). */
const R6_ITEMS_DEFAULT = 4;
/** The roleplay is set to `support` when speaking is below this (7.3 step 2). */
const SPEAKING_SUPPORT_BELOW_DEFAULT = 40;
/** A drill minute adds this many grammar exercises. */
const EXERCISES_PER_DRILL_MIN = 2;
const HOUR = 3600000; const DAY = 86400000;
const DEFERRABLE = ['vocab', 'listening', 'grammar'];

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const uniq = (xs) => [...new Set(xs)];

/** 7.3 step 2: unit mastery -> { tier, rule }. m null or inside [R3.masteryMin, R3.masteryMax] = core; below R2 = support; above R4 for lessonsInRow = stretch. */
export function chooseTier(mastery, highStreak, R) {
  const m = isNum(mastery) ? mastery : null;
  if (m === null) return { tier: R.R3.tier, rule: 'R3' };
  if (m < R.R2.masteryBelow) return { tier: R.R2.tier, rule: 'R2' };
  if (m > R.R4.masteryAbove && (Number(highStreak) || 0) >= R.R4.lessonsInRow) return { tier: R.R4.tier, rule: 'R4' };
  return { tier: R.R3.tier, rule: 'R3' };
}

/**
 * R9 (7.3 step 12), PURE on a list of { key, plannedMin, minMin, priority }. Reserves the minMin of the blocks that are never deferred
 * (speaking, roleplay, warmup, wrapup), then gives vocab / listening / grammar their minMin in priority order while minutes remain; one that gets
 * none is deferred (at most maxDeferred; the rest keep their minMin and the day is longer than asked). The rest is spread in priority order up to
 * the planned minutes. Returns { blocks: [{ key, plannedMin, deferred }], deferred: [key], total }.
 */
export function trimMinutes(blocks, minutesToday, maxDeferred) {
  const floor = (b) => Math.min(b.minMin, b.plannedMin);
  const order = [...blocks].sort((a, b) => a.priority - b.priority);
  const got = new Map(); const deferred = [];
  let left = minutesToday;
  for (const b of order) if (!DEFERRABLE.includes(b.key)) { got.set(b.key, floor(b)); left -= floor(b); }
  for (const b of order) {
    if (!DEFERRABLE.includes(b.key)) continue;
    if (left >= floor(b)) { got.set(b.key, floor(b)); left -= floor(b); }
    else if (deferred.length < maxDeferred && b.plannedMin > 0) { got.set(b.key, 0); deferred.push(b.key); }
    else { got.set(b.key, floor(b)); left -= floor(b); }
  }
  for (const b of order) {
    if (left <= 0) break;
    const room = b.plannedMin - got.get(b.key);
    if (room <= 0 || got.get(b.key) === 0) continue;
    const add = Math.min(room, left); got.set(b.key, got.get(b.key) + add); left -= add;
  }
  const out = blocks.map((b) => ({ key: b.key, plannedMin: got.get(b.key), deferred: deferred.includes(b.key) }));
  return { blocks: out, deferred, total: out.reduce((a, b) => a + b.plannedMin, 0) };
}

/** Plan skeleton: the program blocks in lesson order. */
function baseBlocks(program, content, card) {
  const bl = program.blocks.map((b) => ({ key: b.key, plannedMin: b.min, minMin: b.minMin, priority: b.priority, tier: 'core', items: [], flags: {} }));
  const by = Object.fromEntries(bl.map((b) => [b.key, b]));
  if (by.vocab) by.vocab.items = [...(content.vocab || [])];
  if (by.listening) by.listening.items = [...(content.listening || [])];
  if (by.speaking) by.speaking.items = [...(content.speaking || [])];
  if (by.roleplay) by.roleplay.items = content.roleplay ? [content.roleplay] : [];
  if (by.grammar) { by.grammar.items = [...(content.grammarKeys || [])]; by.grammar.flags.drillCount = content.grammarCount ?? card?.grammar?.drill?.count ?? 0; }
  else if (by.vocab && (content.grammarCount ?? 0) > 0) by.vocab.flags.grammarDrill = content.grammarCount;   // p30 / p45: the drill sits inside vocab
  return { bl, by };
}

export function planDay(input) {
  const { program, learner, content, nowMs } = input;
  const rules = input.rules; const R = rules.rules;        // rules = the whole rules file; R = its `rules` block (R1..R10)
  const card = input.card || {};
  const minutesToday = input.minutesToday;
  const adj = []; const applied = [];
  const note = (ruleKey, reasonCode, msgKey, msgParams, before, after) => { adj.push({ ruleKey, reasonCode, msgKey, msgParams, before, after }); if (!applied.includes(ruleKey)) applied.push(ruleKey); };
  const skills = learner.skills || {};
  const { bl, by } = baseBlocks(program, content, card);
  const mins = () => Object.fromEntries(bl.map((b) => [b.key, b.plannedMin]));

  // ---- step 2: tier (R2, R3, R4) and the skill rule for roleplay
  const planned = chooseTier(learner.mastery?.mastery, learner.mastery?.highStreak, R);
  const learnerTier = ['support', 'core', 'stretch'].includes(input.tierChoice) ? input.tierChoice : null;
  const tier = learnerTier || planned.tier;
  for (const b of bl) b.tier = tier;
  const speakBelow = R.R2.roleplaySupportSpeakingBelow ?? SPEAKING_SUPPORT_BELOW_DEFAULT;
  if (!learnerTier && by.roleplay && isNum(skills.speaking) && skills.speaking < speakBelow) by.roleplay.tier = 'support';

  // ---- step 3: R2 weak topic (reteach the weakest items of the unit in the warm-up)
  let reteach = [];
  if (planned.rule === 'R2') {
    reteach = (content.weak?.[learner.primaryUnit] || []).slice(0, R.R2.reteachItems);
    note('R2', 'mastery_below', 'learning.adj.r2', { unit: learner.primaryUnit, mastery: learner.mastery.mastery, reteach: reteach.length }, { tier: 'core' }, { tier: planned.tier, reteach });
  }

  // ---- step 4: R1 gap between listening or vocabulary and speaking
  if (by.vocab && by.speaking && isNum(skills.speaking)) {
    const gap = R.R1.gapPoints;
    const gl = isNum(skills.listening) ? skills.listening - skills.speaking : -Infinity;
    const gv = isNum(skills.vocabulary) ? skills.vocabulary - skills.speaking : -Infinity;
    if (gl >= gap || gv >= gap) {
      const s = Math.min(R.R1.maxShiftMin, by.vocab.plannedMin - R.R1.vocabMinMin);
      if (s > 0) {
        const before = mins();
        by.vocab.plannedMin -= s; by.speaking.plannedMin += s;
        const keep = Math.max(1, by.vocab.items.length - s);
        const dropped = by.vocab.items.slice(keep);
        by.vocab.items = by.vocab.items.slice(0, keep);
        if (dropped.length) by.vocab.flags.dropped = dropped;
        note('R1', gl >= gap ? 'listening_over_speaking' : 'vocabulary_over_speaking', 'learning.adj.r1', { from: 'vocab', to: 'speaking', minutes: s, gapListening: Number.isFinite(gl) ? gl : null, gapVocabulary: Number.isFinite(gv) ? gv : null }, before, mins());
      }
    }
  }

  // ---- step 5: R4 stretch
  if (tier === R.R4.tier) {
    const before = mins();
    if (by.grammar) by.grammar.flags.drillCount = Math.ceil((by.grammar.flags.drillCount || 0) / 2);
    else if (by.vocab?.flags.grammarDrill) by.vocab.flags.grammarDrill = Math.ceil(by.vocab.flags.grammarDrill / 2);
    for (const b of bl) if (R.R4.skipOptionalDrills) b.flags.skipOptionalDrills = true;
    const slack = by.vocab ? Math.max(0, by.vocab.plannedMin - Math.min(by.vocab.minMin, by.vocab.plannedMin)) : 0;
    const move = by.roleplay && by.vocab ? Math.min(R.R4.shiftMin ?? R4_SHIFT_DEFAULT, slack) : 0;
    if (move > 0) { by.vocab.plannedMin -= move; by.roleplay.plannedMin += move; }
    note('R4', 'mastery_above', 'learning.adj.r4', { unit: learner.primaryUnit, mastery: learner.mastery?.mastery ?? null, moved: move }, before, mins());
  }

  // ---- step 6: R5 repeated grammar error -> focused drill (grammar block in p20, else inside speaking)
  const patterns = (learner.patterns || []).filter((p) => !p.dismissed);
  const hostKey = by.grammar ? 'grammar' : (by.speaking ? 'speaking' : null);
  const r5 = R.R5;
  for (const p of patterns.filter((x) => x.kind === 'grammar')) {
    const n = (p.recent || []).filter((t) => isNum(t) && nowMs - t <= r5.withinHours * HOUR && nowMs - t >= -60000).length;
    if (n < r5.sameErrorCount || !hostKey) continue;
    const before = mins();
    let need = r5.drillMinutes; let taken = 0;
    for (const k of ['vocab', 'listening']) {
      const b = by[k]; if (!b || need <= 0) continue;
      const t = Math.min(need, Math.max(0, b.plannedMin - Math.min(b.minMin, b.plannedMin)));
      b.plannedMin -= t; need -= t; taken += t;
    }
    by[hostKey].plannedMin += taken;
    const drill = { pattern: p.key, minutes: taken, samples: (p.samples || []).slice(-3).map((x) => ({ wrong: x.wrong, right: x.right })) };
    by[hostKey].flags.drills = [...(by[hostKey].flags.drills || []), drill];
    if (hostKey === 'grammar') by.grammar.flags.drillCount = (by.grammar.flags.drillCount || 0) + Math.max(1, taken) * EXERCISES_PER_DRILL_MIN;
    if (by.roleplay) by.roleplay.flags.requirePatterns = uniq([...(by.roleplay.flags.requirePatterns || []), p.key]);
    note('R5', 'same_error', 'learning.adj.r5', { pattern: p.key, count: n, minutes: taken }, before, mins());
  }

  // ---- step 7: R6 repeated sound -> a minimal-pair micro-drill at the end of speaking (no minute change)
  const r6 = R.R6;
  for (const p of patterns.filter((x) => x.kind === 'sound')) {
    const n = (p.recent || []).filter((t) => isNum(t) && nowMs - t <= r6.withinDays * DAY && nowMs - t >= -60000).length;
    const tag = String(p.key).replace(/^sound\./, '');
    const pairs = (content.pairs?.[tag] || []).slice(0, r6.drillItems ?? R6_ITEMS_DEFAULT);
    if (n < r6.sameSoundCount || !by.speaking || !pairs.length) continue;
    by.speaking.flags.microDrills = [...(by.speaking.flags.microDrills || []), { sound: tag, items: pairs }];
    note('R6', 'same_sound', 'learning.adj.r6', { sound: tag, count: n, items: pairs.length }, null, { speaking: { microDrill: tag } });
  }

  // ---- step 8: R7 hesitation in the last speaking blocks
  const r7 = R.R7;
  const rs = (learner.recentSpeaking || []).slice(0, r7.lastBlocks);
  if (by.speaking && rs.length >= r7.lastBlocks) {
    const pm = rs.reduce((a, x) => a + (x.pausesPerMin || 0), 0) / rs.length;
    const rr = rs.reduce((a, x) => a + (x.restartsPerResponse || 0), 0) / rs.length;
    if (pm >= r7.pausesPerMinAtLeast || rr >= r7.restartsPerResponseAtLeast) {
      by.speaking.flags.frames = true; by.speaking.flags.shorterTargets = true; by.speaking.flags.slowAi = true;
      note('R7', pm >= r7.pausesPerMinAtLeast ? 'pauses' : 'restarts', 'learning.adj.r7', { pausesPerMin: Math.round(pm * 10) / 10, restartsPerResponse: Math.round(rr * 10) / 10 }, null, { speaking: { frames: true, shorterTargets: true, slowAi: true } });
    }
  }

  // ---- step 9: R8 weak listening
  if (by.listening && isNum(skills.listening) && skills.listening < R.R8.listeningBelow) {
    by.listening.flags.slowFirst = true;
    by.listening.flags.transcriptAfterFirst = !!R.R8.slowFirstWithTranscriptAfter;
    note('R8', 'listening_low', 'learning.adj.r8', { listening: skills.listening }, null, { listening: { slowFirst: true } });
  }

  // ---- step 10: warm-up items (gate repair units, reteach, checkpoint pull-forward, recap, due); recap minutes
  const warm = by.warmup || null;
  const cap = program.revision?.warmupItems ?? 8;
  let recapMin = 0;
  if (input.recap && (warm || by.vocab)) {
    recapMin = (input.recap.weakCount ?? 0) >= rules.catchup.weakItemsForLongRecap ? rules.catchup.oneDayRecapMinWhenWeak : rules.catchup.oneDayRecapMin;
    const before = mins();
    (warm || by.vocab).plannedMin += recapMin;
    note('CATCHUP', 'one_day_recap', 'learning.adj.recap', { minutes: recapMin }, before, mins());
  }
  const gateUnits = learner.gateUnits || [];
  const gateItems = gateUnits.flatMap((u) => (content.weak?.[u] || []).slice(0, R.R2.reteachItems));
  if (gateItems.length) {
    note('R10', 'gate_revision', 'learning.adj.r10', { units: gateUnits }, null, { warmupFirst: gateItems.length });
    if (gateUnits.includes(learner.primaryUnit) && !learnerTier) for (const b of bl) if (b.key !== 'roleplay' || b.tier !== 'support') b.tier = 'support';
  }
  if ((content.pull || []).length) note('R10', 'checkpoint_pull', 'learning.adj.pull', { items: content.pull.length }, null, { warmupExtra: content.pull.length });
  const recapKeys = input.recap?.itemIds || [];
  const rev = uniq([...gateItems, ...reteach, ...(content.pull || []), ...recapKeys, ...(content.due || [])]);
  const revCap = cap + reteach.length + (content.pull || []).length + gateItems.length + recapKeys.length;
  const revision = rev.slice(0, revCap);
  if (warm) warm.items = revision; else if (by.vocab) by.vocab.flags.revision = revision.slice(0, cap);

  // learner carry-over: extra items of blocks deferred yesterday (7.3 step 12 "carries to the next day's same block")
  for (const c of content.carry || []) {
    const b = by[c.block]; if (!b) continue;
    if (c.block === 'vocab') b.items = uniq([...b.items, ...(c.items || [])]).slice(0, (program.newItemsCap || 99) + (program.exposureExtra || 0));
    else if (c.block === 'listening') b.items = uniq([...b.items, ...(c.items || [])]);
    else if (c.block === 'grammar') b.flags.drillCount = (b.flags.drillCount || 0) + (c.count || 0);
  }

  // ---- step 11: the learner's own tier wins for this day (D-19)
  if (learnerTier && learnerTier !== planned.tier) note('LEARNER', 'tier_chosen', 'learning.adj.learner', { tier: learnerTier, planner: planned.tier }, { tier: planned.tier }, { tier: learnerTier });

  // ---- optional extension block (p45): only when the learner has the time, never required
  let ext = null;
  const base = bl.reduce((a, b) => a + b.plannedMin, 0);
  if (program.extension && minutesToday >= base + program.extension.min) {
    ext = { key: program.extension.key || 'ext', plannedMin: program.extension.min, minMin: 0, priority: 99, tier, items: [...(content.speaking || [])].slice(0, 2), flags: { optional: true } };
  }

  // ---- step 12: R9 trim to the minutes of today
  let deferredKeys = [];
  const planTotal = base;
  if (R.R9.trim && minutesToday < planTotal) {
    const before = mins();
    const t = trimMinutes(bl, minutesToday, R.R9.maxDeferredPerDay);
    for (const r of t.blocks) { const b = by[r.key]; b.plannedMin = r.plannedMin; if (r.deferred) { b.deferred = true; deferredKeys.push(r.key); } }
    note('R9', deferredKeys.length ? 'trimmed_deferred' : 'trimmed', 'learning.adj.r9', { minutesToday, planMinutes: planTotal, deferred: deferredKeys }, before, mins());
  }
  const carry = [];
  for (const k of deferredKeys) {
    const b = by[k];
    if (k === 'vocab') carry.push({ block: 'vocab', items: b.items });
    else if (k === 'listening') carry.push({ block: 'listening', items: b.items });
    else if (k === 'grammar') carry.push({ block: 'grammar', count: b.flags.drillCount || 0 });
  }
  if (by.vocab?.flags.dropped?.length && !deferredKeys.includes('vocab')) carry.push({ block: 'vocab', items: by.vocab.flags.dropped });

  const outBlocks = bl.map((b) => ({ key: b.key, plannedMin: b.plannedMin, minMin: b.minMin, tier: b.tier, items: b.items, flags: b.flags, ...(b.deferred ? { deferred: true } : {}) }));
  if (ext) outBlocks.push({ key: ext.key, plannedMin: ext.plannedMin, minMin: 0, tier: ext.tier, items: ext.items, flags: ext.flags });
  const total = outBlocks.filter((b) => !b.flags?.optional).reduce((a, b) => a + b.plannedMin, 0);
  return {
    plan: {
      blocks: outBlocks, tier, tierBy: learnerTier ? 'learner' : 'planner', tierRule: planned.rule, plannerTier: planned.tier,
      recap: input.recap ? { itemIds: input.recap.itemIds || [], minutes: recapMin } : null, carry, rules: applied, dueItems: revision, minutesToday, totalMin: total,
      shortDay: minutesToday < Math.ceil((rules.planner?.maxMinutesBelowPlan ?? 0) * planTotal), weakUnit: planned.rule === 'R2' ? learner.primaryUnit : null,
    },
    adjustments: adj,
  };
}

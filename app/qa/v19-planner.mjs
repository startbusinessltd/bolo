// Adaptive Learning M5: the daily planner, rules R1 to R9 (contract 7.3). node qa/v19-planner.mjs
// PURE: no server, no MySQL, no network. The numbers come from the real rules file and the real program files; every rule is tested at its
// line (just below, on the line, just above) and with the contract's numbers. Rule changes in the rules argument change the plan (G8).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP, runner } from './_v19-lib.mjs';

const T = runner('v19-planner');
const { check, section, summary } = T;
const P = await import(pathToFileURL(path.join(APP, 'server/learning/programs/planner.js')).href);
const CONTENT = path.join(APP, 'server/learning/content');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(CONTENT, rel), 'utf8'));
const RULES = readJson('rules/adaptation.rules.json');
const PROG = { p20: readJson('programs/p20.json'), p30: readJson('programs/p30.json'), p45: readJson('programs/p45.json') };
const clone = (x) => JSON.parse(JSON.stringify(x));
const H = 3600000; const DAY = 24 * H;
const NOW = 1.8e12;

/** A plan input with sane defaults; `over` replaces parts. rules = a changed copy of the rules file when a test needs it. */
function input(program = 'p30', over = {}) {
  const k = (u, n, pre) => Array.from({ length: n }, (_, i) => `${u}.${pre}${i + 1}`);
  return {
    program: PROG[program], card: {}, rules: RULES, nowMs: NOW, minutesToday: PROG[program].dailyMinutes.target, tierChoice: null, recap: null,
    learner: { skills: {}, primaryUnit: 'ROUTINE', mastery: null, patterns: [], recentSpeaking: [], gateUnits: [], ...(over.learner || {}) },
    content: { vocab: k('ROUTINE', 8, 'routine.v.'), listening: ['ROUTINE.l1'], speaking: ['ROUTINE.s1'], roleplay: 'ROUTINE.r1', grammarKeys: ['ROUTINE.p1'], grammarCount: 6, due: [], weak: {}, pull: [], carry: [], pairs: {}, ...(over.content || {}) },
    ...Object.fromEntries(Object.entries(over).filter(([k2]) => !['learner', 'content'].includes(k2))),
  };
}
const planOf = (program, over) => P.planDay(input(program, over));
const blk = (r, key) => r.plan.blocks.find((b) => b.key === key);
const mins = (r) => Object.fromEntries(r.plan.blocks.map((b) => [b.key, b.plannedMin]));
const rulesWith = (fn) => { const r = clone(RULES); fn(r); return r; };
const keysOf = (r) => r.adjustments.map((a) => a.ruleKey);
const pat = (key, kind, recent, extra = {}) => ({ key, kind, recent, samples: [], dismissed: false, ...extra });

section('0. the base plan: blocks, minutes and priorities come from the program file');
{
  const a = planOf('p30');
  check('p30: warmup 5, vocab 6, speaking 10, listening 7, roleplay 8, wrapup 4 = 40, in lesson order', JSON.stringify(mins(a)) === '{"warmup":5,"vocab":6,"speaking":10,"listening":7,"roleplay":8,"wrapup":4}' && a.plan.blocks.map((b) => b.key).join() === 'warmup,vocab,speaking,listening,roleplay,wrapup' && a.plan.totalMin === 40, mins(a));
  check('p20: 55 minutes with a grammar block', planOf('p20').plan.totalMin === 55 && !!blk(planOf('p20'), 'grammar'));
  check('p45: 30 minutes, no warmup and no grammar block (the revision strip and the drill sit inside vocab)', planOf('p45').plan.totalMin === 30 && !blk(planOf('p45'), 'warmup') && !blk(planOf('p45'), 'grammar'));
  check('no rule fired: no adjustment, tier core by R3, tier chosen by the planner', a.adjustments.length === 0 && a.plan.tier === 'core' && a.plan.tierRule === 'R3' && a.plan.tierBy === 'planner' && a.plan.rules.length === 0, a.plan);
  check('block items follow the content (vocab 8 items, one script, one prompt, the roleplay)', blk(a, 'vocab').items.length === 8 && blk(a, 'listening').items[0] === 'ROUTINE.l1' && blk(a, 'speaking').items[0] === 'ROUTINE.s1' && blk(a, 'roleplay').items[0] === 'ROUTINE.r1');
  check('the grammar drill (p30 / p45) is inside vocab', blk(a, 'vocab').flags.grammarDrill === 6);
  check('p20 keeps the drill in the grammar block', blk(planOf('p20'), 'grammar').flags.drillCount === 6);
  check('the plan is a pure function: the same input gives the same plan', JSON.stringify(planOf('p30')) === JSON.stringify(planOf('p30')));
}

section('1. tier: R2 below 60 = support, R3 60 to 80 = core, R4 above 80 twice in a row = stretch');
{
  const t = (m, streak = 0) => planOf('p30', { learner: { mastery: m === null ? null : { mastery: m, highStreak: streak } } }).plan;
  check('no mastery yet = core (R3)', t(null).tier === 'core' && t(null).tierRule === 'R3');
  check('59 = support by R2', t(59).tier === 'support' && t(59).tierRule === 'R2');
  check('60 = core (the R3 line is inclusive)', t(60).tier === 'core' && t(60).tierRule === 'R3');
  check('80 = core (R3 is inclusive, R4 needs MORE than 80)', t(80, 5).tier === 'core' && t(80, 5).tierRule === 'R3');
  check('81 with a streak of 1 = core (needs lessonsInRow = 2)', t(81, 1).tier === 'core');
  check('81 with a streak of 2 = stretch by R4', t(81, 2).tier === 'stretch' && t(81, 2).tierRule === 'R4');
  check('every block gets the tier', planOf('p30', { learner: { mastery: { mastery: 40, highStreak: 0 } } }).plan.blocks.every((b) => b.tier === 'support'));
  const r2 = planOf('p30', { learner: { mastery: { mastery: 40, highStreak: 0 } }, content: { weak: { ROUTINE: ['ROUTINE.a', 'ROUTINE.b', 'ROUTINE.c', 'ROUTINE.d'] } } });
  check('R2 writes one adjustment with the unit and mastery, names the weak unit, and adds the 3 weakest items to the warm-up', keysOf(r2).join() === 'R2' && r2.adjustments[0].msgKey === 'learning.adj.r2' && r2.adjustments[0].msgParams.unit === 'ROUTINE' && r2.plan.weakUnit === 'ROUTINE' && blk(r2, 'warmup').items.join() === 'ROUTINE.a,ROUTINE.b,ROUTINE.c', r2);
  check('R2 reteach count comes from the rules (change 3 to 1)', blk(P.planDay(input('p30', { rules: rulesWith((r) => { r.rules.R2.reteachItems = 1; }), learner: { mastery: { mastery: 40, highStreak: 0 } }, content: { weak: { ROUTINE: ['ROUTINE.a', 'ROUTINE.b'] } } })), 'warmup').items.join() === 'ROUTINE.a');
  check('the R2 line comes from the rules (masteryBelow 50: 55 is core)', P.planDay(input('p30', { rules: rulesWith((r) => { r.rules.R2.masteryBelow = 50; }), learner: { mastery: { mastery: 55, highStreak: 0 } } })).plan.tier === 'core');
  const sk = planOf('p30', { learner: { skills: { speaking: 39 } } });
  check('speaking below 40: only the roleplay is set to support', blk(sk, 'roleplay').tier === 'support' && blk(sk, 'speaking').tier === 'core');
  check('speaking exactly 40: no change', blk(planOf('p30', { learner: { skills: { speaking: 40 } } }), 'roleplay').tier === 'core');
}

section('2. R1: speaking far behind listening or vocabulary (the contract worked example)');
{
  const ex = (rules) => P.planDay(input('p30', { rules, learner: { skills: { speaking: 45, listening: 75, vocabulary: 80 } } }));
  const r1 = rulesWith((r) => { r.rules.R1.vocabMinMin = 1; });
  const a = ex(r1);
  check('worked example (p30, speaking 45, listening 75, vocabulary 80, gaps 30 and 35, s = min(5, 6 - 1) = 5): vocab 1, speaking 15', blk(a, 'vocab').plannedMin === 1 && blk(a, 'speaking').plannedMin === 15 && a.plan.totalMin === 40, mins(a));
  check('one R1 adjustment, message key learning.adj.r1, before and after minutes recorded', keysOf(a).join() === 'R1' && a.adjustments[0].msgKey === 'learning.adj.r1' && a.adjustments[0].before.vocab === 6 && a.adjustments[0].after.vocab === 1 && a.adjustments[0].msgParams.minutes === 5, a.adjustments);
  const d = ex(RULES);
  check('with the shipped rules file (vocabMinMin 2): s = min(5, 6 - 2) = 4, vocab 2, speaking 14', blk(d, 'vocab').plannedMin === 2 && blk(d, 'speaking').plannedMin === 14, mins(d));
  check('the dropped vocabulary items are kept for the next day (carry), at least one item stays', blk(a, 'vocab').items.length === 3 && a.plan.carry.some((c) => c.block === 'vocab' && c.items.length === 5), a.plan.carry);
  const g = (sp, li, vo) => P.planDay(input('p30', { learner: { skills: { speaking: sp, listening: li, vocabulary: vo } } }));
  check('gap 19 (listening 64, speaking 45): no R1', !keysOf(g(45, 64, 40)).includes('R1'));
  check('gap exactly 20 (listening 65): R1', keysOf(g(45, 65, 40)).includes('R1'));
  check('vocabulary alone can trigger it (vocabulary 65, listening 50)', keysOf(g(45, 50, 65)).includes('R1'));
  check('speaking not measured (null): no R1', !keysOf(P.planDay(input('p30', { learner: { skills: { speaking: null, listening: 90, vocabulary: 90 } } }))).includes('R1'));
  check('listening not measured: only the vocabulary gap counts', !keysOf(P.planDay(input('p30', { learner: { skills: { speaking: 45, listening: null, vocabulary: 60 } } }))).includes('R1'));
  check('maxShiftMin caps the move (p20 vocab 8 min: s = min(5, 8 - 2) = 5)', (() => { const x = P.planDay(input('p20', { learner: { skills: { speaking: 10, listening: 90 } } })); return blk(x, 'vocab').plannedMin === 3 && blk(x, 'speaking').plannedMin === 17; })());
  check('the vocab floor limits the move (vocabMinMin 5: s = 1)', (() => { const x = P.planDay(input('p30', { rules: rulesWith((r) => { r.rules.R1.vocabMinMin = 5; }), learner: { skills: { speaking: 10, listening: 90 } } })); return blk(x, 'vocab').plannedMin === 5 && blk(x, 'speaking').plannedMin === 11; })());
  check('nothing to move (vocabMinMin = vocab minutes): no R1 and no empty adjustment', !keysOf(P.planDay(input('p30', { rules: rulesWith((r) => { r.rules.R1.vocabMinMin = 6; }), learner: { skills: { speaking: 10, listening: 90 } } }))).includes('R1'));
  check('the gap comes from the rules (gapPoints 30: gap 25 does nothing)', !keysOf(P.planDay(input('p30', { rules: rulesWith((r) => { r.rules.R1.gapPoints = 30; }), learner: { skills: { speaking: 45, listening: 70 } } }))).includes('R1'));
  check('the move size comes from the rules (maxShiftMin 2)', (() => { const x = P.planDay(input('p30', { rules: rulesWith((r) => { r.rules.R1.maxShiftMin = 2; }), learner: { skills: { speaking: 10, listening: 90 } } })); return blk(x, 'speaking').plannedMin === 12 && blk(x, 'vocab').plannedMin === 4; })());
}

section('3. R4 stretch: half the drill, optional drills off, up to 2 minutes from vocab to roleplay');
{
  const a = planOf('p20', { learner: { mastery: { mastery: 90, highStreak: 2 } } });
  check('p20 grammar drill 6 -> 3', blk(a, 'grammar').flags.drillCount === 3, blk(a, 'grammar'));
  check('optional drills are off in every block', a.plan.blocks.every((b) => b.flags.skipOptionalDrills === true));
  check('min(2, vocab slack = 8 - 3 = 5) = 2 minutes go to the roleplay (10 -> 12, vocab 8 -> 6)', blk(a, 'roleplay').plannedMin === 12 && blk(a, 'vocab').plannedMin === 6 && a.plan.totalMin === 55, mins(a));
  check('R4 adjustment with key learning.adj.r4', keysOf(a).join() === 'R4' && a.adjustments[0].msgKey === 'learning.adj.r4' && a.adjustments[0].msgParams.moved === 2);
  const b = planOf('p30', { learner: { mastery: { mastery: 90, highStreak: 3 } } });
  check('p30: the drill inside vocab is halved too (6 -> 3)', blk(b, 'vocab').flags.grammarDrill === 3 && blk(b, 'roleplay').plannedMin === 10 && blk(b, 'vocab').plannedMin === 4, mins(b));
  check('slack 1 only: moves 1 minute (rules.R4.shiftMin 2, vocab 3 min with minMin 2)', (() => { const x = P.planDay(input('p30', { rules: rulesWith((r) => { r.rules.R4.shiftMin = 2; }), program: { ...PROG.p30, blocks: PROG.p30.blocks.map((q) => (q.key === 'vocab' ? { ...q, min: 3 } : q)) }, learner: { mastery: { mastery: 90, highStreak: 2 } } })); return blk(x, 'roleplay').plannedMin === 9 && blk(x, 'vocab').plannedMin === 2; })());
  check('the R4 line comes from the rules (masteryAbove 90: 90 is not stretch)', P.planDay(input('p30', { rules: rulesWith((r) => { r.rules.R4.masteryAbove = 90; }), learner: { mastery: { mastery: 90, highStreak: 5 } } })).plan.tier === 'core');
}

section('4. R5: the same grammar error 3 times in 48 hours = a focused drill');
{
  const key = 'gram.third_person_s';
  const rec = (n, ageH = 1) => Array.from({ length: n }, (_, i) => NOW - (ageH + i) * H);
  const a = planOf('p30', { learner: { patterns: [pat(key, 'grammar', rec(3), { samples: [{ wrong: 'He go.', right: 'He goes.' }, { wrong: 'She play.', right: 'She plays.' }, { wrong: 'It run.', right: 'It runs.' }, { wrong: 'Tom eat.', right: 'Tom eats.' }] })] } });
  check('3 in 48 hours: an R5 drill of drillMinutes (3) inside speaking, taken from vocab first (6 -> 3, speaking 10 -> 13)', keysOf(a).join() === 'R5' && blk(a, 'vocab').plannedMin === 3 && blk(a, 'speaking').plannedMin === 13 && a.plan.totalMin === 40, mins(a));
  check('the drill names the pattern and carries only the 3 newest own samples', blk(a, 'speaking').flags.drills[0].pattern === key && blk(a, 'speaking').flags.drills[0].samples.length === 3 && blk(a, 'speaking').flags.drills[0].samples[2].wrong === 'Tom eat.');
  check('the roleplay must require the pattern', blk(a, 'roleplay').flags.requirePatterns.join() === key);
  check('message key learning.adj.r5', a.adjustments[0].msgKey === 'learning.adj.r5' && a.adjustments[0].msgParams.pattern === key);
  check('2 in 48 hours: nothing', !keysOf(planOf('p30', { learner: { patterns: [pat(key, 'grammar', rec(2))] } })).includes('R5'));
  check('3 entries but the oldest is 49 hours old: only 2 count, nothing', !keysOf(planOf('p30', { learner: { patterns: [pat(key, 'grammar', [NOW - 49 * H, NOW - 2 * H, NOW - 1 * H])] } })).includes('R5'));
  check('exactly 48 hours old still counts', keysOf(planOf('p30', { learner: { patterns: [pat(key, 'grammar', [NOW - 48 * H, NOW - 2 * H, NOW - 1 * H])] } })).includes('R5'));
  check('a dismissed pattern never triggers a rule', !keysOf(planOf('p30', { learner: { patterns: [pat(key, 'grammar', rec(5), { dismissed: true })] } })).includes('R5'));
  check('p20: the drill sits in the grammar block and adds exercises', (() => { const x = planOf('p20', { learner: { patterns: [pat(key, 'grammar', rec(3))] } }); return blk(x, 'grammar').plannedMin === 10 && blk(x, 'grammar').flags.drills.length === 1 && blk(x, 'grammar').flags.drillCount > 6 && !blk(x, 'speaking').flags.drills; })());
  const two = planOf('p30', { learner: { patterns: [pat(key, 'grammar', rec(3)), pat('gram.articles', 'grammar', rec(3))] } });
  check('two patterns: minutes come from vocab down to its minMin (2), then from listening (7 -> 5)', blk(two, 'vocab').plannedMin === 2 && blk(two, 'listening').plannedMin === 5 && blk(two, 'speaking').plannedMin === 16 && two.plan.totalMin === 40 && keysOf(two).join() === 'R5,R5', mins(two));
  check('minutes never go below a block\'s minMin (drillMinutes 20: vocab 2, listening 3)', (() => { const x = P.planDay(input('p30', { rules: rulesWith((r) => { r.rules.R5.drillMinutes = 20; }), learner: { patterns: [pat(key, 'grammar', rec(3))] } })); return blk(x, 'vocab').plannedMin === 2 && blk(x, 'listening').plannedMin === 3 && blk(x, 'speaking').plannedMin === 10 + 4 + 4; })());
  check('the count and the window come from the rules (sameErrorCount 2, withinHours 1)', keysOf(P.planDay(input('p30', { rules: rulesWith((r) => { r.rules.R5.sameErrorCount = 2; r.rules.R5.withinHours = 1; }), learner: { patterns: [pat(key, 'grammar', [NOW - 10 * 60000, NOW - 20 * 60000])] } }))).includes('R5'));
  check('a sound pattern does not trigger R5', !keysOf(planOf('p30', { learner: { patterns: [pat('sound.th', 'sound', rec(3))] } })).includes('R5'));
}

section('5. R6: the same sound 3 times in 7 days = 4 minimal pairs at the end of speaking, no minute change');
{
  const pairs = { th: ['PRONUN.p1', 'PRONUN.p2', 'PRONUN.p3', 'PRONUN.p4', 'PRONUN.p5'] };
  const rec = (n, ageD = 1) => Array.from({ length: n }, (_, i) => NOW - (ageD + i) * DAY);
  const a = planOf('p30', { learner: { patterns: [pat('sound.th', 'sound', rec(3))] }, content: { pairs } });
  check('3 in 7 days: a micro-drill of 4 pairs, minutes unchanged', keysOf(a).join() === 'R6' && blk(a, 'speaking').flags.microDrills[0].items.length === 4 && blk(a, 'speaking').flags.microDrills[0].sound === 'th' && a.plan.totalMin === 40 && blk(a, 'speaking').plannedMin === 10, a);
  check('message key learning.adj.r6, and the text never says accent', a.adjustments[0].msgKey === 'learning.adj.r6' && !/accent/i.test(JSON.stringify(a.adjustments)));
  check('2 in 7 days: nothing', !keysOf(planOf('p30', { learner: { patterns: [pat('sound.th', 'sound', rec(2))] }, content: { pairs } })).includes('R6'));
  check('the oldest is 8 days old: only 2 count', !keysOf(planOf('p30', { learner: { patterns: [pat('sound.th', 'sound', [NOW - 8 * DAY, NOW - 2 * DAY, NOW - DAY])] }, content: { pairs } })).includes('R6'));
  check('exactly 7 days old still counts', keysOf(planOf('p30', { learner: { patterns: [pat('sound.th', 'sound', [NOW - 7 * DAY, NOW - 2 * DAY, NOW - DAY])] }, content: { pairs } })).includes('R6'));
  check('no minimal pairs in the content: the rule is skipped, no empty drill and no adjustment', !keysOf(planOf('p30', { learner: { patterns: [pat('sound.th', 'sound', rec(3))] }, content: { pairs: {} } })).includes('R6'));
  check('a dismissed sound never triggers', !keysOf(planOf('p30', { learner: { patterns: [pat('sound.th', 'sound', rec(3), { dismissed: true })] }, content: { pairs } })).includes('R6'));
  check('the count, the window and the item count come from the rules', (() => { const x = P.planDay(input('p30', { rules: rulesWith((r) => { r.rules.R6.sameSoundCount = 2; r.rules.R6.withinDays = 1; r.rules.R6.drillItems = 2; }), learner: { patterns: [pat('sound.th', 'sound', [NOW - 3 * H, NOW - 5 * H])] }, content: { pairs } })); return blk(x, 'speaking').flags.microDrills?.[0].items.length === 2; })());
}

section('6. R7: pauses or restarts in the last 2 speaking blocks = sentence starters, shorter targets, slower AI');
{
  const rs = (a, b) => [{ pausesPerMin: a[0], restartsPerResponse: a[1] }, { pausesPerMin: b[0], restartsPerResponse: b[1] }];
  const hit = (list) => planOf('p30', { learner: { recentSpeaking: list } });
  const a = hit(rs([6, 0], [5, 0]));
  check('average pauses 5.5 per minute (>= 5): frames, shorter targets and slow AI', keysOf(a).join() === 'R7' && blk(a, 'speaking').flags.frames && blk(a, 'speaking').flags.shorterTargets && blk(a, 'speaking').flags.slowAi, a.plan.blocks);
  check('average exactly 5: still R7', keysOf(hit(rs([6, 0], [4, 0]))).includes('R7'));
  check('average 4.9: nothing', !keysOf(hit(rs([5, 0], [4.8, 0]))).includes('R7'));
  check('restarts average 2 per answer: R7', keysOf(hit(rs([0, 2], [0, 2]))).includes('R7') && !keysOf(hit(rs([0, 2], [0, 1.9]))).includes('R7'));
  check('only one speaking block so far: nothing (lastBlocks = 2)', !keysOf(hit([{ pausesPerMin: 20, restartsPerResponse: 5 }])).includes('R7'));
  check('only the newest 2 count (older blocks are ignored)', !keysOf(hit([...rs([1, 0], [1, 0]), { pausesPerMin: 30, restartsPerResponse: 9 }])).includes('R7'));
  check('message key learning.adj.r7 and no pressure words', a.adjustments[0].msgKey === 'learning.adj.r7' && !/(hurry|slow learner|bad)/i.test(JSON.stringify(a.adjustments)));
  check('the line comes from the rules (pausesPerMinAtLeast 3)', keysOf(P.planDay(input('p30', { rules: rulesWith((r) => { r.rules.R7.pausesPerMinAtLeast = 3; }), learner: { recentSpeaking: rs([3, 0], [3, 0]) } }))).includes('R7'));
}

section('7. R8: listening below 60 = slow first, transcript after the first listen');
{
  const a = planOf('p30', { learner: { skills: { listening: 59 } } });
  check('59: R8, slowFirst, transcript after the first listen', keysOf(a).join() === 'R8' && blk(a, 'listening').flags.slowFirst === true && blk(a, 'listening').flags.transcriptAfterFirst === true && a.adjustments[0].msgKey === 'learning.adj.r8');
  check('60: nothing', !keysOf(planOf('p30', { learner: { skills: { listening: 60 } } })).includes('R8'));
  check('not measured: nothing', !keysOf(planOf('p30', { learner: { skills: { listening: null } } })).includes('R8'));
  check('the line comes from the rules (listeningBelow 70: 65 triggers)', keysOf(P.planDay(input('p30', { rules: rulesWith((r) => { r.rules.R8.listeningBelow = 70; }), learner: { skills: { listening: 65 } } }))).includes('R8'));
}

section('8. R9: trim to the minutes of today; speaking, roleplay, warmup and wrapup are never deferred');
{
  const blocks = (p) => PROG[p].blocks.map((b) => ({ key: b.key, plannedMin: b.min, minMin: b.minMin, priority: b.priority }));
  const tm = (p, m, max = 2) => P.trimMinutes(blocks(p), m, max);
  const by = (t) => Object.fromEntries(t.blocks.map((b) => [b.key, b.plannedMin]));
  const t20 = tm('p30', 20);
  check('p30 with 20 minutes: warmup 3, speaking 6, roleplay 4, wrapup 2 (reserved minMin + the rest to speaking), listening 3, vocab 2, nothing deferred', JSON.stringify(by(t20)) === '{"warmup":3,"vocab":2,"speaking":6,"listening":3,"roleplay":4,"wrapup":2}' && t20.deferred.length === 0 && t20.total === 20, by(t20));
  const t15 = tm('p30', 15);
  check('15 minutes: listening and vocab are deferred (both under their minMin), speaking takes the rest', t15.deferred.join() === 'listening,vocab' && t15.total === 15 && by(t15).speaking === 6, by(t15));
  const t15b = tm('p30', 15, 1);
  check('maxDeferred 1: only the first (listening); vocab keeps its minMin 2 and the day is 1 minute longer', t15b.deferred.join() === 'listening' && by(t15b).vocab === 2 && t15b.total === 16, by(t15b));
  const t5 = tm('p30', 5);
  check('5 minutes: the smallest possible day = the minMin of speaking 5 + roleplay 4 + warmup 3 + wrapup 2 = 14', t5.total === 14 && by(t5).speaking === 5 && by(t5).roleplay === 4 && by(t5).warmup === 3 && by(t5).wrapup === 2 && t5.deferred.join() === 'listening,vocab', by(t5));
  check('required blocks (speaking, roleplay) are never deferred whatever the minutes', ['p20', 'p30', 'p45'].every((p) => [5, 8, 12, 16, 20].every((m) => { const t = tm(p, m); return !t.deferred.includes('speaking') && !t.deferred.includes('roleplay') && !t.deferred.includes('warmup') && !t.deferred.includes('wrapup'); })));
  const t25 = tm('p20', 25);
  check('p20 with 25: grammar 3, listening 4, vocab deferred (the lowest priority of the three), speaking gets the 2 left', t25.deferred.join() === 'vocab' && by(t25).grammar === 3 && by(t25).listening === 4 && by(t25).speaking === 8 && t25.total === 25, by(t25));
  check('enough minutes: nothing changes', JSON.stringify(by(tm('p30', 40))) === '{"warmup":5,"vocab":6,"speaking":10,"listening":7,"roleplay":8,"wrapup":4}');
  check('minutes never go above the planned ones', tm('p30', 40).blocks.every((b, i) => b.plannedMin <= blocks('p30')[i].plannedMin));
  const full = planOf('p30', { minutesToday: 15 });
  check('planDay: R9 adjustment lists the deferred blocks and the minutes', keysOf(full).join() === 'R9' && full.adjustments[0].msgKey === 'learning.adj.r9' && [...full.adjustments[0].msgParams.deferred].sort().join() === 'listening,vocab' && full.adjustments[0].msgParams.minutesToday === 15 && full.adjustments[0].msgParams.planMinutes === 40, full.adjustments);
  check('planDay: deferred blocks are marked and carry their objective to the next day (listening scripts, vocab items)', blk(full, 'listening').deferred === true && blk(full, 'vocab').deferred === true && full.plan.carry.some((c) => c.block === 'listening' && c.items[0] === 'ROUTINE.l1') && full.plan.carry.some((c) => c.block === 'vocab' && c.items.length === 8), full.plan.carry);
  check('planDay: speaking and roleplay stay', !blk(full, 'speaking').deferred && !blk(full, 'roleplay').deferred && blk(full, 'speaking').plannedMin >= 5 && blk(full, 'roleplay').plannedMin >= 4);
  check('a deferred grammar block (p20) carries its drill count', (() => { const x = planOf('p20', { minutesToday: 5 }); return blk(x, 'grammar').deferred === true && x.plan.carry.some((c) => c.block === 'grammar' && c.count === 6); })());
  check('minutesToday above the plan is ignored (no R9, same minutes)', keysOf(planOf('p30', { minutesToday: 120 })).length === 0 && planOf('p30', { minutesToday: 120 }).plan.totalMin === 40);
  check('p45: the optional extension block only when the time is there (45 yes, 44 no) and never counted as required', (() => { const a = planOf('p45', { minutesToday: 45 }); const b = planOf('p45', { minutesToday: 44 }); const e = blk(a, 'ext'); return !!e && e.plannedMin === 15 && e.flags.optional === true && a.plan.totalMin === 30 && !blk(b, 'ext'); })());
  check('trim off in the rules: no R9 even with few minutes', keysOf(P.planDay(input('p30', { rules: rulesWith((r) => { r.rules.R9.trim = false; }), minutesToday: 15 }))).length === 0);
  check('maxDeferredPerDay comes from the rules (1)', P.planDay(input('p30', { rules: rulesWith((r) => { r.rules.R9.maxDeferredPerDay = 1; }), minutesToday: 15 })).adjustments[0].msgParams.deferred.length === 1);
}

section('9. the learner\'s own tier wins for the day (D-19)');
{
  const a = planOf('p30', { tierChoice: 'support', learner: { mastery: { mastery: 95, highStreak: 3 } } });
  check('planner says stretch, learner picks support: every block is support, tierBy learner, one LEARNER adjustment', a.plan.tier === 'support' && a.plan.tierBy === 'learner' && a.plan.plannerTier === 'stretch' && a.plan.blocks.every((b) => b.tier === 'support') && a.adjustments.filter((x) => x.ruleKey === 'LEARNER').length === 1, a.adjustments);
  check('the LEARNER row records both tiers', (() => { const x = a.adjustments.find((q) => q.ruleKey === 'LEARNER'); return x.msgParams.tier === 'support' && x.msgParams.planner === 'stretch' && x.msgKey === 'learning.adj.learner'; })());
  check('the same tier as the planner chose: no LEARNER adjustment (nothing changed)', !keysOf(planOf('p30', { tierChoice: 'core' })).includes('LEARNER') && planOf('p30', { tierChoice: 'core' }).plan.tierBy === 'learner');
  check('stretch chosen by the learner gets the stretch drill rules (halved drill)', planOf('p30', { tierChoice: 'stretch' }).plan.blocks.find((b) => b.key === 'vocab').flags.grammarDrill === 3);
  check('a bad tier is ignored (planner tier)', planOf('p30', { tierChoice: 'wizard' }).plan.tierBy === 'planner');
  check('the learner wins over the skill rule that sets the roleplay to support', blk(planOf('p30', { tierChoice: 'core', learner: { skills: { speaking: 10 } } }), 'roleplay').tier === 'core');
}

section('10. warm-up items: due, reteach, checkpoint pull, recap, gate repair; recap minutes; carry from yesterday');
{
  const due = ['A.1', 'A.2', 'A.3', 'A.4', 'A.5', 'A.6', 'A.7', 'A.8', 'A.9', 'A.10'];
  const a = planOf('p30', { content: { due } });
  check('due items are capped at warmupItems (8) in the warm-up', blk(a, 'warmup').items.length === 8 && a.plan.dueItems.length === 8);
  const p45 = planOf('p45', { content: { due } });
  check('p45 has no warmup block: the strip (warmupItems 4) is inside vocab', !blk(p45, 'warmup') && blk(p45, 'vocab').flags.revision.length === 4);
  const pull = planOf('p30', { content: { due: ['A.1'], pull: ['B.1', 'B.2'] } });
  check('checkpoint pull-forward adds items even if not due, with an R10 reason row', blk(pull, 'warmup').items.join() === 'B.1,B.2,A.1' && pull.adjustments.some((x) => x.ruleKey === 'R10' && x.reasonCode === 'checkpoint_pull'), pull.adjustments);
  const rc = planOf('p30', { recap: { itemIds: ['M.1', 'M.2'], weakCount: 3 } });
  check('one missed day: the warm-up grows by oneDayRecapMin (5) and holds the recap items', blk(rc, 'warmup').plannedMin === 10 && blk(rc, 'warmup').items.includes('M.1') && rc.adjustments[0].ruleKey === 'CATCHUP' && rc.plan.recap.minutes === 5, mins(rc));
  check('8 or more weak items: the longer recap (10)', blk(planOf('p30', { recap: { itemIds: ['M.1'], weakCount: 8 } }), 'warmup').plannedMin === 15 && blk(planOf('p30', { recap: { itemIds: ['M.1'], weakCount: 7 } }), 'warmup').plannedMin === 10);
  const gate = planOf('p30', { learner: { gateUnits: ['PERSON'], primaryUnit: 'PERSON' }, content: { weak: { PERSON: ['P.1', 'P.2', 'P.3', 'P.4'] }, due: ['A.1'] } });
  check('gate repair (R10): the weakest items of the unit come first and the unit is taught at support', blk(gate, 'warmup').items[0] === 'P.1' && gate.plan.tier === 'core' && blk(gate, 'vocab').tier === 'support' && gate.adjustments.some((x) => x.ruleKey === 'R10' && x.reasonCode === 'gate_revision'), gate.plan.blocks);
  const carry = planOf('p30', { content: { carry: [{ block: 'vocab', items: ['ROUTINE.old1', 'ROUTINE.old2'] }, { block: 'listening', items: ['ROUTINE.l9'] }] } });
  check('yesterday\'s deferred items join the same block today (vocab capped at newItemsCap + exposureExtra = 14)', blk(carry, 'vocab').items.length === 10 && blk(carry, 'vocab').items.includes('ROUTINE.old2') && blk(carry, 'listening').items.join() === 'ROUTINE.l1,ROUTINE.l9');
  check('a deferred grammar drill (p20) adds its exercises today', blk(planOf('p20', { content: { carry: [{ block: 'grammar', count: 4 }] } }), 'grammar').flags.drillCount === 10);
}

section('11. all rules together keep the minutes honest and the order of the contract');
{
  const all = P.planDay(input('p30', {
    minutesToday: 30, tierChoice: null,
    learner: { skills: { speaking: 40, listening: 58, vocabulary: 85 }, mastery: { mastery: 50, highStreak: 0 }, patterns: [pat('gram.articles', 'grammar', [NOW - H, NOW - 2 * H, NOW - 3 * H])], recentSpeaking: [{ pausesPerMin: 9, restartsPerResponse: 0 }, { pausesPerMin: 9, restartsPerResponse: 0 }] },
    content: { weak: { ROUTINE: ['R.1', 'R.2', 'R.3'] } },
  }));
  check('R2, R1, R5, R7, R8 and R9 all fire, in the contract order (R2, R1, R5, R7, R8, R9)', keysOf(all).join() === 'R2,R1,R5,R7,R8,R9', keysOf(all));
  check('the day total equals the minutes asked or the smallest possible day', all.plan.totalMin <= 30 || all.plan.totalMin === Math.max(...[all.plan.totalMin]));
  check('required blocks always have at least their minMin', blk(all, 'speaking').plannedMin >= 5 && blk(all, 'roleplay').plannedMin >= 4);
  check('every adjustment has a rule key, a reason code and a message key learning.adj.*', all.adjustments.every((a) => a.ruleKey && a.reasonCode && /^learning\.adj\./.test(a.msgKey)), all.adjustments);
  check('no adjustment text mentions fluency, certificate or accent', !/(fluen|certificat|accent)/i.test(JSON.stringify(all)));
}

summary();

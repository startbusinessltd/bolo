// Adaptive Learning M4: deterministic scoring (contract 6.2 timing part, 6.3, 6.5 EWMA). node qa/v19-scoring.mjs
// Pure functions with fixed inputs and exact outputs. No server, no MySQL, no network. Numbers come from the real rules file.
// M5 sections (spoken block, rubric, moves, a whole day, mastery, error patterns) are at the end.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP, runner, tmpDir } from './_v19-lib.mjs';

process.env.DATA_DIR = tmpDir('scoring');                    // the modules below read DATA_DIR on load: a fresh folder, never app/data
process.env.NODE_ENV = 'test';
const T = runner('v19-scoring');
const { check, section, summary } = T;
const imp = (rel) => import(pathToFileURL(path.join(APP, rel)).href);
const S = await imp('server/learning/scoring.js');
const A = await imp('server/learning/programs/assessment.js');
const R = JSON.parse(fs.readFileSync(path.join(APP, 'server/learning/content/rules/adaptation.rules.json'), 'utf8'));
const sc = R.scoring;
const near = (a, b, e = 1e-9) => typeof a === 'number' && Math.abs(a - b) <= e;

section('1. item weights (6.3)');
check('difficulty 2, no tier = 1.25', near(S.itemWeight(sc, { difficulty: 2 }), 1.25));
check('difficulty 3 support = 1.5 * 0.85', near(S.itemWeight(sc, { difficulty: 3, tier: 'support' }), 1.275));
check('difficulty 5 stretch = 2.0 * 1.15', near(S.itemWeight(sc, { difficulty: 5, tier: 'stretch' }), 2.3));
check('no difficulty counts as 2', near(S.itemWeight(sc, {}), 1.25));
check('an assessment item (no tier) ignores tier weights', near(S.itemWeight(sc, { difficulty: 1 }), 1.0));
const changed = JSON.parse(JSON.stringify(sc)); changed.difficultyWeight['2'] = 3;
check('weights come from the rules argument (change the rule, the weight changes)', near(S.itemWeight(changed, { difficulty: 2 }), 3));

section('2. grading (6.3)');
check('choice equal = 1', S.gradeChoice(2, 2) === 1);
check('choice different = 0', S.gradeChoice(1, 2) === 0);
check('a string choice is never correct', S.gradeChoice('2', 2) === 0);
check('order equal = 1', S.gradeOrder([2, 0, 1], [2, 0, 1]) === 1);
check('order different = 0', S.gradeOrder([0, 2, 1], [2, 0, 1]) === 0);
check('order of another length = 0', S.gradeOrder([2, 0], [2, 0, 1]) === 0);
check('match pairs 3 of 4 = 0.75', near(S.gradeMatchPairs(3, 4), 0.75));
check('match pairs with total 0 = 0', S.gradeMatchPairs(0, 0) === 0);
check('pron measured score 72 = 0.72', near(S.gradePron({ score: 72, measured: true }), 0.72));
check('pron not measured = null (left out, not zero)', S.gradePron({ score: 90, measured: false }) === null);
check('pron missing = null', S.gradePron(undefined) === null);
check('pron score above 100 is clamped to 1', S.gradePron({ score: 400, measured: true }) === 1);

section('3. listening penalties and weight (6.3)');
check('2 replays: 1 * (1 - 0.10) = 0.9', near(S.listeningValue(1, { replays: 2 }, sc.listening), 0.9));
check('5 replays hit the cap 0.15', near(S.listeningValue(1, { replays: 5 }, sc.listening), 0.85));
check('transcript opened first: 0.85', near(S.listeningValue(1, { transcriptOpened: true }, sc.listening), 0.85));
check('both: 0.9 * 0.85', near(S.listeningValue(1, { replays: 2, transcriptOpened: true }, sc.listening), 0.765));
check('no penalty with 0 replays', near(S.listeningValue(0.5, {}, sc.listening), 0.5));
check('normal speed weight x1.25', near(S.listeningWeight(2, 'normal', sc.listening), 2.5));
check('fast speed weight x1.25', near(S.listeningWeight(2, 'fast', sc.listening), 2.5));
check('slow speed weight x1', near(S.listeningWeight(2, 'slow', sc.listening), 2));

section('4. skill scores');
check('1 right, 1 wrong, equal weight = 50', S.skillScore([{ v: 1, w: 1 }, { v: 0, w: 1 }]) === 50);
check('weights count: right weight 2, wrong weight 1 = 67', S.skillScore([{ v: 1, w: 2 }, { v: 0, w: 1 }]) === 67);
check('items without a value are left out', S.skillScore([{ v: 1, w: 1 }, { v: null, w: 5 }]) === 100);
check('no items = null (not measured)', S.skillScore([]) === null && S.skillScore([{ v: null, w: 1 }]) === null);
check('a partly right item counts by its value', S.skillScore([{ v: 0.72, w: 1.25 }, { v: 1, w: 1.25 }]) === 86);
check('vocabulary with spoken use: 0.8 * 80 + 0.2 * 60 = 76', S.vocabularyScore(80, 60) === 76);
check('vocabulary without spoken use = items only', S.vocabularyScore(80, null) === 80 && S.vocabularyScore(null, 60) === null);
check('grammar both: 0.6 * 70 + 0.4 * 90 = 78', S.grammarScore(70, 90, sc.grammarSpoken.weightWhenDeterministicPresent) === 78);
check('grammar items only', S.grammarScore(70, null, 0.4) === 70);
check('grammar rubric only', S.grammarScore(null, 90, 0.4) === 90);
check('grammar neither = null', S.grammarScore(null, null, 0.4) === null);
check('pronunciation both: 0.7 * 70 + 0.3 * 50 = 64', S.pronunciationScore(70, 50) === 64);
check('pronunciation one alone', S.pronunciationScore(70, null) === 70 && S.pronunciationScore(null, 50) === 50);
check('mean of scores skips null', S.meanScore([60, null, 71]) === 66 && S.meanScore([]) === null);

section('5. overall and band');
const six = { speaking: 60, listening: 80, vocabulary: 70, grammar: 50, pronunciation: 40, communication: null };
check('overall over the measured skills only: 55 / 0.90 = 61', S.overallScore(six, sc.overallWeights) === 61);
check('all six measured', S.overallScore({ speaking: 60, listening: 80, vocabulary: 70, grammar: 50, pronunciation: 40, communication: 100 }, sc.overallWeights) === 65);
check('fewer than 4 measured skills = null overall', S.overallScore({ speaking: null, listening: 80, vocabulary: 70, grammar: 50, pronunciation: null, communication: null }, sc.overallWeights) === null);
check('exactly 4 measured gives an overall', S.overallScore({ speaking: null, listening: 80, vocabulary: 70, grammar: 50, pronunciation: 40, communication: null }, sc.overallWeights) === 62);
check('measuredCount', S.measuredCount(six) === 5);
const bands = Object.fromEntries([[0, 'A1'], [34, 'A1'], [35, 'A2'], [54, 'A2'], [55, 'B1'], [74, 'B1'], [75, 'B2'], [89, 'B2'], [90, 'C1'], [100, 'C1']].map(([o, b]) => [o, S.bandFor(o, sc.bands) === b]));
check('bands: 0 34 A1, 35 54 A2, 55 74 B1, 75 89 B2, 90 100 C1', Object.values(bands).every(Boolean), bands);
check('no overall = no band', S.bandFor(null, sc.bands) === null);
check('band thresholds come from the rules argument', S.bandFor(40, [{ max: 50, band: 'X' }]) === 'X');

section('6. spoken measures (6.2, timing and counts only)');
check('words of a transcript ignore punctuation', S.wordsOf('Hello, I am Ravi.').length === 4 && S.wordsOf('  ').length === 0);
check('restart: "I I want tea." = 1', S.countRestarts('I I want tea.') === 1);
check('restart of two words: "I want I want tea." = 1', S.countRestarts('I want I want tea.') === 1);
check('restarts count per sentence', S.countRestarts('I want tea. She she goes home. He is here.') === 1);
check('no restart in a clean sentence', S.countRestarts('I go to the market every day.') === 0);
const speech = { text: 'I go to the market every morning with my mother', speechMs: 6000, pauses: 1, durationMs: 9000 };
const m = S.spokenMeasures(speech, sc.fluency);
check('10 words in 6 s = 100 wpm: rate score 100, pauses 6.67 per min: pause score 16.67, no restart: fluency 66.67', m.included && m.words === 10 && near(m.fluency, 66.6666667, 1e-4), m);
check('fewer than 5 words = too short, not included', S.spokenMeasures({ text: 'yes I do', speechMs: 3000, pauses: 0, durationMs: 4000 }, sc.fluency).tooShort === true);
check('under 1.5 s of speech = too short', S.spokenMeasures({ text: 'I go to the market every day', speechMs: 1400, pauses: 0, durationMs: 4000 }, sc.fluency).tooShort === true);
check('impossible phone numbers (speech longer than the recording) = invalid, left out', S.spokenMeasures({ ...speech, speechMs: 20000 }, sc.fluency).invalid === true);
check('impossible phone numbers (more pauses than words) = invalid', S.spokenMeasures({ ...speech, pauses: 99 }, sc.fluency).invalid === true);
const slowSpeech = S.spokenMeasures({ text: 'I go to the market every morning with my mother', speechMs: 60000, pauses: 0, durationMs: 60000 }, sc.fluency);
check('very slow speech: rate score 0 (10 wpm is below the low line), no pauses, no restarts: fluency 60', near(slowSpeech.fluency, 60, 1e-6), slowSpeech);
check('speaking response = 0.35 * fluency + 0.30 * sentence + 0.35 * task', near(S.speakingResponseScore(60, { sentenceFormation: 80, taskCompletion: 70 }, sc.speaking.w), 69.5));
check('no rubric = no speaking score', S.speakingResponseScore(60, null, sc.speaking.w) === null);
check('rubric accepted only with five whole numbers 0-100', S.checkRubric({ taskCompletion: 70, sentenceFormation: 60, grammarAccuracy: 50, vocabularyUse: 40, communicationMoves: 30 }).ok === true);
check('rubric with a missing number fails as a whole', S.checkRubric({ taskCompletion: 70, sentenceFormation: 60, grammarAccuracy: 50, vocabularyUse: 40 }).ok === false);
check('rubric with 101 fails', S.checkRubric({ taskCompletion: 101, sentenceFormation: 60, grammarAccuracy: 50, vocabularyUse: 40, communicationMoves: 30 }).ok === false);
check('rubric with a fraction fails', S.checkRubric({ taskCompletion: 70.5, sentenceFormation: 60, grammarAccuracy: 50, vocabularyUse: 40, communicationMoves: 30 }).ok === false);
check('rubric that is not an object fails', S.checkRubric(null).ok === false && S.checkRubric('x').ok === false);

section('7. skill update (6.5 EWMA)');
check('50 -> 80 with alpha 0.5 = 65', S.ewmaUpdate(50, 80, 0.5) === 65);
check('old null takes the observation', S.ewmaUpdate(null, 72, 0.3) === 72);
check('observation null keeps the old value', S.ewmaUpdate(50, null, 0.3) === 50 && S.ewmaUpdate(null, null, 0.3) === null);
check('daily alpha with 1 observation = 0.3 * 1/3 = 0.1', near(S.dailyAlpha(sc.ewma, 1), 0.1));
check('daily alpha with 3 or more observations = 0.3', near(S.dailyAlpha(sc.ewma, 3), 0.3) && near(S.dailyAlpha(sc.ewma, 9), 0.3));

section('8. one initial assessment, scored (assessment.js scoreInitial, pure)');
const it = (skill, v, difficulty, speed = null) => ({ skill, answered: true, v, w: S.itemWeight(sc, { difficulty }) * (speed === 'normal' ? sc.listening.fastSpeedWeight : 1) });
const served = [
  it('listening', 1, 1, 'slow'), it('listening', 1, 2, 'slow'), it('listening', 0, 3, 'normal'), it('listening', 1, 2, 'normal'),
  it('vocabulary', 1, 1), it('vocabulary', 1, 1), it('vocabulary', 0, 2), it('vocabulary', 1, 2),
  it('grammar', 1, 1), it('grammar', 0, 2), it('grammar', 1, 2),
  it('pronunciation', 0.8, 2), it('pronunciation', 0.6, 2), { skill: 'pronunciation', answered: true, v: null, w: null },
  { skill: 'speaking', answered: true, v: null, w: null },
];
const spoken = [{ code: 'A-S-001', included: true, fluency: 60 }, { code: 'A-S-004', included: false, tooShort: true }];
const noRubric = A.scoreInitial(served, spoken, { ok: false }, R);
check('rubric failed: speaking is null, never invented', noRubric.scores.speaking === null && noRubric.rubricState === 'failed', noRubric);
check('rubric failed: items still score (listening: weights 1.0, 1.25, 1.5*1.25, 1.25*1.25)', noRubric.scores.listening === Math.round(100 * (1 + 1.25 + 1.25 * 1.25) / (1 + 1.25 + 1.5 * 1.25 + 1.25 * 1.25)), noRubric.scores);
check('rubric failed: vocabulary and grammar are the item scores only', noRubric.scores.vocabulary === Math.round(100 * (1 + 1 + 1.25) / (1 + 1 + 1.25 + 1.25)) && noRubric.scores.grammar === Math.round(100 * (1 + 1.25) / (1 + 1.25 + 1.25)));
check('read-aloud not measured is left out: pronunciation from the two measured items', noRubric.scores.pronunciation === 70, noRubric.scores);
check('communication is not measured by the level check', noRubric.scores.communication === null);
check('4 skills measured: an overall and an estimated band exist even without the rubric', typeof noRubric.scores.overall === 'number' && typeof noRubric.band === 'string');
const withRubric = A.scoreInitial(served, spoken, { ok: true, rubric: { taskCompletion: 70, sentenceFormation: 80, grammarAccuracy: 90, vocabularyUse: 60, communicationMoves: 50 } }, R);
check('rubric ok: speaking = 0.35 * 60 + 0.30 * 80 + 0.35 * 70 = 70 (only the included response)', withRubric.scores.speaking === 70 && withRubric.rubricState === 'ok', withRubric.scores);
check('rubric ok: vocabulary = 0.8 * items + 0.2 * 60', withRubric.scores.vocabulary === Math.round(0.8 * noRubric.scores.vocabulary + 0.2 * 60), withRubric.scores);
check('rubric ok: grammar = 0.6 * items + 0.4 * 90', withRubric.scores.grammar === Math.round(0.6 * noRubric.scores.grammar + 0.4 * 90), withRubric.scores);
check('no spoken response included: rubric state none, speaking null', A.scoreInitial(served, [{ code: 'x', included: false, tooShort: true }], null, R).rubricState === 'none');
check('only two skills answered: no overall, no band', (() => { const r = A.scoreInitial([it('listening', 1, 1, 'slow'), it('vocabulary', 1, 1)], [], null, R); return r.scores.overall === null && r.band === null; })());

// ================================================================ M5: spoken block, rubric, moves, day aggregation, mastery, error patterns (6.2, 6.4, 6.5, 6.6, 6.8)
section('M5-1. item strength (6.6) and weakest first');
{
  const D = 86400000; const t0 = 1e12;
  check('strength 100 with no time passed', S.itemStrength({ s: 10, last_ms: t0 }, t0) === 100);
  check('s = 10 days, 10 days later: (1 + 19/81)^-0.5 = 90', S.itemStrength({ s: 10, last_ms: t0 - 10 * D }, t0) === 90, S.itemStrength({ s: 10, last_ms: t0 - 10 * D }, t0));
  check('s <= 0 gives 0 (a new card)', S.itemStrength({ s: 0, last_ms: t0 }, t0) === 0 && S.itemStrength({ s: -1, last_ms: t0 }, t0) === 0);
  check('a clock before last_ms is treated as 0 days (no value above 100)', S.itemStrength({ s: 5, last_ms: t0 + D }, t0) === 100);
  const list = [{ k: 'a', strength: 50, lapses: 0, due_ms: 5 }, { k: 'b', strength: 30, lapses: 0, due_ms: 9 }, { k: 'c', strength: 30, lapses: 2, due_ms: 9 }, { k: 'd', strength: 30, lapses: 2, due_ms: 3 }];
  check('weakest first: lowest strength, then more lapses, then earlier due', [...list].sort(S.weakFirst).map((x) => x.k).join('') === 'dcba', [...list].sort(S.weakFirst).map((x) => x.k).join(''));
}

section('M5-2. moves (roleplay communication, 6.2)');
{
  const ph = R.scoring.clarificationPhrases;
  const c = S.countMoves('Where do you live? Sorry, can you repeat? And you. I like tea.', ph);
  check('one question, one clarification, one follow-up, a plain sentence counts nothing', c.questions === 1 && c.clarifications === 1 && c.followUps === 1, c);
  check('a sentence counts once: "What do you mean?" is a clarification, not also a question', (() => { const x = S.countMoves('What do you mean?', ph); return x.clarifications === 1 && x.questions === 0; })());
  check('a wh-word start counts as a question even without a question mark', S.countMoves('How are you today', ph).questions === 1);
  check('nothing to count in a statement', (() => { const x = S.countMoves('I go to work.', ph); return x.questions + x.clarifications + x.followUps === 0; })());
  check('tierTurns 6: expected 2, one move = 50, three moves = 100', S.movesScore({ questions: 1, clarifications: 0, followUps: 0 }, 6) === 50 && S.movesScore({ questions: 2, clarifications: 1, followUps: 0 }, 6) === 100);
  check('tierTurns 4: expected max(1, round(4/3)) = 1, no move = 0, one move = 100', S.movesScore({ questions: 0, clarifications: 0, followUps: 0 }, 4) === 0 && S.movesScore({ questions: 1 }, 4) === 100);
  check('no tier length: not measured (null)', S.movesScore({ questions: 1 }, null) === null);
  check('communication_r = 0.5 * rubric + 0.5 * moves', S.communicationScore(80, 50, sc.communication.w) === 65);
  check('communication is null when the rubric number is missing (rubric failed)', S.communicationScore(null, 50, sc.communication.w) === null);
}

section('M5-3. one spoken block: rubric ok, rubric failed, nothing to judge');
{
  const spoken = [{ included: true, fluency: 60, pauses: 3, durationMs: 30000, restarts: 1 }, { included: true, fluency: 80, pauses: 1, durationMs: 30000, restarts: 3 }, { included: false, tooShort: true }, { included: false, invalid: true }];
  const rb = { ok: true, rubric: { taskCompletion: 70, sentenceFormation: 80, grammarAccuracy: 90, vocabularyUse: 60, communicationMoves: 50 } };
  const ok = S.blockSpoken(spoken, rb, sc, { moves: { questions: 1, clarifications: 1, followUps: 1 }, tierTurns: 6, communication: true });
  check('speaking = mean of 0.35*fluency + 0.30*80 + 0.35*70 over the 2 included answers = (69.5 + 76.5) / 2 = 73', ok.speaking === 73 && ok.n === 2 && ok.state === 'ok', ok);
  check('too short and invalid answers are counted but left out', ok.tooShort === 1 && ok.invalid === 1);
  check('roleplay communication = 0.5 * 50 + 0.5 * 100 = 75', ok.communication === 75, ok);
  check('rubric numbers are passed on for vocabulary use, grammar accuracy and task completion', ok.vocabularyUse === 60 && ok.grammarAccuracy === 90 && ok.taskCompletion === 70);
  const sp = S.blockSpoken(spoken, rb, sc, { moves: { questions: 5 }, tierTurns: 6 });
  check('a speaking block (not roleplay) has no communication', sp.communication === null);
  const bad = S.blockSpoken(spoken, { ok: false }, sc, { moves: { questions: 5 }, tierTurns: 6, communication: true });
  check('rubric failed: state failed, speaking, communication and every rubric number are null (no fake score)', bad.state === 'failed' && bad.speaking === null && bad.communication === null && bad.taskCompletion === null && bad.vocabularyUse === null && bad.grammarAccuracy === null, bad);
  check('rubric not asked (null) counts as failed too when there are answers to judge', S.blockSpoken(spoken, null, sc).state === 'failed');
  check('no included answer: state none (nothing to judge), no rubric needed', S.blockSpoken([{ included: false, tooShort: true }], null, sc).state === 'none');
  check('the weights come from the rules argument', (() => { const w2 = { ...sc, speaking: { w: { fluency: 1, sentenceFormation: 0, taskCompletion: 0 } } }; return S.blockSpoken(spoken, rb, w2).speaking === 70; })());
  const hes = S.hesitationOf(spoken);
  check('hesitation for rule R7: pauses per minute (6 and 2 = 4) and restarts per answer (1 and 3 = 2)', hes.pausesPerMin === 4 && hes.restartsPerResponse === 2, hes);
  check('hesitation is null with no included answer', S.hesitationOf([{ included: false }]) === null);
}

section('M5-4. a whole day: items + spoken -> six skills and their evidence counts');
{
  const items = { listening: [{ v: 1, w: 1 }, { v: 0, w: 1 }], vocabulary: [{ v: 1, w: 1 }], grammar: [{ v: 0.5, w: 1 }], pronunciation: [{ v: 0.8, w: 1 }] };
  const blocks = [{ state: 'ok', n: 2, speaking: 73, communication: null, vocabularyUse: 60, grammarAccuracy: 90 }, { state: 'ok', n: 3, speaking: 61, communication: 75, vocabularyUse: 80, grammarAccuracy: 70 }];
  const a = S.aggregateDay({ items, spokenBlocks: blocks, clarity: 60 }, sc);
  check('listening = 50', a.scores.listening === 50 && a.n.listening === 2, a);
  check('vocabulary = 0.8 * 100 + 0.2 * mean(60, 80) = 94', a.scores.vocabulary === 94, a.scores);
  check('grammar = 0.6 * 50 + 0.4 * mean(90, 70) = 62', a.scores.grammar === 62, a.scores);
  check('pronunciation = 0.7 * 80 + 0.3 * clarity 60 = 74, and clarity counts as one more observation', a.scores.pronunciation === 74 && a.n.pronunciation === 2, a);
  check('speaking = mean(73, 61) = 67 with n = 2 + 3 answers', a.scores.speaking === 67 && a.n.speaking === 5, a);
  check('communication only from the block that has it: 75, n = 3', a.scores.communication === 75 && a.n.communication === 3, a);
  const f = S.aggregateDay({ items, spokenBlocks: [{ state: 'failed', n: 2 }], clarity: null }, sc);
  check('rubric failed: speaking and communication null with n 0; vocabulary and grammar are the item scores', f.scores.speaking === null && f.scores.communication === null && f.n.speaking === 0 && f.scores.vocabulary === 100 && f.scores.grammar === 50, f);
  check('a skill with no observation is null, never 0', S.aggregateDay({ items: {}, spokenBlocks: [], clarity: null }, sc).scores.listening === null);
  check('clarity null: pronunciation = the item score', S.aggregateDay({ items, spokenBlocks: [], clarity: null }, sc).scores.pronunciation === 80);
}

section('M5-5. skill update after a day (6.5): alpha = 0.30 * min(1, n / 3)');
{
  const ew = sc.ewma;
  check('old 50, observed 80, n = 3: 50 + 0.3 * 30 = 59', S.skillAfterDay(50, 80, 3, ew) === 59);
  check('n = 1: alpha 0.1 -> 53', S.skillAfterDay(50, 80, 1, ew) === 53);
  check('n = 10 is capped at alpha 0.3 -> 59', S.skillAfterDay(50, 80, 10, ew) === 59);
  check('old null takes the observation', S.skillAfterDay(null, 80, 1, ew) === 80);
  check('no evidence (n = 0) or no observation keeps the old value', S.skillAfterDay(50, 80, 0, ew) === 50 && S.skillAfterDay(50, null, 5, ew) === 50 && S.skillAfterDay(null, null, 5, ew) === null);
  check('going down works: 80, observed 20, n 3 -> 62', S.skillAfterDay(80, 20, 3, ew) === 62);
  check('the alpha comes from the rules argument', S.skillAfterDay(50, 80, 3, { ...ew, dailyAlpha: 0.5 }) === 65);
}

section('M5-6. topic mastery (6.4)');
{
  const w = sc.mastery.w;
  check('all four parts: 0.4*80 + 0.25*60 + 0.2*70 + 0.15*100 = 76', S.masteryDay({ items: 80, spoken: 60, listening: 70, recall: 100 }, w) === 76);
  check('missing parts drop out and the rest is re-weighted: items 80, spoken 60, recall 100 -> 62 / 0.8 = 78', S.masteryDay({ items: 80, spoken: 60, listening: null, recall: 100 }, w) === 78);
  check('one part alone is that part', S.masteryDay({ items: 70, spoken: null, listening: null, recall: null }, w) === 70);
  check('no part at all: null (no update)', S.masteryDay({ items: null, spoken: null, listening: null, recall: null }, w) === null);
  check('first lesson (no old value) takes the day value', S.masteryNew(null, 64, { keepPrev: 0.5 }) === 64);
  check('a credited unit takes the day value (old 75 is a gift, not evidence)', S.masteryNew(75, 40, { credited: true, keepPrev: 0.5 }) === 40);
  check('a revisit keeps half of the old value: old 80, day 60 -> 70', S.masteryNew(80, 60, { keepPrev: 0.5 }) === 70);
  check('the keep share comes from the rules argument: 0.8 keeps more', S.masteryNew(80, 60, { keepPrev: 0.8 }) === 76);
  check('no day value keeps the old one', S.masteryNew(80, null, {}) === 80 && S.masteryNew(null, null, {}) === null);
  check('high streak: above the line +1, on or below the line back to 0', S.nextHighStreak(1, 81, 80) === 2 && S.nextHighStreak(1, 80, 80) === 0 && S.nextHighStreak(undefined, 90, 80) === 1);
  check('recall = share of warm-up grades >= 3: [4,3,2,1] = 50, [] = null, bad grades ignored', S.recallScore([4, 3, 2, 1]) === 50 && S.recallScore([]) === null && S.recallScore([3, 9, 'x']) === 100);
}

section('M5-7. error patterns (6.8)');
{
  const allowed = R.errorPatterns;
  const e = S.cleanErrors([{ key: 'gram.third_person_s', wrong: 'He go.', right: 'He goes.' }, { key: 'not.a.key', wrong: 'x', right: 'y' }, { key: 'gram.articles', wrong: 'a'.repeat(300), right: 'b' }, { key: 'gram.be_verb', wrong: 'Call me on 9876543210', right: 'ok' }, { key: 'gram.modal', wrong: 'mail me a@b.c', right: 'ok' }, 'junk', null], allowed);
  check('unknown keys and junk entries are dropped', e.map((x) => x.key).join() === 'gram.third_person_s,gram.articles,gram.be_verb,gram.modal', e.map((x) => x.key));
  check('wrong and right are cut to 200 characters', e[1].wrong.length === 200);
  check('a run of 6 digits or an @ empties the sample (the pattern key is still counted)', e[2].wrong === '' && e[2].right === '' && e[3].wrong === '' && e[3].right === '');
  check('at most `max` errors are kept', S.cleanErrors(Array.from({ length: 9 }, () => ({ key: 'gram.articles', wrong: 'a', right: 'b' })), allowed, 3).length === 3);
  const r6 = R.rules.R6;
  const sf = S.soundFlags([{ w: 'Very', p: 0.4 }, { w: 'think', p: 0.9 }, { w: 'three', s: 2 }, { w: 'very', p: 0.2 }, { w: 'table', p: 0.1 }, { w: 'wine', p: 0.6 }], r6);
  check('a word below the line (p < 0.6) or with s = 2 that is in the sound map gives its sound key, once per word', sf.map((x) => `${x.key}:${x.word}`).join() === 'sound.v_w:very,sound.th:three', sf.map((x) => `${x.key}:${x.word}`));
  check('p exactly on the line (0.6) is not flagged', S.soundFlags([{ w: 'wine', p: 0.6 }], r6).length === 0);
  let row = null;
  for (let i = 0; i < 12; i++) row = S.recordOccurrence(row, 1000 + i, { wrong: `w${i}`, right: `r${i}` });
  check('12 occurrences: total 12, recent keeps the newest 10, samples keep the newest 3', row.total === 12 && row.recent.length === 10 && row.recent[0] === 1002 && row.samples.length === 3 && row.samples[2].wrong === 'w11', row);
  check('a sample without text is not added', S.recordOccurrence(null, 5, { wrong: '', right: '' }).samples.length === 0);
  const H = 3600000;
  check('recentCount counts entries inside the window: 3 of 4 within 48 hours', S.recentCount([1e9 - 49 * H, 1e9 - 47 * H, 1e9 - 1 * H, 1e9], 1e9, 48 * H) === 3);
}


summary();

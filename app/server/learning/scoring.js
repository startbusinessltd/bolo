// Scoring of the learning engine (contract section 6). PURE functions: numbers in, numbers out, no database, no clock, no AI.
// M4 wrote the deterministic parts (6.2 spoken measures from timing and counts, 6.3 graded items, skill score, overall, band, 6.5 EWMA).
// M5 appends the rubric combination, topic mastery and error-pattern helpers below the marker at the end; it must not rewrite these.
// Every weight and threshold comes in as an argument read from adaptation.rules.json -> scoring (G8). The only fixed numbers here are the
// ones the contract writes as literals in 6.3 (0.8 / 0.2 for vocabulary, 0.7 / 0.3 for pronunciation, 4 skills for an overall): named below.
// "Not measured" is null and is never replaced by a guess.

export const SKILLS = ['speaking', 'listening', 'vocabulary', 'grammar', 'pronunciation', 'communication'];
/** 6.3: vocabulary = 0.8 * items + 0.2 * vocabularyUse (rubric). */
export const VOCAB_ITEMS_SHARE = 0.8;
/** 6.3: pronunciation = 0.7 * read-aloud / say-it items + 0.3 * clarity. */
export const PRON_ITEMS_SHARE = 0.7;
/** 6.3: an overall needs at least this many measured skills. */
export const MIN_SKILLS_FOR_OVERALL = 4;
/** 6.2: a spoken response with fewer words or less speech than this is too little to judge. */
export const MIN_SPOKEN_WORDS = 5;
export const MIN_SPEECH_MS = 1500;

export const clamp01 = (x) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const toScore = (x) => (isNum(x) ? Math.min(100, Math.max(0, Math.round(x))) : null);

// ---------------------------------------------------------------- 6.3 graded items
/**
 * Weight of one graded item: difficultyWeight[difficulty] * tierWeight[tier]. Assessment items have no tier (1.0); an item without a
 * difficulty counts as 2. `scoring` = rules.scoring.
 */
export function itemWeight(scoring, { difficulty = 2, tier = null } = {}) {
  const dw = scoring?.difficultyWeight?.[String(difficulty)] ?? scoring?.difficultyWeight?.['2'] ?? 1;
  const tw = tier ? (scoring?.tierWeight?.[tier] ?? 1) : 1;
  return dw * tw;
}
/** mcq_meaning, gap_fill, listen_pick, *_mcq, grammar_gap: 1 when the sent choice equals the answer, else 0. */
export const gradeChoice = (choice, answer) => (Number.isInteger(choice) && Number.isInteger(answer) && choice === answer ? 1 : 0);
/** order_words: 1 when the sent order equals the answer exactly, else 0. */
export function gradeOrder(order, answer) {
  if (!Array.isArray(order) || !Array.isArray(answer) || order.length !== answer.length) return 0;
  return order.every((x, i) => Number.isInteger(x) && x === answer[i]) ? 1 : 0;
}
/** match_pairs: correct pairs / total pairs. */
export const gradeMatchPairs = (correct, total) => (Number.isInteger(correct) && Number.isInteger(total) && total > 0 ? clamp01(correct / total) : 0);
/** say_it, read_aloud: pron.score / 100 when pron.measured is true; otherwise null (the item is left out, not graded, not zero). */
export function gradePron(pron) {
  if (!pron || typeof pron !== 'object' || pron.measured !== true || !isNum(pron.score)) return null;
  return clamp01(pron.score / 100);
}
/** Listening value: v * (1 - min(replayPenaltyMax, replays * perReplay)) * (1 - transcriptBeforeAnswerPenalty if the transcript was opened first). Practice only. */
export function listeningValue(v, { replays = 0, transcriptOpened = false } = {}, listening = {}) {
  if (!isNum(v)) return null;
  const r = Math.max(0, Math.floor(Number(replays) || 0));
  const replayCut = Math.min(listening.replayPenaltyMax ?? 0, r * (listening.replayPenaltyPerReplay ?? 0));
  const tCut = transcriptOpened ? (listening.transcriptBeforeAnswerPenalty ?? 0) : 0;
  return clamp01(v * (1 - replayCut) * (1 - tCut));
}
/** Listening weight: multiplied by fastSpeedWeight when the clip was played at normal speed or faster. */
export const listeningWeight = (w, speed, listening = {}) => (speed === 'normal' || speed === 'fast' ? w * (listening.fastSpeedWeight ?? 1) : w);

/** score = round(100 * sum(w*v) / sum(w)) over the items that have a value; null with none. items: [{ v (0..1 or null), w }] */
export function skillScore(items) {
  let sw = 0; let swv = 0;
  for (const it of items || []) {
    if (!isNum(it?.v) || !isNum(it?.w) || it.w <= 0) continue;
    sw += it.w; swv += it.w * clamp01(it.v);
  }
  return sw > 0 ? Math.round((100 * swv) / sw) : null;
}
/** mean of numbers, rounded; null with none (null entries are skipped). */
export function meanScore(list) {
  const xs = (list || []).filter(isNum);
  return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
}

/** vocabulary = 0.8 * item score + 0.2 * vocabularyUse when both exist; otherwise the item score. */
export function vocabularyScore(itemScore, vocabularyUse = null) {
  if (itemScore === null || itemScore === undefined) return null;
  return isNum(vocabularyUse) ? Math.round(VOCAB_ITEMS_SHARE * itemScore + (1 - VOCAB_ITEMS_SHARE) * vocabularyUse) : itemScore;
}
/** grammar = (1 - rubricWeight) * item score + rubricWeight * grammarAccuracy when both exist; otherwise whichever exists (null when none). rubricWeight = scoring.grammarSpoken.weightWhenDeterministicPresent. */
export function grammarScore(itemScore, grammarAccuracy = null, rubricWeight = 0.4) {
  const a = isNum(itemScore) ? itemScore : null; const b = isNum(grammarAccuracy) ? grammarAccuracy : null;
  if (a !== null && b !== null) return Math.round((1 - rubricWeight) * a + rubricWeight * b);
  return a ?? b;
}
/** pronunciation = 0.7 * item score + 0.3 * clarity when both exist; one alone otherwise; null when none. */
export function pronunciationScore(itemScore, clarity = null) {
  const a = isNum(itemScore) ? itemScore : null; const b = isNum(clarity) ? clarity : null;
  if (a !== null && b !== null) return Math.round(PRON_ITEMS_SHARE * a + (1 - PRON_ITEMS_SHARE) * b);
  return a ?? b;
}
/** Number of measured (non-null) skills in a { skill: score|null } object. */
export const measuredCount = (scores) => SKILLS.filter((s) => isNum(scores?.[s])).length;
/** overall = round(sum(weight*score) / sum(weight)) over the measured skills; null when fewer than 4 skills are measured. */
export function overallScore(scores, weights) {
  if (measuredCount(scores) < MIN_SKILLS_FOR_OVERALL) return null;
  let sw = 0; let sws = 0;
  for (const s of SKILLS) {
    const x = scores[s]; const w = weights?.[s];
    if (!isNum(x) || !isNum(w) || w <= 0) continue;
    sw += w; sws += w * x;
  }
  return sw > 0 ? Math.round(sws / sw) : null;
}
/** The ESTIMATED band: the first entry of `bands` with overall <= max. Never a result, never a pass. null when overall is null. */
export function bandFor(overall, bands) {
  if (!isNum(overall)) return null;
  for (const b of bands || []) if (overall <= b.max) return b.band;
  return null;
}

// ---------------------------------------------------------------- 6.2 spoken measures (deterministic part)
/** Words of a transcript (letters and digits, any script). */
export function wordsOf(text) {
  return String(text ?? '').normalize('NFC').split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);
}
/** Restarts: an immediate repeat of the first one or two words of a sentence ("I I want", "I want I want"); at most one per sentence. */
export function countRestarts(text) {
  let n = 0;
  for (const s of String(text ?? '').split(/[.!?]+/)) {
    const w = wordsOf(s).map((x) => x.toLowerCase());
    if (w.length >= 2 && w[0] === w[1]) n++;
    else if (w.length >= 4 && w[0] === w[2] && w[1] === w[3]) n++;
  }
  return n;
}
/**
 * One spoken response. speech = { words (number or STT word list), speechMs, pauses, durationMs, text? }; fluencyRules = rules.scoring.fluency.
 * The server counts words and restarts from the transcript itself; a phone with impossible numbers (speechMs > durationMs, pauses > words) is
 * ignored: the response is then `invalid` and left out. Returns { words, restarts, included, tooShort, invalid, fluency|null }.
 * Fluency is about hesitation, never accent.
 */
export function spokenMeasures(speech, fluencyRules) {
  const s = speech && typeof speech === 'object' ? speech : {};
  const fromText = s.text ? wordsOf(s.text).length : 0;
  const fromPhone = Array.isArray(s.words) ? s.words.length : (isNum(s.words) ? Math.max(0, Math.floor(s.words)) : 0);
  const words = fromText || fromPhone;
  const speechMs = isNum(s.speechMs) ? s.speechMs : 0; const durationMs = isNum(s.durationMs) ? s.durationMs : 0;
  const pauses = isNum(s.pauses) ? Math.max(0, s.pauses) : 0;
  const restarts = s.text ? countRestarts(s.text) : 0;
  const out = { words, restarts, speechMs, pauses, durationMs, included: false, tooShort: false, invalid: false, fluency: null };
  if (speechMs > durationMs || pauses > words || durationMs <= 0) { out.invalid = true; return out; }
  if (words < MIN_SPOKEN_WORDS || speechMs < MIN_SPEECH_MS) { out.tooShort = true; return out; }
  const f = fluencyRules || {};
  const rate = words / (speechMs / 60000);
  const rateScore = 100 * clamp01((rate - f.rateLoWpm) / (f.rateHiWpm - f.rateLoWpm));
  const pausesPerMin = pauses / (durationMs / 60000);
  const pauseScore = 100 * (1 - clamp01(pausesPerMin / f.pausesPerMinMax));
  const restartScore = 100 * (1 - clamp01(restarts / f.restartsMax));
  out.fluency = f.w.rate * rateScore + f.w.pause * pauseScore + f.w.restart * restartScore;
  out.included = true;
  return out;
}
/** speaking_r = w.fluency*fluency + w.sentenceFormation*sentenceFormation + w.taskCompletion*taskCompletion; null when the rubric failed. */
export function speakingResponseScore(fluency, rubric, w) {
  if (!isNum(fluency) || !rubric || !isNum(rubric.sentenceFormation) || !isNum(rubric.taskCompletion)) return null;
  return w.fluency * fluency + w.sentenceFormation * rubric.sentenceFormation + w.taskCompletion * rubric.taskCompletion;
}
/**
 * Validates one rubric answer (6.2): all five numbers are integers 0-100, otherwise the whole call is `failed` (no partial acceptance).
 * Returns { ok:true, rubric:{ taskCompletion, sentenceFormation, grammarAccuracy, vocabularyUse, communicationMoves } } or { ok:false }.
 */
export function checkRubric(data) {
  if (!data || typeof data !== 'object') return { ok: false };
  const keys = ['taskCompletion', 'sentenceFormation', 'grammarAccuracy', 'vocabularyUse', 'communicationMoves'];
  const rubric = {};
  for (const k of keys) { const v = data[k]; if (!Number.isInteger(v) || v < 0 || v > 100) return { ok: false }; rubric[k] = v; }
  return { ok: true, rubric };
}

// ---------------------------------------------------------------- 6.5 skill update (EWMA)
/** new = round(old + alpha * (obs - old)); obs null keeps old; old null takes obs. alpha already includes any n / minEvidence factor. */
export function ewmaUpdate(old, obs, alpha) {
  if (!isNum(obs)) return isNum(old) ? old : null;
  if (!isNum(old)) return Math.round(obs);
  return Math.round(old + alpha * (obs - old));
}
/** The daily alpha: dailyAlpha * min(1, n / minEvidence). */
export const dailyAlpha = (ewma, n) => (ewma?.dailyAlpha ?? 0) * Math.min(1, (Number(n) || 0) / (ewma?.minEvidence || 1));

// ---------------------------------------------------------------- M5 appends below this line (spoken rubric blocks, topic mastery, error patterns)

// ================================================================ M5 (contract 6.2 rubric and moves, 6.4 mastery, 6.5 daily update, 6.6 strength, 6.8 error patterns)
// Same rules as above: pure, every weight comes in as an argument from adaptation.rules.json (G8).
const DAY_MS = 86400000;
/** 6.6: retrievability = (1 + (19/81) * days / s) ^ -0.5, the same formula as `retrievability` in src/lib/srs.ts. */
const SRS_FACTOR = 19 / 81;
const SRS_DECAY = -0.5;
/** strength 0-100 of a stored item. card = { s, last_ms }; s <= 0 gives 0. */
export function itemStrength(card, nowMs) {
  const s = Number(card?.s);
  if (!(s > 0)) return 0;
  const days = Math.max(0, (nowMs - Number(card?.last_ms ?? card?.last ?? 0)) / DAY_MS);
  return Math.round(100 * Math.pow(1 + (SRS_FACTOR * days) / s, SRS_DECAY));
}
/** Weakest first: lowest strength, then more lapses, then earlier due. */
export const weakFirst = (a, b) => (a.strength - b.strength) || ((b.lapses || 0) - (a.lapses || 0)) || ((a.due_ms || 0) - (b.due_ms || 0));

// ---------------------------------------------------------------- 6.2 moves (roleplay communication)
const WH_START = /^(what|where|when|who|whom|whose|why|which|how)\b/i;
/** Sentence openers that count as a follow-up to the other person ("And you?", "What about you"). */
const FOLLOW_UP_START = /^(and you|and what about|what about|how about|and how about)\b/i;
/**
 * Counts the moves of one learner turn: a clarification (a phrase of rules.scoring.clarificationPhrases), a question (ends with ? or starts with a
 * wh-word) or a follow-up. A sentence counts once, in that order. Returns { questions, clarifications, followUps }.
 */
export function countMoves(text, clarificationPhrases = []) {
  const out = { questions: 0, clarifications: 0, followUps: 0 };
  const sentences = String(text ?? '').normalize('NFC').match(/[^.!?]+[.!?]*/g) || [];
  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;
    const low = s.toLowerCase();
    if ((clarificationPhrases || []).some((p) => low.includes(String(p).toLowerCase()))) out.clarifications++;
    else if (/\?\s*$/.test(s) || WH_START.test(s)) out.questions++;
    else if (FOLLOW_UP_START.test(s)) out.followUps++;
  }
  return out;
}
/** moves = 100 * min(1, (questions + clarifications + followUps) / expected), expected = max(1, round(tierTurns / 3)). null without a tier length. */
export function movesScore(counts, tierTurns) {
  if (!isNum(tierTurns) || !counts) return null;
  const expected = Math.max(1, Math.round(tierTurns / 3));
  const total = (counts.questions || 0) + (counts.clarifications || 0) + (counts.followUps || 0);
  return Math.round(100 * Math.min(1, total / expected));
}
/** communication_r = w.rubric * communicationMoves + w.moves * moves; null when either is missing (rubric failed). */
export function communicationScore(rubricMoves, moves, w) {
  if (!isNum(rubricMoves) || !isNum(moves) || !w) return null;
  return Math.round(w.rubric * rubricMoves + w.moves * moves);
}

// ---------------------------------------------------------------- one spoken block (speaking, roleplay, ext)
/**
 * spoken = [spokenMeasures result] (stored without text), rubric = { ok, rubric } | null (null = not asked), scoring = rules.scoring.
 * opts = { moves (counts), tierTurns, communication: true for roleplay }.
 * Returns { n (included responses), tooShort, invalid, state: 'none' | 'ok' | 'failed', speaking, communication, taskCompletion, vocabularyUse, grammarAccuracy }.
 * A failed rubric gives null for every rubric-based number (never a guess); fluency alone is kept by the caller for rule R7.
 */
export function blockSpoken(spoken, rubric, scoring, opts = {}) {
  const list = spoken || [];
  const included = list.filter((s) => s?.included);
  const out = { n: included.length, tooShort: list.filter((s) => s?.tooShort).length, invalid: list.filter((s) => s?.invalid).length, state: 'none', speaking: null, communication: null, taskCompletion: null, vocabularyUse: null, grammarAccuracy: null };
  if (!included.length) return out;
  if (!rubric?.ok) { out.state = 'failed'; return out; }
  const rb = rubric.rubric;
  out.state = 'ok';
  out.speaking = meanScore(included.map((s) => speakingResponseScore(s.fluency, rb, scoring.speaking.w)));
  out.taskCompletion = rb.taskCompletion; out.vocabularyUse = rb.vocabularyUse; out.grammarAccuracy = rb.grammarAccuracy;
  if (opts.communication) out.communication = communicationScore(rb.communicationMoves, movesScore(opts.moves, opts.tierTurns), scoring.communication.w);
  return out;
}
/** Average hesitation of the included responses of one block, for rule R7: { pausesPerMin, restartsPerResponse } or null with none. */
export function hesitationOf(spoken) {
  const inc = (spoken || []).filter((s) => s?.included && s.durationMs > 0);
  if (!inc.length) return null;
  const pausesPerMin = inc.reduce((a, s) => a + s.pauses / (s.durationMs / 60000), 0) / inc.length;
  const restartsPerResponse = inc.reduce((a, s) => a + (s.restarts || 0), 0) / inc.length;
  return { pausesPerMin: Math.round(pausesPerMin * 100) / 100, restartsPerResponse: Math.round(restartsPerResponse * 100) / 100 };
}

// ---------------------------------------------------------------- 6.3 / 6.5 one day
/**
 * Day observations -> { scores: {six skills, null = not measured}, n: {six skills} }.
 * items = { listening, vocabulary, grammar, pronunciation }: each [{ v, w }] of the day; spokenBlocks = [blockSpoken results];
 * clarity = clarityOf(...).pronunciation or null. Vocabulary and grammar take their spoken part from the blocks whose rubric worked.
 */
export function aggregateDay({ items = {}, spokenBlocks = [], clarity = null }, scoring) {
  const okBlocks = spokenBlocks.filter((b) => b.state === 'ok');
  const rubricMean = (k) => meanScore(okBlocks.map((b) => b[k]));
  const vItems = skillScore(items.vocabulary); const gItems = skillScore(items.grammar); const pItems = skillScore(items.pronunciation);
  const scores = {
    speaking: meanScore(okBlocks.map((b) => b.speaking)),
    listening: skillScore(items.listening),
    vocabulary: vocabularyScore(vItems, rubricMean('vocabularyUse')),
    grammar: grammarScore(gItems, rubricMean('grammarAccuracy'), scoring.grammarSpoken.weightWhenDeterministicPresent),
    pronunciation: pronunciationScore(pItems, isNum(clarity) ? clarity : null),
    communication: meanScore(okBlocks.map((b) => b.communication)),
  };
  const count = (xs) => (xs || []).filter((x) => isNum(x?.v) && x.w > 0).length;
  const n = {
    speaking: scores.speaking === null ? 0 : okBlocks.filter((b) => isNum(b.speaking)).reduce((a, b) => a + b.n, 0),
    listening: count(items.listening),
    vocabulary: count(items.vocabulary),
    grammar: count(items.grammar),
    pronunciation: count(items.pronunciation) + (isNum(clarity) ? 1 : 0),
    communication: scores.communication === null ? 0 : okBlocks.filter((b) => isNum(b.communication)).reduce((a, b) => a + b.n, 0),
  };
  for (const s of SKILLS) if (n[s] === 0) scores[s] = null;
  return { scores, n };
}
/** 6.5: one skill after a day. old, obs, n -> new value (alpha = dailyAlpha * min(1, n / minEvidence)). Not measured keeps old. */
export function skillAfterDay(old, obs, n, ewma) {
  if (!isNum(obs) || !(n >= 1)) return isNum(old) ? old : null;
  return ewmaUpdate(old, obs, dailyAlpha(ewma, n));
}

// ---------------------------------------------------------------- 6.4 topic mastery
/** mastery_day = round(sum(w_c * c) / sum(w_c)) over the non-null components; null (no update) when there is none. comps = { items, spoken, listening, recall }. */
export function masteryDay(comps, w) {
  let sw = 0; let swc = 0;
  for (const k of ['items', 'spoken', 'listening', 'recall']) {
    const c = comps?.[k]; const wk = w?.[k];
    if (!isNum(c) || !isNum(wk) || wk <= 0) continue;
    sw += wk; swc += wk * c;
  }
  return sw > 0 ? Math.round(swc / sw) : null;
}
/** mastery_new: a first lesson or a credited unit takes the day value; a revisit keeps `keepPrev` of the old one. */
export function masteryNew(old, day, { credited = false, keepPrev = 0.5 } = {}) {
  if (!isNum(day)) return isNum(old) ? old : null;
  if (!isNum(old) || credited) return day;
  return Math.round(keepPrev * old + (1 - keepPrev) * day);
}
/** high_streak: +1 while mastery is above the R4 line, else back to 0. */
export const nextHighStreak = (streak, mastery, above) => (mastery > above ? (Number(streak) || 0) + 1 : 0);
/** Accuracy of recalled warm-up items: share with grade >= 3, as 0-100; null with none. grades = [1..4] */
export function recallScore(grades) {
  const g = (grades || []).filter((x) => Number.isInteger(x) && x >= 1 && x <= 4);
  return g.length ? Math.round((100 * g.filter((x) => x >= 3).length) / g.length) : null;
}

// ---------------------------------------------------------------- 6.8 error patterns
const SAMPLE_MAX = 200;
const hasPhoneRun = (s) => /\d{6,}/.test(s.replace(/[\s-]/g, '')) || /@/.test(s);
/** Keeps errors with a known key; wrong / right cut to 200 characters and dropped when they hold a run of 6 digits or an @. allowed = rules.errorPatterns. */
export function cleanErrors(list, allowed, max = 6) {
  const out = [];
  for (const e of Array.isArray(list) ? list : []) {
    if (!e || typeof e !== 'object' || typeof e.key !== 'string' || !Object.hasOwn(allowed || {}, e.key)) continue;
    const wrong = typeof e.wrong === 'string' ? e.wrong.slice(0, SAMPLE_MAX) : '';
    const right = typeof e.right === 'string' ? e.right.slice(0, SAMPLE_MAX) : '';
    const bad = hasPhoneRun(wrong) || hasPhoneRun(right);
    out.push({ key: e.key, wrong: bad ? '' : wrong, right: bad ? '' : right });
    if (out.length >= max) break;
  }
  return out;
}
/** Sound flags (6.8): words with p < wordScoreBelow (or s = 2) that are in R6.sound_map[k] give `sound.<k>`. words = [{ w, p, s? }]. Returns [{ key, word }], one per word. */
export function soundFlags(words, r6) {
  const out = []; const seen = new Set();
  for (const x of Array.isArray(words) ? words.slice(0, 80) : []) {
    if (!x || typeof x.w !== 'string') continue;
    const w = x.w.toLowerCase().replace(/[^\p{L}']/gu, '');
    if (!w || seen.has(w)) continue;
    const weak = (isNum(x.p) && x.p < r6.wordScoreBelow) || x.s === 2;
    if (!weak) continue;
    for (const [k, list] of Object.entries(r6.sound_map || {})) if (list.includes(w)) { out.push({ key: `sound.${k}`, word: w }); seen.add(w); break; }
  }
  return out;
}
/**
 * Pure update of one pattern row: total + 1, `recent` gets nowMs (keeps 10), `samples` keeps the 3 newest { wrong, right, at } (a sample is added only
 * when it has text). row = { total, recent[], samples[] } or null for a new pattern.
 */
export function recordOccurrence(row, nowMs, sample = null) {
  const recent = [...(Array.isArray(row?.recent) ? row.recent : []), nowMs].slice(-10);
  let samples = Array.isArray(row?.samples) ? row.samples : [];
  if (sample && (sample.wrong || sample.right)) samples = [...samples, { wrong: sample.wrong, right: sample.right, at: nowMs }].slice(-3);
  return { total: (Number(row?.total) || 0) + 1, recent, samples };
}
/** How many of `recent` (epoch ms) fall inside the last `windowMs`. */
export const recentCount = (recent, nowMs, windowMs) => (Array.isArray(recent) ? recent.filter((t) => isNum(t) && nowMs - t <= windowMs && nowMs - t >= -60000).length : 0);

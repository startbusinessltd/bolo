// FEAT-022 Part 1: honest pronunciation feedback from what the speech service HEARD (docs/features/FEAT-022-phase3-advanced.md).
//
// Before: the score and the coloured words came from a language model that only read the transcript. Now:
//   wordsFromStt(verbose)      the provider's verbose answer -> [{ w, start, end, p }]; p = how sure it was about the word
//                              (0..1), or null when the provider said nothing about it (then nothing is claimed).
//   scoreTarget(target, words) the sentence the learner was asked to say vs what was heard -> { score, measured, words }:
//                              each target word s = 0 good, 1 unclear (heard, but not surely), 2 wrong or missing.
//                              A word whose TEXT matched but whose p is low is still "unclear": the mumbled-word case,
//                              because speech-to-text tends to write the right word for a mumbled one.
//   clarityOf(turns)           a talk's measured words -> { pronunciation, heat } for /api/analyze, or null (not measured).
//
// Honest limits (also in the doc): this is "how clearly the speech service heard you", not a per-sound accent score. Whisper
// on Groq gives a sureness per SEGMENT (avg_logprob), not per word; then every word of a segment shares it, adjusted by how
// long the word took. Providers that give a per-word `probability` (faster-whisper, whisper.cpp) are used as they are.
// The target sentence is NEVER sent to the provider as a prompt: that would push it to write the target and hide mistakes.
// Pure functions, no I/O: qa/v8-pron.mjs tests them directly.

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const round2 = (v) => Math.round(v * 100) / 100;

/** Lower case, letters / marks / digits only (every script), apostrophes kept inside words. */
export function normWord(w) {
  return String(w || '').toLowerCase().normalize('NFC').replace(/[’`]/g, "'").replace(/[^\p{L}\p{M}\p{N}']+/gu, '').replace(/^'+|'+$/g, '');
}
export const splitWords = (t) => String(t || '').split(/\s+/).map(normWord).filter(Boolean);

/** Edit distance by code point. */
function dist(a, b) {
  const x = Array.from(a), y = Array.from(b);
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length];
}
/** 0..1, 1 = the same word. */
export const wordSim = (a, b) => { const n = Math.max(Array.from(a).length, Array.from(b).length); return n ? 1 - dist(a, b) / n : 1; };

/** Sureness of a whole segment: exp(avg_logprob), lowered by the chance that it was not speech at all. null when not given. */
function segmentP(seg) {
  if (!seg || !isNum(seg.avg_logprob)) return null;
  const nsp = isNum(seg.no_speech_prob) ? clamp01(seg.no_speech_prob) : 0;
  return clamp01(Math.exp(Math.min(0, seg.avg_logprob)) * (1 - nsp * 0.6));
}

/**
 * The provider's verbose answer as a list of words with a sureness. Accepts the OpenAI / Groq verbose_json shape
 * ({ text, words: [{ word, start, end, probability? }], segments: [{ start, end, text, avg_logprob, no_speech_prob }] })
 * and returns at most 200 words. Never throws.
 */
export function wordsFromStt(j) {
  if (!j || typeof j !== 'object') return [];
  const segs = Array.isArray(j.segments) ? j.segments.filter((s) => s && typeof s === 'object') : [];
  const segAt = (t) => segs.find((s) => isNum(s.start) && isNum(s.end) && t >= s.start - 0.05 && t <= s.end + 0.05) || null;
  const out = [];
  if (Array.isArray(j.words) && j.words.length) {
    for (const x of j.words.slice(0, 200)) {
      if (!x || typeof x !== 'object') continue;
      const w = normWord(x.word ?? x.text);
      if (!w) continue;
      const start = isNum(x.start) ? x.start : null, end = isNum(x.end) ? x.end : null;
      let p = isNum(x.probability) ? clamp01(x.probability) : isNum(x.confidence) ? clamp01(x.confidence) : null;
      if (p === null) {
        p = segmentP(start !== null && end !== null ? segAt((start + end) / 2) : segs.length === 1 ? segs[0] : null);
        // the same sureness for a whole segment: a word squeezed into almost no time, or dragged out, is less sure
        if (p !== null && start !== null && end !== null) {
          const dur = end - start; const letters = Array.from(w).length;
          if (dur < 0.06) p *= 0.7;
          else if (dur > 0.25 + letters * 0.18) p *= 0.85;
        }
      }
      out.push({ w, start, end, p: p === null ? null : round2(p) });
    }
    return out;
  }
  // no word list: the segment's words, each with the segment's sureness, no timings
  for (const s of segs) {
    const p = segmentP(s);
    for (const w of splitWords(s.text)) { if (out.length >= 200) break; out.push({ w, start: null, end: null, p: p === null ? null : round2(p) }); }
  }
  if (!out.length) for (const w of splitWords(j.text).slice(0, 200)) out.push({ w, start: null, end: null, p: null });
  return out;
}

/** Below this sureness a word that matched the text is still called unclear (s = 1). */
export const UNCLEAR_P = 0.6;
/** Below this text similarity a heard word does not count as the target word (s = 2). */
const SAME_WORD = 0.6;

/**
 * Align the heard words to the target words (fewest edits, a near spelling counts as a cheap substitution) and grade
 * every target word. score = 0..100 over the target words (missing = 0), `measured` = the provider said how sure it
 * was about at least one matched word. `extra` = heard words that are not in the target.
 */
export function scoreTarget(target, heard) {
  const T = splitWords(target).slice(0, 40);
  const H = (Array.isArray(heard) ? heard : []).filter((h) => h && typeof h.w === 'string' && h.w).slice(0, 80);
  if (!T.length) return { score: 0, measured: false, words: [], extra: 0 };
  const n = T.length, m = H.length;
  const sub = (i, j) => { const s = wordSim(T[i], H[j].w); return s >= SAME_WORD ? 1 - s : 1.4; };
  const D = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j * 0.8 : j === 0 ? i : 0)));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 0.8, D[i - 1][j - 1] + sub(i - 1, j - 1));
  const match = new Array(n).fill(-1);
  for (let i = n, j = m; i > 0 || j > 0;) {
    if (i > 0 && j > 0 && Math.abs(D[i][j] - (D[i - 1][j - 1] + sub(i - 1, j - 1))) < 1e-9) { match[i - 1] = j - 1; i--; j--; }
    else if (i > 0 && Math.abs(D[i][j] - (D[i - 1][j] + 1)) < 1e-9) i--;
    else j--;
  }
  let measured = false; let sum = 0;
  const words = T.map((w, i) => {
    const h = match[i] >= 0 ? H[match[i]] : null;
    if (!h) return { w, s: 2, p: null, heard: '' };
    const sim = wordSim(w, h.w);
    if (sim < SAME_WORD) return { w, s: 2, p: h.p, heard: h.w };
    if (h.p !== null && h.p !== undefined) measured = true;
    const sure = h.p === null || h.p === undefined ? 1 : h.p;
    const s = sim < 1 ? 1 : sure < UNCLEAR_P ? 1 : 0;
    sum += sim * (0.4 + 0.6 * Math.min(1, sure / 0.85));
    return { w, s, p: h.p ?? null, heard: h.w };
  });
  const used = new Set(match.filter((x) => x >= 0));
  return { score: Math.round((sum / n) * 100), measured, words, extra: m - used.size };
}

/**
 * A talk's measured words -> { pronunciation 0..100, heat: up to 14 words of ONE learner sentence (the one with the most
 * unclear words) with s 0/1/2 } or null when fewer than 8 words carry a sureness (too little to say anything honest).
 * `turns` = [[{ w, p }], ...] one list per learner turn (what the app kept from /api/stt), cut to sane sizes here.
 */
export function clarityOf(turns) {
  const list = (Array.isArray(turns) ? turns : []).slice(-60).map((t) => (Array.isArray(t) ? t : []).slice(0, 80)
    .filter((x) => x && typeof x === 'object' && typeof x.w === 'string' && isNum(x.p)).map((x) => ({ w: normWord(x.w).slice(0, 40), p: clamp01(x.p) })).filter((x) => x.w));
  const all = list.flat();
  if (all.length < 8) return null;
  // a sureness of 0.9 or more is a clear word (100); 0.3 or less is not understood (0)
  const pts = all.map((x) => clamp01((x.p - 0.3) / 0.6) * 100);
  const pronunciation = Math.round(pts.reduce((a, b) => a + b, 0) / pts.length);
  const grade = (p) => (p >= 0.75 ? 0 : p >= UNCLEAR_P - 0.1 ? 1 : 2);
  let best = null;
  for (const t of list) {
    if (t.length < 3) continue;
    const bad = t.filter((x) => grade(x.p) > 0).length;
    if (!best || bad > best.bad || (bad === best.bad && t.length > best.t.length)) best = { t, bad };
  }
  const heat = (best ? best.t : all).slice(0, 14).map((x) => ({ w: x.w, s: grade(x.p) }));
  return { pronunciation, heat, measuredWords: all.length };
}

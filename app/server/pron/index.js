// FEAT-022 Part 1, step 2: an OPTIONAL pronunciation-assessment provider that scores every sound (phoneme), tuned for the
// sounds Indian learners of English mix up (v/w, z/j, th/t-d, sh/s). OFF by default; nothing here runs and nothing is
// sent anywhere unless the owner sets PRON_PROVIDER. Options and prices for the owner: docs/features/FEAT-022-pron-providers.md.
//
//   PRON_PROVIDER      off (default) | azure | speechace
//   azure:             AZURE_SPEECH_KEY, AZURE_SPEECH_REGION (e.g. centralindia). Audio must be WAV/PCM or OGG/Opus:
//                      the app records WebM/Opus, so the server needs ffmpeg to convert (PRON_FFMPEG=path, default "ffmpeg").
//   speechace:         SPEECHACE_KEY, SPEECHACE_DIALECT (default en-in; check it exists for your plan), PRON_TIMEOUT_MS.
//   Only English targets are sent (lang en); other languages keep the step-1 score.
//
// Keys are read from the environment on each call and never logged or returned. A provider failure is quiet: the
// learner still gets the step-1 score (server/pron.js). Mapping functions are pure so qa/v8-pron.mjs checks them with
// recorded sample answers, without any account.
import { spawn } from 'node:child_process';
import { normWord } from '../pron.js';

const env = (n) => String(process.env[n] ?? '').trim();
export const pronProvider = () => { const v = env('PRON_PROVIDER').toLowerCase(); return ['azure', 'speechace'].includes(v) ? v : 'off'; };
const timeoutMs = () => { const v = Number(env('PRON_TIMEOUT_MS')); return Number.isFinite(v) && v >= 1000 && v <= 30000 ? v : 8000; };
const clampScore = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(100, Math.max(0, v))) : null);
const grade = (score) => (score === null ? 0 : score >= 75 ? 0 : score >= 50 ? 1 : 2);

/**
 * The sounds Indian English speakers commonly swap, keyed by the expected phoneme (IPA or the providers' ARPAbet-like
 * names). `tip` is short and spoken-friendly; the app shows it next to a red sound.
 */
export const INDIAN_ENGLISH_HINTS = {
  v: { pair: 'v/w', tip: 'For "v", touch your top teeth to your lower lip and buzz. For "w", round your lips, no teeth.' },
  w: { pair: 'v/w', tip: 'For "w", round your lips like "oo", teeth do not touch the lip.' },
  z: { pair: 'z/j', tip: 'For "z", keep the tongue behind the teeth and buzz like a bee, not "j".' },
  'ʒ': { pair: 'zh/j', tip: 'For the sound in "measure", buzz softly; it is not "j".' },
  zh: { pair: 'zh/j', tip: 'For the sound in "measure", buzz softly; it is not "j".' },
  'θ': { pair: 'th/t', tip: 'For "th" in "think", put the tongue tip lightly between the teeth and blow.' },
  th: { pair: 'th/t', tip: 'For "th" in "think", put the tongue tip lightly between the teeth and blow.' },
  'ð': { pair: 'th/d', tip: 'For "th" in "this", tongue between the teeth and buzz.' },
  dh: { pair: 'th/d', tip: 'For "th" in "this", tongue between the teeth and buzz.' },
  'ʃ': { pair: 'sh/s', tip: 'For "sh", round the lips a little and push air over the tongue.' },
  sh: { pair: 'sh/s', tip: 'For "sh", round the lips a little and push air over the tongue.' },
  'æ': { pair: 'a/e', tip: 'For "a" in "cat", open the mouth wide, wider than "e".' },
  ae: { pair: 'a/e', tip: 'For "a" in "cat", open the mouth wide, wider than "e".' },
};
export const hintFor = (ph) => INDIAN_ENGLISH_HINTS[String(ph || '').toLowerCase()] || null;

const sound = (ph, score) => { const s = clampScore(score); const h = s !== null && s < 75 ? hintFor(ph) : null; return { ph: String(ph).slice(0, 8), score: s, ...(h ? { hint: h.tip, pair: h.pair } : {}) }; };

/** Azure Speech pronunciation assessment (detailed format) -> { score, sounds: true, words: [{ w, score, s, sounds }] } or null. */
export function mapAzure(j) {
  const best = j && Array.isArray(j.NBest) ? j.NBest[0] : null;
  if (!best || !Array.isArray(best.Words)) return null;
  const pa = best.PronunciationAssessment || best;
  const words = best.Words.slice(0, 60).map((x) => {
    const sc = clampScore(x.PronunciationAssessment?.AccuracyScore ?? x.AccuracyScore);
    const err = x.PronunciationAssessment?.ErrorType ?? x.ErrorType;
    const sounds = (Array.isArray(x.Phonemes) ? x.Phonemes : []).slice(0, 20).map((p) => sound(p.Phoneme, p.PronunciationAssessment?.AccuracyScore ?? p.AccuracyScore));
    return { w: normWord(x.Word), score: sc, s: err === 'Omission' || err === 'Mispronunciation' ? 2 : grade(sc), sounds };
  });
  const score = clampScore(pa.PronScore ?? pa.AccuracyScore);
  return score === null ? null : { score, sounds: true, provider: 'azure', words };
}

/** Speechace text scoring (v9 JSON) -> the same shape, or null. */
export function mapSpeechace(j) {
  const ts = j && j.text_score;
  if (!ts || !Array.isArray(ts.word_score_list)) return null;
  const words = ts.word_score_list.slice(0, 60).map((x) => {
    const sc = clampScore(x.quality_score);
    const sounds = (Array.isArray(x.phone_score_list) ? x.phone_score_list : []).slice(0, 20).map((p) => sound(p.phone, p.quality_score));
    return { w: normWord(x.word), score: sc, s: grade(sc), sounds };
  });
  const score = clampScore(ts.speechace_score?.pronunciation ?? ts.quality_score);
  return score === null ? null : { score, sounds: true, provider: 'speechace', words };
}

/** Put the provider's per-sound detail on the step-1 words (same word at the same place); step-1 grading stays when it is missing. */
export function mergeSounds(base, extra) {
  if (!Array.isArray(base)) return [];
  if (!Array.isArray(extra) || !extra.length) return base;
  return base.map((b, i) => {
    const e = extra[i] && extra[i].w === b.w ? extra[i] : extra.find((x) => x.w === b.w);
    if (!e) return b;
    return { ...b, s: Math.max(b.s === 2 ? 2 : 0, e.s), score: e.score, sounds: e.sounds };
  });
}

/** WebM/Opus -> 16 kHz mono WAV through ffmpeg (Azure does not take WebM). Resolves null when ffmpeg is missing or fails. */
function toWav(buf) {
  return new Promise((resolve) => {
    let p;
    try { p = spawn(env('PRON_FFMPEG') || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', '16000', '-f', 'wav', 'pipe:1'], { stdio: ['pipe', 'pipe', 'ignore'] }); } catch { return resolve(null); }
    const out = []; const t = setTimeout(() => { try { p.kill(); } catch { /* gone */ } resolve(null); }, timeoutMs());
    p.on('error', () => { clearTimeout(t); resolve(null); });
    p.stdout.on('data', (d) => out.push(d));
    p.on('close', (code) => { clearTimeout(t); resolve(code === 0 && out.length ? Buffer.concat(out) : null); });
    p.stdin.on('error', () => { /* ffmpeg ended early */ });
    p.stdin.end(buf);
  });
}

async function callAzure({ audioBuffer, target }) {
  const key = env('AZURE_SPEECH_KEY'), region = env('AZURE_SPEECH_REGION');
  if (!key || !/^[a-z0-9]+$/.test(region)) return null;
  const wav = await toWav(audioBuffer); if (!wav) return null;
  const cfg = Buffer.from(JSON.stringify({ ReferenceText: target, GradingSystem: 'HundredMark', Granularity: 'Phoneme', Dimension: 'Comprehensive', EnableMiscue: true })).toString('base64');
  const r = await fetch(`https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-IN&format=detailed`, {
    method: 'POST', headers: { 'Ocp-Apim-Subscription-Key': key, 'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000', 'Pronunciation-Assessment': cfg, Accept: 'application/json' },
    body: wav, signal: AbortSignal.timeout(timeoutMs()),
  });
  return r.ok ? mapAzure(await r.json()) : null;
}

async function callSpeechace({ audioBuffer, mime, target }) {
  const key = env('SPEECHACE_KEY'); if (!key) return null;
  const fd = new FormData();
  fd.append('text', target); fd.append('user_audio_file', new Blob([audioBuffer], { type: mime || 'audio/webm' }), 'speech.webm');
  fd.append('include_fluency', '0');
  const q = new URLSearchParams({ key, dialect: env('SPEECHACE_DIALECT') || 'en-in' });
  const r = await fetch(`https://api.speechace.co/api/scoring/text/v9/json?${q}`, { method: 'POST', body: fd, signal: AbortSignal.timeout(timeoutMs()) });
  return r.ok ? mapSpeechace(await r.json()) : null;
}

/** The per-sound assessment for one recording, or null (switch off, not English, no key, provider failed). Never throws. */
export async function assessSounds({ audioBuffer, mime, target, lang }) {
  const p = pronProvider();
  if (p === 'off' || (lang && lang !== 'en') || !target || !audioBuffer?.length) return null;
  try {
    return p === 'azure' ? await callAzure({ audioBuffer, target }) : await callSpeechace({ audioBuffer, mime, target });
  } catch (e) {
    console.error('pron provider failed:', e?.name || 'error');     // never the key, never the text
    return null;
  }
}

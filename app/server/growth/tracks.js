// FEAT-031: goal tracks, server part: the estimated band of an IELTS-style speaking mock. docs/features/FEAT-031-goal-tracks.md
//
//   POST /api/track/band  (switch TRACKS=1)  signed in, age ok, AI allowance 'other'
//     { transcript: [{role, content}], lang? } -> { band, low, high, criteria: { fluency, lexical, grammar, pronunciation }, tips: string[3] }
//     400 TOO_SHORT  (fewer than 60 words from the learner: no band is guessed)
//     200 { degraded: true }  the AI could not mark it (never an invented band)
// Nothing is stored. The overall band is worked out here, not by the AI: the mean of the four criteria, rounded the IELTS
// way (x.25 -> x.5, x.75 -> x+1).
import { learnerLangs } from '../applang.js';
import { limit, requireAuth } from '../auth.js';
import { capTranscript } from '../tokens.js';
import { ageOk, needSwitch } from './common.js';

const MIN_WORDS = 60;
const CRITERIA = ['fluency', 'lexical', 'grammar', 'pronunciation'];

/** Overall band from the four criteria (IELTS rounding to the nearest half band). */
export function overallBand(c) {
  const vals = CRITERIA.map((k) => c[k]);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const f = Math.floor(mean); const frac = mean - f;
  return frac < 0.25 ? f : frac < 0.75 ? f + 0.5 : f + 1;
}
/** One criterion as the AI gave it: a number 1-9, rounded to a half band; else null. */
export function cleanCriterion(v) {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 1 || n > 9) return null;
  return Math.round(n * 2) / 2;
}
const learnerWords = (t) => t.filter((x) => x.role === 'user').reduce((a, x) => a + x.content.trim().split(/\s+/).filter(Boolean).length, 0);
const turnsOf = capTranscript;                       // server/tokens.js: at most 40 turns of 500 characters (first 4 + newest)

// TEST HOOK, never in production: BOLO_TEST_LLM=stub. "[[band:f,l,g,p]]" in a learner turn sets the criteria; "[[bandfail]]" = AI failure.
const stubOn = () => process.env.BOLO_TEST_LLM === 'stub' && process.env.NODE_ENV !== 'production';
function stubAnswer(transcript, ui) {
  const all = transcript.map((t) => t.content).join(' ');
  if (all.includes('[[bandfail]]')) throw new Error('stub failure');
  const m = all.match(/\[\[band:([\d.]+),([\d.]+),([\d.]+),([\d.]+)\]\]/);
  const [f, l, g, p] = m ? m.slice(1).map(Number) : [6, 6, 5.5, 6];
  return JSON.stringify({ fluency: f, lexical: l, grammar: g, pronunciation: p, tips: ui === 'hi' ? ['हर जवाब में एक उदाहरण दीजिए।', '"however" और "because" जैसे जोड़ने वाले शब्द इस्तेमाल कीजिए।', 'वाक्य के आख़िर में थोड़ा धीरे बोलिए।'] : ['Give one example for each answer.', 'Use linking words like "however" and "because".', 'Slow down a little at the end of sentences.'] });
}

export function mountTracks(app, { llm, parseJson, daily }) {
  const on = needSwitch('TRACKS');
  app.post('/api/track/band', on, requireAuth(true), ageOk, limit('trackband', 20, 3600000), daily('other'), async (req, res) => {
    const transcript = turnsOf(req.body?.transcript);
    if (learnerWords(transcript) < MIN_WORDS) return res.status(400).json({ error: 'TOO_SHORT', minWords: MIN_WORDS });
    const { ui } = await learnerLangs(req.user.mobile, req.body);       // the tips are shown on an app screen
    try {
      const raw = stubOn() ? stubAnswer(transcript, ui) : await llm([
        { role: 'system', content: 'You are an experienced IELTS Speaking examiner. Mark this practice speaking test (transcribed speech, so judge pronunciation only from clear signs in the text and be cautious). Use the public IELTS Speaking band descriptors. Be honest, not generous. Return ONLY JSON: {"fluency": 1-9 (Fluency and Coherence), "lexical": 1-9 (Lexical Resource), "grammar": 1-9 (Grammatical Range and Accuracy), "pronunciation": 1-9, "tips": [three short, concrete tips in simple ' + (ui === 'hi' ? 'Hindi (Devanagari script)' : 'English') + ']}. Half bands allowed.' },
        { role: 'user', content: transcript.map((t) => `${t.role === 'assistant' ? 'Examiner' : 'Candidate'}: ${t.content}`).join('\n') },
      ], { temperature: 0.2, task: 'assess' });
      const j = parseJson(raw);
      const criteria = {};
      for (const k of CRITERIA) { const v = cleanCriterion(j?.[k]); if (v === null) throw new Error('bad criterion'); criteria[k] = v; }
      const band = overallBand(criteria);
      const tips = (Array.isArray(j.tips) ? j.tips : []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 160)).slice(0, 3);
      res.json({ band, low: Math.max(1, band - 0.5), high: Math.min(9, band + 0.5), criteria, tips });
    } catch { res.json({ degraded: true }); }
  });
}

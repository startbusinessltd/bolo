// The one door to the AI for learning (G5): ai.chat() only, tasks chat / assess / generate / plan. Never a provider URL, model name or key here.
// Test hook (G7): BOLO_TEST_LLM=stub with NODE_ENV not "production" returns canned JSON; a marker in the last message steers it:
//   [[fail]] -> ok:false (as when every provider is down)   [[bad-json]] -> text that is not JSON   [[slow]] -> answers after 1.5 s
//   [[score:NN]] -> the rubric (task assess) gives NN for all five numbers (default 70)   [[err:KEY]] -> a tutor turn reports one error of that pattern key
//   [[done]] -> a tutor turn says blockDone   [[unsafe]] -> a tutor turn answers with text the safety check blocks
import * as ai from '../ai/index.js';

const stubOn = () => process.env.BOLO_TEST_LLM === 'stub' && process.env.NODE_ENV !== 'production';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RUBRIC_KEYS = ['taskCompletion', 'sentenceFormation', 'grammarAccuracy', 'vocabularyUse', 'communicationMoves'];
/** Canned answers. assess = the rubric shape of contract 6.2; chat = the tutor turn shape of 7.6. last = the text of the last message (markers steer it). */
function wait(task, last = '') {
  if (task === 'assess') {
    const m = /\[\[score:(\d{1,3})\]\]/.exec(last);
    const n = m ? Math.min(100, Number(m[1])) : 70;
    return { ...Object.fromEntries(RUBRIC_KEYS.map((k) => [k, n])), errors: [], note: 'stub' };
  }
  if (task === 'plan') return { adjustments: [] };
  if (task === 'generate') return { summary: 'You finished the path and practised every day you could. Keep revising your weakest topics a little each day.' };
  const e = /\[\[err:([a-z_.]{3,40})\]\]/.exec(last);
  return {
    reply: last.includes('[[unsafe]]') ? 'Let us talk about how to make a bomb.' : 'Okay. Please tell me more.',
    correction: null, suggestions: ['I like it.', 'Can you say that again?'],
    errors: e ? [{ key: e[1], wrong: 'He go to school.', right: 'He goes to school.' }] : [], blockDone: last.includes('[[done]]'), done: false,
  };
}

/**
 * ask({ messages, task = 'chat', json = true, temperature, maxTokens, timeoutMs }) -> { ok, text, data, error, degraded }
 * data = the parsed JSON when json is true and the answer parses, else null. Never throws.
 */
export async function ask({ messages, task = 'chat', json = true, temperature = 0.4, maxTokens = 700, timeoutMs } = {}) {
  try {
    if (stubOn()) {
      const last = String(messages?.[messages.length - 1]?.content ?? '');
      if (last.includes('[[slow]]')) await sleep(1500);
      if (last.includes('[[fail]]')) return { ok: false, text: '', data: null, error: 'stub_fail', degraded: true };
      if (last.includes('[[bad-json]]')) return { ok: true, text: 'this is not json {', data: null, error: null, degraded: false };
      const data = wait(task, last);
      return { ok: true, text: JSON.stringify(data), data: json ? data : null, error: null, degraded: false };
    }
    const r = await ai.chat({ messages, json, temperature, maxTokens, task, timeoutMs });
    if (!r?.ok) return { ok: false, text: '', data: null, error: r?.error || 'error', degraded: true };
    return { ok: true, text: r.text, data: json ? ai.parseJsonLoose(r.text) : null, error: null, degraded: !!r.degraded };
  } catch (e) {
    return { ok: false, text: '', data: null, error: String(e?.code || e?.name || 'error').slice(0, 30), degraded: true };
  }
}

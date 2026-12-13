// The tutor turn (contract 7.6, G6): builds the prompt, asks the AI through server/learning/llm.js only, reads the answer defensively and, when the
// AI is down, unreadable or blocked by the safety check, answers with an authored practice prompt marked as such. NEVER a made-up tutor reply.
import { unsafeAnswer } from '../../moderate.js';
import { capHistory } from '../../tokens.js';
import { cleanErrors } from '../scoring.js';
import { tutorMessages } from '../prompts.js';

const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const REPLY_MAX = 1200;

/** The phone sends its last 8 turns as [{ role, text }]; this keeps the newest `HISTORY_TURNS` of them, each cut (server/tokens.js capHistory). */
export function cleanHistory(history) {
  const src = Array.isArray(history) ? history.slice(-8) : [];
  return capHistory(src.filter((h) => h && typeof h.text === 'string').map((h) => ({ role: h.role === 'assistant' ? 'assistant' : 'user', content: h.text }))).map((h) => ({ role: h.role, text: h.content }));
}

/** Reads one tutor answer. Returns { reply, correction, suggestions, errors, blockDone } or null when it cannot be used. */
export function readTutorAnswer(data, errorPatterns) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const reply = str(data.reply, REPLY_MAX);
  if (!reply) return null;
  let correction = null;
  if (data.correction && typeof data.correction === 'object') {
    const wrong = str(data.correction.wrong, 200); const right = str(data.correction.right, 200);
    if (wrong && right) correction = { wrong, right, tip: str(data.correction.tip ?? data.correction.note, 240) };
  }
  const suggestions = (Array.isArray(data.suggestions) ? data.suggestions : []).filter((x) => typeof x === 'string').map((x) => str(x, 160)).filter(Boolean).slice(0, 3);
  return { reply, correction, suggestions, errors: cleanErrors(data.errors, errorPatterns, 3), blockDone: data.blockDone === true };
}

/** The authored fallback (7.6): a practice prompt from the library, not a tutor reply. `n` rotates the prompt when several turns in a row fail. */
export function authoredFallback(target, n = 0) {
  const list = target?.fallbackAll?.length ? target.fallbackAll : [{ id: target?.fallbackId || null, text: target?.fallbackText || '', frames: target?.fallbackFrames || [] }];
  const pick = list[Math.abs(n) % list.length];
  return { kind: 'authored_prompt', promptId: pick.id || null, text: pick.text || '', frames: pick.frames || [] };
}

/**
 * One turn. input = { llm, rules (the whole merged rules file), target (tutorTargets output), profile { target_lang, explain_lang, ai_level, self_level, goal },
 * block { key, tier, flags }, turnNo, maxTurns, text, history, force: [{ key, label, samples }], degradedCount }.
 * Returns { ok: true, answer } | { ok: false, reason: 'ai_failed' | 'unreadable' | 'unsafe', billable: bool, fallback }.
 * `billable` is true when the provider produced output (the usage is then given back to the learner but stays in the budget).
 */
export async function runTutorTurn(input) {
  const { llm, rules, target, profile, block } = input;
  const fb = () => authoredFallback(target, input.degradedCount || 0);
  if (!target) return { ok: false, reason: 'unreadable', billable: false, fallback: fb() };
  const messages = tutorMessages({
    target: profile.target_lang || 'en', explain: profile.explain_lang || 'hi', level: profile.ai_level || profile.self_level || 'A1', goal: profile.goal,
    tier: block.tier, block: block.key, unitTitle: input.unitTitle, targets: target.targets, prompt: target.prompt, roleplay: target.roleplay, force: input.force,
    flags: block.flags || {}, turnNo: input.turnNo, maxTurns: input.maxTurns, errorKeys: Object.keys(rules.errorPatterns || {}), history: input.history, text: input.text,
  });
  const r = await llm.ask({ messages, task: 'chat', json: true, temperature: 0.5, maxTokens: 500 });
  if (!r.ok) return { ok: false, reason: 'ai_failed', billable: false, fallback: fb() };
  if (unsafeAnswer(r.data) || unsafeAnswer(r.text)) return { ok: false, reason: 'unsafe', billable: true, fallback: fb() };
  const answer = readTutorAnswer(r.data, input.errorPatterns || rules.errorPatterns);
  if (!answer) return { ok: false, reason: 'unreadable', billable: true, fallback: fb() };
  return { ok: true, answer };
}

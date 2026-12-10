// Speech-to-text hints (Whisper-style prompt) and the "the model heard its own prompt" filter, used by POST /api/stt.
// The hint is short and neutral (no person name, no city): a learner who says their own name or town must not be mistaken for an echo.
// 'auto' (and 'en', sent by older apps) never reaches the provider as a language: only this hint does (server/ai/index.js).
const MIXED = 'A casual chat mixing Hindi and English (Hinglish): haan, matlab, theek hai.';
const STT_HINTS = { hi: 'नमस्ते, आज हम आराम से हिंदी में बातचीत करेंगे।', en: MIXED, auto: MIXED };
export const sttHint = (lang) => (Object.hasOwn(STT_HINTS, lang || 'auto') ? STT_HINTS[lang || 'auto'] : '');

const norm = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
/**
 * On silence or noise a Whisper model can "hear" its own prompt: such a transcript is dropped. Only a clear copy counts: the whole prompt,
 * a whole sentence of it (4+ words), or 6+ words in a row from it. Short everyday phrases that happen to be in the prompt are real speech.
 */
export function echoOfPrompt(said, prompt) {
  const a = norm(said); const p = norm(prompt);
  if (!a || !p) return false;
  const n = a.split(' ').length;
  if (n >= 3 && a === p) return true;
  if (n >= 4 && String(prompt).split(/[.!?।]+/).some((s) => norm(s) === a)) return true;
  return n >= 6 && ` ${p} `.includes(` ${a} `);
}

// POST /api/exchange/hints (contract 8.6): a hint for the person's own screen during an exchange call. Library first (static authored text); AI only when
// the call has live captions with consent from both sides and the person asks for it; one AI hint call counts 1 `lesson` use and is refunded when it fails.
// A hint goes to the partner only through the sharehint frame, and only after BOTH sides agreed (community.js). Hints are never recorded as text.
import { liveCall } from '../../community.js';
import { captionsOn, testMode } from '../config.js';
import { learnerLangs } from '../../applang.js';
import { langName } from '../prompts.js';
import { bad } from './core.js';
import { LEVELS } from './matching.js';
import { libraryHints, topicCodes } from './library.js';
import * as repo from './repo.js';

const KINDS = ['phrase', 'question', 'vocab'];
const SEGMENTS = ['warmup', 'first', 'second', 'wrapup'];
const oneLine = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

export function mount(router, d) {
  const { auth, adultsOnly, limit, llm, daily, refundUse } = d;
  const charge = (req, res, kind) => new Promise((ok) => { res.once('finish', () => ok(false)); daily(kind)(req, res, () => ok(true)); });

  router.post('/exchange/hints', auth, adultsOnly, limit('xhints', 30), async (req, res) => {
    const mobile = req.user.mobile;
    const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    if (typeof b.callId !== 'string' || !b.callId || b.callId.length > 40) return bad(res);
    if (b.level !== undefined && b.level !== '' && !LEVELS.includes(b.level)) return bad(res);
    if (b.topicCode !== undefined && b.topicCode !== null && (typeof b.topicCode !== 'string' || !topicCodes().includes(b.topicCode))) return bad(res);
    if (b.lastSegment !== undefined && !SEGMENTS.includes(b.lastSegment)) return bad(res);
    if (b.ai !== undefined && typeof b.ai !== 'boolean') return bad(res);
    const live = liveCall(b.callId, mobile);
    if (!live || !live.x) return bad(res, 'NOT_IN_CALL', 409);                       // only inside a running exchange call of this person
    const prof = await repo.getProfile(mobile);
    if (prof?.hintsPref === 'off') return bad(res, 'NO_CONSENT', 403);               // the person switched hints off in the profile
    const level = b.level || prof?.selfLevel || '';
    const topicCode = b.topicCode || live.x.topicCode || null;
    const segment = b.lastSegment || 'first';
    if (prof?.hintsPref === 'end') return res.json({ hints: [], source: 'library', deferred: true });      // "end": hints only after the call
    const l = await learnerLangs(mobile, b);
    const explain = l.explain || prof?.nativeLang || l.ui;
    let hints = libraryHints({ topicCode, level, segment, meanings: l.ui === 'hi' || explain === 'hi' });   // the meanings in the library are Hindi
    let source = 'library';
    if (b.ai === true) {
      if (!captionsOn() || !live.cap.a || !live.cap.b) return bad(res, 'NO_CONSENT', 403);   // AI hints need live captions that both sides agreed to
      if (!(await charge(req, res, 'lesson'))) return undefined;
      let ai = null;
      if (testMode() && process.env.BOLO_TEST_LLM === 'stub') ai = [{ text: 'Try: "Could you say that more slowly, please?"', kind: 'phrase' }];
      else {
        const r = await llm.ask({ task: 'generate', json: true, temperature: 0.5, maxTokens: 300, messages: [
          { role: 'system', content: `You give a language learner up to 3 short hints for a friendly practice talk about the topic "${topicCode || 'free talk'}" at level ${level || 'unknown'}. Reply with JSON only: {"hints":[{"text":"","kind":"phrase|question|vocab"}]}. Write each phrase or question in ${langName(prof?.targetLang || 'en')}, the language being practised. If you explain a word or add a meaning, write that part in ${langName(explain)}. Keep each hint under 120 characters. Never ask for personal data.` },
          { role: 'user', content: `The current part of the session is "${segment}".` }] });
        if (r.ok && Array.isArray(r.data?.hints)) ai = r.data.hints.slice(0, 3).map((h) => ({ text: oneLine(h?.text, 160), kind: KINDS.includes(h?.kind) ? h.kind : 'phrase' })).filter((h) => h.text);
        if (!ai?.length) { await refundUse(req); ai = null; }                       // the AI failed: the use is given back and the library hints stay
      }
      if (ai?.length) { hints = ai; source = 'ai'; }
    }
    await repo.addHintsShown(b.callId, mobile, hints.length).catch(() => {});
    res.json({ hints, source });
  });
}

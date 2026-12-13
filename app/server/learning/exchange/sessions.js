// What the post-call exchange report says (contract 8.6). Numbers only: length, talk share, turns, words saved, captions flag, rating, plus the person's OWN
// corrections from the private call report. The partner's talk time is shown only as a share of the total.
import * as repo from './repo.js';

/** The report of one session for one participant, or null when this person has no such session (the route answers 404 for both cases). */
export async function reportFor(callId, mobile) {
  const s = await repo.getSession(callId);
  if (!s || (s.a !== mobile && s.b !== mobile)) return null;
  const stats = await repo.statsOfCall(callId);
  const mine = stats.find((r) => r.mobile === mobile) || {};
  const total = stats.reduce((n, r) => n + r.talk_ms, 0);
  const own = await repo.getCallReport(callId, mobile);
  const corrections = own?.status === 'ready' && Array.isArray(own.data?.fixes) ? own.data.fixes.map((f) => ({ wrong: f.wrong, right: f.right })).concat(Array.isArray(own.data.corrections) ? own.data.corrections : []).slice(0, 10) : [];
  return {
    callId, topic: s.topicCode, seconds: s.seconds,
    talkShare: total > 0 ? { you: Math.round(((mine.talk_ms || 0) / total) * 100), partner: Math.round(((total - (mine.talk_ms || 0)) / total) * 100) } : null,
    turns: mine.turns || 0, wordsSaved: mine.words_saved || 0, corrections, captionsOn: mine.captions_on === 1,
    nextLesson: { route: '/journey' }, rating: mine.rating ?? null,
  };
}

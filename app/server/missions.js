// Scenario missions: pure helpers for /api/chat (no network, no model), so they can be unit tested.
// The model judges which missions the learner has now completed; the server only validates what the model says.

export const MAX_MISSIONS = 6;
export const MAX_MISSION_LEN = 120;

/**
 * The missions of a request: an array of 1 to 6 non-empty strings (each cut to 120 characters, whitespace tidied).
 * More than 6 are trimmed to the first 6. Anything else (not an array, an item that is not a string or is empty) means
 * "no missions": returns null and the route answers as a normal chat turn. Items are never silently dropped, because
 * `missionsDone` is matched to them by position.
 */
export function cleanMissions(v) {
  if (!Array.isArray(v) || v.length === 0) return null;
  const out = [];
  for (const m of v.slice(0, MAX_MISSIONS)) {
    if (typeof m !== 'string') return null;
    const s = m.replace(/\s+/g, ' ').trim().slice(0, MAX_MISSION_LEN);
    if (!s) return null;
    out.push(s);
  }
  return out;
}

/** What the client says is already done: booleans, same length as the missions; anything else counts as "nothing done yet". */
export function cleanPrior(v, n) {
  if (!Array.isArray(v) || v.length !== n || !v.every((x) => typeof x === 'boolean')) return new Array(n).fill(false);
  return v.slice();
}

/** The extra part of the system prompt that asks the model to judge the missions. */
export function missionPrompt(missions, done) {
  const lines = missions.map((m, i) => `${i + 1}. ${m} [${done[i] ? 'ALREADY DONE' : 'not done yet'}]`).join('\n');
  return `MISSIONS
The learner has these missions in this roleplay:
${lines}
After reading the learner's latest turn in the context of the whole conversation, decide which missions are now COMPLETED. Add the field "missionsDone": an array of exactly ${missions.length} booleans, in the order above.
- A mission counts as done only if the learner really did it themselves, in their own words, in the language they practise. Be strict.
- If you (the tutor) said or did it for them, it does NOT count. If they were close but wrong or only half did it, it does NOT count yet.
- A mission marked ALREADY DONE stays true. Never set it back to false.
- Judge only from what the learner said. Do not guess, and do not mark a mission done just because the conversation moved on.`;
}

/**
 * The model's `missionsDone` checked strictly. Returns an array of n booleans (an already done mission stays true),
 * or null when the answer is missing or malformed: wrong type, wrong length, a non-boolean inside. Null means
 * "leave the field out of the reply", never a guess.
 */
export function normaliseDone(answer, n, prior) {
  if (!Array.isArray(answer) || answer.length !== n || !answer.every((x) => typeof x === 'boolean')) return null;
  const before = Array.isArray(prior) && prior.length === n ? prior : new Array(n).fill(false);
  return answer.map((x, i) => x === true || before[i] === true);
}

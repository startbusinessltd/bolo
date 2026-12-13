// PURE: the requirements of one level. Lessons: vocab, listening, grammar blocks complete with every served exercise answered. Speaking: speaking and
// roleplay blocks complete with at least the block target's number of counted spoken turns. Warm-up, wrap-up and extra never count.
export const LESSON_KEYS = ['vocab', 'listening', 'grammar'];
export const SPEAK_KEYS = ['speaking', 'roleplay'];
const REQUIRED = [...LESSON_KEYS, ...SPEAK_KEYS];

/** Spoken turns the SERVER saw and counted (5 words and 1.5 s or more). Phone-only numbers sent at block complete never count. */
export const countedTurns = (m) => (Number.isInteger(m.counted) ? m.counted : Math.min(m.turns || 0, (m.spoken || []).filter((s) => s.included).length));

export function blockComplete(key, m) {
  if (LESSON_KEYS.includes(key)) return (m.served || []).every((id) => m.answers?.[id]);
  return countedTurns(m) >= (Number.isInteger(m.minTurns) ? m.minTurns : 1);
}
/** `met` stays once reached, so opening a block again (the revision talk) never takes a requirement away. */
export const blockMet = (b) => !!b.m.met || (b.state === 'done' && blockComplete(b.key, b.m));

/**
 * days = [{ seq, dayNo, state, blocks: [{ key, state, m }] }] of one level; programKeys = the block keys of the plan in lesson order.
 * A credited day (or a done day with no block rows) counts as met. A started day has the blocks of its own plan; a day not started yet the plan's.
 */
export function evaluateLevel(days, programKeys) {
  const keys = programKeys.filter((k) => REQUIRED.includes(k));
  const out = { done: 0, total: 0, pending: { lessons: 0, speaking: 0 }, pendingList: [], days: [], unverified: 0 };
  for (const d of days) {
    const free = d.state === 'credited' || (d.state === 'done' && !d.blocks.length);
    const has = !free && d.blocks.length ? keys.filter((k) => d.blocks.some((b) => b.key === k)) : keys;
    let lessonsDone = true; let speakingDone = true;
    for (const k of has) {
      const row = d.blocks.find((b) => b.key === k);
      out.total++;
      if (free || (row && blockMet(row))) { out.done++; continue; }
      if (LESSON_KEYS.includes(k)) { lessonsDone = false; out.pending.lessons++; } else { speakingDone = false; out.pending.speaking++; }
      out.pendingList.push({ seq: d.seq, key: k });
    }
    for (const b of d.blocks) out.unverified += b.m.unverified || 0;
    out.days.push({ seq: d.seq, dayNo: d.dayNo, state: d.state, lessonsDone, speakingDone });
  }
  return out;
}

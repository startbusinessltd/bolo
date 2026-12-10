// Honest call time: while the app has been waiting longer than STALL_MS for an answer (speech-to-text, tutor, voice),
// the call timer does not count. Normal thinking time counts. Pure and without imports (qa/v18-call-draft.mjs).

/** A request with no answer for longer than this is dead waiting. */
export const STALL_MS = 8000;

export function createWaits(now: () => number = () => Date.now()) {
  const open = new Map<symbol, { at: number; tag: string }>();
  return {
    /** A request went out and the learner is waiting for it. Call the returned function when it answers or fails. */
    begin(tag = ''): () => void { const id = Symbol(); open.set(id, { at: now(), tag }); return () => { open.delete(id); }; },
    /** Nobody is waiting for these any more (all of them, or one tag). */
    clear(tag?: string) { if (tag === undefined) open.clear(); else for (const [id, w] of open) if (w.tag === tag) open.delete(id); },
    stalled(): boolean { const t = now(); for (const w of open.values()) if (t - w.at > STALL_MS) return true; return false; },
  };
}

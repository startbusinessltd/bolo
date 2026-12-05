// Learning Studio (Phase B): which lab items the learner finished. Kept in the store as `studio` and synced to the
// cloud document (B7), so a new phone gets the same progress after sign-in. Older builds kept it in localStorage
// 'bolo-studio'; that copy is moved into the store once, the first time this file loads.
import { useStore } from '@/lib/store';
import { cleanStudio, mergeStudio, type Book, type LabId } from './book';

export type { LabId, Book } from './book';
const OLD_KEY = 'bolo-studio';

function moveOldCopy() {
  try {
    const raw = localStorage.getItem(OLD_KEY);
    if (raw === null) return;
    const old = cleanStudio(JSON.parse(raw));
    const st = useStore.getState();
    if (Object.keys(old).length) st.set({ studio: mergeStudio(old, st.studio) });
    localStorage.removeItem(OLD_KEY);
  } catch { /* a bad old copy is dropped */ }
}
if (typeof window !== 'undefined') {
  // the store may still be loading from storage: move the old copy after it has
  if (useStore.persist?.hasHydrated?.()) moveOldCopy(); else useStore.persist?.onFinishHydration?.(() => moveOldCopy());
}

const read = (): Book => useStore.getState().studio;

/** Keep the best score (0-100) for one item of a lab. */
export function markDone(lab: LabId, item: string, score = 100) {
  const b = read(); const cur = b[lab]?.[item] ?? -1;
  const s = Math.max(0, Math.min(100, Math.round(score)));
  if (s <= cur) return;
  useStore.getState().set({ studio: cleanStudio({ ...b, [lab]: { ...(b[lab] || {}), [item]: s } }) });
}
export const scoreOf = (lab: LabId, item: string): number | null => read()[lab]?.[item] ?? null;
/** Items finished in a lab (any score). */
export const doneCount = (lab: LabId) => Object.keys(read()[lab] || {}).length;

/** React hook: re-renders when any lab progress changes. Returns the whole book. */
export const useStudio = (): Book => useStore((s) => s.studio);

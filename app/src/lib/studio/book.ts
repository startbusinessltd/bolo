// Learning Studio progress (B7): the "book" of best scores per lab item. Synced in the cloud document as `studio`.
// Pure helpers only (no store import), shared by the store, the cloud merge and the labs. Same rules as cleanStudio in server/userdata.js.

export type LabId = 'grammar' | 'reading' | 'writing' | 'dictionary' | 'path';
/** lab -> item id -> best score 0-100 (100 = done) */
export type Book = Partial<Record<LabId, Record<string, number>>>;

export const LABS: readonly LabId[] = ['grammar', 'reading', 'writing', 'dictionary', 'path'];
export const STUDIO_ITEMS_CAP = 300;            // per lab; the oldest entries go first
const ITEM_MAX = 60;
const okItem = (k: string) => k.length > 0 && k.length <= ITEM_MAX && !/[\u0000-\u001f]/.test(k);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Only known labs, short item ids and whole scores 0-100; at most STUDIO_ITEMS_CAP newest items per lab. */
export function cleanStudio(v: unknown): Book {
  const out: Book = {};
  if (!isObj(v)) return out;
  for (const lab of LABS) {
    const src = v[lab];
    if (!isObj(src)) continue;
    const items = Object.entries(src).filter(([k, n]) => okItem(k) && typeof n === 'number' && Number.isFinite(n)).slice(-STUDIO_ITEMS_CAP);
    if (items.length) out[lab] = Object.fromEntries(items.map(([k, n]) => [k, Math.max(0, Math.min(100, Math.round(n as number)))]));
  }
  return out;
}

/** Two phones' books combined: every item from both, the better score wins. */
export function mergeStudio(a: unknown, b: unknown): Book {
  const L = cleanStudio(a), R = cleanStudio(b);
  const out: Book = {};
  for (const lab of LABS) {
    const m: Record<string, number> = { ...(R[lab] || {}) };
    for (const [k, n] of Object.entries(L[lab] || {})) m[k] = Math.max(n, m[k] ?? -1);
    if (Object.keys(m).length) out[lab] = m;
  }
  return cleanStudio(out);
}

// The one clock of the learning engine (D-23). Outside production, BOLO_TEST_NOW (an ISO time) moves "now" so tests can walk through days.
const IST = 5.5 * 3600000;
const fixed = () => {
  if (process.env.NODE_ENV === 'production') return null;
  const raw = String(process.env.BOLO_TEST_NOW ?? '').trim();
  if (!raw) return null;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : null;
};
/** Milliseconds since 1970, or the test time. */
export const now = () => fixed() ?? Date.now();
/** The India calendar day, 'YYYY-MM-DD'. */
export const istDay = (t = now()) => new Date(t + IST).toISOString().slice(0, 10);
/** Day number difference between two 'YYYY-MM-DD' strings (b - a). */
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

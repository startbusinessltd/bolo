// Journey text helper: like useT() but for the journey phrase books (src/locales/learning.ts and learning-day.ts). English and Hindi.
// Also turns the message keys the server sends (reasonKey, msgKey, error codes) into text, with a safe fallback for unknown keys.
import { useMemo } from 'react';
import { useUiLang } from '@/lib/i18n';
import { learningEn, learningHi, type LearningKey } from '@/locales/learning';
import { learningDayEn, learningDayHi, type LearningDayKey } from '@/locales/learning-day';

export type LKey = LearningKey | LearningDayKey;
type Params = Record<string, string | number>;
const EN: Record<string, string> = { ...learningEn, ...learningDayEn };
const HI: Record<string, string> = { ...learningHi, ...learningDayHi };

/** Text of a key in `lang` ('hi' or anything else = English); {holes} are filled from params (a missing one becomes empty). Unknown key: '' */
export function learningText(lang: string, key: string, params?: Params): string {
  const raw = (lang === 'hi' ? HI[key] : undefined) || EN[key] || '';
  return raw.replace(/\{(\w+)\}/g, (_m, k: string) => (params && k in params ? String(params[k]) : ''));
}
export const hasLearningKey = (key: string): boolean => key in EN;

export type LFn = ((key: LKey, params?: Params) => string) & {
  lang: 'en' | 'hi';
  /** A key the SERVER sent (not checked by TypeScript): the text, or the fallback key's text when the phrase book does not know it. */
  server: (key: string | null | undefined, params?: Params, fallback?: LKey) => string;
};
/** `const l = useLT(); l('learning.title')`. Follows the app language (English or Hindi). */
export function useLT(): LFn {
  const lang = useUiLang();
  return useMemo(() => {
    const f = ((key: LKey, params?: Params) => learningText(lang, key, params)) as LFn;
    f.lang = lang === 'hi' ? 'hi' : 'en';
    f.server = (key, params, fallback = 'learning.adj.unknown') => (key && hasLearningKey(key) ? learningText(lang, key, params) : learningText(lang, fallback));
    return f;
  }, [lang]);
}

/** "2026-12-24" -> "24 Dec" in the app language (the day as written, no time-zone shift). */
export function dayLabel(day: string | null | undefined, lang: string): string {
  if (!day) return '';
  const d = new Date(`${day}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}
/** Today's date in India as YYYY-MM-DD (the server counts days in IST). */
export function istToday(now = Date.now()): string {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now)); }
  catch { return new Date(now + 19800000).toISOString().slice(0, 10); }
}
export function addDaysIso(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}

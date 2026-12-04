// Phase 4 text helper: like useT() (src/lib/i18n.ts) but for the growth phrase book (src/locales/growth.ts).
import { useMemo } from 'react';
import { useUiLang } from '@/lib/i18n';
import { growthEn, growthHi, type GrowthKey } from '@/locales/growth';

export type { GrowthKey };
const BOOKS = { en: growthEn as Record<GrowthKey, string>, hi: growthHi } as const;

export function growthText(lang: string, key: GrowthKey, params?: Record<string, string | number>): string {
  const book = lang === 'hi' ? BOOKS.hi : BOOKS.en;
  const raw = book[key] || BOOKS.en[key] || '';
  return raw.replace(/\{(\w+)\}/g, (_m, k: string) => (params && k in params ? String(params[k]) : ''));
}

export type GFn = ((key: GrowthKey, params?: Record<string, string | number>) => string) & { lang: 'en' | 'hi' };
/** `const g = useGT(); g('cert.title')`. Follows the app language (English or Hindi). */
export function useGT(): GFn {
  const lang = useUiLang();
  return useMemo(() => {
    const f = ((key: GrowthKey, params?: Record<string, string | number>) => growthText(lang, key, params)) as GFn;
    f.lang = lang === 'hi' ? 'hi' : 'en';
    return f;
  }, [lang]);
}
/** Catalogue text that carries its own languages ({ en, hi }). */
export const pick = (t: { en: string; hi?: string }, lang: string) => (lang === 'hi' && t.hi ? t.hi : t.en);

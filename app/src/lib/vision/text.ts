// Smart Vision text helper: like useT() but for the vision phrase book (src/locales/vision.ts). English and Hindi.
import { useMemo } from 'react';
import { useUiLang } from '@/lib/i18n';
import { visionEn, visionHi, type VisionKey } from '@/locales/vision';

export type { VisionKey };
const BOOKS = { en: visionEn as Record<VisionKey, string>, hi: visionHi } as const;

export function visionText(lang: string, key: VisionKey, params?: Record<string, string | number>): string {
  const book = lang === 'hi' ? BOOKS.hi : BOOKS.en;
  const raw = book[key] || BOOKS.en[key] || '';
  return raw.replace(/\{(\w+)\}/g, (_m, k: string) => (params && k in params ? String(params[k]) : ''));
}

export type VFn = ((key: VisionKey, params?: Record<string, string | number>) => string) & { lang: 'en' | 'hi' };
/** `const v = useVT(); v('vision.title')`. Follows the app language (English or Hindi). */
export function useVT(): VFn {
  const lang = useUiLang();
  return useMemo(() => {
    const f = ((key: VisionKey, params?: Record<string, string | number>) => visionText(lang, key, params)) as VFn;
    f.lang = lang === 'hi' ? 'hi' : 'en';
    return f;
  }, [lang]);
}

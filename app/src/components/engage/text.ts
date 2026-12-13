// Text helper of the engagement kit: like useLT() (src/lib/learning/text.ts) but for src/locales/engage.ts. English and Hindi.
import { useMemo } from 'react';
import { useUiLang } from '@/lib/i18n';
import { engageEn, engageHi, type EngageKey } from '@/locales/engage';

type Params = Record<string, string | number>;
const EN: Record<string, string> = engageEn;
const HI: Record<string, string> = engageHi;

/** Text of a key in `lang` ('hi' or anything else = English); {holes} are filled from params (a missing one becomes empty). Unknown key: '' */
export function engageText(lang: string, key: string, params?: Params): string {
  const raw = (lang === 'hi' ? HI[key] : undefined) || EN[key] || '';
  return raw.replace(/\{(\w+)\}/g, (_m, k: string) => (params && k in params ? String(params[k]) : ''));
}

export type ETFn = ((key: EngageKey, params?: Params) => string) & { lang: 'en' | 'hi' };
/** `const et = useET(); et('engage.done.title')`. Follows the app language (English or Hindi). */
export function useET(): ETFn {
  const lang = useUiLang();
  return useMemo(() => {
    const f = ((key: EngageKey, params?: Params) => engageText(lang, key, params)) as ETFn;
    f.lang = lang === 'hi' ? 'hi' : 'en';
    return f;
  }, [lang]);
}
export type { EngageKey };

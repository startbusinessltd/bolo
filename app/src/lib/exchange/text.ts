// Exchange text helper: like useT() but for the exchange phrase book (src/locales/exchange.ts). English and Hindi.
// Also turns server codes (error codes, reason codes, topic codes) into text with a safe fallback.
import { useMemo } from 'react';
import { useUiLang } from '@/lib/i18n';
import { exchangeEn, exchangeHi, type ExchangeKey } from '@/locales/exchange';

export type { ExchangeKey };
type Params = Record<string, string | number>;
const EN = exchangeEn as Record<string, string>;
const HI = exchangeHi as Record<string, string>;

/** Text of a key in `lang` ('hi' or anything else = English); {holes} are filled from params. Unknown key: ''. */
export function exchangeText(lang: string, key: string, params?: Params): string {
  const raw = (lang === 'hi' ? HI[key] : undefined) || EN[key] || '';
  return raw.replace(/\{(\w+)\}/g, (_m, k: string) => (params && k in params ? String(params[k]) : ''));
}
export const hasExchangeKey = (key: string): boolean => key in EN;

export type XFn = ((key: ExchangeKey, params?: Params) => string) & {
  lang: 'en' | 'hi';
  /** A key built from something the SERVER sent (a code): its text, or `fallback` when the book does not know it. */
  code: (prefix: string, code: string | null | undefined, fallback?: ExchangeKey, params?: Params) => string;
};
/** `const x = useXT(); x('xch.title')`. Follows the app language. */
export function useXT(): XFn {
  const lang = useUiLang();
  return useMemo(() => {
    const f = ((key: ExchangeKey, params?: Params) => exchangeText(lang, key, params)) as XFn;
    f.lang = lang === 'hi' ? 'hi' : 'en';
    f.code = (prefix, code, fallback = 'xch.code.other', params) => (code && hasExchangeKey(`${prefix}${code}`) ? exchangeText(lang, `${prefix}${code}`, params) : exchangeText(lang, fallback, params));
    return f;
  }, [lang]);
}

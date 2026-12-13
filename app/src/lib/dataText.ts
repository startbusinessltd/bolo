// Show data.ts text and language names in the app language.
//   const td = useTd(); td(scenario.title)          const ln = useLangName(); ln('es')  ->  "Spanish" / "स्पेनिश"
import { useCallback } from 'react';
import { useUiLang, type UiLang } from '@/lib/i18n';
import { dataHi } from '@/locales/app-data';
import { langByCode, type LangCode } from '@/lib/data';

/** A data.ts English string in the app language. Text that is not in the list (a learner's own words, a server title) is returned as it is. */
export const td = (lang: UiLang, text: string): string => (lang === 'hi' && Object.prototype.hasOwnProperty.call(dataHi, text) ? dataHi[text] : text);
export function useTd() { const lang = useUiLang(); return useCallback((text: string) => td(lang, text), [lang]); }

let hiNames: Intl.DisplayNames | null = null;
/** The name of a language, in the app language. */
export function langName(lang: UiLang, code: LangCode | string): string {
  const l = langByCode(code as LangCode);
  if (lang !== 'hi') return l.name;
  try { hiNames ||= new Intl.DisplayNames(['hi'], { type: 'language' }); return hiNames.of(l.code) || l.name; } catch { return l.name; }
}
export function useLangName() { const lang = useUiLang(); return useCallback((code: LangCode | string) => langName(lang, code), [lang]); }

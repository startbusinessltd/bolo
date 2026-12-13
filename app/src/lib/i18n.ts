// Tiny translation helper (no library). See docs/features/FEAT-004-PROGRESS.md for the contract.
//   - The app language is the learner's `uiLang` (en, hi). Until it is fixed (during setup) it follows `explainLang`. The tutor's
//     conversation language (learnLang) and explain language (explainLang) are separate and never change the screens after setup.
//   - A brand-new install starts from the phone's language (store.ts `phoneLang`); the learner switches with one tap
//     (Welcome pill, Profile "App language"), and a restored cloud copy wins over the phone default.
//   - A missing key in a language falls back to English, and a key that exists nowhere shows nothing (never the raw key).
//   - Messages hold {name}-style holes and, for rich text, <em>accent word</em> and "\n" (line break).
import { createElement, Fragment, useLayoutEffect, useMemo, type ReactNode } from 'react';
import { useStore } from '@/lib/store';
import { LOCALES, en, type Key, type UiLang } from '@/locales';

export type { Key, UiLang };
export type Params = Record<string, string | number>;

/** The app language for a given explain-language code. */
export function uiLangFor(code: string | undefined | null): UiLang {
  return code && Object.prototype.hasOwnProperty.call(LOCALES, code) ? (code as UiLang) : 'en';
}

const warned = new Set<string>();
const warn = (msg: string) => {
  if (!import.meta.env.DEV || warned.has(msg)) return;
  warned.add(msg);
  console.warn(`[i18n] ${msg}`);
};

/** The raw message for a key: this language, else English, else '' (dev: warns). */
function raw(lang: UiLang, key: Key): string {
  const own = LOCALES[lang][key];
  if (typeof own === 'string' && own !== '') return own;
  const base = en[key];
  if (typeof base === 'string') { if (lang !== 'en') warn(`missing "${key}" in ${lang}`); return base; }
  warn(`unknown key "${key}"`);
  return '';
}

const HOLE = /\{(\w+)\}/g;
/** Translate one key in one language, filling {holes}. */
export function translate(lang: UiLang, key: Key, params?: Params): string {
  return raw(lang, key).replace(HOLE, (_m, k: string) => {
    if (params && k in params) return String(params[k]);
    warn(`"${key}" needs {${k}}`);
    return '';
  });
}

/** Plural forms live in two keys: `<base>.one` and `<base>.other` (Intl.PluralRules picks; add more categories per language when needed). */
export type PluralKey = { [K in Key]: K extends `${infer B}.other` ? B : never }[Key];
export function translatePlural(lang: UiLang, base: PluralKey, n: number, params?: Params): string {
  const cat = new Intl.PluralRules(lang).select(n);
  const key = (cat === 'one' && `${base}.one` in en ? `${base}.one` : `${base}.other`) as Key;
  return translate(lang, key, { n, ...params });
}

/** Rich text: like translate, but {holes} may be React nodes, <em>..</em> becomes <em>, "\n" becomes <br />. */
export function translateRich(lang: UiLang, key: Key, params?: Record<string, ReactNode>): ReactNode[] {
  const parts = raw(lang, key).split(/(<em>.*?<\/em>|\{\w+\}|\n)/s);
  const out: ReactNode[] = [];
  const fill = (s: string): ReactNode[] => s.split(/(\{\w+\})/).filter((x) => x !== '').map((x, i) => {
    const m = /^\{(\w+)\}$/.exec(x);
    if (!m) return x;
    if (params && m[1] in params) return createElement(Fragment, { key: i }, params[m[1]]);
    warn(`"${key}" needs {${m[1]}}`);
    return '';
  });
  parts.forEach((p, i) => {
    if (p === '') return;
    if (p === '\n') out.push(createElement('br', { key: i }));
    else if (p.startsWith('<em>')) out.push(createElement('em', { key: i }, ...fill(p.slice(4, -5))));
    else out.push(...fill(p).map((x, j) => (typeof x === 'string' ? x : createElement(Fragment, { key: `${i}-${j}` }, x))));
  });
  return out;
}

// --- dates and numbers in the app language, never the phone's ----------------------------------------------------------
export const localeOf = (lang: string) => (lang === 'hi' ? 'hi-IN' : 'en-IN');
export const fmtNum = (lang: string, n: number) => n.toLocaleString(localeOf(lang));
export const fmtDate = (lang: string, at: number | Date, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) => new Date(at).toLocaleDateString(localeOf(lang), opts);

// --- <html lang>: follows the language of the translated screen that is showing. -------------------------------------
let users = 0;
export function setDocumentLang(lang: UiLang) { if (typeof document !== 'undefined') document.documentElement.lang = lang; }

export type TFn = ((key: Key, params?: Params) => string) & { rich: (key: Key, params?: Record<string, ReactNode>) => ReactNode[]; plural: (base: PluralKey, n: number, params?: Params) => string; lang: UiLang };

/** The languages the app screens can be shown in, each under its own name (never translated). */
export const APP_LANGS: { code: UiLang; native: string }[] = [{ code: 'en', native: 'English' }, { code: 'hi', native: 'हिन्दी' }];

/** The app language of a stored state. */
export const uiLangOf = (s: { uiLang?: string; explainLang?: string }): UiLang => uiLangFor(s.uiLang || s.explainLang);

/** One tap: show the app in `lang` (saved to the cloud copy). During setup it also sets how the tutor explains things; later it does not. */
export function setAppLang(lang: UiLang) {
  const st = useStore.getState();
  st.set(st.onboarded ? { uiLang: lang } : { uiLang: lang, explainLang: lang });
}

/** The language of the app screens right now. Re-renders when it changes. */
export function useUiLang(): UiLang {
  const lang = useStore(uiLangOf);
  // A screen that uses translations claims <html lang>; when none is showing (untranslated screens) it goes back to English.
  useLayoutEffect(() => {
    users++; setDocumentLang(lang);
    return () => { users--; if (users === 0) setDocumentLang('en'); };
  }, [lang]);
  return lang;
}

/** `const t = useT(); t('welcome.begin')` — also t.rich(...), t.plural(...), t.lang. */
export function useT(): TFn {
  const lang = useUiLang();
  return useMemo(() => {
    const f = ((key: Key, params?: Params) => translate(lang, key, params)) as TFn;
    f.rich = (key, params) => translateRich(lang, key, params);
    f.plural = (base, n, params) => translatePlural(lang, base, n, params);
    f.lang = lang;
    return f;
  }, [lang]);
}

/** For code outside React (reads the store once). */
export const t = (key: Key, params?: Params): string => translate(uiLangOf(useStore.getState()), key, params);

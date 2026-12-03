// The phrase books. One file per language, all with the same keys (hi.ts is type-checked against en.ts).
import { en } from './en';
import { hi } from './hi';

/** A message key: every key that exists in en.ts. */
export type Key = keyof typeof en;
/** The languages the app screens can be shown in. */
export type UiLang = 'en' | 'hi';
export const LOCALES: Record<UiLang, Record<Key, string>> = { en, hi };
export { en, hi };

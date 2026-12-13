// The phrase books. en.ts + app-*.ts, all with the same keys in both languages (the Hindi side is type-checked against the English one).
import { en as core } from './en';
import { hi as coreHi } from './hi';
import { homeEn, homeHi } from './app-home';
import { playEn, playHi } from './app-play';
import { talkEn, talkHi } from './app-talk';

const en = { ...core, ...homeEn, ...playEn, ...talkEn };
const hi: Record<keyof typeof en, string> = { ...coreHi, ...homeHi, ...playHi, ...talkHi };

/** A message key: every key that exists in en.ts. */
export type Key = keyof typeof en;
/** The languages the app screens can be shown in. */
export type UiLang = 'en' | 'hi';
export const LOCALES: Record<UiLang, Record<Key, string>> = { en, hi };
export { en, hi };

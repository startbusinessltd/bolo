// A group of phrase-book entries as one object: localeGroup('hi', 'lesson').next = the text of 'lesson.next' in Hindi.
// For screens that hand a whole set of strings to their parts (Lesson -> LessonSteps, LearnPath -> PathParts, UnitTalk).
// The texts are raw: {holes} are kept, the screen fills them (fmt). Same fallback as i18n.ts: missing in this language -> English.
// The language is the app language (useUiLang), which follows the learner's explain language (en or hi, else English).
import { LOCALES, en, type Key, type UiLang } from '@/locales';

export type LocaleGroup<P extends string> = { [K in Key as K extends `${P}.${infer F}` ? F : never]: string };

export function localeGroup<P extends string>(lang: UiLang, prefix: P): LocaleGroup<P> {
  const own = LOCALES[lang] ?? en;
  const out: Record<string, string> = {};
  for (const k of Object.keys(en) as Key[]) if (k.startsWith(`${prefix}.`)) out[k.slice(prefix.length + 1)] = own[k] || en[k];
  return out as LocaleGroup<P>;
}

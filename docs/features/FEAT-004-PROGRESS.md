# Progress report: FEAT-004 Multilingual UI (Hindi first) / milestone 1 (first release: the five sign-in and setup screens)

Plain language. No jargon without a meaning. Real numbers only.

**Status:** partly done (first release built and tested; waits for a native Hindi review before it ships)   **Date:** 2026-12-03   **Written by:** AI agent (FEAT-004 build agent)

> **Draft translation by AI: must be reviewed by a native Hindi speaker before release.**
> Every Hindi sentence in this milestone was written by an AI. It has not been read by a Hindi speaker yet.

## The brief in 8 lines
1. Today every button and message in Bolo is English, written inside the screen files.
2. A Hindi-first learner has to read English to learn English. That is a barrier.
3. We move the words into one "phrase book" per language (`src/locales/en.ts`, `hi.ts`) and show the right one.
4. The tutor already explains in the learner's own language; this work is about the app's own buttons and labels.
5. First release (this milestone): only the first five screens a new person sees: Welcome, Login, Language, Goal, Microphone.
6. English must look exactly the same as before. Hindi must fit on small phones (360 and 390 px wide).
7. No new library, no new saved setting, no server change.
8. Everything else stays English for now; the list is below so the next milestone can be planned.

## The contract (what the parts agree on)
- **Phrase book shape:** a typed object of text keys, one line per key, for example `'welcome.begin': "Begin"`. A `{name}` is a hole the code fills (`t('login.codeLead', { to: '+91 98xxx xxx10' })`). `<em>word</em>` marks the coloured accent word and `\n` a line break (so a translator can move them). Plurals: two keys `<name>.one` and `<name>.other`, picked by the browser's own plural rules (`t.plural`). No screen needs a plural yet, so the helper is ready but unused.
- **Which language the app uses:** the learner's **explain language** (`explainLang`, already saved on the phone and in the cloud copy). If we have a phrase book for it (Hindi `hi`, English `en` today) the app uses it. For any other code (Tamil, Telugu...) the app uses English. **No new saved field and no server field**: the cloud save only keeps the fields it knows, so a new setting would be silently dropped.
- **Missing text:** a key missing in Hindi shows the English text; a key that exists nowhere shows nothing. A raw key like `welcome.begin` is never shown. In development a warning is printed to the console so we notice.
- **A missing Hindi key is a build error:** `hi.ts` is typed from `en.ts`, so `npx tsc --noEmit` fails if a key is missing or extra.
- **Not translated by design:** language names (they show their own native names), brand names (Bolo, Kai, Mithi), numbers, anything the tutor says out loud, anything the server sends.
- **Page language:** `<html lang>` follows the screen that is showing (`hi` on a Hindi screen, `en` otherwise), so screen readers pronounce the text correctly.

## What you can now do
A learner whose explain language is Hindi sees Welcome, sign-in, language choice, goal choice and the microphone screen in simple spoken Hindi (Devanagari). English learners see exactly what they saw before. Tapping the Hindi or English option in "Explain things to me in" on the goal screen switches the whole screen at once, no reload.

## What changed
| Area | In plain words | Files |
|---|---|---|
| Helper | `t()`, `useT()` (re-draws when the explain language changes), page language, dev warning for missing text | `app/src/lib/i18n.ts` (new) |
| Phrase books | 119 English texts and their Hindi drafts | `app/src/locales/en.ts`, `hi.ts`, `index.ts` (new) |
| Screens | The five screens now read their text from the phrase book (same layout in English) | `Welcome.tsx`, `Login.tsx`, `LanguagePick.tsx`, `Goal.tsx`, `Permission.tsx` |
| Shared setup parts | Step counter wording and headings; Hindi gets taller line height and no letter spacing (Devanagari breaks with tight or negative spacing) | `parts/OnboardParts.tsx` |
| Test | Phrase-book check, the five screens in Hindi / English / Tamil, switching, layout comparison, fit at 360 and 390 px | `app/qa/v6-i18n.mjs`, `app/qa/v6-i18n-baseline.json` (English layout recorded before the change) |

Layout rules used for Hindi only (written as "when the page language is Hindi" so English is untouched): taller line height, no letter spacing, texts that were 11 to 12 px become 13 px. Nothing was shrunk, nothing has a fixed height.

## Tests
Command: `node qa/v6-i18n.mjs` from `app/` (starts its own server on 8856 and its own web page server on 8857, headless Edge). Also `npx tsc --noEmit`.

| Command | Passed | Failed |
|---|---|---|
| `npx tsc --noEmit` (whole project, at the end) | clean | 0 errors |
| `node qa/v6-i18n.mjs`, full run | 175 | 5 (all five were faults in the test itself, see below; fixed afterwards) |
| `node qa/v6-i18n.mjs`, re-run after those fixes (stopped early: the computer was very slow, one full run takes over an hour) | 129 | 0, up to and including Hindi at 360 px in dark mode |

What the 175 + 129 checks cover: phrase books have the same keys and `{holes}`; no empty or still-English Hindi text; the review warning and 14 `// REVIEW` marks are in `hi.ts`; the five screens (nine states: Welcome, sign-in number, code, wrong code, language, mic blocked, goal, microphone, microphone denied) show exact Hindi strings when the explain language is `hi`, English for `en`, and the same English for `ta` (no phrase book); `<html lang>` is `hi` or `en` accordingly; no raw key on any screen; switching on the goal screen (Tamil, Hindi, back to English) re-draws without a page reload; the English layout (same text, and every element within 1 px in position and size) equals the one recorded before the change at 390 px; Hindi text at 360 and 390 px, light and dark, has no text wider than its box, nothing cut off, nothing off screen, no Hindi text under 13 px, no letter spacing, and no button shorter than the smallest English button. The 5 early failures were: three-bar voice animation caught mid-motion, the welcome slide moving on between two looks (button count), and a deliberate bad-key test printing its own warning. Not run to the end after the fix: Hindi at 390 px (light, dark) and 360 px dark for the last screens; the full run passed these in the earlier run (the same code).

## What I could NOT check
- **Translation quality.** No native Hindi speaker has read any of it.
- Real phone rendering of Devanagari joined letters (conjuncts) and real Android fonts; only headless Edge on Windows with the self-hosted Noto Sans Devanagari font.
- The real microphone prompt and real SMS autofill (the tests fake a blocked microphone and the code step).
- The "app" version of the microphone help text (it is only shown inside the Android app); only the browser version was drawn.
- 320 px wide phones and the system "large text" setting.
- Screen-reader pronunciation (the `lang` attribute is set and tested, how TalkBack speaks it was not).

## Problems found
| Problem | Cause | Fixed? How? |
|---|---|---|
| Hindi `devanagari` text looks cramped | Headings use a tight line height and negative letter spacing made for English | Fixed: Hindi-only override (taller lines, normal spacing) in the five screens and the shared setup parts |
| 11 to 12 px labels too small for Devanagari | Small caps labels and tags | Fixed: 13 px in Hindi only |
| **A brand-new install shows Hindi** | The default explain language in the store is Hindi, and the contract says the app follows it. A new English-only person sees Hindi Welcome and Login before they can change anything | **Open, needs your decision (below)** |
| Tamil, Telugu... learners get English app | No phrase book for them yet | By design for now |
| Language-tag flip in an old baseline | Headless Edge loads its voice list late, so "Phone voice" / "Voice may be missing" tags change between runs | Test fixes the voice list to empty and does not compare those tags |

## Still English: every screen not translated yet
Counted with a rough text search (`>Words<` and `aria-label`, `title`, `alt`, `placeholder` attributes). Real numbers will be a little higher (text built in code) or lower (a few non-words). Total about 690 strings in screens and components, plus text inside code files.

| Screen / file | Strings | | Screen / file | Strings |
|---|---|---|---|---|
| Profile | 61 | | Tutor | 16 |
| Call lobby (community) | 53 | | Quiz result part | 15 |
| Progress | 34 | | Vocab | 15 |
| Quiz voice part | 31 | | Timeline | 15 |
| Recap | 30 | | Games | 15 |
| Live (the call screen) | 29 | | Quiz | 14 |
| Identity (name, avatar) | 29 | | Membership | 13 |
| Voice select | 27 | | Tutor parts | 12 |
| Call room | 26 | | Call parts | 12 |
| Privacy | 22 | | Learning DNA | 11 |
| Home | 22 | | Account | 11 |
| Assessment (level check) | 22 | | Rhythm | 10 |
| Quiz rounds part | 17 | | Leaderboard | 10 |
| Rewards | 17 | | Explore | 10 |

Smaller ones: core explain sheet 9, explore games 8, Plan 8, game arena 8, explore parts 7, shared `ui.tsx` 7 (this includes the "Back" button name on every screen), explore story player 6, scenario brief 6, Galaxy 6, companion select 6, Safety 6, incoming call 5, Story 4, Celebration 3, companion profile 2, Splash 1, identity parts 1.

Also English and outside the screens (the first count does not see them): `src/lib/data.ts` (goal and plan text, scenarios, stories, companions), `DAILY_LIMIT_TEXT` in `src/lib/voice.ts`, the microphone helper lines in `src/native.ts` (the long help is now in the phrase book for the Permission screen, but `MIC_BLOCKED_SHORT` is not), `BrandLine` (company line), notifications (FEAT-005), error messages built in other screens, server messages.

Left English on purpose inside the five screens: the "bolo." logo, the "Hi" icon on the first slide, two example chips on Welcome ("¡Hola! · नमस्ते · Bonjour" is the same in both; the grammar chip keeps "goed → went"), the sample sentence "I want to sound confident at work." on the microphone screen (it is an example of what the learner says), and the developer-only "Dev code" label.

## Needs your decision (only if truly yours)
1. **Default language for a brand-new install.** Today the store starts with Hindi, so a new person sees a Hindi Welcome. Recommendation: choose from the phone's language on first start (Hindi phone -> Hindi, otherwise English) and add an "App language" switch on Welcome and in Profile. That needs a change in the store and the Welcome layout, which this milestone was not allowed to touch. Say yes and it becomes milestone 2.
2. **Who reviews the Hindi?** Recommendation: one paid native Hindi speaker (a teacher or a copywriter who uses the app on a phone) for about 2 hours, with the screenshots in `%TEMP%\bolo-i18n-shots` and the 14 lines marked `// REVIEW` in `hi.ts` first. A second person from your target audience (for example someone from a smaller town) should say "would I really say this?". Also have a lawyer look at the consent line on the sign-in screen (`login.legal`) and the privacy and terms pages (they are web pages and still English).
3. **Which languages after Hindi?** Recommended order from the brief: Tamil, Telugu, Bengali, Marathi. Each needs its own font check (only Devanagari is installed) and its own reviewer.
4. **Terms kept in English.** I kept brand words and "SMS", "Allow", "Settings", "Microphone" (the words the phone itself shows). Confirm.

## How to turn it off
There is no switch to flip, because nothing changes for English users and the app only follows the explain language. To pause Hindi quickly: in `src/lib/i18n.ts` make `uiLangFor` always return `'en'` (one line). A server-side off is not possible, by design: the language is a phone-side choice.

## Next
- Milestone 2: new-install language choice + "App language" switch (store, Welcome, Profile).
- Milestone 3: Home, Live, Recap (the first call), then Assessment, Rhythm, Identity (rest of setup), then the rest by the list above. Rule from now on: **no English text typed directly into a screen; add it to `en.ts` and `hi.ts`.**
- Add a one-line script in the build to check `hi.ts` keys against `en.ts` (the TypeScript check already does this; `qa/v6-i18n.mjs` also checks `{holes}` and that no Hindi text is empty or still English).

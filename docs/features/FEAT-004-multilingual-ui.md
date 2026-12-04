# FEAT-004: Multilingual UI (Hindi first) with a string table

| | |
|---|---|
| **ID** | FEAT-004 |
| **Status** | In progress — milestones 1-2 built (5 screens, AI draft); milestone 3 and native review left (2026-12-04) |
| **Effort** | M (about 5-8 working days for Hindi; each extra language about 1-2 days plus translator time) |
| **Priority** | Early. A Hindi-first learner who must read an English app to learn English is a barrier. Easy to start on today's code, and every new screen after it must follow the rule. |

## 1. In one minute
- Today every button, label and message in the app is English text written directly inside the screen files.
- We will move all text into one table per language and let the user pick Hindi (later Tamil, Telugu, Bengali, Marathi and others).
- Users care: they understand every screen without already knowing the language they are learning.
- The business cares: the target market is India; the report says the product "is built for Indian learners" but the UI is English only.

## 2. The problem today
- There is no i18n (translation) library anywhere in `app/src` (defect list V4, report C1 "Multilingual UI: Missing").
- Text is inline in about 38 screen files in `app/src/screens/` and in `app/src/components/`, and also in logic files: for example `DAILY_LIMIT_TEXT` in `src/lib/voice.ts`, `MIC_BLOCKED_HELP` in `src/native.ts`, `PLANS` text in `src/lib/data.ts`, scenario and story text in `data.ts`.
- Tutor explanations already switch language: `explainLang` defaults to Hindi (`hi`) in `store.ts`, and `/api/explain` writes in the native language. So the **tutor** is bilingual; the **app chrome** is not.
- The Hindi font is already there: `@fontsource/noto-sans-devanagari` is a dependency in `package.json`. Other Indian scripts need fonts added (not verified which are included).
- Some server messages are shown as is (for example the wording of 429 daily limits is built on the phone from an error code; check each).
- First-day greeting is cut off at 390 px width (defect D16): longer Hindi text will make this worse, so layouts need room.

## 3. What the user will see
Before: whole app in English.
After:
1. Language picker on the first screen (Welcome) and in Profile: "App language: English / हिन्दी".
2. Every screen, button, error and notification text appears in the chosen language.
3. Language being learned and language of the app are independent (a Hindi-UI user can learn English or Spanish).

```
Home (English UI)          Home (Hindi UI)
"Talk to Kai"        ->    "Kai se baat karein" (written in Devanagari)
```

## 4. How it works (explained simply)
**Analogy:** instead of painting the words on each shop sign, we hang a numbered card on each sign. A phrase book (one per language) says what each number means.

**Technical shape**
- A tiny helper `t(key, vars)` in `src/lib/i18n.ts` (new) reading `src/locales/en.ts` and `src/locales/hi.ts` (new). No heavy library is required; a library such as i18next is optional (decision 2).
- Store the choice as `uiLang` in `store.ts` (persisted; add to the cloud document through `cleanUserData` in `server/userdata.js`).
- A React hook `useT()` re-renders on language change.
- Keys are grouped by screen: `home.title`, `live.tapToInterrupt`, `error.dailyLimit`.
- Plurals and numbers use `Intl.PluralRules` / `Intl.NumberFormat` (built into browsers).
- English stays the source; a script `tools/check-locales.mjs` (new) fails the build if a key is missing in `hi.ts` or unused.
- Text that comes from the AI is not translated here (it is written in the learner's languages already).

| Item | Detail |
|---|---|
| New files | `src/lib/i18n.ts`, `src/locales/en.ts`, `src/locales/hi.ts`, `tools/check-locales.mjs` |
| Stored field | `uiLang` ('en' or 'hi' first) in the persisted store and cloud doc |
| Limit | max 8 chars like other lang fields (`text(o[k], 8)`) |
| Fonts | Devanagari already installed; others added per language |
| Server | `server/userdata.js` allow-list gets `uiLang`; no new route |

## 5. Decisions the OWNER must make
1. **Which languages after Hindi?** Recommended order by the existing 8 Indian learning languages: Hindi, Tamil, Telugu, Bengali, Marathi. Each needs a translator.
2. **Translation source:** AI draft plus a native-speaker review (recommended, low cost, but you must pay a reviewer; price not estimated) or professional translation only (slower, dearer).
3. **Library or own helper?** Recommended: own 50-line helper for now; switch to i18next only if you need more features.
4. **Terms to keep in English** (for example "Pro", "XP", "streak") or translate. Recommended: keep brand words, translate the rest.
5. **Should the tutor's reminders and notifications (FEAT-005) follow the UI language?** Recommended: yes.

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | `i18n.ts`, `en.ts`, `uiLang` in the store, the missing-key check script | `t('home.title')` works; a test fails when `hi.ts` lacks a key | new `src/lib/i18n.ts`, `src/locales/`, `src/lib/store.ts` | No |
| M2 | Move the 5 most-seen screens: Login, Welcome, Home, Live, Recap (strings extracted, English unchanged) | Screenshots of the 5 screens are identical to before | those screen files | No |
| M3 | Hindi for those 5 screens plus the language picker | A Hindi user can sign in and finish a first talk | `hi.ts`, `Profile.tsx`, `Welcome` (in `App.tsx`) | **Yes** |
| M4 | The other onboarding screens (Language, Goal, Permission, Assessment, Rhythm, Identity) | The whole first-time path is Hindi | those screens | No |
| M5 | The rest of the screens, errors and the Membership/Profile text; layout fixes for longer text | No clipped text at 390 px width | all screens, `components/ui.tsx` | No |
| M6 | Synced `uiLang` and a rule in the workflow doc: "no inline text in new screens" | New pull requests are checked by the script | `server/userdata.js`, `docs/FEATURE-WORKFLOW.md` (owned by the playbook author) | No |

## 7. The first small step (one week)
- M1 and M2: build the helper and move 5 screens. No visible change yet; this proves the method and gives a count of strings (the report did not count them; unknown).

## 8. Test plan
- Automated: the locale check script; screenshot compare for English (nothing changed).
- Manual: all 40 routes (the report loaded 40 routes in light and dark) in Hindi at 390 px width; check clipping, line breaks, and fonts.
- Needs a native Hindi speaker to read every screen. Needs real phones for font rendering (Devanagari conjuncts).
- Cannot be verified here: translation quality.

## 9. Risks and how to undo
- Text overflow in Hindi (words are longer): allow two lines on buttons; test at 390 px.
- A missing key shows the key name: fall back to English automatically.
- Rollback: `uiLang` defaults to English; a flag `ui_hindi` can hide the picker.

## 10. Production checklist
- Security: none specific (text only); never put user input into a translation string unescaped (React escapes by default).
- Privacy/DPDP: the legal pages (privacy, terms) must also exist in Hindi for informed consent (legal advice needed).
- Cost: translator time.
- Performance: load only the active language file (small, lazy import) like the quiz bank chunk.
- Accessibility: set `lang` on the page for screen readers; keep tap targets at least 44 px (defect D10 shows scenario chips are 32 px high).
- Failure paths: if a locale file fails to load, use English.
- Play Store: translated listing text is separate and optional.

## 11. How we will know it worked
- Metric: onboarding completion for users whose phone language is Hindi, before and after; share of users who pick Hindi UI.
- Admin panel: **not available yet**; needs FEAT-003 (`onboard_step` events with `uiLang`).

## 12. Dependencies
- Needs first: none. FEAT-005 notification text and FEAT-007 age-gate wording should be written through `t()`.

## 13. Open questions
- How many strings are there in total (not counted)?
- Right-to-left support for Arabic UI is not planned; Arabic is only a learning language today.
- Does the Mithi voice cover reading UI text aloud? (not needed now.)

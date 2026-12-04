# FEAT-035: Explanations and app screens in Tamil, Telugu, Bengali, Marathi

| | |
|---|---|
| **ID** | FEAT-035 |
| **Status** | Briefed — waiting for the owner's answers (section 5). Nothing built. |
| **Effort** | M (engineering 4-6 days) + review time by native speakers |
| **Priority** | After the Hindi phrase book is reviewed (FEAT-004). Reach: these four languages together have a very large share of India's speakers (general knowledge). |

## 1. In one minute
- Today learners can already choose Tamil, Telugu, Bengali, Marathi as the **explanation language** (`EXPLAIN_LANGS` in `src/lib/data.ts`): Kai explains in it, because the AI writes those languages.
- But every **button and screen** is in English or Hindi only (`src/locales/en.ts`, `hi.ts`), so a Tamil speaker sees an English app.
- Plan: AI-draft phrase books for ta, te, bn, mr (same keys as `en.ts`), then **native speakers review** them before release; add fonts; check Kai's spoken explanations in those languages.

## 2. The problem today
- `src/lib/i18n.ts` `uiLangFor()` falls back to English for anything but `en`/`hi`.
- Fonts: only Noto Sans Devanagari is bundled (`@fontsource/noto-sans-devanagari`); Tamil, Telugu, Bengali scripts fall back to the phone's fonts (usually fine on Android, untested).
- Speech: the explanation voice (`vaidehi`) is a Hindi/English voice; whether Mithi speaks ta/te/bn/mr well is not verified.

## 3. What the user will see
- Choose "தமிழ்" in App language → every screen in Tamil; Kai's "In Tamil" help both written and spoken.

## 4. How it works
- Add `ta.ts`, `te.ts`, `bn.ts`, `mr.ts` typed `Record<keyof typeof en, string>` (a missing key is a build error), extend `UiLang` and `APP_LANGS`, extend `qa/v6-i18n.mjs` to all six.
- AI draft with a glossary of terms to keep in English (Bolo, Kai, XP, streak, CEFR, IELTS) and a "simple spoken style" rule, every line marked `// DRAFT`; reviewers change the file or a shared sheet.
- Layout check at 360 px for longer words (Tamil and Malayalam-like scripts run long).

## 5. Decisions the OWNER must make (questions with my recommended answer)
1. **Order?** Recommended: Marathi and Bengali first (closest to the Hindi work), then Tamil and Telugu.
2. **Who reviews, and paid?** Recommended: one paid native reviewer per language (about 1,000 short strings each); needs your yes and budget. Alternative: volunteer learners (slower, uneven).
3. **AI draft cost?** Small (one model run per language, a few rupees); uses the existing AI key — needs your yes as it is a paid service.
4. **Release rule?** Recommended: a language ships only after 100% review; until then it stays explanation-only (as today).
5. **Spoken explanations**: if Mithi cannot speak a language well, use text only or a paid TTS provider? Recommended: text only until tested.
6. **Fonts**: bundle Noto Sans Tamil/Telugu/Bengali (adds about 150-300 KB each to the app) or rely on phone fonts? Recommended: phone fonts first, test on 3 cheap Android phones.

## 6. Milestones (after the answers)
| # | Milestone | Files |
|---|---|---|
| M1 | i18n for six languages (types, picker, tests), switch `VITE_UI_LANGS` | `src/lib/i18n.ts`, `src/locales/index.ts`, `qa/v6-i18n.mjs` |
| M2 | AI drafts ta, te, bn, mr (marked DRAFT) | `src/locales/*.ts` |
| M3 | 360 px layout pass in each language | screens as found |
| M4 | Native review merged, release | locale files |

## 12. Dependencies
- FEAT-004 (Hindi pattern), Phase 2 Hindi work (do not start M1 while Phase 2 edits `en.ts`/`hi.ts`).

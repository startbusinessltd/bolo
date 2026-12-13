# App language consistency (Hindi and English)

Status: approved by the owner's task of 2026-12-13; in build.

## Problem
Hindi mode shows English in many places (and a few Hindi values hold English words). The app language was also tied to the tutor's explain language.

## Who is helped
Hindi-first learners who cannot comfortably read an English app; English users who should never see stray Hindi.

## Goals
1. Hindi mode shows Hindi, English mode shows English, on every screen, message and notification the app writes itself.
2. The app language is its own setting (`uiLang`), separate from the conversation language and the explain language.
3. It survives refresh, sign-out / sign-in and app restart, and follows the account.
4. A check in CI fails on a missing key, a missing Hindi line or text typed straight into a screen.

## Not in scope
Other app languages; translating what learners or other people write; lesson and exercise content in the language being learned; brand and person names; the admin and staff screens (English only).

## Design
- **One source:** phrase books in `app/src/locales/` (`en.ts`/`hi.ts`, `app-*.ts`, module books) read through `app/src/lib/i18n.ts`. No new library.
- **data.ts text:** kept in English (it is saved in history and sent to the tutor) and shown through `td()` (`app/src/lib/dataText.ts`).
- **Setting:** `uiLang` in the store. During setup it follows the explain language; when setup ends it is fixed. The app-language buttons change only `uiLang` (during setup, also the explain language).
- **Account:** `uiLang` is part of the saved account document (`user_data` in MySQL; no schema change).
- **Conflict rule:** the copy changed last wins. A choice made before signing in gives way to the account's saved choice. Signing out keeps the phone's choice.
- **Server:** requests carry `uiLang`; server text uses it, else the explain language, else English. Server error codes are translated on the phone.

## Success
`qa/i18n-check.mjs` passes; a walk through the main screens in both languages at 360 px shows no mixed text and no clipped text.

## Test plan
`qa/i18n-check.mjs`, existing qa suites, a headless browser walk in both languages, then a real Android phone and a native Hindi reader (owner).

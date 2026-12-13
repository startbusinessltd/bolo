# Language audit, 2026-12-13 (before the fixes)

Method: `app/qa/i18n-scan.mjs` (parses the source), plus two read-only reviews (server and Android; Hindi wording and mixed text). The app was not run for this audit.

## Already localized
- Sign-in and setup screens, live call (most of it), vision (camera), exchange screens, learning journey screens, growth screens.
- Phrase books: every key existed in both languages, with matching placeholders.
- API errors: the app keeps the error code and shows its own translated line.
- Reminders (`reminderText.ts`).

## Partly localized
- About 255 lines of text typed straight into 28 files (most in Home, Privacy, tutor parts, leaderboard, the error screen, Today's steps).
- Text from `data.ts` (games, role-plays, story, badges, plans, report reasons, tutor roles): English only, about 350 strings.
- Language names shown as "Spanish" inside Hindi screens; some dates and numbers in the phone's format.
- Hindi lines with English words (username, Privacy, Profile, cancel), mixed terms (अकाउंट/खाता, लेवल/स्तर, प्राइवेसी/निजता, Bolo/बोलो) and a few wrong or one-gender lines.
- `path.minOf` rendered "5 10 मिनट में से".

## Missing on the server
- Weekly plan titles, call topics, level-check result, final report summary, IELTS tips, tutor correction notes: no language given to the AI, or English forced.
- Parent consent, certificate check, friend invite and expired-link pages: English or mixed.
- Exchange topic cards: Hindi meanings shown in English mode.
- Journey lesson bank: about 6,800 of 8,900 English strings have no Hindi.

## Third party or outside this repo
- SMS wording is fixed in the Fast2SMS DLT template (one language).
- Android permission dialogs and the Play / UPI payment screens follow the phone's language.
- Privacy, terms and delete-account web pages are linked but not in this repository (not checked).
- AI replies can occasionally ignore the requested language.

## After the fixes (same day)

### How it works
- **Text:** phrase books in `app/src/locales/` (`en.ts`/`hi.ts`, `app-home.ts`, `app-play.ts`, `app-talk.ts`, and the module books), read through `app/src/lib/i18n.ts` (`t`, `t.plural`, `fmtNum`, `fmtDate`). No new library.
- **data.ts text** (games, role-plays, story, badges, plans, roles): shown with `td()` / `useLangName()` from `app/src/lib/dataText.ts`; Hindi in `app/src/locales/app-data.ts`. The English originals are still what is saved and sent to the tutor.
- **Setting:** `uiLang`, separate from the learning and explain languages. During setup it follows the explain language; afterwards the app-language buttons change only the app.
- **Account:** saved in `user_data` with the rest of the account document (no schema change). The copy changed last wins; a choice made before signing in gives way to the account; signing out keeps the phone's choice.
- **Server:** `server/applang.js` picks the request's `uiLang`, else the saved one, else Hindi if the explain language is Hindi, else English.
- **Checks:** `node qa/i18n-check.mjs` (same keys and holes in both languages, no empty Hindi, every data.ts line translated, no text typed into screens) and `node qa/i18n-walk.mjs --env-file <file>` (62 addresses in each language at 360 px).

### Test results
| Test | Result |
|---|---|
| `tsc --noEmit`, trial `vite build` | pass |
| `i18n-check` | 23 / 0 |
| `v6-i18n` | 180 / 0 |
| `v6-applang` (includes refresh, sign-out, sign-in on another phone, tutor languages untouched) | 66 / 0 |
| `v19-all`: 17 server scripts | all pass |
| `v19-all`: 4 screen scripts, both languages | 475 / 0 |
| `v7-path` 74/0, `v7-lesson` 80/0, `v7-week` 78/0, `v7-unittalk` 73/0, `v7-course-sync` 72/0, `v7-reminders` 128/0, `v7-consent` 128/0, `v7-age` 116/0, `v7-minors` 50/0 | pass |
| `v8-growth-ui` 104/0, `v8-phase2-ui` 89/0, `v8-growth-api` 77/0 | pass |
| `v6-honesty`, `v6-consent`, `v6-db`, `v6-ai`, `v6-erase-all`, `v6-notify`, `v6-userdata`, `v10-studio-sync`, `v11-billing`, `v12-consent`, `v13-grievance`, `v14-cost`, `v15-tokens` | pass |
| `v6-growth-ui` (admin screens, not changed by this work) | 6 fail: `/api/admin/age` answers 404 when the age gate is off (console error), and the "so far" week label check |
| Screen walk | no sideways overflow, no script errors |

Tests that switched language by setting the explain language were updated to set the app language (`v6-applang`, `v8-growth-ui`, four `v19-ui-*`). `v7-path` now closes the consent sheet that covered the screen.

**Not run:** `v4-*`, `v5-*` (need servers on reserved ports), `v7-age-ui`, `v8-offline` (ports in use), a real Android phone, Android app restart, real AI replies in Hindi.

### Still in one language (missing translation report)
- Journey lesson bank: about 6,800 of 8,900 English strings have no Hindi; some word meanings exist only in Hindi.
- Course unit titles / goals in places, A2 to B2 role-play texts, authored exchange topics and openers.
- On purpose: the language being learned (tutor lines, sample sentences, quiz content), names of people, voices and companies, learners' own words and usernames.
- Admin and staff screens: English only.
- AI may sometimes answer in the wrong language (not checked with a real model).
- Android permission dialogs and payment screens follow the phone; SMS text is fixed in the DLT template; privacy / terms / delete-account web pages are not in this repository.
- The new Hindi has not been read by a native-speaker reviewer.

### Files changed (under app/ unless noted)

`qa/camera-local.mjs`, `qa/i18n-check.mjs`, `qa/i18n-scan.mjs`, `qa/i18n-walk.mjs`, `qa/v19-exchange.mjs`, `qa/v19-ui-day.mjs`, `qa/v19-ui-exchange.mjs`, `qa/v19-ui-journey.mjs`, `qa/v19-ui-m6.mjs`, `qa/v6-applang.mjs`, `qa/v7-path.mjs`, `qa/v8-growth-ui.mjs`, `server/account.js`, `server/applang.js`, `server/community.js`, `server/growth/cert.js`, `server/growth/friends.js`, `server/growth/tracks.js`, `server/index.js`, `server/learning/exchange/hints.routes.js`, `server/learning/exchange/library.js`, `server/learning/exchange/profile.routes.js`, `server/learning/programs/report.js`, `server/learning/prompts.js`, `server/parent.js`, `server/progress.js`, `server/tutorprompt.js`, `server/userdata.js`, `src/components/PronWords.tsx`, `src/components/Safety.tsx`, `src/components/ui.tsx`, `src/lib/api.ts`, `src/lib/billing.ts`, `src/lib/course/feedback.ts`, `src/lib/course/path/a2.ts`, `src/lib/course/path/b1.ts`, `src/lib/course/path/b2.ts`, `src/lib/data.ts`, `src/lib/dataText.ts`, `src/lib/exchange-api.ts`, `src/lib/growth/api.ts`, `src/lib/growth/certImage.ts`, `src/lib/notify.ts`, `src/lib/reminderText.ts`, `src/lib/rtc.ts`, `src/lib/store.ts`, `src/lib/studio/reading.ts`, `src/lib/voice.ts`, `src/locales/app-data.ts`, `src/locales/app-home.ts`, `src/locales/app-play.ts`, `src/locales/app-talk.ts`, `src/locales/en.ts`, `src/locales/engage.ts`, `src/locales/exchange.ts`, `src/locales/growth.ts`, `src/locales/hi.ts`, `src/locales/learning-day.ts`, `src/locales/learning.ts`, `src/locales/vision.ts`, `src/native.ts`, `src/screens/Assessment.tsx`, `src/screens/CallLobby.tsx`, `src/screens/CallRoom.tsx`, `src/screens/Celebration.tsx`, `src/screens/CompanionProfile.tsx`, `src/screens/CompanionSelect.tsx`, `src/screens/Explore.tsx`, `src/screens/Galaxy.tsx`, `src/screens/GameArena.tsx`, `src/screens/Games.tsx`, `src/screens/Goal.tsx`, `src/screens/Home.tsx`, `src/screens/IncomingCall.tsx`, `src/screens/LanguagePick.tsx`, `src/screens/Leaderboard.tsx`, `src/screens/LearnPath.tsx`, `src/screens/LearningDna.tsx`, `src/screens/Lesson.tsx`, `src/screens/Live.tsx`, `src/screens/Login.tsx`, `src/screens/Membership.tsx`, `src/screens/Permission.tsx`, `src/screens/Plan.tsx`, `src/screens/Privacy.tsx`, `src/screens/Profile.tsx`, `src/screens/Progress.tsx`, `src/screens/Quiz.tsx`, `src/screens/Recap.tsx`, `src/screens/Rewards.tsx`, `src/screens/ScenarioBrief.tsx`, `src/screens/Settings.tsx`, `src/screens/Splash.tsx`, `src/screens/Story.tsx`, `src/screens/Timeline.tsx`, `src/screens/Tutor.tsx`, `src/screens/UnitTalk.tsx`, `src/screens/Vocab.tsx`, `src/screens/VoiceSelect.tsx`, `src/screens/Welcome.tsx`, `src/screens/exchange/CallOverlay.tsx`, `src/screens/exchange/parts.tsx`, `src/screens/journey/reward-bits.tsx`, `src/screens/parts/CallParts.tsx`, `src/screens/parts/CoreExplainSheet.tsx`, `src/screens/parts/ExploreGames.tsx`, `src/screens/parts/ExploreParts.tsx`, `src/screens/parts/ExploreStoryPlayer.tsx`, `src/screens/parts/LessonSteps.tsx`, `src/screens/parts/LoopCard.tsx`, `src/screens/parts/OfflineCard.tsx`, `src/screens/parts/PathParts.tsx`, `src/screens/parts/ProgressCharts.tsx`, `src/screens/parts/ProgressHold.tsx`, `src/screens/parts/QuizKit.tsx`, `src/screens/parts/QuizResult.tsx`, `src/screens/parts/QuizVoice.tsx`, `src/screens/parts/TutorParts.tsx`, `src/screens/studio/Dictionary.tsx`, `src/screens/studio/GrammarLab.tsx`, `src/screens/studio/ReadingLab.tsx`, `src/screens/studio/WritingCoach.tsx`

Also: `.github/workflows/ci.yml`, `app/CHANGELOG.md`, `docs/CODE-MAP.md`, `docs/prd/app-language-consistency.md`, this report. `qa/camera-local.mjs` changed only to switch the day courses on in the local test app.

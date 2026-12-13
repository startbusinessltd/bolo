# Smart Camera Vision - Implementation Plan (first release)

**PRD:** `smart-camera-vision.md` (Essential scope approved 2026-12-12).
**Status:** Plan ready. No code written yet.

**आसान भाषा में (Hinglish):** Sabse pehle test (Phase 0): aapki photos par dekhenge ki Gemma 4 kitna sahi hai. Result aapko theek lage tabhi app me jodenge. Har step ek-ek karke banega aur switch `VISION_ON=0` rahega, yaani users ko kuch nahi dikhega.

## Phase 0 - Proof test (before any app change)

### What the owner does
1. Create a free Cloudflare account.
2. Create an API token with **Workers AI** permission only.
3. Put these two lines in `app/.env` yourself. Do not paste the token in chat.
   - `CF_ACCOUNT_ID=...`
   - `CF_AI_TOKEN=...`
4. Put about 100 photos of objects in `C:\Users\ankit\Documents\bolo-vision-test-photos`.
   No people, faces, ID cards, bank cards or explicit pictures. No need to rename them.

The free allowance (10,000 Neurons a day) should cover one run. This is an estimate.

### What gets built
One test script, `app/qa/vision-proof.mjs`. It is not part of the app. It sends each photo to Gemma 4 and writes a report page: photo, names, parts, boxes, Hindi meaning, time and tokens. The owner ticks right or wrong.

**Built 2026-12-12.** Run from `app/`: `node qa/vision-proof.mjs` (needs Python with Pillow). Report: `bolo-vision-test-photos\report\report.html`.
Optional `refuse` subfolder: harmless photos that should be blocked (a fake form with made-up details, a drawing of a person). Never real ID cards, never explicit pictures.

### Questions it answers
- Does the OpenAI-style endpoint accept the photo, or is `/ai/run` needed?
- Are boxes `[y1, x1, y2, x2]` on 0 to 1000 on Cloudflare too?
- How many tokens and Neurons does one photo really use?
- How fast is it, and can thinking be switched off?
- Are names, parts and Hindi meanings good enough?

### Gate
Main object correct 85% or more, parts 70% or more, boxes 70% or more (proposed). If boxes fail, the first release ships without boxes. If names fail, stop and choose again.

## Contract (version 1)
Shapes and errors are in PRD sections 8 and 9A. Rules that must always hold:
1. No photo is stored or logged on the server.
2. Any `safety` value other than `ok`, or a missing one, returns no names.
3. A failed provider call is refunded. A blocked photo is not refunded.
4. Vision never falls back to a text model or to another company.
5. New fields are added; existing ones do not change.
6. With `VISION_ON=0` every vision route answers 404.

## Milestones (build one after another)

| # | Milestone | Files | Done when |
|---|---|---|---|
| 1 | `vision` AI task and Cloudflare adapter | `server/ai/config.js`, `server/learning/vision/adapters/cloudflare.js`, `.env.example` | Tests with a fake Cloudflare server pass; no text-model fallback |
| 2 | Safety block and strikes | `vision.routes.js`, `vision/strikes.js`, migration 044, `learning/erase.js`, account export | Every `safety` value tested; pause after 3 blocks |
| 3 | Consent and privacy wording | `Camera.tsx`, `locales/vision.ts`, `PrivacyNotice.tsx` and its texts, `consentlog.js`, `account.js` if needed | New consent asked again; Cloudflare named |
| 4 | Explanations and parts (server) | `vision/lessons.js`, `vision.routes.js`, migration 007 | Second request for a word makes no AI call |
| 5 | Questions (server) | `vision/ask.js`, `vision.routes.js`, `billing.js`, `usage.js`, migrations 042 and 043 | Limits, refunds and filters tested |
| 6 | New result screen and Ask sheet | `ResultView.tsx`, `AskSheet.tsx` (new), `lib/vision/api.ts`, `locales/vision.ts` | English and Hindi checked in a browser |
| 7 | Speaking practice and Tutor hand-off | `ResultView.tsx`, `Live.tsx` | Tutor opens with the object; normal calls unchanged |
| 8 | Admin counts, docs, release checks | admin files, `CHANGELOG.md`, `DEPLOY.md`, `CODE-MAP.md` | Full test set and a real Android phone check |

**Milestone 1 done 2026-12-12.** The OpenAI-style endpoint (`/ai/v1/chat/completions`) accepts the photo, so `/ai/run` is not needed. Checked with a fake Cloudflare and two real calls. Build started before the full 100-photo test (owner's choice); that test is still needed before release.

**Milestone 2 done 2026-12-12.** Safety block, strikes, pause, unblock tool, migration 044, messages (en, hi). Block records other than `child` are deleted after 90 days (so "again" means within 90 days). `child` means only a nude or sexual image of a child; an ordinary photo of a child is `person`. Not built here: "Wrong block?" as its own button (the message links to the grievance screen) and admin block counts (milestone 8).

**Milestone 3 done 2026-12-12.** Consent on the server with withdraw, Privacy Notice 1.1. Still for the owner before release: legal check of the wording, the same facts in the public privacy policy page and in the Play Data safety form.

**Milestone 4 done 2026-12-12.** One change from the PRD: part explanations do not come with the scan (`partInfo`), because that makes scans slower and can cut off the reply. The lesson request takes `parts` and answers `partLinks[{name, meaning, job}]`, stored per word. A new lesson counts one `other` use (Free 20 a day, shared with other helpers). Checked with a fake text AI only: this computer has no Groq key, so real lesson quality is not checked.

**Milestone 5 done 2026-12-12.** One change from the PRD: a question is accepted only for a photo the scan has passed (server keeps a hash in memory for 6 hours; after a restart the learner scans again). Asking the model for a second safety decision with each question refused ordinary photos of things as `person`. Real check on 9 object photos: 8 answered in 4 to 14 s, 1 timed out at 23 s.

**Milestone 6 done 2026-12-12.** Checked in headless Chrome at 360 px with fake AI, English and Hindi. Not checked: a real phone, the microphone in the question sheet, spoken audio. "Practise with Tutor" comes in milestone 7.

**Milestone 7 done 2026-12-12.** Checked in headless Chrome with a fake microphone and fake AI: word marks, grammar correction, and the tutor's model receiving the object note. Not checked: a real phone and microphone, real Groq quality for the correction and the tutor. "Practise with Tutor" shows only when the practice language is English.

**Milestone 8, 2026-12-12:** admin counts and docs done. Not done: the real Android phone check and the 100-photo test. See `smart-camera-vision-release.md`.

Shared files (`vision.routes.js`, `locales/vision.ts`, `ResultView.tsx`) have one writer at a time, so these milestones run in order.

## Test plan
- Extend `app/qa/v19-vision.mjs` with each milestone. Own port, temporary data folder, test database only.
- No real Cloudflare calls in automated tests. No explicit images.
- Real browser after milestones 3, 6 and 7. Real Android phone before release.
- Cannot be checked here: real-phone camera (until tried), live server, how well real adult images are blocked.

## Before building
- The project has many uncommitted changes. Saving them in git first is recommended, so this feature stays separate. This happens only if the owner asks.
- Still open: daily limits, strike rule, $5 Workers Paid before beta, legal advice (PRD, "Decisions needed").

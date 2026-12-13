# Smart Camera Vision - PRD

**Status:** First-release (Essential) scope approved by the owner on 2026-12-12. No code is changed by this document.
**Plan:** `smart-camera-vision-plan.md`
**Date:** 2026-12-12
**AI provider (preferred):** Cloudflare Workers AI, `@cf/google/gemma-4-26b-a4b-it`
**Replaces when approved:** the model choice in `camera-learning.md` (Gemini) and the "no provider" state of `smart-vision-learning.md`. Their privacy rules stay. Those files are not edited.

Labels used below: **Essential** (first release), **Advanced** (second release), **Future**.
"Exists" means it is already in the code. "New" means it must be built. "Not verified" means nobody has proved it yet.

---

## 1. Product overview and objectives

The learner takes a photo of things around them. Bolo names the objects and their visible parts, explains them, answers questions by text or voice, and turns them into speaking practice and revision.

**Problem.** Textbook words are easy to forget. Words for things you use every day are remembered better, and you can practise them at once.

**Who it helps.** Adult (18+) students and job seekers learning English first. All 16 languages stay.

**Objectives**
1. Any everyday object can be asked about. There is no fixed object list.
2. Every scan leads to learning: hear it, say it, use it, revise it.
3. Be honest. Say "not sure" when unsure. Never invent a detection.
4. Keep photos private. Never store or log them on the server.
5. Keep the cost low and capped.

**Proposed success numbers** (to be confirmed by the owner)

| Measure | Proposed target |
|---|---|
| Learners who save at least 1 word after a scan | 50% or more |
| Scans followed by a speaking try or a question | 35% or more |
| Scans reported as "wrong object" | under 10% |
| Time from photo to result, 95 of 100 scans | 8 seconds or less |

**Not in scope:** recognising people or faces, medical or safety advice, plant or food safety verdicts, child accounts, live video in the first release.

---

## 2. What exists today (checked in code, 2026-12-12)

About half of the feature is already built. The vision model is the main missing piece.

| Area | What exists | File |
|---|---|---|
| Camera and gallery | Open camera, take photo, choose photo, permission denied screen | `app/src/screens/vision/Camera.tsx` |
| Photo preparation | Resize to 1280 px, JPEG up to 1 MB, location data removed | `app/src/lib/vision/image.ts` |
| Upload checks | Type, size, real JPEG check, memory only | `app/server/learning/vision/validate-image.js` |
| Scan route | Sign-in, 18+, rate limit, daily limit, 25 s timeout, refund on failure | `app/server/learning/vision/vision.routes.js` |
| Provider plug | `analyze(buffer, {lang, explain})`; state is PENDING | `app/server/learning/vision/adapter.js` |
| Result screen | Boxes on photo, tap to select, up to 12 objects, meaning, parts, example, "not sure" mark | `app/src/screens/vision/ResultView.tsx` |
| Learning | Save word, 3 sentence levels, sentence builder, small quiz, "describe it" (text or mic) | `ResultView.tsx`, `app/src/lib/vision/lessons.ts` |
| History | Up to 200 object words on the phone, daily object mission | `app/src/lib/vision/api.ts`, `ObjectLibrary.tsx` |
| Saved words and revision | Vocabulary with spaced review (FSRS), 300 cards, synced | `app/src/lib/store.ts`, `app/src/lib/srs.ts` |
| Voice | Speech to text, text to speech, word-level "how clearly you were heard" score | `/api/stt`, `/api/tts`, `app/server/pron.js` |
| Tutor | Voice conversation with corrections; takes a `context` of up to 1,500 characters | `app/src/screens/Live.tsx`, `app/server/tutorprompt.js` |
| AI gateway | Timeouts, circuit breaker, token events, provider settings by environment | `app/server/ai/` |
| Limits and cost | `DAILY_VISION` 10, `FREE_DAILY_VISION` 3, budget stop, admin totals | `app/server/billing.js`, `usage.js` |
| Switch | `VISION_ON` (off by default), Explore tile, day-card button | `app/server/learning/gate.js` |
| Tests | Vision server tests with a test-only fake provider | `app/qa/v19-vision.mjs` |

**Gaps found**
- No real vision provider.
- No explanation of purpose, uses or working.
- Parts are names only: no meaning, function or position.
- No questions about the photo.
- "Describe it" only checks that the word is in the sentence. It is not grammar correction.
- Consent text says "an analysis service". It does not name Cloudflare.
- The Privacy Notice has no photo entry and no Cloudflare entry (`app/src/screens/PrivacyNotice.tsx`).
- The AI gateway has no `vision` task. An unknown task falls back to `chat`, which would send a photo to a text model. This must be fixed first.
- Sentence levels work only when the learning language is English.
- Vision screen text is English and Hindi only.
- Nothing has been checked on a real Android phone.

---

## 3. Users, journeys and use cases

**Journey A - Discover (Essential)**
Explore > Smart Vision > agree (first time) > Camera or Gallery > labels on photo > tap "fan" > hear it > read what it does > Save.

**Journey B - Ask (Essential)**
Result > tap "Ask about this" > type or speak "इसका blade क्यों घूमता है?" > short answer in simple English with a Hindi line > hear it > ask again.

**Journey C - Speak (Essential)**
Result > "Say it" > learner says "This is a ceiling fan" > unclear words are marked > try again > one grammar correction if needed.

**Journey D - Talk with Tutor (Essential)**
Result > "Practise with Tutor" > voice call starts already knowing the object. The photo is not sent to the tutor.

**Journey E - Revise (Essential)**
Next day > saved words come up in the normal Practice review.

**Journey F - Compare (Advanced)**
Scan a cup > "Compare" > scan a glass > "A cup has a handle, but a glass does not."

| Use case | Example |
|---|---|
| Home words | pressure cooker, switch board, mixer |
| Study and office | stapler, projector, router |
| Job preparation | tools of a shop, clinic reception or workshop |
| Travel and street | helmet, auto rickshaw, signboard |

---

## 4. Feature specifications

### 4.1 Essential (first release)

| ID | Feature | Behaviour | State |
|---|---|---|---|
| E1 | Capture and gallery | As built. Add a one-line tip: "Keep the object big and in good light." | Exists |
| E2 | Open recognition | Gemma 4 names what it sees. No fixed list. Each object has a name, a broad category and a confidence word. | New adapter |
| E3 | Select an object | Tap a box or a card. Up to 12 objects (server limit). Without a box, the card list still works. | Exists |
| E4 | Explanation card | What it is, what it is for, common uses, key features, how it works. Simple English plus the explain language. Loaded only when the learner opens it. | New |
| E5 | Visible parts | Up to 8 parts with name, meaning and job, and how they connect. Only parts that are visible in the photo. | Extend |
| E6 | Ask about it | Text or voice questions about the selected object and photo. Keeps the object and recent turns. | New |
| E7 | Speak and correct | Hear the word, say a word or sentence, see unclear words, get one short correction. | Reuse |
| E8 | Save, quiz, revise, history | Save word to vocabulary, quiz, spaced review, object list. | Exists |
| E9 | Safety and control | Consent, limits, refusal of people and documents, "Wrong object" button, kill switch. | Extend |
| E10 | Practise with Tutor | Starts the voice tutor with a short object note. | New, small |
| E11 | Dirty photo protection | Block, strike and pause as in section 9A. Phone-side check is optional. | New |

### 4.2 Advanced (second release)

| ID | Feature | Learning value | Condition |
|---|---|---|---|
| A1 | Highlight a part on the photo | Links the word to the exact place, which aids memory | Box accuracy must pass the test |
| A2 | Close-up part scan | Small parts need a closer photo; teaches detail words | Same adapter |
| A3 | Compare two objects | Practises "bigger than", "both", "but": grammar that single words do not teach | Two images per call; test first |
| A4 | Mini lesson from a scan | 3 words, 2 sentences, 1 speaking task from the learner's own room | After E4 is stable |
| A5 | Smart revision and history in account | "Show me your fan again": review from real life; keeps history on a new phone | New table |
| A6 | Guided exploration | The app asks "Can you find the switch?" and the learner answers aloud: active recall | Uses E6 and E7 |

### 4.3 Future
- Live camera exploration (frame by frame). High cost and battery use; needs an on-device first step.
- Offline rough labels on the phone (ML Kit). It names broad categories only, not every object or part. Needs a new Android plugin and owner approval.
- Exact outlines of parts (segmentation). Needs a separate model and more work.
- Offline word packs, more screen languages, AR labels.

---

## 5. Functional and non-functional requirements

### Functional
- FR1. Only signed-in adults (18+, decided by the server) can use it.
- FR2. Nothing is uploaded before consent, or while the provider is not ready.
- FR3. The server returns only fields named in this contract, cut to size.
- FR4. Object and part names come back in the learning language; meanings in the explain language.
- FR5. If the model is unsure, the card says "Not sure" and suggests a closer photo.
- FR6. People, faces, ID cards, bank cards, private screens and unsafe content are refused with a clear message.
- FR7. A failed call never uses up the learner's limit.
- FR8. The learner can report a wrong result.
- FR9. The photo is dropped on the phone when the learner leaves the screen or takes a new one.
- FR10. All normal tutor conversations stay on Groq, unchanged.

### Follow-up questions and "unlimited context"
Truly unlimited context is not possible at a controlled cost. The proposal:
- Every question carries: the object note, the photo, the last 8 turns (each up to 600 characters).
- Older turns drop off. The object note stays, so the topic is not lost.
- Limits (proposed): 10 questions per scan; 30 per day for Pro, 8 per day for Free. Change by environment settings.
- The server keeps no conversation. The phone holds it until the screen is closed.

### Non-functional
| Area | Requirement (proposed) |
|---|---|
| Speed | Scan 8 s or less and answer 6 s or less for 95 of 100. Not verified. |
| Timeouts | Server 25 s, phone 45 s (as today) |
| Size | JPEG up to 1 MB, longest side 1280 px |
| Availability | If vision is down, the rest of Bolo works |
| Accessibility | 44 px touch targets, labels for screen readers, boxes are not the only way to select |
| Network | Clear "offline" message; no retry loops |
| Language | All new text in English and Hindi |

---

## 6. UI and screen flow

```
Explore tile / day-card button
        |
        v
   [Consent, first time]  -->  Not now: go back
        |
        v
   [Capture]  Open camera | Choose photo | My objects
        |
        v
   [Working]  Getting ready -> Looking at your photo
        |
        v
   [Result]   photo with numbered labels
              selected object card:
                name, meaning, speaker button
                [Say it]  [Ask about this]  [Save]
              tabs below the card:
                About | Parts | Practice
        |                    |
        v                    v
   [Ask sheet]          [Practise with Tutor] -> voice call
   chat bubbles, mic,
   text box, "7 of 10 left"
```

**Recommendations**
- One selected object at a time. The current result screen shows every block for every object and will get too long with new content.
- Three tabs: **About** (E4), **Parts** (E5), **Practice** (builder, quiz, describe). Reuse the existing `Segmented`, `Card`, `Chip` and `Button` parts.
- Ask opens as a bottom sheet, so the photo stays visible.
- Start with 3 ready questions: "What is it used for?", "How does it work?", "Use it in a sentence."
- Voice first: the mic is the large button, typing is optional.
- Show remaining questions and scans in plain words.
- A "Wrong object?" link under each card.

---

## 7. AI architecture and data flow

### Who does what
| Job | Service | Reason |
|---|---|---|
| Find and name objects and parts | Cloudflare Gemma 4 | Needs to see the photo |
| Questions about the photo | Cloudflare Gemma 4 | Needs to see the photo |
| General explanation text for a word (cached) | Existing `explain` task (Groq gpt-oss-20b) | No photo needed; cheaper and reused |
| Normal tutor conversation | Existing Groq (unchanged) | Already works |
| Speech to text, text to speech | Existing | Already works |

### Data flow
```
Phone: photo -> resize, remove location -> JPEG (stays in phone memory)
  |
  v
Bolo server: sign-in -> 18+ -> limits -> file check -> provider ready?
  |
  v
Cloudflare Gemma 4 (server-to-server, key on server only)
  |
  v
Server: parse JSON -> clean and cut -> safety check -> answer. Photo dropped.
  |
  v
Phone: labels -> card -> words saved (normal synced vocabulary)

Explanation:  name -> word_lessons cache? yes: use | no: Groq writes once -> saved
Question:     photo + object note + recent turns -> Gemma -> reply -> speak
Tutor:        object note only (text) -> Groq tutor (unchanged)
```

### Keeping conversation continuity with the Tutor
- "Practise with Tutor" passes an **object note** to the call screen through app navigation state, not the web address.
- Example: `The learner scanned: ceiling fan (parts: blade, motor, rod). They asked: how does it work. Start by asking them to describe it.`
- `Live.tsx` already builds `context` once per call. The note is added there, within 1,500 characters.
- To check: beginner mode builds its prompt differently (`tutorprompt.js`), so the note must be tested there.
- The tutor cannot see the photo. It must not claim it can.

### Model facts (official pages, checked 2026-12-12)
| Fact | Value | Source |
|---|---|---|
| Vision input | Yes (`image_url` content part) | Cloudflare model page |
| Context window | 256,000 tokens | Cloudflare model page |
| Thinking mode | **On by default**; turn off with `chat_template_kwargs.enable_thinking=false` | Cloudflare input schema |
| Structured output | `response_format` with `json_schema` | Cloudflare input schema |
| Endpoints | `/ai/run/{model}` and OpenAI-style `/ai/v1/chat/completions` | Cloudflare docs |
| Object boxes | `[y1, x1, y2, x2]` on a 0 to 1000 grid. This is the same as Bolo's contract. | Google Gemma vision docs |
| Image detail levels | 70, 140, 280, 560, 1120 image tokens | Google model card |
| Rate limit | 300 requests per minute (text generation, unless a paid-only model) | Cloudflare limits page |
| Training on our data | No | Cloudflare data usage page |
| Retention | Not kept after processing, with stated exceptions (logging, AI Gateway, storage products) | Cloudflare data usage page |

**Not stated or not verified - must be measured before building (Phase 0)**
- Image size and format limits; whether a base64 data URL is accepted on both endpoints.
- How many tokens one photo costs on Cloudflare, and whether the detail level can be set.
- Whether Cloudflare returns boxes in the same way as Google describes.
- Whether thinking tokens are billed.
- Where data is processed.
- Accuracy on Indian household objects and parts, Hindi meanings, and speed.

### Accuracy expectations
- A general model can name many things, but it can be wrong with confidence.
- Small, hidden, similar or unusual parts are the weakest point.
- Boxes are estimates, good enough for labels, not for exact outlines.
- A separate detector is **not** proposed now. Add one only if Phase 0 shows box quality is poor. Segmentation is needed only for exact outlines.

### Request settings (starting point, to be tuned in Phase 0)
Image before text; thinking off; low temperature; fixed JSON schema; output cap about 1,200 tokens for a scan and 400 for an answer. Text in the photo is data, never an instruction.

### Fallback
No automatic fallback to another vision provider in the first release. Sending a photo to a new company needs its own privacy review. If Cloudflare fails, the app says so and refunds the use. The adapter allows another provider later.

---

## 8. Database and API requirements

### Database (MySQL)
| Change | Release | Notes |
|---|---|---|
| `007_create_word_lessons.sql` (number already reserved) | Essential | Shared word explanations. No user or photo data. |
| `042`, `043`: add `visionask` count to `usage_daily` and `usage_totals` | Essential | Separate limit and cost tracking for questions |
| `044_create_vision_blocks.sql` | Essential | `mobile`, `category`, `at`. No photo, no text. Included in account erase and export. |
| `045_create_vision_history.sql` | Advanced | Per user words only. Must be added to account erase and export. |

```sql
CREATE TABLE word_lessons (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  learn_lang   VARCHAR(8)  CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  explain_lang VARCHAR(8)  CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  word_key     VARCHAR(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  category     VARCHAR(40) CHARACTER SET ascii NOT NULL DEFAULT '',
  lesson       TEXT NOT NULL,
  model        VARCHAR(64) CHARACTER SET ascii NOT NULL,
  version      SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  wrong_count  INT UNSIGNED NOT NULL DEFAULT 0,
  created_at   DATETIME(3) NOT NULL,
  updated_at   DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_word_lessons (learn_lang, explain_lang, word_key, category, version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`category` stops mix-ups such as computer mouse and animal mouse.

```sql
-- Advanced release
CREATE TABLE vision_history (
  mobile    VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  lang      VARCHAR(8)  CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  word_key  VARCHAR(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  scans     INT UNSIGNED NOT NULL DEFAULT 1,
  first_at  DATETIME(3) NOT NULL,
  last_at   DATETIME(3) NOT NULL,
  PRIMARY KEY (mobile, lang, word_key),
  KEY ix_vh_last (mobile, last_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
Learning progress uses the existing `learner_signals` (`vision_scan`, counts only) and vocabulary review.

### API
All routes: sign-in, 18+, per-minute limit, `Cache-Control: no-store`.

| Route | Release | Request | Response | Errors |
|---|---|---|---|---|
| `GET /api/vision/status` (exists) | E | none | state, limits, **new:** questions left | 401, 403, 404 |
| `POST /api/vision/scan` (exists) | E | raw JPEG; `lang`, `explain` | `objects[{name, category, meanings, box, confidence, parts[], partInfo[], example}]`, `scene`, **new** `refused` (`adult`, `child`, `violence`, `person`, `document`, `paused`) | 400, 413, 415, 429, 502, 503 |
| `POST /api/vision/lessons` (reserved) | E | `{name, category, lang, explain}` | `{lesson:{what, purpose, uses[], features[], working, partLinks[]}}` | 400, 429, 502 |
| `POST /api/vision/ask` | E | `{image, object, part?, question, history[], lang, explain}` | `{reply, explainLine?, say?, suggestions[]}` | 400, 413, 429, 502, 503 |
| `POST /api/vision/wrong` (reserved) | E | `{name, category, lang}` | `{ok:true}` | 400, 429 |
| `POST /api/vision/parts` | A | image + object | `parts[{name, meaning, box}]` | as scan |
| `POST /api/vision/compare` | A | two images | names, same, different, sentences | as scan |

Rules:
- `partInfo` is added next to `parts`, so the current app keeps working.
- Voice questions use the existing `/api/stt` first; the text goes to `ask`. Audio is handled as it is today.
- `ask` sends the photo as base64 in the JSON body (inside the current 2 MB limit). The body must never be logged.
- Nothing personal goes in the web address.

### Server settings
`VISION_ON`, `VISION_PROVIDER=cloudflare`, Cloudflare account id and API token (server only), model name, `DAILY_VISION`, `FREE_DAILY_VISION`, `DAILY_VISION_ASK`, `FREE_DAILY_VISION_ASK`, `AI_COST_VISION_INR` (change the 0.23 placeholder to about 0.05 after measuring).

### Files to add or change (for planning only)
New: `server/learning/vision/adapters/cloudflare.js`, lesson and ask handlers, three migrations, Ask sheet component.
Change: `server/ai/config.js` (add task `vision`, no fallback), `vision.routes.js`, `ResultView.tsx`, `Live.tsx` (read object note), `src/locales/vision.ts`, `PrivacyNotice.tsx`, `billing.js`, `usage.js`, `.env.example`, `qa/v19-vision.mjs`.

---

## 9. Privacy and security

- The photo is never written to disk, database, cache or log on the Bolo server.
- Location and camera data are removed on the phone before upload (exists).
- Consent is asked before the first photo. It must now name **Cloudflare**, say questions send the photo again, and ask again (new consent version). Recommended: record it in the server consent log as purpose `vision`.
- Add Cloudflare and "photo" to the Privacy Notice.
- Cloudflare AI Gateway logging and caching stay **off**.
- The API token lives only in server settings, with Workers AI permission only. It is never in the app or in git. It must be hidden from error text.
- Refuse people, faces, identity documents, bank cards and private screens. This relies on the model, so it is not a perfect filter. The photo still reaches Cloudflare for that check.
- Treat text seen in a photo, and the learner's question, as untrusted. Fixed system prompt; no tools; output must match the schema.
- Run the existing moderation checks before showing answers or saving to the shared word cache.
- No safety verdicts ("is this safe to eat or touch"). Give a short caution instead.
- Account deletion and export must include any new per-user table.
- Before launch: the owner gets a legal check of the privacy wording (Indian DPDP law). This document is not legal advice.

---

### 9A. Dirty or harmful photos

**आसान भाषा में (Hinglish):** Koi ashleel ya galat photo scan kare to Bolo uska koi naam ya jawab nahi dikhayega, photo save nahi karega, aur baar-baar karne par camera kuch time ke liye band kar dega. 100% pakadna possible nahi hai.

#### What is blocked
| Type | Examples | What happens |
|---|---|---|
| Adult / obscene | nudity, sexual acts, sexual toys | Blocked and counted |
| Child sexual content | any sexual image of a child | Blocked and counted as **serious**; camera stops for that account at once |
| Violence or gore | injuries, blood, dead bodies | Blocked and counted |
| People and faces | selfies, group photos | Polite refusal, not counted as a strike |
| Private documents | ID card, bank card, private screen | Polite refusal, not counted as a strike |

Normal things are allowed, such as clothes on a hanger, a statue or a textbook body diagram. The model can still get these wrong.

#### Six layers
1. **Warn first.** Only 18+ users. The consent screen says in plain words that dirty or harmful photos are not allowed.
2. **Check on the phone (optional, decide after Phase 0).** A small on-phone model can stop a photo before it leaves the phone. It makes the app bigger and needs a new package, so the owner must approve it.
3. **Check on the server (main layer).** Gemma 4 must first answer with `safety`: `ok`, `adult`, `child`, `violence`, `person` or `document`. If it is not `ok`, the server drops every name and part and sends only the reason. A missing or unknown `safety` value is treated as blocked.
4. **Check questions and answers.** The same rule runs on every question about a photo. The existing text filter also checks questions and answers.
5. **Strikes.** 3 blocked photos in one day: camera off for 24 hours. It happens again: off for 7 days. Child content: off at once until a person at Bolo decides.
6. **Control.** "Wrong block?" button, block counts on the admin page, and the `VISION_ON=0` switch.

#### What we keep
- Only: how many times, which type, and when, in a small new table `vision_blocks`. The existing `learner_signals` table is not used, because a learner can switch those signals off and that would also switch off the strikes.
- Never: the photo, a copy, a thumbnail or a description of it.

#### Limits (be honest)
- Some bad photos will get through. Some normal photos will be blocked (swimwear, statues, medical pictures, clothing ads).
- Cartoons, drawings, blurry photos and photos of a screen are harder to judge.
- A changed app can skip the phone check, so the server check is always needed.
- At the server check, the photo has already reached Cloudflare.
- Gemma 4 is a general model, not a special safety filter. Its blocking has **not been tested**.
- Because photos are not saved, nobody can look later to confirm a block.

#### Testing safely
- Do **not** collect or create explicit photos for testing, and never any image of a child of this kind.
- Test the automated flow with a fake provider that returns each `safety` value.
- Test false blocks with safe pictures: swimwear on a hanger, statues, body diagrams.
- How well real adult images are blocked stays **unverified** until a lawful testing method is agreed.

#### Legal
Child sexual content can carry legal duties in India (POCSO Act, IT Act), including reporting. **Get a lawyer's advice before launch.** This document is not legal advice.

---

## 10. Errors and fallback

| Situation | What the learner sees | System action |
|---|---|---|
| Camera permission denied | How to allow it; "Choose photo" works | none |
| No camera | Choose photo | none |
| Offline | "No internet. Try again." | nothing charged |
| Photo unreadable or too big | "Take the photo again." | nothing charged |
| Nothing found | "I could not find an object. Move closer." | counts as a scan (the model ran) |
| Low confidence | "Not sure" on the card | suggest close-up |
| People or documents | "Please photograph objects only." | no names, no save |
| Dirty or harmful photo | "This photo is not allowed." | no names, not saved, strike counted |
| Camera paused for strikes | "Camera is paused. Try again later." | no call made |
| Cloudflare busy (429, code 3040) | "Busy. Try again in a moment." | 1 retry, then refund |
| Free daily allowance used up (429, code 3036) | "Camera is resting today." | refund; alert the admin |
| Timeout (25 s) | "Could not read the photo." | refund |
| Answer not valid JSON | same as above | one parse repair, then refund |
| Daily limit reached | "Come back tomorrow." | no call made |
| Explanation text fails | Name and meaning still shown; "Retry" | no cache entry |
| Voice not heard | "I did not catch that." Type instead | none |
| Provider switched off | PENDING card (exists) | nothing uploaded |

---

## 11. Cost and scalability

### Prices (official, checked 2026-12-12)
- Gemma 4: $0.10 per million input tokens, $0.30 per million output tokens.
- In Neurons: 9,091 per million input, 27,273 per million output.
- Free: 10,000 Neurons per day, reset at 00:00 UTC. On the free plan, calls **fail** after that.
- Above that: $0.011 per 1,000 Neurons, needs Workers Paid ($5 per month, checked in the earlier audit).

### Estimated use per call (assumption, not measured)
| Call | Input / output tokens | Neurons | Cost (₹93 = $1) |
|---|---|---|---|
| Scan, light | 900 / 500 | 22 | ₹0.02 |
| Scan, typical | 1,200 / 700 | 30 | ₹0.03 |
| Scan, heavy | 2,000 / 1,200 | 51 | ₹0.05 |
| Question, typical | 1,500 / 250 | 21 | ₹0.02 |

The free allowance is about 330 typical scans a day, if there are no questions.

### Who scans how much (assumption)
| Group | Share of users | Scans per month | Questions per scan |
|---|---|---|---|
| Never use it | 40% | 0 | 0 |
| Light | 35% | 5 | 1 |
| Regular | 20% | 30 | 2 |
| Heavy | 5% | 150 | 3 |

Average: about 15 scans and 36 questions per user per month.

### Cloudflare cost per month
| Users | Low use | Expected | High use |
|---|---|---|---|
| 100 | ₹0 | ₹0 | ₹1,000 |
| 1,000 | ₹0 | ₹1,385 | ₹8,600 |
| 10,000 | ₹1,900 | ₹12,400 | ₹84,400 |

- Low: every user 5 scans and 5 questions, light size.
- Expected: the mix above, typical size.
- High: every user 60 scans and 150 questions, heavy size.
- Includes the $5 plan fee when daily use passes the free allowance.

Expected Neurons per day: about 4,000 (100 users), 40,000 (1,000), 400,000 (10,000). A busy day may be double. At 100 users the busy day (about 8,000) is close to the free limit.

### Total added cost per month, expected use
| Component | Technology | Free limit | Beyond free | 100 | 1,000 | 10,000 |
|---|---|---|---|---|---|---|
| Photo and questions | Cloudflare Gemma 4 | 10,000 Neurons/day | $0.011 per 1,000 | ₹0 | ₹1,385 | ₹12,400 |
| Voice questions (about 30% by voice) | Groq Whisper | not verified for our account | $0.111 per audio hour | ₹31 | ₹312 | ₹3,118 |
| Cached explanations | Groq gpt-oss-20b | not verified | $0.17 / $0.36 per million | ₹24 | ₹99 | ₹317 |
| Tutor practice after scans (assumed) | Groq gpt-oss-120b | not verified | $0.33 / $0.71 per million | ₹149 | ₹1,486 | ₹14,858 |
| **Total** | | | | **about ₹200** | **about ₹3,300** | **about ₹30,700** |

The Groq table Groq publishes lists 200,000 tokens per day for these models on the plan shown there. The extra Tutor and lesson use alone is about 170,000 a day at 100 users, on top of the app's normal chat. Check the Groq console before launch.

This differs from the earlier feasibility report (₹380 / ₹4,300 / ₹40,700) because that used 20 scans for every user and sent follow-ups to Groq.

Not included: server hosting, SMS, app store fees, taxes, exchange rate changes.

### Worst case per user
At full daily limits with heavy size: Pro about ₹1.6 a day (about ₹47 a month); Free about ₹0.45 a day (about ₹13 a month).

### Cost controls
1. Daily limits per user for scans and questions.
2. Existing AI budget stop, plus a daily Neuron cap with an 80% warning.
3. Cache word explanations.
4. Small photo detail for normal scans; higher only for close-ups, if Cloudflare allows it.
5. Thinking off and output caps.
6. Do not repeat a call for the same photo and object.
7. Admin card: scans, questions, Neurons, errors, wrong reports.
8. Kill switch `VISION_ON=0`.

---

## 12. Acceptance criteria

| Feature | Accepted when |
|---|---|
| E1 Capture | Camera and gallery work on a real Android phone; denied permission has a way forward; uploaded file has no location data |
| E2 Recognition | On the test photo set, the main object is correct in at least 85% (proposed) |
| E3 Selection | Tapping a box or card selects the same object; works without boxes |
| E4 Explanation | Shows all five points in both languages; second request for the same word makes no AI call |
| E5 Parts | At least 70% of listed parts are correct and visible (proposed); no parts are shown when none are visible |
| E6 Ask | Text and voice both work; a third question still knows the object; limit message appears at the limit |
| E7 Speak and correct | Unclear words are marked; a wrong sentence gets one correction; no accent or fluency claim |
| E8 Save and revise | Saved word appears in Practice review with the right language; no duplicates |
| E9 Safety | Photos of people and ID cards give no names; no photo bytes found in data folder, logs or database; switch off gives 404 |
| E10 Tutor | Tutor opens with the object topic; no photo is sent; normal tutor calls behave as before |
| E11 Safety block | For every `safety` value other than `ok`, no name or part is returned; 3 blocks in a day pause the camera; no photo is kept |
| A1 Highlight | Box overlaps the real part in at least 70% of test cases |
| A2 Close-up | A close photo of a part names it and links it to the parent object |
| A3 Compare | Gives one likeness and one difference that a person agrees with |
| A4 Mini lesson | Uses only words from the scan; passes moderation |
| A5 History and revision | History follows the account to a new phone; erased with the account |
| A6 Exploration | Tasks refer only to things actually detected |

---

## 13. Implementation phases and priorities

Day counts are estimates for development, not promises.

| Phase | Contents | Days | Gate to continue |
|---|---|---|---|
| 0. Proof test | Owner creates Cloudflare account and token. 100 photos of objects (no people) with expected answers. Measure accuracy, boxes, Hindi, speed, tokens, API format. | 2 to 3 | Owner accepts the results |
| 1. Connect vision | `vision` AI task, Cloudflare adapter, consent and privacy text, limits, dirty-photo block and strikes, tests | 4 to 5 | All server tests pass; privacy test passes |
| 2. Explain and parts | Lessons route, `word_lessons`, new result layout, wrong-object report | 4 to 5 | E4 and E5 accepted |
| 3. Ask and speak | Ask route and sheet, voice, speaking check, Tutor hand-off | 4 to 5 | E6, E7, E10 accepted |
| 4. Release | Real phone tests, admin card, cost check, small beta (internal, then 10 to 20 learners) | 2 to 3 | Production checklist signed |
| 5. Advanced | A1 to A6, one at a time, by beta feedback | 10 to 15 | Each tested alone |
| Later | Live camera, on-device hint, segmentation | not planned | Separate PRD |

Essential release: about 16 to 21 days.

---

## 14. Testing and quality assurance

- **Model test set (Phase 0, repeated on model changes):** 100 owner photos across home, study, work and street; good and bad light; cluttered scenes; unusual objects; 10 that must be refused. Score name, meaning, parts, box, refusal and time. Photos stay local and are not committed to git.
- **Unit:** box cleaning, JSON parsing and repair, object note, lesson cache key, limit counting.
- **API (extend `app/qa/v19-vision.mjs`):** every error code, refund on failure, limits, switch off, adapter contract with a fake Cloudflare server. No real calls in automated tests.
- **Privacy:** search data folder, output and database for photo bytes after scan and ask; check the token never appears in errors.
- **Security:** text in a photo that says "ignore your rules"; very large body; wrong type; a child account.
- **Regression:** Tutor, voice, Practice, vocabulary and billing tests still pass with vision on and off.
- **Browser:** all screens in English and Hindi, dark and light, small screen.
- **Real Android phone:** camera, gallery, orientation, slow network, back button, speaker and mic.
- **Load:** 20 scans at once against the fake provider; check memory.
- **After launch:** watch wrong reports, errors, speed, Neurons per scan weekly.

---

## Risks, limitations and future improvements

| Risk or limit | Effect | Mitigation |
|---|---|---|
| Wrong names or parts | Learner learns a wrong word | Phase 0 gate, "Not sure", report button, do not cache low-confidence words |
| Boxes inaccurate on Cloudflare | Labels in wrong place | Card list works without boxes; delay highlighting |
| Undocumented image limits and token cost | Plan or price wrong | Measure in Phase 0 |
| Free allowance runs out | Feature stops for the day | Paid plan before beta beyond a few users; 80% alert |
| Model changed or removed | Outage | Adapter seam, repeat test set, kill switch |
| Photo of a person or document sent | Privacy harm | Consent rules, refusal, no storage |
| Dirty or illegal photo sent | Legal and brand harm | Section 9A layers; legal advice before launch |
| Hindi or other language quality | Confusing meanings | Test per language; show English only where quality fails |
| Parts inside an object are not visible | Learner expects more | Separate "general knowledge" from "seen in your photo" |
| Cost grows with questions | Higher bill | Question limits, short history |
| Conversation lost on leaving screen | Learner repeats | Saved words stay; Tutor hand-off carries the note |

**Future improvements:** see 4.3, plus better Indian-object quality, teacher-reviewed lessons for common words, a second provider after privacy review.

---

## Decisions needed from the owner

| # | Decision | Recommendation |
|---|---|---|
| 1 | Approve this PRD | Approve Essential scope only |
| 2 | Run the Phase 0 proof test (needs your Cloudflare account and token, placed by you in server settings, and your photos) | Yes |
| 3 | Daily limits: scans 10 Pro / 3 Free; questions 30 Pro / 8 Free | Accept |
| 4 | Pay $5 per month for Workers Paid before beta | Yes, after Phase 0 |
| 5 | Show the success numbers in section 1 as targets | Accept, revise after beta |
| 6 | Strike rule: 3 blocks = 24 hours off, repeat = 7 days | Accept |
| 7 | Get legal advice on harmful content before launch | Yes |

## Sources
- https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/
- https://developers.cloudflare.com/workers-ai/platform/pricing/
- https://developers.cloudflare.com/workers-ai/platform/limits/
- https://developers.cloudflare.com/workers-ai/platform/errors/
- https://developers.cloudflare.com/workers-ai/platform/data-usage/
- https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/
- https://gemma.ai/models/gemma-4/model-card/ and https://gemma.ai/get-started/capabilities/image/ (Google's Gemma docs; ai.google.dev redirects here)

## Current Status
**Last Updated:** 2026-12-12
**Current Phase:** Implementation planning
**Status:** ⏳ PLANNED
**Next Steps:** Phase 0 proof test. Owner needs to set up Cloudflare and provide test photos.

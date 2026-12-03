# FEAT-018: Camera and image missions

| | |
|---|---|
| **ID** | FEAT-018 |
| **Status** | Not started |
| **Effort** | M (about 6-9 working days) |
| **Priority** | Late. Fun and different ("describe what you see"), but it adds privacy, safety and cost questions that need the age policy and provider layer first. |

## 1. In one minute
- The learner points the phone camera at something (their desk, a street, a menu) and Kai asks them to describe it, name objects, or order from the menu.
- Users care: practice about their real surroundings, vocabulary that matters today.
- The business cares: a new kind of lesson that competitors without vision cannot copy easily; it also raises image-privacy risk, so we do it carefully.

## 2. The problem today
- No camera code or permission: `AndroidManifest.xml` has INTERNET, RECORD_AUDIO, MODIFY_AUDIO_SETTINGS, VIBRATE only (verified); there is no Capacitor camera plugin in `package.json`.
- AI calls are text only. `llm()` in `server/index.js` sends `messages` with string content to Groq `openai/gpt-oss-120b` and OpenRouter `google/gemma-4-31b-it:free` (the model names come from the code; whether either accepts images is not verified here).
- The only generic generator is `POST /api/generate` (system text up to 2,500 chars, user up to 1,200 chars, scope rules, safety check). It is JSON text only, and the JSON body limit is 2 MB (`express.json({ limit: '2mb' })`).
- There is an upload path with `multer` for audio only (`/api/stt`, 20 MB limit, memory storage).
- Missions today are scripted per scenario (`missions` lists in `src/lib/data.ts`) and tick by turn count (defect D2). A camera mission needs real mission checking first (the report item 4: add `missionsDone` to the `/api/chat` JSON).
- The tutor prompt has safety rules for text; there is no image-safety rule.

## 3. What the user will see
Before: only voice and text missions.
After:
1. A new mission type "Look and say": "Take a photo of something on your table. Describe it in English."
2. The camera opens (permission explained first). The learner takes a photo, sees "Kai is looking...".
3. Kai answers: "I see a blue cup and a notebook. Tell me what is in the cup." The talk continues by voice with the photo shown small at the top.
4. Mission ticks when the learner names 3 objects and says one sentence about them (checked by the model, not by turn count).
5. The photo is deleted when the talk ends.

```
[photo thumbnail]  Kai: "I can see a cup and a book. What colour is the cup?"
[ Say it ]   [ Take another photo ]
```

## 4. How it works (explained simply)
**Analogy:** showing a photo to a teacher. The teacher looks once, talks about it, and you take the photo back.

**Technical shape**
- Capture: Capacitor Camera plugin (or an HTML file input with `capture`, which works in many WebViews; a decision for M1) and the `CAMERA` permission asked only when the user starts a camera mission.
- Resize on the phone to at most 1024 px on the long side and JPEG quality about 0.7 (a few hundred KB), strip location data.
- Upload to a new route `POST /api/vision` (multipart: `image`, `prompt` kind, `lang`, `level`), signed in, `limit('vision', 20)` per minute, `daily('other')` or a new `daily('vision')` kind with a small cap.
- Server calls a vision-capable model through the provider layer (FEAT-019). The model returns JSON: `{ objects: [...], questions: [...], safe: bool }`. If `safe` is false or objects are empty, answer "I cannot use this photo, try another".
- The image is held in memory only for the request; never written to disk, never logged; the response contains text only.
- Faces: instruct the model not to identify people; consider blurring faces on the phone later; refuse photos of documents (ID cards, screens with numbers).
- The photo stays on the phone; the next turns reference the objects as text (cheap).

| Item | Detail |
|---|---|
| New route | `POST /api/vision` (multipart) |
| Input limits | one image, max 1 MB after resize (server refuses over 2 MB), JPEG/PNG only, 5 photos per talk, 30 per day (guess) |
| Output | `{ objects: string[], questions: string[], caption: string, safe: boolean }` or `{ degraded: true }` |
| Phone files | new `src/screens/parts/CameraMission.tsx`, `src/lib/camera.ts`, manifest permission |
| Prompt | server-side fixed instruction; the user cannot send a free prompt |

## 5. Decisions the OWNER must make
1. **Which vision model/provider?** Must be one that reads images (not verified for the current two). Recommended: choose through the evaluation set (FEAT-019). Price per image: unknown here; get a quote.
2. **Minors and photos:** recommended adults and consented teens only after FEAT-007; children's photos are sensitive.
3. **What may be photographed?** Recommended: objects and places; the app tells people not to photograph people, IDs or screens.
4. **Store any image?** Recommended: never.
5. **Free or Pro, and daily cap:** images cost more than text. Recommended: a small free cap (for example 3 a day, a guess) and more in Pro.

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | Prototype: take a photo, resize, show it (no AI) on a real phone | Photo capture works in the Android app and the browser | `package.json`, `AndroidManifest.xml`, new `src/lib/camera.ts` | No |
| M2 | `POST /api/vision` with a vision model, safety instruction, memory-only handling | A curl test with a sample photo returns objects; a test with a photo of text/ID returns `safe:false` | new `server/vision.js`, `server/index.js`, `server/usage.js` | No |
| M3 | Camera mission screen and the "Look and say" talk using the objects as context | End-to-end on a real phone | new `CameraMission.tsx`, `src/screens/Live.tsx`, `src/lib/data.ts` | **Yes: first release** |
| M4 | Real mission checking (model decides "3 objects named") | Missions tick by content (also fixes D2 for this type) | `server/index.js` (`/api/chat` adds `missionsDone`), `Live.tsx` | No |
| M5 | Privacy polish: explain screen, delete on talk end, face and document refusal tests | Test photos of a face or an ID are refused | `server/vision.js`, `CameraMission.tsx` | No |
| M6 | Menu/sign reading missions ("order from this menu") | A restaurant menu photo produces a role-play | `vision.js`, `data.ts` | No |

## 7. The first small step (one week)
- M1 plus a hard-coded server test of M2 with a free test image. Decide the provider using FEAT-019's evaluation set when it exists.

## 8. Test plan
- Server: oversize image 413, wrong type 400, `safe:false` path, rate limits, no image data in logs (a log scan test).
- Evaluation set: 50 sample photos (objects, rooms, menus, faces, IDs) with expected behaviour.
- Manual on real phones: permission denied path, low light, large camera resolution, memory use.
- Cannot be verified here: model quality for Indian scenes and Indian-language menus, real cost.

## 9. Risks and how to undo
- Sensitive images (faces, minors, documents): refusal rules, no storage, adults-first policy.
- Cost: caps and a flag `vision_off` (server).
- Model errors ("hallucinated" objects): show the objects as a list the learner can correct ("not right").
- Rollback: flag off hides the mission type; no data to clean because nothing is stored.

## 10. Production checklist
- Security: size and type checks, memory-only handling, no path writes, same auth and rate limits as `/api/stt`.
- Privacy/DPDP: clear consent text before the first photo; the image goes to a third-party model (name it in the privacy policy); no storage; Play Data Safety lists "photos" as collected-and-processed, not stored.
- Cost: per-image price (unknown) times the cap; alert on spend.
- Performance: resize on the phone; keep requests under 1 MB.
- Accessibility: provide a "describe a picture from our gallery" alternative for users who cannot or will not use a camera.
- Failure paths: no camera permission -> gallery pictures from the app; model down -> "Try again later" (same calm messages as other AI failures).

## 11. How we will know it worked
- Metrics: camera missions started and completed, completion rate, repeat use, refusal rate (`safe:false`), cost per mission.
- Admin panel: **not available yet** (needs FEAT-003 events `vision_used`, `vision_refused`).

## 12. Dependencies
- Needs first: FEAT-019 (a provider that can see images and an evaluation set), FEAT-007 (age and consent), FEAT-003 (cost). Helped by FEAT-001 for fast voice answers.

## 13. Open questions
- Do the existing providers offer a vision model on the same key and price tier?
- Should the first release be gallery images from Bolo's own library (no camera, no privacy risk) to test the lesson idea? (Recommended as M0: very cheap.)

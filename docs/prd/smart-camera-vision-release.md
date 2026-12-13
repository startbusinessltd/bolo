# Smart Camera Vision: release checklist

Status on 2026-12-12: all 8 milestones are built. **The camera is still off (`VISION_ON=0`). It is not ready to release.**
Tick a line only when it has been checked. Nothing is committed to git yet.

## A. Checked on the development computer (fake AI unless said)

- [x] Switch off: every vision route answers 404.
- [x] Sign-in, 18+, rate limits, daily limits, size and type checks on the routes.
- [x] Camera consent kept by the server; a scan without it is refused; it can be withdrawn.
- [x] Every `safety` value other than `ok` returns no names; 3 blocks pause the camera; a child image stops it at once.
- [x] Photo bytes are in no file, log or database row.
- [x] "Delete my account" and the data export cover the block records.
- [x] A word explanation is asked from the AI once, then reused.
- [x] A question only about a photo the scan passed; per photo and per day limits; failures give the use back.
- [x] Result screen, question box, speaking marks, grammar correction and Tutor hand-off in headless Chrome at 360 px, English and Hindi (speaking and Tutor: English app language only).
- [x] Admin: scans, questions, refused photos by type, words reported wrong.
- [x] The Android manifest has the camera permission.

## B. Checked with real Cloudflare (small numbers)

- [x] Connection, one photo, and the adapter.
- [x] Questions on 9 object photos: 8 answered in 4 to 14 s, 1 timed out at 23 s.
- [ ] Accuracy on 100 photos (target: main object right in 85%). Only 6 photos were scored by hand (6 of 6).
- [ ] Speed: scan in 8 s or less for 95 of 100. **Not met so far** (median about 9 s, slowest 21 s).

## C. Still to check (owner or developer)

- [ ] Real Android phone: camera, gallery, permission denied, microphone, spoken audio, Back button on the question box.
- [ ] Location data is removed from the uploaded photo, on a phone.
- [ ] Real word explanations, part names (70% right) and Hindi lines, read by a person. Needs `GROQ_API_KEY`.
- [ ] Real grammar correction and Tutor call about an object.
- [ ] Safe pictures that must not be blocked: swimwear on a hanger, statues, body diagrams.
- [ ] How well real adult or violent images are blocked: **not tested**, and needs a lawful method.
- [ ] Saved word appears in Practice review on a phone.
- [ ] Offline and slow network on a phone.

## D. Owner decisions before release

- [ ] Lawyer: consent wording, Privacy Notice 1.1, photos processed outside India, child-image duties (POCSO, IT Act).
- [ ] Public privacy policy page and Play Store "Data safety" form name Cloudflare and photos.
- [ ] Daily limits (scans 10 / 3, questions 30 / 8) and Cloudflare Workers Paid ($5) before a beta.
- [ ] Success numbers from the PRD.

## E. Not built (differs from the PRD)

- No daily Neuron cap or Neuron count. The existing rupee budget stop covers the camera (`AI_COST_VISION_INR`, `AI_COST_VISION_ASK_INR`, now 0.05); Neurons and errors are on the Cloudflare dashboard.
- No special "camera is resting" message or admin alert when Cloudflare's free daily allowance ends: the learner sees the normal "did not answer, not charged" message.
- No outlines of parts, comparison or other second-release items.

## G. Gaps found by a second review on 2026-12-12 (fixed the same day, tested with fake AI)

- [x] "Wrong object" is counted once per word, also for words never explained (migration 045 `word_reports`).
- [x] A blocked question is refused before anything is sent or counted. Scan names, meanings, parts and sentences go through the same text filter. The filter is light: it blocks only obvious English cases.
- [x] One retry when Cloudflare says it is busy; a used-up daily allowance is not retried.
- [x] "Think this is a mistake? Tell us" is on every refused photo.
- [x] "Uses" and "Features" are shown in both languages.
- [x] Long or punctuated object names are made plain, so Explain, Ask and Wrong object work on them.

## F. Turning it on (test server first)

1. Dump the database, then `node server/db/migrate.js up` (007, 042, 043, 044, 045).
2. Set `VISION_PROVIDER=cloudflare`, `CF_ACCOUNT_ID`, `CF_AI_TOKEN`, then `VISION_ON=1`. Restart.
3. Stop rule: set `VISION_ON=0` and restart if a forbidden photo gets names, wrong names pass 10%, or cost passes the budget.

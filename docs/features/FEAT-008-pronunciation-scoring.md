# FEAT-008: Real pronunciation scoring

| | |
|---|---|
| **ID** | FEAT-008 |
| **Status** | Not started |
| **Effort** | L (about 12-20 working days; the first useful word-level version in about 6-8 days) |
| **Priority** | Medium-high. Today the pronunciation heatmap is a guess from text; either build it for real or relabel it (report risk #9, "fake-feeling features damage trust"). |

## 1. In one minute
- Today Bolo says it shows which words you pronounced badly, but it never listens to the sound of your voice for that.
- We will compare what you said against what you should have said, using the audio, and show a real score per word and per sound.
- Users care: pronunciation is the thing learners are most afraid of and cannot judge themselves.
- The business cares: honest, real scoring is a trust and a quality point against competitors that offer phoneme-level feedback (general knowledge, not verified today).

## 2. The problem today
- `POST /api/analyze` (`server/index.js`) sends only the **transcript text** to the model and asks it to return `pronunciation` (0-100) and `heat` (up to 14 words with `s` 0/1/2: "likely mispronounced or misused"). The model never hears audio, so the heatmap is a guess. The code also tells the truth for failures: no invented scores when the model fails (`degraded: true`).
- `src/lib/store.ts` `Session.heat` and `scores.pronunciation` are shown in Recap/Progress; `Learning DNA` has a `pronunciation` skill from `/api/assess` (also text-only).
- The pronounce quiz uses about 70 percent word match of the speech-to-text result (report C1; the file is `src/screens/parts/QuizVoice.tsx`). Whisper tends to "correct" mispronounced words into the right ones, so this over-scores (general knowledge about speech-to-text models).
- The correction field `say` ("a short pronunciation tip") is also model-written.
- Audio is not stored today (good for privacy). `listenOnce` in `voice.ts` makes a WebM/Opus blob and uploads it to `/api/stt`; `res.blob` is thrown away after transcription.

## 3. What the user will see
Before: a coloured word list after a talk, unclear why.
After:
1. After a talk or in a quiz, each word is green, amber or red because the sound was measured.
2. Tapping a red word plays the model voice, then your own voice, side by side, and shows the sound that was off ("th" in "think").
3. A short drill: say the word three times, see the score move.
4. A new "Sounds" view in Progress: your weakest sounds over time.

```
I think this is  the  best
 [green] [green] [amber] [red]      (tap a word to hear it)
```

## 4. How it works (explained simply)
**Analogy:** a music teacher listening to you sing and marking the wrong notes, instead of reading your lyrics sheet and guessing.

**Technical shape**
- Capture the audio chunk for a sentence already recorded (`listenOnce` blob) and the **expected text** (what the learner tried to say, or the target sentence in a drill).
- Send both to a pronunciation assessment provider that returns scores per word and per phoneme (a phoneme is one speech sound). Options (general knowledge, to be verified): a cloud pronunciation-assessment API, or an open model used for forced alignment plus confidence on our own server.
- New route `POST /api/pron` (multipart: `audio`, `text`, `lang`) with limits like `/api/stt` (60 per minute, upload 20 MB, `daily('other')`; maybe a new `daily('pron')` kind in `usage.js`).
- Answer: `{ overall, words:[{w, score, phonemes:[{p, score}]}], tips }`; `degraded:true` on failure (never invented numbers; same rule as `/api/analyze`).
- The phone shows scores and stores only the numbers in the session (`heat` field gets real values).
- Languages: start with English only (the provider support for Hindi and others must be checked).

| Item | Detail |
|---|---|
| Route | `POST /api/pron` (new), signed in |
| Input | `audio` (max 20 MB, 30 s), `text` (max 300 chars), `lang` (2-3 letters) |
| Output | `overall` 0-100, `words[]` with `score` 0-100, optional `phonemes[]` |
| Files | new `server/pron.js`, `src/lib/api.ts`, `src/screens/parts/QuizVoice.tsx`, `src/screens/Recap.tsx` |
| Daily cap | new `DAILY_PRON` (suggest 100; a guess to tune) |

## 5. Decisions the OWNER must make
1. **Which provider?** Cloud pronunciation API (fast to ship, cost per audio minute, sends voice to a third party) versus self-hosted model (no per-use fee, harder, needs a GPU or CPU time; accuracy unknown for Indian-accent English). Recommended: try one cloud API on 100 recorded quiz clips first (with consent), compare with a teacher's judgement, then decide. Prices not known here.
2. **Which accent is "right"?** For Indian learners: neutral international English, or Indian English as accepted? Recommended: score intelligibility, not accent; never call an accent "wrong".
3. **Languages first:** English only first (recommended), then Hindi.
4. **Voice data consent:** the audio goes to a third party; add a clear line and a switch. (A privacy and DPDP matter.)
5. **If it is not accurate enough:** accept relabeling the heatmap "possible trouble words (from the text)" instead. Recommended as the fallback and the immediate honest fix (S, 1 day).

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | **Honest relabel** of today's heatmap ("estimated from your words") | The screen no longer claims sound analysis | `src/screens/Recap.tsx`, `ProgressCharts.tsx` | **Yes (1 day)** |
| M2 | Evaluation set: 100 clips with native-teacher marks; a script that scores a provider against them | A table of agreement per provider | new `app/qa/pron-eval/` | No |
| M3 | `server/pron.js` and `POST /api/pron` behind a flag | A curl test returns per-word scores for a sample clip | `server/pron.js`, `server/index.js`, `server/usage.js` | No |
| M4 | Pronounce quiz uses real scores instead of 70% match | Mispronounced-but-recognised words no longer pass | `QuizVoice.tsx`, `server/progress.js` (scoring thresholds) | **Yes** |
| M5 | Recap heat from real scores, tap-to-compare | A test talk shows real colours | `Recap.tsx`, `src/lib/voice.ts` (keep the blob for the sentence) | No |
| M6 | "Sounds" progress view and drills | Weakest sounds listed after 5 talks | `Progress.tsx`, `store.ts` | No |

## 7. The first small step (one week)
- M1 (one day) and the start of M2: record 30 short clips from friends with agreed marks; try one provider on them; write the results down.

## 8. Test plan
- Evaluation set (M2): agreement with human marks above an owner-chosen bar (suggest 80 percent on "good vs bad word"; a guess).
- Fairness: test different accents, men and women, noisy rooms.
- Cannot be verified here: accuracy on real learners and real accents; provider prices and limits. Needs recorded consented audio and a teacher.

## 9. Risks and how to undo
- Wrong scores hurt confidence: always show the score as "estimate", keep a gentle tone, hide numbers under low confidence.
- Provider cost: daily cap and a kill switch `pron_off`.
- Privacy: audio leaves the server; no storage on our side; short provider retention (check their terms).
- Rollback: flag off returns to the relabelled text-based heat.

## 10. Production checklist
- Security: same upload rules as `/api/stt`; no audio logging.
- Privacy/DPDP: consent line; list the provider; audio never stored; minors per FEAT-007.
- Cost: per audio minute (unknown); cap per user per day.
- Performance: aim under 2 s per sentence; run after the talk for the recap, live only in drills.
- Accessibility: colour plus icon plus text (not colour alone).
- Failure paths: `degraded:true` shows "Could not check this one", never a fake number.

## 11. How we will know it worked
- Metric: improvement in the average word score over a user's first 10 drills; share of users who open a red word; fewer "pronunciation" complaints.
- Admin panel: **not available yet** (needs FEAT-003 events `pron_scored`).

## 12. Dependencies
- Needs first: FEAT-019 (provider layer, so the provider can be swapped), FEAT-003 (measure). FEAT-014 (shadow mode) reuses this. Does not need FEAT-001.

## 13. Open questions
- Does any provider cover Hindi and other Indian languages well? (unverified)
- Can the WebM/Opus blob be used directly or must it be converted to WAV?
- Should Bolo ever store a learner's clip (with consent) to improve scoring? (An owner and legal decision; today it never does.)

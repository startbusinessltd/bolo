# FEAT-009: Voice-emotion adaptation

| | |
|---|---|
| **ID** | FEAT-009 |
| **Status** | Not started |
| **Effort** | M (about 5-8 working days; a first useful version in about 3 days) |
| **Priority** | Later (after FEAT-001 if possible). Cheap signals can ship earlier, but the label must stay honest until the signals are real. |

## 1. In one minute
- Bolo has a switch "emotion adaptive", but today it only counts words and missed turns.
- We will measure how the learner sounds (pace, long pauses, volume, hesitation) and let Kai slow down, encourage or change topic.
- Users care: Kai notices when they are stuck or nervous, like a good teacher.
- The business cares: it makes the tutor feel smart, but a fake version damages trust (report risk #9). We will build real signals, not mood-reading claims.

## 2. The problem today
- `src/screens/Live.tsx` (around line 70, `hesitant`): `emotionAdaptive && live && (c.misses > 0 || the last two user turns each have 3 words or fewer)`. It is a word-count rule, not audio. The report says "Emotion adaptation: **No**".
- `settings.emotionAdaptive` (default true) is in `store.ts` and is allowed in the cloud document (`cleanSettings` in `server/userdata.js`). Profile shows it as a switch.
- `useConversation` in `src/lib/voice.ts` has `micLevel` (0..1 live level via `AnalyserNode`, `rms()`), the speech detector thresholds in `listenOnce` (`loudMs`, `quietMs`), and `res.blob` of the whole recording. It does not compute pace or pauses and does not tell the server anything about the voice.
- The server prompt (`tutorSystem` in `server/index.js`) has no field about how the learner sounds; only `profile`, `context`, and the last 16 turns.
- The text hesitation rule can punish a short but confident answer ("Yes, I do.").

## 3. What the user will see
Before: nothing visible; Kai's tone is the same.
After:
1. If you speak slowly with long pauses, Kai slows down, uses shorter sentences and offers a hint chip.
2. If you sound quick and confident, Kai asks a harder follow-up.
3. If you stay silent for a long time, Kai gently says "Take your time. Want a hint?"
4. Profile text: "Kai adapts to your pace" (never "Kai reads your emotions").

```
(you pause 4 s, three times)
Kai: "No rush. Want me to say it slower?"   [Slower] [Hint]
```

## 4. How it works (explained simply)
**Analogy:** a teacher watches your face while you answer. We cannot read faces, but we can notice "you went quiet and slow", which is the signal teachers use.

**Technical shape**
- Step 1, signals on the phone (no AI, no server): inside `listenOnce` compute, per utterance: `speechMs`, `pauseMs` (sum of quiet gaps inside speech), `startDelayMs` (time before the first word), `meanLevel`, `wordsPerMinute` (after the text is known). These come from numbers `listenOnce` already measures.
- Step 2, send a tiny summary with the next chat request: `voice: { pace: 'slow'|'ok'|'fast', hesitation: 0..1, delayMs }`, added to `api.chat` options and read in `/api/chat` into the system prompt as one line ("The learner sounds hesitant: use short sentences").
- Step 3 (optional later): acoustic emotion classification (stress, excitement) with a model. Not recommended before real learner data exists; it is where false claims start.
- Replace the `hesitant` rule in `Live.tsx` with the summary.

| Item | Detail |
|---|---|
| New request field | `voice` object in `POST /api/chat` body: `pace`, `hesitation` (0-1), `delayMs` (0-30000); the server clamps all values (use the typed readers in `safe.js`) |
| No new route | reuses `/api/chat` |
| Stored data | none (summary is used for that turn only; not saved) |
| Setting | `settings.emotionAdaptive` stays as the on/off switch; rename the label to "Adapt to my pace" |

## 5. Decisions the OWNER must make
1. **Claims:** "adapts to your pace" (true, recommended) or "reads your emotions" (not honest today). Cost of the bigger claim: a Play or press complaint if it is fake.
2. **Real emotion model later?** Only if learners ask for it. A cloud model costs per audio minute (unknown here) and sends voice to a third party (privacy).
3. **Default on or off?** Recommended: on for adults; off for minors until FEAT-007 decides.
4. **What Kai may do automatically:** slow the speaking speed (`settings.speed` is a user choice, 0.6-1.2), change topic, or only change the sentence length. Recommended: sentence length and hints only; never change the user's speed setting without telling them.

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | Measure pace, pauses and start delay in `listenOnce`; log them (no behaviour change) | A debug line shows sensible numbers on a real phone for slow and fast speech | `src/lib/voice.ts` | No |
| M2 | Pass `voice` summary to `/api/chat`; the server adds one prompt line | A test with `hesitation: 0.9` makes the reply shorter (checked by a canned test of the prompt builder) | `src/lib/api.ts`, `server/index.js` (`tutorSystem`) | **Yes: first release** |
| M3 | Replace the text rule in `Live.tsx` with the audio summary; offer Slower and Hint chips | The word-count rule is gone; hint chips appear after long pauses | `src/screens/Live.tsx` | No |
| M4 | Relabel the setting and the Profile help text | No copy claims emotions | `src/screens/Profile.tsx` | No |
| M5 | Evaluation: 20 volunteers rate whether Kai "noticed" them | A short report with ratings | `app/qa/` notes | No |
| M6 | (Optional) A real acoustic model behind FEAT-019's provider layer | Only if M5 says users want it | `server/` | No |

## 7. The first small step (one week)
- M1 and M2 in `voice.ts` and `index.js`, with a canned prompt test. No new provider, no cost.

## 8. Test plan
- Unit: given pauses and delays, the summary is slow/ok/fast as expected (pure function).
- Prompt test: the system prompt includes the hesitation line only when the value is high.
- Manual on a real phone: noisy room, whispering, a child's voice, an accent. The thresholds in `listenOnce` (`thr = max(0.022, floor * 2.6)`) differ per microphone.
- Cannot be verified here: real effect on learners, and quality of the AI's adapted replies. Needs real keys and 20 volunteers.

## 9. Risks and how to undo
- False "hesitant" on noisy phones makes Kai patronising: use cautious thresholds and the switch.
- A prompt line can be ignored by the model: check with an evaluation set (FEAT-019).
- Rollback: set `emotionAdaptive` to false (already a user setting) or ignore the `voice` field on the server (`VOICE_HINT=off`).

## 10. Production checklist
- Security: clamp all numbers; never put the learner's text into the new prompt line.
- Privacy/DPDP: the summary is derived data about a person's voice behaviour; it is not stored and not sent to third parties other than the existing AI call. Mention in the privacy page.
- Cost: none for steps 1-2.
- Performance: measuring is a few arithmetic operations per animation frame (already running).
- Accessibility: stuttering, non-native, or speech-impaired users must not be penalised; the switch must be easy to find; Kai never says "you sound nervous".
- Failure paths: no summary means the old behaviour.

## 11. How we will know it worked
- Metrics: average session length for slow-pace users, abandon rate after a long pause, thumbs from volunteers.
- Admin panel: **not available yet** (needs FEAT-003 `pace_adapted` events).

## 12. Dependencies
- Needs first: none for M1-M4. Better after FEAT-001 (server sees the audio stream) and FEAT-019 (evaluation set). Pairs with FEAT-004 (hint chips text).

## 13. Open questions
- Should the pace signal also feed the weekly plan (FEAT-015)?
- Do we need a different threshold per language (Hindi speech is faster in syllables)?

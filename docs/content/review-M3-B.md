# Educator review sheet: M3 batch B (30-day day cards and initial assessment bank)

Files under review (both in `app/server/learning/content/`):
- `days/en/p30.days.json` (30 day cards, program `p30`, 30-Day Balanced Learning)
- `bank/en/assessment.items.json` (189 items)

Source of the plan: blueprint Part C (C2, pages 54 to 65) with the owner decisions in `docs/features/adaptive-learning-DECISIONS.md`. Status of every file is draft until an English educator ticks this sheet.

How to review: open the JSON, read the English text only, tick or write a fix. Ids (for example `routine.v.starts`) are for the engineer; ignore them unless a text and its id clearly disagree.

---

## Part 1. Day cards (p30)

### 1.1 Pacing and order
- [ ] Week 1 (days 1 to 7) is gentle: greetings, facts, a 60-second introduction, word order, room, family. Is day 4 (word order) well placed before day 5?
- [ ] New items per lesson day stay at 10 or fewer (most days 8 or 9). Weekly reviews (7, 14) and repair day (28) teach nothing new. Day 29 teaches only 5 linking words. Is 9 new items a day realistic for a learner with 40 minutes?
- [ ] The three checkpoints (days 6, 13, 20) and the listening check (day 17) each come after a block of lessons they test: cp1 tests days 1 to 5, cp2 tests days 8 to 12, cp3 tests days 16 to 20 (the card for day 20 reviews directions and health).
- [ ] Day 15 (listening skills), day 16 (pronunciation) and day 17 (listening check) form a clear listening-and-sound block. Is the listening check fair after only two listening days?
- [ ] Past (day 22) before future (day 23) before opinions (day 24) before phone (day 25): acceptable order?
- [ ] Day 26 (open chat) and day 27 (work and study) come after the phone day. Day 28 is the weak-area repair day that also absorbs up to three missed days. Day 29 is the mock conversation, day 30 the final.
- [ ] Day 26 has only 6 taught items plus 20 goal-based words chosen per learner. Fine?

### 1.2 Per-card quality (check all 30)
- [ ] Title is one clear topic and unique.
- [ ] Objective is one sentence starting "I can ...".
- [ ] Speaking task, listening task, roleplay and homework are different on every day (no copy-paste).
- [ ] Grammar point is taught through speaking, with a clear rule (days 9, 22, 23 are the heaviest).
- [ ] Time load: a 40-minute day (5 warm-up, 6 vocabulary, 10 speaking, 7 listening, 8 roleplay, 4 wrap-up) can do what the card asks. Longest asks: day 26 (6-minute open chat), day 29 (5-minute mock), day 21 (two photos), day 16 (20 minimal pairs).
- [ ] Checkpoint cards (6, 13, 17, 20) name the target: 65 out of 100 (proposed pass target; the owner can change it in the program file).
- [ ] Nothing promises fluency, a certificate or an exam result (day 30 says "estimated level and not a certificate").
- [ ] Privacy: no card asks the learner to record and keep audio. Where the blueprint said "record", the cards say "say it aloud" (audio is never stored, decision D-15).

### 1.3 Changes made against the blueprint (please accept or reject)
1. Recording tasks (days 1, 3, 7, 16, 25, 28, 29) became "say it aloud" tasks because audio is never stored.
2. Day 29 listening task: the blueprint compares today's recording with the Day 3 recording. Replaced by listening to the tutor's feedback summary.
3. Day 7 and day 28 ask the learner to repeat the Day 3 introduction from memory and compare by ear, not by recording.
4. Day 17 hears two speeds (slow, normal). The blueprint also mentions "different accents"; the audio is one TTS voice, so the card says "different speeds and voices" only where the engine really can do it. Educator: is this wording honest enough?
5. Day 15 lists three speeds in the task text (slow, normal, quick). Only slow and normal exist as clip speeds in the unit format; "quick" depends on the TTS speed setting. Check or reduce to two speeds.
6. Optional camera tasks only on day 5 (objects) and day 21 (photo). Never required.
7. The blueprint day 6 says "2-minute talk"; kept. Blueprint day 13 "3-minute spoken tasks"; kept.

### 1.4 Text-to-content match (important)
Day cards point at prompts, listening scripts, roleplays and patterns written by the unit authors (M2). All ids were checked against the real unit files (0 unresolved at the time of writing) and the card text was written to match the chosen prompt and roleplay. The educator must still confirm, day by day, that the sentence on the card describes what the linked roleplay and prompts really contain. Known places where the card and the plan differ:
- Day 10: roleplay is the ROUTINE clinic booking; the listening list also uses one PHONE script (the PHONE appointments set is the secondary unit).
- Day 26: OPENCONV has no grammar patterns, so the grammar line is a speaking-repair tip with no pattern id. Same for days 29 and 30.
- Day 29: the blueprint scene "first day in a new city" is replaced by the OPENCONV roleplay "new neighbour" (as one scene with a surprise question), because the OPENCONV unit has no new-city roleplay.
- Day 30: one roleplay id is listed (clinic); the final test picks at random from clinic, shop, ticket counter and hotel (the four OPENCONV scenarios).
- Days 15 and 17 use the LISTENSKILL clips; day 17 ("listening check") uses clips from the same set that day 15 did not use.
- Day 28 (repair) has no unit and no fixed ids on purpose: everything is chosen from the learner's own results.

---

## Part 2. Initial assessment bank

Composition used by the app (8 to 10 minutes): listening 4 (2 slow, 2 normal), vocabulary 6, grammar 6, read-aloud 3, speaking 2. Start at difficulty 2; correct = next item +1 (max 5), wrong = -1 (min 1). The learner never sees pass or fail; the result is a starting point and an estimated level.

### 2.1 Counts (contract minimums in brackets)
| Kind | Items | Groups of 3 | Minimum |
|---|---|---|---|
| listen_mcq | 36 | 12 | 12 |
| vocab_mcq | 54 | 18 | 20 |
| grammar_gap | 54 | 18 | 18 |
| read_aloud | 24 | 8 | 8 |
| speak_open | 21 | 7 | 6 |

Every item sits in a variant group with exactly 3 members of the same difficulty and unit, so a retest or checkpoint can pick a different member.

### 2.2 Difficulty bands (used by the staircase)
| Band | Meaning | Typical content |
|---|---|---|
| 1 | A1, very easy | greetings, my name, simple objects, am/is/are |
| 2 | A1 to A2 | routine, family, food orders, he/she verb-s, "There is" |
| 3 | A2 | prices, directions, prepositions, how much, some/any |
| 4 | A2 to B1 | past simple, "going to", doctor advice, longer messages |
| 5 | B1 placement | should, past continuous, if-sentences, scholarship and interview talk |

Educator checks:
- [ ] Each band is clearly harder than the one below (spot-check three items per band).
- [ ] Band 1 items can be answered by a true beginner; band 5 items are not too hard for a strong A2 learner.
- [ ] Listening: slow clips are slower in the TTS, normal clips are plain speed; clip lengths are short (2 to 4 lines).
- [ ] Each listening group has the same script at slow and normal speed (two different questions) plus a second script. This gives a fair speed comparison. Confirm the questions about the same script do not give away each other's answers.

### 2.3 Fairness
- [ ] Each question has exactly one clearly correct option; the distractors are plausible but wrong (read every grammar item twice for a second acceptable answer, for example "going to" and "will").
- [ ] No item needs knowledge outside the unit topic (no brand names, no culture quiz).
- [ ] Indian everyday settings (rupees, UPI, samosa, bus, college) are natural and not stereotyped.
- [ ] Correct answers are spread evenly over option positions 1, 2, 3 (checked by the engineer: 48 each).
- [ ] Accent is never part of the score: read-aloud items measure clarity; speaking items measure sentences, task and hesitation, not accent.
- [ ] Hindi: listening questions and speaking prompts carry a Hindi version (field `hi`). Check the Hindi for correctness and simplicity. Vocabulary prompts and grammar stems are English only on purpose (a Hindi version would give the answer away).
- [ ] Hesitation is measured from the timing of the spoken answers (speak_open and read_aloud), not from separate items. Group `S-quick` (very short questions, 6 words minimum) gives a low-pressure hesitation reading. Is the word minimum (6 to 25 words by band) fair?
- [ ] Read-aloud sentences include the sounds the rules watch: v/w (group R-vw-a), th (R-th-a), -s endings (R-ends-a).

### 2.4 Unit coverage (every placement unit has 3 or more items)
GREET, PERSON, OBJECTS, FAMILY, SENTENCE, ROUTINE, QUESTIONS, FOOD, SHOP, DIRECT, HEALTH, PAST, FUTURE. Extra items cover WORKSTUDY (listening and vocabulary) and OPINION (speaking). SENTENCE has the minimum of 3 items only (one grammar group); a second SENTENCE group is a sensible later addition.

### 2.5 Honest wording
- [ ] No item or note says "pass", "fail", "fluent" or promises a result. The bank is a starting-point check.

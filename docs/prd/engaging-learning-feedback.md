# PRD: Engaging learning feedback (matching game, Bolo reactions, rewards, completion screen)

Status: In build. Owner decision (2026-12-11): use the existing server XP system (daily cap 600, 4/6/9 per correct answer), no new reward economy.

## Problem
The new Journey lessons feel flat. Matching shows no green or red, no retry, no sound. Journey gives no XP, no Kai, no celebration. The classic Lesson already has a good feedback kit that Journey does not use.

## Who is helped
Learners doing Journey days (18+ launch). Success: more learners finish a day (see admin "learning" numbers after launch). Not a fluency claim.

## In scope
1. Matching exercise: green pair + pop + small burst on right; red + shake + "try again" on wrong, selection resets, matched cards locked. Icons ✓ / ✕ as well as colour. Wrong answers never cost XP.
2. Bolo reactions: the learner's chosen companion (default Kai) is Bolo's face. Moods: happy, excited (3 in a row), supportive (wrong), proud (finished). Speech line, no repeated line twice in a row. No new mascot character.
3. Shared feedback kit used by every Journey exercise kind: sticky FeedbackBar (lifted from QuizKit), tone + haptic, green/red option state, shared LessonProgress (n of N, accuracy, combo chip).
4. Rewards on the EXISTING server pipeline only (server/progress.js). Journey XP credited by the server after it checks the answers. Stable event ids so retries and double taps pay once. Daily cap 600 still applies; the screen shows only what the server really gave (`gained`, `capped`).
5. New badge ids checked on the server: first_match, matches_5, matches_10, perfect_match, plus reuse of the existing 7-day-streak badge for consistency. No new tables (counters live in the existing per-user progress record).
6. Completion experience for a Journey day and for a finished block: Celebration (confetti, Bolo proud, "Lesson Completed!", XP gained, correct/total, accuracy, time from the day clock, streak and badges only if really earned, motivational line, Continue, "review mistakes" when there are any).
7. Sound effects on/off setting (default on), haptics kept. Respect reduced motion.
8. Slide transition between exercises, count-up in summaries.
9. English and Hindi for every new line.

## Out of scope
New currencies, hearts/lives, leaderboards for minors, new mascot art, paid animation assets, new npm packages (a haptics plugin is NOT added; navigator.vibrate stays), changes to STT/TTS, classic Lesson/Quiz behaviour.

## Reward rules (inside the existing economy)
- Per first-try correct item: the existing easy rate (4 XP). A wrong try pays nothing and costs nothing. A pair fixed on retry pays 0 (practice, not a re-roll).
- Streak chip: 3 correct in a row inside one exercise, +2 XP bonus per run of 3 (max once per run).
- Perfect exercise (all first try): +6 XP once per exercise.
- Day completion: +20 XP once per day (existing finish id).
- All of it passes through the server daily cap of 600.
- The server recomputes correctness from the attempts the phone sends (match) or from its own grading (other kinds). A forged "correct = total" with no attempts pays 0.

## Honest limits
Real phone, real sound and haptics on Android, and real learner enjoyment cannot be verified here. Hindi lines are AI drafts needing native review.

## Switch
Rides on PROGRAMS_ON (Journey). A kill switch `JOURNEY_XP_ON` (default on when PROGRAMS_ON=1) lets the owner stop Journey XP without hiding the lessons. UI polish needs no switch.

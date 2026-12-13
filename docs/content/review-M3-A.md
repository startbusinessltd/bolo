# Review sheet M3-A: 20-Day Fast Track day cards (`p20.days.json`)

For the human English educator. File: `app/server/learning/content/days/en/p20.days.json` (20 cards, status draft). Source plan: blueprint Part C, C1 (pages 45 to 53). Contract: sections 4.4, 4.5, 5.2.

## How to read a card
Nine elements per day: topic, objective, vocabulary and phrases, speaking, listening, grammar, roleplay, homework, expected outcome. The word and phrase lists are ids that point into the Topic Unit files; read the unit file to see the real words. Block minutes (warm-up 5, vocab 8, speaking 12, listening 8, grammar 7, roleplay 10, wrap-up 5 = 55) live in `programs/p20.json`, not on the card.

## Day table (what to check for pacing and order)
| Day | Type | Topic | Primary unit and set | New | Exposure | Check |
|---|---|---|---|---|---|---|
| 1 | Lesson | Greetings, names and introductions | GREET#core | 12 | 2 | Is 12 new items too many for the very first day? |
| 2 | Lesson | About me | PERSON#facts (+ numbers) | 12 | 4 | 13/30 and 15/50 contrast in the listening task |
| 3 | Lesson | Things around me | OBJECTS#core | 12 | 2 | Optional Smart Vision task |
| 4 | Lesson | Family and people | FAMILY#core | 12 | 1 | his / her contrast |
| 5 | Checkpoint 1 | Survival phrases | RESCUE#core | 12 | 0 | Tests days 1 to 4; about 15 weak items |
| 6 | Lesson | Daily routine and habits | ROUTINE#habits | 12 | 1 | Present simple only (I, you, we, they) |
| 7 | Lesson | Time, days, appointments | ROUTINE#time (+ third_person) | 12 | 4 | Numbers 60 to 100 and clock time in one day |
| 8 | Lesson | Asking questions | QUESTIONS#core | 12 | 0 | Question order and intonation |
| 9 | Lesson | Food and drink | FOOD#core | 12 | 3 | Optional Smart Vision task |
| 10 | Checkpoint 2 | Shopping and prices | SHOP#core | 12 | 0 | Tests days 6 to 9 plus shopping |
| 11 | Lesson | Places and directions | DIRECT#places | 12 | 1 | |
| 12 | Lesson | Transport and travel | DIRECT#transport | 12 | 1 | Sold-out twist in the roleplay |
| 13 | Lesson | Restaurant conversation | FOOD#restaurant | 12 | 2 | Wrong-dish twist |
| 14 | Lesson | Health and emergencies | HEALTH#core | 12 | 1 | Emergency phrases at normal speed |
| 15 | Checkpoint 3 | Plans and phone calls | PHONE#core | 12 | 0 | Listening target only (6 voicemails) |
| 16 | Lesson | Talking about yesterday | PAST#core | 12 | 1 | Past simple plus 8 irregular verbs |
| 17 | Lesson | Plans and future goals | FUTURE#core | 12 | 1 | going to and will |
| 18 | Lesson | Opinions, likes, describing | OPINION#core | 12 | 1 | 90-second talk |
| 19 | Lesson | Full conversation challenge | OPENCONV#challenge (+ TRAVELP#sim) | 10 | 4 | 40 weak items chosen by the learner's data |
| 20 | Final | Final assessment and report | OPENCONV#final | 0 | 0 | 25 weak items; components listed on the card |

Average new items on lesson days: about 11.9 (the 30-day path must stay lower, the 45-day path lower again).

## Checklist for the educator
1. **Pacing.** Days 1 to 18 each teach 12 new items. The blueprint says "about 9 to 12". Decide whether days 1, 2 and 7 should drop to 9 or 10.
2. **Order.** Does each day only use words and patterns taught earlier? Examples to check: day 7 uses "He starts at 9" (third person) after day 6 taught only I, you, we, they; day 12 uses present continuous; day 16 past simple comes before future (day 17).
3. **Load per day.** Count the minutes: is a 3-minute restaurant talk (day 13) and three back-to-back 3-minute talks (day 19, 540 seconds) realistic inside the speaking and roleplay blocks?
4. **Review (spaced).** Each lesson day lists the previous day and the day three days before as `review` units (1-day and 3-day ladder). Check that these are sensible. Checkpoint days 5, 10, 15 list every unit they test.
5. **Pass targets.** Days 5 and 10: speaking and listening 60 out of 100. Day 15: listening only, 60. Day 20: speaking and listening 60. These are proposals; the owner decides.
6. **Plain English.** All learner text is short and simple. Check each objective, task and outcome for natural wording and Hindi accuracy (`hi` is on every text).
7. **Banned claims.** No fluency, guarantee or certificate wording. Day 20 says "basic everyday communication" and "levels in the report are estimates".
8. **Speaking and listening variety.** No two days share the same task text (validator rule V6).
9. **Hindi.** Check Hindi meanings for the gender forms "सकता/सकती" and for the instruction wording.
10. **Optional tasks.** Smart Vision appears only on day 3 and day 9 and is never required.

## Points the educator or owner should decide
- Day 1 roleplay: the blueprint says "new classmate named Maya"; the GREET unit author made Maya a new neighbour at the gate. The card follows the unit.
- Day 2 listening: the blueprint says three short introductions; the card uses one longer introduction (Manoj) plus a "thirteen or thirty" number check, because that is what the unit has.
- Day 13 pattern: the blueprint also teaches "I would like vs I want"; the card links only `food.p.would_like`.
- Day 19: the TRAVELP "sim" set gives the hotel and city items; "buying a SIM card" is covered by the item "recharge".
- Phase keys `ph1` to `ph4` must match `programs/p20.json` (the contract does not name them).
- `components` (checkpoint and final test parts) is a card field added for days 5, 10, 15, 20; contract 7.7 mentions it but 4.4 does not show it. Confirm with the engine owner.

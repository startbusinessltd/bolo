# Review sheet: 45-Day Complete Learning day cards (M3 batch C)

File: `app/server/learning/content/days/en/p45.days.json` (45 cards, program `p45`, language `en`).
For the educator who signs off the content. Tick each line. Thresholds and timings are product defaults and are configurable.

## 1. Shape (check once)
- [ ] 45 cards, days 1 to 45 in order, none missing, none repeated.
- [ ] 40 LESSON days, 4 REVIEW_STAGE days (9, 18, 27, 36), 1 FINAL day (45).
- [ ] Stage keys: stage1 (day 9), stage2 (18), stage3 (27), stage4 (36), final (45). Phases s1 to s5 follow days 1-9, 10-18, 19-27, 28-36, 37-45.
- [ ] Every card has all nine elements (title, objective, vocabulary and phrases, speaking, listening, grammar, roleplay, homework with +15 min extension, expected outcome), and every English text has at least 4 words.
- [ ] No text promises fluency, a certificate or a guaranteed result. Day 45 says the report shows a practical level and skills keep growing with use.

## 2. Stage progression (does the path climb in a sensible order?)
| Stage | Days | What the learner can do at the end | Check |
|---|---|---|---|
| 1 Foundation | 1-9 | Greet, spell, numbers, say facts, 60-second introduction, objects, family, daily routine (I/you/we/they, then he/she/it and time) | [ ] |
| 2 Everyday communication | 10-18 | Questions, food, shopping, directions, transport, health, phone plans, past simple | [ ] |
| 3 Fluency development | 19-27 | Describe, opinions, future plans, stories in order and with background, follow-up questions, connected speech, compare and decide | [ ] |
| 4 Confident communication | 28-36 | Interview (two days), workplace talk, group discussion, short presentation (two days), customer service, advice and instructions | [ ] |
| 5 Real-world application | 37-45 | Travel problems, settling in a city, debate (two days), explaining simply, repair and natural phrases, real-world listening, full mock, final | [ ] |

- [ ] Tense order is gentle: present simple (7-8), past simple (17), going to / will (21), past continuous (23), present perfect (29). Nothing appears before its base.
- [ ] Deeper tasks appear where the plan needs them: storytelling (22-23), connected speech (25), interviews (28-29), presentations (32-33), debate (39-40), explanation (41), full mock (44).
- [ ] Speed of listening rises: slow only on days 1-9, slow plus normal on days 10-27, normal after day 28. Day 44 and 45 include a deliberate speed change.
- [ ] Roleplay turns rise from 6 (days 1-14) to 8 (days 15 and later). Surprise twists on days 33, 36, 37 and 44.

## 3. Daily load (30 minutes core, optional +15)
- [ ] New items per LESSON day: 5 or 6 on every day except day 44 (2, see doubt A). Cap is 8. Average is 5.75, lower than the 20-day and 30-day paths (checked by validator rule V8 once those files are in).
- [ ] Exposure-only items are 0 to 4 per day, so new plus exposure stays at or below 12.
- [ ] Day 5 has 3 extra exposure items and day 11 has 3; both are light.
- [ ] Every day has one grammar pattern (or the listed patterns) and one drill of 6 to 8 items.
- [ ] The +15 minute extension is optional on every lesson day and is never needed to finish the day. Day 45 has no extension.
- [ ] Spaced revision (1, 3, 7, 14 days) is done by the engine in the vocabulary block; the cards do not list revision items on lesson days.

## 4. Stage test coverage
| Stage day | Reviews days | Weak items | Speaking | Listening | Mini-test | Roleplay | Target |
|---|---|---|---|---|---|---|---|
| 9 | 1-8 | 25 | 6 min: intro, family, routine, number task | 5 min: introductions, numbers, times, routine | 10 sentences: be and do, present simple, this/that, possessives | First day at a language class | speaking 70, listening 70, overall 75 |
| 18 | 10-17 | 30 | 8 min: order, shop, directions, phone plan, past story | 6 min: shop, station, voicemail, doctor | 12 sentences | Travel day mixing ticket, cafe, directions | same |
| 27 | 19-26 | 30 | 8 min: story, opinion with counter-question, 3-minute chat | 6 min: quick speech, story, opinion | 12 items: past tenses, comparatives, connectors | Story plus reply to an opinion | same |
| 36 | 28-35 | 30 | 10 min: interview 4 min, presentation with questions, group turn | 6 min: interview, meeting, customer call | 12 items: present perfect, modals, polite requests | Interview with one surprise question | same |
| 45 | all | 30 | 12 min: intro, story, opinion, work or study situation, interview question, problem-solving roleplay | 10 min: conversation, announcement, voicemail, talk, speed change | 15 sentences across five stages | Roleplay from the learner's goal | same |
- [ ] Each stage test covers every unit taught in its stage (the review card lists all of them as `review` unit refs).
- [ ] Hard gate: a missed target unlocks targeted revision and a re-test, not a repeat of the whole stage (engine behaviour, contract 7.7).
- [ ] After three failed tries the app offers a few days of revision kindly; the lock stays.
- [ ] Day 44 uses about 35 personal weak items; day 45 uses the learner's top 30.

## 5. Optional hooks (never required)
- [ ] Smart Vision optional task on day 5 (objects) and day 11 (food).
- [ ] Human Exchange suggestion flag on days 27 and 36 (after stages 3 and 4), plus days 31 and 40 as in the blueprint. Flag only; the app shows it only when Human Exchange is on.

## 6. Language quality (read aloud)
- [ ] English is simple and natural; examples are India-flavoured (UPI, auto, chai, dhaba).
- [ ] Hindi lines (title, objective, expected outcome) are correct and simple; reviewed by a Hindi speaker.
- [ ] No brand names that need permission.
- [ ] Idioms on day 42 are only high-frequency ones; day 25 treats reductions as listening practice, not an accent to copy.

## 7. Open points for the educator
- A. Day 44 (OPENCONV has no new vocabulary) lists 2 filler phrases as new items so the day passes the "at least 1 new item" rule. Confirm, or allow 0 on the mock day.
- B. Item, pattern, prompt, script and roleplay ids for units not yet written follow the contract scheme (`unit.v.slug`, `unit.p.slug`, `unit.s.slug`, `unit.l.slug`, `unit.r.slug`). Real unit files may use other slugs (some use `.ph.` or `.f.` for phrases). Ids were already matched to the real files for the units that existed when this was written (see the report); the rest must be re-matched after M2 (run the validator, fix the listed ids).
- C. Stage and final cards carry an extra `components` list (test parts with minutes) as the contract mentions but does not give a shape. Confirm the shape with the engine author.
- D. The card has one speaking prompt id per day for most days (two for some). Confirm whether the engine needs one id per tier.

# FEAT-015: Curriculum from error patterns

| | |
|---|---|
| **ID** | FEAT-015 |
| **Status** | Not started |
| **Effort** | M (about 6-9 working days; first useful version about 3-4 days) |
| **Priority** | Medium. Makes the weekly plan feel personal. Cheap on today's code, but better when we have a database and events. |

## 1. In one minute
- Today the weekly plan is mostly generic. It only knows the weakest quiz skill.
- We will count which mistakes a learner repeats in real talks (for example "past tense", "articles") and build the plan and drills around them.
- Users care: practice on exactly the thing they get wrong.
- The business cares: personal plans are a reason to stay, and they make Bolo different from a fixed course.

## 2. The problem today
- `server/progress.js` `buildPlan()` asks the model for a 7-day plan using `planInput(mobile, profile)` (level, languages, goals, interests) and the weakest quiz skill `weakestSkill(r.stats.bySkill)`. If the model fails or is missing, `fallbackPlan()` returns a fixed template (Introduce yourself, words for your interest, quick quiz, scenario, talk, challenge, weekly assessment). `cleanPlan()` checks the shape (7 days, kinds talk/vocab/quiz/scenario/assessment, quiz refs from the `SKILLS` list).
- Real conversation mistakes are **not** used. They live on the phone in `Session.fixes` (`Correction[]`, from `/api/analyze`, up to 3 per talk) and in each tutor reply `correction` (one per turn). The server stores sessions inside the userdata document (`server/userdata.js`: up to 60 sessions, each with up to 20 fixes, transcripts only for the newest 20), but `buildPlan` never reads them.
- Quiz skills (`stats.bySkill`: correct/total per skill) feed `weakestSkill`; the Galaxy has 34 skills in data (`src/lib/data.ts`, groups such as Grammar: Present simple, Past simple, Articles, Prepositions...).
- The quiz bank is fixed (about 72 kB, `quizbank.ts`, 16 quiz ids).
- A correction has `wrong`, `right`, `note` but no category (tense, article, preposition...), so patterns cannot be counted reliably yet.

## 3. What the user will see
Before: Plan page shows 7 generic days.
After:
1. Plan header: "This week: past tense and articles" with a short reason ("You corrected these 9 times last week").
2. Daily items include a targeted drill: a mini quiz built from your own mistakes ("You said: I go yesterday").
3. Kai occasionally steers the talk to practise the focus ("Tell me what you did yesterday").
4. After a week, a small card: "Past tense mistakes: down from 9 to 4."

```
This week: Past tense
Day 2  Fix your own sentences (5 min)
Day 4  Roleplay: talk about last weekend
```

## 4. How it works (explained simply)
**Analogy:** a coach keeping a tally of what you keep getting wrong in practice matches, then planning the next training around the top two.

**Technical shape**
- Tag each correction with a category when it is created. Extend the tutor JSON (`/api/chat`) and `/api/analyze` with `correction.cat` from a fixed list (tense, article, preposition, word-choice, plural, word-order, pronunciation, other). The server validates the value with an allow-list in `cleanCorrection` (currently it only keeps `wrong`, `right`, `note`, `better`, `say`).
- Store the counts per week: `errorStats: { '2026-W49': { tense: 5, article: 3 } }` per user (in the userdata document first, a MySQL table such as `error_stats_weekly (user_id, week, cat, n)` after FEAT-002, updated with `INSERT ... ON DUPLICATE KEY UPDATE n = n + ?`). Because the phone sends the whole document, the server derives counts from `sessions[].fixes` on save, so the phone cannot invent them.
- Feed the plan: `planInput` adds `topErrors` (top 3 categories with counts); the plan prompt says "Focus on these", and `fallbackPlan` also uses them (so it works without AI).
- Build drills: for a category, generate 5 short exercises from the learner's own wrong and right pairs (reuse the `/api/generate` pattern, which refuses off-topic prompts and counts `daily('other')`).
- Steer the tutor: add one prompt line in `tutorSystem`: "Gently create chances to use: past tense".

| Item | Detail |
|---|---|
| Changed routes | `/api/chat` and `/api/analyze` return `correction.cat`; `/api/plan` includes `focus` and `reason` |
| New field | `errorStats` in the user document; `cat` on each fix (max 20 chars, allow-list) |
| Limits | plan refresh stays 6 per minute (`planmake`) and counts toward `DAILY_OTHER = 150`; keep 12 weeks of stats |
| Phone | `Plan.tsx` shows focus and reason; a new drill screen reuses quiz parts |

## 5. Decisions the OWNER must make
1. **How visible should error counts be?** Showing "9 mistakes" can discourage. Recommended: show progress and the focus, not raw failure counts.
2. **Who decides the categories?** Recommended: a linguist or teacher reviews the list (8-12 categories) once.
3. **Languages:** English first; other languages need their own categories. Recommended: English only first.
4. **Plan changes mid-week?** Recommended: refresh once a week and allow a manual refresh (limit already 6 per minute).
5. **Minors:** no change; same rules.

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | Add `cat` to corrections (prompt, cleaning, store types) | 100 sample replies show valid categories (allow-list enforced) | `server/index.js`, `src/lib/store.ts`, `src/lib/api.ts` | No |
| M2 | Server derives weekly `errorStats` from saved sessions | A test document with 10 fixes yields correct counts | `server/userdata.js`, `server/progress.js` | No |
| M3 | Plan uses `topErrors` (AI and fallback) and returns a reason | A test user with "tense" errors gets a tense-focused plan | `server/progress.js`, `src/screens/Plan.tsx` | **Yes: first release** |
| M4 | Personal drill ("fix your own sentences") | Drill built from 5 real corrections; XP rules unchanged | new drill screen, `src/screens/parts/QuizKit.tsx`, `server/index.js` (`/api/generate`) | No |
| M5 | Tutor steering line and "progress on your focus" card | After a week the card shows counts down or up | `server/index.js`, `Progress.tsx` | No |
| M6 | Move to the events/MySQL tables (FEAT-003, FEAT-002) | Same results after FEAT-002 | `server/` | No |

## 7. The first small step (one week)
- M1 only: add the category to corrections and check by hand that 50 real-looking replies get sensible categories. No UI change.

## 8. Test plan
- Unit: allow-list cleaning; counting from sessions; plan builder with and without a model (the fallback path).
- Evaluation set (FEAT-019): 50 learner sentences with expected categories, measure model agreement.
- Cannot be verified here: category accuracy on real learners, usefulness of drills. Needs real keys and real talks.

## 9. Risks and how to undo
- Wrong categories give wrong plans: show the reason so users can see and ignore it; allow "reset my focus".
- Overfitting to one mistake makes talks feel like a drill: tutor steering is gentle and capped.
- Rollback: flag `plan_errors_off` ignores `topErrors` and returns to the quiz-skill plan.

## 10. Production checklist
- Security: category values from an allow-list; counts computed on the server; limits as above.
- Privacy/DPDP: error counts are learning data; included in export and deleted with the account (they sit in the userdata document, already covered by `eraseUserData`).
- Cost: one extra field in existing replies; drills use `daily('other')`.
- Performance: counting 60 sessions is trivial.
- Accessibility: plain wording, no red failure colours.
- Failure paths: no data yet (new user) -> the existing template plan.

## 11. How we will know it worked
- Metrics: plan day completion rate (does exist in the plan `done` flags), repeat rate of the focused mistake over 4 weeks, D7 retention for users who see a personal plan.
- Admin panel: **not available yet** (needs FEAT-003 `plan_day_done` and `focus_shown`).

## 12. Dependencies
- Needs first: none to start. Better with FEAT-002 (tables), FEAT-003 (measure), FEAT-010 (memory of weak spots), FEAT-019 (evaluation set).

## 13. Open questions
- Should grammar mistakes in games count the same as mistakes in talks?
- Do we need a separate list of categories for each learning language?

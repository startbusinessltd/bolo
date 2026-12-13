# Rollout plan: Adaptive Learning (20, 30, 45-day paths), Smart Vision, Human Exchange, Learner Intelligence

**Status:** Beta-ready (not launched). Nothing below has been done yet.
**Switches (server settings file):** `PROGRAMS_ON`, `LEARNER_ON`, `VISION_ON`, `EXCHANGE_ON`, `CALL_CAPTIONS_ON`. Also required: MySQL, `AGE_GATE=1`, `MIN_AGE=18`.
**Who may flip them:** the Owner. **Time to turn off:** about 2 minutes (change the setting, restart; routes then answer 404, nothing is deleted).

## Before stage 1 (all owner items, none done yet)
1. Production MySQL exists, migrations 005, 006, 008-041 applied, backup taken.
2. English educator has reviewed the content; Hindi reviewer has checked the Hindi (`docs/content/REVIEW-INDEX.md`). Releases moved to `published` in the admin Learning tab.
3. `MIN_AGE=18`, `AGE_GATE=1` set in production.
4. STT daily limits decided and set (`DAILY_STT` 100 or more for program days).
5. Admin has a named person watching Exchange reports before `EXCHANGE_ON` is used.

## Stages
| Stage | Who sees it | How chosen | Move on when |
|---|---|---|---|
| 1 Internal | team phones, test numbers 90000xxxxx | by hand, switches on in a staging copy first | production checklist done, one full 30-day path walked on a real phone, no crash for 3 days |
| 2 Closed beta | about 20 invited adults | invite list; the switch is global, so the beta server runs with an invite-only user list (NOT BUILT: a per-user allow list does not exist; use the staging server) | 7 days: day-2 and day-7 return of beta people look healthy, no serious bug, AI cost per person inside the estimate |
| 3 10% | a tenth of adults | NOT BUILT (there is no percentage switch). Decide: build one, or skip to 100% after a longer beta | errors, cost and complaints flat for 7 days |
| 4 100% | all adults | switches on | 2-week review (`adaptive-learning-POST-LAUNCH-REVIEW.md`) |
Turn on in this order: `PROGRAMS_ON` + `LEARNER_ON`, then `VISION_ON` (stays pending until a provider is chosen), then `EXCHANGE_ON` last.

## Stop rule (decided before launch)
Turn the switch off if ANY of these happens:
- the server error rate on the new routes (500 or `SERVER_ERROR`) is above 2% for an hour;
- more than 2 serious bug reports in a day (wrong score, lost progress, wrong day shown);
- AI cost per active learner above the owner's number for 2 days in a row (estimate to confirm; see `AI_COST_LESSON_INR`);
- any report of an under-18 person reaching Exchange or camera, or any private photo or speech text found stored;
- an Exchange safety report that cannot be handled within 24 hours.

## What we watch
| Signal | Where | How often |
|---|---|---|
| New routes errors | server log, admin System page | daily |
| Learning analytics (starts, days done, drop-off, skills) | admin Learning tab, analytics | daily |
| Exchange cases and reports | admin Exchange tab | daily (hourly in the first week) |
| AI use and cost | admin Overview, usage `lesson` and `vision` | daily |
| Health | `/api/health`, uptime monitor | every few minutes |

## Message to users
"Guided 20, 30 and 45-day paths are new. Your level shown is an estimate, not a certificate."  (No fluency or exam claims. Owner to approve the wording.)

## Rollback steps
1. Set `PROGRAMS_ON`, `LEARNER_ON`, `VISION_ON`, `EXCHANGE_ON` to `0` in the settings file and restart (`server/DEPLOY.md` section 12).
2. Check `/api/health` and `/api/features` (all four `OFF_BY_SWITCH`).
3. A bad content release: admin Learning tab, retire it or roll it back.
4. Tell the Owner. Data is kept; learners continue where they stopped when it is switched on again.

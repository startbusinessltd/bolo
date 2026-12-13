# Production checklist: Adaptive Learning (programs, learner intelligence, camera, exchange)

Status: **Beta-ready, not launched.** A line is ticked only if it was run or read in this milestone (M12, 2026-12-11) on a TEST setup (test MySQL, stub AI, test phone numbers). Everything else says "not verified". Production was never touched.

## Security
- [x] Every new route needs sign-in unless public on purpose (`GET /api/features` is public on purpose). Tested: `qa/v19-security.mjs`, 59 learner routes answer 401 without a token; admin routes need `X-Admin-Key`.
- [x] A user cannot read or change another user's data (two accounts, every scoped route: 403/404, data unchanged). Note: 5 routes check body fields first and answer 400; they still change nothing.
- [x] Inputs are typed and size-limited; SQL strings, `__proto__` keys, arrays/strings as body, odd ids, 2 MB+ bodies (413) do not crash or leak.
- [x] Rate limits set on every learner route (static read of all route files) and 429 seen live on vision status, assessment start, exchange profile. Admin success calls have no rate limit (the admin key is the control); wrong keys are locked out.
- [x] No secret in code, logs or the app bundle: `src/` and `dist/` scanned for provider key patterns and key names; none found. (Not verified: git history.)
- [x] 18+ enforced on the server: no-age account 403 `ADULTS_ONLY`; an under-18 answer erases the account (MIN_AGE=18).
- [ ] Penetration test by a person: not verified.

## Privacy
- [x] No photo bytes or spoken text stored or logged (stub scan and tutor turn, then data folder, server output and every text/JSON column searched).
- [ ] No phone number stored or logged without need: admin answers hide numbers (tested); full log audit not verified.
- [x] Included in "Delete my account": all learning tables and the exchange tables checked by the test (no row left by mobile or uid). Export holds the learner's own data (tested for learning, exchange profile).
- [ ] KNOWN GAPS (see `adaptive-learning-DB.md`): `exchange_sessions`, `exchange_cases`, `exchange_case_events` are not in the export; `call_reports` keeps up to 13 learner sentences with no purge; the profile `retentionDays` setting is not used. Owner to decide before launch.
- [x] Backup note in `server/DEPLOY.md` section 12 (data lives in MySQL).

## Speed
- [ ] Fast on a slow phone and Fast 4G: not verified.
- [ ] App bundle growth: build is fine and the new screens are separate chunks; size delta not measured.
- [ ] Server reply time under load: not verified.

## Accessibility
- [ ] Tap targets, button names, light and dark theme, reduced motion, screen reader on camera and exchange: not verified (the UI scripts check the flows in a headless browser at 360 px, not accessibility).

## Failure paths
- [x] AI failure gives a calm "not measured" / degraded answer, never a fake score (v19-day, v19-assess).
- [x] DB down answers 503 `DB_DOWN` on program routes. (Exchange, calls and vision answer 500 `SERVER` instead; see API doc.)
- [ ] Offline, slow server, expired session on a real phone: not verified.

## Logs and monitoring
- [x] Failures are logged by code only (no SQL values, no text); photos and speech never logged (tested).
- [ ] Health page and admin System page show the learning state: partly (`/api/features` shows the reason); alerting not verified.

## Docs
- [x] `app/CHANGELOG.md`   - [x] `app/server/DEPLOY.md` (section 12)   - [x] `app/.env.example`   - [x] `docs/CODE-MAP.md`   - [x] the brief (status line)
- [x] API, DB, RUNBOOK, ROLLOUT-PLAN, REVIEW-INDEX written.

## Cost
- [ ] Cost per user per day: not verified (the estimate values in `.env.example` are placeholders; no real AI was used).
- [x] Daily caps exist: `DAILY_LESSON`, `DAILY_VISION` (and free-plan values) in `server/usage.js`; STT limit still to be decided by the owner.

## Rollback
- [x] Switch off turns it off (tested on a test server: every route 404, no data touched). Time on production: not verified.
- [ ] Old app version with new data and the other way round: not verified.
- [x] Data is kept whether the switch is on or off (tested).

## Tests run in M12 (test setup)
All 20 `qa/v19-*` scripts plus `v19-security` pass via `npm run test:v19`; see the table in `adaptive-learning-TEST-PLAN.md`. Not verified: real phone, microphone, real AI quality, real vision provider, production MySQL, Hindi and English quality, educator review.

**Signed off by the Owner:** <not signed>

# Production checklist: <feature>

Tick a line only if you checked it. Otherwise write "not verified" and why. The Owner signs at the end.

## Security
- [ ] Every new route needs sign-in (`requireAuth`) unless public on purpose
- [ ] A user cannot read or change another user's data (tested with two accounts)
- [ ] Every input is typed and size-limited (`server/safe.js` readers); wrong types do not crash the server
- [ ] Rate limits set (`limit()` in `server/auth.js`)
- [ ] No secret in code, logs or the app bundle

## Privacy
- [ ] No phone number, audio or full name stored or logged without need
- [ ] Included in "Delete my account" (`server/account.js`) and the data export
- [ ] Backup note added in `server/DEPLOY.md` if a new data file exists

## Speed
- [ ] Fast on a slow phone and Fast 4G
- [ ] App bundle did not grow much (lazy-load big parts)
- [ ] Server reply time measured (`qa/v4-latency.mjs` style)

## Accessibility
- [ ] Tap targets at least 44 px   - [ ] Buttons have names   - [ ] Light and dark theme   - [ ] Reduced motion respected

## Failure paths
- [ ] Offline   - [ ] Server error   - [ ] Slow server   - [ ] Expired session   - [ ] Learner sees a calm, plain message

## Logs and monitoring
- [ ] Failures are logged without personal data
- [ ] We can tell it is broken (health page, admin System page, crash reports)

## Docs
- [ ] `app/CHANGELOG.md`   - [ ] `app/server/DEPLOY.md`   - [ ] `app/.env.example`   - [ ] `docs/CODE-MAP.md`   - [ ] the brief

## Cost
- [ ] Cost per user per day estimated: <Rs>   - [ ] Daily cap exists (`server/usage.js`) or is not needed because: <why>

## Rollback
- [ ] Server switch turns it off in minutes (tested)
- [ ] Old version still works with the new data (and the other way round)
- [ ] Data is safe whether the switch is on or off

**Signed off by the Owner:** <name, date>

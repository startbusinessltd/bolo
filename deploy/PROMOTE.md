# Promote staging to production (one page)

Use this every time a version goes from the staging server (today: the dev server at `bolo.bsoft.ltd`) to the production server.
Do the steps in order. If any box cannot be ticked, stop and ask the developer. Nothing here needs you to read code.

**Rule 1:** production only ever gets a version that already ran on staging. **Rule 2:** production is deployed from a git TAG,
never from a branch or a loose folder. **Rule 3:** never copy staging accounts or data to production (see the end).

## A. On staging: prove the version is good
- [ ] The version has a tag, for example `v1.3.0` (the developer creates it with `git tag v1.3.0` and pushes it).
- [ ] CI is green for that commit (GitHub, tab Actions).
- [ ] Deployed to staging: `bash deploy/deploy.sh v1.3.0 --env staging` ended with "DEPLOYED OK".
- [ ] `node deploy/check-live.mjs https://<staging address> --label=staging --expect=latest` says `RESULT: PASS`.
- [ ] The restore drill passes on a computer: `node deploy/restore-drill.mjs` ends with "DRILL PASSED" (monthly, and after any backup change).
- [ ] A person used the app on a phone on staging: sign in, a lesson, a call between two phones with Wi-Fi off (TURN), the admin page opens.
- [ ] Nothing new in the server log that looks wrong: `journalctl -u bolo -n 100 --no-pager` (or your manager's log).

## B. On production: before deploying
- [ ] `/etc/bolo.production.env` exists, mode 600, owner root, and has: `NODE_ENV=production`, `AUTH_SECRET` (32+), `ADMIN_KEY` (16+),
      `FAST2SMS_API_KEY`, `TRUST_PROXY=1`, `DATA_DIR`, TURN values. The secrets are NOT the same as on staging.
- [ ] A fresh backup exists and the last restore drill is less than a month old.
- [ ] Someone named is on call for the next 2 hours (owner decision: who).
- [ ] `bash deploy/deploy.sh v1.3.0 --env production --dry-run` shows the plan and no "REFUSED".

## C. Deploy
- [ ] `bash deploy/deploy.sh v1.3.0 --env production`  -> "DEPLOYED OK". If it prints "DEPLOY FAILED, BUT NOTHING IS BROKEN" the old version is
      running again: tell the developer, do not retry blindly. If it says "ROLLBACK DID NOT BRING THE SERVICE BACK": call the person on call now.

## D. After deploying
- [ ] `node deploy/check-live.mjs https://<production address> --label=production --expect=latest` says `RESULT: PASS`.
- [ ] Go through `deploy/CHECKLIST.md` for production (the live-server items), at least the red ones.
- [ ] The uptime monitor is green; `lastBackup` is recent after the next night's backup.
- [ ] Write one line in `deploy/deploy.log` notes or the team chat: version, date, who deployed.

## If something is wrong later
Roll back: `ln -sfn /opt/bolo/releases/<older release> /opt/bolo/current` then restart (see `deploy/README.md`). The data folder is never changed by a deploy.

## Staging accounts and production
People who signed up on the dev/staging server gave their phone numbers for testing. **Do not copy `users.json` or any other staging data
into production** unless the owner has decided it is allowed (consent, privacy statement, what the people were told). The clean default
is: production starts empty, test accounts stay on staging.

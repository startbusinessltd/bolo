# Live server checklist (FEAT-020, milestone M1)

How to use: sit with the developer, go from top to bottom. Tick a line only when you saw the proof. Write the date and the initials.
Run the automatic part first (it changes nothing and needs no password):

```
node deploy/check-live.mjs https://bolo.bsoft.ltd --label=staging
```

Environment this page is about: **staging / dev server `bolo.bsoft.ltd`** (copy this file for production and re-tick it there).
"Checked 2026-12-03" = the owner looked from outside, read-only (M1 findings).

## A. Things the owner already learned (checked 2026-12-03, read-only, from outside)
| Item | Result | Status |
|---|---|---|
| Server up behind nginx with HTTPS and HSTS | yes | [x] checked 2026-12-03 |
| `GET /api/health` | `{"ok":true,"llm":true,"stt":true,"mithi":true,"auth":true,"sms":true}`: real AI, voice and SMS keys are set | [x] checked 2026-12-03 |
| `/api/account/export` | 401 = route exists (delete + export present) | [x] checked 2026-12-03 |
| `/api/voices` | 401 = exists | [x] checked 2026-12-03 |
| `/api/rtc/config` | 401 = exists | [x] checked 2026-12-03 |
| `/api/admin/ping` | 404 = **missing**: new admin panel is not there | [x] checked 2026-12-03 -> FIX: deploy newer code |
| `/api/me/data` | 404 = **missing**: no cloud saving | [x] checked 2026-12-03 -> FIX: deploy newer code |
| `/api/admin` | 200, the older Logins page | [x] checked 2026-12-03 |
| **Conclusion** | the live code is Bolo 1.2.0: no cloud saving, no moderation tools, no new admin panel | FIX LIST: item 1 below |

## B. Automatic (check-live.mjs, no login needed)
- [ ] Version level: the script prints `has:` and `missing:`. Goal: `missing: (nothing)`. Fix by deploying (`deploy/deploy.sh`).
- [ ] Health flags `llm stt mithi auth sms` all `yes` (a `NO` says which key to set).
- [ ] Headers: `Strict-Transport-Security` present, `X-Content-Type-Options: nosniff`, no `x-powered-by`.
- [ ] HTTPS certificate valid for more than 21 days (auto-renewing: `sudo certbot renew --dry-run` passes).
- [ ] Admin key set and long enough (new admin panel only: the script shows it).
- [ ] Server clock within 2 minutes of real time.

## C. On the server (needs a login: TODO owner: hosting provider, SSH user, how the app is run)
Find out how the app is run first: see "Which process manager do I have?" in `deploy/README.md`.

| # | Item | How to check | Good answer | Done |
|---|---|---|---|---|
| 1 | Version of the code | `cat /opt/bolo/current/RELEASE` (new layout) or `grep '"version"' <app>/package.json` | the version you intend (1.2.0 today; needs newer) | [ ] |
| 2 | `NODE_ENV=production` | `sudo grep -c '^NODE_ENV=production' /etc/bolo*.env` (do NOT print the file: it holds secrets) | `1` | [ ] |
| 3 | Production start check passes | `journalctl -u bolo -n 30` shows no "NOT STARTING" | none | [ ] |
| 4 | Secrets present, strong | `sudo awk -F= '/^(AUTH_SECRET|ADMIN_KEY)=/{print $1, length($2)}' /etc/bolo*.env` | `AUTH_SECRET` 32+ , `ADMIN_KEY` 16+ , no `CHANGE_ME` | [ ] |
| 5 | Settings file protected | `ls -l /etc/bolo*.env` | `-rw-------  root root` | [ ] |
| 6 | `FAST2SMS_API_KEY`, `TRUST_PROXY=1` set | same awk with those names (print length only) | non-empty / `1` | [ ] |
| 7 | TURN set | `awk -F= '/^TURN_(URLS|SECRET)=/{print $1, length($2)}' /etc/bolo*.env` and `deploy/turn/README.md` test | both present; two phones on mobile data connect | [ ] |
| 8 | Backup running | `sudo cat /var/lib/bolo/data/.last-backup`, `ls -l /etc/cron.d/bolo-backup`, monitor green | `lastBackupAt` under 36 h old | [ ] |
| 9 | Restore drill passed | `node deploy/restore-drill.mjs` and the real one in `deploy/RESTORE.md` | PASSED, date written here: ______ | [ ] |
| 10 | nginx WebSocket block | `sudo grep -A8 'location /api/ws' /etc/nginx/sites-enabled/*` | `Upgrade`, `Connection`, `proxy_read_timeout 3600s` | [ ] |
| 11 | nginx security | `curl -sI https://bolo.bsoft.ltd/api/health` | HSTS present; `Server:` does not show a version if possible | [ ] |
| 12 | Port 8787 not public | from another computer: `curl -m 5 http://<server-ip>:8787/api/health` | fails (timeout/refused) | [ ] |
| 13 | Disk space | `df -h /var/lib/bolo` | under 70 % used | [ ] |
| 14 | Memory / swap | `free -m` | not near full | [ ] |
| 15 | Time zone and clock | `timedatectl` | `System clock synchronized: yes`; zone known (India midnight is used for daily limits, in code, not by the OS zone) | [ ] |
| 16 | Firewall | `sudo ufw status` (or the provider's panel) | only 22, 80, 443 (+ TURN ports on the TURN host) | [ ] |
| 17 | SSH keys only | `sudo grep -E '^(PasswordAuthentication|PermitRootLogin)' /etc/ssh/sshd_config` | `no` / `no` or `prohibit-password` | [ ] |
| 18 | Uptime monitor | external monitor on `/api/health` (see `app/server/OPS.md`) | alert reaches a person within 5 minutes | [ ] |
| 19 | Who is on call | a name and a phone number written here: ______________ (TODO owner) | one named person who can restart and roll back | [ ] |
| 20 | Logs without phone numbers | `journalctl -u bolo -n 200 \| grep -E '[6-9][0-9]{9}'` | no lines | [ ] |
| 21 | Data folder permissions | `ls -ld /var/lib/bolo/data` | `drwx------ bolo bolo` | [ ] |
| 22 | Staging data not mixed with production | production has its own data folder and secrets | separate | [ ] |

## C2. Launch switches (Phase 1, set in the server's `.env`, then restart)
- [ ] `VOICE_STREAMING=1`: Kai starts speaking the first sentence at once. Try on staging, check the admin "Voice speed" page.
- [ ] `AGE_GATE=1`: required before the public launch (without it a child can join stranger calls on a tick box). Owner: legal review of the age policy first; DLT template for the consent SMS (`FAST2SMS_CONSENT_MESSAGE_ID`) when approved.
- [ ] `TURN_URLS` + `TURN_SECRET`: a TURN relay (`deploy/turn/README.md`). Without it many calls on Indian mobile networks never connect.
- [ ] Daily limits and cost: `DAILY_CHAT`, `DAILY_STT` (400 each by default) and the `AI_COST_*_INR` budget alert (`app/server/OPS.md`).

## D. Fix list (fill in)
1. Deploy newer code to the live server (cloud saving, moderation tools, new admin panel). Use `deploy/deploy.sh` after items C1-C6 are fine. Owner: ______ Date: ______
2. ____________________________________________
3. ____________________________________________

Signed off by (owner): ____________  date: ________

# Deploying the Bolo API

A short, practical guide for one Linux server (Ubuntu/Debian). The API listens on `127.0.0.1:8787` only; nginx puts
HTTPS in front of it. Every setting is described in `app/.env.example`.

## Operations at a glance

The scripts live in the `deploy/` folder at the root of the repository (paths below start there). Index: `deploy/README.md`.

| I want to... | Go to |
|---|---|
| Check what the live server runs (read-only) | `node deploy/check-live.mjs https://bolo.bsoft.ltd --label=staging`; the full list: `deploy/CHECKLIST.md` |
| Deploy a new version safely (rolls back by itself) | `bash deploy/deploy.sh <git tag> --env staging` (section 7) |
| Move a tested version to production | `deploy/PROMOTE.md` |
| Back up / restore / prove the restore works | `deploy/backup.sh`, `deploy/RESTORE.md`, `node deploy/restore-drill.mjs` (section 5) |
| Set up the call relay (TURN) | `deploy/turn/README.md` (section 4 below is the short version) |
| Alerts, uptime, disk, AI cost card | `app/server/OPS.md` |
| Switch on the age gate (minors) | Section 10 below; mis-taps and parent requests: `app/server/OPS.md` |
| Launch switches (streaming voice, age gate, TURN, cost limits) | `deploy/CHECKLIST.md` section C2 |
| Automatic checks on every change | `.github/workflows/ci.yml` |

**Two environments (recommended):** the current dev server is **staging** (try every version there first); a separate **production** server
comes before the public launch. Same scripts, `--env staging` or `--env production`; production refuses untagged builds and weak secrets.
Never copy staging accounts into production without a decision about the people's consent.

## 1. Install and configure

```bash
sudo apt install -y nginx certbot python3-certbot-nginx coturn
# Node 20+ from nodesource or nvm, then:
sudo useradd -r -m -d /opt/bolo bolo
# the simplest way: deploy/deploy.sh makes the first release (it needs REPO_URL once; see deploy/README.md and section 7).
# By hand: git clone <your repo> /opt/bolo/repo, then a folder /opt/bolo/releases/<time> and a link /opt/bolo/current to it.
sudo mkdir -p /opt/bolo/releases && sudo chown -R bolo: /opt/bolo
export REPO_URL=<your repo address> BOLO_ROOT=/opt/bolo
sudo mkdir -p /var/lib/bolo/data && sudo chown bolo: /var/lib/bolo/data && sudo chmod 700 /var/lib/bolo/data
sudo cp app/.env.example /etc/bolo.staging.env && sudo chmod 600 /etc/bolo.staging.env && sudo chown root: /etc/bolo.staging.env
#   (production server: /etc/bolo.production.env. A single /etc/bolo.env also works: deploy.sh falls back to it.)
sudo nano /etc/bolo.staging.env   # fill in AUTH_SECRET, FAST2SMS_API_KEY, ADMIN_KEY, GROQ_API_KEY, TRUST_PROXY=1, DATA_DIR, TURN_*
```

In production (`NODE_ENV=production`) the server **refuses to start** (exit code 1, with a plain message) if
`AUTH_SECRET` (32+ characters), `FAST2SMS_API_KEY` or `TRUST_PROXY` (1 or more) is missing. That is on purpose.

## 2. Run it: systemd (recommended)

`/etc/systemd/system/bolo.service`

```ini
[Unit]
Description=Bolo API
After=network.target

[Service]
User=bolo
WorkingDirectory=/opt/bolo/current/app
EnvironmentFile=/etc/bolo.staging.env
ExecStart=/usr/bin/node server/index.js
Restart=on-failure
RestartSec=3
# a damaged data file makes the server exit 1 on purpose; do not loop forever
StartLimitIntervalSec=60
StartLimitBurst=5
KillSignal=SIGTERM
TimeoutStopSec=30   # must stay above SHUTDOWN_GRACE_MS (10 s) plus time to save the data files
NoNewPrivileges=true
ProtectSystem=full
ReadWritePaths=/var/lib/bolo
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now bolo
journalctl -u bolo -f          # live log
```

Stopping with `systemctl stop` (SIGTERM) closes running calls cleanly and writes every data file.

**pm2 instead:** `npm i -g pm2 && pm2 start server/index.js --name bolo --update-env && pm2 save && pm2 startup`
(export the variables of the settings file first, or use an `ecosystem.config.cjs` with an `env` block; start it from `/opt/bolo/current/app`). Deploy with `PROCESS_MANAGER=pm2`. Not sure which manager you have? `deploy/README.md` has a 1-minute test.

In the unit file, `/opt/bolo/current` is the link that `deploy/deploy.sh` switches; `EnvironmentFile` is `/etc/bolo.production.env` on the production server (or a single `/etc/bolo.env`).

## 3. nginx (HTTPS, WebSocket, real client IP)

`/etc/nginx/sites-available/bolo` (then `ln -s` into `sites-enabled`, `sudo certbot --nginx -d api.example.com`)

```nginx
map $http_upgrade $connection_upgrade { default upgrade; '' close; }

server {
    listen 80;
    server_name api.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name api.example.com;
    # certbot fills in ssl_certificate / ssl_certificate_key

    client_max_body_size 25m;                     # speech uploads are up to 20 MB

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;      # overwrite, never append what a client sent
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }

    location /api/ws {                            # calls: WebSocket upgrade
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_read_timeout 3600s;                     # a call may last 30 minutes
        proxy_send_timeout 3600s;
    }
}
```

`TRUST_PROXY=1` in the settings file makes the API read the client address from `X-Forwarded-For`. Because nginx
overwrites that header, a client cannot fake it. Port 8787 is not reachable from outside (it listens on 127.0.0.1).

## 4. TURN server (voice calls fail on many mobile networks without it)

Phones behind carrier networks often cannot connect directly. A TURN relay fixes that.

`/etc/turnserver.conf`

```
listen-port=3478
tls-listening-port=5349
realm=turn.example.com
server-name=turn.example.com
fingerprint
use-auth-secret
static-auth-secret=SAME-VALUE-AS-TURN_SECRET
total-quota=100
no-multicast-peers
no-cli
# certificates from certbot for turn.example.com (needed for turns:)
cert=/etc/letsencrypt/live/turn.example.com/fullchain.pem
pkey=/etc/letsencrypt/live/turn.example.com/privkey.pem
# media relay ports: open these in the firewall too
min-port=49152
max-port=65535
# do not let the relay reach your own network
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
```

Set `TURNSERVER_ENABLED=1` in `/etc/default/coturn`, then `sudo systemctl enable --now coturn`.
Open in the firewall: UDP+TCP 3478, TCP 5349, UDP 49152-65535.

Matching variables in the settings file (`/etc/bolo.<env>.env`):

```
TURN_URLS=turn:turn.example.com:3478,turns:turn.example.com:5349
TURN_SECRET=SAME-VALUE-AS-static-auth-secret
```

The API then hands every signed-in app one-hour TURN credentials through `/api/rtc/config`.

## 5. Nightly off-site backup of the data folder

The data folder holds phone numbers: send it only to a place you control, encrypted. The scripts in `deploy/` do it:

```bash
sudo cp deploy/backup.env.example /etc/bolo-backup.env && sudo chmod 600 /etc/bolo-backup.env   # then fill it in (storage address, password)
. /etc/bolo-backup.env && restic init                 # restic mode, once. (tar mode needs no init)
sudo bash deploy/backup.sh                            # run once by hand and read the last line: "BACKUP OK"
sudo cp deploy/backup.cron /etc/cron.d/bolo-backup    # every night at 02:30 India time (21:00 UTC)
```

- `BACKUP_MODE=restic` (default): encrypted repository, 14 daily + 4 weekly copies kept (`KEEP_DAILY`, `KEEP_WEEKLY`). `BACKUP_MODE=tar`:
  one file per night in `BACKUP_DIR`, encrypted with `age` or `openssl`; without either the script warns loudly and the file is plain.
- It copies all the data files in one pass into a private temporary folder, checks every `.json` file parses, leaves out `*.tmp` and `tts-cache`,
  sends the copy off, then writes `$DATA_DIR/.last-backup` (mode 600, `{"lastBackupAt": ...}`) so the server and monitors can show the backup age.
  `HEALTHCHECK_PING_URL` is called on success and `<address>/fail` on failure. Exit codes are in the script header.
- Copying while the server runs is safe: files are written atomically (a copy is either the old or the new file).
- `.secret` (inside the data folder) is included if you do not set `AUTH_SECRET`; in production `AUTH_SECRET` is required, so keep it in your password manager too: a restored folder needs the same one.
- Retention is short on purpose (14 days + 4 weeks). A user who deletes their account is removed from the live files at once, and from
  backups when those expire; **say so in the privacy policy**.
- **Restore** (into a new folder, never over live data): `bash deploy/restore.sh --to /var/lib/bolo/restore-test`; the full page for a non-developer is
  `deploy/RESTORE.md`. **Drill:** `node deploy/restore-drill.mjs` (automatic, local, about a minute) and a real restore by a second person every month.

## 6. Uptime check

`GET https://api.example.com/api/health` answers `{"ok":true,...}` with HTTP 200 when the API is up (`llm`, `stt`,
`mithi` show which AI parts are configured/reachable). Point an external monitor at it (UptimeRobot, Better Stack,
healthchecks.io), every 1 to 5 minutes, alert by SMS/email on a non-200 answer or when the text `"ok":true` is missing.
Local self-check: `curl -fsS http://127.0.0.1:8787/api/health`.

## 7. Deploying a new version

```bash
bash deploy/deploy.sh v1.3.0 --env staging --dry-run   # look at the plan first (changes nothing)
bash deploy/deploy.sh v1.3.0 --env staging             # deploy; production: --env production (needs a git tag and strong secrets)
```

It makes `/opt/bolo/releases/<time>`, runs `npm ci --omit=dev`, builds the web assets only if `dist/` is missing, starts the new code once on a spare
port with an empty temporary data folder (the server's own production start check), switches `/opt/bolo/current`, restarts the service
(`PROCESS_MANAGER=systemd|pm2|docker|custom`, or `RESTART_CMD`), waits for `/api/health` to say `"ok":true`, and **switches back to the previous release by itself**
if it does not. The last 5 releases are kept; the data folder is never touched. Details and exit codes: `deploy/README.md`.
Afterwards: `node deploy/check-live.mjs https://api.example.com --label=staging`, and the log:

```bash
journalctl -u bolo -n 50 --no-pager      # look for "DATA FILE" or "NOT STARTING" lines
```

Crash reports from the app are collected in `<DATA_DIR>/client-errors.jsonl` (about 2 MB, then rotated to `.1`).
Reports about users are in `<DATA_DIR>/reports.jsonl`.

## 8. The learner's saved data (`userdata.json`)

The server keeps one private document per account (lessons, vocabulary, memory, level check, settings) in
`<DATA_DIR>/userdata.json`, so a reinstall, a new phone or a sign-out does not lose it. It is a plain JSON file like
the others: include it in the nightly backup (section 5; `userdata.json.bak` is the copy made at the last start).
Account deletion erases the document (file and `.bak`) and the data export contains it under `savedData`.
Limits: 600 KB per account, 120 saves and 600 reads per account per hour. Because it is one JSON file that is
rewritten as a whole on every save, a real database (for example PostgreSQL) is needed before many thousands of users.

## 9a. Admin panel (one page for everything)

**Open it:** `https://api.example.com/api/admin`. (The old address `/api/admin/moderation` still works: it sends you to the Reports tab.)
The pages are Overview, Reports, People, Activity and System. The same page works on a phone.

**The key**
- The key is the `ADMIN_KEY` environment variable (a long random value: `openssl rand -hex 24`). With no key set, the page says "Admin is not set up" and every admin route refuses.
- **In production (`NODE_ENV=production`) a key shorter than 16 characters switches the whole admin off** (answers 503 `KEY_WEAK`, the sign-in page says the key is too short, and one warning line is written when the server starts). The rest of the API keeps working. Outside production a short key is accepted (for tests).
- The key is typed on the sign-in page and sent only in the `X-Admin-Key` header, never in a web address. It is kept in the browser tab only (sessionStorage). "Keep me signed in on this device" keeps it in that browser (localStorage). Sign out removes both.
- Wrong keys are counted per IP address: after 10 in 15 minutes the server answers 429 `TOO_MANY` (even for the right key) until the 15 minutes are over, and the page says "Too many tries. Try again in N minutes." A correct sign-in does not reset anyone's count. `ADMIN_FAIL_MAX` changes the 10 (for tests).
- The admin routes send no CORS headers and refuse a browser preflight, so another website cannot call them from a visitor's browser. All admin answers are `Cache-Control: no-store`; the page has a strict Content-Security-Policy.

**What each page shows**
- Overview: numbers for today, the **App growth** card (below), the cases that need a person (under-age reports, "needs review"), and the newest sign-ins.
- Reports: the cases (people who were reported). Filters Open, Needs review, Paused, Banned, All with counts; search by username. Click a case for the timeline of reports and the buttons Dismiss, Pause 24 h, Pause 7 days, Ban, Lift (described in section 9). Ban and Lift ask "are you sure". After an action a message appears and the list updates.
- People: every account (name, masked number, joined, last sign-in, last used, sign-ins in the chosen 7/30/90 days, a badge if paused or banned). Read-only. Searchable (name or number) and sortable.
- Activity: tab "Moderation actions" (the audit log, newest first) and tab "Sign-ins to admin" (admin sign-ins and wrong keys).
- System: green or amber tiles for AI chat, speech to text, the studio voice server, SMS, the alert webhook, plus uptime, people waiting, live calls, accounts and the size of the data files. An amber tile says which setting to change (`GROQ_API_KEY`, `OPENROUTER_API_KEY`, `MITHI_URL`, `FAST2SMS_API_KEY`, `MOD_WEBHOOK_URL`). It never shows a key, number or name. It also has the **Age gate** card (counts per age group and a reset for a wrong age tap; section 10).

**The App growth card (Overview)**
Six tabs, a range (14, 30 or 90 days) and a chart type (Bars, Line, Area, Table). Everything is in India time and made only from numbers the server already keeps; nothing is estimated. Days before activity was first recorded are left empty (never drawn as zero).
- **Growth** = how many accounts you have at the end of each day. It counts the accounts that still exist (an account that was deleted is not in the list, so the past line does not include it). Tiles: total now, new in the range, growth % (only when there were accounts before the range started; otherwise just "+N").
- **New accounts** = accounts created each day (the account's `createdAt`).
- **Sign-ins** = how many sign-ins happened each day, plus a thin line for how many *different* people that was. A person who signs in three times counts three sign-ins and one person.
- **Daily active** (DAU) = different people who used the app that day (anyone in that day's "used the app" list, plus anyone who signed in). The line is the average of the last 7 days and only starts once 7 days of data exist.
- **Stickiness** = DAU divided by the different people active in the 30 days up to that day (DAU/MAU), as a percentage: "how many of your monthly users come back on a typical day". With less than 30 days of history the monthly number is smaller than the real one, so stickiness looks higher than it is (the card says so).
- **Retention** = of the accounts created in the range, the share who came back on a *later* India day. **D1** = used the app the next day. **D7** = used the app on any of the next 7 days. An account counts as "came back" only if it appears in the activity of a later day. Only complete days are used: an account must be at least 2 days old for D1 and 8 days old for D7, and activity must have been recorded for that day; younger accounts are left out of that number (the card says so). With nothing measurable the card says "Not enough data yet. Check back in a week."
- Limits: activity (sign-ins, used-the-app days) is kept 90 days, so every activity view and every comparison stops there; deleted accounts are not counted anywhere; "today" is not over yet, so it is drawn lighter and left out of averages and comparisons.

**View options** (the **View** button on the card, plus the chart type, Full screen and Download CSV buttons). The choices are remembered per device in the browser (`localStorage` key `boloAdminChart`).
- **Bars / Line / Area / Table**: four ways to look at the same numbers. The table is sortable (click a column), newest first, with a total or average row; on a phone it becomes cards with a sort menu.
- **Group by Day / Week / Month**: adds days up into Monday-start weeks (offered from the 30-day range) or months (90-day range). Averages stay averages. A week or month that is not finished, or only partly inside the range, is drawn lighter and marked "so far" so it is not mistaken for a drop.
- **Compare with the previous period**: draws the same number of days just before the range as a dashed, lighter series and shows "+25% vs the previous 14 days" (or "new" when the earlier period was zero). Today is left out on both sides. Only possible when the 90 kept days cover both periods (14 and 30 days) and, for activity views, when activity was recorded back then; otherwise the switch is off and says why. Not for Retention.
- **Running total** (New accounts, Sign-ins): adds up day by day.
- **Split: new vs returning** (Sign-ins): stacked bars of first sign-ins of new accounts (`isNew`) and sign-ins of returning people.
- **Full screen**: the chart or table large in a dialog (Esc closes, focus stays inside).
- **Download CSV**: saves the numbers of the current view (counts and dates only, no names or numbers) as `bolo-growth-<tab>-<range>d.csv`; made in the browser. A cell that starts with = + - or @ gets a leading apostrophe so a spreadsheet cannot run it as a formula.

**The endpoint:** `GET /api/admin/growth?days=14|30|90[&compare=1]` (same key, brute-force limit, weak-key rule, `no-store` and no-CORS rules as every admin route). `days` is a whole number from 1 (more than 90 is cut to the 90 kept; default 14; anything else answers 400 `BAD_DAYS`). It returns counts only: `{ from, to, days:[{ day, accounts, newAccounts, signIns, firstSignIns, returningSignIns, people, dau, mau30 }], activityFrom, retention:{ d1:{measured,returned}, d7:{...}, cohorts:[{ day, size, d1Returned, d7Returned, d1Measurable, d7Measurable }] }, generatedAt }`, plus `prev` (the same days shape for the period before) only with `compare=1`, and `null` when 90 kept days cannot cover two periods. It is built in one pass (sets per day, a sliding 30-day window), cached for about 10 seconds per `days`/`compare`, and measured at well under 300 ms for 5,000 accounts and 60 days of activity (a few ms when cached).

**Paging and speed:** lists are paged on the server (`limit` 1 to 200, default 50, plus `offset` and `search`; the page asks for 24 cases or 50 people at a time), so a very large database never sends thousands of rows. Totals and counts are always for everybody. The per-day numbers and the case list are cached for about 10 seconds, so several admins with auto refresh (every 60 s while the tab is visible) do not load the server. The reports and audit files are read from their end only (last 1 MB and 256 KB). An action sent twice with the same `requestId` is done once.

**What is logged:** `moderation-actions.jsonl` (every admin action, no numbers) and `admin-access.jsonl` (each admin sign-in and each wrong key: time, result and the first 8 characters of a hash of the IP; never the key or the IP; 512 KB, then rotated to `.1`). Include both in the nightly backup.

**Runbook: "a person was reported as under-age"**
1. You get a chat alert (if `MOD_WEBHOOK_URL` is set), or open the admin: the Reports badge and the "Needs attention" card on Overview show it. The person is already on a 24 hour hold.
2. Open Reports and click the red "Under-age" case. Read the timeline: who reported, how long the call was, whether it was counted.
3. Decide. Believe the reports: type a short note and press **Ban** (confirm). Not sure: press **Pause 7 days** to keep them out while you check. Wrong report: press **Dismiss**, and **Lift** if the hold should end now.
4. The action appears in Activity with your note. Nothing else is needed.

## 9. Moderation (reports, pauses, bans)

**Open the page:** `https://api.example.com/api/admin#/reports` (section 9a has the key rules, which apply to every admin page). The key is the `ADMIN_KEY` environment variable: set it to a long random value (`openssl rand -hex 24`) in
`.env` or the service file. **With no `ADMIN_KEY` set, every admin route (Logins and Reports) refuses everything.**
The page lists people who were reported, newest first; people who need a decision (under-age reports, third strike)
come first. "Open" = at least one report nobody has decided on; "All" also shows banned people and old decisions.
Mobile numbers are shown masked (`98xxxx3210`); the `uid` is the handle.

**Buttons**

| Button | What it does |
| --- | --- |
| Dismiss | The report is not a problem. It is marked dismissed, no longer counts toward the automatic 3-reporter pause, and the "needs review" flag goes. An existing pause is not ended (use Lift for that). |
| Pause 24 h / Pause 7 days | Pauses the person for that time, adds one strike, clears "needs review", marks the reports as acted on, and ends any call or search they have. |
| Ban | Permanent. They cannot search or start calls (they can still sign in and read). Asks "are you sure". Ends their call or search. |
| Lift | Ends a pause or a ban and clears "needs review". Strikes stay on the record. |

An optional note (up to 300 characters) is kept with the decision.

**Escalation (automatic, when 3 different people report the same person within 7 days)**

| Strike | Pause | Extra |
| --- | --- | --- |
| 1st | 24 hours | |
| 2nd | 7 days | |
| 3rd and later | 7 days | marked "needs review" and an alert is sent |

**Only an admin can ban.** The system never bans by itself, so a crowd of false reports cannot ban anybody.
**Under-age reports:** one report with the reason `underage` (first report by that person in 7 days, about a call from the
last 7 days) puts the person on a 24 hour hold at once, marks "needs review" and sends an alert. The hold ends by itself
after 24 hours unless an admin acts (Ban, a longer pause, Dismiss or Lift).

**Alerts (optional):** set `MOD_WEBHOOK_URL` to a Slack incoming-webhook URL (Discord: add `/slack` to its webhook URL;
Microsoft Teams: through a Workflows/Power Automate webhook that accepts `{ "text": "..." }`). The server posts a short
message for an under-age report, an automatic pause, a case that reaches "needs review" and an admin ban. No mobile
numbers in it. Set `PUBLIC_URL` (for example `https://api.example.com`) to add a link to the page. At most one alert per
person per hour; a failed or slow webhook (5 s limit) is only logged and never affects users.

**Deleted accounts:** when a banned person (or one with 2 or more strikes) deletes the account, a small record
(a keyed hash of the number, the ban flag, the strikes and the date; no number, no name) is kept in `moderation.json`
so the same number cannot start clean. It is applied again when that number registers. **Lift removes it**, but Lift needs
the person's `uid`, which only exists for a live profile: for a record whose account was deleted, first let them register
again (they sign in and the new account shows up), then Lift that new account. The record is keyed with the server secret
(`AUTH_SECRET`): changing the secret makes old records unreadable.

**Files and backup:** `moderation.json` (decisions and the records above, plus `.bak` made at each start),
`reports.jsonl` (every report; newest 5000 lines are shown) and `moderation-actions.jsonl` (an audit log of every admin
action: time, action, uid, username, note, report ids, never a number; about 2 MB then rotated to `.1`). Include all of
them in the nightly backup (section 5).

## 10. Age gate and minors (FEAT-007)

The age gate is **built but off**. With it off, the app works as before.
Read `docs/features/FEAT-007-PLAN.md` for the full rules. Get the lawyer's OK first.

**What it does when on**
- Every account is asked its birth month and year once (tap only).
- The server works out the age group. The phone never decides it.
- Under 13: a kind "ask a parent" screen, then the account is erased.
- 13 to 17: locked until a parent says yes with a code sent to the parent's phone.
  Then minor safe mode: no calls with strangers, no leaderboard, no public name,
  no analytics, a safer tutor.
- 18 and over: as today.

**Settings** (in the env file; all are in `app/.env.example`)

| Setting | Default | What it does |
|---|---|---|
| `AGE_GATE` | `0` | `1` = on. `0` = off (every age route answers 404). Answers are kept while off. |
| `AGE_MIN_YEARS` | `13` | Under this age: refused and erased. |
| `AGE_ADULT_YEARS` | `18` | From this age: adult. In between: parent consent, then safe mode. |
| `AGE_REQUIRE_KNOWN` | `0` | `1` = no tutor until the age is answered. Only after a forced app update (old apps never ask). |
| `AGE_CONSENT_VERSION` | `2026-12-v1` | Change it when the consent text changes. The app must show the same version. |
| `AGE_PARENT_MAX_CHILDREN` | `5` | One parent number can say yes for at most this many children. |
| `FAST2SMS_CONSENT_MESSAGE_ID` | empty | The DLT template id for the parent code. Empty = the sign-in template. |

**The SMS template (owner's job, before switching on)**
1. In the Fast2SMS / DLT portal, ask for a new template for the parent code.
   It must have the same variables, in the same order, as the sign-in template
   (`FAST2SMS_VARIABLES`: the code, then the minutes). Suggested words:
   "{#var#} is the code to allow your child to use Bolo. Share it only if you agree. Valid {#var#} min. - BSOFT"
2. Wait for approval. Put the new id in `FAST2SMS_CONSENT_MESSAGE_ID`.
3. Until then the parent gets the normal sign-in text. It works, but it does not say "consent".

**How to switch on**
1. Deploy the version that has the age screens to the phones first (the app must know the question).
2. On staging: set `AGE_GATE=1` (and `FAST2SMS_CONSENT_MESSAGE_ID` if approved). Restart.
3. Test there with test numbers, then do the same on production.

**What to check after switching on**
- Admin, **System** page, **Age gate** card says "Switch: on".
- Open the app on a test account: it asks the birth month and year.
- A 13-17 test account: the app is locked until the parent code is typed.
  After that: no calls, no leaderboard.
- The card counts move. "Not answered yet" falls as people open the app.
- The **Consent SMS today** tile (when the server counts it) tells you the SMS cost.
- `curl -H "X-Admin-Key: <key>" https://<host>/api/admin/age` answers counts (404 = still off).

**To switch off:** set `AGE_GATE=0` and restart. Nothing is deleted.
Mis-taps and parent requests: see `app/server/OPS.md`, "Age gate".

## 11. Phase 4 growth: certificate, goal tracks, friends (FEAT-030/031/032)

All three are **built but off**. Turn each on in the settings file and restart:
`CERTS=1` (level certificate), `TRACKS=1` (goal tracks + IELTS mock band), `FRIENDS=1` (friends and shared streaks;
works only together with `AGE_GATE=1`, see section 10: with the gate off the log says so and friends stay off).
Set `PUBLIC_URL` to the address people will open (default `https://bolo.bsoft.ltd`, no trailing slash).

- **Links must reach the API.** Certificate links are `PUBLIC_URL/c/<id>` and invite links `PUBLIC_URL/f/<code>`.
  With the nginx in section 3 (`location /` goes to the API) nothing more is needed. If `PUBLIC_URL` is a different
  site (for example a static web app), add `location /c/` and `location /f/` blocks there with the same
  `proxy_pass http://127.0.0.1:8787;` lines. Test: `curl -I https://<PUBLIC_URL host>/c/AAAAAAAA` answers 404 from the
  API (not the web app's page) when on.
- **Invite links that open the Android app (App Links).** The app asks Android to open `https://bolo.bsoft.ltd/f/...`
  itself. Android only does this when the site serves `/.well-known/assetlinks.json` with the app id `ltd.bsoft.bolo`
  and the SHA-256 fingerprint of the Play signing key (Play Console, App integrity). Without that file the link opens
  the browser page, which still works (it tells the friend to open Bolo). If `PUBLIC_URL` is not `bolo.bsoft.ltd`,
  change the host in `android/app/src/main/AndroidManifest.xml` too.
- **Cost:** certificates and friends use no AI. Each IELTS mock makes one AI call (counted in the daily allowance).
- **Data:** `certs.json` and `friends.json` in the data folder; both are in the account export and erased on account
  delete. Back them up with the rest of the folder.
- **To switch off:** remove the line (or set it to `0`) and restart. Nothing is deleted; old certificate links answer 404 while off.

## 12. Adaptive Learning: programs, learner, camera, exchange (milestones M1-M12)

Status: **Beta-ready, not launched.** Everything is **built but OFF**. Needs **MySQL** (never Postgres), `AGE_GATE=1` and `MIN_AGE=18` (launch is 18+ only).
Full docs: `docs/features/adaptive-learning-RUNBOOK.md` (steps), `-API.md`, `-DB.md`, `-ROLLOUT-PLAN.md`.

**Migrations.** Run `node server/db/migrate.js up` from `app/` with the MYSQL_* settings. New files: `005` and `006` (calls) and `008` to `041` (usage columns, programs, units, days, releases, rules, assessments, learner tables, enrollments, blocks, revision, reports, switches, audit, signals, recommendations, exchange). `007` and `042` to `045` belong to the camera (below), `046` to the level plans. A fresh database applies 46 migrations in total. Back up the database first.

**Seed the content (after the migrations, before any switch):**
1. `node server/learning/tools/validate-content.mjs --strict` (must say PASS).
2. `node server/learning/tools/seed-content.mjs --dry-run` (shows what would be written; changes nothing).
3. `node server/learning/tools/seed-content.mjs` (writes as `draft`; running it again writes nothing). Add `--env-file <path>` if the MYSQL_* settings are not in the environment.
4. After the English educator signs off: admin page, Learning tab, move each release `draft` -> `reviewed` -> `published`. Publishing needs a passing validator report. Nothing reaches a learner before `published`.

**Switches (settings file, then restart):** `PROGRAMS_ON`, `LEARNER_ON`, `VISION_ON` (+ `VISION_PROVIDER`, empty = pending), `EXCHANGE_ON`, `CALL_CAPTIONS_ON`. All default `0`. If MySQL or the age gate is missing the server still starts, the routes answer 404, and `GET /api/features` gives the reason. Raise `DAILY_STT` / `FREE_DAILY_STT` (100 / 60 or more) before turning `PROGRAMS_ON` on, and set `DAILY_LESSON`, `DAILY_VISION` as in `.env.example`.

**Level plans (`LEVELS_ON`, default `0`; needs `PROGRAMS_ON=1` and migration `046_level_progress`).** Every 5 lesson days are one level; the next one opens only after its lessons, its spoken practice and its checkpoint (`LEVEL_PASS_PCT`, default 70, per plan `LEVEL_PASS_PCT_P20` / `_P30` / `_P45`). With it on: no "one day per date" or "behind" lock, and the old milestone tests are not offered. Learners already on a plan are placed on their first read (levels with finished days count as passed, no score). Speaking sent through the server's speech-to-text is signed (`receipt`); other speech is accepted and counted as not verified. Set `AUTH_SECRET` so receipts survive a restart. To switch off: `LEVELS_ON=0` and restart; rows are kept.

**Roll out in steps** (see ROLLOUT-PLAN): internal numbers, closed beta, 10%, 100%. Turn on `PROGRAMS_ON` and `LEARNER_ON` first; `EXCHANGE_ON` last (needs a person watching reports).

**Rollback.** Switch off = set the switch to `0` and restart: routes answer 404, no data is deleted or changed, learners keep their progress. A bad content release: admin Learning tab, retire it or use rollback (learners already on it keep it). Do not run `migrate.js down` on a live database; the down lines are for test databases only.

**Ports.** The tests use only 8970 to 8999 (never 8787 or 5199). The production API stays on 8787.

**Account delete and export** cover every learning and exchange table (list in `adaptive-learning-DB.md`, with the known gaps).

**Not stored, by design:** photos, spoken or typed learner speech (only short error samples, 30 days; signals 180 days).

### Smart Camera Vision (photo scanning)
- Settings (server only): `VISION_ON`, `VISION_PROVIDER=cloudflare`, `CF_ACCOUNT_ID`, `CF_AI_TOKEN` (Workers AI permission only). Keep `VISION_ON=0` until the checks in `docs/prd/smart-camera-vision-release.md` are done. Cost estimates: `AI_COST_VISION_INR`, `AI_COST_VISION_ASK_INR`.
- Run `node server/db/migrate.js up` (migrations 007 `word_lessons`, 042 and 043 `visionask`, 044 `vision_blocks`, 045 `word_reports`) after a database dump.
- Question limits: `DAILY_VISION_ASK`, `FREE_DAILY_VISION_ASK`, `VISION_ASK_PER_PHOTO`. Which photos were scanned is kept in memory: run one server process, and after a restart learners scan again before asking.
- Word explanations use the `explain` text AI (`GROQ_API_KEY`, or your `AI_EXPLAIN_PROVIDERS`).
- A paused account (blocked photos) that asks for a review: decide, then `node server/learning/tools/vision-unblock.mjs <10-digit mobile>`. A block for a child image needs legal advice on reporting duties before it is lifted or ignored.

# Bolo operations guide: alerts, health and AI cost

Plain language. This is the "keep the shop open" page. It explains the messages the server sends you, the new boxes on the admin **System** page, the settings that control them, and what to do when something goes wrong.

All settings go in the server's environment file (usually `/etc/bolo.env`; the same names are in `app/.env.example`). After changing one, restart the service (`sudo systemctl restart bolo`).

---

## 1. Where alerts go

Bolo can post short messages to a chat channel using a **webhook** (a private web address that accepts messages). Slack, Discord (add `/slack` to the end of its webhook address) and most chat tools offer one.

| Setting | What it does | Safe example |
|---|---|---|
| `OPS_WEBHOOK_URL` | The webhook address. **Empty = no ops alerts at all.** Treat it like a password: anyone who has it can post to your channel. | `https://hooks.slack.com/services/T000/B000/xxxx` |
| `OPS_ALERT_FALLBACK` | Set to `1` to use `MOD_WEBHOOK_URL` (the moderation channel) when `OPS_WEBHOOK_URL` is empty. Default: off, so the two channels stay separate. | `1` or empty |
| `OPS_HOST_LABEL` | A name put at the start of every message so you know which server spoke. Default `bolo`. | `bolo-prod` |
| `OPS_ALERT_COOLDOWN_MIN` | The same kind of alert is sent at most once per this many minutes. Default `30`. | `30` |

Rules that protect you from noise: the same kind is never repeated inside the cooldown; at most **20 alerts per hour** in total (a hard limit); each message is sent in the background with a 5 second limit, so a slow or broken chat tool can **never** slow down or break the app. Messages never contain phone numbers, keys or links.

### How to test the alert channel
1. Open the admin page, go to **System**, find the **Alerts** card.
2. Press **Send test alert** and confirm. You should see a green "Test alert delivered" and the message should appear in your channel within seconds.
3. If it says the channel did not accept it, the webhook address is wrong or the chat tool is down. Check the address, then try again (a second press within a minute shows the last result instead of sending again).

Without the admin page, the same test can be run with: `curl -X POST -H "X-Admin-Key: <your admin key>" https://<your host>/api/admin/ops/test`.

---

## 2. The alerts, one by one

| Alert | Fires when | What to do |
|---|---|---|
| **Server started** | The API starts (after a deploy, restart or crash recovery). The message has the version and mode. | Nothing if you just deployed. If you did not, see "API down" below. |
| **Server shutting down** | The service is stopped on purpose (`systemctl stop/restart`, a deploy). | Nothing if planned. If not planned, find out who or what stopped it. |
| **Disk almost full** | Free space on the disk that holds the data folder is below `OPS_DISK_MIN_MB` (default 500 MB). Checked every 10 minutes. | See "Disk full". |
| **Error spike** | More than `OPS_5XX_PER_MIN` (default 20) server errors (HTTP 5xx) in one minute. | See "API down". |
| **AI trouble** | More than `OPS_AI_FAIL_PER_10MIN` (default 15) AI steps (tutor, speech to text, text to speech) failed or came back "degraded" in 10 minutes. | See "AI provider down". |
| **Unexpected error** | A bug nobody caught (the server keeps running; this is the last safety net). | Look at the logs; send the message to the developer. One per 30 minutes at most. |
| **Daily AI budget** | The estimated AI cost of today passes `AI_DAILY_BUDGET_INR`. Sent **once per day**. | See "Budget alert". |

Settings: `OPS_DISK_MIN_MB` (default 500; recommended `1000`), `OPS_5XX_PER_MIN` (default 20), `OPS_AI_FAIL_PER_10MIN` (default 15). The "started" and "shutting down" alerts use a shorter 2 minute cooldown so that a crash loop is still heard.

An alert about the server being **completely down** cannot come from the server itself. Also use an outside uptime monitor on `/api/health` (UptimeRobot, Better Stack or healthchecks.io; see `DEPLOY.md`).

---

## 3. Health details (for you and your monitoring)

The public address `GET /api/health` is unchanged and shows only yes/no flags: `ok`, `llm`, `stt`, `mithi`, `auth`, `sms`.

If `HEALTH_KEY` is set and you send it in a header (`X-Health-Key: <key>`), the answer also has:

| Field | Meaning |
|---|---|
| `disk` | `{ freeMB, ok }`: free space of the data disk, and whether it is above `OPS_DISK_MIN_MB`. `null` if this system cannot tell. |
| `lastBackupAt` | Time of the last backup. Read from the file `.last-backup` in the data folder, which `deploy/backup.sh` writes. `null` = unknown (never run, or the file is missing). |
| `turn` | `true` if `TURN_URLS` and `TURN_SECRET` are both set (the values are never shown). |
| `uptimeSec`, `version`, `nodeEnv` | How long the server has run, the app version and the mode. |

The admin **System** page shows the same facts as tiles.

---

## 4. Reading the System page

**Tiles.** A green dot means fine, amber means look at it, with a "How to fix" line.
- **Disk space**: free space. Amber when below the limit or unknown. Fix: delete old files/logs or make the disk bigger.
- **Last backup**: how long ago. Amber when older than **36 hours** or never recorded. Fix: run `deploy/backup.sh` and schedule it every night.
- **Call relay (TURN)**: amber when off. Without it, voice calls can fail on mobile data. Fix: set `TURN_URLS` and `TURN_SECRET`; see `deploy/turn/README.md`.

**AI use and cost.** Shows how many AI uses (chat, speech to text, text to speech, other) happened today, in the last 7 and 30 days, and the average per person who used AI today, plus a bar chart of the last 30 days.
- Everything about money is an **estimate**: uses multiplied by *your own* price guesses. It is not the provider's bill. Check the real bill at the provider now and then and adjust your prices.
- Until you set the prices, only counts are shown and the card says "Set prices to see cost".
- The budget bar shows today's estimated cost against your daily budget (amber from 80 percent, red when over).
- History is kept for 90 days as totals only (no names, no numbers). The same data is at `GET /api/admin/ai-usage?days=7|30|90`.

**Alerts.** Whether the channel is set, which alerts are on, and the last 20 alerts (time, kind, short text, delivered or not). The **Send test alert** button asks first, then sends one message.

### AI cost settings
| Setting | Meaning | Example |
|---|---|---|
| `AI_COST_CHAT_INR` | Rupees for one chat use | `0.30` |
| `AI_COST_STT_INR` | Rupees for one speech-to-text use | `0.15` |
| `AI_COST_TTS_INR` | Rupees for one text-to-speech use | `0.05` |
| `AI_COST_OTHER_INR` | Rupees for one other AI use (assess, analyse, explain, generate) | `0.40` |
| `AI_DAILY_BUDGET_INR` | Daily budget in rupees. `0` or empty = no budget alert. | `500` |

The examples are only illustrations. Work out your real numbers from the provider's price list and your first bills. `0` or empty means "unknown".

---

## 5. Runbook (what to do when...)

### API down
1. Check from outside: open `https://<your host>/api/health`. No answer or an error means down.
2. On the server: `sudo systemctl status bolo` and `sudo journalctl -u bolo -n 100 --no-pager`.
3. Common causes: a missing or wrong setting (the log says which; production refuses to start without `AUTH_SECRET`, `FAST2SMS_API_KEY`, `TRUST_PROXY`), a damaged data file (the log says "DATA FILE DAMAGED"; restore from backup, see `deploy/RESTORE.md`), a full disk, nginx not running (`sudo systemctl status nginx`).
4. Restart: `sudo systemctl restart bolo`. If a deploy caused it, roll back with the deploy script.
5. An **Error spike** alert while the API still answers usually means one feature is failing (a broken route or an overloaded server). The log lines start with `request failed:`.

### Stopping or restarting safely
On `systemctl stop/restart` (SIGTERM) the server stops taking new connections, lets running requests finish for up to `SHUTDOWN_GRACE_MS` (default 10 s), closes call sockets politely (calls drop; learners reconnect), saves every data file including the admin sign-in log, closes the MySQL pool, then exits 0. A second signal exits at once. Keep systemd `TimeoutStopSec` above `SHUTDOWN_GRACE_MS` (e.g. 30 s).

### AI provider down
1. Symptom: the **AI trouble** alert; learners see "I'm having a little trouble thinking right now" and no scores.
2. Check the provider's status page (Groq, OpenRouter) and that the account still has credit and the key is valid. The log lines start with `llm failed:` and show the reason (for example a 401 or 429 code).
3. Nothing is lost: the app falls back by itself. When the provider is back, the alert stops. If you changed a key, restart the service.

### Disk full
1. Symptom: the **Disk almost full** alert, or the Disk tile is amber.
2. On the server: `df -h` to see which disk, then `sudo du -sh /var/lib/bolo/* | sort -h` (use your data folder) to see what is big. The speech cache folder (`TTS_CACHE_DIR`, limit `TTS_CACHE_MB`) can be emptied safely. Old rotated logs (`*.jsonl.1`) can be deleted. System logs: `sudo journalctl --vacuum-size=200M`.
3. Never delete the `.json` data files. If space is still short, make the disk bigger.
4. A full disk can make saving fail and the server refuse changes, so act the same day.

### Budget alert
1. Symptom: "AI budget alert: estimated AI cost today is about ...". It is sent once per day.
2. Open System, **AI use and cost**. Is today's number really higher than usual (look at the bars)? Remember it is an estimate.
3. If it is real growth: fine, maybe raise the budget. If it is abuse or a loop: the per-person daily limits (`DAILY_CHAT`, `DAILY_STT`, `DAILY_TTS`, `DAILY_OTHER`) already stop one account; lower them, or pause the person from the Reports page.
4. Compare with the provider's dashboard and correct the `AI_COST_*_INR` prices if the estimate is off.

### Age gate (FEAT-007)
Only when `AGE_GATE=1`. How to switch it on: `DEPLOY.md`, section 10.

**The Age gate card (System page)**
- Counts only: 18 and over, 13-17 with consent, 13-17 waiting for a parent, not answered yet.
- Under 13 is erased, so it is only a count (when the server counts it).
- Consent SMS today = parent codes sent today (the SMS cost).
- Minors' events dropped = analytics not kept for minors.
- "Not counted yet" on a tile = this server version does not count it.
- It never lists people or numbers.

**Someone tapped the wrong age**
1. Check who is asking. It must be the account owner (or their parent), from that number.
2. System page, Age gate card, "Reset an account's age". Type the 10-digit number.
3. Press **Reset age**. Check the masked number in the question, then confirm.
4. Their age answer and any parent consent are removed. The app asks again at the next open.
5. It is written to Activity (moderation actions) with the number masked.
- Under 13 by mistake: the account is already erased. They just sign up again.

**A parent wants to withdraw consent**
1. Check it is the parent: the request should come from the parent's number that got the code.
   (We keep only a fingerprint of that number, so you cannot look it up. Ask for the child's number too.)
2. Reset the child's age (steps above). The consent is removed.
3. The app asks the age again. A 13-17 answer locks the app until a parent says yes again.
4. If the parent wants the account gone, see the next point.
- Note: after a reset the child could answer a false age. If you think so, ask for deletion instead.

**A parent wants the account deleted**
1. Easiest: the child opens the app, Profile, Delete my account. Everything goes at once.
2. If that is not possible, there is no admin delete button yet. Ask the developer
   to run the normal delete for that number (`deleteAccount` in `server/account.js`). Do not edit files by hand.
3. Reply to the parent when it is done. Keep no copy of the number in your notes.

---

## 6. For developers

- Code: `server/ops.js` (alerts, counters, health fields, `GET /api/admin/ops`, `POST /api/admin/ops/test`), `server/usage.js` (daily counters, `usage-history.json`, prices, budget), `server/admin.js` (`GET /api/admin/ai-usage`, extra fields on `/api/admin/system`).
- A failure to send an alert is logged as `ops alert (<kind>) failed: <error name>` (never the address).
- Tests: `node qa/v6-ops.mjs` starts its own servers on ports 8835-8839 and a local webhook listener. `BOLO_TEST_OPS=1` (never in production) adds a route that answers 500 on purpose for the error-spike test.

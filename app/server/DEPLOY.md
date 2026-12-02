# Deploying the Bolo API

A short, practical guide for one Linux server (Ubuntu/Debian). The API listens on `127.0.0.1:8787` only; nginx puts
HTTPS in front of it. Every setting is described in `app/.env.example`.

## 1. Install and configure

```bash
sudo apt install -y nginx certbot python3-certbot-nginx coturn
# Node 20+ from nodesource or nvm, then:
sudo useradd -r -m -d /opt/bolo bolo
sudo -u bolo git clone <your repo> /opt/bolo/app      # or copy the app folder
cd /opt/bolo/app/app && sudo -u bolo npm ci --omit=dev
sudo mkdir -p /var/lib/bolo/data && sudo chown bolo: /var/lib/bolo/data && sudo chmod 700 /var/lib/bolo/data
sudo cp .env.example /etc/bolo.env && sudo chmod 600 /etc/bolo.env && sudo chown root: /etc/bolo.env
sudo nano /etc/bolo.env        # fill in AUTH_SECRET, FAST2SMS_API_KEY, GROQ_API_KEY, TRUST_PROXY=1, DATA_DIR, TURN_*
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
WorkingDirectory=/opt/bolo/app/app
EnvironmentFile=/etc/bolo.env
ExecStart=/usr/bin/node server/index.js
Restart=on-failure
RestartSec=3
# a damaged data file makes the server exit 1 on purpose; do not loop forever
StartLimitIntervalSec=60
StartLimitBurst=5
KillSignal=SIGTERM
TimeoutStopSec=15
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
(export the variables of `/etc/bolo.env` first, or use an `ecosystem.config.cjs` with an `env` block).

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

`TRUST_PROXY=1` in `/etc/bolo.env` makes the API read the client address from `X-Forwarded-For`. Because nginx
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

Matching variables in `/etc/bolo.env`:

```
TURN_URLS=turn:turn.example.com:3478,turns:turn.example.com:5349
TURN_SECRET=SAME-VALUE-AS-static-auth-secret
```

The API then hands every signed-in app one-hour TURN credentials through `/api/rtc/config`.

## 5. Nightly off-site backup of the data folder

The data folder holds phone numbers: send it only to a place you control, encrypted. Example with `restic`
(any encrypted off-site tool works; `rclone` or `rsync` to another server is fine too):

```bash
# once:  restic -r s3:s3.amazonaws.com/your-bucket init     (put RESTIC_PASSWORD and the bucket keys in /etc/bolo-backup.env, chmod 600)
# /etc/cron.d/bolo-backup
30 2 * * * root . /etc/bolo-backup.env && restic -r "$RESTIC_REPOSITORY" backup /var/lib/bolo/data --exclude '*.tmp' --exclude 'tts-cache' && restic -r "$RESTIC_REPOSITORY" forget --keep-daily 14 --keep-weekly 4 --prune
```

Notes:
- Copying while the server runs is safe: files are written atomically (a copy is either the old or the new file).
- Keep the backup history short (above: 14 days + 4 weeks). A user who deletes their account is removed from the live
  files at once, and from backups when they age out; say so in the privacy policy.
- Test a restore once: `restic restore latest --target /tmp/restore` and start a copy of the API on another port with
  `DATA_DIR=/tmp/restore/var/lib/bolo/data`.
- Back up `.secret` (inside the data folder) too if you do not set `AUTH_SECRET`; in production `AUTH_SECRET` is required, so keep it in your password manager.

## 6. Uptime check

`GET https://api.example.com/api/health` answers `{"ok":true,...}` with HTTP 200 when the API is up (`llm`, `stt`,
`mithi` show which AI parts are configured/reachable). Point an external monitor at it (UptimeRobot, Better Stack,
healthchecks.io), every 1 to 5 minutes, alert by SMS/email on a non-200 answer or when the text `"ok":true` is missing.
Local self-check: `curl -fsS http://127.0.0.1:8787/api/health`.

## 7. After a deploy

```bash
sudo systemctl restart bolo && sleep 2 && curl -fsS https://api.example.com/api/health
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

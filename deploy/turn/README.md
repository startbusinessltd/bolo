# Bolo TURN relay: setup runbook

For the owner (what and why) and a junior developer (exact commands). Ubuntu 22.04/24.04 or Debian 12.

**Status: written and checked on paper and with local tests only. No real TURN server was available while writing this, so every step on a real server is UNVERIFIED until you do it. Section 15 lists exactly what was and was not tested.**

## 1. What this is, in one minute

Two learners in a voice call try to connect their phones directly. On many mobile networks (carrier-grade NAT, strict firewalls) that direct path is impossible, and the call fails after about 20 seconds. A **TURN server** is a post office in the middle: both phones send their audio to it and it passes the audio on. It needs a public address, a few open ports and a lot of bandwidth.

Think of two people in different buildings who cannot open each other's doors. The TURN server is a reception desk both can walk up to.

How Bolo uses it: the Bolo API (`GET /api/rtc/config`) gives each signed-in app a **temporary username and password valid for about one hour**, made from a shared secret (`TURN_SECRET`). coturn (the TURN software) checks them with the same secret. If `TURN_URLS` and `TURN_SECRET` are not set, the app gets only free Google STUN servers and calls on strict networks fail.

## 2. Decisions before you start

| Decision | Recommendation |
|---|---|
| Same server as the API? | **No. Use a separate small VPS.** TURN moves audio for every relayed call, so it eats bandwidth and can slow or crash the API; a separate server also limits the damage if it is attacked. |
| Where? | A region close to your users (for India: a Mumbai/Delhi/Bangalore region if your provider has one). Needs a **public IPv4 address**. |
| Size | 1 vCPU, 1 GB RAM is enough to start; bandwidth allowance matters more than CPU. |
| Domain | A name like `turn.<your-domain>` (for example `turn.bolo.app`) pointing to the VPS. Needed for the TLS certificate. |
| Who has the login | One named person with SSH key access. Do not share a root password. |

## 3. Create the server and the DNS name

1. Create the VPS with Ubuntu 22.04/24.04 (or Debian 12) and add your SSH key. Note its **public IPv4**.
2. At your DNS provider add an **A record**: `turn.<your-domain>` -> that IPv4. Wait until `ping turn.<your-domain>` shows the right IP.
3. Update and set the clock:

```bash
sudo apt update && sudo apt -y upgrade
sudo timedatectl set-ntp true
timedatectl            # "System clock synchronized: yes"
```

**The clock matters.** The credentials contain an expiry time. If the TURN server's clock and the API server's clock differ by more than a few minutes, logins fail. Keep NTP on for both servers.

## 4. Firewall (both on the VPS and in the provider's web panel)

| Port | Protocol | Why |
|---|---|---|
| 3478 | UDP and TCP | normal TURN |
| 5349 | TCP | TURN over TLS (`turns:`) |
| 49152-65535 | UDP | the audio relay itself |
| 80 | TCP | only while certbot gets the certificate (section 6) |
| 22 | TCP | SSH (limit to your own IP if you can) |

```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 3478/tcp
sudo ufw allow 3478/udp
sudo ufw allow 5349/tcp
sudo ufw allow 49152:65535/udp
sudo ufw enable
sudo ufw status
```

Many cloud providers also have a separate firewall or "security group" page: open the same ports there. This is the most common reason for "no relay candidate".

**Optional, some networks only allow port 443 (UNVERIFIED):** some office/school/hotel networks block everything except 443. coturn can listen for `turns:` on 443 (`--tls-port 443` in section 7, and open TCP 443). On a separate TURN VPS nothing else uses 443, so there is no conflict. If 443 is ever shared with a web server on the same machine, they cannot both listen on it without a TLS-sniffing proxy; that setup is not covered here. coturn also needs permission to bind a port below 1024: add `AmbientCapabilities=CAP_NET_BIND_SERVICE` in the systemd drop-in of section 9. None of this was tested.

## 5. Install coturn

```bash
sudo apt install -y coturn certbot nodejs
```

Node.js 18 or newer is needed only to run `gen-turn-conf.mjs`. Check `node -v`; on an older Ubuntu install Node from nodesource, or generate the config on your own computer and copy the file over.

On Debian/Ubuntu older than 22.04 also set `TURNSERVER_ENABLED=1` in `/etc/default/coturn` (newer packages ignore it; it does no harm).

Create the log folder:

```bash
sudo mkdir -p /var/log/turnserver
sudo chown turnserver:turnserver /var/log/turnserver
```

## 6. TLS certificate (certbot) and automatic renewal

The certificate is for `turn.<your-domain>`. Port 80 must be open and nothing else must use it.

```bash
sudo certbot certonly --standalone -d turn.<your-domain> --agree-tos -m you@example.com
```

Letsencrypt's folders are readable by root only, but coturn runs as user `turnserver`. So a **renewal hook** copies the files where coturn can read them and restarts coturn. Create `/etc/letsencrypt/renewal-hooks/deploy/coturn.sh`:

```bash
sudo mkdir -p /etc/coturn/certs
sudo tee /etc/letsencrypt/renewal-hooks/deploy/coturn.sh >/dev/null <<'EOF'
#!/bin/sh
# runs after every successful certificate renewal
set -e
D=/etc/letsencrypt/live/turn.<your-domain>
install -o turnserver -g turnserver -m 640 "$D/fullchain.pem" /etc/coturn/certs/fullchain.pem
install -o turnserver -g turnserver -m 600 "$D/privkey.pem"   /etc/coturn/certs/privkey.pem
systemctl restart coturn
EOF
sudo chmod +x /etc/letsencrypt/renewal-hooks/deploy/coturn.sh
# first copy now (the hook only runs on renewals):
sudo sh /etc/letsencrypt/renewal-hooks/deploy/coturn.sh || true
sudo certbot renew --dry-run
```

Replace `<your-domain>` everywhere. (Check `ls -l /etc/coturn/certs` shows both files.) A restart briefly interrupts calls relayed at that moment; renewal happens about every 60 days at a random time. `certbot renew --dry-run` must say "all simulated renewals succeeded"; `systemctl list-timers | grep certbot` shows the schedule.

## 7. Generate the coturn config

Copy the folder `deploy/turn/` from the repo to the TURN server (or just `gen-turn-conf.mjs`), then:

```bash
node gen-turn-conf.mjs --help
node gen-turn-conf.mjs --host turn.<your-domain> \
  --cert /etc/coturn/certs/fullchain.pem --pkey /etc/coturn/certs/privkey.pem
```

If the cloud shows a **private** IP on the machine (AWS, Oracle, Azure and others do), also add `--external-ip <PUBLIC IP> --private-ip <PRIVATE IP>`.

The script:

* writes `./turnserver.conf` (readable only by you, because it contains the secret);
* **generates a random secret and prints it once** with two ready lines for `/etc/bolo.env`.

**Copy the secret into a password manager immediately.** It is never shown again; if you lose it, you must generate a new one and change both servers (section 13).

Safe defaults (change with flags, see `--help`): 100 relay sessions in total, 6 per user name, 64,000 bytes/s per session (about 0.5 Mbit/s, ten times what voice needs), 2,000,000 bytes/s for the whole server (about 16 Mbit/s, room for very roughly 100 relayed calls at once if each uses about 100 kbit/s in total; a guess, see cost notes), relay ports 49152-65535, private/loopback/link-local/metadata addresses denied, TLS 1.0/1.1 off, CLI off, multicast off.

Install it and start the service:

```bash
sudo install -o root -g turnserver -m 640 turnserver.conf /etc/turnserver.conf
shred -u turnserver.conf          # remove the loose copy (it holds the secret)
sudo systemctl enable --now coturn
sudo systemctl status coturn --no-pager
sudo tail -n 30 /var/log/turnserver/turnserver.log
sudo ss -lntup | grep -E '3478|5349'
```

You want to see coturn listening on 3478 (udp and tcp) and 5349 (tcp) and no errors about the certificate.

## 8. Tell the Bolo API about it

On the **API server** (not the TURN server), put the two lines the script printed into `/etc/bolo.env`:

```bash
sudo nano /etc/bolo.env
#   TURN_URLS=turn:turn.<your-domain>:3478?transport=udp,turn:turn.<your-domain>:3478?transport=tcp,turns:turn.<your-domain>:5349?transport=tcp
#   TURN_SECRET=<the secret>
sudo chmod 600 /etc/bolo.env && sudo chown root:root /etc/bolo.env
sudo systemctl restart bolo
sudo systemctl status bolo --no-pager
```

The two secrets (`static-auth-secret` in `/etc/turnserver.conf` and `TURN_SECRET` in `/etc/bolo.env`) **must be identical**. The line `TURN_URLS` is one line with commas and no spaces (spaces would be trimmed anyway).

Quick check of what the API hands out (get a token by signing in on a test account; never paste a real user's token into chats):

```bash
curl -s -H "Authorization: Bearer <TOKEN>" https://<api-domain>/api/rtc/config
```

You should see a STUN entry and a TURN entry with `username` (looks like `1767225600:uXXXX`: a number, a colon, an id) and `credential`. The secret itself must not appear.

## 9. systemd hardening (optional but recommended; UNVERIFIED on a real server)

```bash
sudo systemctl edit coturn
```

Paste, save, then `sudo systemctl restart coturn` and check `systemctl status coturn` and the log. If coturn fails to start, remove lines one at a time (the first suspects are `ProtectSystem` and `ReadWritePaths`):

```ini
[Service]
NoNewPrivileges=yes
PrivateTmp=yes
ProtectHome=yes
ProtectSystem=full
ReadWritePaths=/var/log/turnserver
LimitNOFILE=65536
Restart=on-failure
RestartSec=5
# only if you chose turns: on port 443:
# AmbientCapabilities=CAP_NET_BIND_SERVICE
```

Also: SSH with keys only (`PasswordAuthentication no`), `sudo apt install unattended-upgrades`, no other services on this machine.

Log rotation (so the disk does not fill):

```bash
sudo tee /etc/logrotate.d/bolo-turn >/dev/null <<'EOF'
/var/log/turnserver/turnserver.log {
  weekly
  rotate 4
  compress
  missingok
  notifempty
  copytruncate
}
EOF
```

## 10. Verify it works (three levels)

**Level 1: the test page (about 2 minutes, from any phone).** Open `turn-test.html` (from this folder; email it to yourself or host it nowhere public). Paste the JSON from `/api/rtc/config` into the box and press "Run the test". Green text "TURN works: relay candidate found from ..." means this device reached your TURN server and the password was accepted. Red text means something is wrong: see the table in section 14. The credentials expire after about one hour, so paste fresh JSON each time.

**Level 2: command line on any Linux machine (optional, UNVERIFIED).** coturn ships `turnutils_uclient`:

```bash
SECRET='<the secret>'
U="$(( $(date +%s) + 3600 )):test"
P=$(printf %s "$U" | openssl dgst -sha1 -hmac "$SECRET" -binary | base64)
turnutils_uclient -u "$U" -w "$P" turn.<your-domain>
```

Success shows lines about an allocation being created (words like "allocate" and "success"). A "401" or "Unauthorized" means the secret or clock is wrong. (This is the same recipe the API uses: username `<expiry>:<id>`, password = base64 of HMAC-SHA1 of the username with the secret.)

**Level 3: the real proof (required before you call it done).** Two phones with two different test accounts, **Wi-Fi OFF on both, mobile data on**, start a call. Audio should connect within a few seconds and be heard both ways. If your two phones are on the same carrier, also try one on Wi-Fi and one on mobile data. While the call runs, `sudo tail -f /var/log/turnserver/turnserver.log` should show allocation lines for your user ids. If the call connects but the log shows nothing, the phones connected directly and TURN was not needed in that test: try different networks until you have seen a relayed call.

## 11. What to watch (monthly at least, weekly in the first month)

* **Bandwidth.** The provider's graph for the TURN VPS. Set a provider alert at 80 percent of the monthly allowance.
* **Quotas.** In the log, lines mentioning "quota" mean `total-quota` or `user-quota` was hit: calls are being refused. Raise with `--total-quota` and regenerate, but only if the bandwidth allows it.
* **Log.** `sudo grep -i -E 'error|denied|unauthorized|quota' /var/log/turnserver/turnserver.log | tail`. A stream of "Unauthorized" from many addresses can mean scanners (harmless without the secret) or a secret mismatch (calls failing).
* **Service.** `systemctl is-active coturn`; add the TURN host to your uptime monitor (a TCP check on port 3478 or 5349).
* **Certificate.** `sudo certbot certificates` shows the expiry date.

## 12. Cost notes

The server rent is small; **bandwidth is the real cost**. A rough guess (not measured): voice at about 30-50 kbit/s each way. A relayed call passes through the server in both directions, so one call minute is roughly 0.5-0.8 MB in and the same out; **about 30-50 MB per call hour**. If, say, a third of calls need the relay (a guess; it depends on the networks your users have), 1,000 call-hours per month would be roughly 10-15 GB. Many VPS plans include 1-20 TB, but some bill per GB: check your plan and set the alert.

The limits in the generated config (`max-bps`, `bps-capacity`, quotas) are your safety belt against a runaway bill.

## 13. Security warnings

* **An open relay is dangerous.** Without authentication anyone could use your server to attack others or hide traffic, and you would pay and be blamed. The config uses `use-auth-secret`, so only credentials made with your secret work. Never remove it.
* **Why `denied-peer-ip` matters.** Without it a user could ask the relay to connect to addresses inside the TURN server's own network, such as the cloud metadata address `169.254.169.254` or other private machines. The generated config blocks private, loopback, link-local (including metadata), carrier-NAT and reserved ranges, for IPv4 and IPv6. (The IPv6 range syntax was written from the coturn documentation and not tested on a real server; if coturn complains about a line in the log, tell the developer.)
* **The secret.** Keep it only in `/etc/turnserver.conf` (mode 640) and `/etc/bolo.env` (mode 600) and the password manager. Not in chats, tickets or the repo. Anyone with the secret can mint unlimited credentials.
* **Rotating the secret.** Generate a new config with `--force` (new secret), install it, restart coturn, update `TURN_SECRET` in `/etc/bolo.env`, restart `bolo`. **What it breaks:** calls in progress may drop within a few minutes (the phones renew their relay with the old password and are refused), and apps that already downloaded settings fail until their next call (each call fetches fresh settings, so new calls are fine). Do it at a quiet hour; rotate if the secret ever leaks, and when staff with access leave.
* Keep the server patched (`unattended-upgrades`) and do not run other services on it.

## 14. Troubleshooting

| Symptom | Likely cause | What to do |
|---|---|---|
| Test page: "No relay candidate", no errors listed | Firewall (server or provider panel), wrong DNS name, coturn not running | `systemctl status coturn`; `ss -lntup \| grep 3478`; check both firewalls; `ping turn.<domain>` |
| Test page shows 401/403/438 | Secret differs between `/etc/turnserver.conf` and `/etc/bolo.env`, or the settings are older than 1 hour | Compare the two secrets character by character; paste fresh JSON |
| Works at first, fails later or only on some days | **Clock difference** between the API server and the TURN server (the expiry is a time stamp) | `timedatectl` on both: NTP must be on; times within a minute |
| UDP works but `turns:` does not | Certificate missing/expired/unreadable by user `turnserver`, wrong name, port 5349 closed | `sudo certbot certificates`; `ls -l /etc/coturn/certs`; log lines about "cert"/"pkey"; `openssl s_client -connect turn.<domain>:5349` |
| coturn will not start | Config typo or unreadable cert | `sudo journalctl -u coturn -n 50 --no-pager`; remove the systemd hardening lines from section 9 to test |
| Relay candidate found but real calls still fail | Relay UDP port range blocked (49152-65535) | Open it in both firewalls; test on mobile data on both phones |
| Fails only on some office/school/hotel Wi-Fi | Network allows only 443 | Optional `turns:` on 443 (section 4, unverified) |
| Log shows "quota" | `total-quota`/`user-quota` reached | Check for abuse first; then raise the limit |
| Calls suddenly stop connecting, log is quiet | `TURN_URLS`/`TURN_SECRET` missing after a server rebuild | `sudo grep TURN /etc/bolo.env`; check the `/api/rtc/config` answer has a TURN entry |
| A call longer than an hour drops (if ever seen) | Credentials expire after one hour and renewals are refused | Report to the developer: the API would need longer-lived credentials (see the QA note in the report; unverified) |

## 15. What was and was NOT verified

Verified on a developer computer (no TURN server involved):

* The Bolo API's `/api/rtc/config` produces credentials in exactly coturn's expected scheme: `username = <expiry unix seconds>:<id>`, `credential = base64(HMAC-SHA1(secret, username))`; expiry about one hour ahead; no TURN entry when the variables are unset; the secret never appears in answers; sign-in required; 60 requests per minute limit (`app/qa/v6-turn.mjs`, 30 checks passed).
* `gen-turn-conf.mjs` output parses and contains all intended keys (test mode).
* `turn-test.html` runs in headless Edge: with unreachable fake credentials it shows the red "No relay candidate" message; with a simulated relay candidate it shows the green message.

**NOT verified (needs your real server):** that coturn accepts the generated config and the credentials; the IPv6 `denied-peer-ip` syntax; `turns:` and port 443; the systemd hardening; the renewal hook; real bandwidth numbers; and above all a **real two-phone call on mobile data**, which is the only final proof.

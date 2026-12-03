# deploy/ : keeping Bolo running

Everything here is for one Linux server (Ubuntu/Debian) with nginx in front, as described in `app/server/DEPLOY.md`.
No file in this folder contains a secret. Hosting provider, login user, backup storage and who is on call are
**owner decisions**: places that need them show a placeholder like `CHANGE-ME` or `<your-server>`.

## The tools (one command each)

| I want to... | Run this | File |
|---|---|---|
| See what version the live server runs and whether it is healthy (read-only, safe) | `node deploy/check-live.mjs https://bolo.bsoft.ltd --label=staging` | `check-live.mjs` |
| Go through the full "is the server set up right" list | open it and tick it | `CHECKLIST.md` |
| Put a new version on the server, with automatic rollback | `bash deploy/deploy.sh v1.3.0 --env staging` | `deploy.sh` |
| Only rehearse a deploy (changes nothing) | add `--dry-run` | `deploy.sh` |
| Back up the data folder now | `sudo bash deploy/backup.sh` | `backup.sh`, `backup.env.example`, `backup.cron` |
| Restore a backup into a NEW folder | `bash deploy/restore.sh --to /var/lib/bolo/restore-test` | `restore.sh`, `RESTORE.md` |
| Prove that backup + restore really work (on your own computer, 1 minute) | `node deploy/restore-drill.mjs` | `restore-drill.mjs` |
| Move a tested version from staging to production | follow the page | `PROMOTE.md` |
| Set up the voice-call relay (TURN) | follow the guide | `turn/README.md` |
| Alerts, uptime monitor, AI cost card | follow the guide | `app/server/OPS.md` |

Automatic checks on every pull request (typecheck, build, server tests): `.github/workflows/ci.yml`.

## Two servers, one set of scripts (recommended layout)

| | Staging (the current "dev server") | Production (later, before the public launch) |
|---|---|---|
| Purpose | Try every new version here first. Run `check-live.mjs` and the restore drill here. | The server real users use. |
| Address | `bolo.bsoft.ltd` today | a separate server and address (owner decision) |
| Settings file | `/etc/bolo.staging.env` | `/etc/bolo.production.env` |
| Deploy command | `deploy.sh <tag> --env staging` | `deploy.sh <tag> --env production` |
| Rules | any tag/branch, weak secrets only warn | **a real git tag only**, clean build, strong secrets or it refuses |

If you only have one server for now, use `--env staging` on it (or `--env production` once its settings file passes the guards).
A server with a single `/etc/bolo.env` (as in `DEPLOY.md`) also works: `deploy.sh` falls back to that file.

**Never copy the accounts of a dev/staging server into production** without a decision: people gave their phone numbers for
that server, and production needs its own consent and privacy statement. Production starts with its own empty data folder.

## Which process manager do I have? (find out in 1 minute)

The deploy script restarts the API after switching versions. How it restarts depends on how the API is run on the server.
Log in to the server and try these, one at a time. The first one that shows "bolo" tells you the answer.

| Command | If you see the Bolo app listed / "active (running)" | Use |
|---|---|---|
| `systemctl status bolo` | `Active: active (running)` | `PROCESS_MANAGER=systemd` (default) |
| `pm2 ls` | a line named `bolo` (or `server`) with status `online` | `PROCESS_MANAGER=pm2` |
| `docker ps` | a container whose name or image mentions bolo | `PROCESS_MANAGER=docker` |
| none of the above, but a hosting panel (cPanel, Plesk, "Node.js app" button) | the panel has a Restart button | `PROCESS_MANAGER=custom` and set `RESTART_CMD` to the command the panel documents (often `touch tmp/restart.txt`) |

Last resort, to see what is listening: `sudo ss -ltnp | grep 8787` shows the program name on the API port.

What each choice runs (change with `RESTART_CMD="..."` if your server differs):

| `PROCESS_MANAGER` | Restart | Notes |
|---|---|---|
| `systemd` | `sudo systemctl restart bolo` | service name via `SERVICE_NAME` |
| `pm2` | `pm2 restart bolo --update-env` | app name via `SERVICE_NAME` |
| `docker` | `docker compose up -d --build` (if a compose file is in the release) else `docker restart bolo` | with plain `docker restart` the container must mount `/opt/bolo/current` |
| `custom` | whatever `RESTART_CMD` says | `RESTART_CMD` is also available for the others as an override |

Put the choice in your shell or in a small file you source before deploying:
`export PROCESS_MANAGER=pm2 SERVICE_NAME=bolo`.

## How a deploy works

```
bash deploy/deploy.sh v1.3.0 --env staging
  1 settings + guards   2 new folder from the git tag   3 npm ci, build if needed
  4 START CHECK: the new code is started once on a spare port with EMPTY temporary data (production secret check runs here)
  5 switch "current" to it and restart       6 wait for /api/health = ok:true   (retries, about 40 s)
    -> not healthy: switch back to the previous release, restart, wait again, say so (exit 1)
    -> rollback also fails: loud message (exit 3): a person must act
  7 keep the last 5 releases
```

Server folder layout (default `BOLO_ROOT=/opt/bolo`): `repo/` (git clone), `releases/<time>/`, `current` (link to the release in use),
`deploy.log` (one line per deploy). The data folder (`/var/lib/bolo/data`) and the settings file are outside and are never touched.
The service must run from `/opt/bolo/current/app` (see `app/server/DEPLOY.md`, section 2).
First time on a server: `export REPO_URL=<your git address>` once, or `git clone` into `/opt/bolo/repo` yourself.

Exit codes: `0` deployed, `1` failed but the old version runs (or nothing changed), `2` refused by a guard or wrong use, `3` rollback failed.
Roll back by hand later: point `current` at an older folder in `releases/` (`ln -sfn /opt/bolo/releases/<older> /opt/bolo/current`) and restart.

## What was tested here, and what was not

Tested on a Windows computer (Git Bash): `restore-drill.mjs` (25 steps pass), `deploy.sh` with a fake service (good deploy, broken
release stopped by the start check, broken release rolled back by the health check, release pruning, dry run, weak-secret refusal),
`check-live.mjs` against a new-style and an old-style local server. **Not tested:** the real live server, real restic and S3,
systemd/pm2/docker restarts (their commands are standard but unrun), the production git-tag guard against a real repository,
and the GitHub Actions file (YAML checked, never executed). Windows has no symbolic links without Developer Mode, so the tests used
a stand-in file for `current` (`ALLOW_NO_SYMLINK=1`, tests only); on Linux the real link is used.

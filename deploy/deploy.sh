#!/usr/bin/env bash
# Bolo SAFE DEPLOY for one Linux server (layout of app/server/DEPLOY.md). If the new version does not come up healthy, the
# old version is put back automatically. Plain-language guide: deploy/README.md. Promote staging to production: deploy/PROMOTE.md.
#
#   bash deploy/deploy.sh v1.3.0 --env staging              deploy a git tag (or commit) to the staging server
#   bash deploy/deploy.sh v1.3.0 --env production           same, with the strict production guards
#   bash deploy/deploy.sh v1.3.0 --env staging --dry-run    only check and show the plan, change nothing
#   bash deploy/deploy.sh --local-dir /path/to/checkout --env staging      deploy a folder (for tests)
#
# WHAT IT DOES, IN ORDER
#   1. Reads the settings file of the environment (/etc/bolo.<env>.env, or BOLO_ENV_FILE) and applies the guards.
#   2. Makes a new folder  $BOLO_ROOT/releases/<time>  from the git tag (git archive: no .git folder, nothing local is included).
#   3. npm ci --omit=dev ; builds the web assets only if dist/ is not there.
#   4. START CHECK: starts the new code once on a spare port with an EMPTY temporary data folder. This runs the server's own
#      production check (missing/weak secrets stop it). If it does not come up, NOTHING live is touched and you get the reason.
#   5. Switches the `current` link to the new folder and restarts the service (PROCESS_MANAGER, below).
#   6. Waits for /api/health to say ok:true (retries). If it never does: switches back to the previous release, restarts,
#      waits again, and tells you. The data folder is never touched by a deploy.
#   7. Keeps the last 5 releases (never the running or the previous one).
#
# THE GUARDS
#   production: needs a real git TAG (a branch name or loose commit is refused), refuses --local-dir unless it is a clean checkout
#               exactly on a tag, and refuses weak or placeholder secrets (AUTH_SECRET under 32 characters, ADMIN_KEY under 16,
#               FAST2SMS_API_KEY empty, TRUST_PROXY missing, anything still saying CHANGE_ME).
#   staging:    any tag, branch or commit; weak secrets give a warning only.
#
# SETTINGS (environment variables or the settings file; none of them is a secret)
#   BOLO_ROOT=/opt/bolo          where releases/ and current live
#   REPO_URL / REPO_DIR          git address (first time) / the local clone, default $BOLO_ROOT/repo
#   APP_SUBDIR=app               the folder inside a release that has package.json and server/
#   PROCESS_MANAGER=systemd      systemd | pm2 | docker | custom
#   SERVICE_NAME=bolo            service / pm2 app / container name
#   RESTART_CMD="..."            overrides the restart of the chosen manager completely (runs with bash -c)
#   HEALTH_URL                   default http://127.0.0.1:<PORT from the settings file, else 8787>/api/health
#   HEALTH_RETRIES=20 HEALTH_INTERVAL=2   (seconds)       KEEP_RELEASES=5
#   PRECHECK_PORT=8839           spare port for the start check            SKIP_INSTALL=1  skip npm (tests only)
#   BUILD_WEB=auto|1|0           build dist/ with vite when missing (auto)
# FLAGS  --env NAME  --local-dir DIR  --dry-run  --skip-precheck (tests only)  --help
#
# EXIT CODES  0 deployed and healthy | 1 failed, old version is running again (or nothing was changed) | 2 refused by a guard / wrong use
#             3 FAILED AND THE ROLLBACK FAILED TOO: the service needs a person NOW (see the message)
set -euo pipefail
umask 022

say()  { printf '%s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }
warn() { printf 'WARNING: %s\n' "$*" >&2; }
die()  { local c="$1"; shift; printf '\nERROR: %s\n' "$*" >&2; exit "$c"; }

REF=""; LOCAL=""; ENVNAME="staging"; DRY=0; SKIP_PRE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --env) ENVNAME="${2:-}"; shift 2;;
    --local-dir) LOCAL="${2:-}"; shift 2;;
    --dry-run) DRY=1; shift;;
    --skip-precheck) SKIP_PRE=1; shift;;
    -h|--help) sed -n '2,45p' "$0"; exit 0;;
    -*) die 2 "unknown option $1 (try --help)";;
    *) [ -z "$REF" ] || die 2 "only one tag/commit can be given"; REF="$1"; shift;;
  esac
done
case "$ENVNAME" in staging|production) ;; *) die 2 "--env must be staging or production";; esac
[ -n "$REF" ] || [ -n "$LOCAL" ] || die 2 "give a git tag (for example v1.3.0) or --local-dir DIR  (try --help)"
[ -z "$REF" ] || [ -z "$LOCAL" ] || die 2 "give a tag OR --local-dir, not both"

BOLO_ROOT="${BOLO_ROOT:-/opt/bolo}"
APP_SUBDIR="${APP_SUBDIR:-app}"
PROCESS_MANAGER="${PROCESS_MANAGER:-systemd}"
SERVICE_NAME="${SERVICE_NAME:-bolo}"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
HEALTH_RETRIES="${HEALTH_RETRIES:-20}"
HEALTH_INTERVAL="${HEALTH_INTERVAL:-2}"
PRECHECK_PORT="${PRECHECK_PORT:-8839}"
BUILD_WEB="${BUILD_WEB:-auto}"
REPO_DIR="${REPO_DIR:-$BOLO_ROOT/repo}"
ENVF="${BOLO_ENV_FILE:-/etc/bolo.$ENVNAME.env}"
# one-server setups (app/server/DEPLOY.md) use a single /etc/bolo.env: accepted when the per-environment file does not exist
if [ -z "${BOLO_ENV_FILE:-}" ] && [ ! -r "$ENVF" ] && [ -r /etc/bolo.env ]; then ENVF=/etc/bolo.env; fi
case "$PROCESS_MANAGER" in systemd|pm2|docker|custom) ;; *) die 2 "PROCESS_MANAGER must be systemd, pm2, docker or custom";; esac

LABEL="$ENVNAME"
banner() { say ""; say "############################################################"; say "#  BOLO DEPLOY   environment: $(echo "$LABEL" | tr a-z A-Z)   $( [ "$DRY" = 1 ] && echo '(DRY RUN: nothing is changed)')"; say "############################################################"; }
banner
say "version : ${REF:-local folder $LOCAL}"
say "root    : $BOLO_ROOT      settings file: $ENVF      process manager: $PROCESS_MANAGER${RESTART_CMD:+ (RESTART_CMD set)}"

# ---- tools ---------------------------------------------------------------------------------------------------------
for t in node npm tar; do command -v "$t" >/dev/null 2>&1 || die 2 "$t is not installed"; done
if [ -n "$REF" ]; then command -v git >/dev/null 2>&1 || die 2 "git is not installed"; fi
http_get() {   # prints the body of a GET, empty on any failure
  if command -v curl >/dev/null 2>&1; then curl -fsS -m 5 "$1" 2>/dev/null || true
  elif command -v wget >/dev/null 2>&1; then wget -q -T 5 -O - "$1" 2>/dev/null || true
  else node -e 'fetch(process.argv[1],{signal:AbortSignal.timeout(5000)}).then(r=>r.ok?r.text():"").then(t=>process.stdout.write(t)).catch(()=>{})' "$1" || true; fi
}
healthy() { http_get "$1" | grep -q '"ok":true'; }
wait_healthy() {   # $1 url ; returns 0 when healthy within the retries
  local i=0
  while [ "$i" -lt "$HEALTH_RETRIES" ]; do
    if healthy "$1"; then return 0; fi
    i=$((i + 1)); sleep "$HEALTH_INTERVAL"
  done
  return 1
}

# ---- 1. settings file and guards ------------------------------------------------------------------------------------
step "1. Settings and guards ($ENVNAME)"
[ -r "$ENVF" ] || die 2 "settings file $ENVF is missing or not readable. Create it from app/.env.example (sudo chmod 600), or point BOLO_ENV_FILE at it."
envget() { ( set -a; . "$ENVF" >/dev/null 2>&1 || true; eval "printf '%s' \"\${$1:-}\"" ); }
S_NODE_ENV="$(envget NODE_ENV)"; S_AUTH="$(envget AUTH_SECRET)"; S_ADMIN="$(envget ADMIN_KEY)"; S_SMS="$(envget FAST2SMS_API_KEY)"; S_PROXY="$(envget TRUST_PROXY)"; S_PORT="$(envget PORT)"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:${S_PORT:-8787}/api/health}"

problems=""
add_problem() { problems="$problems
  - $1"; }
placeholder() { case "$1" in *CHANGE_ME*|*change_me*|*changeme*|*your-*|*replace-with*) return 0;; esac; return 1; }
[ "${#S_AUTH}" -ge 32 ] && ! placeholder "$S_AUTH" || add_problem "AUTH_SECRET must be 32+ random characters (openssl rand -hex 32), not a placeholder"
[ "${#S_ADMIN}" -ge 16 ] && ! placeholder "$S_ADMIN" || add_problem "ADMIN_KEY must be 16+ random characters (openssl rand -hex 24), not a placeholder"
[ -n "$S_SMS" ] && ! placeholder "$S_SMS" || add_problem "FAST2SMS_API_KEY is empty or a placeholder"
case "$S_PROXY" in ''|0|*[!0-9]*) add_problem "TRUST_PROXY must be 1 (or more) behind nginx";; esac
[ "$S_NODE_ENV" = production ] || add_problem "NODE_ENV is '$S_NODE_ENV' in the settings file (it should be production)"

if [ "$ENVNAME" = production ]; then
  if [ -n "$problems" ]; then die 2 "PRODUCTION REFUSED: the settings file has weak or missing values:$problems"; fi
  if [ -n "$LOCAL" ]; then
    command -v git >/dev/null 2>&1 || die 2 "PRODUCTION REFUSED: --local-dir needs git to prove the folder is a clean tagged checkout"
    [ -z "$(git -C "$LOCAL" status --porcelain 2>/dev/null || echo dirty)" ] || die 2 "PRODUCTION REFUSED: $LOCAL is not a clean git checkout (uncommitted changes, or not git at all)"
    git -C "$LOCAL" describe --exact-match --tags HEAD >/dev/null 2>&1 || die 2 "PRODUCTION REFUSED: $LOCAL is not exactly on a git tag"
  else
    [ -d "$REPO_DIR/.git" ] || [ -d "$REPO_DIR/objects" ] || [ -n "${REPO_URL:-}" ] || die 2 "no repository: set REPO_URL (first time) or REPO_DIR"
  fi
  say "production guards: passed"
else
  if [ -n "$problems" ]; then warn "staging settings are weaker than production would allow:$problems"; else say "settings look production-grade"; fi
fi

# ---- source -----------------------------------------------------------------------------------------------------------
step "2. Source"
if [ -n "$REF" ]; then
  if [ ! -d "$REPO_DIR/.git" ] && [ ! -d "$REPO_DIR/objects" ]; then
    [ -n "${REPO_URL:-}" ] || die 2 "$REPO_DIR is not a git clone and REPO_URL is not set"
    [ "$DRY" = 1 ] && say "(dry run) would clone $REPO_URL into $REPO_DIR" || { mkdir -p "$(dirname "$REPO_DIR")"; git clone --quiet "$REPO_URL" "$REPO_DIR"; }
  fi
  if [ -d "$REPO_DIR" ]; then git -C "$REPO_DIR" fetch --quiet --tags --prune 2>/dev/null || warn "git fetch failed: using what the clone already has"; fi
  if [ "$ENVNAME" = production ]; then
    git -C "$REPO_DIR" rev-parse -q --verify "refs/tags/$REF" >/dev/null 2>&1 || die 2 "PRODUCTION REFUSED: '$REF' is not a git tag. Tag the tested version first (git tag v1.3.0), push it, then deploy it."
  fi
  COMMIT="$(git -C "$REPO_DIR" rev-parse --verify "$REF^{commit}" 2>/dev/null)" || die 1 "'$REF' not found in the repository"
  say "tag/commit $REF = ${COMMIT:0:12}"
else
  [ -d "$LOCAL/$APP_SUBDIR" ] || die 2 "$LOCAL/$APP_SUBDIR does not exist"
  COMMIT="local"; say "folder $LOCAL"
fi
# "current" is a symbolic link on a real server. Where links are not allowed (Windows test runs) a small file holds the same path.
get_current() { if [ -L "$BOLO_ROOT/current" ]; then readlink "$BOLO_ROOT/current"; elif [ -f "$BOLO_ROOT/current.release" ]; then cat "$BOLO_ROOT/current.release"; fi; }
PREV="$(get_current || true)"
say "running now: ${PREV:-(nothing yet: first deploy)}"

if [ "$DRY" = 1 ]; then
  step "DRY RUN PLAN (nothing was changed)"
  say "would create  $BOLO_ROOT/releases/<time> from ${REF:-$LOCAL}"
  say "would run     npm ci --omit=dev in $APP_SUBDIR, build web assets only if dist/ is missing"
  say "would start the new code once on port $PRECHECK_PORT with an empty temporary data folder (the server's own start check)"
  say "would switch  $BOLO_ROOT/current and restart with: ${RESTART_CMD:-the $PROCESS_MANAGER default}"
  say "would wait for $HEALTH_URL (up to $((HEALTH_RETRIES * HEALTH_INTERVAL)) s); on failure switch back to ${PREV:-(no previous release: cannot roll back)}"
  say "keeps the last $KEEP_RELEASES releases"
  exit 0
fi

# one deploy at a time
mkdir -p "$BOLO_ROOT/releases"
LOCK="$BOLO_ROOT/.deploy.lock"
mkdir "$LOCK" 2>/dev/null || die 2 "another deploy seems to be running ($LOCK exists). If you are sure it is not, remove that folder."
PRE_PID=""; PRE_DIR=""
cleanup() {
  [ -n "$PRE_PID" ] && { kill "$PRE_PID" 2>/dev/null || true; sleep 1; kill -9 "$PRE_PID" 2>/dev/null || true; }
  [ -n "$PRE_DIR" ] && rm -rf "$PRE_DIR"
  rm -rf "$LOCK"
}
trap cleanup EXIT

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
REL="$BOLO_ROOT/releases/$STAMP"
mkdir -p "$REL"
log() { printf '%s %s env=%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "$ENVNAME" "${2:-}" >> "$BOLO_ROOT/deploy.log"; }

# a half-made release must not stay behind
fail_early() { rm -rf "$REL"; log FAILED_BEFORE_SWITCH "$*"; printf '\nDEPLOY STOPPED. Nothing live was changed: %s is still running.\n' "${PREV:-nothing}" >&2; die 1 "$*"; }

if [ -n "$REF" ]; then
  git -C "$REPO_DIR" archive "$COMMIT" | tar -x -C "$REL" || fail_early "could not export $REF from git"
else
  ( cd "$LOCAL" && tar --exclude=.git --exclude=node_modules -cf - . ) | tar -x -C "$REL" || fail_early "could not copy $LOCAL"
fi
[ -f "$REL/$APP_SUBDIR/package.json" ] || fail_early "$APP_SUBDIR/package.json not found in the new release"
printf 'ref=%s\ncommit=%s\nenv=%s\nbuilt=%s\n' "${REF:-$LOCAL}" "$COMMIT" "$ENVNAME" "$STAMP" > "$REL/RELEASE"
say "release folder: $REL"

# ---- 3. install and build --------------------------------------------------------------------------------------------
step "3. Install and build"
if [ "${SKIP_INSTALL:-0}" = 1 ]; then say "(install skipped: SKIP_INSTALL=1)"; else
  ( cd "$REL/$APP_SUBDIR"
    if [ -f package-lock.json ]; then npm ci --omit=dev --no-audit --no-fund; else warn "no package-lock.json: using npm install"; npm install --omit=dev --no-audit --no-fund; fi ) || fail_early "npm install failed"
  if [ ! -f "$REL/$APP_SUBDIR/dist/index.html" ] && [ "$BUILD_WEB" != 0 ] && ls "$REL/$APP_SUBDIR"/vite.config.* >/dev/null 2>&1; then
    say "dist/ is not prebuilt: building the web assets (needs the dev packages for a moment)"
    ( cd "$REL/$APP_SUBDIR" && npm ci --no-audit --no-fund && npx vite build && npm prune --omit=dev --no-audit --no-fund ) || fail_early "web build failed"
  fi
fi

# ---- 4. start check ------------------------------------------------------------------------------------------------
step "4. Start check (the new code, empty temporary data, spare port $PRECHECK_PORT)"
if [ "$SKIP_PRE" = 1 ]; then warn "start check skipped (--skip-precheck): only for tests"; else
  PRE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/bolo-precheck.XXXXXX")"
  PRE_LOG="$PRE_DIR/start.log"
  ( set -a; . "$ENVF" >/dev/null 2>&1 || true; set +a
    cd "$REL/$APP_SUBDIR"
    export PORT="$PRECHECK_PORT" DATA_DIR="$PRE_DIR/data" TTS_CACHE_DIR="$PRE_DIR/tts" MOD_WEBHOOK_URL=""
    exec node server/index.js ) > "$PRE_LOG" 2>&1 &
  PRE_PID=$!
  ok=0; i=0
  while [ "$i" -lt 30 ]; do
    if healthy "http://127.0.0.1:$PRECHECK_PORT/api/health"; then ok=1; break; fi
    kill -0 "$PRE_PID" 2>/dev/null || break
    i=$((i + 1)); sleep 1
  done
  kill "$PRE_PID" 2>/dev/null || true; sleep 1; kill -9 "$PRE_PID" 2>/dev/null || true; PRE_PID=""
  if [ "$ok" != 1 ]; then
    say "---- what the new version said when it tried to start ----"; tail -n 25 "$PRE_LOG" || true; say "----------------------------------------------------------"
    fail_early "the new version does not start (see above). Typical causes: a missing secret in $ENVF, or a code error."
  fi
  say "the new version started and answered /api/health"
fi

# ---- 5. switch and restart -------------------------------------------------------------------------------------------
do_restart() {
  local cur="$BOLO_ROOT/current"; [ -L "$cur" ] || cur="$(get_current)"
  if [ -n "${RESTART_CMD:-}" ]; then BOLO_CURRENT="$cur" BOLO_RELEASE_DIR="$(get_current)" bash -c "$RESTART_CMD"; return; fi
  case "$PROCESS_MANAGER" in
    systemd) sudo systemctl restart "$SERVICE_NAME";;
    pm2)     pm2 restart "$SERVICE_NAME" --update-env;;
    docker)  local d="$cur"; ls "$d"/compose.y*ml "$d"/docker-compose.y*ml >/dev/null 2>&1 || d="$d/$APP_SUBDIR"
             if ls "$d"/compose.y*ml "$d"/docker-compose.y*ml >/dev/null 2>&1; then ( cd "$d" && docker compose up -d --build )
             else docker restart "$SERVICE_NAME"; fi;;
    custom)  die 3 "PROCESS_MANAGER=custom needs RESTART_CMD";;
  esac
}
switch_to() {   # $1 = release folder
  rm -rf "$BOLO_ROOT/current.release"
  ln -sfn "$1" "$BOLO_ROOT/current" 2>/dev/null || true
  if [ ! -L "$BOLO_ROOT/current" ]; then
    rm -rf "$BOLO_ROOT/current"        # the shell made a plain copy instead of a link: remove it
    [ "${ALLOW_NO_SYMLINK:-0}" = 1 ] || die 3 "could not make a symbolic link $BOLO_ROOT/current"
    printf '%s' "$1" > "$BOLO_ROOT/current.release"
  fi
}

step "5. Switch to the new release and restart"
[ "$PROCESS_MANAGER" != custom ] || [ -n "${RESTART_CMD:-}" ] || fail_early "PROCESS_MANAGER=custom needs RESTART_CMD"
switch_to "$REL"
say "current -> $REL"
if do_restart; then say "restart command finished"; else warn "the restart command reported an error"; fi

step "6. Waiting for $HEALTH_URL"
if wait_healthy "$HEALTH_URL"; then
  log DEPLOYED "${REF:-$LOCAL} $STAMP"
  # keep the newest KEEP_RELEASES, never the running or the previous one
  n=0
  for d in $(ls -1 "$BOLO_ROOT/releases" | sort -r); do
    n=$((n + 1))
    [ "$n" -le "$KEEP_RELEASES" ] && continue
    [ "$BOLO_ROOT/releases/$d" = "$PREV" ] && continue
    rm -rf "${BOLO_ROOT:?}/releases/$d"
  done
  say ""
  say "DEPLOYED OK: ${REF:-$LOCAL} is running on $ENVNAME (release $STAMP). Previous release kept for rollback: ${PREV:-none}."
  say "Next: node deploy/check-live.mjs <address> --label=$ENVNAME"
  exit 0
fi

# ---- rollback ---------------------------------------------------------------------------------------------------------
step "ROLLBACK: the new version did not become healthy"
log FAILED_ROLLING_BACK "${REF:-$LOCAL} $STAMP"
if [ -z "$PREV" ] || [ ! -d "$PREV" ]; then
  say "There is no previous release to go back to. The service is DOWN or unhealthy. Look at the logs (journalctl -u $SERVICE_NAME -n 80)."
  exit 3
fi
switch_to "$PREV"
say "current -> $PREV (the previous release)"
if do_restart; then :; else warn "the restart command reported an error during rollback"; fi
if wait_healthy "$HEALTH_URL"; then
  log ROLLED_BACK "to $PREV"
  say ""
  say "DEPLOY FAILED, BUT NOTHING IS BROKEN: the previous version ($PREV) is running again and answers /api/health."
  say "The bad release is kept for study in $REL (look at its logs; delete it when done)."
  exit 1
fi
log ROLLBACK_FAILED "$PREV"
say ""
say "!!! DEPLOY FAILED AND THE ROLLBACK DID NOT BRING THE SERVICE BACK !!!"
say "A person must act now: check the service logs, then try:  sudo systemctl restart $SERVICE_NAME   (or your manager's equivalent)."
exit 3

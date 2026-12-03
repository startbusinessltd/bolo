#!/usr/bin/env bash
# Bolo nightly backup of the data folder.   Run it by hand once:  sudo bash deploy/backup.sh
# Then let cron run it every night (deploy/backup.cron). Plain-language guide: deploy/RESTORE.md.
#
# WHAT IT DOES
#   1. Reads its settings from /etc/bolo-backup.env  (nothing secret is written in this script).
#   2. Makes ONE consistent copy of the data files into a private temporary folder (the server writes every file
#      "all or nothing", so a copy is either the old or the new version; we copy in one pass and check that every
#      .json file is readable).
#   3. Sends that copy off to safety, ENCRYPTED:
#        BACKUP_MODE=restic  (default) -> a restic repository (for example a storage bucket). 14 daily + 4 weekly kept.
#        BACKUP_MODE=tar               -> one .tar.gz file in BACKUP_DIR, encrypted with `age` or `openssl` when available.
#                                         14 newest daily files + 4 weekly (Sunday) files are kept.
#   4. Writes the time of the last good backup into $DATA_DIR/.last-backup (mode 600) so the server and the admin can show
#      "last backup: 3 hours ago".
#   5. Optionally tells a monitor (healthchecks.io style) that it worked, or that it failed (HEALTHCHECK_PING_URL).
#
# NOT BACKED UP ON PURPOSE: *.tmp files (half-written), tts-cache / tts (speech cache: rebuilt by itself), .last-backup.
#
# EXIT CODES   0 = backup done      1 = something failed      2 = settings are wrong or a tool is missing
#              3 = the copy or the finished backup did not pass its self-check      4 = another backup is still running
#
# SETTINGS (put them in /etc/bolo-backup.env, owner root, chmod 600; see deploy/backup.env.example in this folder)
#   DATA_DIR              folder of the Bolo data               default /var/lib/bolo/data
#   BACKUP_MODE           restic | tar                          default restic
#   -- restic mode --
#   RESTIC_REPOSITORY, RESTIC_PASSWORD (or RESTIC_PASSWORD_FILE), plus the storage keys (AWS_ACCESS_KEY_ID ...)
#   RESTIC_CHECK=0        skip the quick repository check      default 1
#   -- tar mode --
#   BACKUP_DIR            where the archives are put            default /var/backups/bolo
#   BACKUP_ENCRYPT        auto | age | openssl | none           default auto
#   AGE_RECIPIENT         public key for `age` (the private key stays OFF the server)
#   BACKUP_PASSPHRASE_FILE  file holding the passphrase for `openssl enc`   (chmod 600)
#   -- both --
#   KEEP_DAILY=14  KEEP_WEEKLY=4
#   HEALTHCHECK_PING_URL  optional: GET on success, GET <url>/fail on failure
#   BACKUP_STAGE_DIR      private working folder                default ${TMPDIR:-/tmp}/bolo-backup-stage
#   BACKUP_ENV_FILE       settings file                         default /etc/bolo-backup.env
#
# Works with bash 4+ on Linux and with Git Bash on Windows (no GNU-only options are used).
set -euo pipefail
umask 077

ENV_FILE="${BACKUP_ENV_FILE:-/etc/bolo-backup.env}"
say()  { printf '%s  %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
warn() { printf '%s  WARNING: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die()  { local code="$1"; shift; printf '%s  ERROR: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; FAIL_CODE="$code"; exit "$code"; }

# ---- 0. settings -----------------------------------------------------------------------------------------------
if [ -f "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
elif [ -z "${DATA_DIR:-}" ]; then
  echo "ERROR: settings file $ENV_FILE not found. Copy deploy/backup.env.example there and fill it in." >&2
  exit 2
fi

DATA_DIR="${DATA_DIR:-/var/lib/bolo/data}"
BACKUP_MODE="${BACKUP_MODE:-restic}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/bolo}"
BACKUP_ENCRYPT="${BACKUP_ENCRYPT:-auto}"
KEEP_DAILY="${KEEP_DAILY:-14}"
KEEP_WEEKLY="${KEEP_WEEKLY:-4}"
STAGE_ROOT="${BACKUP_STAGE_DIR:-${TMPDIR:-/tmp}/bolo-backup-stage}"
PING="${HEALTHCHECK_PING_URL:-}"
FAIL_CODE=1
STARTED_AT="$(date +%s)"

ping_monitor() {   # $1 = "" or "/fail"; never lets a monitor problem break the backup
  [ -n "$PING" ] || return 0
  if command -v curl >/dev/null 2>&1; then curl -fsS -m 10 --retry 2 -o /dev/null "${PING}$1" >/dev/null 2>&1 || warn "could not reach the monitor ${1:-ping}";
  elif command -v wget >/dev/null 2>&1; then wget -q -T 10 -O /dev/null "${PING}$1" >/dev/null 2>&1 || warn "could not reach the monitor ${1:-ping}";
  else warn "neither curl nor wget found: monitor not told"; fi
}

LOCK="$STAGE_ROOT.lock"
STAGE=""
cleanup() {
  local rc=$?
  # the staging copy holds phone numbers: always remove it
  if [ -n "$STAGE" ] && [ -d "$STAGE" ]; then rm -rf "$STAGE"; fi
  [ -d "$LOCK" ] && [ "$(cat "$LOCK/pid" 2>/dev/null || true)" = "$$" ] && rm -rf "$LOCK"
  if [ "$rc" -ne 0 ]; then
    printf '%s  BACKUP FAILED (exit %s)\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$rc" >&2
    ping_monitor "/fail"
  fi
}
trap cleanup EXIT

case "$BACKUP_MODE" in restic|tar) ;; *) die 2 "BACKUP_MODE must be restic or tar (it is '$BACKUP_MODE')";; esac
[ -d "$DATA_DIR" ] || die 2 "DATA_DIR $DATA_DIR does not exist"
[ "$KEEP_DAILY" -ge 1 ] 2>/dev/null || die 2 "KEEP_DAILY must be a number of 1 or more"
[ "$KEEP_WEEKLY" -ge 0 ] 2>/dev/null || die 2 "KEEP_WEEKLY must be a number"
command -v tar >/dev/null 2>&1 || die 2 "tar is not installed"

sha256_of() {   # prints only the hash of file $1
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | cut -d' ' -f1
  else openssl dgst -sha256 -r "$1" | cut -d' ' -f1; fi
}

if [ "$BACKUP_MODE" = restic ]; then
  command -v restic >/dev/null 2>&1 || die 2 "restic is not installed (sudo apt install restic) or set BACKUP_MODE=tar"
  [ -n "${RESTIC_REPOSITORY:-}" ] || die 2 "RESTIC_REPOSITORY is not set in $ENV_FILE"
  [ -n "${RESTIC_PASSWORD:-}${RESTIC_PASSWORD_FILE:-}" ] || die 2 "RESTIC_PASSWORD (or RESTIC_PASSWORD_FILE) is not set in $ENV_FILE"
else
  # which encryption will be used?
  ENC="$BACKUP_ENCRYPT"
  if [ "$ENC" = auto ]; then
    if [ -n "${AGE_RECIPIENT:-}" ] && command -v age >/dev/null 2>&1; then ENC=age
    elif [ -n "${BACKUP_PASSPHRASE_FILE:-}" ] && command -v openssl >/dev/null 2>&1; then ENC=openssl
    else ENC=none; fi
  fi
  case "$ENC" in
    age)     command -v age >/dev/null 2>&1 || die 2 "BACKUP_ENCRYPT=age but age is not installed"; [ -n "${AGE_RECIPIENT:-}" ] || die 2 "AGE_RECIPIENT is not set";;
    openssl) command -v openssl >/dev/null 2>&1 || die 2 "BACKUP_ENCRYPT=openssl but openssl is not installed"; [ -r "${BACKUP_PASSPHRASE_FILE:-/nonexistent}" ] || die 2 "BACKUP_PASSPHRASE_FILE is not set or not readable";;
    none)    ;;
    *)       die 2 "BACKUP_ENCRYPT must be auto, age, openssl or none";;
  esac
fi

# ---- 1. only one backup at a time (mkdir is atomic on every system) --------------------------------------------
if ! mkdir "$LOCK" 2>/dev/null; then
  old="$(cat "$LOCK/pid" 2>/dev/null || echo 0)"
  if [ "$old" != 0 ] && kill -0 "$old" 2>/dev/null; then die 4 "another backup is running (process $old)"; fi
  warn "removing a stale lock from a backup that did not finish"
  rm -rf "$LOCK"; mkdir "$LOCK" || die 4 "cannot take the lock $LOCK"
fi
echo "$$" > "$LOCK/pid"

# ---- 2. one consistent copy -------------------------------------------------------------------------------------
STAGE="$STAGE_ROOT/data"
rm -rf "$STAGE_ROOT"
mkdir -p "$STAGE"
chmod 700 "$STAGE_ROOT" "$STAGE"

copy_all() {
  tar -C "$DATA_DIR" --exclude='*.tmp' --exclude='*.tmp-exit' --exclude='tts-cache' --exclude='tts' --exclude='.last-backup' -cf - . | tar -C "$STAGE" -xf -
}
say "copying $DATA_DIR ..."
copy_all || die 1 "could not copy the data folder"

# every .json file must be readable JSON (a half-copied file would make a useless backup). Needs node, which the app needs anyway.
if command -v node >/dev/null 2>&1; then
  bad=""
  for f in "$STAGE"/*.json; do
    [ -f "$f" ] || continue
    node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' "$f" 2>/dev/null || bad="$bad $(basename "$f")"
  done
  if [ -n "$bad" ]; then
    warn "not valid JSON in the copy:$bad : copying once more"
    sleep 1; rm -rf "$STAGE"; mkdir -p "$STAGE"; chmod 700 "$STAGE"; copy_all || die 1 "could not copy the data folder"
    bad=""
    for f in "$STAGE"/*.json; do
      [ -f "$f" ] || continue
      node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' "$f" 2>/dev/null || bad="$bad $(basename "$f")"
    done
    [ -z "$bad" ] || die 3 "these data files are damaged in the live folder, so no backup was made:$bad  (the server refuses to start with such a file; restore it from an earlier backup)"
  fi
else
  warn "node not found: the JSON self-check of the copy was skipped"
fi

# a list of what is inside, with checksums, so a restore can prove it got everything back
MANIFEST="$STAGE/.backup-manifest"
{
  echo "format=bolo-backup-1"
  echo "created=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "mode=$BACKUP_MODE"
  echo "---"
  ( cd "$STAGE" && find . -type f ! -name '.backup-manifest' | sort ) | while IFS= read -r rel; do
    printf '%s  %s\n' "$(sha256_of "$STAGE/$rel")" "$rel"
  done
} > "$MANIFEST"
FILES="$(grep -c '^[0-9a-f]\{64\}  ' "$MANIFEST" || true)"
[ "$FILES" -gt 0 ] || die 3 "the data folder $DATA_DIR has no files: refusing to make an empty backup"
say "copied $FILES files"

# ---- 3. send it off, encrypted ----------------------------------------------------------------------------------
ENCRYPTED=true
WHERE=""
if [ "$BACKUP_MODE" = restic ]; then
  say "restic backup ..."
  restic backup --tag bolo --host bolo-data --quiet "$STAGE" || die 1 "restic backup failed"
  say "restic: removing old copies (keep $KEEP_DAILY daily, $KEEP_WEEKLY weekly) ..."
  restic forget --tag bolo --host bolo-data --keep-daily "$KEEP_DAILY" --keep-weekly "$KEEP_WEEKLY" --prune --quiet || die 1 "restic forget/prune failed"
  if [ "${RESTIC_CHECK:-1}" != 0 ]; then restic check --quiet || die 3 "restic check found a problem in the repository"; fi
  WHERE="restic repository"
else
  mkdir -p "$BACKUP_DIR"; chmod 700 "$BACKUP_DIR"
  stamp="$(date -u +%Y%m%dT%H%M%SZ)-d$(date -u +%u)"          # d7 = a Sunday: the weekly copies
  base="$BACKUP_DIR/bolo-data-$stamp.tar.gz"
  case "$ENC" in
    age)     out="$base.age";     tar -C "$STAGE_ROOT" -czf - data | age -r "$AGE_RECIPIENT" -o "$out" || die 1 "tar+age failed";;
    openssl) out="$base.enc";     tar -C "$STAGE_ROOT" -czf - data | BOLO_PASS="$(cat "$BACKUP_PASSPHRASE_FILE")" openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BOLO_PASS -out "$out" || die 1 "tar+openssl failed";;
    none)    out="$base";         ENCRYPTED=false
             warn "THIS BACKUP IS NOT ENCRYPTED. It contains phone numbers. Set AGE_RECIPIENT (age) or BACKUP_PASSPHRASE_FILE (openssl) in $ENV_FILE."
             tar -C "$STAGE_ROOT" -czf "$out" data || die 1 "tar failed";;
  esac
  chmod 600 "$out"
  [ -s "$out" ] || die 3 "the archive is empty"
  # self-check: can we read it back?
  case "$ENC" in
    none)    tar -tzf "$out" >/dev/null || die 3 "the archive cannot be read back";;
    openssl) BOLO_PASS="$(cat "$BACKUP_PASSPHRASE_FILE")" openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BOLO_PASS -in "$out" | tar -tz >/dev/null || die 3 "the archive cannot be decrypted and read back";;
    age)     say "age archive written (the private key is not on this server, so it is not test-read here)";;
  esac
  WHERE="$out"
  # retention: newest KEEP_DAILY archives, plus the newest KEEP_WEEKLY Sunday ones of the rest
  kept=0; weekly=0
  # file names sort by date, newest first
  for f in $(ls -1 "$BACKUP_DIR"/bolo-data-*.tar.gz* 2>/dev/null | sort -r); do
    kept=$((kept + 1))
    if [ "$kept" -le "$KEEP_DAILY" ]; then continue; fi
    case "$f" in
      *-d7.tar.gz|*-d7.tar.gz.age|*-d7.tar.gz.enc) if [ "$weekly" -lt "$KEEP_WEEKLY" ]; then weekly=$((weekly + 1)); continue; fi;;
    esac
    rm -f "$f"; say "removed old archive $(basename "$f")"
  done
fi

# ---- 4. record the time of the last good backup ------------------------------------------------------------------
NOW_ISO="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
NOW_MS="$(( $(date +%s) * 1000 ))"
TMP_LB="$DATA_DIR/.last-backup.tmp"
printf '{"lastBackupAt":"%s","lastBackupAtMs":%s,"mode":"%s","files":%s,"encrypted":%s}\n' "$NOW_ISO" "$NOW_MS" "$BACKUP_MODE" "$FILES" "$ENCRYPTED" > "$TMP_LB" \
  || die 1 "could not write $TMP_LB"
chmod 600 "$TMP_LB"
# when root runs this, hand the file to the owner of the data folder so the server (a normal user) can read it
if [ "$(id -u)" = 0 ]; then
  owner="$(ls -ld "$DATA_DIR" | awk '{print $3":"$4}')"
  chown "$owner" "$TMP_LB" 2>/dev/null || warn "could not give .last-backup to $owner"
fi
mv -f "$TMP_LB" "$DATA_DIR/.last-backup"

say "BACKUP OK: $FILES files, mode $BACKUP_MODE, encrypted=$ENCRYPTED, took $(( $(date +%s) - STARTED_AT )) s -> $WHERE"
ping_monitor ""
exit 0

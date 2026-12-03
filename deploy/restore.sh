#!/usr/bin/env bash
# Bolo restore: bring a backup back into a FRESH, EMPTY folder.   Guide for people: deploy/RESTORE.md
#
#   bash deploy/restore.sh --to /var/lib/bolo/restore-test
#   bash deploy/restore.sh --to /var/lib/bolo/restore-test --from latest
#   bash deploy/restore.sh --to /tmp/restore --from /var/backups/bolo/bolo-data-20261203T210000Z-d4.tar.gz.enc
#
# SAFETY RULES (on purpose):
#   * It NEVER writes into the live data folder: the target must be a new folder or an empty one. A folder that already
#     has anything in it is refused, and so is the live DATA_DIR itself.
#   * Everything is unpacked in a private work folder first and checked against the checksum list that backup.sh made.
#     Only a complete, correct copy is put in the target; on any problem the target stays untouched.
#
# OPTIONS
#   --to DIR        (required) the new empty folder that receives the data files
#   --from X        tar mode: a backup file, or "latest" (default = newest file in BACKUP_DIR)
#                   restic mode: a snapshot id, or "latest" (default)
#   --mode M        restic | tar   (default: BACKUP_MODE from the settings file)
#   --env FILE      settings file (default /etc/bolo-backup.env, or BACKUP_ENV_FILE)
#
# For an encrypted tar backup you need the same key material as when it was made:
#   *.enc  -> BACKUP_PASSPHRASE_FILE (openssl)        *.age -> AGE_IDENTITY_FILE (the private key; keep it OFF the server except while restoring)
#
# EXIT CODES  0 = restored and verified   1 = failed   2 = wrong use or a missing tool   3 = the restored files do not match the checksum list
set -euo pipefail
umask 077

say()  { printf '%s\n' "$*"; }
die()  { local c="$1"; shift; printf 'ERROR: %s\n' "$*" >&2; exit "$c"; }

TO=""; FROM="latest"; MODE=""; ENV_FILE="${BACKUP_ENV_FILE:-/etc/bolo-backup.env}"
while [ $# -gt 0 ]; do
  case "$1" in
    --to)   TO="${2:-}"; shift 2;;
    --from) FROM="${2:-}"; shift 2;;
    --mode) MODE="${2:-}"; shift 2;;
    --env)  ENV_FILE="${2:-}"; shift 2;;
    -h|--help) sed -n '2,28p' "$0"; exit 0;;
    *) die 2 "unknown option $1 (try --help)";;
  esac
done
[ -n "$TO" ] || die 2 "--to <new empty folder> is required (try --help)"

if [ -f "$ENV_FILE" ]; then set -a; . "$ENV_FILE"; set +a; fi
DATA_DIR="${DATA_DIR:-/var/lib/bolo/data}"
MODE="${MODE:-${BACKUP_MODE:-restic}}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/bolo}"
case "$MODE" in restic|tar) ;; *) die 2 "mode must be restic or tar";; esac

# ---- the target must be new or empty, and must not be the live folder --------------------------------------------
abs() { ( cd "$1" 2>/dev/null && pwd -P ) || true; }
if [ -e "$TO" ]; then
  [ -d "$TO" ] || die 2 "$TO exists and is not a folder"
  if [ -n "$(ls -A "$TO" 2>/dev/null)" ]; then die 2 "$TO is not empty. Restore only into a new or empty folder, never over data in use."; fi
fi
LIVE_ABS="$(abs "$DATA_DIR")"
mkdir -p "$TO"; chmod 700 "$TO"
TO_ABS="$(abs "$TO")"
if [ -n "$LIVE_ABS" ] && [ "$TO_ABS" = "$LIVE_ABS" ]; then die 2 "$TO is the live data folder. Refused."; fi
case "$TO_ABS/" in "$LIVE_ABS"/*) [ -z "$LIVE_ABS" ] || die 2 "$TO is inside the live data folder. Refused.";; esac

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | cut -d' ' -f1
  else openssl dgst -sha256 -r "$1" | cut -d' ' -f1; fi
}

WORK="$(mktemp -d "${TMPDIR:-/tmp}/bolo-restore.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
chmod 700 "$WORK"

# ---- unpack into the work folder ---------------------------------------------------------------------------------
if [ "$MODE" = restic ]; then
  command -v restic >/dev/null 2>&1 || die 2 "restic is not installed"
  [ -n "${RESTIC_REPOSITORY:-}" ] || die 2 "RESTIC_REPOSITORY is not set (settings file $ENV_FILE)"
  say "restoring snapshot '$FROM' from the restic repository ..."
  restic restore "$FROM" --tag bolo --host bolo-data --target "$WORK" --quiet || die 1 "restic restore failed (wrong password? wrong repository?)"
else
  if [ "$FROM" = latest ]; then
    FROM="$(ls -1 "$BACKUP_DIR"/bolo-data-*.tar.gz* 2>/dev/null | sort -r | head -n 1 || true)"
    [ -n "$FROM" ] || die 1 "no backup files found in $BACKUP_DIR"
  fi
  [ -f "$FROM" ] || die 2 "backup file not found: $FROM"
  say "unpacking $FROM ..."
  case "$FROM" in
    *.age)  command -v age >/dev/null 2>&1 || die 2 "age is not installed"
            [ -r "${AGE_IDENTITY_FILE:-/nonexistent}" ] || die 2 "set AGE_IDENTITY_FILE to the file with your age private key"
            age -d -i "$AGE_IDENTITY_FILE" "$FROM" | tar -xz -C "$WORK" || die 1 "could not decrypt or unpack (wrong key?)";;
    *.enc)  command -v openssl >/dev/null 2>&1 || die 2 "openssl is not installed"
            [ -r "${BACKUP_PASSPHRASE_FILE:-/nonexistent}" ] || die 2 "set BACKUP_PASSPHRASE_FILE to the file with the passphrase"
            BOLO_PASS="$(cat "$BACKUP_PASSPHRASE_FILE")" openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BOLO_PASS -in "$FROM" | tar -xz -C "$WORK" || die 1 "could not decrypt or unpack (wrong passphrase?)";;
    *.tar.gz) say "NOTE: this backup is not encrypted."; tar -xzf "$FROM" -C "$WORK" || die 1 "could not unpack";;
    *) die 2 "do not know this file type: $FROM";;
  esac
fi

# ---- find the data and check it -----------------------------------------------------------------------------------
MAN="$(find "$WORK" -name .backup-manifest -type f | head -n 1)"
[ -n "$MAN" ] || die 1 "the backup has no .backup-manifest: it was not made by deploy/backup.sh (or it is empty)"
SRC="$(dirname "$MAN")"
ok=0; badn=0
while IFS= read -r line; do
  hash="${line%%  *}"; rel="${line#*  }"
  case "$hash" in [0-9a-f]*) ;; *) continue;; esac
  [ "${#hash}" = 64 ] || continue
  if [ -f "$SRC/$rel" ] && [ "$(sha256_of "$SRC/$rel")" = "$hash" ]; then ok=$((ok + 1)); else badn=$((badn + 1)); say "  MISMATCH or missing: $rel"; fi
done < "$MAN"
[ "$badn" = 0 ] || die 3 "$badn file(s) do not match the checksum list (the backup is damaged). Nothing was written to $TO."
[ "$ok" -gt 0 ] || die 1 "the backup contains no files"

# JSON files must be readable, like the server will need
if command -v node >/dev/null 2>&1; then
  for f in "$SRC"/*.json; do
    [ -f "$f" ] || continue
    node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' "$f" 2>/dev/null || die 3 "$(basename "$f") is not valid JSON. Nothing was written to $TO."
  done
fi

# ---- only now touch the target ------------------------------------------------------------------------------------
cp -R "$SRC"/. "$TO"/
rm -f "$TO/.backup-manifest"
chmod 700 "$TO"
say ""
say "RESTORE OK: $ok files verified (checksums match) and copied to $TO_ABS"
say "Created: $(sed -n 's/^created=//p' "$MAN" | head -n 1) (backup time, UTC)"
say ""
say "NEXT (see deploy/RESTORE.md): start a SECOND copy of the API on another port and look at it:"
say "  cd <app folder> && PORT=8829 DATA_DIR=\"$TO_ABS\" ADMIN_KEY=<a test key of 16+ letters> node server/index.js"
say "  (a restored folder only works with the same AUTH_SECRET as the live server: tokens and moderation records depend on it)"
say "Do NOT start it on the live port. To go live with it: stop the service, move the old folder aside (never delete it), put this one in its place."

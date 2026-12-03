# How to restore Bolo from a backup (one page, for a person who is not the developer)

**What a backup holds:** every account (phone numbers), profiles, saved learner data, progress, reports and moderation records:
the whole data folder (`/var/lib/bolo/data`). It is encrypted. **Whoever restores it must be trusted with phone numbers.**

**Golden rule:** you restore into a NEW empty folder first, look at it, and only then switch to it. Nothing here overwrites live data.

## 0. What to prepare (before the day you need it)
- [ ] The backup settings file `/etc/bolo-backup.env` on the server (copy from `deploy/backup.env.example`). **TODO owner:** where do backups go (`RESTIC_REPOSITORY`)?
- [ ] The backup password (`RESTIC_PASSWORD`, or the passphrase file / `age` private key for tar mode) in a password manager that a second person can open.
- [ ] The same `AUTH_SECRET` as the live server (it is in `/etc/bolo*.env`, also in the password manager). A restored folder needs it: sign-in tokens and the moderation "ban records" depend on it.
- [ ] A second person who has followed this page once (the monthly drill below).
- [ ] The scripts: `/opt/bolo/current/deploy/` on the server, or this repository on your computer.

## 1. Restore (about 10 minutes)
Log in to the server (**TODO owner:** SSH user and address of your provider: `ssh <user>@<your-server>`).

```bash
sudo -i
set -a; . /etc/bolo-backup.env; set +a            # loads the backup settings (restic needs them in this shell)
cd /opt/bolo/current                               # where deploy/ lives
bash deploy/restore.sh --to /var/lib/bolo/restore-test --from latest
```
- Newest backup = `--from latest`. For tar backups you can give a file: `--from /var/backups/bolo/bolo-data-20261203T210000Z-d4.tar.gz.enc`
  (an encrypted `.enc` file needs `BACKUP_PASSPHRASE_FILE` set; an `.age` file needs `AGE_IDENTITY_FILE`).
- restic: to pick an older day, run `restic snapshots` and use the snapshot id: `--from 1a2b3c4d`.
- The script refuses a folder that is not empty and the live folder. That is on purpose.
- It ends with `RESTORE OK: N files verified (checksums match)`. If it says anything else, go to "If it fails".

## 2. Look at it (a second copy of the API on another port)
```bash
cd /opt/bolo/current/app
set -a; . /etc/bolo.production.env; set +a         # or /etc/bolo.env: the same settings as the live server
PORT=8829 DATA_DIR=/var/lib/bolo/restore-test node server/index.js
```
(In another window, same server.) Check:
1. `curl -s http://127.0.0.1:8829/api/health` answers `"ok":true`.
2. Admin numbers: open `http://127.0.0.1:8829/api/admin` through an SSH tunnel (`ssh -L 8829:127.0.0.1:8829 <user>@<your-server>`, then the address on your computer), sign in with the admin key: the number of accounts and the newest sign-ins look right for the backup date.
3. Sign in as a test account in the app pointed at this copy (or check `users.json` has the people you expect). Profile, saved lessons and XP are there.
4. Stop it with Ctrl-C.

## 3. Go live with the restored data (only if the live data is lost or damaged)
```bash
systemctl stop bolo                                # or: pm2 stop bolo / docker stop bolo
mv /var/lib/bolo/data /var/lib/bolo/data.broken-$(date +%Y%m%d)     # NEVER delete it: keep it until everything is checked
mv /var/lib/bolo/restore-test /var/lib/bolo/data
chown -R bolo: /var/lib/bolo/data && chmod 700 /var/lib/bolo/data
systemctl start bolo
curl -fsS https://bolo.bsoft.ltd/api/health        # use your own address
```
Everything people did after the backup time (up to 24 hours) is gone: tell the person on call and, if needed, the users.

## If it fails
| What you see | What to do |
|---|---|
| `ERROR: ... is not empty` | You pointed `--to` at a folder that has files. Use a new folder name. Never empty the live folder. |
| `wrong password` / `could not decrypt` | The password in the settings file is not the one used for the backup. Try the one in the password manager. Without it the backup cannot be read. |
| `MISMATCH` / `do not match the checksum list` | That backup is damaged. Restore an older one (`--from <older>`). Report it: the nightly backup is not trustworthy. |
| `no backup files found` / `restic restore failed` | The storage is empty or unreachable: check `RESTIC_REPOSITORY`, the storage keys, the internet. |
| The API says `DATA FILE DAMAGED ... Not starting.` | A file in the folder is not valid. Restore an older backup, or read the message: it names the file and a `.bak` copy. |
| Sign-in does not work after the restore | Wrong `AUTH_SECRET`: use the same one as the live server was using. |
| Anything else | Do not guess. Keep the screen text and call the developer. The old data folder is still safe. |

## The monthly restore drill (put it in the calendar)
1. **Automatic version (developer, 1 minute, on a computer):** `node deploy/restore-drill.mjs`. It must end with `DRILL PASSED`. It proves the scripts work with a throwaway server.
2. **Real version (a person who is not the developer, once a month):** do steps 1 and 2 above with the real backup. Write down the date, who did it, the backup age and "OK" or what went wrong. **A backup that was never restored is a hope, not a backup.**

Also check each week: `cat /var/lib/bolo/data/.last-backup` shows a `lastBackupAt` from the last 36 hours, and the monitor (healthchecks) is green.

## Backups and "delete my account"
When a person deletes their account, the live data is erased at once. **Their data stays inside older backups until those backups expire**
(14 daily + 4 weekly copies: at most about 5 weeks). A restore brings such a person back, so after any restore, re-run deletions that
happened since the backup date. **The privacy policy must say this:** "deleted accounts disappear from backups when the backups expire, within 5 weeks".
Backups are encrypted and only the owner's chosen people may open them.

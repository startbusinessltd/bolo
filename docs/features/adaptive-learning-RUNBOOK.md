# Runbook: run and check Adaptive Learning on your own computer

**For:** the owner. **Status:** Beta-ready (not launched). Simple steps. Everything is OFF until you turn it on.
Nothing here touches the live server (bolo.bsoft.ltd). Use a test database and test phone numbers that start with `90000`.

## What you need
- Node 20 or newer, and `npm install` already done in `app/`.
- A MySQL server on your computer. Make a database for you, for example `bolo_local`, and a user that can use only that database. (Never use the root password in the app.)
- For the automatic tests: the test MySQL user `bolo_test` and its settings file (the tests find it by themselves; never open or share it).

## Step 1. Put the settings in `app/.env` (copy the lines from `app/.env.example`)
```
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=<your user>
MYSQL_PASSWORD=<your password>
MYSQL_DATABASE=bolo_local
AGE_GATE=1
MIN_AGE=18
PROGRAMS_ON=1
LEARNER_ON=1
VISION_ON=1
EXCHANGE_ON=1
```
Leave `VISION_PROVIDER` empty. The camera will say "provider pending": that is correct today.
For a talk with the AI you also need your normal AI keys in the same file (as for the rest of Bolo). Without a key the lesson shows its calm "not measured" message.

## Step 2. Make the tables (migrations)
From `app/`:
```
node server/db/migrate.js up
```
You should see `done` for each file and, on a new database, `applied 40 migration(s)`.

## Step 3. Put the lessons in (seed)
```
node server/learning/tools/validate-content.mjs --strict
node server/learning/tools/seed-content.mjs --dry-run
node server/learning/tools/seed-content.mjs
```
Expected: validator says `PASS: 0 failure(s); units 25, days files 3, programs 3, bank items 189`. The dry run lists what it would write (3 programs, 25 units, 95 days, 1 rule set, 189 bank items, 3 releases). The real run writes it as `draft`. Run it again: it says "nothing to write".

## Step 4. Make the lessons visible (publish)
Learners see only `published` content. Locally, for your own check only: open the admin page (`/api/admin`, your ADMIN_KEY), tab **Learning**, then move each release `draft` -> `reviewed` -> `published`. (Before a real launch an English educator must review first. See `docs/content/REVIEW-INDEX.md`.)

## Step 5. Start the servers
```
npm run dev
```
This starts the API (port 8787) and the web app (port 5199). (The automatic tests use other ports, 8970 to 8999.)

## Step 6. Check that the switches are on
Open `http://127.0.0.1:8787/api/features` in a browser. You should see `programs`, `learner`, `exchange` with `"on":true`. `vision` shows `"on":true` and provider `pending`. If a part says `MYSQL_NOT_CONFIGURED` or `AGE_GATE_REQUIRED`, fix step 1 and restart.

## Step 7. Sign in and open the screens
1. Open `http://localhost:5199`. Sign in with a test number (`90000xxxxx`). In dev mode the code is shown by the server (not sent as SMS).
2. Answer the age question with a birth year that makes you 18 or older. (Under 18 is refused at launch.)
3. Screens to open (type the address after the site name, or use the Home card):
   - `/journey` - start, choose 20, 30 or 45 days, the level check (`/journey/assessment`), roadmap (`/journey/roadmap`)
   - `/journey/day/1` - today's lesson and its blocks; `/journey/revision`; `/journey/catchup`; `/journey/report`; `/journey/switch`; `/journey/manage`
   - `/learner` - what the app knows about you (and the reset button)
   - `/camera` - the camera screen (says provider pending, uploads nothing)
   - `/exchange` - practice with another learner: profile, matches, invitations, safety. You need two accounts (two browsers) that teach each other's language.

## Step 8. Run all automatic checks
```
npm run test:v19
```
It takes about 10 minutes. It prints one table at the end and exits with an error if anything failed. Without a headless Chrome or Edge it skips the four UI scripts (add `--no-ui` to say so on purpose; `--ui` to insist). One script alone: `node qa/v19-day.mjs`. The security check alone: `node qa/v19-security.mjs` (run `npm run build` first so it can scan `dist/`).

## Step 9. Turn it off again
Set the four switches to `0` (or remove them) and restart. The routes answer "not found", nothing is deleted. Learners' progress stays in MySQL.

## What you must still check yourself
A real phone (microphone, camera permission, back button), a real call between two phones, a person reading 20 sample lessons for tone, the English and Hindi quality (educator), your production MySQL. See the "Could not verify here" list in `adaptive-learning-TEST-PLAN.md`.

# Glossary

Plain-language meanings of the words used in Bolo's docs and code (51 entries: 42 general ones, roughly alphabetical with error codes last, then 9 database words).

| # | Word | Meaning | Bolo example |
|---|---|---|---|
| 1 | **ADR** (Architecture Decision Record) | A short note that records one decision: options, the pick, why, how to undo. We call ours a Decision Record. | `docs/templates/DECISION-RECORD.md`: "JSON file or database for learner data?" |
| 2 | **API** | The list of requests the app can send to the server, and the answers it gets back. | The app asks the server for XP through `/api/progress`. |
| 3 | **Audit log** | A permanent list of who did what, kept so we can check later. | `moderation-actions.jsonl` records every admin Ban or Pause. |
| 4 | **Backup** | A second copy of the data, stored safely, so a disaster does not lose it. | The nightly `restic` copy of the data folder in `server/DEPLOY.md` section 5. |
| 5 | **Build flag** | A setting read when the app is built. Changing it needs a new app build. | `VITE_PLAY_BUILD` hides the Membership screen. |
| 6 | **Capacitor** | The tool that wraps the web app into an Android app. | `android/` and `capacitor.config.ts`. |
| 7 | **CI** (continuous integration) | A robot that runs the tests on every change. Bolo does not have one yet; tests are run by hand. | `node qa/v6-userdata.mjs` is run manually. |
| 8 | **Closed beta** | A launch to a small invited group before everyone. | Rollout stage 2: about 20 invited people. |
| 9 | **Contract** | An exact written agreement of the data and API shapes two parts rely on. | `GET` and `PUT /api/me/data` with `baseRev`. |
| 10 | **CORS** | A browser rule about which websites may call the server. | The admin routes send no CORS headers so other sites cannot call them. |
| 11 | **DAU** (daily active users) | How many different people used the app on one day. | The "Daily active" tab in the admin growth card. |
| 12 | **Data folder (`DATA_DIR`)** | The folder where the server keeps its JSON files. | `/var/lib/bolo/data` in production, `app/data/` in development. |
| 13 | **Definition of Done** | The checklist that says a feature is really finished. | Step 12 in `docs/FEATURE-WORKFLOW.md`. |
| 14 | **Disjoint files** | Two lists of files with nothing in common. Used so two people never edit the same file. | The server agent owns `server/userdata.js`; the app agent owns `src/lib/cloud.ts`. |
| 15 | **Endpoint** (route) | One address on the server that does one job. | `POST /api/auth/otp/send` sends a sign-in code. |
| 16 | **Environment variable** | A named setting the server reads when it starts, kept outside the code. | `ADMIN_KEY`, `DAILY_CHAT`, `AUTH_SECRET`. |
| 17 | **Feature flag / kill switch** | A switch that turns a feature on or off without rewriting it. The kill switch is the "off" side used in an emergency. | `AUTH_REQUIRED` on the server. |
| 18 | **Fuzz test** | A test that throws strange or wrong input at everything to see if anything breaks. | `qa/v5-backend-fuzz.mjs`. |
| 19 | **Idempotent** | Doing it twice has the same result as once. | A progress event with the same id is counted once. |
| 20 | **JSON file** | A plain text file holding structured data. | `users.json`, `userdata.json`. |
| 21 | **LLM** (large language model) | The AI that writes the tutor's replies. | Groq, with OpenRouter as the second choice, behind `/api/chat`. |
| 22 | **Merge** | Combining two copies so nothing is lost. | `mergeDocs` in `src/lib/cloud.ts`. |
| 23 | **Milestone** | A small slice of a feature, about one day of work, that can be tested alone. | "Server saves the document" before "app restores it". |
| 24 | **Moderation** | Handling reports about people: pause, ban, lift. | `/api/admin#/reports` and `server/moderation.js`. |
| 25 | **Mithi** | Bolo's own text-to-speech voice server. | `server/tts.js` and `server/mithi/mithi_server.py`. |
| 26 | **OTP** (one-time password) | The 6-digit code sent by SMS to sign in. | In development it is shown on the login screen. |
| 27 | **Rate limit** | A cap on how many requests are allowed in a time window. | 120 saves per hour per account on `/api/me/data`. |
| 28 | **Retention (D1, D7)** | The share of new people who come back the next day (D1) or within 7 days (D7). | The "Retention" tab in the admin growth card. |
| 29 | **Revision (`rev`)** | A counter that goes up with every save so old saves can be spotted. | `baseRev` in the cloud-save request. |
| 30 | **Rollback** (वापस लो) | Going back to the last good state after a bad change. | Setting the switch off and restarting; see `server/DEPLOY.md` section 7. |
| 31 | **Rollout** | Letting more and more people see a feature step by step. | Internal, closed beta, 10%, 100%. |
| 32 | **Scope** | What a feature includes (in) and does not include (out). | "Audio is never saved" is out of scope for cloud saving. |
| 33 | **Stickiness** | DAU divided by monthly active users: how many of your monthly users come on a normal day. | The "Stickiness" tab in the admin card. |
| 34 | **STT** (speech to text) | Turning the learner's voice into written words. | `/api/stt` using Groq Whisper. |
| 35 | **Store (zustand)** | The place in the app where the current state lives. | `src/lib/store.ts`, saved on the phone as `bolo-v1`. |
| 36 | **TTS** (text to speech) | Turning written words into a spoken voice. | `/api/tts` with the Mithi voice. |
| 37 | **TURN server** | A relay that lets two phones on mobile networks hear each other when a direct link fails. | `coturn` set up in `server/DEPLOY.md` section 4. |
| 38 | **Unit test** | A test of one small function alone. | Testing `mergeDocs` with two sample documents. |
| 39 | **WebRTC** | The browser technology for live audio between two devices. | Bolo Connect human calls in `src/lib/rtc.ts`. |
| 40 | **WebSocket** | A long-lived two-way connection between app and server, used for call matching. | `/api/ws` in `server/community.js`. |
| 41 | **409 conflict** | The server's answer "your copy is out of date", with its newer copy attached. | A stale `PUT /api/me/data` gets 409 and the app merges. |
| 42 | **401 / 429 / 413** | 401 = not signed in. 429 = too many requests. 413 = body too big. | Cloud save over 600 KB gets 413 `TOO_BIG`. |

Also useful: **DPDP Act** is India's data-protection law; **Play Billing policy** is Google's rule for paid features in Play apps (see `README.md`); **Health check** is `GET /api/health`, a page that says the server is up.

## Database words (added with the MySQL decision, 3 Dec 2026)

| # | Word | Meaning | Bolo example |
|---|---|---|---|
| 43 | **MySQL** | The database program Bolo will use to keep user data in tables instead of JSON files (version 8.x; MariaDB 10.6+ is a close cousin that mostly works too). | `docs/decisions/ADR-001-database-mysql.md` |
| 44 | **InnoDB** | MySQL's storage engine that makes changes safe: all-or-nothing transactions, row locks, recovery after a crash. Every Bolo table uses it. | `ENGINE=InnoDB` in the schema sketch of FEAT-002 |
| 45 | **utf8mb4** | The MySQL character set that is real UTF-8 (up to 4 bytes per character). Needed for Hindi and all Indian scripts and for emoji. Plain MySQL `utf8` is not enough. | Every table is `DEFAULT CHARSET=utf8mb4` |
| 46 | **Migration** | A numbered file of changes to the database structure (add a table or column), run once, in order, and remembered. | `server/migrations/001_users.sql` (planned) |
| 47 | **Connection pool** | A small set of ready database connections that the server reuses instead of opening a new one per request. | `MYSQL_POOL_MAX=10` |
| 48 | **mysqldump** | The tool that writes the whole database out as a text file of SQL commands: the basic backup. | `mysqldump --single-transaction --routines --triggers` in FEAT-020 |
| 49 | **Binary log** | MySQL's running diary of every change. With a dump plus the diary you can restore to an exact minute ("point-in-time recovery"). | `binlog_expire_logs_seconds=604800` (7 days) |
| 50 | **Replica** | A second MySQL that copies the first one live. Good for reports and as a spare; not a backup, because a mistaken delete is copied too. | FEAT-002 section 10, capacity notes |
| 51 | **Transaction** | A group of database changes that all happen or none happen, and that other users never see half-done. | Crediting XP and the streak together; the `rev` check of cloud saving |

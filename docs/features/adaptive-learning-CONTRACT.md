# Contract: Adaptive Learning (Blueprint v3), Smart Vision, Human Language Exchange, Shared Learner Intelligence

The single source of truth for data and API shapes. Everyone builds against THIS file. Change it only by announcing the change in the milestone report.

**Summary for the Owner (3 lines):** One learning engine runs the 20, 30 and 45 day paths. Lessons are written once as JSON files, checked, and copied into MySQL; the server reads them from MySQL. Everything new is OFF by default, needs MySQL, needs an 18+ account, and says clearly when it is not available (camera says "provider pending").
**Version:** 1   **Date:** 2026-12-10   **Brief:** `docs/features/adaptive-learning.md`   **Decisions:** `docs/features/adaptive-learning-DECISIONS.md` (D-numbers are quoted below)
**Switches (all default OFF, server side):** `PROGRAMS_ON`, `LEARNER_ON`, `VISION_ON` (+ provider state PENDING), `EXCHANGE_ON`. Details in section 9.

Words used: "the engine" = the new server code in `app/server/learning/`. "Content" = the JSON files in `app/server/learning/content/`. "Release" = one published set of content for one language and one path. "IST day" = a calendar day in Asia/Kolkata. User key = 10-digit mobile number (no users table). Public id = `uid` (random, from `server/community.js`).

---

## 1. Global rules (every milestone must obey)

| # | Rule |
|---|---|
| G1 | New transactional data lives in MySQL only. No JSON file twin. No `DB_MODE` dance. New stores are NOT added to `KNOWN_STORES` in `server/db/config.js`. |
| G2 | Authored curriculum lives in JSON files in the repo, is validated, and is SEEDED into MySQL by `node server/learning/tools/seed-content.mjs`. The engine reads content from MySQL only (with an in-memory cache). It never reads the content folder at request time. |
| G3 | A new feature is "on" only when ALL are true: its switch is `1`, MySQL is configured (see 9.2), migrations are applied (the existing startup check), `AGE_GATE=1` with `MIN_AGE=18` (see G4). Otherwise its routes answer `404 {"error":"NOT_FOUND"}` (same as an unmounted route) and `GET /api/features` says why. Turning a switch off never deletes data. |
| G4 | Launch audience is 18+. Every new route (except `GET /api/features`) uses `auth` (`requireAuth(true)`, always signed in) then `adultsOnly` (`bandOf(mobile) === '18+'`). With `AGE_GATE` off the new features are OFF (`reason: "AGE_GATE_REQUIRED"`). Opening 13+ later = change the one constant `LAUNCH_BANDS` in `server/learning/gate.js` plus a safety review. |
| G5 | AI is called ONLY through `ai.chat()` from `server/ai/index.js` (tasks `chat`, `assess`, `generate`, `plan`). `server/ai/config.js` and `server/tutorprompt.js` are NOT edited. New prompt templates live in the NEW file `server/learning/prompts.js`. STT and TTS reuse `/api/stt` and `/api/tts` (the app calls them, the engine does not). |
| G6 | No fake AI answers. If AI fails: the lesson falls back to authored library content labelled as a practice prompt (not as the tutor), the score part that needs AI is stored as "not measured" (`null`), and the response says `degraded: true` with a retry path. Never invent a score, a level or a tutor reply. |
| G7 | Test hook only: `BOLO_TEST_LLM=stub` with `NODE_ENV!=='production'` makes `server/learning/llm.js` return canned JSON steered by markers (same idea as the stub in `server/index.js`). `BOLO_TEST_VISION=stub` does the same for vision (section 8.7). Never active in production. |
| G8 | Config, not constants: thresholds, caps, spacing, weights, rule numbers come from `adaptation.rules.json` and `programs/*.json` (seeded), plus admin overrides (`rule_overrides`). Code reads them through `server/learning/rules.js`. A literal threshold in engine code is a bug (the validator test greps for the listed keys). |
| G9 | Honest claims. No text anywhere (content, reports, UI keys, prompts) promises fluency, a certificate, or an exam result. CEFR-style labels are always called "estimated level". The content validator and a UI-key test enforce a banned-phrase list (section 4.5). |
| G10 | Privacy: audio is never stored. Photos are never stored or logged. Tutor transcripts are not stored; only scores, counts, error-pattern keys and up to 3 short own-sentence samples per pattern (30 days). Mobile numbers are never sent to another user and never put in logs, events, admin screens (masked) or error text. |
| G11 | Every new per-account table is erased by "Delete my account" and included in the data export (section 9.5 gives the registry calls). `qa/v19-erase.mjs` proves it on real MySQL. |
| G12 | Optimistic concurrency: rows that two requests may change (`enrollments`, `enrollment_days`, `learner_profiles`) carry `version INT`. Writers use `UPDATE ... WHERE id=? AND version=?`; 0 rows = `409 CONFLICT`. Day and block result routes are idempotent (the same `clientRequestId` returns the same answer and changes nothing twice). |
| G13 | Time: stored in UTC (`DATETIME(3)`), day logic in IST via `istDay()` from `server/db/canon.js`. Dates without time (`DATE`) are IST days. |
| G14 | Languages: all 16 stay in the app. English is the first fully authored target language. A language is offered for programs only when a `published` release exists for it (`GET /api/programs?lang=`). Meanings and explanations are keyed by language code, `hi` first. |
| G15 | Parallel safety: each milestone edits only the files in section 11. Shared files have one named owner. Discovery by folder (`routes/*.routes.js`) replaces edits to shared mount files. |

---

## 2. Migration number allocation

Existing: `001` to `004` (`server/migrations/`). `server/db/migrate.js` accepts any `NNN_lower_case.sql` and applies the waiting ones in name order, so gaps and out-of-build-order are legal. Numbers are fixed by this table, not by build order. One change per file, each with a `-- down:` note.

| Numbers | What | Reserved by | Built in |
|---|---|---|---|
| 005, 006 | `call_feature_daily`, `call_reports` | `docs/prd/human-practice-call.md` | **M9** (exact DDL there, unchanged; section 3.5 only adds a note) |
| 007 | `word_lessons` | `docs/prd/camera-learning.md` | **NOT built now.** Stays reserved. Needed only after a vision provider exists (D-07). |
| 008, 009 | `vision` column on `usage_daily`, `usage_totals` | `docs/prd/camera-learning.md` (names kept) | **M1** |
| 010, 011 | `lesson` column on `usage_daily`, `usage_totals` | this contract | **M1** |
| 012 to 034 | content, learner, program, intelligence tables (section 3.1 to 3.4) | this contract | **M1** (all in one block so M4 to M6 and M11 only add code) |
| 035 to 041 | Human Language Exchange tables (section 3.5) | this contract | **M9** |
| 042 and up | free | | |

`.sql` files are named exactly as in the DDL headings below. Charset rules copied from 003/004: ids and codes `CHARACTER SET ascii COLLATE ascii_bin`; text `utf8mb4`; `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`; times `DATETIME(3)` UTC; JSON columns use the MySQL `JSON` type (key order does not matter here, unlike `user_data`). `mobile` is `VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL`. Below `CHARACTER SET ascii COLLATE ascii_bin` = `CHARACTER SET ascii COLLATE ascii_bin` (short for the contract; write it in full in the files).

---

## 3. MySQL DDL

### 3.1 Usage kinds (M1)

`008_add_vision_to_usage_daily.sql`
```sql
-- down: ALTER TABLE usage_daily DROP COLUMN vision;
ALTER TABLE usage_daily ADD COLUMN vision INT UNSIGNED NOT NULL DEFAULT 0 AFTER other;
```
`009_add_vision_to_usage_totals.sql`
```sql
-- down: ALTER TABLE usage_totals DROP COLUMN vision;
ALTER TABLE usage_totals ADD COLUMN vision INT UNSIGNED NOT NULL DEFAULT 0 AFTER other;
```
`010_add_lesson_to_usage_daily.sql`
```sql
-- down: ALTER TABLE usage_daily DROP COLUMN lesson;
ALTER TABLE usage_daily ADD COLUMN lesson INT UNSIGNED NOT NULL DEFAULT 0 AFTER vision;
```
`011_add_lesson_to_usage_totals.sql`
```sql
-- down: ALTER TABLE usage_totals DROP COLUMN lesson;
ALTER TABLE usage_totals ADD COLUMN lesson INT UNSIGNED NOT NULL DEFAULT 0 AFTER vision;
```

### 3.2 Content tables (M1). Written only by the seed script and the admin release/rule routes.

`012_create_programs.sql`
```sql
-- down: DROP TABLE programs;
CREATE TABLE programs (
  code          VARCHAR(8)  CHARACTER SET ascii COLLATE ascii_bin NOT NULL,              -- p20 | p30 | p45
  version       INT UNSIGNED NOT NULL,
  duration_days SMALLINT UNSIGNED NOT NULL,           -- 20 | 30 | 45
  config        JSON NOT NULL,                        -- the whole programs/pXX.json file (section 4.3)
  status        VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'draft',   -- draft | reviewed | published | retired
  checksum      CHAR(64) CHARACTER SET ascii NOT NULL,
  source_file   VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at    DATETIME(3) NOT NULL,
  updated_at    DATETIME(3) NOT NULL,
  PRIMARY KEY (code, version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`013_create_topic_units.sql`
```sql
-- down: DROP TABLE topic_units;
CREATE TABLE topic_units (
  code        VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                -- e.g. ROUTINE (section 5.1)
  version     INT UNSIGNED NOT NULL,
  language    VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                 -- TARGET language, 'en' first
  level_band  VARCHAR(4) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                 -- A1 | A2 | B1 | B2
  status      VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'draft',
  title       VARCHAR(120) NOT NULL,                  -- English title (for admin lists)
  item_count  SMALLINT UNSIGNED NOT NULL,
  content     JSON NOT NULL,                          -- the whole units/<lang>/<CODE>.json file (section 4.2)
  checksum    CHAR(64) CHARACTER SET ascii NOT NULL,
  source_file VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at  DATETIME(3) NOT NULL,
  updated_at  DATETIME(3) NOT NULL,
  PRIMARY KEY (code, version, language),
  KEY ix_units_status (language, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`014_create_program_days.sql`
```sql
-- down: DROP TABLE program_days;
CREATE TABLE program_days (
  program_code VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  days_version INT UNSIGNED NOT NULL,                 -- version of days/<lang>/pXX.days.json
  language     VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  day_no       SMALLINT UNSIGNED NOT NULL,            -- 1..duration
  day_type     VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,               -- LESSON | LESSON_CHECKPOINT | REVISION_CATCHUP | REVIEW_STAGE | FINAL
  primary_unit VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,                   -- NULL on dynamic days (30-day day 28) and weekly reviews
  card         JSON NOT NULL,                         -- the nine elements + refs (section 4.4)
  checksum     CHAR(64) CHARACTER SET ascii NOT NULL,
  created_at   DATETIME(3) NOT NULL,
  PRIMARY KEY (program_code, days_version, language, day_no),
  KEY ix_days_unit (language, primary_unit)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`015_create_content_releases.sql`
```sql
-- down: DROP TABLE content_releases;
CREATE TABLE content_releases (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  language         VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  program_code     VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  release_no       INT UNSIGNED NOT NULL,             -- 1,2,3 ... per (language, program_code)
  program_version  INT UNSIGNED NOT NULL,
  days_version     INT UNSIGNED NOT NULL,
  rules_version    INT UNSIGNED NOT NULL,
  bank_version     INT UNSIGNED NOT NULL,
  units            JSON NOT NULL,                     -- { "ROUTINE": 1, ... } unit code -> version used
  status           VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'draft',  -- draft | reviewed | published | retired
  validator_report JSON NULL,                         -- result of the last validator run on exactly these rows
  manifest_checksum CHAR(64) CHARACTER SET ascii NOT NULL,
  created_at       DATETIME(3) NOT NULL,
  reviewed_at      DATETIME(3) NULL,
  published_at     DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_release (language, program_code, release_no),
  KEY ix_release_status (language, program_code, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`016_create_adaptation_rule_sets.sql`
```sql
-- down: DROP TABLE adaptation_rule_sets;
CREATE TABLE adaptation_rule_sets (
  version    INT UNSIGNED NOT NULL,
  config     JSON NOT NULL,                           -- rules/adaptation.rules.json (section 4.6)
  status     VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'draft',
  checksum   CHAR(64) CHARACTER SET ascii NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`017_create_rule_overrides.sql`
```sql
-- down: DROP TABLE rule_overrides;
CREATE TABLE rule_overrides (
  rule_key   VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                 -- dotted path inside the rule set, optional "p30:" prefix (see 4.6)
  value      JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  updated_by VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'admin',
  PRIMARY KEY (rule_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`018_create_assessment_items.sql`
```sql
-- down: DROP TABLE assessment_items;
CREATE TABLE assessment_items (
  code          VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version       INT UNSIGNED NOT NULL,
  language      VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind          VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,              -- listen_mcq | vocab_mcq | grammar_gap | read_aloud | speak_open | speak_scene
  skill         VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,              -- listening | vocabulary | grammar | pronunciation | speaking | communication
  unit_code     VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,                  -- tag used for placement credit
  difficulty    TINYINT UNSIGNED NOT NULL,            -- 1..5
  variant_group VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,              -- retests pick a different member of the group
  status        VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'draft',
  payload       JSON NOT NULL,                        -- section 4.7
  checksum      CHAR(64) CHARACTER SET ascii NOT NULL,
  created_at    DATETIME(3) NOT NULL,
  PRIMARY KEY (code, version, language),
  KEY ix_items_pick (language, status, skill, difficulty)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 3.3 Learner tables (M1)

`019_create_learner_profiles.sql` (the ONE shared learner profile)
```sql
-- down: DROP TABLE learner_profiles;
CREATE TABLE learner_profiles (
  mobile        VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  explain_lang  VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'hi',
  target_lang   VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'en',
  goal          VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'daily',        -- daily | travel | work | study | confidence (D-21)
  learner_type  VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',             -- student | jobseeker | professional | daily | ''
  minutes_per_day SMALLINT UNSIGNED NULL,
  deadline_on   DATE NULL,
  self_level    CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL,                                -- chosen by the learner, stored SEPARATELY from ai_level
  ai_level      VARCHAR(4) CHARACTER SET ascii COLLATE ascii_bin NULL,                             -- estimated band from the last scored assessment, e.g. 'A2'
  ai_level_at   DATETIME(3) NULL,
  skills        JSON NOT NULL,                                  -- { speaking, listening, vocabulary, grammar, pronunciation, communication } each 0-100 or null = not measured
  skills_n      JSON NOT NULL,                                  -- evidence counts per skill (for the EWMA, section 6.6)
  prefs         JSON NOT NULL,                                  -- { cameraOk, micOk, retentionDays (default 30), tutorSpeed: 'slow'|'normal', hints: 'off'|'private'|'end' }
  version       INT UNSIGNED NOT NULL DEFAULT 1,
  created_at    DATETIME(3) NOT NULL,
  updated_at    DATETIME(3) NOT NULL,
  PRIMARY KEY (mobile)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`020_create_learner_skill_history.sql`
```sql
-- down: DROP TABLE learner_skill_history;
CREATE TABLE learner_skill_history (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mobile        VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  enrollment_id BIGINT UNSIGNED NULL,
  assessment_id BIGINT UNSIGNED NULL,
  source        VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- initial | daily | checkpoint | stage | final | mini | exchange
  skills        JSON NOT NULL,
  overall       TINYINT UNSIGNED NULL,
  taken_at      DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_skillhist_user (mobile, taken_at),
  KEY ix_skillhist_enr (enrollment_id, taken_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`021_create_learner_error_patterns.sql`
```sql
-- down: DROP TABLE learner_error_patterns;
CREATE TABLE learner_error_patterns (
  mobile       VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  pattern_key  VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                         -- gram.third_person_s | sound.v_w | ... (section 6.8)
  kind         VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                          -- grammar | sound
  total        INT UNSIGNED NOT NULL DEFAULT 0,
  recent       JSON NOT NULL,                                   -- last 10 occurrence times, epoch ms (for "3 in 2 days")
  samples      JSON NOT NULL,                                   -- up to 3 { wrong, right, at } own sentences, each <= 200 chars
  dismissed    TINYINT(1) NOT NULL DEFAULT 0,                   -- learner said "this is wrong about me"
  last_seen_at DATETIME(3) NOT NULL,
  PRIMARY KEY (mobile, pattern_key),
  KEY ix_patterns_seen (last_seen_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`022_create_enrollments.sql`
```sql
-- down: DROP TABLE enrollments;
CREATE TABLE enrollments (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mobile           VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  program_code     VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  release_id       INT UNSIGNED NOT NULL,                       -- content_releases.id: the learner keeps this content set
  target_lang      VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  explain_lang     VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  goal             VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  minutes_per_day  SMALLINT UNSIGNED NOT NULL,
  deadline_on      DATE NULL,
  started_on       DATE NOT NULL,                               -- IST
  planned_end      DATE NOT NULL,                               -- date of the last row's planned_on (moves with catch-up Option A)
  status           VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                     -- active | paused | completed | switched | stopped
  days_total       SMALLINT UNSIGNED NOT NULL,
  learning_days_done SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  extension_days   SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  absorbed_days    TINYINT UNSIGNED NOT NULL DEFAULT 0,
  recommendation   JSON NULL,                                   -- { ruleId, reasonKey, recommended, chosen }
  placement        JSON NULL,                                   -- { creditedUnits:[...], startSeq }
  initial_assessment_id BIGINT UNSIGNED NULL,
  paused_at        DATETIME(3) NULL,
  completed_at     DATETIME(3) NULL,
  switched_to      BIGINT UNSIGNED NULL,
  active_lang      VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS (IF(status IN ('active','paused'), target_lang, NULL)) STORED,
  version          INT UNSIGNED NOT NULL DEFAULT 1,
  created_at       DATETIME(3) NOT NULL,
  updated_at       DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_one_active (mobile, active_lang),             -- one active or paused program per learner per language
  KEY ix_enr_user (mobile, status),
  KEY ix_enr_program (program_code, status, started_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`023_create_enrollment_days.sql`
```sql
-- down: DROP TABLE enrollment_days;
CREATE TABLE enrollment_days (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id  BIGINT UNSIGNED NOT NULL,
  seq            SMALLINT UNSIGNED NOT NULL,                    -- schedule position (1..N, extra rows get a seq too; rows after an insert are renumbered in one transaction)
  day_no         SMALLINT UNSIGNED NULL,                        -- program day 1..N; NULL for welcome_back / mini_assessment rows
  kind           VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'program',     -- program | welcome_back | mini_assessment
  day_type       VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  state          VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'planned',     -- planned | in_progress | done | missed | absorbed | merged | credited
  planned_on     DATE NOT NULL,
  tier           VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NULL,                            -- support | core | stretch (day tier chosen at start)
  tier_by        VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NULL,                            -- planner | learner
  plan           JSON NULL,                                     -- the plan made at start: blocks, minutes, due items, rules applied (section 7.3)
  minutes_today  SMALLINT UNSIGNED NULL,
  merged_with_seq SMALLINT UNSIGNED NULL,
  note_key       VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,                           -- why a row is not a normal lesson (recap, welcome_back, credited ...)
  started_at     DATETIME(3) NULL,
  completed_at   DATETIME(3) NULL,
  actual_sec     INT UNSIGNED NOT NULL DEFAULT 0,
  score          JSON NULL,                                     -- the day's skill observations and mastery changes (section 6)
  version        INT UNSIGNED NOT NULL DEFAULT 1,
  created_at     DATETIME(3) NOT NULL,
  updated_at     DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_day_seq (enrollment_id, seq),
  UNIQUE KEY ux_day_no (enrollment_id, day_no),                 -- NULL day_no rows may repeat
  KEY ix_day_state (enrollment_id, state),
  KEY ix_day_planned (planned_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`024_create_day_blocks.sql`
```sql
-- down: DROP TABLE day_blocks;
CREATE TABLE day_blocks (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  day_id        BIGINT UNSIGNED NOT NULL,                       -- enrollment_days.id
  block_key     VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- warmup | vocab | speaking | listening | grammar | roleplay | wrapup | ext
  position      TINYINT UNSIGNED NOT NULL,
  planned_min   TINYINT UNSIGNED NOT NULL,
  tier          VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  state         VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'planned',      -- planned | in_progress | done | deferred | skipped
  attempts      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  actual_sec    INT UNSIGNED NOT NULL DEFAULT 0,
  metrics       JSON NULL,                                      -- graded items, speech metrics, listening flags (no transcript text)
  score_state   VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'none',          -- none | ok | partial | failed
  ai_calls      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  ai_tokens     INT UNSIGNED NOT NULL DEFAULT 0,
  request_id    VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,                            -- idempotency (G12)
  started_at    DATETIME(3) NULL,
  completed_at  DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_block (day_id, block_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`025_create_topic_mastery.sql`
```sql
-- down: DROP TABLE topic_mastery;
CREATE TABLE topic_mastery (
  mobile          VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  lang            VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_code       VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  mastery         TINYINT UNSIGNED NOT NULL,                    -- 0-100 (section 6.4)
  attempts        SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  high_streak     TINYINT UNSIGNED NOT NULL DEFAULT 0,          -- lessons in a row with mastery > rules.R4.mastery_above
  last_day_mastery TINYINT UNSIGNED NOT NULL DEFAULT 0,
  next_review_on  DATE NULL,                                    -- from R2 spacing
  credited        TINYINT(1) NOT NULL DEFAULT 0,                -- 1 = seeded by placement or path switch
  last_seen_at    DATETIME(3) NOT NULL,
  updated_at      DATETIME(3) NOT NULL,
  PRIMARY KEY (mobile, lang, unit_code),
  KEY ix_mastery_weak (mobile, lang, mastery)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`026_create_revision_items.sql` (justified in D-12)
```sql
-- down: DROP TABLE revision_items;
CREATE TABLE revision_items (
  mobile      VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  lang        VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  item_key    VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                          -- "<UNIT>.<itemId>" e.g. ROUTINE.v.wake_up
  unit_code   VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  item_type   VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                           -- word | phrase | pattern
  s           DOUBLE NOT NULL DEFAULT 0,                        -- FSRS card fields, exactly src/lib/srs.ts SrsCard
  d           DOUBLE NOT NULL DEFAULT 0,
  reps        INT UNSIGNED NOT NULL DEFAULT 0,
  lapses      INT UNSIGNED NOT NULL DEFAULT 0,
  last_ms     BIGINT UNSIGNED NOT NULL DEFAULT 0,
  due_ms      BIGINT UNSIGNED NOT NULL,
  state       TINYINT UNSIGNED NOT NULL DEFAULT 0,              -- 0 new, 1 learning, 2 review
  ladder_step TINYINT UNSIGNED NOT NULL DEFAULT 0,              -- how many ladder reviews done (section 6.7)
  strength    TINYINT UNSIGNED NOT NULL DEFAULT 0,              -- cached retrievability 0-100 at last_ms
  source      VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'program',
  created_at  DATETIME(3) NOT NULL,
  updated_at  DATETIME(3) NOT NULL,
  PRIMARY KEY (mobile, lang, item_key),
  KEY ix_rev_due (mobile, lang, due_ms),
  KEY ix_rev_unit (mobile, lang, unit_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`027_create_assessments.sql`
```sql
-- down: DROP TABLE assessments;
CREATE TABLE assessments (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mobile         VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  enrollment_id  BIGINT UNSIGNED NULL,                          -- NULL for the initial assessment (it comes BEFORE the enrollment, D-04)
  lang           VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind           VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                       -- initial | mini | checkpoint | listening | stage | final | retest
  milestone_key  VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NULL,                           -- cp1 | cp2 | cp3 | lc1 | stage1..stage4 | final | repair
  attempt_no     TINYINT UNSIGNED NOT NULL DEFAULT 1,
  status         VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'in_progress', -- in_progress | submitted | scored | partial | abandoned | skipped
  items          JSON NOT NULL,                                 -- served item ids in order, with per-item grade {id, correct 0-1 | score, ms}
  spoken         JSON NULL,                                     -- per spoken item: metrics + rubric result (NO transcript text)
  scores         JSON NULL,                                     -- { speaking, listening, vocabulary, grammar, pronunciation, communication, overall } null = not measured
  targets        JSON NULL,                                     -- thresholds used (copied at start, so later edits do not change this result)
  passed         TINYINT(1) NULL,                               -- NULL for initial / mini (no pass or fail is shown)
  band           VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NULL,                            -- estimated band label
  rubric_state   VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'none',         -- none | ok | failed
  retest_of      BIGINT UNSIGNED NULL,
  retest_due_by  DATETIME(3) NULL,                              -- R10: within 48 hours
  started_at     DATETIME(3) NOT NULL,
  submitted_at   DATETIME(3) NULL,
  scored_at      DATETIME(3) NULL,
  version        INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  KEY ix_assess_user (mobile, kind, started_at),
  KEY ix_assess_enr (enrollment_id, milestone_key, attempt_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`028_create_plan_adjustments.sql`
```sql
-- down: DROP TABLE plan_adjustments;
CREATE TABLE plan_adjustments (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  day_id        BIGINT UNSIGNED NULL,
  seq           SMALLINT UNSIGNED NULL,
  rule_key      VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- R1..R10 | CATCHUP | SWITCH | LEARNER | RECOMMEND | PLACEMENT
  reason_code   VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  msg_key       VARCHAR(60) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- the "Learner sees" text, as a phrase-book key (src/locales/learning.ts)
  msg_params    JSON NULL,
  before_state  JSON NULL,
  after_state   JSON NULL,
  created_at    DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_adj_enr (enrollment_id, seq)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`029_create_enrollment_gates.sql`
```sql
-- down: DROP TABLE enrollment_gates;
CREATE TABLE enrollment_gates (
  enrollment_id BIGINT UNSIGNED NOT NULL,
  gate_key      VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- cp1 cp2 cp3 lc1 stage1..stage4 final
  day_no        SMALLINT UNSIGNED NOT NULL,
  gate_type     VARCHAR(4) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                         -- soft | hard
  status        VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'pending',      -- pending | passed | below | retest_due | accepted
  attempts      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  best          JSON NULL,                                      -- best scores so far
  last_assessment_id BIGINT UNSIGNED NULL,
  revision_plan JSON NULL,                                      -- R10: weak units chosen for targeted revision
  retest_due_by DATETIME(3) NULL,
  updated_at    DATETIME(3) NOT NULL,
  PRIMARY KEY (enrollment_id, gate_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`030_create_learning_reports.sql`
```sql
-- down: DROP TABLE learning_reports;
CREATE TABLE learning_reports (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  mobile        VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind          VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- final | weekly
  period_key    VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',             -- '' for final; 'w1','w2'.. for weekly
  status        VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'pending',       -- pending | ready | failed
  payload       JSON NULL,                                      -- section 8.5 report shape
  source        JSON NULL,                                      -- ids it was built from: assessment ids, day ids, history ids (traceable, AC-08)
  summary_state VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'none',         -- none | ai | unavailable
  created_at    DATETIME(3) NOT NULL,
  generated_at  DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_report (enrollment_id, kind, period_key),
  KEY ix_report_user (mobile, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`031_create_path_switches.sql`
```sql
-- down: DROP TABLE path_switches;
CREATE TABLE path_switches (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mobile             VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  from_enrollment_id BIGINT UNSIGNED NOT NULL,
  to_enrollment_id   BIGINT UNSIGNED NULL,
  from_program       VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  to_program         VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  credited           JSON NOT NULL,                             -- unit codes credited and the mastery used
  preview_hash       CHAR(64) CHARACTER SET ascii NOT NULL,
  created_at         DATETIME(3) NOT NULL,
  confirmed_at       DATETIME(3) NULL,
  PRIMARY KEY (id),
  KEY ix_switch_user (mobile, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`032_create_learning_admin_audit.sql`
```sql
-- down: DROP TABLE learning_admin_audit;
CREATE TABLE learning_admin_audit (
  id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  at      DATETIME(3) NOT NULL,
  actor   VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'admin',
  action  VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                              -- release_status | rule_override | rule_reset | case_action ...
  target  VARCHAR(80) NOT NULL,
  detail  JSON NULL,                                            -- before / after / note; never a mobile number
  PRIMARY KEY (id),
  KEY ix_audit_at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 3.4 Shared Learner Intelligence tables (in the M1 block, used by M11)

`033_create_learner_signals.sql`
```sql
-- down: DROP TABLE learner_signals;
CREATE TABLE learner_signals (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mobile     VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  module     VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                           -- program | vision | exchange | tutor
  signal_key VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                           -- see section 8.8 list
  value      JSON NULL,                                         -- small: counts, codes, unit codes. Never text of the learner.
  at         DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_sig_user (mobile, at),
  KEY ix_sig_key (signal_key, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`034_create_learner_recommendations.sql`
```sql
-- down: DROP TABLE learner_recommendations;
CREATE TABLE learner_recommendations (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mobile        VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind          VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- grammar_drill | vision_scan | ai_speaking_first | revision_add | next_challenge | exchange_ready
  dedupe_key    VARCHAR(60) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reason_code   VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  params        JSON NULL,
  source_module VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status        VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'open',         -- open | accepted | dismissed | expired
  created_at    DATETIME(3) NOT NULL,
  expires_at    DATETIME(3) NOT NULL,
  acted_at      DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_reco (mobile, kind, dedupe_key),
  KEY ix_reco_open (mobile, status, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 3.5 Human Language Exchange tables (M9)

`005_create_call_feature_daily.sql` and `006_create_call_reports.sql`: exactly as written in `docs/prd/human-practice-call.md` ("Database Schema"). M9 builds them. The `data` JSON of `call_reports` gets one extra optional key `exchange: { sessionId, talkShare, topicCode, nextLesson }` (the column is `MEDIUMTEXT`, so no DDL change).

`035_create_exchange_profiles.sql`
```sql
-- down: DROP TABLE exchange_profiles;
CREATE TABLE exchange_profiles (
  mobile       VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  enabled      TINYINT(1) NOT NULL DEFAULT 0,                   -- the learner must switch it on
  native_lang  VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  target_lang  VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  self_level   CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL,                                 -- shown level; AI level is read from learner_profiles
  goal         VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'daily',
  call_pref    VARCHAR(6) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'voice',          -- voice | video | either (video is NEVER auto-enabled)
  session_min  TINYINT UNSIGNED NOT NULL DEFAULT 25,            -- 15 | 25
  topics       JSON NOT NULL,                                   -- up to 5 topic codes from topic-cards.json
  hints_pref   VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'private',        -- off | private | end
  paused_until DATETIME(3) NULL,
  created_at   DATETIME(3) NOT NULL,
  updated_at   DATETIME(3) NOT NULL,
  PRIMARY KEY (mobile),
  KEY ix_xprof_match (enabled, native_lang, target_lang)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`036_create_exchange_availability.sql`
```sql
-- down: DROP TABLE exchange_availability;
CREATE TABLE exchange_availability (
  mobile    VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  dow       TINYINT UNSIGNED NOT NULL,                          -- 0 = Monday .. 6 = Sunday (IST)
  start_min SMALLINT UNSIGNED NOT NULL,                         -- minutes after midnight IST, multiple of 30
  end_min   SMALLINT UNSIGNED NOT NULL,                         -- > start_min, <= 1440
  PRIMARY KEY (mobile, dow, start_min),
  KEY ix_xavail (dow, start_min, end_min)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`037_create_exchange_invitations.sql`
```sql
-- down: DROP TABLE exchange_invitations;
CREATE TABLE exchange_invitations (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  a_mobile      VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- the person who invites
  b_mobile      VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status        VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'pending',      -- pending | ready | declined | expired | cancelled | started | completed | failed
  a_accepted_at DATETIME(3) NULL,                               -- set when created (inviting = accepting)
  b_accepted_at DATETIME(3) NULL,
  a_joined_at   DATETIME(3) NULL,
  b_joined_at   DATETIME(3) NULL,
  topic_code    VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
  lang_pair     JSON NOT NULL,                                  -- { aTeaches, bTeaches } snapshot
  match_reasons JSON NOT NULL,                                  -- reason codes shown to both
  call_id       VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
  expires_at    DATETIME(3) NOT NULL,                           -- pending: 24 h; ready: join window 10 min (set when both accepted)
  created_at    DATETIME(3) NOT NULL,
  updated_at    DATETIME(3) NOT NULL,
  open_pair     VARCHAR(70) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS (IF(status IN ('pending','ready'), CONCAT(LEAST(a_mobile,b_mobile),'-',GREATEST(a_mobile,b_mobile)), NULL)) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY ux_open_pair (open_pair),
  KEY ix_inv_b (b_mobile, status, expires_at),
  KEY ix_inv_a (a_mobile, status, created_at),
  KEY ix_inv_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`038_create_exchange_sessions.sql`
```sql
-- down: DROP TABLE exchange_sessions;
CREATE TABLE exchange_sessions (
  call_id       VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- the community call id (server/community.js)
  invitation_id BIGINT UNSIGNED NOT NULL,
  a_mobile      VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  b_mobile      VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  topic_code    VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
  plan          JSON NOT NULL,                                  -- the 25 or 15 minute segment plan (section 8.6)
  started_at    DATETIME(3) NOT NULL,
  ended_at      DATETIME(3) NULL,
  seconds       INT UNSIGNED NOT NULL DEFAULT 0,
  end_reason    VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NULL,
  PRIMARY KEY (call_id),
  KEY ix_xs_a (a_mobile, started_at),
  KEY ix_xs_b (b_mobile, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`039_create_exchange_session_stats.sql`
```sql
-- down: DROP TABLE exchange_session_stats;
CREATE TABLE exchange_session_stats (
  call_id        VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  mobile         VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  talk_ms        INT UNSIGNED NOT NULL DEFAULT 0,               -- own voice only, measured on the phone by VAD
  turns          SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  captions_on    TINYINT(1) NOT NULL DEFAULT 0,
  hints_shown    SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  hints_used     SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  words_saved    SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  rating         TINYINT UNSIGNED NULL,
  created_at     DATETIME(3) NOT NULL,
  PRIMARY KEY (call_id, mobile),
  KEY ix_xstat_user (mobile, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`040_create_exchange_cases.sql`
```sql
-- down: DROP TABLE exchange_cases;
CREATE TABLE exchange_cases (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  report_id     VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- the id written to reports.jsonl by community.js
  call_id       VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reported_uid  VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- public uids only; the admin resolves them through community.js
  reporter_uid  VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reason        VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status        VARCHAR(14) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'open',         -- open | in_review | actioned | dismissed | appealed | appeal_upheld | appeal_rejected
  severity      TINYINT UNSIGNED NOT NULL DEFAULT 1,            -- 1 low .. 3 high (underage = 3)
  action        VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NULL,                            -- warning | suspend_24h | suspend_7d | ban | none
  evidence      JSON NOT NULL,                                  -- policy-allowed only: reason, call seconds, call date, reporter note (<=300 chars), counts. No audio, no captions.
  opened_at     DATETIME(3) NOT NULL,
  updated_at    DATETIME(3) NOT NULL,
  closed_at     DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_case_report (report_id),
  KEY ix_case_status (status, opened_at),
  KEY ix_case_reported (reported_uid, opened_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```
`041_create_exchange_case_events.sql`
```sql
-- down: DROP TABLE exchange_case_events;
CREATE TABLE exchange_case_events (
  id       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  case_id  BIGINT UNSIGNED NOT NULL,
  at       DATETIME(3) NOT NULL,
  kind     VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                             -- opened | note | action | appeal | status | warning_sent
  actor    VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                             -- system | admin | learner
  detail   JSON NULL,
  PRIMARY KEY (id),
  KEY ix_cevent_case (case_id, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

Foreign keys: none (same as 003/004: tables are keyed by mobile, and deletion is handled by the erasers). Every table above is in the eraser lists of section 9.5.

---

## 4. Content: JSON files, validator, seed

### 4.1 Folder layout (all under `app/server/learning/content/`)

```
content/
  programs/            p20.json  p30.json  p45.json              program definitions (4.3)
  rules/               adaptation.rules.json                      R1-R10, planner, scoring, recommend, placement, catch-up, gates (4.6)
  units/en/            GREET.json PERSON.json ... (24 files)      Topic Units, one file per unit (4.2, catalogue in 5.1)
  days/en/             p20.days.json  p30.days.json  p45.days.json   day cards (4.4)
  bank/en/             assessment.items.json                      assessment item bank (4.7)
  banned-phrases.json                                             words the validator rejects (4.5)
```
Another language later = a new folder `units/<lang>/`, `days/<lang>/`, `bank/<lang>/`; same schemas; no code change. Nothing in `content/` is served to the phone as a file.

All files: UTF-8, LF, 2-space JSON, a top-level `"schema"` string and `"version"` integer. Changing an already seeded file without raising `version` makes the seed refuse (4.8).

`LText` = a language-keyed text object: `{ "en": "required text", "hi": "optional until reviewed", "ta": "..." }`. Fallback when the learner's explain language is missing: `hi`, then `en`. The validator needs `en`.

### 4.2 Topic Unit file `units/<lang>/<CODE>.json`

```jsonc
{
  "schema": "bolo.unit/1", "version": 1, "lang": "en", "code": "ROUTINE",
  "status": "draft",                       // draft | reviewed | published (what the author claims; the DB column is what counts)
  "levelBand": "A1",                       // A1 | A2 | B1 | B2
  "title": { "en": "Daily routine and time", "hi": "..." },
  "canDo":  { "en": "I can say what I do every day and tell the time." },
  "sets": [                                // named slices that day cards point at (so one unit serves several days)
    { "key": "habits", "title": {"en":"Habits (I/you/we/they)"}, "itemIds": ["routine.v.wake_up"], "patternIds": ["routine.p.present_simple"] },
    { "key": "third_person", "itemIds": [], "patternIds": [] },
    { "key": "time", "itemIds": [], "patternIds": [] }
  ],
  "items": [                               // words and phrases
    { "id": "routine.v.wake_up", "type": "word",         // word | phrase
      "text": "wake up", "pos": "verb",
      "gloss": "to stop sleeping",                        // simple English, 2-10 words, REQUIRED
      "meanings": { "hi": "जागना" },                      // REQUIRED: hi. Others optional.
      "examples": [ { "text": "I wake up at six.", "meanings": { "hi": "मैं छह बजे जागता हूँ।" } } ],  // 1-2, REQUIRED
      "difficulty": 1,                                    // 1 easy .. 3 hard
      "taught": true,                                     // true = counts as a NEW item (cap applies); false = exposure only
      "soundTags": ["th"] }                               // optional, keys from rules.R6.sound_map
  ],
  "patterns": [
    { "id": "routine.p.third_person_s", "title": {"en":"He / she / it + verb-s"},
      "formula": "He/She/It + verb + s", "explain": { "en": "Add -s or -es with he, she, it.", "hi": "..." },
      "examples": [ { "text": "She starts work at nine.", "meanings": { "hi": "..." } } ],
      "errorKeys": ["gram.third_person_s"],               // error patterns the rubric may report for this pattern (6.8)
      "commonErrors": [ { "wrong": "He go to college.", "right": "He goes to college." } ] }
  ],
  "listening": [
    { "id": "routine.l.three_people", "title": {"en":"Three routines"},
      "script": [ { "speaker": "A", "text": "..." } ],   // 3-12 lines; read by /api/tts, nothing recorded
      "speeds": { "slow": 0.8, "normal": 1.0 },           // TTS speed hints (the app applies them)
      "questions": [ { "id": "routine.l.three_people.q1", "type": "mcq", "tier": "core",   // mcq | tf | gist
                       "prompt": {"en":"What time does Ravi start work?"}, "options": ["8","9","10"], "answer": 1 } ] }
  ],
  "speaking": [                              // prompts the tutor uses; also the fallback when AI is down (G6)
    { "id": "routine.s.describe_three", "tier": "core",   // support | core | stretch
      "prompt": {"en":"Tell me what three people in your family do every day."},
      "frames": ["My brother ___ at ___."],                // sentence starters, REQUIRED for tier support
      "targetItemIds": ["routine.v.wake_up"], "targetPatternIds": ["routine.p.third_person_s"],
      "expectedTurns": 4, "pronunciationFocus": null }     // or { "soundTag": "s_endings", "words": ["starts","goes"] }
  ],
  "roleplays": [
    { "id": "routine.r.phone_friend", "title": {"en":"Phone chat with a friend"},
      "aiRole": "friend", "learnerRole": "you",
      "situation": {"en":"You call a friend and talk about what your sister does every day."},
      "goalTags": ["daily","study"],                       // used to pick the roleplay for the learner's goal (B3-03)
      "openingLine": "Hi! What are you doing today?",
      "tiers": { "support": { "aiSpeed": "slow", "hints": true, "turns": 4 },
                 "core":    { "aiSpeed": "normal", "hints": false, "turns": 6 },
                 "stretch": { "aiSpeed": "fast", "hints": false, "turns": 8, "twist": {"en":"Your friend changes the plan."} } },
      "objectives": ["ask about their day", "use he/she verb-s"] }
  ],
  "exercises": [                             // graded by the SERVER (6.2); the phone never decides "correct"
    { "id": "routine.x.m1", "kind": "mcq_meaning",         // mcq_meaning | gap_fill | order_words | listen_pick | say_it | match_pairs
      "tier": "core", "skill": "vocabulary",               // vocabulary | grammar | listening | pronunciation
      "itemRefs": ["routine.v.wake_up"],
      "prompt": {"en":"Choose the meaning of 'wake up'."}, "options": ["...","...","...","..."], "answer": 0,
      "explain": { "en": "..." } }
    // gap_fill: "stem" with ___ and "options"+"answer" | order_words: "tokens" + "answer": [indexes] | say_it: "target" sentence (graded by /api/stt pron)
  ],
  "minimalPairs": [ { "id": "...", "a": "very", "b": "wary", "soundTag": "v_w" } ]   // PRONUN only (min 20)
}
```
Required per unit (validator checks, numbers are per-unit minima; the real targets are in 5.1):
- every `items[].id` unique; every `sets` id exists; every set non-empty; union of set items covers the "taught" items;
- items: each has `gloss`, `meanings.hi`, 1-2 `examples`; counts at least the unit's `V` and `P` in 5.1;
- patterns at least `PT`; listening scripts at least `L` (2 questions each, at least 1 per tier overall); speaking prompts at least `S` with all three tiers (at least 2 per tier); roleplays at least `R` and each has all three tiers; exercises at least `X` per tier per skill that the unit teaches, with at least 3 `kind`s;
- every `answer` index is inside `options`; `order_words.answer` is a permutation; `gap_fill.stem` contains exactly one `___`; no exercise has two identical options;
- all `itemRefs`, `targetItemIds`, `targetPatternIds`, `errorKeys` resolve (`errorKeys` must exist in `rules.errorPatterns`, 6.8);
- text length limits: option 60 chars, prompt 240, example 160, explain 300; no HTML; no `|||`; NFC normalised.

### 4.3 Program definition `programs/pXX.json`

Full example for `p30` (the other two are in the table after it; the file format is identical):
```jsonc
{
  "schema": "bolo.program/1", "version": 1, "code": "p30", "durationDays": 30,
  "label": { "en": "30-Day Balanced Learning", "hi": "30 दिन संतुलित सीखना" },
  "badge": "RECOMMENDED",                 // INTENSIVE | RECOMMENDED | COMPLETE
  "goalText": { "en": "Basic speaking and understanding for everyday life." },   // no fluency promise (G9)
  "dailyMinutes": { "min": 30, "target": 40, "max": 45 },
  "phases": [ { "key": "wk1", "label": {"en":"Foundation"}, "days": [1,7] }, { "key": "wk2", "label": {"en":"Everyday life"}, "days": [8,14] },
              { "key": "wk3", "label": {"en":"Listening and real situations"}, "days": [15,21] }, { "key": "wk4", "label": {"en":"Speaking confidence"}, "days": [22,30] } ],
  "blocks": [                              // order = lesson order. keys are fixed names (section 7.1)
    { "key": "warmup",    "min": 5,  "minMin": 3, "ai": false, "priority": 3 },
    { "key": "vocab",     "min": 6,  "minMin": 2, "ai": false, "priority": 5 },
    { "key": "speaking",  "min": 10, "minMin": 5, "ai": true,  "priority": 1 },
    { "key": "listening", "min": 7,  "minMin": 3, "ai": false, "priority": 4 },
    { "key": "roleplay",  "min": 8,  "minMin": 4, "ai": true,  "priority": 2 },
    { "key": "wrapup",    "min": 4,  "minMin": 2, "ai": false, "priority": 6 }
  ],
  "extension": null,                       // p45: { "min": 15, "key": "ext" }
  "requiredBlocks": ["speaking", "roleplay"],     // a day can complete when these are done (7.5)
  "newItemsCap": 10, "exposureExtra": 4,          // taught items per day; exposure-only items allowed on top (D-13)
  "revision": { "ladderDays": [1, 3, 6], "warmupItems": 8, "afterMissed": { "recapMinutes": [5, 10] } },
  "targets": {                              // pass targets, each "all listed skills >= value"
    "checkpoint": { "speaking": 65, "listening": 65 },
    "listening_check": { "listening": 65 },
    "final": { "speaking": 65, "listening": 65 }
  },
  "gating": "soft",                        // soft | hard (D-10)
  "milestones": [                          // exactly matches the day cards (validator cross-checks)
    { "key": "cp1", "day": 6,  "kind": "checkpoint",      "target": "checkpoint" },
    { "key": "cp2", "day": 13, "kind": "checkpoint",      "target": "checkpoint" },
    { "key": "lc1", "day": 17, "kind": "listening_check", "target": "listening_check" },
    { "key": "cp3", "day": 20, "kind": "checkpoint",      "target": "checkpoint" },
    { "key": "repair", "day": 28, "kind": "repair" },
    { "key": "final", "day": 30, "kind": "final",         "target": "final" }
  ],
  "weeklyReviewDays": [7, 14, 21],
  "catchup": { "optionA": true, "optionB": "absorb", "absorbCapacity": 3, "dayAbsorbs": 28, "lighterMinutes": null, "compressMax": null },
  "finalUnlock": { "minDoneShare": 0.75, "gatesRequired": "attempted" },
  "maxDaysPerIstDay": 1
}
```
Differences for the other two paths:

| Key | p20 | p45 |
|---|---|---|
| `durationDays`, `badge` | 20, INTENSIVE | 45, COMPLETE |
| `dailyMinutes` | min 45, target 55, max 60 | min 30, target 30, max 30 (+ extension 15) |
| `blocks` (key = minutes, minMin) | warmup 5(3), vocab 8(3), speaking 12(6), listening 8(4), grammar 7(3), roleplay 10(5), wrapup 5(2) = 55. Priority: speaking 1, roleplay 2, warmup 3, grammar 4, listening 5, vocab 6, wrapup 7 | vocab 5(3) (includes grammar and a revision strip of up to 4 items), listening 5(3), speaking 10(5), roleplay 7(4) (the "AI live conversation"), wrapup 3(2) = 30. Priority: speaking 1, roleplay 2, vocab 3, listening 4, wrapup 5. `extension`: `{ "min": 15, "key": "ext" }` |
| `phases` | Foundation 1-5, Daily life 6-10, Real situations 11-15, Confidence 16-20 | five stages 1-9, 10-18, 19-27, 28-36, 37-45 (keys s1..s5) |
| `newItemsCap`, `exposureExtra` | 12, 4 | 8, 4 |
| `revision.ladderDays` | [1, 3] | [1, 3, 7, 14] |
| `revision.warmupItems` | 8 | 4 (strip inside `vocab`) |
| `targets` | checkpoint { speaking 60, listening 60 }; `cp3` overrides to { listening 60 }; final { speaking 60, listening 60 } | stage { speaking 70, listening 70, overall 75 }; final the same |
| `gating` | soft | hard |
| `milestones` | cp1 day 5, cp2 day 10, cp3 day 15 (`targetOverride`: listening only), final day 20 | stage1 day 9, stage2 18, stage3 27, stage4 36 (kind `stage`), final day 45 |
| `weeklyReviewDays` | [] | [9, 18, 27, 36] (these are the stage days) |
| `catchup` | `optionB: "lighter"`, `lighterMinutes: 25`, `compressMax: 3`, `absorbCapacity: 0` | `optionA: true`, `optionB: null` (only extend; stage tests can be taken on any later day) |
| `finalUnlock` | `minDoneShare` 0.75, gatesRequired "attempted" | `minDoneShare` 0.9, gatesRequired "passed" |

### 4.4 Day card `days/<lang>/pXX.days.json`

A file is `{ "schema":"bolo.days/1", "version":1, "lang":"en", "program":"p30", "days":[ <card>, ... ] }` with exactly `durationDays` cards, `day` 1..N in order.
```jsonc
{
  "day": 9, "type": "LESSON",                 // LESSON | LESSON_CHECKPOINT | REVISION_CATCHUP | REVIEW_STAGE | FINAL
  "phase": "wk2",
  "title": { "en": "Daily Routine II: He, She, It" },                              // (1) one clear topic, unique inside the path
  "objective": { "en": "I can say what other people do every day." },              // (2) one sentence
  "unitRefs": [ { "unit": "ROUTINE", "set": "third_person", "role": "primary" } ], // role: primary | secondary | review
  "vocabPhrases": {                                                                 // (3)
    "newItemIds": ["routine.v.starts", "routine.v.finishes"],                     // taught items; count <= newItemsCap
    "exposureItemIds": [],                                                         // optional extra
    "patternIds": ["routine.p.third_person_s"],
    "adaptive": null                                                               // or { "kind": "weak_items", "count": 25 } (days 7, 14, 28, 29 ...)
  },
  "speaking":  { "task": { "en": "Describe the routine of three family members or friends." }, "promptIds": ["routine.s.describe_three"], "pronunciationFocus": { "en": "The -s ending in starts, finishes." }, "targetSeconds": 120 },   // (4)
  "listening": { "task": { "en": "Hear three short routines and match each to a person." }, "scriptIds": ["routine.l.three_people"], "speeds": ["slow", "normal"] },                                      // (5)
  "grammar":   { "pattern": { "en": "Add -s or -es after he, she, it." }, "patternIds": ["routine.p.third_person_s"], "drill": { "exerciseKind": "gap_fill", "count": 6 } },                                  // (6)
  "roleplay":  { "scenario": { "en": "Phone chat: tell a friend what your sister does every day and ask about theirs." }, "roleplayId": "routine.r.phone_friend", "aiPersona": { "en": "A friendly classmate." }, "turns": 6, "twist": null },   // (7)
  "homework":  { "task": { "en": "Write six sentences about a friend's day." }, "extensionTask": null },           // (8) p45: extensionTask is the optional +15 min text
  "expectedOutcome": { "en": "I can describe a friend's day in six clear sentences." },                          // (9) checkpoint days also name the target
  "milestone": null,                                                                // or { "key": "cp1" }: must exist in the program file
  "optional": { "vision": null, "humanPartner": false }                             // vision: { "task": { "en": "Scan an object near you ..." }, "unit": "OBJECTS" }
}
```
Rules for the nine elements: elements 1 to 9 are the fields `title`, `objective`, `vocabPhrases`, `speaking`, `listening`, `grammar`, `roleplay`, `homework`, `expectedOutcome`. On days of type `FINAL`, `REVIEW_STAGE`, `REVISION_CATCHUP` the fields may point at `adaptive` item lists and at assessment components (`"components"` list, see 7.7) instead of one unit, but all nine are still present and non-empty. The 30-day day 28 has `primary_unit = null` and `vocabPhrases.adaptive = { "kind": "weak_items", "count": 30 }`.

Day-type to engine behaviour: `LESSON` normal blocks. `LESSON_CHECKPOINT` blocks run, then the milestone assessment (7.7). `REVISION_CATCHUP` (30-day day 28): blocks run on the learner's weakest items and top three grammar errors; it also absorbs missed days (7.8). `REVIEW_STAGE`: review blocks, then the stage assessment (hard gate on p45). `FINAL`: final assessment, then the report (8.5).

### 4.5 Validator rules (`server/learning/tools/validate-content.mjs`, also called by seed and by `POST /api/admin/learning/content/validate`)

Exit code 0 only when every rule passes. Output: one line per failed rule with file and path. Rules (each has a test in `qa/v19-content.mjs`):

| # | Rule |
|---|---|
| V1 | Every file parses, has the right `schema`, `version`, `lang`; no duplicate JSON keys; no unknown top-level keys. |
| V2 | Each days file has exactly 20, 30, 45 cards for p20, p30, p45; `day` numbers are 1..N in order, none missing, none repeated. |
| V3 | Milestone days match the program: p20 CP 5, 10, 15 + final 20; p30 CP 6, 13, 20, listening check 17, repair 28, final 30 (mock day 29 is a normal `LESSON`); p45 stage 9, 18, 27, 36 + final 45. The day `type` of those days is the matching type and no other day has a milestone type. |
| V4 | The nine elements exist and are non-empty on every card; every `LText.en` has at least 4 words; no card is "vague" (rejects texts that are exactly or start with: "improve speaking", "practice", "learn english"). |
| V5 | Topic (`title.en`) is unique inside a path. The same unit may appear on many days. |
| V6 | No copy-paste: no two days in one path share the same `speaking.task.en`, `listening.task.en`, `roleplay.scenario.en` or `homework.task.en` (case-insensitive). Weekly review / stage / final days may share only the fixed phrase list in `banned-phrases.json -> allowedRepeats`. |
| V7 | Every `unitRefs.unit` exists as a file; every `set` exists in that unit; every id in `newItemIds`, `exposureItemIds`, `patternIds`, `promptIds`, `scriptIds`, `roleplayId` exists in the referenced unit(s). |
| V8 | New-item load: on `LESSON` days `1 <= newItemIds.length <= newItemsCap` and `newItemIds + exposureItemIds <= newItemsCap + exposureExtra`. Weekly review / stage / final / repair days may have 0. Across lesson days of a path the average of `newItemIds.length` is reported and must satisfy `avg(p20) > avg(p30) > avg(p45)` (blueprint D1 check). |
| V9 | Minutes: sum of block minutes = `dailyMinutes.target` for the path (55, 40, 30). Extension only on p45. Priority and `minMin` present for every block. |
| V10 | Cross-path: core minutes 55 > 40 > 30. |
| V11 | `programs/*.json` milestones, `weeklyReviewDays`, `phases` days cover 1..N with no gap and no overlap; `milestones[].day` card has `milestone.key` equal to it. |
| V12 | Banned phrases (G9): any `LText` (any language) in any file matching `banned-phrases.json -> deny` (case-insensitive regex list, initial: `\bfluent\b`, `\bfluency\b` unless the whole sentence also matches the allow list `not (a )?(guarantee|promise|certificate|certification)` or `not fluency`, `guarantee`, `certificate`, `certified`, `native-like`, `pass the (ielts|toefl)`, `exam result`). The validator prints the offending text. |
| V13 | Unit minima from 5.1 (V, P, PT, L, S, R, X). Meanings: `hi` and `gloss` on every item. Optional languages are not required. |
| V14 | `items` and exercises: all answers valid (4.2). `taught` items each appear in at least one exercise at every tier of their skill. |
| V15 | Assessment bank (4.7) coverage rules. |
| V16 | Rules file (4.6) is complete: R1 to R10 present; every numeric key in section 4.6 present and within its stated range. |
| V17 | Every `unit` code used by a day exists in the catalogue 5.1 (typos fail). Every `errorKeys` value exists in `rules.errorPatterns`. |
| V18 | Level progression sanity: a unit's `levelBand` is not above `B1` for p20 days and not above `B2` anywhere. |
| V19 | Lengths and characters: limits in 4.2; Unicode NFC; no control characters. |
| V20 | Language readiness: a `published` release for language L needs `hi` meaning on every item (G14). |

### 4.6 `rules/adaptation.rules.json` (config, G8). Defaults are the blueprint's proposed values.

```jsonc
{
  "schema": "bolo.rules/1", "version": 1,
  "scoring": {                              // section 6
    "overallWeights": { "speaking": 0.25, "listening": 0.20, "vocabulary": 0.15, "grammar": 0.15, "pronunciation": 0.15, "communication": 0.10 },
    "fluency": { "rateLoWpm": 20, "rateHiWpm": 80, "pauseMs": 1200, "pausesPerMinMax": 8, "restartsMax": 3, "w": { "rate": 0.4, "pause": 0.4, "restart": 0.2 } },
    "speaking": { "w": { "fluency": 0.35, "sentenceFormation": 0.30, "taskCompletion": 0.35 } },
    "communication": { "w": { "rubric": 0.5, "moves": 0.5 } },
    "grammarSpoken": { "weightWhenDeterministicPresent": 0.4 },
    "pronunciation": { "unclearBelow": 0.6, "minWords": 8 },
    "listening": { "fastSpeedWeight": 1.25, "transcriptBeforeAnswerPenalty": 0.15, "replayPenaltyPerReplay": 0.05, "replayPenaltyMax": 0.15 },
    "difficultyWeight": { "1": 1.0, "2": 1.25, "3": 1.5, "4": 1.75, "5": 2.0 },
    "tierWeight": { "support": 0.85, "core": 1.0, "stretch": 1.15 },
    "ewma": { "dailyAlpha": 0.30, "assessmentAlpha": 0.50, "minEvidence": 3 },
    "mastery": { "w": { "items": 0.40, "spoken": 0.25, "listening": 0.20, "recall": 0.15 }, "revisitKeepPrev": 0.5 },
    "bands": [ { "max": 34, "band": "A1" }, { "max": 54, "band": "A2" }, { "max": 74, "band": "B1" }, { "max": 89, "band": "B2" }, { "max": 100, "band": "C1" } ]
  },
  "rules": {
    "R1":  { "gapPoints": 20, "maxShiftMin": 5, "vocabMinMin": 2 },
    "R2":  { "masteryBelow": 60, "repeatAfterDays": [1, 3], "reteachItems": 3, "tier": "support" },
    "R3":  { "masteryMin": 60, "masteryMax": 80, "tier": "core" },
    "R4":  { "masteryAbove": 80, "lessonsInRow": 2, "tier": "stretch", "skipOptionalDrills": true },
    "R5":  { "sameErrorCount": 3, "withinHours": 48, "drillMinutes": 3 },
    "R6":  { "sameSoundCount": 3, "withinDays": 7, "wordScoreBelow": 0.6, "sound_map": { "v_w": ["very","wary","vine","wine","west","vest"], "th": ["think","three","this","that"], "s_endings": ["starts","goes","watches"] } },
    "R7":  { "pausesPerMinAtLeast": 5, "restartsPerResponseAtLeast": 2, "lastBlocks": 2, "action": ["shorter_targets", "sentence_starters", "slow_ai_speech"] },
    "R8":  { "listeningBelow": 60, "slowFirstWithTranscriptAfter": true },
    "R9":  { "trim": true, "keepPriority": "program.blocks.priority", "deferToNextDay": true, "maxDeferredPerDay": 2 },
    "R10": { "retestWithinHours": 48, "retestAvailableAfterHours": 12, "weakUnits": 3, "retestSize": "short", "maxAttemptsBeforeHelp": 3 }
  },
  "errorPatterns": {                        // closed list of keys the rubric may return (validator V17)
    "gram.third_person_s": { "kind": "grammar", "label": "he/she/it + verb-s" },
    "gram.past_simple": { "kind": "grammar" }, "gram.articles": { "kind": "grammar" }, "gram.word_order": { "kind": "grammar" },
    "gram.plural_s": { "kind": "grammar" }, "gram.be_verb": { "kind": "grammar" }, "gram.prepositions": { "kind": "grammar" },
    "gram.question_form": { "kind": "grammar" }, "gram.tense_mix": { "kind": "grammar" }, "gram.modal": { "kind": "grammar" },
    "sound.v_w": { "kind": "sound" }, "sound.th": { "kind": "sound" }, "sound.s_endings": { "kind": "sound" }, "sound.final_consonants": { "kind": "sound" }
  },
  "recommend": { "placementAbove": { "overall": 60, "vocabulary": 60, "grammar": 55 }, "veryLow": { "overallBelow": 25, "minutesBelow": 30 },
                 "deadlineDaysMax20": 21, "minutes20": 45, "deadlineDaysMin45": 42, "minutes30": [30, 44], "default": "p30",
                 "work_goals": ["work"] },
  "placement": { "creditAccuracy": 0.80, "minItemsPerUnit": 3, "creditedMastery": 75, "onlyPrograms": ["p45"] },
  "credit": { "byProgram": { "p20": 60, "p30": 65, "p45": 70 } },                     // mastery needed for credit when switching paths (6.9, 7.9)
  "catchup": { "oneDayRecapMin": 5, "oneDayRecapMinWhenWeak": 10, "weakItemsForLongRecap": 8, "welcomeBackMin": 10, "welcomeBackWeakItems": 10, "miniAssessmentItems": 6, "pauseAfterDays": 8 },
  "gates": { "retestCooldownHours": 12 },
  "assessment": { "initial": { "listening": 4, "vocabulary": 6, "grammar": 6, "read_aloud": 3, "speak": 2, "startDifficulty": 2, "maxMinutes": 10 },
                  "mini": { "vocabulary": 3, "listening": 2, "speak": 1 },
                  "checkpointSize": { "checkpoint": { "listening": 5, "vocabulary": 5, "grammar": 4, "speak": 2, "read_aloud": 2 }, "listening_check": { "listening": 6 }, "stage": { "listening": 6, "vocabulary": 6, "grammar": 6, "speak": 3, "read_aloud": 3 }, "final": { "listening": 8, "vocabulary": 8, "grammar": 10, "speak": 4, "read_aloud": 4 }, "retest": { "listening": 3, "vocabulary": 3, "grammar": 2, "speak": 1 } } },
  "planner": { "tierSwitchLearnerWins": true, "optionalDrillsDropFirst": true, "maxMinutesBelowPlan": 0.5 },
  "retention": { "errorSampleDays": 30, "signalDays": 180 }
}
```
Override keys (`rule_overrides.rule_key`): a dotted path under the file, with an optional program prefix for per-path values: `rules.R1.gapPoints`, `p30:targets.checkpoint.speaking` (targets live in the program file, so a `pXX:` override addresses the program config). `rules.js` merges: file value, then override. Admin may set only keys listed in `ADMIN_EDITABLE` in `server/learning/rules.js` (numbers within the range checked by the same table); everything else answers `400 NOT_EDITABLE`. Every override and reset writes `learning_admin_audit`.

### 4.7 Assessment bank `bank/<lang>/assessment.items.json`

`{ "schema":"bolo.bank/1", "version":1, "lang":"en", "items":[ ... ] }`. Item (the `payload` column holds everything except the indexed fields):
```jsonc
{ "code": "A-L-021", "kind": "listen_mcq", "skill": "listening", "unit": "ROUTINE", "difficulty": 2, "variantGroup": "L-routine-a",
  "script": [ { "speaker": "A", "text": "..." } ], "speed": "normal", "question": {"en":"..."}, "options": ["..."], "answer": 1 }
{ "code": "A-V-004", "kind": "vocab_mcq", "skill": "vocabulary", "unit": "FOOD", "difficulty": 1, "variantGroup": "V-food-a", "prompt": {"en":"..."}, "options": [], "answer": 0 }
{ "code": "A-G-010", "kind": "grammar_gap", "skill": "grammar", "unit": "PAST", "difficulty": 3, "variantGroup": "G-past-a", "stem": "Yesterday I ___ to the market.", "options": ["go","went","gone"], "answer": 1, "errorKey": "gram.past_simple" }
{ "code": "A-R-002", "kind": "read_aloud", "skill": "pronunciation", "difficulty": 2, "variantGroup": "R-a", "target": "Very good, thank you." }
{ "code": "A-S-001", "kind": "speak_open", "skill": "speaking", "difficulty": 1, "variantGroup": "S-intro", "prompt": {"en":"Tell me about your day in a few sentences."}, "minWords": 12, "scoresAlso": ["communication"] }
```
Coverage (V15): per language at least: 12 `listen_mcq` (difficulty 1 to 5, at least 2 per level, at least 6 using `slow`/`normal` pairs), 20 `vocab_mcq`, 18 `grammar_gap`, 8 `read_aloud`, 6 `speak_open`; every item belongs to a `variantGroup` with at least 3 members (so retests and checkpoints can pick different ones); at least 3 items tagged to every unit that is credited by placement (5.1, `placement: true` units); every `unit` exists.

Initial assessment composition (8 to 10 minutes, config `rules.assessment.initial`, default): listening 4 items (2 at slow, 2 at normal, staircase), vocabulary 6, grammar 6, read-aloud 3, speaking 2 (`A-S-001` family + one scene prompt). Staircase: start difficulty 2; correct = next item of that skill is difficulty +1 (max 5), wrong = -1 (min 1).

### 4.8 Seed script `server/learning/tools/seed-content.mjs`

```
node server/learning/tools/seed-content.mjs [--dry-run] [--lang en] [--env-file <path>] [--status draft|reviewed|published]
```
Behaviour (tests in `qa/v19-content.mjs`):
1. Runs the validator first. Any failure: print and exit 1, nothing written.
2. Computes `checksum = sha256(canonical JSON of the file)` (canonical = keys sorted, no whitespace; use `canonical()` from `server/db/canon.js`).
3. For each file, compares with the DB row at `(code, version[, language])`:
   - row missing: INSERT (status = `draft` unless `--status`).
   - row present and checksum equal: skip ("unchanged").
   - row present and checksum differs: REFUSE the whole run with the message "file X changed but version is still N: raise version". Seeded versions are immutable.
4. In one transaction per language: inserts units, day files, programs, rules, bank items, then creates (or finds the identical) `content_releases` row for each program: `release_no = max+1`, `units` map from the files, `manifest_checksum = sha256(of all checksums)`. If an identical manifest exists, no new release.
5. `--dry-run` runs steps 1 to 4 against the DB read-only and prints what it would insert, skip or refuse. Exit code 0 means "would succeed".
6. Idempotent: running it twice in a row writes nothing the second time.
7. The seed never changes `status` of an existing row and never touches learner tables. Status moves only through the admin release route (8.9) which requires `validator_report.ok === true` from the stored run on exactly those rows.
8. Needs the same MYSQL settings as the server (`MYSQL_*`, or `--env-file`). It never prints a password.

---

## 5. Unit catalogue and day maps (so three authors can work in parallel)

Source: blueprint B2-06 (unit to day table) and the Part C day tables. 24 units. Where the blueprint table and the day tables disagree, the day tables win (D-17). "Days" below are primary uses. A unit can be used on many days through its `sets`.

### 5.1 The 24 units, minima and authoring batches

Minima: `V` = words, `P` = phrases, `PT` = patterns, `L` = listening scripts (2 questions each), `S` = speaking prompts (at least 2 per tier), `R` = roleplays (all 3 tiers each), `X` = exercises per tier (all four skills that the unit teaches, at least 3 kinds). Sizing rule: `V = max(12, 6 x D)`, `P = max(8, 3 x D)` where D = most days one path gives the unit (so 9 items a day plus margin). Per-day taught items must still obey the path caps (V8). `placement` = unit can be credited by the initial assessment (45-day only).

| # | Code | Title | Band | p20 days | p30 days | p45 days | V | P | PT | L | S | R | X | placement | Batch |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | GREET | Greetings, names and the alphabet | A1 | 1 | 1 | 1 | 12 | 8 | 2 | 4 | 6 | 3 | 6 | yes | A |
| 2 | PERSON | About me: country, age, work or study, numbers, self-introduction | A1 | 2 | 2, 3 | 2, 3, 4 | 18 | 10 | 4 | 6 | 8 | 4 | 6 | yes | A |
| 3 | OBJECTS | Things and places around me | A1 | 3 | 5 | 5 | 14 | 8 | 3 | 4 | 6 | 3 | 6 | yes | A |
| 4 | FAMILY | Family and people | A1 | 4 | 6 | 6 | 14 | 8 | 3 | 4 | 6 | 3 | 6 | yes | A |
| 5 | SENTENCE | Sentence building and word order | A1 | - | 4 | - | 10 | 8 | 3 | 3 | 6 | 3 | 6 | yes | A |
| 6 | ROUTINE | Daily routine, time and appointments | A1 | 6, 7 | 8, 9, 10 | 7, 8 | 24 | 12 | 4 | 6 | 8 | 4 | 6 | yes | A |
| 7 | QUESTIONS | Asking questions | A1 | 8 | 11 | 10 | 10 | 12 | 3 | 4 | 6 | 3 | 6 | yes | A |
| 8 | RESCUE | Survival and rescue phrases, polite requests | A1 | 5 | - | - | 8 | 12 | 2 | 3 | 6 | 3 | 6 | no | A |
| 9 | FOOD | Food, drink and ordering, restaurant | A1 | 9, 13 | 12 | 11 | 18 | 12 | 3 | 5 | 6 | 4 | 6 | yes | B |
| 10 | SHOP | Shopping, money and prices | A2 | 10 | 13 | 12 | 16 | 10 | 3 | 5 | 6 | 3 | 6 | yes | B |
| 11 | DIRECT | Places, directions and transport | A2 | 11, 12 | 18 | 13, 14 | 18 | 12 | 4 | 6 | 6 | 4 | 6 | yes | B |
| 12 | HEALTH | Health and emergencies | A2 | 14 | 19 | 15 | 14 | 10 | 2 | 4 | 6 | 3 | 6 | yes | B |
| 13 | PHONE | Phone calls, invitations and plans | A2 | 15 | 25 (10 secondary) | 16 | 12 | 12 | 3 | 5 | 6 | 3 | 6 | no | B |
| 14 | PAST | Talking about the past | A2 | 16 | 22 | 17 | 12 | 8 | 3 | 4 | 6 | 3 | 6 | yes | B |
| 15 | FUTURE | Future plans and goals | A2 | 17 | 23 | 21 | 12 | 8 | 3 | 4 | 6 | 3 | 6 | yes | B |
| 16 | OPINION | Opinions, likes, describing, comparing and deciding | A2 | 18 | 21, 24 | 19, 20, 26 | 20 | 12 | 5 | 6 | 8 | 4 | 6 | no | B |
| 17 | TRAVELP | Travel problems, hotel and settling in | B1 | 19 (secondary) | 20 | 37, 38 | 16 | 12 | 3 | 5 | 6 | 4 | 6 | no | C |
| 18 | WORKSTUDY | Work and study situations, interviews, customer service | B1 | - | 27 | 28, 29, 30, 34 | 24 | 16 | 5 | 6 | 8 | 5 | 6 | no | C |
| 19 | STORY | Telling a story and keeping a conversation going | B1 | - | - | 22, 23, 24 | 18 | 10 | 4 | 5 | 8 | 4 | 6 | no | C |
| 20 | DISCUSS | Group discussion, presentation and debate, explaining simply | B1 | - | - | 31, 32, 33, 39, 40, 41 | 24 | 20 | 5 | 6 | 10 | 5 | 6 | no | C |
| 21 | CLARIFY | Handling misunderstandings, natural phrases and idioms | B1 | - | - | 42 | 12 | 10 | 2 | 4 | 6 | 3 | 6 | no | C |
| 22 | ADVICE | Giving advice and instructions | B1 | - | - | 35 | 12 | 8 | 3 | 3 | 6 | 3 | 6 | no | C |
| 23 | LISTENSKILL | Listening skills, key words and real-world listening | A2 | - | 15, 17 | 43 | 12 | 10 | 2 | 12 | 6 | 3 | 6 | no | C |
| 24 | PRONUN | Pronunciation clinic and connected speech | A2 | - | 16 | 25 | 10 | 6 | 2 | 4 | 6 | 2 | 6 | no | C |
| 25 | OPENCONV | Open conversation, mock and final tests | B1 | 19 (primary), 20 | 26, 29, 30 | 44, 45 | 20 | 20 | 0 | 6 | 12 | 6 | 6 | no | C |

That is 25 codes: the blueprint table has 19 rows; six skill units (SENTENCE, RESCUE, LISTENSKILL, PRONUN, CLARIFY, ADVICE) were split out because the day tables teach them on their own days (D-17). Batch sizes: A = 8 units (GREET to RESCUE), B = 8 units (FOOD to OPINION), C = 9 units (TRAVELP to OPENCONV). Authors own whole units; they never edit another batch's files.

Special rules per unit:
- `OPENCONV` has no new vocabulary; `items` are 20 goal-based words and 20 filler/linking phrases (for the "Sorry? count" and "linking words" tasks), plus at least 12 topics as speaking prompts across the 5 goals, and the scenario pools for final tests: clinic, shop, ticket counter, hotel (p20 uses the first three, p30 all four), and goal roleplays for p45 (job, travel, study, daily life). `roleplays[].goalTags` must cover `daily`, `travel`, `work`, `study`, `confidence`.
- `PRONUN` carries `minimalPairs` (at least 20 pairs, tagged `soundTag`) and the fixed sound list that the R6 `sound_map` uses.
- `LISTENSKILL` carries at least 12 scripts (clinic, announcements, voicemail, phone messages, news-like clips, "He said that" reported speech at B1) with `speeds` slow and normal.
- Smart Vision optional tasks (never required): `OBJECTS` (p20 day 3, p30 day 5, p45 day 5), `FOOD` (p20 day 9, p45 day 11), `OPINION#describe_photo` (p30 day 21). They are `optional.vision` on those cards only.
- Every unit contains the examples in India-flavoured everyday settings (rupees, UPI, bus, chai) as the blueprint does, but no brand names that need permission.

### 5.2 20-day path: day to unit map (`p20`)

| Day | Title | Type | Primary unit#set | Secondary / notes |
|---|---|---|---|---|
| 1 | Greetings and Introductions | LESSON | GREET#core | roleplay: meet Maya (4 turns) |
| 2 | About Me: Country, Age, Work or Study | LESSON | PERSON#facts | numbers 0-20 |
| 3 | Things Around Me: This, That, I Have | LESSON | OBJECTS#core | optional vision |
| 4 | Family and People | LESSON | FAMILY#core | family-tree listening |
| 5 | Survival Phrases + Checkpoint 1 | LESSON_CHECKPOINT (cp1) | RESCUE#core | tests days 1-4 (GREET, PERSON, OBJECTS, FAMILY); ~15 weak items |
| 6 | My Daily Routine | LESSON | ROUTINE#habits | |
| 7 | Time, Days and Appointments | LESSON | ROUTINE#time | numbers 20-100 |
| 8 | Asking Questions: Who, What, Where, When | LESSON | QUESTIONS#core | |
| 9 | Food and Drink | LESSON | FOOD#core | optional vision (kitchen) |
| 10 | Shopping and Prices + Checkpoint 2 | LESSON_CHECKPOINT (cp2) | SHOP#core | tests days 6-9 + shopping |
| 11 | Places and Directions | LESSON | DIRECT#places | |
| 12 | Transport and Travel | LESSON | DIRECT#transport | sold-out twist |
| 13 | Restaurant Conversation | LESSON | FOOD#restaurant | polite requests |
| 14 | Health and Emergencies | LESSON | HEALTH#core | |
| 15 | Making Plans and Phone Calls + Checkpoint 3 | LESSON_CHECKPOINT (cp3, listening only) | PHONE#core | 6 voicemails |
| 16 | Talking About Yesterday | LESSON | PAST#core | |
| 17 | Plans and Future | LESSON | FUTURE#core | |
| 18 | Opinions, Likes and Describing | LESSON | OPINION#core | 90-second talk |
| 19 | Full Conversation Challenge | LESSON | OPENCONV#challenge | secondary TRAVELP#sim ("first day in a new city"); adaptive 40 weak items |
| 20 | Final Assessment and Learning Report | FINAL | OPENCONV#final | adaptive top 25 weak items; scenario pool clinic, shop, ticket counter |

### 5.3 30-day path (`p30`)

| Day | Title | Type | Primary unit#set | Secondary / notes |
|---|---|---|---|---|
| 1 | Greetings and Names | LESSON | GREET#core | alphabet A-Z |
| 2 | About Me: Country, Age, Work or Study | LESSON | PERSON#facts | |
| 3 | My First Introduction (60 seconds) | LESSON | PERSON#self_intro | records nothing (D-15) |
| 4 | Sentence Building I: Word Order | LESSON | SENTENCE#core | |
| 5 | Things and Places Around Me | LESSON | OBJECTS#core | optional vision |
| 6 | Family and People + Checkpoint 1 | LESSON_CHECKPOINT (cp1) | FAMILY#core | tests days 1-5 |
| 7 | Week 1 Review and Speaking Practice | LESSON (weekly review) | none | review: GREET, PERSON, SENTENCE, OBJECTS, FAMILY; adaptive 15 weak items |
| 8 | Daily Routine I | LESSON | ROUTINE#habits | |
| 9 | Daily Routine II: He, She, It | LESSON | ROUTINE#third_person | |
| 10 | Time, Days and Weekly Plans | LESSON | ROUTINE#time | secondary PHONE#appointments |
| 11 | Questions I: Yes/No and Wh- | LESSON | QUESTIONS#core | |
| 12 | Food, Drink and Ordering | LESSON | FOOD#core | |
| 13 | Shopping and Prices + Checkpoint 2 | LESSON_CHECKPOINT (cp2) | SHOP#core | tests days 8-12 |
| 14 | Week 2 Review and Vocabulary Builder | LESSON (weekly review) | none | review: ROUTINE, QUESTIONS, FOOD, SHOP; 20 words in own sentences |
| 15 | Listening Skills I: Catching Key Words | LESSON | LISTENSKILL#keywords | |
| 16 | Pronunciation Clinic | LESSON | PRONUN#clinic | 20 AI-chosen minimal pairs from the learner's flagged sounds |
| 17 | Listening Lab II + Listening Check | LESSON_CHECKPOINT (lc1, listening only) | LISTENSKILL#lab | 6-item test |
| 18 | Directions and Transport | LESSON | DIRECT#core | |
| 19 | Health and Emergencies | LESSON | HEALTH#core | |
| 20 | Travel Problems and Hotel + Checkpoint 3 | LESSON_CHECKPOINT (cp3) | TRAVELP#core | 2 scenarios |
| 21 | Week 3 Review and Speaking Lab: Describe a Photo | LESSON (weekly review) | OPINION#describe_photo | review: DIRECT, HEALTH, TRAVELP; optional vision |
| 22 | Talking About the Past | LESSON | PAST#core | |
| 23 | Future Plans and Goals | LESSON | FUTURE#core | |
| 24 | Opinions and Descriptions: Longer Answers | LESSON | OPINION#core | |
| 25 | Phone Calls and Voice Messages | LESSON | PHONE#core | |
| 26 | Real-World Conversation I: Open Chat | LESSON | OPENCONV#open_chat | 20 goal words |
| 27 | Real-World Conversation II: Work and Study Situations | LESSON | WORKSTUDY#core | goal picks interview or college-office roleplay |
| 28 | Revision and Weak-Area Repair (Catch-up Day) | REVISION_CATCHUP | none (dynamic) | adaptive 30 weakest items, top 3 grammar errors; absorbs missed days |
| 29 | Mock Conversation Day | LESSON | OPENCONV#mock | 5-minute free conversation, 3 AI-picked topics |
| 30 | Final Assessment and Learning Report | FINAL | OPENCONV#final | top 25 items; scenario pool clinic, shop, ticket, hotel |

### 5.4 45-day path (`p45`)

| Day | Title | Type | Primary unit#set | Secondary / notes |
|---|---|---|---|---|
| 1 | Greetings, Names and the Alphabet | LESSON | GREET#core | |
| 2 | Numbers, Age and Phone Numbers | LESSON | PERSON#numbers | |
| 3 | About Me: Country, Languages, Work or Study | LESSON | PERSON#facts | |
| 4 | My Self-Introduction (60 Seconds) | LESSON | PERSON#self_intro | |
| 5 | Things Around Me: This, That, These, Those | LESSON | OBJECTS#core | optional vision |
| 6 | Family and Friends | LESSON | FAMILY#core | |
| 7 | Daily Routine I: I, You, We, They | LESSON | ROUTINE#habits | |
| 8 | Daily Routine II: He, She, It and Time | LESSON | ROUTINE#third_person | secondary ROUTINE#time |
| 9 | Review + Stage 1 Assessment: Foundation | REVIEW_STAGE (stage1) | none | review days 1-8, 25 weak items |
| 10 | Asking Questions: Yes/No and Wh- | LESSON | QUESTIONS#core | |
| 11 | Food, Drink and Ordering | LESSON | FOOD#core | optional vision |
| 12 | Shopping, Money and Prices | LESSON | SHOP#core | |
| 13 | Places, Directions and Maps | LESSON | DIRECT#places | |
| 14 | Transport and Travel | LESSON | DIRECT#transport | |
| 15 | Health and Emergencies | LESSON | HEALTH#core | |
| 16 | Phone Calls and Making Plans | LESSON | PHONE#core | |
| 17 | Past Simple: Yesterday and Last Weekend | LESSON | PAST#core | |
| 18 | Review + Stage 2 Assessment: Everyday Conversations | REVIEW_STAGE (stage2) | none | review days 10-17, 30 weak items |
| 19 | Describing People and Places | LESSON | OPINION#describe | |
| 20 | Likes, Preferences and Opinions | LESSON | OPINION#opinions | |
| 21 | Future Plans and Goals | LESSON | FUTURE#core | |
| 22 | Telling a Story I: Sequencing | LESSON | STORY#sequence | |
| 23 | Telling a Story II: Past Continuous | LESSON | STORY#past_continuous | |
| 24 | Follow-up Questions and Keeping a Conversation Going | LESSON | STORY#followups | |
| 25 | Connected Speech and Natural Rhythm | LESSON | PRONUN#connected | |
| 26 | Comparing, Choosing and Deciding | LESSON | OPINION#compare | |
| 27 | Review + Stage 3 Assessment: Storytelling and Opinion | REVIEW_STAGE (stage3) | none | review days 19-26, 30 weak items; optional human partner (if exchange is on) |
| 28 | Job Interview I: About You | LESSON | WORKSTUDY#interview1 | |
| 29 | Job Interview II: Experience and Why This Job | LESSON | WORKSTUDY#interview2 | 8-minute full interview |
| 30 | Workplace Communication | LESSON | WORKSTUDY#workplace | |
| 31 | Group Discussions | LESSON | DISCUSS#group | optional human partner |
| 32 | Short Presentation I: Structure | LESSON | DISCUSS#present1 | |
| 33 | Short Presentation II: Delivery and Questions | LESSON | DISCUSS#present2 | |
| 34 | Customer Service and Problem Solving | LESSON | WORKSTUDY#service | |
| 35 | Giving Advice and Instructions | LESSON | ADVICE#core | |
| 36 | Review + Stage 4 Assessment: Interview and Presentation | REVIEW_STAGE (stage4) | none | review days 28-35, 30 weak items |
| 37 | Roleplay I: Travel Problems | LESSON | TRAVELP#core | |
| 38 | Roleplay II: Settling in a New City | LESSON | TRAVELP#settle | |
| 39 | Debate Basics I: State Your Position | LESSON | DISCUSS#debate1 | |
| 40 | Debate Basics II: Respond and Rebut Politely | LESSON | DISCUSS#debate2 | optional human partner |
| 41 | Explaining Complex Things Simply | LESSON | DISCUSS#explain | |
| 42 | Handling Misunderstandings and Natural Phrases | LESSON | CLARIFY#core | |
| 43 | Real-World Listening: News, Podcasts and Voice Notes | LESSON | LISTENSKILL#real | |
| 44 | Full Mock Conversation Day | LESSON | OPENCONV#mock | ~35 personal weak items |
| 45 | Final Performance Assessment and Learning Report | FINAL | OPENCONV#final | goal-based roleplay (job, travel, study, daily life); top 30 items |

Unit `set` keys named above are the contract between authors and day cards; an author may add more sets but must provide at least the sets named here (V7 fails on a missing one). `core` = the default set holding every taught item of a single-day unit.

Day totals check (validator V2/V3): p20 = 16 lesson + 3 checkpoint + 0 review + 1 final; p30 = 24 lesson + 4 checkpoint-type (6, 13, 17, 20) + 1 repair + 1 final; p45 = 40 lesson + 4 review-stage + 1 final. Weekly review days (p30 7, 14, 21) and the mock days (p30 29, p45 44) are plain `LESSON`.

---

## 6. Scoring definitions (exact; implemented in `server/learning/scoring.js`, unit tests in `qa/v19-scoring.mjs`)

All numbers come from `adaptation.rules.json -> scoring` (G8). `clamp01(x)`, `round()` = nearest integer. "Not measured" = `null`; it is never replaced by a guess.

### 6.1 The six skills and what feeds each

| Skill | Deterministic part | AI part (existing `assess` task) | Existing component reused |
|---|---|---|---|
| listening | server-graded listening questions (6.3) | none | `/api/tts` plays the clip (phone TTS fallback) |
| vocabulary | server-graded meaning / recall exercises | `vocabularyUse` from spoken answers | none |
| grammar | server-graded gap-fill / ordering | `grammarAccuracy` from spoken answers | none |
| pronunciation | `/api/stt` word sureness for read-aloud and say-it | none | `scoreTarget` (`server/pron.js`) gives `pron.score`; `clarityOf` gives free-speech clarity |
| speaking | fluency indicator from phone speech timing (6.2) | `sentenceFormation`, `taskCompletion` | `/api/stt` for the text |
| communication | "moves" counted in roleplay (6.2) | `communicationMoves` | none |

### 6.2 Spoken response measures
Per spoken response `r` the phone sends `{ words (STT words with p), speechMs, pauses, durationMs }` measured with the existing VAD (`src/lib/vad.ts`); the server counts `words` and `restarts` from the transcript itself and ignores the phone's numbers when they are impossible (`speechMs > durationMs`, `pauses > words`).
- `rate = words / (speechMs / 60000)`; `rateScore = 100 * clamp01((rate - rateLoWpm) / (rateHiWpm - rateLoWpm))`
- `pausesPerMin = pauses / (durationMs / 60000)`; `pauseScore = 100 * (1 - clamp01(pausesPerMin / pausesPerMinMax))`
- `restarts` = count of an immediate repeat of the first one or two words of a sentence ("I I want", "I want I want") in the transcript; `restartScore = 100 * (1 - clamp01(restarts / restartsMax))`
- `fluency = w.rate*rateScore + w.pause*pauseScore + w.restart*restartScore` (defaults 0.4, 0.4, 0.2). Fluency is about hesitation, never accent.
- A response with fewer than 5 words or `speechMs < 1500` is excluded from all spoken scores (too little to judge) and counted as `tooShort`.
- AI rubric (one call per block or assessment, all responses together, max 6): `{ taskCompletion, sentenceFormation, grammarAccuracy, vocabularyUse, communicationMoves }` integers 0-100, plus `errors[]` (6.8) and `note` (at most 160 chars). Anchors given in the prompt: 0-20 no attempt or not understandable; 40 partly answers, many errors; 60 understandable, some errors; 80 clear, small errors; 100 accurate. The prompt says accent is never an error. Any missing or out-of-range number = rubric `failed` for this call (no partial acceptance).
- `speaking_r = w.fluency*fluency + w.sentenceFormation*sentenceFormation + w.taskCompletion*taskCompletion` (0.35, 0.30, 0.35). If the rubric failed: `speaking_r = null` (fluency alone is kept only for R7).
- `moves` (deterministic): `expected = max(1, round(tierTurns / 3))`; `moves = 100 * min(1, (learnerQuestions + clarifications + followUps) / expected)`, where a learner question is a sentence ending in `?` or starting with a wh-word, and clarifications are matches of the unit's clarification phrase list (from `LISTENSKILL`/`CLARIFY`/`RESCUE` items, fixed `clarificationPhrases` in rules). `communication_r = w.rubric*communicationMoves + w.moves*moves` (0.5, 0.5); rubric failed = `null`.

### 6.3 Graded items
`value v` in 0..1 and weight `w = difficultyWeight[difficulty] * tierWeight[tier]` (assessment items have no tier = 1.0; exercises without difficulty use 2).
- `mcq_meaning`, `gap_fill`, `listen_pick`, assessment `*_mcq`, `grammar_gap`: `v = 1` if the sent `choice` equals `answer`, else 0. The server grades; the phone only sends the choice.
- `order_words`: `v = 1` if the sent order equals `answer`, else 0.
- `match_pairs`: `v` = correct pairs / total pairs.
- `say_it`, `read_aloud`: `v = pron.score / 100` from `/api/stt?target=` when `pron.measured`; if not measured the item is left out (not graded, not zero) and counted as `unmeasured`.
- Listening items: `v' = v * (1 - min(replayPenaltyMax, replays * replayPenaltyPerReplay)) * (1 - transcriptBeforeAnswerPenalty if the transcript was opened before answering)`; `w` is multiplied by `fastSpeedWeight` when the clip was played at normal or faster speed. Penalties apply to practice only; the penalised value is what is stored.

Skill score from a set of items: `score = round(100 * sum(w*v) / sum(w))`; with no items = `null`.
- `listening = score(listening items)`.
- `vocabulary = 0.8*score(vocabulary items) + 0.2*vocabularyUse_rubric` when spoken answers exist and the rubric succeeded; otherwise `score(items)`.
- `grammar = (1-rubricWeight)*score(grammar items) + rubricWeight*grammarAccuracy_rubric` (rubricWeight 0.4) when both exist; otherwise whichever exists.
- `pronunciation = 0.7*score(say_it/read_aloud items) + 0.3*clarity` when both exist; one alone otherwise; `clarity` = `clarityOf(turns).pronunciation` (needs at least `minWords` 8 words with sureness).
- `speaking = mean(speaking_r)` over included responses (null if none or rubric failed for all).
- `communication = mean(communication_r)` likewise.
- `overall = round(sum(overallWeights[s] * score[s]) / sum(overallWeights[s]))` over the measured skills only; `null` when fewer than 4 skills are measured.
- `band` (an ESTIMATE, never a result): first entry of `scoring.bands` with `overall <= max`. Shown as "estimated level" (G9). The learner's `self_level` is stored apart and is the one used for exchange display; `ai_level` is used for lesson difficulty (D-18).

### 6.4 Topic mastery (0-100) per learner, language, unit
After a day is completed, for each unit `U` that the day taught (`role` primary or secondary):
- `items` = score of graded exercises tagged to `U` today (vocabulary, grammar, say_it), tier weights included;
- `spoken` = mean `taskCompletion` of today's speaking and roleplay responses whose prompt or roleplay belongs to `U` (null if rubric failed or none);
- `listeningU` = score of today's listening questions of `U`'s scripts;
- `recall` = accuracy (grade >= 3 share x 100) of today's warm-up revision items that belong to `U` (null if none were due).
`mastery_day = round(sum(w_c * c) / sum(w_c))` over the non-null components with `w = mastery.w` (0.40, 0.25, 0.20, 0.15); no component = no update.
`mastery_new = mastery_day` for a first lesson or a credited unit; otherwise `round(revisitKeepPrev * old + (1 - revisitKeepPrev) * mastery_day)` (keep 0.5). `high_streak` increases by 1 when `mastery_new > R4.masteryAbove`, else resets to 0. `next_review_on` = today + `R2.repeatAfterDays[0]` when `mastery_new < R2.masteryBelow` (the second repeat after `[1]` more days is scheduled when the first repeat is done), else null.
Revision-only days (weekly review, repair, stage review) update `mastery` of the reviewed units by the same formula using only their `recall` and `items` components.

### 6.5 Skill update after a day (EWMA) and history
For each skill `s` with `n` observations today and day score `obs`: `alpha = dailyAlpha * min(1, n / minEvidence)`; `new = round(old + alpha * (obs - old))`; if `old` is null then `new = obs` when `n >= 1`. `skills_n[s] += n`. After an assessment (initial, mini, milestone, final) `alpha = assessmentAlpha` (0.5; for the initial assessment `old` is null so `new = obs`). Every update appends one `learner_skill_history` row (source daily / initial / checkpoint / stage / final / mini / exchange) so "change since Day 1" is a query (Day 1 = the `initial` row).

### 6.6 Item strength and weakness (revision)
`strength = round(100 * (1 + (19/81) * days / s) ^ -0.5)` with `days = (now - last_ms) / 86400000` and `s` from the stored FSRS card (the same formula as `retrievability` in `src/lib/srs.ts`; a test compares both over 1000 random cards). `s <= 0` gives 0. "Weak" = lowest strength first, ties by lapses desc then due asc. "Due" = `due_ms <= now + 15 min`.

### 6.7 Revision ladder (reuses `src/lib/srs.ts`, D-12)
The phone computes the next card with the existing `review(card, grade)`; the server stores it after the same validation as `cleanCard` plus:
- a newly taught item is inserted with a new card and `due_ms = now + ladderDays[0] days`, `ladder_step = 0`;
- on a recalled review (`grade >= 2`) with `ladder_step < ladderDays.length - 1`: `due_ms = min(card.due, now + ladderDays[ladder_step + 1] days)`, then `ladder_step += 1`; once the ladder is used up, `due_ms = card.due` (FSRS decides);
- on `grade = 1`: `ladder_step = 0`, `due_ms = card.due` (FSRS: 10 minutes);
- the server rejects a card whose `reps` is not exactly the stored `reps + 1`, or whose `last` is more than 5 minutes from now (`400 BAD_CARD`).
- Before a milestone day (the day before the day-card with `milestone`), the warm-up also pulls up to `warmupItems` of the lowest-strength items of the units that milestone covers, even if not yet due ("at each checkpoint", B2-03).
Spoken revision: the warm-up asks the learner to say the item (`say_it` style, `/api/stt` scored); reading-only revision is allowed as fallback when the mic is denied.

### 6.8 Error patterns
The closed list is `rules.errorPatterns`. The tutor turn and the rubric may return `errors: [{ key, wrong, right }]`; unknown keys are dropped; `wrong`/`right` are cut to 200 characters and dropped when they contain a run of 6 or more digits (phone numbers) or an `@`. Recording: `total += 1`, push now to `recent` (keep 10), keep the 3 newest samples. Sound flags come from pronunciation words with `p < R6.wordScoreBelow` (or `s = 2`) whose word is in `R6.sound_map[k]` (the key becomes `sound.<k>`). The same wrong sentence in the same block is recorded once. A learner may dismiss a pattern (`dismissed = 1`); dismissed patterns never trigger rules. A daily job deletes samples older than `retention.errorSampleDays` and `learner_signals` older than `retention.signalDays`.

---

## 7. Engine behaviour

### 7.1 Block keys
`warmup`, `vocab`, `speaking`, `listening`, `grammar`, `roleplay`, `wrapup`, `ext`. Canonical split per path is in 4.3 (D-16: the Part B table is canonical; the sample "Day 9" split in B4-06 is illustrative). Block to content: `warmup` = revision items (6.7) spoken; `vocab` = the day's `newItemIds` and `exposureItemIds` (hear, repeat, recall; exercises `mcq_meaning`, `say_it`); `speaking` = tutor conversation on `speaking.promptIds` (AI turns, `ai: true`); `listening` = `scriptIds` with questions; `grammar` (p20 only; in p30 and p45 the drill is inside `speaking` or `vocab`) = `grammar.drill`; `roleplay` = `roleplayId` (AI plays the role); `wrapup` = score summary, correction cards, homework text and tomorrow preview (no AI call except none). `ext` (p45) = optional extra roleplay or revision, never required.

### 7.2 Roadmap generation (`POST /api/enrollments`)
In one transaction: check no active/paused enrollment for the language (`ux_one_active` also protects); load the published release for `(lang, program)`; insert `enrollments`; insert exactly `durationDays` `enrollment_days` rows (`seq = day_no`, `kind = program`, `day_type` from the card mapped to the DB vocabulary, `planned_on = started_on + (seq - 1)`, state `planned`); `planned_end` = last row's `planned_on`; for p45 with placement (7.9) mark days whose primary units are all credited as `credited` (their `planned_on` = `started_on`, and the remaining rows are re-dated from `started_on`); insert `enrollment_gates` rows for every milestone (`gate_type` from the program, status `pending`); copy the recommendation JSON; write one `plan_adjustments` row (`RECOMMEND` or `PLACEMENT`). The initial assessment (if any) is attached with `initial_assessment_id`. The learner `learner_profiles` row is updated with goal, minutes, deadline.
Acceptance (AC-02): rows count equals 20, 30 or 45; `day_no` is 1..N with no gap or duplicate; milestone days are exactly those of V3.

### 7.3 Daily plan (`POST /api/enrollments/:id/days/:seq/start`)
Steps, in this order. Each rule that changes the plan writes one `plan_adjustments` row (`rule_key`, `reason_code`, `msg_key`, `msg_params`, before and after). The plan JSON stored on the day: `{ blocks:[{key, plannedMin, tier, items:[...], flags:{...}}], tier, tierBy, recap, carry, rules:[R1,...], dueItems:[itemKeys], minutesToday }`.
1. Base blocks from the program (4.3), minutes as defined.
2. Tier (R2, R3, R4): unit mastery `m` of the primary unit; `m` null or `m` in `[R3.masteryMin, R3.masteryMax]` = `core`; `m < R2.masteryBelow` = `support`; `m > R4.masteryAbove` and `high_streak >= R4.lessonsInRow` = `stretch`. Skills may lower the tier: if `speaking != null && speaking < 40` the roleplay tier is `support`.
3. R2: if `m < 60` the plan lists the unit as a weak topic, adds `reteachItems` lowest-strength items of that unit to the warm-up, and `topic_mastery.next_review_on` is set (6.4).
4. R1: if speaking is not null and `(listening - speaking >= gapPoints)` or `(vocabulary - speaking >= gapPoints)`: move `s = min(maxShiftMin, vocab.plannedMin - vocabMinMin)` minutes from `vocab` to `speaking` and drop that many items from the vocab list. Worked example (acceptance seed): p30, speaking 45, listening 75, vocabulary 80: gap 30 and 35, `s = min(5, 6-1) = 5`, vocab 1, speaking 15. Message key `learning.adj.r1`.
5. R4 (when stretch): halve the `grammar` drill count, skip optional drills, move `min(2, vocab slack)` minutes to `roleplay`; message `learning.adj.r4`.
6. R5: for each non-dismissed grammar pattern with at least `sameErrorCount` entries in `recent` within `withinHours`: insert a `drillMinutes` focused drill inside `grammar` (p20) or `speaking` (others), taking the minutes from `vocab` first then `listening`, down to each block's `minMin`; the roleplay prompt must require the pattern; the rule card carries up to 3 own samples. Message `learning.adj.r5`.
7. R6: for each non-dismissed sound pattern with at least `sameSoundCount` entries within `withinDays`: add a minimal-pair micro-drill of 4 items (from `PRONUN` pairs with that `soundTag`) at the end of `speaking`; no minute change. Message `learning.adj.r6`. Intelligibility is the goal; the card text never says "accent".
8. R7: if the last `lastBlocks` speaking blocks averaged `pausesPerMin >= pausesPerMinAtLeast` or `restarts >= restartsPerResponseAtLeast` per response: `speaking` flags `frames`, `shorterTargets`, `slowAi`. No pressure text. Message `learning.adj.r7`.
9. R8: if listening < `listeningBelow`: `listening` flag `slowFirst` with the transcript shown after the first listen; replays allowed. Message `learning.adj.r8`.
10. Recap (7.8) and checkpoint pull-forward (6.7) and gate revision plan (7.7) add warm-up items.
11. Learner tier choice (`tier` in the request or `POST .../tier`): wins over the planner for that day (D-19); one `LEARNER` adjustment row.
12. R9 (last): if `minutesToday` is lower than the plan total, trim: sort blocks by `priority`; first pass gives each block its `minMin` while minutes remain, in priority order; a block that gets no minutes and is `vocab`, `listening` or `grammar` is `deferred` (at most `maxDeferredPerDay`; it carries to the next day's same block as extra items); `speaking`, `roleplay`, `warmup`, `wrapup` are never deferred, so the smallest possible day is the sum of their `minMin`; second pass spreads the rest in priority order up to planned minutes. `minutesToday` above the plan total is ignored (extension is only the optional `ext` block on p45). Message `learning.adj.r9`.
13. Save the plan, create `day_blocks` rows (state `planned`, deferred ones `deferred`), set the day `in_progress`.
Idempotent: a second `start` returns the same plan; `replan: true` is accepted only while no block has started.
Adaptation never skips a day's objective without the learner's confirmation (C-04): deferral moves a block, it does not delete the objective.

### 7.4 Why this lesson
`GET .../days/:seq/why` returns the `plan_adjustments` of that day as `[{ ruleKey, msgKey, msgParams, at }]` plus the recommendation reason for the program. The app renders each `msgKey` from its phrase book. Every R-rule message key has an English and a Hindi text in `src/locales/learning.ts` (M7); a UI test checks no key is missing.

### 7.5 Completing a day
`POST .../complete` is allowed when every block in `requiredBlocks` is `done` (others `done`, `deferred` or `skipped`). It: (1) aggregates the day's observations, (2) updates skills (6.5), topic mastery (6.4), error patterns (6.8), (3) marks the day `done`, increments `learning_days_done` (not for `welcome_back`, `mini_assessment`), (4) adds the taught items to `revision_items` (6.7), (5) writes `learner_signals`, (6) returns `{ day, skills, deltas, masteries, nextSeq, milestoneDue }`. One program day per IST day (`maxDaysPerIstDay`): a second completion the same day answers `409 ONE_DAY_ONLY`; the learner may still do optional revision.

### 7.6 Tutor turn (`POST .../tutor/turn`)
Server builds the prompt from `prompts.tutorTurn(...)` (new file, G5) with: target and explain language, estimated level, tier, block, unit title and target items, roleplay (persona, situation, tier settings, opening line), the learner's goal (roleplay examples by goal, B3-03), error patterns to force (R5), flags (frames, slow), and fixed safety rules: stay on the lesson topic, ask no personal data (no phone, address, bank), refuse unsafe requests, at most one correction per turn for A1 and A2 learners, recast first, explain in the explain language only on request or in correction cards, never reveal the answer to a graded exercise, say "please say it again" when speech was unclear instead of guessing. Output JSON: `{ reply, correction: {wrong,right,tip}|null, suggestions: [..3], errors: [{key,wrong,right}], blockDone: bool }`. The reply is checked with `unsafeAnswer` (`server/moderate.js`). The history sent is capped by `capHistory`. Counts 1 `lesson` use. AI failure: `200 { degraded: true, fallback: { kind: "authored_prompt", promptId, text, frames } }`, usage refunded (`refundUse`), nothing stored as tutor speech. `tutorMaxTurns` per block: speaking 14, roleplay 16 (rules `planner.tutorMaxTurns`); beyond it `409 BLOCK_FULL`.

### 7.7 Milestones, gates, R10
Milestone start (`POST /api/enrollments/:id/milestones/:key/start`): allowed when the milestone day row is `in_progress` or `done` for its blocks, or (stage/final/checkpoint missed) on any later day. It creates an `assessments` row (`kind` checkpoint / listening / stage / final / retest), copies `targets`, picks items by composition (`rules.assessment.checkpointSize[kind]`), preferring items tagged to the units the milestone covers (milestone covers: for cp1 all `primary` units on days before it since the previous milestone), and items from `variantGroup`s not used in an earlier attempt of the same milestone (never repeat an item within a retest). Components from the day card (`components`) such as "spoken task" map to `speak_open` or `read_aloud` items. Submit uses the same scoring functions (6.3). A resumed attempt (status `in_progress`) returns the same items.
Pass: every skill listed in the target is `>= value` (and `overall >= value` when listed). A required skill that is `null` because the rubric failed gives status `partial` and `retryable: true`; it is neither pass nor fail.
- Pass: gate `passed`; profile EWMA (assessmentAlpha); event.
- Below target, soft gate (p20, p30): gate `below`; R10: `revision_plan = { units: <up to R10.weakUnits lowest mastery among covered units>, patterns: <non-dismissed triggered patterns> }`; `retest_due_by = now + retestWithinHours`; the next two days' plans put those units' lowest-strength items first in the warm-up and use `support` for them; a `retest` assessment becomes available `retestCooldownHours` after the fail (never a full repeat: `retestSize` short, other variants); the learner continues with the program. If the retest also fails, the gate becomes `accepted` (soft: extra revision only), and `attempts` stops mattering.
- Below target, hard gate (p45): gate `below`; the next day rows after the stage day answer `409 STAGE_LOCKED { gate }`; the engine inserts a `repair` row (`kind = repair`, no day card; blocks `warmup` on the weak units and `speaking` on weak patterns, 20-30 minutes) after the stage day (rows renumbered in one transaction, `planned_end` + 1 day each time); once a repair row is `done` a `retest` is allowed (cooldown 12 h); pass unlocks. After `maxAttemptsBeforeHelp` (3) failed attempts the response carries `helpOffer: "revision_week"` and the app tells the learner kindly to take a few days of revision; the lock stays (hard gating is the blueprint rule; D-10). A stage test can be taken on any later day after it was missed (it is never skipped).
- Final: always gives a report. `finalResult` is `target_reached` or `not_yet` (never "failed"); enrollment becomes `completed`. Final unlock (`finalUnlock`): the final row opens when `learning_days_done >= ceil(minDoneShare * (durationDays - 1))` and every earlier gate is `passed`/`accepted` (p45) or has at least one attempt (p20, p30), else `409 FINAL_NOT_READY { missing }` (final assessments are linked to learning progress, never only to the date, B3-09).
- Initial assessment: no pass or fail is ever shown (`passed` stays NULL, B3-02).

### 7.8 Missed days and catch-up
`behind` = number of rows with `state = planned`, `kind = program` and `planned_on < today (IST)`, evaluated on every `GET /api/enrollments/:id` and on `GET .../catchup`. Rows in `done` / `credited` / `absorbed` / `merged` never count. Pausing stops the clock (7.10).
- `behind = 0`: nothing.
- `behind = 1`: automatic. The behind row becomes `missed`; today's lesson is the next planned row; its plan gets `recap = { unitRefs of the missed row, itemIds: first 5 of its newItemIds }` and the warm-up grows by `oneDayRecapMin` (5), or `oneDayRecapMinWhenWeak` (10) when at least `weakItemsForLongRecap` items are weak. End date does not change. The learner may open the missed lesson later as optional practice (`GET days/:seq` still works, no marks).
- `behind = 2..3`: a `welcome_back` row (`kind = welcome_back`, seq inserted before today's row) is created: `welcomeBackMin` (10) minutes of recap of the last 2 or 3 completed days' units plus the `welcomeBackWeakItems` (10) weakest items. The learner must choose Option A or B (`409 CATCHUP_REQUIRED` on program days until chosen).
- `behind = 4..7`: as above plus a `mini_assessment` row (5 minutes, `rules.assessment.mini`) after the welcome-back; its result lowers `mastery` of any unit with item accuracy under 50% (the same unit formula, `items` only) and puts those units into the warm-ups.
- `behind >= 8` (`pauseAfterDays`): welcome-back + mini-assessment, then the learner chooses: pause, resume where stopped (this is Option A with the whole delay), or move to a longer path (7.9). Completed days and scores are never removed.
Options (the app shows `GET .../catchup` previews before `POST`):
- **Option A, extend** (all paths): the behind rows keep `state = planned`, every remaining planned row is re-dated to start the day after the welcome-back, `extension_days += behind`, `planned_end` moves by `behind`.
- **Option B, compress** (D-14, differs by path as the blueprint table says):
  - p20 `lighter`: up to `compressMax` (3) pairs of consecutive upcoming `LESSON` rows (never a checkpoint, final or the row before a checkpoint) are merged: the first row becomes `merged` (with `merged_with_seq`), the second row carries both days' objectives in one session of at most `dailyMinutes.max` (60): each day contributes its `speaking`, `roleplay` and 4 key vocabulary items (the "lighter version", about `lighterMinutes` 25 min each), `listening` and `grammar` of both days are deferred into revision warm-ups. Each merge removes one calendar day, so `planned_end` stays. Both days count as learning days when done. If fewer pairs exist than `behind`, the rest follow Option A and the preview says so.
  - p30 `absorb`: up to `absorbCapacity` (3, counting `absorbed_days`) behind `LESSON` rows become `absorbed`; their unit item ids go into the `carry` list of the next weekly review day or day 28 (whichever comes first) as `adaptive` weak items. End date unchanged. Checkpoint rows are never absorbed.
  - p45: Option B is not offered (`options` has only A). Stage tests are never skipped and can be taken on any later day.
- The preview returns `{ missed, level, options:[{ id, endDate, changes:[{seq,from,to}], note }], previewHash }`; `POST` must repeat `previewHash` (hash of the current state of the rows involved); a stale hash gives `409 STALE_PREVIEW`.
- Final assessments are never moved before their gate rules are met (7.7).

### 7.9 Recommendation, placement, path switching
Recommendation (`POST /api/programs/recommend`, rules in `rules.recommend`), first match wins; the response has `programCode`, `ruleId`, `reasonKey`, `alternatives` (the other two, with their own reason keys) and `explain` (short text keys). The learner can always pick another.
1. `P1` placement: assessment scored with `overall >= 60`, `vocabulary >= 60`, `grammar >= 55`: `p45` (with placement, 7.9 below).
2. `P2`: `overall < 25` and `minutesPerDay < 30`: `p45` ("more review time").
3. `P3`: `minutesPerDay >= 45` and a deadline within 21 days: `p20`.
4. `P4`: `goal = work`, or a deadline of 42 days or more: `p45`.
5. `P5`: `30 <= minutesPerDay <= 44` and (no deadline or deadline 22 to 41 days): `p30`.
6. `P6`: `minutesPerDay >= 45` and deadline 22 to 41 days, or no deadline: `p30` (gap fill, D-09).
7. `P7`: `minutesPerDay < 30` (any level): `p45`.
8. default: `p30`.
Initial assessment skipped (no `ai_level`): rules P1, P2 are not evaluated; the default and the time rules apply; the answer says so ("no starting point yet").
Placement (p45 only): a unit is credited when the initial assessment has at least `minItemsPerUnit` (3) items tagged to it and at least `creditAccuracy` (0.80) of them (weighted) were correct, and the unit is `placement: true` in 5.1. Credited units get `topic_mastery.mastery = creditedMastery` (75), `credited = 1`. A p45 day is `credited` when its `unitRefs` of role primary are all credited and the day is a `LESSON` (reviews, stage days, final and days with no primary unit are never credited). The learner reviews the credited list on the roadmap screen and can tap "teach me this day anyway" (`POST /api/enrollments/:id/days/:seq/uncredit`).
Path switching (any of p20, p30, p45 to another, D-11): `POST .../switch/preview { toProgram }` computes credited units = units with `topic_mastery.mastery >= credit.byProgram[toProgram]` (60, 65, 70) for this language, builds the new roadmap preview (same generation as 7.2, credited days marked), and returns `{ credited:[unit], days:[...], startSeq, newEndDate, losing: [] , previewHash }` ("nothing completed is lost": history stays in the old enrollment). `confirm` repeats `previewHash`; in one transaction the old enrollment becomes `switched` (`switched_to`), the new one is created with `placement.creditedUnits`, a `path_switches` row is written, the learner profile is untouched (skills and mastery are learner-level). Switching to the same program, or while a milestone assessment is `in_progress`, answers `409 NOT_NOW`. Going to a shorter path warns that hard gating is replaced by soft gating (preview `notes`).

### 7.10 Pause and resume
`POST /api/enrollments/:id/pause` sets `paused` and `paused_at` (allowed any time; an `in_progress` day stays). `POST .../resume` re-dates every remaining planned row from today (the first row = today), `extension_days += days paused` (counted in IST days), `planned_end` moves, status `active`; if more than `pauseAfterDays` have passed the welcome-back and mini-assessment rows (7.8) are inserted first. While paused no day can be started (`409 PAUSED`).

### 7.11 AI and data failure behaviour (G6)

| Situation | Result |
|---|---|
| Tutor turn, provider down or breaker open | `200 degraded` + authored prompt (7.6); usage refunded; day continues; speaking score from that turn is not recorded |
| Rubric call fails or returns bad JSON | block `score_state = partial`; speaking and communication not updated; grammar/vocabulary use only deterministic parts; `retryRubric: true` in the answer; `POST /api/assessments/:id/submit` can be called again (assessments) |
| STT fails in the app | the app shows retry; nothing is submitted; no usage charged beyond `/api/stt`'s own refund |
| Report summary fails | report is `ready` with `summary.state = "unavailable"`; deterministic content is complete |
| MySQL down mid-request | `503 DB_DOWN`; nothing half-written (every state change is one transaction, G12) |
| Content release missing for the language | `GET /api/programs` omits it; `POST /api/enrollments` answers `422 CONTENT_NOT_READY` |
| Budget stop (`AI_DAILY_BUDGET_INR`) | `429 BUDGET` before any work (the existing `daily()` check); library content (vocab, listening, grammar drills) still works because those routes do not use `daily('lesson')` |

---

## 8. HTTP routes

Common rules. Base path `/api`. JSON in and out. `auth` = `requireAuth(true)` (Bearer token; 401 `{"error":"AUTH"}`), then `adultsOnly` (403 `{"error":"ADULTS_ONLY"}`), then the feature gate (404 when the feature is off, G3). Errors are `{ "error": "CODE", "message"?: "short English", ...extra }`; the phone maps `error` codes to its own text. Rate limits use `limit(name, max, windowMs)` from `server/auth.js`, per mobile. Body size limit 64 KB (vision: 1.5 MB, own parser). All route files use `text()/obj()/list()` from `server/safe.js` to read input; unknown fields are ignored. All ids in URLs are integers. Standard errors for every route: 400 `BAD_INPUT`, 401 `AUTH`, 403 `ADULTS_ONLY`, 404 `NOT_FOUND`, 409 `CONFLICT`, 429 `RATE`, 503 `DB_DOWN`.

### 8.1 Features and programs (switch `PROGRAMS_ON`)

| Method + path | Auth | Request | Response | Errors | Limit |
|---|---|---|---|---|---|
| `GET /api/features` | none (no mobile data) | - | `{ programs:{on,reason}, learner:{on,reason}, vision:{on,provider:"pending"\|"ready",reason}, exchange:{on,reason} }`; `reason` in `OFF_BY_SWITCH`, `MYSQL_NOT_CONFIGURED`, `AGE_GATE_REQUIRED`, `MIGRATIONS_PENDING`, `OK` | - | 60/min per IP |
| `GET /api/programs?lang=en` | auth | - | `{ lang, programs:[{ code, label, badge, durationDays, dailyMinutes, goalText, phases, milestoneDays, gating, releaseId }] }` (only published releases; label/text resolved to the learner's explain language) | - | 60/min |
| `POST /api/programs/recommend` | auth | `{ lang, goal, learnerType?, minutesPerDay (10-120), deadlineOn?: "YYYY-MM-DD", assessmentId? }` | `{ programCode, ruleId, reasonKey, alternatives:[{programCode,reasonKey}], noStartingPoint: bool, placementPreview?: {creditedUnits:[]} }` | 422 `NO_PROGRAM` | 30/min |
| `GET /api/learner/profile` | auth | - | `{ profile:{ explainLang,targetLang,goal,learnerType,minutesPerDay,deadlineOn,selfLevel,aiLevel,aiLevelAt,skills,prefs }, activeEnrollmentId, history:[{at,source,overall}] }` (creates the row on first call) | - | 60/min |
| `PUT /api/learner/profile` | auth | any of `explainLang,targetLang,goal,learnerType,minutesPerDay,deadlineOn,selfLevel,prefs{cameraOk,micOk,retentionDays(7-90),tutorSpeed,hints}`, `version` | profile | 409 `CONFLICT` | 20/min |
| `POST /api/assessments` | auth | `{ lang, kind:"initial"\|"mini"\|"checkpoint"\|"listening"\|"stage"\|"final"\|"retest", enrollmentId?, milestoneKey? }` (initial needs no enrollment; others require it, use 8.2 milestone routes instead) | `{ assessmentId, kind, items:[<served item without answers>], limits:{maxMinutes}, resumed:bool }`. Served item = `{ code, kind, skill, prompt, options?, script? (text only for TTS), speed, target? }`. Answers never leave the server. | 409 `ASSESSMENT_OPEN` (returns existing id), 422 `CONTENT_NOT_READY` | 10/hour |
| `POST /api/assessments/:id/answer` | auth | `{ code, choice?: int, order?: int[], pron?: {score,measured}, speech?: {words,speechMs,pauses,durationMs,text}, ms }` text is used only inside this request for the rubric and is not stored | `{ ok, graded?: bool }` (no correctness is returned for an initial/mini assessment; practice exercises in 8.3 return `correct`) | 409 `NOT_OPEN`, 404 `NO_ITEM` | 120/hour |
| `POST /api/assessments/:id/submit` | auth | `{ clientRequestId }` | `{ assessmentId, status:"scored"\|"partial", scores:{...}, band, overall, passed?: bool\|null, targets?, retryable?: bool, next: {kind:"recommend"\|"gate"\|"report", ...} }`. Idempotent. Calls the rubric once (task `assess`, counted as 1 `lesson` use; for the initial assessment counted as `other`). | 409 `NOT_OPEN`, 502 never (AI failure = `partial`, G6) | 10/hour |
| `POST /api/assessments/:id/skip` | auth | - | `{ status:"skipped" }` (initial only) | 409 | 10/hour |

### 8.2 Enrollment, roadmap, daily lesson (switch `PROGRAMS_ON`)

| Method + path | Request | Response | Errors |
|---|---|---|---|
| `POST /api/enrollments` | `{ lang, programCode, goal, minutesPerDay, deadlineOn?, initialAssessmentId?, startOn?: "today"\|"tomorrow", recommendation:{ruleId,recommended} }` | `{ enrollmentId, programCode, startedOn, plannedEnd, daysTotal, placement?:{creditedUnits,creditedSeqs}, firstSeq }` (7.2) | 409 `ACTIVE_EXISTS` (with existing id), 422 `CONTENT_NOT_READY`, 422 `GOAL_BAD` |
| `GET /api/enrollments/current?lang=en` | - | `{ enrollment:{ id, programCode, status, startedOn, plannedEnd, extensionDays, learningDaysDone, daysTotal, behind, todaySeq, version }, catchupRequired: bool }` or `{ enrollment:null }` | - |
| `GET /api/enrollments/:id/roadmap` | - | `{ enrollment, phases:[{key,label,days:[seq...]}], days:[{ seq, dayNo, kind, type, title, unit, unitTitle, state, plannedOn, tier, milestoneKey, credited, optional:{vision,humanPartner} }], gates:[{key,dayNo,type,status,attempts,best,retestDueBy}], skills, reportReady }` | 404 |
| `GET /api/enrollments/:id/days/:seq` | - | the day card resolved for the learner (nine elements in explain language, unit item list with meanings, block list if started), `plan` (if started), `why` keys, `state`, `locked: null\|{reason:"STAGE_LOCKED"\|"CATCHUP_REQUIRED"\|"PAUSED"\|"FINAL_NOT_READY"}` | 404 |
| `POST /api/enrollments/:id/days/:seq/start` | `{ minutesToday (5-120), tier?: "support"\|"core"\|"stretch", replay?: false }` | `{ plan, blocks:[{key,plannedMin,tier,state,flags}], adjustments:[{ruleKey,msgKey,msgParams}], dueRevision:[{itemKey,type,text,meaning}], tier }` (7.3) | 409 `ONE_DAY_ONLY` (another day already completed today), 409 `LOCKED`, 409 `PAUSED`, 409 `CATCHUP_REQUIRED`, 409 `NOT_TODAYS_DAY` (a future planned day cannot be started early) |
| `GET /api/enrollments/:id/days/:seq/why` | - | `{ program:{reasonKey}, adjustments:[...] }` (7.4) | 404 |
| `POST /api/enrollments/:id/days/:seq/tier` | `{ tier }` | updated plan (7.3 step 11) | 409 `BLOCK_STARTED` |
| `POST /api/enrollments/:id/days/:seq/blocks/:key/start` | `{ clientRequestId }` | `{ block, content:{ items?, scripts?, questions? (without answers), prompts?, roleplay?, exercises? (without answers) } }` | 409 `BLOCK_STARTED_ALREADY` returns the same content |
| `POST /api/enrollments/:id/days/:seq/blocks/:key/answer` | `{ exerciseId, choice?, order?, pron?, replays?, transcriptOpened?, ms, clientRequestId }` | `{ correct: bool\|null, explain?, answerShown?: bool, v }` (practice exercises DO return correctness; milestone assessments do not) | 404 `NO_EXERCISE`, 409 `BLOCK_NOT_OPEN` |
| `POST /api/enrollments/:id/days/:seq/blocks/:key/tutor/turn` | `{ clientRequestId, turn:{ text, speech?:{words,speechMs,pauses,durationMs}, ms }, history:[{role,text}] (last 8 only, sent by the phone) }` | `{ reply, correction, suggestions, blockDone, degraded?: false }` or the degraded shape in 7.6 | 409 `BLOCK_FULL`, 429 `LIMIT`/`BUDGET` (existing usage messages), 400 `TOO_LONG` (text over 600 chars) |
| `POST /api/enrollments/:id/days/:seq/blocks/:key/complete` | `{ clientRequestId, metrics?:{ speechTurns:[{words,speechMs,pauses,durationMs,restarts?}], listening:[{questionId,replays,transcriptOpened}], review:[{itemKey,grade,card}] , actualSec }, rubricTexts?:[ {promptId, text} ] }` (up to 6 learner sentences for the single rubric call; discarded after the call) | `{ block:{state,scoreState,metrics}, observations:{...}, retryRubric?: bool, dayCompletable: bool }` | 409 `BLOCK_NOT_OPEN`, 400 `BAD_CARD` (7.x revision cards) |
| `POST /api/enrollments/:id/days/:seq/complete` | `{ clientRequestId, actualSec }` | `{ day, skills, deltas, masteries:[{unit,mastery,change}], nextSeq, milestoneDue:null\|{key}, homework, tomorrow:{title,objective}, adjustmentsPreview:[{msgKey,msgParams}] }` (7.5) | 409 `BLOCKS_PENDING`, 409 `ONE_DAY_ONLY` |
| `POST /api/enrollments/:id/days/:seq/uncredit` | - | `{ ok, seq, state:"planned" }` (credited day becomes a normal planned day; end date moves by its length) | 409 |
| `GET /api/enrollments/:id/revision/due` | `?limit=20` | `{ items:[{ itemKey, type, unit, text, meaning, strength, dueMs }] , count }` | - |
| `POST /api/enrollments/:id/revision/review` | `{ itemKey, grade (1-4), card:{s,d,reps,lapses,last,due,state}, clientRequestId }` | `{ itemKey, dueMs, strength, ladderStep }` (6.7) | 400 `BAD_CARD` |

Milestones, catch-up, switching, pause:

| Method + path | Request | Response |
|---|---|---|
| `POST /api/enrollments/:id/milestones/:key/start` | `{}` | as `POST /api/assessments` (kind from the milestone) + `{ gate }`; 409 `NOT_YET` (milestone day's blocks not done), 409 `STAGE_LOCKED`, 409 `FINAL_NOT_READY {missing}` |
| `POST /api/enrollments/:id/milestones/:key/submit` | `{ assessmentId, clientRequestId }` | same as `POST /api/assessments/:id/submit` + `{ gate:{status,attempts}, revisionPlan?, retestDueBy?, helpOffer?, unlocked?: bool }` |
| `GET /api/enrollments/:id/catchup` | - | `{ behind, level:0-4, welcomeBack:{rowSeq}\|null, miniAssessmentRequired: bool, options:[{ id:"A"\|"B"\|"PAUSE"\|"SWITCH", endDate, changes:[{seq,from,to}], note }], previewHash }` |
| `POST /api/enrollments/:id/catchup` | `{ option:"A"\|"B"\|"PAUSE"\|"SWITCH", previewHash }` | `{ ok, plannedEnd, changes }`; 409 `STALE_PREVIEW`, 409 `OPTION_NOT_OFFERED` |
| `POST /api/enrollments/:id/pause` / `resume` | `{}` | `{ status, plannedEnd }` |
| `POST /api/enrollments/:id/switch/preview` | `{ toProgram }` | `{ credited:[{unit,mastery}], days:[...], startSeq, newEndDate, notes:[msgKey], previewHash }` (7.9) |
| `POST /api/enrollments/:id/switch/confirm` | `{ toProgram, previewHash }` | `{ newEnrollmentId, switchId }`; 409 `STALE_PREVIEW`, 409 `NOT_NOW` |
| `GET /api/enrollments/:id/report` | - | the final or latest report (8.5); `202 { status:"pending" }` while building |
| `POST /api/enrollments/:id/report/refresh` | - | rebuild the AI summary only (1 `lesson` use) |
| `POST /api/enrollments/:id/stop` | `{ reason? }` | `{ status:"stopped" }` (keeps all data) |

Rate limits: reads 60/min; `start`, `complete`, `milestones/*`, `switch/*`, `catchup` POST, `pause`, `resume` 20/min; `tutor/turn` 40/min (also bounded by `lesson` usage); `answer` and `review` 240/min.

### 8.3 Intelligence routes (switch `LEARNER_ON`)

| Method + path | Response |
|---|---|
| `GET /api/learner/summary` | `{ profile, skills, band, topMastery:[{unit,mastery}], weakest:[{unit,mastery}], patterns:[{key,total,lastSeenAt,samples}], revisionDue, recommendations:[{id,kind,reasonCode,params}], modules:{program:bool,vision:bool,exchange:bool} }` |
| `POST /api/learner/patterns/:key/dismiss` | `{ ok }` (learner says "this is wrong about me") |
| `POST /api/learner/recommendations/:id/act` | body `{ action:"accept"\|"dismiss" }` -> `{ ok, route?: "/camera"\|"/journey/today"\|... }` |
| `POST /api/learner/signals` | server-side only (called inside the server by the modules); not a public route |

### 8.4 Admin (header `X-Admin-Key` via the existing `adminGate`; mounted in `admin.js` through the M11 admin loader; not CORS-callable)

| Method + path | Purpose |
|---|---|
| `GET /api/admin/learning/overview` | counts: enrollments by path/status, active today, completion share, release state per language/path, switches on/off |
| `GET /api/admin/learning/content` | lists `programs`, `topic_units`, `program_days`, `assessment_items`, `adaptation_rule_sets` with version, status, checksum, source file; releases |
| `GET /api/admin/learning/content/:kind/:code?version=&lang=` | the stored JSON (preview) |
| `POST /api/admin/learning/content/validate` | `{ lang, program? }` -> validator run on the DB rows -> `{ ok, failures:[{rule,file,path,msg}] }`; stored in `content_releases.validator_report` |
| `POST /api/admin/learning/releases/:id/status` | `{ to:"reviewed"\|"published"\|"retired", note }`; `published` needs `validator_report.ok`; only one `published` release per (lang, program): the older one becomes `retired` (existing enrollments keep their release) |
| `GET/PUT /api/admin/learning/rules` | read merged rules; `PUT { key, value }` (only `ADMIN_EDITABLE`) writes `rule_overrides` + audit; `DELETE /rules/:key` resets |
| `GET /api/admin/learning/analytics?from=&to=&program=&lang=&goal=` | section 8.10 |
| `GET /api/admin/learning/audit` | latest 200 audit rows |
| `GET /api/admin/exchange/cases?status=` | case list (uids and masked data) |
| `GET /api/admin/exchange/cases/:id` | case + events + reported user's history counts (strikes, suspension) |
| `POST /api/admin/exchange/cases/:id/action` | `{ action:"note"\|"warning"\|"suspend_24h"\|"suspend_7d"\|"ban"\|"dismiss"\|"uphold_appeal"\|"reject_appeal", note }`; uses `modApply` for suspend/ban so the existing moderation state stays the single source |
| `GET /api/admin/exchange/overview` | profiles enabled, invitations by status, sessions per day, avg minutes, rating, reports per 100 sessions |

### 8.5 Final report shape (`learning_reports.payload`, also returned by `GET .../report`)

```jsonc
{ "version": 1, "enrollment": { "program": "p30", "startedOn": "...", "completedOn": "...", "daysDone": 30, "extensionDays": 2, "minutesTotal": 960 },
  "result": "target_reached" | "not_yet",             // never "pass"/"fail"; text says "estimated"
  "initial": { "skills": {...}, "overall": 38, "band": "A2" } | null,
  "final":   { "skills": {...}, "overall": 61, "band": "B1" },
  "change":  { "speaking": 21, "listening": 15, ... },       // final - initial; null when initial is null
  "checkpoints": [ { "key": "cp1", "day": 6, "attempts": 1, "best": {...}, "status": "passed" } ],
  "topics": { "strong": [ {"unit","mastery"} ], "weak": [ {"unit","mastery"} ] },
  "patterns": [ { "key": "gram.third_person_s", "total": 9, "trend": "down" } ],
  "streak": { "daysDone": 28, "longest": 11 },
  "nextSteps": [ { "kind": "revise_unit"|"start_path"|"try_exchange"|"try_vision", "unit"?: "...", "program"?: "p45", "reasonKey": "..." } ],
  "summary": { "state": "ai"|"unavailable", "text": "<=600 chars, built only from the numbers above" },
  "disclaimer": "learning.report.estimate_note" }        // phrase key: "Levels are estimates. This is not an exam result or a certificate."
```
The report is built only from stored rows (`source` column lists their ids, AC-08). `change` and `result` never invent a number. `nextSteps`: weak units first, then a longer path suggestion by the recommendation rules, then exchange/vision if on.

### 8.6 Human Language Exchange (switch `EXCHANGE_ON`; also needs `COMMUNITY` working as today)

| Method + path | Request | Response | Errors |
|---|---|---|---|
| `GET /api/exchange/profile` | - | `{ profile:{enabled,nativeLang,targetLang,selfLevel,aiLevel,goal,callPref,sessionMin,topics,hintsPref,pausedUntil}, availability:[{dow,startMin,endMin}], eligible:{ok,why?} }` (`why`: `NO_COMMUNITY_PROFILE`, `NOT_ADULT`, `SUSPENDED`) | - |
| `PUT /api/exchange/profile` | any of `enabled,nativeLang,targetLang,selfLevel,goal,callPref,sessionMin(15\|25),topics(<=5),hintsPref,pausedUntil`, `availability:[{dow,startMin,endMin}] (<=21 slots)` | profile | 422 `NO_COMMUNITY_PROFILE` (the learner needs a community profile with a nickname first, existing screen), 422 `LANG_SAME` (native = target) |
| `GET /api/exchange/matches?limit=10` | - | `{ matches:[{ uid, nickname, avatar, nativeLang, targetLang, level, topicsShared:[], overlap:{ now: bool, slots:[{dow,startMin,endMin}] }, reasons:[code], onlineNow: bool }], cursor }` | 409 `PROFILE_OFF` |
| `POST /api/exchange/invitations` | `{ toUid, topicCode?, mode:"now"\|"24h" }` | `{ invitation:{id,status:"pending",expiresAt} }` | 409 `OPEN_EXISTS`, 409 `BLOCKED` (never says who blocked whom: generic `NOT_AVAILABLE`), 422 `NOT_RECIPROCAL` (language pair no longer fits), 429 `RATE` (max 10 invitations/day, 3 to one person/week) |
| `GET /api/exchange/invitations?box=in\|out` | - | `{ invitations:[{ id, otherUid, nickname, status, topicCode, reasons, expiresAt, role:"inviter"\|"invitee" }] }` | - |
| `POST /api/exchange/invitations/:id/accept` | - | `{ invitation:{status:"ready", expiresAt}, join:{ wsFrame:"xjoin", invitationId } }` (both accepted) | 409 `EXPIRED`, 409 `NOT_PENDING` |
| `POST /api/exchange/invitations/:id/decline` / `cancel` | - | `{ ok }` | - |
| `GET /api/exchange/topic-cards?topic=&level=` | - | `{ topic, openers:[], questions:[], vocab:[{text,meaning}], roleSwap:[segments] }` from static `exchange/topic-cards.json` | - |
| `POST /api/exchange/hints` | `{ callId, level, topicCode, lastSegment }` | `{ hints:[{ text, kind:"phrase"\|"question"\|"vocab" }], source:"library"\|"ai" }`; library first; AI only if `CALL_CAPTIONS_ON` and consent; counts 1 `lesson`; returned only to the requester unless a `sharehint` frame is sent by both sides | 409 `NOT_IN_CALL`, 403 `NO_CONSENT` |
| `POST /api/calls/captions` | from `human-practice-call.md` (unchanged shape) with the added rule: captions on only after BOTH sides consented in this call | as that PRD | as that PRD |
| `GET /api/exchange/sessions/:callId/report` | - | `{ callId, topic, seconds, talkShare:{you,partner}, turns, wordsSaved, corrections:[{wrong,right}] (own only), captionsOn, nextLesson:{route}, rating }` (extends `GET /api/calls/:callId/report`) | 404 |
| `POST /api/exchange/sessions/:callId/rating` | `{ rating:1-5, wantAgain: bool }` | `{ ok }` | - |
| `POST /api/exchange/appeals` | `{ caseId?, reportedByMe?: false, text (<=300) }` (only a person who was suspended through a case can appeal; the case is found by their uid) | `{ ok, caseId }` | 404 `NO_CASE`, 409 `ALREADY_APPEALED` |
| existing | `POST /api/blocks`, `/api/reports`, `/api/calls/feedback`, `/api/rtc/config`, WS `/api/ws`: unchanged; reports from an exchange call also open an `exchange_cases` row (hook `onReport`) | | |

New WS frames (added to `community.js`; the existing frames do not change). Client to server: `{t:'xjoin', invitationId}`; `{t:'xstate', callId, event:'segment'|'consent_captions'|'consent_hints'|'talk', data}`; `{t:'sharehint', callId, hint}`. Server to client: `xjoin_state {invitationId, waiting|both_joined|expired}`, `start` (existing frame, plus `exchange:{invitationId, topicCode, plan}`), `xstate_ok`, `hint {text}` (only after both consented). A call starts only when both users have accepted AND both have sent `xjoin` within the 10 minute window; one side joining alone sees "waiting"; leaving cancels without penalty. Video is off by default on both phones, a user turns on only their own camera. Live captions follow the consent rules of `human-practice-call.md` and `captions_state.why` (never `t:'error'`).

Exchange 25 minute plan (`exchange_sessions.plan`, `exchange/plan.js`, config in `exchange/topic-cards.json`): 3 min warm-up (topic card opener); 10 min in A's target language (partner speaks their native language, A practises); 10 min swapped; 2 min wrap-up (each says one thing they learned). The 15 minute plan: 2 / 5 / 5 / 3 min. The server sends the plan; the phones show a gentle countdown and "time to switch" prompt; nothing is forced.

Matching rules (`exchange/matching.js`, deterministic, tested): candidates are profiles with `enabled`, not paused, not blocked either way (`/api/blocks` data, both directions, never revealed), adult band, not suspended, not the same person, who are reciprocal (`A.native = B.target` and `B.native = A.target`). Score (0 to 100, shown only as ordered list and reasons): language-level closeness (levels within one band: 40, within two: 20, else 0), shared topics (up to 25: 5 each), goal match 10, call preference compatible 10, availability overlap now 15 or weekly overlap 8, `onlineNow` bonus 0 (shown, not scored). A candidate list is capped at 10 and never shows mobile numbers.

### 8.7 Smart Vision (switch `VISION_ON`; provider state PENDING)

| Method + path | Request | Response | Errors |
|---|---|---|---|
| `GET /api/vision/status` | - (auth) | `{ on: true, provider:"pending", state:"PENDING", reason:"NO_PROVIDER"\|"NO_ADAPTER", message:"learning.vision.pending", limits:{ maxBytes:1048576, types:["image/jpeg"], maxEdge:1280 }, consentRequired: true }`. When a provider adapter exists later: `state:"READY"`. | 404 when `VISION_ON` is off (the phone then hides the tile) |
| `POST /api/vision/scan` | `Content-Type: image/jpeg`, raw body (or JSON `{image: base64}` is NOT accepted), header `X-Vision-Lang: en`, `X-Vision-Explain: hi` | While PENDING: `503 { error:"VISION_PENDING", message, provider:"pending" }` with NO usage charged and the body discarded; when READY: `{ objects:[{ name, meanings:{hi:"..."}, box:[ymin,xmin,ymax,xmax], confidence }], scene?: string }` (contract for the future adapter; boxes 0-1000 as in `camera-learning.md`) | 400 `BAD_IMAGE` (empty / not JPEG magic bytes `FF D8 FF`), 413 `TOO_LARGE` (> 1 MB), 415 `BAD_TYPE`, 429 `LIMIT` (`DAILY_VISION`), 503 `VISION_PENDING`, 502 `VISION_FAIL` (adapter errored: refund) |
| `GET /api/vision/lessons`, `POST /api/vision/wrong` | - | `404 NOT_FOUND` until a provider exists and migration 007 is added (reserved) | |

Order of checks in `/api/vision/scan` (tested): auth, adult, `VISION_ON`, size and type and magic bytes (reading the body with a hard cap and dropping the rest), then provider state (503 PENDING), then usage (`daily('vision')`), then adapter. The body is read into memory only, never written to disk, never logged (the access log writes route and status only); an error handler must not print the body. The phone checks `GET /api/vision/status` before showing the capture button; in PENDING it shows the explanation and does not capture or upload. Consent is phone-local (as `camera-learning.md`): first open shows the card "photo is sent for analysis, not saved", accept stored in the phone only. No object is ever shown that the provider did not return (no fake detection).
Provider adapter interface (for the future, nothing built now): `server/learning/vision/adapters/<name>.js` exports `{ name, analyze(buffer, {lang, explain}) -> Promise<{ ok, objects[], scene?, detail? }> }`; `VISION_PROVIDER=<name>` selects it; the loader returns PENDING when the env is unset or the file is missing. Test hook: `BOLO_TEST_VISION=stub` (non-production) loads `vision/stub-adapter.js`, which returns fixed objects for a fixed test image so the whole pipeline (validation, usage, response, UI states) is testable without a vision model.

### 8.8 Learner signals and recommendations (`learner_signals.signal_key`)
Allowed keys (server-side, written by modules through `signals.record(mobile, module, key, value)`; unknown key = ignored with a log line): `day_completed {seq,unit}`, `milestone_result {key,passed}`, `pattern_flagged {key}`, `vision_scan {objects:int}` (only after READY), `exchange_session {minutes,talkShare}`, `exchange_report_filed`, `tutor_degraded`, `catchup_chosen {option}`, `path_switched {from,to}`. Recommendation rules (config `rules.intelligence`, M11): `grammar_drill` when a pattern has total >= 5 and is not dismissed; `ai_speaking_first` when speaking < 40 and `exchange` is on (the learner is nudged to practise with AI before a human, owner's order "AI before Human"); `exchange_ready` when speaking >= 45 and at least 7 learning days done; `vision_scan` on an optional vision day when vision state is READY; `next_challenge` when a path is completed; `revision_add`: after exchange words saved. At most 3 open recommendations per learner; each expires in 7 days.

### 8.9 Admin release rule
`POST /api/admin/learning/releases/:id/status` obeys: draft -> reviewed (needs a stored validator report with `ok`), reviewed -> published (same), published -> retired. It writes `learning_admin_audit`. A `published` release cannot go back to draft. Learners already enrolled keep their `release_id`.

### 8.10 Analytics (`GET /api/admin/learning/analytics`)
Returns one JSON with these named series (all computed in SQL on the new tables, no per-user mobile numbers): `funnel` {assessmentsStarted, assessmentsScored, enrollments, day1Started, day1Done, week1Done, completed} by program; `completionRate` by program; `dropOffByDay` [{program, dayNo, started, done}]; `milestonePass` [{program, key, attempts, passRate, medianAttempts}]; `adaptation` [{ruleKey, fired, learnersAffected}] (from `plan_adjustments`); `catchup` [{option, count}] and `behindDistribution`; `switches` [{from,to,count}]; `skillChange` [{program, skill, medianDelta}]; `lessonMinutes` avg; `aiUsage` {lessonCalls per day, degradedShare, rubricFailShare}; `contentQuality` [{unit, avgDayMastery, avgItemAccuracy, weakestItems:[itemId top 10]}]; `vision` {statusPendingHits, scans (after READY)}; `exchange` {profilesEnabled, invitationsByStatus, sessions, avgMinutes, avgRating, reportsPer100}. Time zone IST; group by IST day. Any bucket with fewer than 5 learners is reported as `"<5"` (privacy).

---

## 9. Environment, usage, events, erase, export

### 9.1 New env switches (all documented in `app/.env.example` by M1; all default OFF/empty)

| Name | Default | Meaning |
|---|---|---|
| `PROGRAMS_ON` | `0` | 20/30/45-day programs, assessments, revision, reports (routes 8.1, 8.2) |
| `LEARNER_ON` | `0` | shared learner summary and recommendations (8.3). Needs `PROGRAMS_ON` or another module to have data |
| `VISION_ON` | `0` | camera screen backend (8.7). Provider state is separate |
| `VISION_PROVIDER` | empty | adapter name; empty = PENDING |
| `EXCHANGE_ON` | `0` | Human Language Exchange (8.6). Also needs `COMMUNITY=1` style switch already used by `community.js` |
| `CALL_CAPTIONS_ON` | `0` | from `human-practice-call.md` (owned by M9) |
| `CALL_BUDGET_*_INR` | as in that PRD | M9 |
| `DAILY_LESSON`, `FREE_DAILY_LESSON`, `AI_COST_LESSON_INR` | 90, 60, 0.06 | usage kind `lesson` (9.3) |
| `DAILY_VISION`, `FREE_DAILY_VISION`, `AI_COST_VISION_INR` | 10, 3, 0.23 | usage kind `vision` |
| `LEARNING_TEST_MODE` | not a switch | does not exist; tests use `BOLO_TEST_LLM=stub` and `BOLO_TEST_VISION=stub` |

`MIN_AGE` stays a code-level default 13 in `age.js`; for launch the owner sets `MIN_AGE=18` and `AGE_GATE=1` in the server env (D-08). `LAUNCH_BANDS` in `gate.js` defaults to `['18+']`.

### 9.2 Feature gate (M1, `server/learning/config.js` + `gate.js`)
`featureState(name)` returns `{ on, reason }`. MySQL is "configured" when the existing config says so (`db/config.js` `needsMysql()`/pool settings present; M1 adds `mysqlConfigured()`). Rules: switch `0` -> `OFF_BY_SWITCH`; switch `1` and MySQL not configured -> `MYSQL_NOT_CONFIGURED` (server starts normally, routes not mounted, a single startup log line says why); switch `1`, MySQL configured but unreachable or migrations pending -> startup fails like today (exit 1, existing behaviour of `startDatabase()`); `AGE_GATE` off or `MIN_AGE < 18` -> `AGE_GATE_REQUIRED`. `GET /api/features` has no auth and no personal data.

### 9.3 Usage kinds and limits
- Kinds `lesson` and `vision` are added by M1 to `server/usage.js` (`daily(kind)` accepts them), `server/db/repos/usage.js` (`KINDS`, SQL columns), `server/billing.js` (`PRO_LIMITS`, `FREE_LIMITS`, prices, `refundUse` works for any kind).
- `lesson` counts: one tutor turn (1), one rubric call (1), one report summary (1), one hint call (1). Static library routes (vocab, listening, grammar drills, revision) do not count. Defaults 90/day (Pro and free-launch), 60 (free). A typical 40-minute p30 day uses about 28 turns + 3 rubric calls, within 90.
- Existing `chat` counter is NOT used by program lessons (so a learner can still use the free tutor chat) (D-20). Existing `stt` counter is used by `/api/stt` as it is; because a program day speaks about 30 to 60 times, M1 documents `DAILY_STT >= 100` and `FREE_DAILY_STT >= 60` for deployments with `PROGRAMS_ON` and the Owner decides the numbers (flag in the report). `tts` is already 600/day.
- `vision` counts only after a successful adapter call; PENDING never charges.
- Cost estimate shown to the owner in `usage-cost` docs: lesson call 0.06 INR, vision 0.23 INR (placeholders, tuned after real provider).

### 9.4 Events allow-list additions (M1 edits `server/events.js` `SPEC`; props validated like the others; recorded only with analytics consent)
`program_recommended {program, rule}` (server), `program_enrolled {program, placement:bool}` (server), `program_day_started {program, day, tier}` (server), `program_day_completed {program, day, minutes}` (server), `program_milestone {program, key, passed, attempt}` (server), `program_catchup {option}` (server), `program_paused`, `program_resumed`, `program_switched {from,to}` (server), `program_report_viewed` (client), `assessment_scored {kind, partial}` (server), `vision_opened {state}` (client), `vision_pending_shown` (client), `exchange_profile_on` (server), `exchange_invited`, `exchange_accepted`, `exchange_session_ended {minutes}`, `exchange_report_filed` (server). Props are enums, small ints and unit codes. No free text, no mobile numbers.

### 9.5 Erase and export (registry in M1; each later milestone registers its own)
M1 edits `server/erase.js` to export `registerEraser(name, fn)` (runs inside the same pass, before 'events') and `server/account.js` to export `registerExporter(name, fn)`. Registered by area:
- M1 `learning/erase.js`: deletes by `mobile` from `learner_profiles`, `learner_skill_history`, `learner_error_patterns`, `enrollments`, `enrollment_days` and `day_blocks` (through the learner's enrollment ids), `topic_mastery`, `revision_items`, `assessments`, `plan_adjustments`, `enrollment_gates`, `learning_reports`, `path_switches`, `learner_signals`, `learner_recommendations`.
- M9 `exchange/erase.js`: `exchange_profiles`, `exchange_availability`, `exchange_invitations` (either side), `exchange_sessions` + `exchange_session_stats` (his stats rows deleted; session row keeps only the other person's data, with this mobile replaced by `deleted:<random>`), `call_feature_daily`, `call_reports` (own), `exchange_cases` where he is `reporter_uid` (kept but anonymised: `reporter_uid` set to `deleted`) and where he is `reported_uid` (kept 90 days for safety then purged by the daily job, the same retention rule as `reports.jsonl`; erase writes the date).
- Export: JSON of learner profile, enrollments (without other users), skills history, mastery, error patterns, reports, exchange profile, invitations (own side), own session stats. Never the partner's data.
`qa/v19-erase.mjs` creates data in every table for one test mobile, runs the existing erase route, asserts zero rows in every table above (a generated list from `information_schema` so a new table without an eraser fails the test).

---

## 10. Privacy and security rules (checked by `qa/v19-security.mjs`)

| # | Rule |
|---|---|
| S1 | Photo bytes: never written to disk, never logged, dropped after the response; error messages never include them; test greps `DATA_DIR` and server stdout after a scan. |
| S2 | Audio: never sent by the engine routes (they take text and numbers). |
| S3 | Tutor text from the learner is held in memory during the request only; the DB has no column for it; `learner_error_patterns.samples` is the only exception (G10). |
| S4 | Mobile numbers: never in any `exchange_*` response, WS frame to the other party, `learner_signals.value`, admin list (masked `90000*****`), log line, or event. The existing `uid` is the public id. |
| S5 | Authorisation: every route reads `mobile` from the token only. A body or URL `mobile` is ignored. An enrollment id from another learner answers `404`, not 403 (no leak). |
| S6 | Exchange: block either way hides both users from each other everywhere (matches, invitations, calls); the response is a generic `NOT_AVAILABLE`. Report/block/leave are always available during a call and are never disabled by a feature switch. |
| S7 | Exchange abuse limits: 10 invitations/day, 3/week to one person; invitations expire; an invitation cannot target a suspended, blocked, minor or disabled profile. |
| S8 | Prompt safety: tutor prompts forbid collecting personal data; learner text is passed as data inside a delimited block; `unsafeAnswer` runs on replies; a reply that fails the check is replaced by the authored fallback prompt. |
| S9 | Admin routes: `adminGate` only, no CORS, audit row for every state change, no mobile numbers in responses. |
| S10 | All SQL uses placeholders; no table name or column from user input. JSON read from MySQL is validated by shape before use. |
| S11 | Seed and admin never put learner data in content tables; content tables never contain learner text. |
| S12 | Honest copy (G9): `qa/v19-copy.mjs` scans `src/locales/learning.ts`, `vision.ts`, `exchange.ts` and all content for the banned list. |

---

## 11. File ownership map (disjoint; "Shared" files have exactly one owner)

Paths are under `app/` unless noted. "M" = milestone number in `adaptive-learning-MILESTONES.md`. A milestone may READ any file; it WRITES only what is listed for it.

| Owner | Writes (create or edit) |
|---|---|
| **M1** | `server/migrations/008..034_*.sql`; `server/learning/index.js`, `loader.js`, `config.js`, `gate.js`, `rules.js`, `llm.js`, `prompts.js` (empty skeleton with exports), `signals.js`, `erase.js`, `repo/*.js` (one repo per table group), `tools/validate-content.mjs`, `tools/seed-content.mjs`, `tools/lib/*.mjs`; `content/banned-phrases.json`, `content/rules/adaptation.rules.json`, `content/programs/p20|p30|p45.json`; shared files: `server/index.js` (one call `mountLearning(app, deps)`), `server/db/config.js`, `server/usage.js`, `server/db/repos/usage.js`, `server/billing.js`, `server/events.js`, `server/erase.js`, `server/account.js`; `.env.example`; `qa/_v19-lib.mjs`, `qa/v19-foundation.mjs`; `docs/CODE-MAP.md` entry |
| **M2-A, M2-B, M2-C** | each batch only `content/units/en/<CODE>.json` for its own units (5.1 batch column) and `docs/content/` author notes if any. No code. |
| **M3-A, M3-B, M3-C** | each batch one days file: A = `content/days/en/p20.days.json`, B = `p30.days.json`, C = `p45.days.json`; plus `content/bank/en/assessment.items.json` is written by **M3-B** and reviewed by A and C. |
| **M4** | `server/learning/programs/enroll.routes.js`, `programs/recommend.js`, `programs/roadmap.js`, `programs/assessment.js` (+ `.routes.js`), `learner/profile.routes.js`, `learner/placement.js`; `qa/v19-enroll.mjs`, `qa/v19-assess.mjs` |
| **M5** | `server/learning/programs/day.routes.js`, `programs/planner.js`, `programs/blocks.js`, `programs/tutor.js`, `scoring.js`, `learner/mastery.js`, `learner/skills.js`, `learner/patterns.js`, `prompts.js` (tutor + rubric templates); `qa/v19-scoring.mjs`, `qa/v19-planner.mjs`, `qa/v19-day.mjs` |
| **M6** | `server/learning/programs/revision.js` (+ `.routes.js`), `programs/catchup.js` (+ routes), `programs/milestones.js` (+ routes), `programs/gates.js`, `programs/report.js` (+ routes), `programs/switch.js` (+ routes), `programs/pause.routes.js`; `qa/v19-revision.mjs`, `qa/v19-catchup.mjs`, `qa/v19-milestones.mjs`, `qa/v19-report.mjs`, `qa/v19-switch.mjs` |
| **M7** | `src/screens/learning/*.tsx`, `src/screens/learning/routes.tsx`, `src/lib/learning/*.ts`, `src/locales/learning.ts`, `src/lib/learning/text.ts`, `src/components/learning/*.tsx`; shared: `src/App.tsx`, `src/screens/Home.tsx` (adds route manifests of M7, M8, M10 and the home card); creates STUBS `src/screens/vision/routes.tsx` and `src/screens/exchange/routes.tsx` (empty arrays) so M8/M10 never edit App.tsx; `qa/v19-ui-*.mjs` (screen tests) |
| **M8** | `server/learning/vision/*.js` (`vision.routes.js`, `adapter-loader.js`, `validate-image.js`, `stub-adapter.js`); `src/screens/vision/*.tsx` + `routes.tsx` (replaces stub), `src/lib/vision/*.ts`, `src/locales/vision.ts`, `src/lib/vision/text.ts`; shared: `src/screens/Explore.tsx` (one tile); `qa/v19-vision.mjs` |
| **M9** | `server/migrations/005,006,035..041_*.sql`; `server/learning/exchange/*.js` (`profile.routes.js`, `matching.js`, `invitations.routes.js`, `sessions.js`, `hints.routes.js`, `appeals.routes.js`, `cases.js`, `plan.js`, `erase.js`, `topic-cards.json` under `exchange/`); shared: `server/community.js` (adds `joinExchange`, `onReport`, `exchangeGate`, blocked-mobiles helper, WS frames of 8.6); `qa/v19-exchange.mjs`, `qa/v19-exchange-ws.mjs` |
| **M10** | `src/screens/exchange/*.tsx` + `routes.tsx` (replaces stub), `src/lib/exchange/*.ts`, `src/locales/exchange.ts`, `src/lib/exchange/text.ts`; shared: `src/screens/CallLobby.tsx`, `src/screens/CallRoom.tsx`, `src/lib/rtc.ts` (captions UI, hint UI, consent UI, exchange start) ; `qa/v19-ui-exchange.mjs` |
| **M11** | `server/learning/learner/summary.routes.js`, `learner/recommend.js`, `learner/jobs.js` (retention purge), `admin/*.js` (`content.routes.js`, `releases.routes.js`, `rules.routes.js`, `analytics.routes.js`, `exchange.routes.js`), `exchange/cases.admin.js`; shared: `server/admin.js` (one `mountLearningAdmin(app, deps)` call), `server/adminui.js` (a "Learning" and an "Exchange" tab); `qa/v19-admin.mjs`, `qa/v19-intelligence.mjs` |
| **M12** | `qa/v19-integration.mjs`, `qa/v19-security.mjs`, `qa/v19-copy.mjs`, `qa/v19-erase.mjs`, `qa/v19-all.mjs` (runner), `.github/workflows/ci.yml` (add a job; root of repo path `bolo-app/.github/`), `docs/features/adaptive-learning-TEST-PLAN.md` results section, `docs/CODE-MAP.md`; fixes in any file only via a bug note to the owner milestone (M12 may patch small defects and must list them) |

Loader rule (G15): `server/learning/loader.js` requires every `*.routes.js` under `server/learning/**` in sorted order and calls `module.exports.mount(router, deps)`; a file is mounted only if its feature gate (`programs`, `learner`, `vision`, `exchange`) is on. So M4 to M11 add files and never edit `index.js`.

---

## 12. Frontend: screens, routes, reused components (M7, M8, M10)

All screens are inside `Authed` and show a clear "Not available" card (not a blank page) when `GET /api/features` says off (the card says what is missing in plain words). Phone text comes only from the new phrase books `src/locales/learning.ts` / `vision.ts` / `exchange.ts` with `en` and `hi`; no edits to `en.ts`/`hi.ts` (same pattern as `locales/growth.ts`). API clients use `timedFetch` and `authHeaders` from `src/lib/api.ts` (exports exist; no edit). Reused: `Screen/Header/Card/Btn` from `src/components/ui.tsx`, `Mic` recording hook and `vad.ts`, `speak()` TTS, `useStore` (learning state is NOT stored locally except UI prefs and the camera consent; the server is the source).

| Route | Screen (file) | What it does |
|---|---|---|
| `/journey` | `JourneyHome.tsx` | current path card, today's lesson button, progress, streak, behind banner, "Why this lesson" link; or start card if none |
| `/journey/start` | `StartFlow.tsx` | steps: language and explain language, goal, time and deadline, mic permission just in time, then assessment offer (skip allowed) |
| `/journey/assessment` | `Assessment.tsx` | initial/mini assessment runner (listening, vocab, grammar, read aloud, speak); no pass/fail text; resume supported |
| `/journey/choose` | `ChoosePath.tsx` | recommendation with reason, three path cards (INTENSIVE / RECOMMENDED / COMPLETE), credited units (45-day), confirm |
| `/journey/roadmap` | `Roadmap.tsx` | phases, day list with state and milestone badges, optional day tags, locked reasons |
| `/journey/day/:seq` | `DayLesson.tsx` | pre-start (nine elements, minutes today, tier choice, "why" list), block runner, wrap-up |
| `/journey/day/:seq/block/:key` | `BlockRunner.tsx` | warm-up, vocab, speaking (tutor turns with mic + captions of own speech), listening (player, replay counter, transcript toggle), grammar, roleplay, wrap-up |
| `/journey/milestone/:key` | `Milestone.tsx` | checkpoint / stage / final test, result with next step, retest offer, help offer |
| `/journey/catchup` | `CatchUp.tsx` | behind message, welcome-back, preview of Option A/B, confirm |
| `/journey/revision` | `RevisionPractice.tsx` | optional revision of weak items (spoken) |
| `/journey/report` | `Report.tsx` | final or latest report (8.5), estimate disclaimer |
| `/journey/switch` | `SwitchPath.tsx` | preview credit and new end date, confirm |
| `/journey/manage` | `ManagePath.tsx` | pause, resume, stop, change minutes |
| `/learner` | `LearnerSummary.tsx` (M7 shell, data from M11) | skills, strong/weak topics, patterns (dismiss), recommendations |
| `/camera` | `Camera.tsx` (M8) | states: unavailable (feature off), PENDING explanation card (no upload), consent card, capture (`getUserMedia`, canvas resize to 1280 px, JPEG 0.8, size check), uploading, result (READY only), error. Entry: Explore tab tile "Smart Vision" and a button "Scan something near you" on a day card with `optional.vision` (D-02). Not on Home. |
| `/exchange` | `ExchangeHome.tsx` (M10) | profile on/off, status, invitations in/out, matches |
| `/exchange/profile` | `ExchangeProfile.tsx` | languages, level, goal, call type (video off by default), topics, availability, hints preference |
| `/exchange/matches` | `Matches.tsx` | ordered list with reasons, invite button |
| `/exchange/invite/:id` | `InviteStatus.tsx` | waiting / accepted / join now / expired |
| `/exchange/call/:callId` | reuses `CallRoom.tsx` with an exchange overlay (topic card, countdown plan, hint button, captions consent) | |
| `/exchange/report/:callId` | `ExchangeReport.tsx` | post-call report, rating, save words, report/block |
| `/exchange/safety` | `Safety.tsx` | rules, block list, appeal form |

Home change (M7): when `programs.on` the Home shows ONE card "Your learning path" (today's lesson or "Start"); no other Home change. Explore change (M8): one tile. `CallLobby.tsx` change (M10): a link "Language exchange" when `exchange.on`.

---

## 13. Not in this contract

- Choosing or integrating a vision model, the `word_lessons` table (007), `/api/vision/lessons|wrong` behaviour.
- Languages other than English authored; Hindi authored UI only for new phrase books (content has `hi` meanings).
- Calendar-scheduled exchange sessions, group calls, payments for exchange, certificates, before/after voice recordings, spoken-audio storage, web push for reminders (a later feature; the app shows reminders in-app only).
- Teen (13 to 17) access (G4); parent features.
- Replacing the existing Chat, Missions, Learn, Practise screens; they stay as they are.
- Changes to `server/tutorprompt.js`, `server/ai/config.js`, `src/lib/srs.ts`.

---

## 14. Addenda (small items referenced elsewhere)

- **Clock:** `server/learning/clock.js` (M1) exports `now()` and `istDay()`. With `NODE_ENV!=='production'` and env `BOLO_TEST_NOW` (ISO time) it returns that time, so tests can move days. All engine code uses it instead of `Date.now()` (D-23).
- **Rules `intelligence` block** (add to `adaptation.rules.json`, M1; validator V16 checks it): `{ "maxOpen": 3, "expireDays": 7, "grammarDrillMinTotal": 5, "exchangeReadySpeaking": 45, "exchangeReadyDaysDone": 7, "aiFirstSpeakingBelow": 40 }`.
- **Rules `planner.tutorMaxTurns`:** `{ "speaking": 14, "roleplay": 16 }`; `clarificationPhrases`: list in `scoring` block (author batch A/C provides from RESCUE and CLARIFY, M1 ships a starter list).
- **Unit count:** the catalogue in 5.1 has 25 codes (the "24" in early notes was approximate, D-17).

### 14.x Corrections (append-only, found while building M5 and M6)
1. **R1 worked example.** With the shipped rules file (`vocabMinMin = 2`) the example gives vocabulary 2 and speaking 14 minutes, not 1 and 15.
2. **Assessment serves one item at a time.** `POST /api/assessments` and every `answer` return the next item (`next`) and `remaining`; the first answer does not hold the whole list. Kinds other than `initial` (mini, checkpoint, listening, stage, final, retest) are started by the milestone routes (or by `POST /api/assessments` with `enrollmentId` and `milestoneKey`); the start of a kind other than `initial` without an enrollment answers 400.
3. **Column widths.** `day_blocks.state` VARCHAR(10) to VARCHAR(16) (migration 024; `in_progress` is exposed, `started` is stored), `exchange_cases.status` VARCHAR(14) to VARCHAR(16) (040), `exchange_case_events.kind` VARCHAR(10) to VARCHAR(14) (041).
4. **Events.** `program_recommended` has the property `rule` (R1..R10, P1..P7 or default); the regex of `rule` in `server/events.js` allows it.
5. **Loader.** A route file that fails to import is skipped and logged when its feature is off, and stops the start (loudly) when the feature is on.
6. **Catch-up rows are created when the learner chooses, not when the screen is read.** `GET .../catchup` never writes. `welcome_back` and `mini_assessment` rows are inserted by `POST .../catchup` (option A or B), dated today; the program rows are re-dated from tomorrow. A welcome-back day takes a calendar day, so `extension_days` grows by the real date shift of `planned_end`, not exactly by `behind`.
7. **One day behind** is settled when the learner starts a day (`POST .../start`): the missed row becomes `missed` and the next planned row gets `plan.recap`. Starting the late row itself is allowed and settles nothing. A one-day miss never changes the end date.
8. **Completed path lookup.** `GET /api/enrollments/current` only returns an active or paused path; it also returns `lastCompleted: { id, programCode, completedAt, daysTotal, learningDaysDone, reportReady } | null`. `GET /api/enrollments?status=active|paused|completed|switched|stopped|all&lang=` lists the learner's enrollments (newest first, 50 at most).
9. **Extra rows** (`welcome_back`, `repair`, `mini_assessment`) are not learning days: completing them does not change `learning_days_done`; the answer has `counted: false`. A merged pair (p20 option B) counts as two learning days when its second row is done, and its roleplay is the second day's roleplay only.
10. **p30 day 28 `repair` milestone** is a normal revision day (type REVISION_CATCHUP), not a test: `milestoneDue` is null for it and `POST .../milestones/repair/start` answers 409 `NOT_ASSESSMENT`.
11. **Phrase-book keys added by M6** (M7 must supply the text): `learning.adj.missed`, `learning.adj.catchupA`, `learning.adj.catchupB`, `learning.adj.paused`, `learning.adj.resumed`, `learning.adj.stopped`, `learning.adj.switched`, `learning.adj.welcome`, `learning.adj.repair`, `learning.adj.merged`, `learning.adj.mini`, `learning.adj.milestone`, `learning.catchup.noteA`, `noteB`, `noteBPart`, `noteBNone`, `notePause`, `noteSwitch`, `learning.switch.hardNote`, `learning.report.next.revise_unit`, `start_path`, `try_exchange`, `try_vision`.
12. **Report.** Built from stored rows only; `result` is `target_reached` or `not_yet`; `summary.state` is `ai` or `unavailable`. A weekly report `GET .../report?period=w1..w9` is built from the stored rows when its weekly review day is done. The AI task name for the summary is `generate`.

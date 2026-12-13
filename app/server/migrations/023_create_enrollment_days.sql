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

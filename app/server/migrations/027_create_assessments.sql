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

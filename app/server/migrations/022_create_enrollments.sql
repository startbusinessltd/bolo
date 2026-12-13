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

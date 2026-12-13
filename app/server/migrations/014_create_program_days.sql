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

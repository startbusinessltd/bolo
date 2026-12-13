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

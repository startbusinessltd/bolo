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

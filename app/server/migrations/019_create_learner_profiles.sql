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

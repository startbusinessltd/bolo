-- Human Language Exchange (contract 3.5): one profile per person; the person must switch it on.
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

-- Human Language Exchange (contract 3.5): numbers about each person's own part of a session (measured on the phone). No audio, no text.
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

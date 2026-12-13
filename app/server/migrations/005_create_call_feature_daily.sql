-- Human Practice Call (docs/prd/human-practice-call.md), built in milestone M9: the day's use and cost of each paid call feature. No person in it.
-- down: DROP TABLE call_feature_daily;
CREATE TABLE call_feature_daily (
  day        DATE NOT NULL,
  feature    VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,  -- captions | translate | correct | report
  requests   INT UNSIGNED NOT NULL DEFAULT 0,
  audio_ms   BIGINT UNSIGNED NOT NULL DEFAULT 0,                          -- billed ms (each request at least 10000)
  tokens_in  BIGINT UNSIGNED NOT NULL DEFAULT 0,
  tokens_out BIGINT UNSIGNED NOT NULL DEFAULT 0,
  cost_paise DECIMAL(12,4) NOT NULL DEFAULT 0,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (day, feature)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

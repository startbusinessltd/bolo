-- FEAT-002 M2: today's AI counters per account (replaces usage.json in mysql mode).
-- user_key = the account's mobile number, or "ip:" + a 16-character hash of the IP for a request without sign-in.
-- day = the India day (Asia/Kolkata) computed by the app, so the database needs no time-zone tables.
-- Counters change in place (UPDATE ... SET chat = chat + 1 WHERE chat < limit, one atomic statement): no 2-second
-- write window, so a crash cannot lose a counter (old defect D12). Rows of earlier days are deleted by the app.
-- down: DROP TABLE usage_daily;
CREATE TABLE usage_daily (
  user_key   VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  day        DATE NOT NULL,
  chat       INT UNSIGNED NOT NULL DEFAULT 0,
  stt        INT UNSIGNED NOT NULL DEFAULT 0,
  tts        INT UNSIGNED NOT NULL DEFAULT 0,
  other      INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (user_key, day),
  KEY ix_usage_daily_day (day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

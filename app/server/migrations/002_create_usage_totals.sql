-- FEAT-002 M2: AI use per India day for the admin AI card (replaces usage-history.json in mysql mode).
-- Totals only: no account id is stored here. people = how many different accounts used AI that day.
-- alerted = 1 once the daily budget alert went out for that day (set by one atomic UPDATE, so only one process sends it).
-- The app keeps 90 days and deletes older rows.
-- down: DROP TABLE usage_totals;
CREATE TABLE usage_totals (
  day        DATE NOT NULL,
  chat       INT UNSIGNED NOT NULL DEFAULT 0,
  stt        INT UNSIGNED NOT NULL DEFAULT 0,
  tts        INT UNSIGNED NOT NULL DEFAULT 0,
  other      INT UNSIGNED NOT NULL DEFAULT 0,
  people     INT UNSIGNED NOT NULL DEFAULT 0,
  alerted    TINYINT(1) NOT NULL DEFAULT 0,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

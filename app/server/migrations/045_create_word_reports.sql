-- Smart Camera Vision (PRD FR8): how often a scanned word was reported as wrong. One count per word, also for words that were never explained.
-- No person, photo or account data.
-- down: DROP TABLE word_reports;
CREATE TABLE word_reports (
  learn_lang   VARCHAR(8)  CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  word_key     VARCHAR(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  category     VARCHAR(40) CHARACTER SET ascii NOT NULL DEFAULT '',
  n            INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at   DATETIME(3) NOT NULL,
  PRIMARY KEY (learn_lang, word_key, category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

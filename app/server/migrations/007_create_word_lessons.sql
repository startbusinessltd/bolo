-- Smart Camera Vision (PRD 8): explanations of a word, written once by the AI and shared by everyone. No person, photo or account data.
-- down: DROP TABLE word_lessons;
CREATE TABLE word_lessons (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  learn_lang   VARCHAR(8)  CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  explain_lang VARCHAR(8)  CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  word_key     VARCHAR(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  category     VARCHAR(40) CHARACTER SET ascii NOT NULL DEFAULT '',
  lesson       TEXT NOT NULL,
  model        VARCHAR(64) CHARACTER SET ascii NOT NULL,
  version      SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  wrong_count  INT UNSIGNED NOT NULL DEFAULT 0,
  created_at   DATETIME(3) NOT NULL,
  updated_at   DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_word_lessons (learn_lang, explain_lang, word_key, category, version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

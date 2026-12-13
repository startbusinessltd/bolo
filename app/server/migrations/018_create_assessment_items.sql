-- down: DROP TABLE assessment_items;
CREATE TABLE assessment_items (
  code          VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version       INT UNSIGNED NOT NULL,
  language      VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind          VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,              -- listen_mcq | vocab_mcq | grammar_gap | read_aloud | speak_open | speak_scene
  skill         VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,              -- listening | vocabulary | grammar | pronunciation | speaking | communication
  unit_code     VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,                  -- tag used for placement credit
  difficulty    TINYINT UNSIGNED NOT NULL,            -- 1..5
  variant_group VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,              -- retests pick a different member of the group
  status        VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'draft',
  payload       JSON NOT NULL,                        -- section 4.7
  checksum      CHAR(64) CHARACTER SET ascii NOT NULL,
  created_at    DATETIME(3) NOT NULL,
  PRIMARY KEY (code, version, language),
  KEY ix_items_pick (language, status, skill, difficulty)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

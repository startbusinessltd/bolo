-- down: DROP TABLE topic_units;
CREATE TABLE topic_units (
  code        VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                -- e.g. ROUTINE (section 5.1)
  version     INT UNSIGNED NOT NULL,
  language    VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                 -- TARGET language, 'en' first
  level_band  VARCHAR(4) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                 -- A1 | A2 | B1 | B2
  status      VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'draft',
  title       VARCHAR(120) NOT NULL,                  -- English title (for admin lists)
  item_count  SMALLINT UNSIGNED NOT NULL,
  content     JSON NOT NULL,                          -- the whole units/<lang>/<CODE>.json file (section 4.2)
  checksum    CHAR(64) CHARACTER SET ascii NOT NULL,
  source_file VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at  DATETIME(3) NOT NULL,
  updated_at  DATETIME(3) NOT NULL,
  PRIMARY KEY (code, version, language),
  KEY ix_units_status (language, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

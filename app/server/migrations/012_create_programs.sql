-- down: DROP TABLE programs;
CREATE TABLE programs (
  code          VARCHAR(8)  CHARACTER SET ascii COLLATE ascii_bin NOT NULL,              -- p20 | p30 | p45
  version       INT UNSIGNED NOT NULL,
  duration_days SMALLINT UNSIGNED NOT NULL,           -- 20 | 30 | 45
  config        JSON NOT NULL,                        -- the whole programs/pXX.json file (section 4.3)
  status        VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'draft',   -- draft | reviewed | published | retired
  checksum      CHAR(64) CHARACTER SET ascii NOT NULL,
  source_file   VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at    DATETIME(3) NOT NULL,
  updated_at    DATETIME(3) NOT NULL,
  PRIMARY KEY (code, version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

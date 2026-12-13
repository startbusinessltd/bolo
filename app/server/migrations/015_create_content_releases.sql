-- down: DROP TABLE content_releases;
CREATE TABLE content_releases (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  language         VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  program_code     VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  release_no       INT UNSIGNED NOT NULL,             -- 1,2,3 ... per (language, program_code)
  program_version  INT UNSIGNED NOT NULL,
  days_version     INT UNSIGNED NOT NULL,
  rules_version    INT UNSIGNED NOT NULL,
  bank_version     INT UNSIGNED NOT NULL,
  units            JSON NOT NULL,                     -- { "ROUTINE": 1, ... } unit code -> version used
  status           VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'draft',  -- draft | reviewed | published | retired
  validator_report JSON NULL,                         -- result of the last validator run on exactly these rows
  manifest_checksum CHAR(64) CHARACTER SET ascii NOT NULL,
  created_at       DATETIME(3) NOT NULL,
  reviewed_at      DATETIME(3) NULL,
  published_at     DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_release (language, program_code, release_no),
  KEY ix_release_status (language, program_code, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

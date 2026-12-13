-- down: DROP TABLE adaptation_rule_sets;
CREATE TABLE adaptation_rule_sets (
  version    INT UNSIGNED NOT NULL,
  config     JSON NOT NULL,                           -- rules/adaptation.rules.json (section 4.6)
  status     VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'draft',
  checksum   CHAR(64) CHARACTER SET ascii NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

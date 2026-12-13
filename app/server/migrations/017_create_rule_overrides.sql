-- down: DROP TABLE rule_overrides;
CREATE TABLE rule_overrides (
  rule_key   VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                 -- dotted path inside the rule set, optional "p30:" prefix (see 4.6)
  value      JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  updated_by VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'admin',
  PRIMARY KEY (rule_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

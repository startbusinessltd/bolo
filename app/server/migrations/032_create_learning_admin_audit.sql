-- down: DROP TABLE learning_admin_audit;
CREATE TABLE learning_admin_audit (
  id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  at      DATETIME(3) NOT NULL,
  actor   VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'admin',
  action  VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                              -- release_status | rule_override | rule_reset | case_action ...
  target  VARCHAR(80) NOT NULL,
  detail  JSON NULL,                                            -- before / after / note; never a mobile number
  PRIMARY KEY (id),
  KEY ix_audit_at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

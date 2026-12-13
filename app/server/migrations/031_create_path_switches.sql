-- down: DROP TABLE path_switches;
CREATE TABLE path_switches (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mobile             VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  from_enrollment_id BIGINT UNSIGNED NOT NULL,
  to_enrollment_id   BIGINT UNSIGNED NULL,
  from_program       VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  to_program         VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  credited           JSON NOT NULL,                             -- unit codes credited and the mastery used
  preview_hash       CHAR(64) CHARACTER SET ascii NOT NULL,
  created_at         DATETIME(3) NOT NULL,
  confirmed_at       DATETIME(3) NULL,
  PRIMARY KEY (id),
  KEY ix_switch_user (mobile, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- down: DROP TABLE learning_reports;
CREATE TABLE learning_reports (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  mobile        VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind          VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- final | weekly
  period_key    VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',             -- '' for final; 'w1','w2'.. for weekly
  status        VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'pending',       -- pending | ready | failed
  payload       JSON NULL,                                      -- section 8.5 report shape
  source        JSON NULL,                                      -- ids it was built from: assessment ids, day ids, history ids (traceable, AC-08)
  summary_state VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'none',         -- none | ai | unavailable
  created_at    DATETIME(3) NOT NULL,
  generated_at  DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_report (enrollment_id, kind, period_key),
  KEY ix_report_user (mobile, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

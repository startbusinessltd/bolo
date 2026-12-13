-- Human Practice Call: one private speaking report per person per call (docs/prd/human-practice-call.md). Erased with the account.
-- down: DROP TABLE call_reports;
CREATE TABLE call_reports (
  call_id    VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  mobile     VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,  -- owner of this report
  status     VARCHAR(12) CHARACTER SET ascii NOT NULL,                    -- pending | ready | too_short | failed
  data       MEDIUMTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,   -- report JSON
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (call_id, mobile),
  KEY ix_call_reports_mobile (mobile, created_at),
  KEY ix_call_reports_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Human Language Exchange (contract 3.5): a moderation case opened by a report from an exchange call. Public uids only, no audio, no captions.
-- down: DROP TABLE exchange_cases;
CREATE TABLE exchange_cases (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  report_id     VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- the id written to reports.jsonl by community.js
  call_id       VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reported_uid  VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- public uids only; the admin resolves them through community.js
  reporter_uid  VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reason        VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status        VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'open',         -- open | in_review | actioned | dismissed | appealed | appeal_upheld | appeal_rejected
  severity      TINYINT UNSIGNED NOT NULL DEFAULT 1,            -- 1 low .. 3 high (underage = 3)
  action        VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NULL,                            -- warning | suspend_24h | suspend_7d | ban | none
  evidence      JSON NOT NULL,                                  -- policy-allowed only: reason, call seconds, call date, reporter note (<=300 chars), counts. No audio, no captions.
  opened_at     DATETIME(3) NOT NULL,
  updated_at    DATETIME(3) NOT NULL,
  closed_at     DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_case_report (report_id),
  KEY ix_case_status (status, opened_at),
  KEY ix_case_reported (reported_uid, opened_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

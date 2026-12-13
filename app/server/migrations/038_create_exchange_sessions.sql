-- Human Language Exchange (contract 3.5): one row per exchange call that started. Nothing of the talk is stored, only length and the plan.
-- down: DROP TABLE exchange_sessions;
CREATE TABLE exchange_sessions (
  call_id       VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- the community call id (server/community.js)
  invitation_id BIGINT UNSIGNED NOT NULL,
  a_mobile      VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  b_mobile      VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  topic_code    VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
  plan          JSON NOT NULL,                                  -- the 25 or 15 minute segment plan (section 8.6)
  started_at    DATETIME(3) NOT NULL,
  ended_at      DATETIME(3) NULL,
  seconds       INT UNSIGNED NOT NULL DEFAULT 0,
  end_reason    VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NULL,
  PRIMARY KEY (call_id),
  KEY ix_xs_a (a_mobile, started_at),
  KEY ix_xs_b (b_mobile, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

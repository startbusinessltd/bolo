-- down: DROP TABLE day_blocks;
CREATE TABLE day_blocks (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  day_id        BIGINT UNSIGNED NOT NULL,                       -- enrollment_days.id
  block_key     VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- warmup | vocab | speaking | listening | grammar | roleplay | wrapup | ext
  position      TINYINT UNSIGNED NOT NULL,
  planned_min   TINYINT UNSIGNED NOT NULL,
  tier          VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  state         VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'planned',      -- planned | in_progress | done | deferred | skipped
  attempts      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  actual_sec    INT UNSIGNED NOT NULL DEFAULT 0,
  metrics       JSON NULL,                                      -- graded items, speech metrics, listening flags (no transcript text)
  score_state   VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'none',          -- none | ok | partial | failed
  ai_calls      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  ai_tokens     INT UNSIGNED NOT NULL DEFAULT 0,
  request_id    VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,                            -- idempotency (G12)
  started_at    DATETIME(3) NULL,
  completed_at  DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_block (day_id, block_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

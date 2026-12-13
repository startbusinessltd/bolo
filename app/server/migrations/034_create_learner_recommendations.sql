-- down: DROP TABLE learner_recommendations;
CREATE TABLE learner_recommendations (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mobile        VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind          VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- grammar_drill | vision_scan | ai_speaking_first | revision_add | next_challenge | exchange_ready
  dedupe_key    VARCHAR(60) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reason_code   VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  params        JSON NULL,
  source_module VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status        VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'open',         -- open | accepted | dismissed | expired
  created_at    DATETIME(3) NOT NULL,
  expires_at    DATETIME(3) NOT NULL,
  acted_at      DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_reco (mobile, kind, dedupe_key),
  KEY ix_reco_open (mobile, status, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

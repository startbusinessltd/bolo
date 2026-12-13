-- down: DROP TABLE plan_adjustments;
CREATE TABLE plan_adjustments (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  day_id        BIGINT UNSIGNED NULL,
  seq           SMALLINT UNSIGNED NULL,
  rule_key      VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- R1..R10 | CATCHUP | SWITCH | LEARNER | RECOMMEND | PLACEMENT
  reason_code   VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  msg_key       VARCHAR(60) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- the "Learner sees" text, as a phrase-book key (src/locales/learning.ts)
  msg_params    JSON NULL,
  before_state  JSON NULL,
  after_state   JSON NULL,
  created_at    DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_adj_enr (enrollment_id, seq)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

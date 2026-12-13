-- down: DROP TABLE enrollment_gates;
CREATE TABLE enrollment_gates (
  enrollment_id BIGINT UNSIGNED NOT NULL,
  gate_key      VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- cp1 cp2 cp3 lc1 stage1..stage4 final
  day_no        SMALLINT UNSIGNED NOT NULL,
  gate_type     VARCHAR(4) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                         -- soft | hard
  status        VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'pending',      -- pending | passed | below | retest_due | accepted
  attempts      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  best          JSON NULL,                                      -- best scores so far
  last_assessment_id BIGINT UNSIGNED NULL,
  revision_plan JSON NULL,                                      -- R10: weak units chosen for targeted revision
  retest_due_by DATETIME(3) NULL,
  updated_at    DATETIME(3) NOT NULL,
  PRIMARY KEY (enrollment_id, gate_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

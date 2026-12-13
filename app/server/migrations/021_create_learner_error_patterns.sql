-- down: DROP TABLE learner_error_patterns;
CREATE TABLE learner_error_patterns (
  mobile       VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  pattern_key  VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                         -- gram.third_person_s | sound.v_w | ... (section 6.8)
  kind         VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                          -- grammar | sound
  total        INT UNSIGNED NOT NULL DEFAULT 0,
  recent       JSON NOT NULL,                                   -- last 10 occurrence times, epoch ms (for "3 in 2 days")
  samples      JSON NOT NULL,                                   -- up to 3 { wrong, right, at } own sentences, each <= 200 chars
  dismissed    TINYINT(1) NOT NULL DEFAULT 0,                   -- learner said "this is wrong about me"
  last_seen_at DATETIME(3) NOT NULL,
  PRIMARY KEY (mobile, pattern_key),
  KEY ix_patterns_seen (last_seen_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- down: DROP TABLE learner_signals;
CREATE TABLE learner_signals (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mobile     VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  module     VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                           -- program | vision | exchange | tutor
  signal_key VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                           -- see section 8.8 list
  value      JSON NULL,                                         -- small: counts, codes, unit codes. Never text of the learner.
  at         DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_sig_user (mobile, at),
  KEY ix_sig_key (signal_key, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- down: DROP TABLE revision_items;
CREATE TABLE revision_items (
  mobile      VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  lang        VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  item_key    VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                          -- "<UNIT>.<itemId>" e.g. ROUTINE.v.wake_up
  unit_code   VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  item_type   VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                           -- word | phrase | pattern
  s           DOUBLE NOT NULL DEFAULT 0,                        -- FSRS card fields, exactly src/lib/srs.ts SrsCard
  d           DOUBLE NOT NULL DEFAULT 0,
  reps        INT UNSIGNED NOT NULL DEFAULT 0,
  lapses      INT UNSIGNED NOT NULL DEFAULT 0,
  last_ms     BIGINT UNSIGNED NOT NULL DEFAULT 0,
  due_ms      BIGINT UNSIGNED NOT NULL,
  state       TINYINT UNSIGNED NOT NULL DEFAULT 0,              -- 0 new, 1 learning, 2 review
  ladder_step TINYINT UNSIGNED NOT NULL DEFAULT 0,              -- how many ladder reviews done (section 6.7)
  strength    TINYINT UNSIGNED NOT NULL DEFAULT 0,              -- cached retrievability 0-100 at last_ms
  source      VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'program',
  created_at  DATETIME(3) NOT NULL,
  updated_at  DATETIME(3) NOT NULL,
  PRIMARY KEY (mobile, lang, item_key),
  KEY ix_rev_due (mobile, lang, due_ms),
  KEY ix_rev_unit (mobile, lang, unit_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
